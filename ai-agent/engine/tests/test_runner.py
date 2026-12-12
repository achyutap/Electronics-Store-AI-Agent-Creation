from __future__ import annotations

import asyncio
import time

import pytest

from agent_engine import Answer
from agent_engine.llm import AllModelsFailedError


async def test_tool_call_then_final_answer(make_agent):
    agent, llm = make_agent([[("count_tvs", {"category": "TV"})], "There are 42 TVs."])

    @agent.tool
    def count_tvs(category: str) -> int:
        """Count products in a category."""
        return 42

    r = await agent.arun("how many tvs?")
    assert r.status == "done" and r.answer == "There are 42 TVs."
    assert [s["tool"] for s in r.steps] == ["count_tvs"] and r.steps[0]["status"] == "ok"
    tool_msg = llm.calls[1]["messages"][-1]
    assert tool_msg["role"] == "tool" and tool_msg["content"] == "42"
    # the step budget is in the system prompt
    assert "step 1 of 15" in llm.calls[0]["messages"][0]["content"]
    assert "step 2 of 15" in llm.calls[1]["messages"][0]["content"]
    await agent.aclose()


async def test_checkpoint_and_status_events(make_agent):
    events = []
    agent, _ = make_agent([[("show_to_user", {"message": "42 TVs in stock"})], "done"])
    agent.bus._on_event = lambda e: events.append(e)
    await agent.arun("x")
    types = [e.type for e in events]
    assert types[0] == "run_started" and types[-1] == "final"
    assert any(e.type == "checkpoint" and e.data["message"] == "42 TVs in stock" for e in events)
    assert "step_started" in types and "status" in types
    await agent.aclose()


@pytest.mark.parametrize("choice,expected_status", [("approve", "ok"), ("reject", "rejected")])
async def test_approval(make_agent, choice, expected_status):
    seen = []

    async def handler(it):
        seen.append(it)
        return choice

    agent, llm = make_agent([[("delete_all", {})], "ok"], handler=handler)
    ran = []

    @agent.tool(requires_approval=True)
    def delete_all() -> str:
        """Dangerous."""
        ran.append(1)
        return "deleted"

    r = await agent.arun("x")
    assert seen[0].kind == "approval" and seen[0].details["tool"] == "delete_all"
    assert r.steps[0]["status"] == expected_status
    assert bool(ran) == (choice == "approve")
    if choice == "reject":
        assert "NOT EXECUTED" in llm.calls[1]["messages"][-1]["content"]
    await agent.aclose()


async def test_approval_via_answer_api_and_default_on_timeout(make_agent):
    agent, _ = make_agent([[("act", {})], [("act", {})], "ok"], limits={"interaction_timeout": 0.3})

    @agent.tool(requires_approval=True)
    def act() -> str:
        """Do."""
        return "done"

    run_id, _ = await agent.start_run("x")
    async for ev in agent.events(run_id):
        if ev.type == "interaction_required":
            if ev.data["kind"] == "approval" and not hasattr(agent, "_answered"):
                agent._answered = True
                agent.answer(ev.data["id"], "approve")
            # second approval: nobody answers -> default reject after 0.3s
        if ev.type == "final":
            break
    run = agent.get_run(run_id)
    assert [s["status"] for s in run["steps"]] == ["ok", "rejected"]
    await agent.aclose()


async def test_max_steps_ask_continue_then_stop_summarize(make_agent):
    answers = iter(["continue", "stop"])

    async def handler(it):
        assert it.kind == "step_limit"
        return next(answers)

    script = [[("noop", {})]] * 4 + ["Summary: did 4 noops, not finished."]
    agent, llm = make_agent(script, handler=handler, limits={"max_steps": 2, "step_extension": 2})

    @agent.tool
    def noop() -> str:
        """Nothing."""
        return "ok"

    r = await agent.arun("x")
    assert r.status == "incomplete" and r.answer.startswith("Summary")
    assert len(r.steps) == 4
    assert llm.calls[-1]["tool_choice"] == "none"
    await agent.aclose()


async def test_soft_timeout_stop_and_hard_timeout(make_agent):
    async def handler(it):
        return "stop"

    agent, llm = make_agent([[("slow", {})], [("slow2", {})], "ok"], handler=handler)

    @agent.tool(timeout=5, soft_timeout=0.2)
    async def slow() -> str:
        """Slow."""
        await asyncio.sleep(10)
        return "never"

    @agent.tool(timeout=0.3)
    async def slow2() -> str:
        """Slow too."""
        await asyncio.sleep(10)
        return "never"

    t = time.time()
    r = await agent.arun("x")
    assert time.time() - t < 3
    assert [s["status"] for s in r.steps] == ["stopped", "timeout"]
    await agent.aclose()


