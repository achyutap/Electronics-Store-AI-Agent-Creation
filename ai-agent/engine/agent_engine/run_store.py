"""Saving sessions, runs, steps and events in a small SQLite file.

This is the record of what happened: a UI can show any past run with every step
(the exact query, script or email) even after the engine restarted.
"""

from __future__ import annotations

import json
import sqlite3
import threading
import time
from pathlib import Path
from typing import Any

from .events import Event

SCHEMA = """
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY, created REAL, last_active REAL, summary TEXT DEFAULT '', turns TEXT DEFAULT '[]'
);
CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY, session_id TEXT, prompt TEXT, status TEXT, answer TEXT, error TEXT,
  steps_used INTEGER DEFAULT 0, max_steps INTEGER, models TEXT DEFAULT '[]', usage TEXT DEFAULT '{}',
  created REAL, finished REAL
);
CREATE TABLE IF NOT EXISTS steps (
  run_id TEXT, idx INTEGER, call_id TEXT, tool TEXT, args TEXT, status TEXT, summary TEXT,
  result_preview TEXT, files TEXT DEFAULT '[]', started REAL, finished REAL,
  PRIMARY KEY (run_id, idx)
);
CREATE TABLE IF NOT EXISTS events (
  run_id TEXT, seq INTEGER, type TEXT, data TEXT, ts REAL, session_id TEXT, PRIMARY KEY (run_id, seq)
);
CREATE INDEX IF NOT EXISTS idx_runs_session ON runs(session_id);
"""


class RunStore:
    def __init__(self, path: str | Path) -> None:
        Path(path).parent.mkdir(parents=True, exist_ok=True)
        self._db = sqlite3.connect(str(path), check_same_thread=False, isolation_level=None)
        self._db.row_factory = sqlite3.Row
        self._lock = threading.Lock()
        with self._lock:
            self._db.execute("PRAGMA journal_mode=WAL")
            self._db.executescript(SCHEMA)

    def _exec(self, sql: str, params: tuple[Any, ...] = ()) -> sqlite3.Cursor:
        with self._lock:
            return self._db.execute(sql, params)

    # ---------------------------------------------------------------- sessions
    def save_session(self, sid: str, summary: str, turns: list[dict[str, Any]]) -> None:
        now = time.time()
        self._exec(
            "INSERT INTO sessions (id, created, last_active, summary, turns) VALUES (?,?,?,?,?) "
            "ON CONFLICT(id) DO UPDATE SET last_active=excluded.last_active, summary=excluded.summary, turns=excluded.turns",
            (sid, now, now, summary, json.dumps(turns)),
        )

    def touch_session(self, sid: str) -> None:
        self._exec("UPDATE sessions SET last_active=? WHERE id=?", (time.time(), sid))

    def load_session(self, sid: str) -> dict[str, Any] | None:
        row = self._exec("SELECT * FROM sessions WHERE id=?", (sid,)).fetchone()
        if not row:
            return None
        return {"id": row["id"], "summary": row["summary"], "turns": json.loads(row["turns"]), "last_active": row["last_active"]}

    def expired_sessions(self, older_than: float) -> list[str]:
        return [r["id"] for r in self._exec("SELECT id FROM sessions WHERE last_active < ?", (older_than,)).fetchall()]

    def delete_session(self, sid: str) -> None:
        self._exec("DELETE FROM sessions WHERE id=?", (sid,))

    # ---------------------------------------------------------------- runs
    def create_run(self, run_id: str, session_id: str, prompt: str, max_steps: int) -> None:
        self._exec(
            "INSERT INTO runs (id, session_id, prompt, status, max_steps, created) VALUES (?,?,?,?,?,?)",
            (run_id, session_id, prompt, "running", max_steps, time.time()),
        )

    def update_run(self, run_id: str, **fields: Any) -> None:
        if not fields:
            return
        for k in ("models", "usage"):
            if k in fields and not isinstance(fields[k], str):
                fields[k] = json.dumps(fields[k])
        cols = ", ".join(f"{k}=?" for k in fields)
        self._exec(f"UPDATE runs SET {cols} WHERE id=?", (*fields.values(), run_id))

    def get_run(self, run_id: str) -> dict[str, Any] | None:
        row = self._exec("SELECT * FROM runs WHERE id=?", (run_id,)).fetchone()
        if not row:
            return None
        d = dict(row)
        d["models"] = json.loads(d.get("models") or "[]")
        d["usage"] = json.loads(d.get("usage") or "{}")
        d["steps"] = self.get_steps(run_id)
        return d

    def list_runs(self, session_id: str) -> list[dict[str, Any]]:
        rows = self._exec(
            "SELECT id, prompt, status, created, finished FROM runs WHERE session_id=? ORDER BY created", (session_id,)
        ).fetchall()
        return [dict(r) for r in rows]

    def mark_interrupted(self) -> int:
        """At startup: runs that were in progress when the engine stopped can't continue."""
        cur = self._exec(
            "UPDATE runs SET status='interrupted', error='engine restarted while running', finished=? WHERE status IN ('running','waiting')",
            (time.time(),),
        )
        return cur.rowcount

    # ---------------------------------------------------------------- steps
    def save_step(self, run_id: str, idx: int, **f: Any) -> None:
        self._exec(
            "INSERT INTO steps (run_id, idx, call_id, tool, args, status, summary, result_preview, files, started, finished) "
            "VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(run_id, idx) DO UPDATE SET "
            "status=excluded.status, summary=excluded.summary, result_preview=excluded.result_preview, "
            "files=excluded.files, finished=excluded.finished",
            (
                run_id,
                idx,
                f.get("call_id"),
                f.get("tool"),
                json.dumps(f.get("args")),
                f.get("status"),
                f.get("summary"),
                f.get("result_preview"),
                json.dumps(f.get("files") or []),
                f.get("started"),
                f.get("finished"),
            ),
        )

    def get_steps(self, run_id: str) -> list[dict[str, Any]]:
        rows = self._exec("SELECT * FROM steps WHERE run_id=? ORDER BY idx", (run_id,)).fetchall()
        out = []
        for r in rows:
            d = dict(r)
            d["args"] = json.loads(d["args"]) if d["args"] else None
            d["files"] = json.loads(d["files"] or "[]")
            out.append(d)
        return out

    # ---------------------------------------------------------------- events
    def add_event(self, ev: Event) -> None:
        self._exec(
            "INSERT OR REPLACE INTO events (run_id, seq, type, data, ts, session_id) VALUES (?,?,?,?,?,?)",
            (ev.run_id, ev.seq, ev.type, json.dumps(ev.data, default=str), ev.ts, ev.session_id),
        )

    def get_events(self, run_id: str) -> list[Event]:
        rows = self._exec("SELECT * FROM events WHERE run_id=? ORDER BY seq", (run_id,)).fetchall()
        return [Event(type=r["type"], run_id=r["run_id"], session_id=r["session_id"], seq=r["seq"], data=json.loads(r["data"]), ts=r["ts"]) for r in rows]

    def close(self) -> None:
        with self._lock:
            self._db.close()
