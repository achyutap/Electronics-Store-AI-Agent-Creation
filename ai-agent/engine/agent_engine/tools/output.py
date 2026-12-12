"""Turn whatever a tool returned into text for the AI, without flooding it.

Rules:
  * A table (list of rows) with at most `inline_rows` rows is sent in full.
  * A bigger table is saved in full to the workspace (CSV + JSON) and the AI gets a
    PREVIEW: column names, total row count, the first rows and min/max/avg per
    numeric column, plus the file name. Nothing is silently dropped: the AI is
    told the data is truncated and where the full copy is.
  * Any other output longer than `max_output_chars` is saved to a file and cut,
    again with an explicit note.
"""

from __future__ import annotations

import base64
import csv
import datetime as dt
import decimal
import json
import uuid
from dataclasses import dataclass, field
from typing import Any

from ..config import LimitsConfig
from ..workspace import Workspace


@dataclass
class ToolOutput:
    """What the runner gets back after formatting."""

    text: str  # what the AI reads
    summary: str  # short line for the user's step list
    files: list[str] = field(default_factory=list)  # workspace files created for this result
    data: Any = None  # the JSON-safe value (for the step trace)


def to_jsonable(value: Any) -> Any:
    """Convert common Python values to JSON-safe ones."""
    if value is None or isinstance(value, (str, int, float, bool)):
        return value
    if isinstance(value, dict):
        return {str(k): to_jsonable(v) for k, v in value.items()}
    if isinstance(value, (list, tuple, set, frozenset)):
        return [to_jsonable(v) for v in value]
    if isinstance(value, (dt.datetime, dt.date, dt.time)):
        return value.isoformat()
    if isinstance(value, decimal.Decimal):
        return float(value)
    if isinstance(value, uuid.UUID):
        return str(value)
    if isinstance(value, bytes):
        return {"$bytes_base64": base64.b64encode(value[:256]).decode(), "length": len(value)}
    if hasattr(value, "model_dump"):
        return to_jsonable(value.model_dump())
    return str(value)


def is_table(value: Any) -> bool:
    return isinstance(value, list) and len(value) > 0 and all(isinstance(r, dict) for r in value)


def format_output(value: Any, workspace: Workspace, limits: LimitsConfig, label: str = "result") -> ToolOutput:
    value = to_jsonable(value)

    if is_table(value):
        rows: list[dict[str, Any]] = value
        if len(rows) <= limits.inline_rows:
            text = json.dumps(rows, ensure_ascii=False, default=str)
            if len(text) <= limits.max_output_chars:
                return ToolOutput(text=text, summary=f"{len(rows)} rows", data=rows)
        return _save_table(rows, workspace, limits, label)

    # tools may return {"rows": [...], ...} — handle that table specially too
    if isinstance(value, dict) and is_table(value.get("rows")) and len(value["rows"]) > limits.inline_rows:
        saved = _save_table(value["rows"], workspace, limits, label)
        rest = {k: v for k, v in value.items() if k != "rows"}
        rest["rows"] = "(see preview below)"
        return ToolOutput(
            text=json.dumps(rest, ensure_ascii=False, default=str) + "\n" + saved.text,
            summary=saved.summary,
            files=saved.files,
            data=rest,
        )

    text = value if isinstance(value, str) else json.dumps(value, ensure_ascii=False, default=str)
    if len(text) <= limits.max_output_chars:
        return ToolOutput(text=text, summary=_short(text), data=value)

    ext = "txt" if isinstance(value, str) else "json"
    name = workspace.new_name(label, ext)
    workspace.path(name).write_text(text, encoding="utf-8")
    cut = text[: limits.max_output_chars]
    note = (
        f"\n\n[OUTPUT TRUNCATED: showing the first {limits.max_output_chars} of {len(text)} characters. "
        f"The full output is saved in the workspace as '{name}'. Use run_python to process it if needed.]"
    )
    return ToolOutput(text=cut + note, summary=f"large output saved to {name}", files=[name], data=None)


def _save_table(rows: list[dict[str, Any]], workspace: Workspace, limits: LimitsConfig, label: str) -> ToolOutput:
    columns: list[str] = []
    for r in rows:
        for k in r:
            if k not in columns:
                columns.append(k)

    csv_name = workspace.new_name(label, "csv")
    json_name = csv_name[:-4] + ".json"
    with workspace.path(csv_name).open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=columns, extrasaction="ignore")
        w.writeheader()
        for r in rows:
            w.writerow({k: (json.dumps(v, ensure_ascii=False) if isinstance(v, (dict, list)) else v) for k, v in r.items()})
    workspace.path(json_name).write_text(json.dumps(rows, ensure_ascii=False, default=str), encoding="utf-8")

    stats = {}
    for c in columns:
        nums = [r[c] for r in rows if isinstance(r.get(c), (int, float)) and not isinstance(r.get(c), bool)]
        if nums and len(nums) >= len(rows) * 0.5:
            stats[c] = {"min": min(nums), "max": max(nums), "avg": round(sum(nums) / len(nums), 4)}
        else:
            distinct = {json.dumps(r.get(c), default=str) for r in rows[:5000] if c in r}
            stats[c] = {"distinct_values_in_first_5000": len(distinct)}

    preview = rows[: limits.preview_rows]
    text = (
        f"[LARGE RESULT: {len(rows)} rows. Only a preview is shown here.]\n"
        f"Full data saved in the workspace as '{csv_name}' (CSV) and '{json_name}' (JSON list of objects).\n"
        f"Columns: {columns}\n"
        f"Column stats: {json.dumps(stats, default=str)}\n"
        f"First {len(preview)} rows: {json.dumps(preview, ensure_ascii=False, default=str)}\n"
        f"To compute totals/groupings, prefer an aggregate query, or use run_python with pandas on '{csv_name}'."
    )
    if len(text) > limits.max_output_chars * 2:
        text = text[: limits.max_output_chars * 2] + "…[preview cut]"
    return ToolOutput(text=text, summary=f"{len(rows)} rows (saved to {csv_name})", files=[csv_name, json_name])


def _short(text: str, n: int = 120) -> str:
    text = " ".join(text.split())
    return text if len(text) <= n else text[: n - 1] + "…"
