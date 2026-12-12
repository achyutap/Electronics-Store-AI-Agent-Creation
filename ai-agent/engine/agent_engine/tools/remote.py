"""Remote (webhook) tools: tools that live in another app, in any language.

The project describes the tool in its config (name, description, JSON schema of
arguments, URL). When the AI calls it, the engine POSTs:

    {"tool": "get_invoice", "arguments": {...}, "session_id": "...", "run_id": "..."}

to the URL and gives the JSON response (or text) back to the AI. A non-2xx
response becomes an error message for the AI.
"""

from __future__ import annotations

from typing import Any

import httpx

from ..config import RemoteToolConfig
from .base import Tool, ToolContext


def make_remote_tool(rc: RemoteToolConfig) -> Tool:
    async def handler(args: dict[str, Any], ctx: ToolContext) -> Any:
        payload = {"tool": rc.name, "arguments": args, "session_id": ctx.session_id, "run_id": ctx.run_id}
        async with httpx.AsyncClient(timeout=rc.timeout) as client:
            r = await client.post(rc.url, json=payload, headers=rc.headers)
        if r.status_code >= 400:
            raise RuntimeError(f"remote tool returned HTTP {r.status_code}: {r.text[:500]}")
        try:
            body = r.json()
        except ValueError:
            return r.text
        if isinstance(body, dict) and set(body) == {"result"}:
            return body["result"]
        return body

    params = dict(rc.parameters)
    params.setdefault("type", "object")
    params.setdefault("properties", {})
    return Tool(rc.name, rc.description, params, handler, requires_approval=rc.requires_approval, timeout=rc.timeout)
