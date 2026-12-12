from __future__ import annotations

import json

import pytest
from fastapi.testclient import TestClient

from agent_engine import Agent, AgentConfig
from server.app import Project, create_app
from tests.conftest import FakeLLM

KEY = {"X-API-Key": "secret-key"}


@pytest.fixture
def client(tmp_path):
    cfg = AgentConfig.model_validate({"models": ["fake/m"], "data_dir": str(tmp_path / "d"), "sandbox": {"enabled": False}, "limits": {"interaction_timeout": 5}})
    llm = FakeLLM([[("show_to_user", {"message": "found 42"})], [("save_note", {"text": "hi"})], "All done: 42."])
    agent = Agent(cfg, llm=llm)

    @agent.tool(requires_approval=True)
    def save_note(text: str, ctx) -> str:
        """Save a note to the workspace."""
        ctx.workspace.path("note.txt").write_text(text)
        return "saved"

    with TestClient(create_app({"p": Project("p", agent, "secret-key")})) as c:
        yield c


def read_sse(resp):
    event = {}
    for line in resp.iter_lines():
        if line.startswith("event: "):
            event["type"] = line[7:]
        elif line.startswith("data: "):
            event["data"] = json.loads(line[6:])
        elif line == "" and event:
            yield event
            event = {}


def test_auth_required(client):
    assert client.get("/v1/tools").status_code == 401
    assert client.get("/v1/tools", headers={"X-API-Key": "wrong"}).status_code == 401
    assert client.get("/v1/tools", headers={"Authorization": "Bearer secret-key"}).status_code == 200
    assert client.get("/health").status_code == 200


def test_full_flow_with_sse_and_approval(client):
    sid = client.post("/v1/sessions", json={"session_id": "chat-1"}, headers=KEY).json()["session_id"]
    r = client.post("/v1/runs", json={"prompt": "count and save", "session_id": sid}, headers=KEY)
    assert r.status_code == 202
    run_id = r.json()["run_id"]

    seen = []
    with client.stream("GET", f"/v1/runs/{run_id}/events", headers=KEY) as resp:
        for ev in read_sse(resp):
            seen.append(ev["type"])
            if ev["type"] == "interaction_required":
                assert ev["data"]["data"]["details"]["tool"] == "save_note"
                a = client.post(f"/v1/interactions/{ev['data']['data']['id']}", json={"choice": "approve"}, headers=KEY)
                assert a.status_code == 200
            if ev["type"] == "final":
                assert ev["data"]["data"]["answer"] == "All done: 42."
    assert "checkpoint" in seen and "interaction_resolved" in seen and seen[-1] == "final"

    run = client.get(f"/v1/runs/{run_id}", headers=KEY).json()
    assert run["status"] == "done" and [s["tool"] for s in run["steps"]] == ["show_to_user", "save_note"]

    files = client.get(f"/v1/sessions/{sid}/files", headers=KEY).json()
    assert [f["name"] for f in files] == ["note.txt"]
    assert client.get(f"/v1/sessions/{sid}/files/note.txt", headers=KEY).text == "hi"
    assert client.get(f"/v1/sessions/{sid}/files/..%2F..%2Fengine.db", headers=KEY).status_code in (400, 404)

    # replay after the run finished still works
    with client.stream("GET", f"/v1/runs/{run_id}/events", headers=KEY) as resp:
        assert [e["type"] for e in read_sse(resp)][-1] == "final"

    assert client.delete(f"/v1/sessions/{sid}", headers=KEY).status_code == 200
    assert client.get(f"/v1/sessions/{sid}/files", headers=KEY).status_code == 404


def test_bad_answer_and_unknown_ids(client):
    assert client.post("/v1/interactions/int_nope", json={"choice": "approve"}, headers=KEY).status_code == 404
    assert client.get("/v1/runs/r_nope", headers=KEY).status_code == 404
    assert client.post("/v1/sessions", json={"session_id": "../bad"}, headers=KEY).status_code == 400
