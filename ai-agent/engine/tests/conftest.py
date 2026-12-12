from __future__ import annotations

import json
from typing import Any

import pytest

from agent_engine import Agent, AgentConfig
from agent_engine.llm import LLMResponse, ToolCall


class FakeLLM:
    """Replays scripted AI replies. Each item: a string (final answer) or a list of (tool, args)."""

    def __init__(self, script: list[Any]) -> None:
        self.script = list(script)
        self.calls: list[dict[str, Any]] = []

    async def chat(self, messages: list[dict[str, Any]], tools: list[dict[str, Any]], tool_choice: str = "auto") -> LLMResponse:
        self.calls.append({"messages": json.loads(json.dumps(messages, default=str)), "tools": tools, "tool_choice": tool_choice})
        if not self.script:
            return LLMResponse(content="(script exhausted)", tool_calls=[], model="fake")
        item = self.script.pop(0)
        if isinstance(item, Exception):
            raise item
        if isinstance(item, str):
            return LLMResponse(content=item, tool_calls=[], model="fake")
        calls = [ToolCall(id=f"c{len(self.calls)}_{i}", name=n, arguments=a, raw_arguments=json.dumps(a)) for i, (n, a) in enumerate(item)]
        return LLMResponse(content=None, tool_calls=calls, model="fake", usage={"prompt_tokens": 10, "completion_tokens": 5})


@pytest.fixture
def make_agent(tmp_path):
    agents: list[Agent] = []

    def factory(script: list[Any], handler: Any = None, **cfg: Any) -> tuple[Agent, FakeLLM]:
        cfg.setdefault("sandbox", {"enabled": False})
        config = AgentConfig.model_validate({"models": ["fake/model"], "data_dir": str(tmp_path / "data"), **cfg})
        llm = FakeLLM(script)
        a = Agent(config, llm=llm, interaction_handler=handler)
        agents.append(a)
        return a, llm

    yield factory
    for a in agents:
        a.store.close()
