from __future__ import annotations

from types import SimpleNamespace

import litellm
import pytest

from agent_engine.config import ModelConfig
from agent_engine.llm import AllModelsFailedError, LLMClient


def fake_response(content=None, tool_calls=None):
    msg = SimpleNamespace(content=content, tool_calls=tool_calls)
    return SimpleNamespace(choices=[SimpleNamespace(message=msg)], usage=SimpleNamespace(prompt_tokens=3, completion_tokens=2))


async def test_fallback_to_second_model(monkeypatch):
    tried = []

    async def acompletion(**kw):
        tried.append(kw["model"])
        if kw["model"] == "groq/a":
            raise litellm.RateLimitError("slow down", llm_provider="groq", model="a")
        return fake_response(
            tool_calls=[SimpleNamespace(id="t1", function=SimpleNamespace(name="x", arguments='{"a": 1}'))]
        )

    monkeypatch.setattr(litellm, "acompletion", acompletion)
    client = LLMClient([ModelConfig(model="groq/a", max_retries=1), ModelConfig(model="gemini/b")])
    r = await client.chat([{"role": "user", "content": "hi"}], [])
    assert tried == ["groq/a", "groq/a", "gemini/b"]  # one retry, then fallback
    assert r.model == "gemini/b" and r.tool_calls[0].arguments == {"a": 1}


async def test_bad_json_arguments_are_kept_raw(monkeypatch):
    async def acompletion(**kw):
        return fake_response(tool_calls=[SimpleNamespace(id="t1", function=SimpleNamespace(name="x", arguments="{oops"))])

    monkeypatch.setattr(litellm, "acompletion", acompletion)
    r = await LLMClient([ModelConfig(model="m")]).chat([], [])
    assert r.tool_calls[0].arguments is None and r.tool_calls[0].raw_arguments == "{oops"


async def test_all_fail(monkeypatch):
    async def acompletion(**kw):
        raise litellm.AuthenticationError("bad key", llm_provider="x", model="m")

    monkeypatch.setattr(litellm, "acompletion", acompletion)
    with pytest.raises(AllModelsFailedError) as e:
        await LLMClient([ModelConfig(model="m1"), ModelConfig(model="m2")]).chat([], [])
    assert [m for m, _ in e.value.errors] == ["m1", "m2"]
