from __future__ import annotations

import json

import pytest

from agent_engine.config import LimitsConfig
from agent_engine.masking import Masker
from agent_engine.tools.output import format_output
from agent_engine.workspace import Workspace, WorkspacePathError


def test_small_table_is_sent_in_full(tmp_path):
    ws = Workspace(tmp_path)
    rows = [{"name": f"tv{i}", "stock": i} for i in range(5)]
    out = format_output(rows, ws, LimitsConfig())
    assert json.loads(out.text) == rows and out.files == []


def test_big_table_is_saved_with_preview(tmp_path):
    ws = Workspace(tmp_path)
    rows = [{"name": f"tv{i}", "stock": i, "tags": ["a"]} for i in range(500)]
    out = format_output(rows, ws, LimitsConfig(inline_rows=50, preview_rows=3))
    assert "LARGE RESULT: 500 rows" in out.text
    assert "result_1.csv" in out.text and out.files == ["result_1.csv", "result_1.json"]
    assert '"min": 0, "max": 499' in out.text
    assert len(json.loads(ws.path("result_1.json").read_text())) == 500
    # a second big result gets a new name
    out2 = format_output(rows, ws, LimitsConfig(inline_rows=50))
    assert out2.files[0] == "result_2.csv"


def test_long_text_is_cut_with_note(tmp_path):
    ws = Workspace(tmp_path)
    out = format_output("x" * 20000, ws, LimitsConfig(max_output_chars=1000))
    assert "OUTPUT TRUNCATED" in out.text and len(out.text) < 1500
    assert ws.path(out.files[0]).read_text() == "x" * 20000


def test_workspace_refuses_paths_outside(tmp_path):
    ws = Workspace(tmp_path / "s1")
    (tmp_path / "s2").mkdir()
    for bad in ["../s2/secret.csv", "..", str(tmp_path / "other.txt"), "/etc/passwd"]:
        with pytest.raises(WorkspacePathError):
            ws.path(bad)
    assert ws.path("sub/a.csv").is_relative_to(ws.root)


def test_masking():
    m = Masker(["password", "users.phone"])
    doc = {"name": "a", "password": "x", "phone": "123", "nested": {"password": "y"}}
    assert m.apply(doc) == {"name": "a", "password": "[hidden]", "phone": "123", "nested": {"password": "[hidden]"}}
    assert m.apply(doc, "users")["phone"] == "[hidden]"
    assert m.apply(doc, "stores/s1/users")["phone"] == "[hidden]"
