"""The agent loop: the heart of the engine.

    messages = [system prompt, earlier turns of this session, the new prompt]
    repeat:
        ask the AI (with the enabled tools' descriptions)
        no tool calls?  -> that's the final answer, stop
        for each tool call:
            needs approval? -> pause and ask the user
            run it (soft timeout -> ask "keep waiting?", hard timeout -> stop it)
            mask hidden fields, shrink big output, add the result to messages
        out of steps? -> ask "continue?" or write a summary of what is done

Every stage emits events so a UI can show live progress.
"""

from __future__ import annotations

import asyncio
import datetime as dt
import json
import time
from dataclasses import asdict, dataclass, field
from typing import TYPE_CHECKING, Any

from .llm import AllModelsFailedError, LLMResponse, ToolCall
from .session import Session
from .tools.base import ToolArgumentError, ToolContext
from .tools.output import format_output

if TYPE_CHECKING:
    from .agent import Agent

BASE_PROMPT = """You are an AI agent that completes the user's request by calling tools. You cannot touch any system yourself; tools do the real work and return results to you.

Rules:
- Use tools to get real data. Never invent data, numbers, ids or results.
- Think about the whole task first, then use as few steps as possible. When several tool calls are independent, request them together in one step.
- If a tool returns an error, read it, fix your arguments or try another way. Do not repeat the exact same failing call.
- If the user rejects an action, do not try it again; continue without it or explain what you could not do.
- When the whole task is done, reply with the final answer for the user in plain text, without calling any tool. Be concise and mention the key numbers or results."""


class ToolStopped(Exception):
    pass


class ToolTimedOut(Exception):
    pass


@dataclass
class RunResult:
    run_id: str
    session_id: str
    status: str  # done | incomplete | failed | cancelled | timed_out
    answer: str
    steps: list[dict[str, Any]] = field(default_factory=list)
    files: list[str] = field(default_factory=list)
    models: list[str] = field(default_factory=list)
    usage: dict[str, int] = field(default_factory=dict)
    error: str | None = None

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


