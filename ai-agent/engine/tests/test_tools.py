from __future__ import annotations

import pytest

from agent_engine import ToolContext, ToolSettings, tool
from agent_engine.tools.base import ToolArgumentError
from agent_engine.tools.registry import ToolRegistry


@tool(requires_approval=True, timeout=5)
def get_customer(customer_id: int, ctx: ToolContext, include_orders: bool = False) -> dict:
    """Get one customer by id.

    Args:
        customer_id: The numeric customer id.
        include_orders: Also return the customer's orders.
    """
    return {"id": customer_id, "orders": [] if include_orders else None, "ws": ctx.session_id}


def test_schema_is_generated_from_signature_and_docstring():
    s = get_customer.schema()["function"]
    assert s["name"] == "get_customer"
    assert s["description"] == "Get one customer by id."
    props = s["parameters"]["properties"]
    assert props["customer_id"] == {"type": "integer", "description": "The numeric customer id."}
    assert props["include_orders"]["type"] == "boolean" and props["include_orders"]["default"] is False
    assert "ctx" not in props  # never shown to the AI
    assert s["parameters"]["required"] == ["customer_id"]
    assert get_customer.requires_approval and get_customer.timeout == 5


async def test_arguments_are_validated_and_ctx_injected():
    ctx = ToolContext(run_id="r", session_id="s1", workspace=None, config=None)
    assert (await get_customer.run({"customer_id": 7}, ctx))["ws"] == "s1"
    with pytest.raises(ToolArgumentError, match="customer_id"):
        await get_customer.run({"customer_id": "abc"}, ctx)
    with pytest.raises(ToolArgumentError, match="(?i)extra"):
        await get_customer.run({"customer_id": 1, "hack": True}, ctx)


def test_registry_sends_only_enabled_tools_and_applies_overrides():
    reg = ToolRegistry({"get_customer": ToolSettings(requires_approval=False, timeout=9), "off_tool": ToolSettings(enabled=False)})

    @tool
    def off_tool() -> str:
        """Disabled by config."""
        return "x"

    reg.register(get_customer)
    reg.register(off_tool)
    names = [s["function"]["name"] for s in reg.schemas()]
    assert names == ["get_customer"]
    assert reg.get("get_customer").requires_approval is False and reg.get("get_customer").timeout == 9


def test_nested_models_are_inlined():
    from agent_engine.connectors.firestore.tools import make_firestore_tools
    from agent_engine.config import FirestoreConfig
    from agent_engine.masking import Masker

    tools = {t.name: t for t in make_firestore_tools(FirestoreConfig(enabled=True), Masker([]), client=object())}
    params = tools["firestore_query"].parameters
    text = str(params)
    assert "$ref" not in text and "$defs" not in text
    assert tools["firestore_write"].enabled is False and tools["firestore_write"].requires_approval
