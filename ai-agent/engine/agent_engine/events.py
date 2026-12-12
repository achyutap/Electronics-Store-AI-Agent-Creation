"""Live events: how a project's UI sees what is happening right now.

Event types (the `type` field):
  run_started          a prompt began
  status               dim progress line, e.g. "Querying products…" (not part of the answer)
  checkpoint           partial result the AI chose to show (show_to_user tool)
  note                 text the AI wrote alongside tool calls (its "thinking aloud")
  step_started         a tool call began: full arguments (the exact query/script/email)
  step_finished        a tool call ended: status, short summary, result preview, files
  interaction_required the engine is paused waiting for the user (approve / continue / answer)
  interaction_resolved the user (or the default after a timeout) answered
  artifact             a new file the user may want (chart, csv)
  final                the run ended: status + final answer
  error                something went wrong

Subscribers get past events first (replay), then live ones, so a UI that connects
late still sees everything.
"""

from __future__ import annotations

import asyncio
import time
from dataclasses import asdict, dataclass, field
from typing import Any, AsyncIterator, Awaitable, Callable

TERMINAL = "final"


@dataclass
class Event:
    type: str
    run_id: str
    session_id: str
    seq: int
    data: dict[str, Any] = field(default_factory=dict)
    ts: float = field(default_factory=time.time)

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


class EventBus:
    def __init__(self, store: Any = None, on_event: Callable[[Event], Awaitable[None] | None] | None = None) -> None:
        self._history: dict[str, list[Event]] = {}
        self._subscribers: dict[str, list[asyncio.Queue[Event]]] = {}
        self._store = store
        self._on_event = on_event

    async def publish(self, run_id: str, session_id: str, type_: str, data: dict[str, Any] | None = None) -> Event:
        hist = self._history.setdefault(run_id, [])
        ev = Event(type=type_, run_id=run_id, session_id=session_id, seq=len(hist) + 1, data=data or {})
        hist.append(ev)
        if self._store is not None:
            self._store.add_event(ev)
        for q in self._subscribers.get(run_id, []):
            q.put_nowait(ev)
        if self._on_event is not None:
            r = self._on_event(ev)
            if asyncio.iscoroutine(r):
                await r
        return ev

    def history(self, run_id: str) -> list[Event]:
        if run_id in self._history:
            return list(self._history[run_id])
        if self._store is not None:
            return self._store.get_events(run_id)
        return []

    async def subscribe(self, run_id: str, after_seq: int = 0) -> AsyncIterator[Event]:
        """Yield past events then live ones, until the run's final event."""
        q: asyncio.Queue[Event] = asyncio.Queue()
        self._subscribers.setdefault(run_id, []).append(q)
        try:
            last = after_seq
            for ev in self.history(run_id):
                if ev.seq > last:
                    last = ev.seq
                    yield ev
                    if ev.type == TERMINAL:
                        return
            while True:
                ev = await q.get()
                if ev.seq <= last:
                    continue
                last = ev.seq
                yield ev
                if ev.type == TERMINAL:
                    return
        finally:
            subs = self._subscribers.get(run_id, [])
            if q in subs:
                subs.remove(q)

    def forget(self, run_id: str) -> None:
        """Drop in-memory history of a finished run (it stays in the store)."""
        self._history.pop(run_id, None)
