"""What a tool is, and the @tool decorator that turns a plain function into one.

A Tool bundles four things:
  1. a name and description (what the AI reads),
  2. a JSON schema of its arguments (also for the AI),
  3. a handler that really does the work,
  4. settings: enabled, requires_approval, timeouts.

The @tool decorator builds 1 and 2 automatically by inspecting the function:
its name, its docstring and its type-hinted parameters. Pydantic then turns the
parameters into JSON schema and later checks the arguments the AI sends.
"""

from __future__ import annotations

import asyncio
import inspect
import re
from dataclasses import dataclass, field
from typing import Any, Awaitable, Callable, get_type_hints

from pydantic import BaseModel, ConfigDict, Field, ValidationError, create_model
from pydantic.fields import FieldInfo


@dataclass
class ToolContext:
    """Everything a running tool may need besides its arguments.

    A tool receives this if it has a parameter named `ctx` (that parameter is
    never shown to the AI).
    """

    run_id: str
    session_id: str
    workspace: Any  # agent_engine.workspace.Workspace
    config: Any  # agent_engine.config.AgentConfig
    options: dict[str, Any] = field(default_factory=dict)  # this tool's `options` from config
    emit: Callable[[str, dict[str, Any]], Awaitable[None]] | None = None  # send a live event
    ask: Callable[..., Awaitable[Any]] | None = None  # ask the user something (see interactions.py)
    sandbox: Any = None  # agent_engine.sandbox.docker.SandboxManager or None
    timeout: float | None = None  # this tool's hard timeout (set per call by the registry)


class ToolArgumentError(Exception):
    """The AI sent arguments that don't match the tool's schema."""


Handler = Callable[[dict[str, Any], ToolContext], Awaitable[Any]]


class Tool:
    def __init__(
        self,
        name: str,
        description: str,
        parameters: dict[str, Any],
        handler: Handler,
        *,
        requires_approval: bool = False,
        timeout: float = 30,
        soft_timeout: float | None = None,
        enabled: bool = True,
        status_text: Callable[[dict[str, Any]], str] | None = None,
    ) -> None:
        if not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", name):
            raise ValueError(f"invalid tool name {name!r}: use letters, digits, _ or -")
        self.name = name
        self.description = description
        self.parameters = parameters
        self.handler = handler
        self.requires_approval = requires_approval
        self.timeout = timeout
        self.soft_timeout = soft_timeout
        self.enabled = enabled
        self.options: dict[str, Any] = {}
        self._status_text = status_text

    def schema(self) -> dict[str, Any]:
        """The description sent to the AI (OpenAI function format, which LiteLLM translates)."""
        return {
            "type": "function",
            "function": {"name": self.name, "description": self.description, "parameters": self.parameters},
        }

    def status_text(self, args: dict[str, Any]) -> str:
        """Short human line shown (dimmed) while this tool runs."""
        if self._status_text:
            try:
                return self._status_text(args)
            except Exception:
                pass
        return f"Running {self.name}…"

    async def run(self, args: dict[str, Any], ctx: ToolContext) -> Any:
        return await self.handler(args, ctx)

    def __repr__(self) -> str:
        return f"<Tool {self.name} enabled={self.enabled} approval={self.requires_approval}>"


# --------------------------------------------------------------------------- @tool


def tool(
    func: Callable[..., Any] | None = None,
    *,
    name: str | None = None,
    description: str | None = None,
    requires_approval: bool = False,
    timeout: float = 30,
    soft_timeout: float | None = None,
    enabled: bool = True,
    status_text: Callable[[dict[str, Any]], str] | None = None,
) -> Any:
    """Turn a function into a Tool. Works as `@tool` or `@tool(requires_approval=True)`.

    The function may be sync or async. Sync functions run in a worker thread so
    they don't block other users. Write a Google-style docstring:

        def get_customer(customer_id: int, include_orders: bool = False) -> dict:
            '''Get one customer by id.

            Args:
                customer_id: The numeric customer id.
                include_orders: Also return the customer's orders.
            '''
    """

    def wrap(f: Callable[..., Any]) -> Tool:
        return function_to_tool(
            f,
            name=name,
            description=description,
            requires_approval=requires_approval,
            timeout=timeout,
            soft_timeout=soft_timeout,
            enabled=enabled,
            status_text=status_text,
        )

    return wrap(func) if func is not None else wrap


