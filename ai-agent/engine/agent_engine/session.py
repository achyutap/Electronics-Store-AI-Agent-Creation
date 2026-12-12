"""Sessions: consecutive prompts that belong together (like one chat thread).

A session owns:
  * history  - earlier prompts and answers, so "now make it a pie chart" makes sense
  * workspace - its own folder of files (query results, charts)
  * sandbox  - at most one Docker container, created only when Python is first used

Keeping history small: the last `keep_turns` prompts are kept in detail (prompt,
answer, which tools ran, which files exist). Older turns are squeezed into a short
text summary. No AI call is needed for this, so it costs nothing.

Different users (or chats) use different session ids, so they never see each
other's history or files. Idle sessions are deleted after `idle_timeout_minutes`.
"""

from __future__ import annotations

import asyncio
import logging
import re
import time
import uuid
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from .config import AgentConfig
from .run_store import RunStore
from .workspace import Workspace

log = logging.getLogger("agent_engine.session")
SESSION_ID = re.compile(r"[A-Za-z0-9_-]{1,64}")
SUMMARY_MAX_CHARS = 3000


@dataclass
class Session:
    id: str
    workspace: Workspace
    keep_turns: int
    turns: list[dict[str, Any]] = field(default_factory=list)
    summary: str = ""
    lock: asyncio.Lock = field(default_factory=asyncio.Lock)  # one active run per session

    def history_messages(self) -> list[dict[str, Any]]:
        msgs: list[dict[str, Any]] = []
        for t in self.turns:
            msgs.append({"role": "user", "content": t["prompt"]})
            extra = []
            if t.get("steps"):
                extra.append("Tools I used: " + "; ".join(t["steps"]))
            if t.get("status") and t["status"] != "done":
                extra.append(f"(This request ended with status: {t['status']})")
            answer = t.get("answer") or "(no answer)"
            msgs.append({"role": "assistant", "content": answer + ("\n\n[" + " | ".join(extra) + "]" if extra else "")})
        return msgs

    def add_turn(self, prompt: str, answer: str, steps: list[str], status: str) -> None:
        self.turns.append({"prompt": prompt, "answer": answer, "steps": steps[-15:], "status": status})
        while len(self.turns) > self.keep_turns:
            old = self.turns.pop(0)
            line = f"- User asked: {_cut(old['prompt'], 200)} -> Answer: {_cut(old.get('answer') or '', 300)}"
            self.summary = (self.summary + "\n" + line).strip()
            while len(self.summary) > SUMMARY_MAX_CHARS and "\n" in self.summary:
                self.summary = self.summary.split("\n", 1)[1]


class SessionManager:
    def __init__(self, config: AgentConfig, store: RunStore, sandbox: Any = None) -> None:
        self.config = config
        self.store = store
        self.sandbox = sandbox
        self.root = Path(config.data_dir) / "workspaces"
        self._sessions: dict[str, Session] = {}
        self._cleanup_task: asyncio.Task[None] | None = None

    def get_or_create(self, session_id: str | None = None) -> Session:
        if session_id is None:
            session_id = "s_" + uuid.uuid4().hex[:16]
        if not SESSION_ID.fullmatch(session_id):
            raise ValueError("session_id may only contain letters, digits, _ and - (max 64)")
        s = self._sessions.get(session_id)
        if s is None:
            saved = self.store.load_session(session_id)
            s = Session(
                id=session_id,
                workspace=Workspace(self.root / session_id),
                keep_turns=self.config.session.keep_turns,
                turns=saved["turns"] if saved else [],
                summary=saved["summary"] if saved else "",
            )
            self._sessions[session_id] = s
            if not saved:
                self.store.save_session(s.id, s.summary, s.turns)
        self.store.touch_session(session_id)
        return s

    def exists(self, session_id: str) -> bool:
        return session_id in self._sessions or self.store.load_session(session_id) is not None

    def save(self, s: Session) -> None:
        self.store.save_session(s.id, s.summary, s.turns)

    async def delete(self, session_id: str) -> None:
        s = self._sessions.pop(session_id, None)
        if self.sandbox is not None:
            await self.sandbox.release(session_id)
        (s.workspace if s else Workspace(self.root / session_id)).delete()
        self.store.delete_session(session_id)

    async def cleanup_expired(self) -> list[str]:
        cutoff = time.time() - self.config.session.idle_timeout_minutes * 60
        removed = []
        for sid in self.store.expired_sessions(cutoff):
            s = self._sessions.get(sid)
            if s is not None and s.lock.locked():
                continue  # a run is still going
            await self.delete(sid)
            removed.append(sid)
        if removed:
            log.info("removed %d idle sessions", len(removed))
        return removed

    def start_cleanup_loop(self, every_seconds: float = 60) -> None:
        async def loop() -> None:
            while True:
                await asyncio.sleep(every_seconds)
                try:
                    await self.cleanup_expired()
                except Exception:
                    log.exception("session cleanup failed")

        if self._cleanup_task is None:
            self._cleanup_task = asyncio.get_running_loop().create_task(loop())

    async def close(self) -> None:
        if self._cleanup_task:
            self._cleanup_task.cancel()
            self._cleanup_task = None


def _cut(s: str, n: int) -> str:
    s = " ".join(s.split())
    return s if len(s) <= n else s[: n - 1] + "…"
