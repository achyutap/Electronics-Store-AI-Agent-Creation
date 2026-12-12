"""Full scenario through every real component (Firestore emulator, Docker sandbox,
SMTP, approval, sessions) with a scripted AI. Skipped if Docker or the emulator is missing."""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

from agent_engine import Agent, AgentConfig
from tests.conftest import FakeLLM
from tests.test_firestore import HOST, _up
from tests.test_sandbox import _docker_ok

pytestmark = pytest.mark.skipif(not (_up() and _docker_ok()), reason="needs Docker and the Firestore emulator")


@pytest.fixture
def smtp():
    from aiosmtpd.controller import Controller

    class Box:
        def __init__(self):
            self.mails = []

        async def handle_DATA(self, server, session, envelope):
            self.mails.append(envelope)
            return "250 OK"

    box = Box()
    c = Controller(box, hostname="127.0.0.1", port=10259)
    c.start()
    yield box
    c.stop()


async def test_tv_scenario_and_follow_up(tmp_path, smtp):
    sys.path.insert(0, str(Path(__file__).parent.parent / "examples"))
    from seed_firestore import seed
    from agent_engine.connectors.firestore.client import make_client
    from agent_engine.config import FirestoreConfig

    fcfg = FirestoreConfig(enabled=True, emulator_host=HOST, project_id="demo-agent-engine")
    seed(make_client(fcfg))

    tv_filter = [{"field": "category", "op": "==", "value": "TV"}]
    chart_code = """
import pandas as pd, matplotlib.pyplot as plt
df = pd.read_csv("result_1.csv")
s = df.groupby("brand")["stock"].sum().sort_values()
print(s.to_dict())
s.plot.bar(title="TV stock by brand"); plt.tight_layout(); plt.savefig("tv_stock.png")
"""
    pie_code = """
import pandas as pd, matplotlib.pyplot as plt
df = pd.read_csv("result_1.csv")
df.groupby("brand")["stock"].sum().plot.pie(); plt.savefig("tv_pie.png"); print("ok")
"""
    script = [
        [("firestore_explore", {"path": "products"})],
        [("firestore_query", {"collection": "products", "filters": tv_filter, "aggregate": [{"op": "count"}, {"op": "sum", "field": "stock"}]})],
        [("show_to_user", {"message": "TV stock counted."}), ("firestore_query", {"collection": "products", "filters": tv_filter, "select": ["brand", "stock"]})],
        [("run_python", {"code": chart_code})],
        [("send_email", {"to": ["boss@example.com"], "subject": "TV stock", "body": "Chart attached.", "attachments": ["tv_stock.png"]})],
        "Done: chart emailed.",
        # follow-up prompt in the same session
        [("run_python", {"code": pie_code})],
        "Pie chart ready.",
    ]
    approvals = []

    async def handler(it):
        approvals.append(it.details.get("tool"))
        return "approve"

    cfg = AgentConfig.model_validate(
        {
            "models": ["fake/m"],
            "data_dir": str(tmp_path / "data"),
            "limits": {"inline_rows": 10},
            "firestore": {"enabled": True, "emulator_host": HOST, "project_id": "demo-agent-engine"},
            "email": {"enabled": True, "smtp_host": "127.0.0.1", "smtp_port": 10259, "starttls": False},
            "sandbox": {"enabled": True, "pool_size": 1},
        }
    )
    llm = FakeLLM(script)
    events = []
    agent = Agent(cfg, llm=llm, interaction_handler=handler, on_event=lambda e: events.append(e))
    try:
        r = await agent.arun("How many TVs are in stock? Chart stock by brand and email it to boss@example.com")
        assert r.status == "done", r
        statuses = {s["tool"]: s["status"] for s in r.steps}
        assert all(v == "ok" for v in statuses.values()), r.steps
        assert approvals == ["send_email"]
        assert "tv_stock.png" in r.files and "result_1.csv" in r.files
        assert len(smtp.mails) == 1 and b"tv_stock.png" in smtp.mails[0].content
        assert any(e.type == "checkpoint" for e in events)
        # the AI got a preview + file name, not 70+ rows
        query_result = [m for m in llm.calls[3]["messages"] if m["role"] == "tool"][-1]["content"]
        assert "LARGE RESULT" in query_result and "result_1.csv" in query_result

        r2 = await agent.arun("Now make it a pie chart", session_id=r.session_id)
        assert r2.status == "done" and "tv_pie.png" in r2.files
        assert llm.calls[6]["messages"][1]["content"].startswith("How many TVs")  # history carried over
    finally:
        await agent.aclose()
