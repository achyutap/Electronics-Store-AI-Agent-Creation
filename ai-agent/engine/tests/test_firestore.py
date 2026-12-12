"""Firestore tool tests against the local emulator (skipped if it isn't running).

Start it with:  npx firebase-tools emulators:start --only firestore --project demo-agent-engine
(port from FIRESTORE_TEST_HOST, default localhost:8080)
"""

from __future__ import annotations

import os
import socket
import sys
from pathlib import Path

import pytest

from agent_engine import ToolContext
from agent_engine.config import FirestoreConfig, LimitsConfig
from agent_engine.connectors.firestore.client import make_client
from agent_engine.connectors.firestore.tools import make_firestore_tools
from agent_engine.masking import Masker
from agent_engine.tools.base import ToolArgumentError
from agent_engine.tools.output import format_output
from agent_engine.workspace import Workspace

HOST = os.environ.get("FIRESTORE_TEST_HOST", "localhost:8080")


def _up() -> bool:
    h, p = HOST.split(":")
    try:
        socket.create_connection((h, int(p)), timeout=1).close()
        return True
    except OSError:
        return False


pytestmark = pytest.mark.skipif(not _up(), reason=f"Firestore emulator not running on {HOST}")


@pytest.fixture(scope="module")
def tools():
    cfg = FirestoreConfig(enabled=True, emulator_host=HOST, project_id="demo-agent-engine", max_docs=1000)
    client = make_client(cfg)
    for coll in ["products", "stores", "users"]:  # clean slate
        for d in client.collection(coll).list_documents():
            for sub in d.collections():
                for sd in sub.list_documents():
                    sd.delete()
            d.delete()
    sys.path.insert(0, str(Path(__file__).parent.parent / "examples"))
    from seed_firestore import seed

    seed(client)
    ts = {t.name: t for t in make_firestore_tools(cfg, Masker(["users.phone"]), client=client)}
    ts["firestore_write"].enabled = True
    return ts


def ctx(tmp_path, **options):
    return ToolContext(run_id="r", session_id="s", workspace=Workspace(tmp_path), config=None, options=options)


async def test_explore_root_collection_and_document(tools, tmp_path):
    root = await tools["firestore_explore"].run({}, ctx(tmp_path))
    assert {"products", "stores", "users"} <= set(root["collections"])

    coll = await tools["firestore_explore"].run({"path": "products"}, ctx(tmp_path))
    fields = {f["name"]: f for f in coll["fields"]}
    assert coll["document_count"] == 300
    assert fields["added_at"]["types"] == ["timestamp"] and fields["stock"]["types"] == ["integer"]

    stores = await tools["firestore_explore"].run({"path": "stores"}, ctx(tmp_path))
    assert stores["subcollections"] == ["orders"]

    users = await tools["firestore_explore"].run({"path": "users"}, ctx(tmp_path))
    assert {f["name"]: f for f in users["fields"]}["phone"]["example"] == "[hidden]"

    doc = await tools["firestore_explore"].run({"path": "users/u01"}, ctx(tmp_path))
    assert doc["data"]["phone"] == "[hidden]" and doc["data"]["name"] == "User 1"


async def test_aggregate_count_and_sum(tools, tmp_path):
    q = tools["firestore_query"]
    r = await q.run(
        {"collection": "products", "filters": [{"field": "category", "op": "==", "value": "TV"}], "aggregate": [{"op": "count"}, {"op": "sum", "field": "stock"}]},
        ctx(tmp_path),
    )
    rows = await q.run({"collection": "products", "filters": [{"field": "category", "op": "==", "value": "TV"}]}, ctx(tmp_path))
    data = rows if isinstance(rows, list) else rows["rows"]
    assert r["results"]["count"] == len(data)
    assert r["results"]["sum_stock"] == sum(x["stock"] for x in data)


async def test_aggregate_without_filters(tools, tmp_path):
    # Regression: a bare collection (no filters) used to fail with "'CollectionReference' object has no attribute '_parent'".
    r = await tools["firestore_query"].run({"collection": "products", "aggregate": [{"op": "count"}]}, ctx(tmp_path))
    assert r["results"]["count"] == 300


async def test_query_with_timestamp_filter_order_limit_select(tools, tmp_path):
    r = await tools["firestore_query"].run(
        {
            "collection": "products",
            "filters": [{"field": "added_at", "op": ">=", "value": "2026-11-01", "value_type": "timestamp"}],
            "order_by": [{"field": "added_at", "direction": "desc"}],
            "limit": 5,
            "select": ["name", "added_at"],
        },
        ctx(tmp_path),
    )
    assert 0 < len(r) <= 5 and set(r[0]) == {"_id", "name", "added_at"}
    assert r[0]["added_at"] >= r[-1]["added_at"] >= "2026-11-01"


async def test_big_result_goes_to_file(tools, tmp_path):
    r = await tools["firestore_query"].run({"collection": "products"}, ctx(tmp_path))
    out = format_output(r, Workspace(tmp_path), LimitsConfig())
    assert "LARGE RESULT: 300 rows" in out.text and out.files[0] == "result_1.csv"


async def test_collection_group_and_masking(tools, tmp_path):
    r = await tools["firestore_query"].run({"collection": "orders", "collection_group": True, "aggregate": [{"op": "count"}]}, ctx(tmp_path))
    assert r["results"]["count"] == 75
    users = await tools["firestore_query"].run({"collection": "users", "limit": 3}, ctx(tmp_path))
    assert all(u["phone"] == "[hidden]" for u in users)


async def test_helpful_errors(tools, tmp_path):
    with pytest.raises(RuntimeError, match="document path"):
        await tools["firestore_query"].run({"collection": "products/p0001"}, ctx(tmp_path))
    with pytest.raises(ToolArgumentError):
        await tools["firestore_query"].run({"collection": "products", "filters": [{"field": "x", "op": "LIKE", "value": 1}]}, ctx(tmp_path))
    r = await tools["firestore_query"].run({"collection": "products", "filters": [{"field": "category", "op": "==", "value": "Fridge"}]}, ctx(tmp_path))
    assert r["count"] == 0 and "No documents matched" in r["note"]


async def test_write_ops_and_restrictions(tools, tmp_path):
    w = tools["firestore_write"]
    r = await w.run({"op": "add", "path": "notes", "data": {"text": "hi", "at": {"$timestamp": "2026-12-01T10:00:00Z"}}}, ctx(tmp_path))
    path = r["path"]
    await w.run({"op": "update", "path": path, "data": {"text": "bye"}}, ctx(tmp_path))
    doc = await tools["firestore_explore"].run({"path": path}, ctx(tmp_path))
    assert doc["data"]["text"] == "bye" and doc["data"]["at"].startswith("2026-12-01T10:00:00")
    await w.run({"op": "delete", "path": path}, ctx(tmp_path))
    with pytest.raises(RuntimeError, match="not allowed"):
        await w.run({"op": "delete", "path": "products/p0001"}, ctx(tmp_path, allowed_ops=["add", "update"]))
    with pytest.raises(RuntimeError, match="not allowed"):
        await w.run({"op": "add", "path": "products", "data": {}}, ctx(tmp_path, allowed_collections=["notes"]))
