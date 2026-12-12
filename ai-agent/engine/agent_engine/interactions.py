"""Pausing a run to ask the user something, then continuing with the answer.

One mechanism covers every situation where a person must decide:

  kind          when                                   options (default first-listed below)
  approval      a tool marked requires_approval runs   approve / reject          (default: reject)
  step_limit    the run used all its steps             continue / stop           (default: stop)
  soft_timeout  a tool is running longer than usual    keep_waiting / stop       (default: stop)
  ask_user      the AI asked a clarifying question     free text answer          (default: no answer)

How it works: the run creates an Interaction and awaits an asyncio Future. A UI
receives the `interaction_required` event and calls answer(). If nobody answers
within `interaction_timeout`, the default is used, so runs never hang forever.

Library users can instead pass an `interaction_handler` (e.g. a console prompt).
"""

from __future__ import annotations

import asyncio
import time
import uuid
from dataclasses import asdict, dataclass, field
from typing import Any, Awaitable, Callable

from .events import EventBus


@dataclass
class Interaction:
    id: str
    run_id: str
    session_id: str
    kind: str
    message: str
    options: list[str]
    default: str
    details: dict[str, Any] = field(default_factory=dict)
    allow_text: bool = False
    timeout: float = 600
    created: float = field(default_factory=time.time)

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass
class Answer:
    choice: str
    text: str | None = None
    by: str = "user"  # "user" or "default"


InteractionHandler = Callable[[Interaction], Awaitable[Any]]


class InteractionManager:
    def __init__(self, bus: EventBus, default_timeout: float, handler: InteractionHandler | None = None) -> None:
        self.bus = bus
        self.default_timeout = default_timeout
        self.handler = handler
        self._pending: dict[str, tuple[Interaction, asyncio.Future[Answer]]] = {}

    async def ask(
        self,
        run_id: str,
        session_id: str,
        kind: str,
        message: str,
        options: list[str],
        default: str,
        details: dict[str, Any] | None = None,
        allow_text: bool = False,
        timeout: float | None = None,
    ) -> Answer:
        it = Interaction(
            id="int_" + uuid.uuid4().hex[:12],
            run_id=run_id,
            session_id=session_id,
            kind=kind,
            message=message,
            options=options,
            default=default,
            details=details or {},
            allow_text=allow_text,
            timeout=timeout if timeout is not None else self.default_timeout,
        )
        fut: asyncio.Future[Answer] = asyncio.get_running_loop().create_future()
        self._pending[it.id] = (it, fut)
        await self.bus.publish(run_id, session_id, "interaction_required", it.to_dict())
        try:
            if self.handler is not None:
                ans = await asyncio.wait_for(self._from_handler(it), timeout=it.timeout)
            else:
                ans = await asyncio.wait_for(asyncio.shield(fut), timeout=it.timeout)
        except asyncio.TimeoutError:
            ans = Answer(choice=default, by="default")
        except asyncio.CancelledError:
            # the question became pointless (e.g. the slow tool finished, or the run was cancelled)
            self._pending.pop(it.id, None)
            await self.bus.publish(run_id, session_id, "interaction_resolved", {"id": it.id, "kind": kind, "choice": "cancelled", "text": None, "by": "system"})
            raise
        finally:
            self._pending.pop(it.id, None)
        await self.bus.publish(
            run_id, session_id, "interaction_resolved", {"id": it.id, "kind": kind, "choice": ans.choice, "text": ans.text, "by": ans.by}
        )
        return ans

    async def _from_handler(self, it: Interaction) -> Answer:
        assert self.handler is not None
        r = await self.handler(it)
        if isinstance(r, Answer):
            return r
        if isinstance(r, tuple):
            return Answer(choice=r[0], text=r[1] if len(r) > 1 else None)
        if it.allow_text and r not in it.options:
            return Answer(choice="answer", text=str(r))
        return Answer(choice=str(r))

    def answer(self, interaction_id: str, choice: str, text: str | None = None) -> Interaction:
        """Called by the UI/API. Raises KeyError if unknown, ValueError if the choice is invalid."""
        it, fut = self._pending[interaction_id]
        valid = list(it.options) + (["answer"] if it.allow_text else [])
        if choice not in valid:
            raise ValueError(f"choice must be one of {valid}")
        if not fut.done():
            fut.set_result(Answer(choice=choice, text=text))
        return it

    def get(self, interaction_id: str) -> Interaction | None:
        p = self._pending.get(interaction_id)
        return p[0] if p else None

    def pending(self, run_id: str | None = None) -> list[Interaction]:
        return [it for it, _ in self._pending.values() if run_id is None or it.run_id == run_id]