def function_to_tool(f: Callable[..., Any], **kw: Any) -> Tool:
    summary, arg_docs = _parse_docstring(inspect.getdoc(f) or "")
    sig = inspect.signature(f)
    hints = get_type_hints(f, include_extras=True)

    fields: dict[str, Any] = {}
    takes_ctx = False
    for pname, p in sig.parameters.items():
        if pname == "ctx" or hints.get(pname) is ToolContext:
            takes_ctx = True
            continue
        if p.kind in (p.VAR_POSITIONAL, p.VAR_KEYWORD):
            continue
        annotation = hints.get(pname, Any)
        default = ... if p.default is inspect.Parameter.empty else p.default
        if isinstance(default, FieldInfo):  # already a pydantic Field(...)
            fields[pname] = (annotation, default)
        else:
            fields[pname] = (annotation, Field(default, description=arg_docs.get(pname)))

    model_name = (kw.get("name") or f.__name__).title().replace("_", "") + "Args"
    args_model: type[BaseModel] = create_model(  # type: ignore[call-overload]
        model_name, __config__=ConfigDict(extra="forbid"), **fields
    )
    parameters = clean_schema(args_model.model_json_schema())
    is_async = inspect.iscoroutinefunction(f)

    async def handler(args: dict[str, Any], ctx: ToolContext) -> Any:
        try:
            parsed = args_model.model_validate(args or {})
        except ValidationError as e:
            raise ToolArgumentError(_friendly_validation_error(e)) from None
        call_kwargs = {k: getattr(parsed, k) for k in fields}
        if takes_ctx:
            call_kwargs["ctx"] = ctx
        if is_async:
            return await f(**call_kwargs)
        return await asyncio.to_thread(f, **call_kwargs)

    return Tool(
        kw.get("name") or f.__name__,
        kw.get("description") or summary or f.__name__,
        parameters,
        handler,
        requires_approval=kw.get("requires_approval", False),
        timeout=kw.get("timeout", 30),
        soft_timeout=kw.get("soft_timeout"),
        enabled=kw.get("enabled", True),
        status_text=kw.get("status_text"),
    )


# --------------------------------------------------------------------------- helpers


def _parse_docstring(doc: str) -> tuple[str, dict[str, str]]:
    """Split a Google-style docstring into (description, {param: description})."""
    lines = doc.splitlines()
    desc_lines: list[str] = []
    args: dict[str, str] = {}
    i = 0
    while i < len(lines) and lines[i].strip().lower() not in ("args:", "arguments:", "parameters:"):
        desc_lines.append(lines[i])
        i += 1
    current: str | None = None
    for line in lines[i + 1 :]:
        stripped = line.strip()
        if not stripped:
            continue
        if re.fullmatch(r"[A-Z][A-Za-z ]*:", stripped):  # next section e.g. "Returns:"
            break
        m = re.match(r"^(\w+)\s*(?:\([^)]*\))?\s*:\s*(.*)$", stripped)
        if m and not line.startswith(" " * 8):
            current = m.group(1)
            args[current] = m.group(2)
        elif current:
            args[current] += " " + stripped
    return "\n".join(desc_lines).strip(), args


def clean_schema(schema: dict[str, Any]) -> dict[str, Any]:
    """Make pydantic's JSON schema friendly to every provider.

    Inlines $ref/$defs (some providers reject them) and drops 'title' noise.
    """
    defs = schema.get("$defs", {})

    def resolve(node: Any) -> Any:
        if isinstance(node, dict):
            if "$ref" in node:
                ref = node["$ref"].split("/")[-1]
                merged = {**defs.get(ref, {}), **{k: v for k, v in node.items() if k != "$ref"}}
                return resolve(merged)
            out = {}
            for k, v in node.items():
                if k in ("$defs", "title"):
                    continue
                if k == "properties" and isinstance(v, dict):
                    out[k] = {pk: resolve(pv) for pk, pv in v.items()}  # keep property names, even "title"
                else:
                    out[k] = resolve(v)
            if out.get("description") is None:
                out.pop("description", None)
            return out
        if isinstance(node, list):
            return [resolve(x) for x in node]
        return node

    out = resolve(schema)
    out.setdefault("properties", {})
    out.pop("additionalProperties", None)
    return out


def _friendly_validation_error(e: ValidationError) -> str:
    parts = []
    for err in e.errors():
        loc = ".".join(str(x) for x in err["loc"]) or "(arguments)"
        parts.append(f"{loc}: {err['msg']}")
    return "Invalid arguments - " + "; ".join(parts)
