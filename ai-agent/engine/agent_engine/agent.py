"""Agent: the one object a project creates. It wires every part together.

    agent = Agent.from_yaml("agent.yaml")

    @agent.tool
    def get_exchange_rate(currency: str) -> float:
        '''Current rate of a currency against USD.'''
        ...

    result = agent.run("How many TVs are in stock?")          # simple, blocking
    result = await agent.arun("…", session_id="chat-42")       # async, with a session

For servers/UIs (non-blocking, with live events and approvals):
    run_id, session_id = await agent.start_run("…")
    async for ev in agent.events(run_id): ...
    agent.answer(interaction_id, "approve")
"""

from __future__ import annotations

import asyncio
import logging
import threading
import uuid
from pathlib import Path
from typing import Any, AsyncIterator, Awaitable, Callable

from .config import AgentConfig
from .events import Event, EventBus
from .interactions import InteractionHandler, InteractionManager
from .llm import LLM, LLMClient
from .masking import Masker
from .run_store import RunStore
from .runner import Runner, RunResult
from .session import SessionManager
from .tools.base import Tool, function_to_tool
from .tools.registry import ToolRegistry


class SessionBusyError(Exception):
    """The session is already working on a prompt."""


class Agent:
    def __init__(
        self,
        config: AgentConfig,
        *,
        interaction_handler: InteractionHandler | None = None,
        on_event: Callable[[Event], Awaitable[None] | None] | None = None,
        llm: LLM | None = None,
    ) -> None:
        self.config = config
        self.log = logging.getLogger(f"agent_engine.{config.name}")
        data = Path(config.data_dir)
        data.mkdir(parents=True, exist_ok=True)

        self.store = RunStore(data / "engine.db")
        n = self.store.mark_interrupted()
        if n:
            self.log.warning("%d runs were interrupted by a restart", n)
        self.bus = EventBus(self.store, on_event)
        self.interactions = InteractionManager(self.bus, config.limits.interaction_timeout, interaction_handler)
        self.llm: LLM = llm or LLMClient(config.models)
        self.masker = Masker(config.masked_fields)
        self.registry = ToolRegistry(config.tools)

        self.sandbox: Any = None
        if config.sandbox.enabled:
            from .sandbox.docker import SandboxManager

            self.sandbox = SandboxManager(config.sandbox)
        self.sessions = SessionManager(config, self.store, self.sandbox)
        self.runner = Runner(self)
        self._tasks: dict[str, asyncio.Task[RunResult]] = {}
        self._started = False
        self._loop_thread: tuple[asyncio.AbstractEventLoop, threading.Thread] | None = None
        self._register_builtins()

    @classmethod
    def from_yaml(cls, path: str | Path, **kw: Any) -> "Agent":
        return cls(AgentConfig.from_yaml(path), **kw)

    # ------------------------------------------------------------------ tools
    def _register_builtins(self) -> None:
        from .tools.builtin.notify import make_ask_user, make_show_to_user

        cfg = self.config
        self.registry.register(make_show_to_user())
        self.registry.register(make_ask_user(cfg.limits.interaction_timeout))
        if cfg.firestore.enabled:
            from .connectors.firestore.tools import make_firestore_tools

            for t in make_firestore_tools(cfg.firestore, self.masker):
                self.registry.register(t)
        if cfg.email.enabled:
            from .tools.builtin.email import make_send_email

            self.registry.register(make_send_email(cfg.email))
        if self.sandbox is not None:
            from .tools.builtin.python_runner import make_run_python

            self.registry.register(make_run_python())
        if cfg.remote_tools:
            from .tools.remote import make_remote_tool

            for rc in cfg.remote_tools:
                self.registry.register(make_remote_tool(rc))

    def tool(self, func: Callable[..., Any] | None = None, **kw: Any) -> Any:
        """Decorator: register a project tool. Same options as agent_engine.tool.

        A tool with the same name as a built-in replaces the built-in.
        """

        def wrap(f: Callable[..., Any]) -> Tool:
            return self.registry.register(function_to_tool(f, **kw))

        return wrap(func) if func is not None else wrap

    def add_tool(self, t: Tool) -> Tool:
        return self.registry.register(t)

    def tools_info(self) -> list[dict[str, Any]]:
        return [
            {"name": t.name, "description": t.description, "enabled": t.enabled, "requires_approval": t.requires_approval, "timeout": t.timeout, "soft_timeout": t.soft_timeout, "parameters": t.parameters}
            for t in self.registry.all()
        ]

    # ------------------------------------------------------------------ lifecycle
    async def start(self) -> None:
        """Check Docker, prepare the sandbox in the background, start session cleanup. Safe to call twice."""
        if self._started:
            return
        self._started = True
        if self.sandbox is not None and self.registry.is_enabled("run_python"):
            if await self.sandbox.available():
                self.sandbox.start_background()
            else:
                self.log.warning("run_python disabled: %s", self.sandbox.error)
                self.registry.get("run_python").enabled = False  # type: ignore[union-attr]
        self.sessions.start_cleanup_loop()

    async def aclose(self) -> None:
        for t in list(self._tasks.values()):
            t.cancel()
        if self._tasks:
            await asyncio.gather(*self._tasks.values(), return_exceptions=True)
        await self.sessions.close()
        if self.sandbox is not None:
            await self.sandbox.close()
        self._started = False

    # ------------------------------------------------------------------ running
    async def arun(self, prompt: str, session_id: str | None = None) -> RunResult:
        """Run a prompt and wait for the result."""
        run_id, sid = await self.start_run(prompt, session_id)
        return await self._tasks[run_id]

    async def start_run(self, prompt: str, session_id: str | None = None) -> tuple[str, str]:
        """Start a prompt in the background. Returns (run_id, session_id) immediately."""
        await self.start()
        session = self.sessions.get_or_create(session_id)
        if session.lock.locked():
            raise SessionBusyError(f"session {session.id} is already working on a prompt")
        run_id = "r_" + uuid.uuid4().hex[:16]
        await session.lock.acquire()

        async def go() -> RunResult:
            try:
                return await self.runner.run(session, run_id, prompt)
            finally:
                session.lock.release()

        task = asyncio.get_running_loop().create_task(go())
        self._tasks[run_id] = task
        task.add_done_callback(lambda _t: self._tasks.pop(run_id, None))
        return run_id, session.id

    def run(self, prompt: str, session_id: str | None = None) -> RunResult:
        """Blocking version of arun() for scripts. Uses one private event loop thread."""
        if self._loop_thread is None:
            loop = asyncio.new_event_loop()
            th = threading.Thread(target=loop.run_forever, daemon=True, name="agent-engine-loop")
            th.start()
            self._loop_thread = (loop, th)
        loop = self._loop_thread[0]
        return asyncio.run_coroutine_threadsafe(self.arun(prompt, session_id), loop).result()

    def close(self) -> None:
        """Blocking version of aclose()."""
        if self._loop_thread is not None:
            loop, th = self._loop_thread
            asyncio.run_coroutine_threadsafe(self.aclose(), loop).result(timeout=120)
            loop.call_soon_threadsafe(loop.stop)
            th.join(timeout=10)
            self._loop_thread = None
        self.store.close()

    async def cancel_run(self, run_id: str) -> bool:
        t = self._tasks.get(run_id)
        if t is None:
            return False
        t.cancel()
        await asyncio.gather(t, return_exceptions=True)
        return True

    # ------------------------------------------------------------------ observing / answering
    def answer(self, interaction_id: str, choice: str, text: str | None = None) -> Any:
        """Answer a pending question (approve/reject, continue/stop, keep_waiting/stop, or text)."""
        return self.interactions.answer(interaction_id, choice, text)

    def get_run(self, run_id: str) -> dict[str, Any] | None:
        r = self.store.get_run(run_id)
        if r is not None:
            r["pending_interactions"] = [i.to_dict() for i in self.interactions.pending(run_id)]
            r["active"] = run_id in self._tasks
        return r

    def events(self, run_id: str, after_seq: int = 0) -> AsyncIterator[Event]:
        return self.bus.subscribe(run_id, after_seq)

    def is_active(self, run_id: str) -> bool:
        return run_id in self._tasks