async def test_soft_timeout_keep_waiting(make_agent):
    async def handler(it):
        return "keep_waiting"

    agent, _ = make_agent([[("slow", {})], "ok"], handler=handler)

    @agent.tool(timeout=5, soft_timeout=0.1)
    async def slow() -> str:
        """Slow."""
        await asyncio.sleep(0.4)
        return "finished"

    r = await agent.arun("x")
    assert r.steps[0]["status"] == "ok"
    await agent.aclose()


async def test_errors_are_returned_to_the_ai(make_agent):
    agent, llm = make_agent([[("nope", {}), ("boom", {}), ("boom", {"bad": 1})], "ok"])

    @agent.tool
    def boom() -> str:
        """Fails."""
        raise ValueError("kaput")

    r = await agent.arun("x")
    msgs = [m["content"] for m in llm.calls[1]["messages"] if m["role"] == "tool"]
    assert "no tool named 'nope'" in msgs[0]
    assert "ValueError: kaput" in msgs[1]
    assert "Invalid arguments" in msgs[2]
    assert r.status == "done"
    await agent.aclose()


async def test_ask_user(make_agent):
    async def handler(it):
        assert it.kind == "ask_user" and it.allow_text
        return "boss@example.com"

    agent, llm = make_agent([[("ask_user", {"question": "Which email?"})], "ok"], handler=handler)
    await agent.arun("email my boss")
    assert "boss@example.com" in llm.calls[1]["messages"][-1]["content"]
    await agent.aclose()


async def test_session_follow_up_keeps_history_and_files(make_agent):
    agent, llm = make_agent(["The answer is 42.", "Pie chart done."])
    r1 = await agent.arun("count tvs", session_id="chat1")
    agent.sessions.get_or_create("chat1").workspace.path("result_1.csv").write_text("a,b\n1,2")
    r2 = await agent.arun("make it a pie chart", session_id="chat1")
    msgs = llm.calls[1]["messages"]
    assert msgs[1] == {"role": "user", "content": "count tvs"}
    assert msgs[2]["content"].startswith("The answer is 42.")
    assert "result_1.csv" in msgs[0]["content"]
    assert r1.session_id == r2.session_id == "chat1"
    # another session sees nothing of chat1
    await agent.arun("hello", session_id="chat2")
    assert len(llm.calls[2]["messages"]) == 2
    await agent.aclose()


async def test_session_busy(make_agent):
    from agent_engine import SessionBusyError

    agent, _ = make_agent([[("wait", {})], "ok"])

    @agent.tool
    async def wait() -> str:
        """Wait."""
        await asyncio.sleep(0.3)
        return "ok"

    await agent.start_run("a", session_id="s")
    with pytest.raises(SessionBusyError):
        await agent.start_run("b", session_id="s")
    await agent.aclose()


async def test_all_models_failed(make_agent):
    agent, _ = make_agent([AllModelsFailedError([("m", "down")])])
    r = await agent.arun("x")
    assert r.status == "failed" and "not available" in r.answer
    await agent.aclose()


async def test_cancel(make_agent):
    agent, _ = make_agent([[("wait", {})], "ok"])

    @agent.tool
    async def wait() -> str:
        """Wait."""
        await asyncio.sleep(5)
        return "ok"

    run_id, _ = await agent.start_run("x")
    await asyncio.sleep(0.1)
    assert await agent.cancel_run(run_id)
    assert agent.get_run(run_id)["status"] == "cancelled"
    await agent.aclose()


async def test_masking_applies_to_tool_results(make_agent):
    agent, llm = make_agent([[("users", {})], "ok"], masked_fields=["password"])

    @agent.tool
    def users() -> list:
        """Users."""
        return [{"name": "a", "password": "secret"}]

    await agent.arun("x")
    content = llm.calls[1]["messages"][-1]["content"]
    assert "secret" not in content and "[hidden]" in content
    await agent.aclose()


async def test_handler_answer_object(make_agent):
    async def handler(it):
        return Answer(choice="reject", text="not now")

    agent, llm = make_agent([[("act", {})], "ok"], handler=handler)

    @agent.tool(requires_approval=True)
    def act() -> str:
        """Do."""
        return "x"

    await agent.arun("x")
    assert "not now" in llm.calls[1]["messages"][-1]["content"]
    await agent.aclose()
