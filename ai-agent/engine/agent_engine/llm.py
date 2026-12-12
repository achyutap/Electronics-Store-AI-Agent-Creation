"""Talking to the AI, whichever provider it is.

LiteLLM gives one function (acompletion) for 100+ providers, all in the OpenAI
message format. This module adds:
  * a fallback chain: try model 1, retry on temporary errors, then model 2, ...
  * normalised tool calls: [ToolCall(id, name, arguments)] whatever the provider.
"""

from __future__ import annotations

import asyncio
import json
import logging
from dataclasses import dataclass, field
from typing import Any, Protocol

from .config import ModelConfig

log = logging.getLogger("agent_engine.llm")


@dataclass
class ToolCall:
    id: str
    name: str
    arguments: dict[str, Any] | None  # None if the AI sent invalid JSON
    raw_arguments: str = ""


@dataclass
class LLMResponse:
    content: str | None
    tool_calls: list[ToolCall]
    model: str
    usage: dict[str, int] = field(default_factory=dict)

    def assistant_message(self) -> dict[str, Any]:
        """The message to append to the conversation history (OpenAI format)."""
        msg: dict[str, Any] = {"role": "assistant", "content": self.content or ""}
        if self.tool_calls:
            msg["tool_calls"] = [
                {
                    "id": c.id,
                    "type": "function",
                    "function": {"name": c.name, "arguments": c.raw_arguments or json.dumps(c.arguments or {})},
                }
                for c in self.tool_calls
            ]
        return msg


class AllModelsFailedError(Exception):
    def __init__(self, errors: list[tuple[str, str]]):
        self.errors = errors
        super().__init__("All models failed: " + "; ".join(f"{m}: {e}" for m, e in errors))


class LLM(Protocol):
    async def chat(self, messages: list[dict[str, Any]], tools: list[dict[str, Any]], tool_choice: str = "auto") -> LLMResponse: ...


class LLMClient:
    def __init__(self, models: list[ModelConfig]) -> None:
        self.models = models

    async def chat(self, messages: list[dict[str, Any]], tools: list[dict[str, Any]], tool_choice: str = "auto") -> LLMResponse:
        import litellm

        temporary = (
            litellm.RateLimitError,
            litellm.Timeout,
            litellm.APIConnectionError,
            litellm.ServiceUnavailableError,
            litellm.InternalServerError,
        )
        errors: list[tuple[str, str]] = []
        for m in self.models:
            for attempt in range(m.max_retries + 1):
                try:
                    kwargs: dict[str, Any] = dict(
                        model=m.model,
                        messages=messages,
                        temperature=m.temperature,
                        timeout=m.timeout,
                        num_retries=0,
                        **m.extra,
                    )
                    if tools:
                        kwargs["tools"] = tools
                        kwargs["tool_choice"] = tool_choice
                    if m.api_key():
                        kwargs["api_key"] = m.api_key()
                    if m.api_base:
                        kwargs["api_base"] = m.api_base
                    resp = await litellm.acompletion(**kwargs)
                    return _parse(resp, m.model)
                except temporary as e:
                    errors.append((m.model, f"{type(e).__name__}: {_short(e)}"))
                    log.warning("model %s temporary error (attempt %d): %s", m.model, attempt + 1, _short(e))
                    if attempt < m.max_retries:
                        await asyncio.sleep(min(2 ** attempt, 8))
                        continue
                    break  # retries used up -> next model
                except Exception as e:  # auth error, bad request, unknown model... -> next model directly
                    errors.append((m.model, f"{type(e).__name__}: {_short(e)}"))
                    log.warning("model %s failed: %s", m.model, _short(e))
                    break
        raise AllModelsFailedError(errors)


def _parse(resp: Any, model: str) -> LLMResponse:
    choice = resp.choices[0].message
    calls: list[ToolCall] = []
    for i, tc in enumerate(getattr(choice, "tool_calls", None) or []):
        raw = tc.function.arguments or "{}"
        try:
            args = json.loads(raw) if isinstance(raw, str) else dict(raw)
            if not isinstance(args, dict):
                args = None
        except json.JSONDecodeError:
            args = None
        calls.append(ToolCall(id=tc.id or f"call_{i}", name=tc.function.name, arguments=args, raw_arguments=raw if isinstance(raw, str) else json.dumps(raw)))
    usage = {}
    if getattr(resp, "usage", None):
        u = resp.usage
        usage = {"prompt_tokens": getattr(u, "prompt_tokens", 0) or 0, "completion_tokens": getattr(u, "completion_tokens", 0) or 0}
    return LLMResponse(content=choice.content, tool_calls=calls, model=model, usage=usage)


def _short(e: Exception, n: int = 300) -> str:
    s = str(e).replace("\n", " ")
    return s if len(s) <= n else s[:n] + "…"
