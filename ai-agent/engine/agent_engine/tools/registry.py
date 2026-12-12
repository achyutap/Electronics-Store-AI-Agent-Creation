"""The tool registry: the engine's phone book of tools.

It is a class that keeps a dict {tool name: Tool} and adds the behaviour around it:
  - register()  add a tool (a project's own tool with a built-in's name replaces it),
  - schemas()   the descriptions of *enabled* tools only, sent to the AI every call,
  - execute()   look a tool up by the name the AI said and run it.

Per-project settings from the config (enabled, approval, timeouts, options) are
applied whenever a tool is registered, so config always wins over tool defaults.
"""

from __future__ import annotations

import dataclasses
from typing import Any

from ..config import ToolSettings
from .base import Tool, ToolContext


class UnknownToolError(Exception):
    pass


class ToolRegistry:
    def __init__(self, settings: dict[str, ToolSettings] | None = None) -> None:
        self._tools: dict[str, Tool] = {}
        self._settings = settings or {}

    def register(self, tool: Tool) -> Tool:
        s = self._settings.get(tool.name)
        if s:
            if s.enabled is not None:
                tool.enabled = s.enabled
            if s.requires_approval is not None:
                tool.requires_approval = s.requires_approval
            if s.timeout is not None:
                tool.timeout = s.timeout
            if s.soft_timeout is not None:
                tool.soft_timeout = s.soft_timeout
            tool.options = {**tool.options, **s.options}
        self._tools[tool.name] = tool
        return tool

    def unregister(self, name: str) -> None:
        self._tools.pop(name, None)

    def get(self, name: str) -> Tool | None:
        return self._tools.get(name)

    def all(self) -> list[Tool]:
        return list(self._tools.values())

    def enabled(self) -> list[Tool]:
        return [t for t in self._tools.values() if t.enabled]

    def is_enabled(self, name: str) -> bool:
        t = self._tools.get(name)
        return bool(t and t.enabled)

    def schemas(self) -> list[dict[str, Any]]:
        return [t.schema() for t in self.enabled()]

    async def execute(self, name: str, args: dict[str, Any], ctx: ToolContext) -> Any:
        """Run a tool by name. Timeouts and approvals are handled by the runner around this."""
        t = self._tools.get(name)
        if t is None or not t.enabled:
            raise UnknownToolError(f"Unknown tool '{name}'. Available: {', '.join(x.name for x in self.enabled())}")
        return await t.run(args, dataclasses.replace(ctx, options=dict(t.options), timeout=t.timeout))