class Runner:
    def __init__(self, agent: "Agent") -> None:
        self.a = agent

    # ------------------------------------------------------------------ main loop
    async def run(self, session: Session, run_id: str, prompt: str) -> RunResult:
        a = self.a
        cfg = a.config
        limits = cfg.limits
        sid = session.id
        state: dict[str, Any] = {
            "max_steps": limits.max_steps,
            "steps_used": 0,
            "tool_index": 0,
            "models": [],
            "usage": {"prompt_tokens": 0, "completion_tokens": 0},
            "step_lines": [],
        }
        before = session.workspace.snapshot()

        async def emit(type_: str, data: dict[str, Any]) -> None:
            await a.bus.publish(run_id, sid, type_, data)

        ctx = ToolContext(
            run_id=run_id,
            session_id=sid,
            workspace=session.workspace,
            config=cfg,
            emit=emit,
            ask=lambda **kw: self._ask(run_id, sid, **kw),
            sandbox=a.sandbox,
        )
        messages: list[dict[str, Any]] = [{"role": "system", "content": ""}, *session.history_messages(), {"role": "user", "content": prompt}]

        a.store.create_run(run_id, sid, prompt, limits.max_steps)
        await emit("run_started", {"prompt": prompt, "max_steps": limits.max_steps})

        status, answer, error = "failed", "", None
        try:
            async with asyncio.timeout(limits.run_timeout):
                status, answer = await self._loop(session, run_id, messages, state, ctx, emit)
        except TimeoutError:
            status, error = "timed_out", f"The run took longer than {limits.run_timeout:.0f} seconds and was stopped."
            answer = error
        except asyncio.CancelledError:
            status, answer, error = "cancelled", "The run was cancelled.", "cancelled"
        except AllModelsFailedError as e:
            status, error = "failed", str(e)
            answer = "Sorry, the AI service is not available right now. Please try again later."
        except Exception as e:  # a bug or an unexpected failure: report, don't crash the server
            status, error = "failed", f"{type(e).__name__}: {e}"
            answer = "Sorry, something went wrong while working on this request."
            a.log.exception("run %s failed", run_id)

        after = session.workspace.snapshot()
        files = [n for n, meta in after.items() if before.get(n) != meta]
        session.add_turn(prompt, answer, state["step_lines"], status)
        a.sessions.save(session)
        a.store.update_run(
            run_id,
            status=status,
            answer=answer,
            error=error,
            steps_used=state["steps_used"],
            max_steps=state["max_steps"],
            models=state["models"],
            usage=state["usage"],
            finished=time.time(),
        )
        result = RunResult(
            run_id=run_id,
            session_id=sid,
            status=status,
            answer=answer,
            steps=a.store.get_steps(run_id),
            files=files,
            models=sorted(set(state["models"])),
            usage=state["usage"],
            error=error,
        )
        await emit("final", {"status": status, "answer": answer, "files": files, "steps_used": state["steps_used"], "error": error})
        a.bus.forget(run_id)
        return result

    async def _loop(self, session: Session, run_id: str, messages: list[dict[str, Any]], state: dict[str, Any], ctx: ToolContext, emit: Any) -> tuple[str, str]:
        a = self.a
        limits = a.config.limits
        nudged = False
        while True:
            if state["steps_used"] >= state["max_steps"]:
                if limits.on_max_steps == "ask":
                    a.store.update_run(run_id, status="waiting")
                    ans = await self._ask(
                        run_id,
                        session.id,
                        kind="step_limit",
                        message=f"The AI used all {state['max_steps']} steps and is not finished yet. Give it {limits.step_extension} more steps?",
                        options=["continue", "stop"],
                        default="stop",
                        details={"steps_used": state["steps_used"]},
                    )
                    a.store.update_run(run_id, status="running")
                    if ans.choice == "continue":
                        state["max_steps"] += limits.step_extension
                        a.store.update_run(run_id, max_steps=state["max_steps"])
                        continue
                return "incomplete", await self._summarize(messages, state, emit)

            messages[0]["content"] = self._system_prompt(session, state)
            await emit("status", {"text": "Thinking…", "step": state["steps_used"] + 1, "max_steps": state["max_steps"]})
            resp = await a.llm.chat(messages, a.registry.schemas())
            self._account(resp, state)
            state["steps_used"] += 1

            if not resp.tool_calls:
                text = (resp.content or "").strip()
                if not text and not nudged:  # some small models reply with nothing; ask once more
                    nudged = True
                    messages.append({"role": "assistant", "content": ""})
                    messages.append({"role": "user", "content": "Please give your final answer to the user now."})
                    continue
                return "done", text or "(The AI returned an empty answer.)"

            messages.append(resp.assistant_message())
            if resp.content and resp.content.strip():
                await emit("note", {"text": resp.content.strip()})
            for call in resp.tool_calls:
                result_text = await self._call_tool(call, ctx, state, emit)
                messages.append({"role": "tool", "tool_call_id": call.id, "name": call.name, "content": result_text})

    # ------------------------------------------------------------------ one tool call
    async def _call_tool(self, call: ToolCall, ctx: ToolContext, state: dict[str, Any], emit: Any) -> str:
        a = self.a
        run_id, sid = ctx.run_id, ctx.session_id
        state["tool_index"] += 1
        idx = state["tool_index"]
        started = time.time()
        tool = a.registry.get(call.name)
        args = call.arguments

        def finish(status: str, summary: str, text: str, files: list[str] | None = None) -> dict[str, Any]:
            rec = {
                "index": idx,
                "call_id": call.id,
                "tool": call.name,
                "args": args if args is not None else call.raw_arguments,
                "status": status,
                "summary": summary,
                "result_preview": text[:4000],
                "files": files or [],
                "started": started,
                "finished": time.time(),
            }
            a.store.save_step(run_id, idx, **rec)
            state["step_lines"].append(f"{call.name}({_short_json(args, 150)}) -> {status}: {summary[:150]}")
            return rec

        if tool is None or not tool.enabled:
            msg = f"Error: there is no tool named '{call.name}'. Available tools: {', '.join(t.name for t in a.registry.enabled())}."
            rec = finish("error", "unknown tool", msg)
            await emit("step_finished", _event_step(rec, 0))
            return msg
        if args is None:
            msg = f"Error: the arguments for {call.name} were not valid JSON: {call.raw_arguments[:300]}"
            rec = finish("error", "invalid arguments", msg)
            await emit("step_finished", _event_step(rec, 0))
            return msg

        a.store.save_step(run_id, idx, call_id=call.id, tool=call.name, args=args, status="running", started=started)
        await emit("status", {"text": tool.status_text(args)})
        await emit("step_started", {"index": idx, "tool": call.name, "args": args, "requires_approval": tool.requires_approval})

        if tool.requires_approval:
            a.store.update_run(run_id, status="waiting")
            ans = await self._ask(
                run_id,
                sid,
                kind="approval",
                message=f"The AI wants to run '{call.name}'. Allow it?",
                options=["approve", "reject"],
                default="reject",
                details={"tool": call.name, "args": args},
            )
            a.store.update_run(run_id, status="running")
            if ans.choice != "approve":
                why = f" Reason: {ans.text}" if ans.text else ""
                by = "nobody answered in time, so it was rejected automatically" if ans.by == "default" else "the user rejected it"
                msg = f"NOT EXECUTED: {by}.{why} Do not retry this action; continue without it or tell the user."
                rec = finish("rejected", by, msg)
                await emit("step_finished", _event_step(rec, time.time() - started))
                return msg

        files: list[str] = []
        try:
            value = await self._run_with_timeouts(tool, args, ctx)
            value = a.masker.apply(value)
            out = format_output(value, ctx.workspace, a.config.limits, label="result")
            text, summary, status, files = out.text, out.summary, "ok", out.files
            for f in files:
                await emit("artifact", {"name": f, "kind": "data", "tool": call.name})
        except ToolStopped as e:
            text, summary, status = f"STOPPED: {e}. Try a faster approach (smaller query, less data) or tell the user.", str(e), "stopped"
        except ToolTimedOut as e:
            text, summary, status = f"TIMED OUT: {e}. Try a faster approach (smaller query, less data) or tell the user.", str(e), "timeout"
        except ToolArgumentError as e:
            text, summary, status = f"Error: {e}", "invalid arguments", "error"
        except Exception as e:
            text, summary, status = f"Error while running {call.name}: {type(e).__name__}: {e}", f"{type(e).__name__}: {e}"[:200], "error"
        rec = finish(status, summary, text, files)
        await emit("step_finished", _event_step(rec, time.time() - started))
        return text

    async def _run_with_timeouts(self, tool: Any, args: dict[str, Any], ctx: ToolContext) -> Any:
        """Run a tool; at the soft timeout ask the user, at the hard timeout always stop it."""
        loop = asyncio.get_running_loop()
        start = loop.time()
        task = asyncio.ensure_future(self.a.registry.execute(tool.name, args, ctx))
        hard = tool.timeout
        soft = tool.soft_timeout if tool.soft_timeout and tool.soft_timeout < hard else None
        try:
            if soft:
                done, _ = await asyncio.wait({task}, timeout=soft)
                if not done:
                    ask = asyncio.ensure_future(
                        self._ask(
                            ctx.run_id,
                            ctx.session_id,
                            kind="soft_timeout",
                            message=f"'{tool.name}' has been running for {soft:.0f}s. Keep waiting (up to {hard:.0f}s in total) or stop it?",
                            options=["keep_waiting", "stop"],
                            default="stop",
                            details={"tool": tool.name, "args": args, "elapsed": soft, "hard_timeout": hard},
                            timeout=max(hard - soft, 1),
                        )
                    )
                    done, _ = await asyncio.wait({task, ask}, return_when=asyncio.FIRST_COMPLETED)
                    if task in done:  # finished while the user was deciding
                        ask.cancel()
                        await asyncio.gather(ask, return_exceptions=True)
                        return task.result()
                    if ask.result().choice == "stop":
                        raise ToolStopped(f"stopped by the user after {loop.time() - start:.0f}s")
            remaining = hard - (loop.time() - start)
            if remaining <= 0:
                raise ToolTimedOut(f"'{tool.name}' did not finish within {hard:.0f}s")
            try:
                return await asyncio.wait_for(asyncio.shield(task), timeout=remaining)
            except asyncio.TimeoutError:
                raise ToolTimedOut(f"'{tool.name}' did not finish within {hard:.0f}s") from None
        finally:
            if not task.done():
                task.cancel()
                await asyncio.gather(task, return_exceptions=True)

    # ------------------------------------------------------------------ helpers
    async def _ask(self, run_id: str, session_id: str, **kw: Any) -> Any:
        return await self.a.interactions.ask(run_id, session_id, **kw)

    async def _summarize(self, messages: list[dict[str, Any]], state: dict[str, Any], emit: Any) -> str:
        await emit("status", {"text": "Step limit reached — summarizing progress…"})
        msgs = messages + [
            {
                "role": "user",
                "content": "You have reached the step limit, so you cannot call any more tools. Tell the user briefly: what was completed, the results so far, and what is still left to do.",
            }
        ]
        try:
            resp = await self.a.llm.chat(msgs, self.a.registry.schemas(), tool_choice="none")
            self._account(resp, state)
            if resp.content and resp.content.strip():
                return resp.content.strip()
        except AllModelsFailedError:
            pass
        done = "\n".join("- " + line for line in state["step_lines"][-10:])
        return "I reached the step limit before finishing. Steps completed:\n" + (done or "- none")

    def _system_prompt(self, session: Session, state: dict[str, Any]) -> str:
        reg = self.a.registry
        parts = [BASE_PROMPT]
        if reg.is_enabled("show_to_user"):
            parts.append(
                "- When a meaningful part of the task is finished (e.g. you found a number the user asked for), call show_to_user with a short, user-facing update before continuing. Do not use it for the final answer."
            )
        if reg.is_enabled("ask_user"):
            parts.append("- If the request is ambiguous and you cannot reasonably decide, call ask_user with one short question.")
        if reg.is_enabled("run_python"):
            parts.append(
                "- Big results are saved as files in your workspace and you get a preview. Use run_python (pandas, numpy, matplotlib available, no internet) to analyze files or make charts; save charts with plt.savefig('name.png')."
            )
        files = session.workspace.files()
        if files:
            names = ", ".join(str(f["name"]) for f in files[-40:])
            parts.append(f"\nFiles currently in your workspace: {names}")
        if session.summary:
            parts.append("\nSummary of earlier requests in this conversation:\n" + session.summary)
        parts.append(
            f"\nToday's date: {dt.date.today().isoformat()}.\n"
            f"Step budget: this is step {state['steps_used'] + 1} of {state['max_steps']}. One step = one reply from you (it may contain several tool calls)."
        )
        if self.a.config.system_prompt:
            parts.append("\nProject instructions:\n" + self.a.config.system_prompt.strip())
        return "\n".join(parts)

    @staticmethod
    def _account(resp: LLMResponse, state: dict[str, Any]) -> None:
        state["models"].append(resp.model)
        for k in ("prompt_tokens", "completion_tokens"):
            state["usage"][k] = state["usage"].get(k, 0) + int(resp.usage.get(k, 0) or 0)


def _event_step(rec: dict[str, Any], duration: float) -> dict[str, Any]:
    return {
        "index": rec["index"],
        "tool": rec["tool"],
        "args": rec["args"],
        "status": rec["status"],
        "summary": rec["summary"],
        "result_preview": rec["result_preview"][:2000],
        "files": rec["files"],
        "duration": round(duration, 3),
    }


def _short_json(v: Any, n: int) -> str:
    s = json.dumps(v, ensure_ascii=False, default=str) if v is not None else ""
    return s if len(s) <= n else s[: n - 1] + "…"
