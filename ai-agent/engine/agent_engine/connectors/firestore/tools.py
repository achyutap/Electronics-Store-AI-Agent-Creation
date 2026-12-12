"""Firestore tools for the AI.

  firestore_explore  look around: collections, the fields of a collection, one document
  firestore_query    fetch documents (filters / order / limit / select) or compute
                     count / sum / avg on the server
  firestore_write    set / update / delete / add (OFF by default, needs approval)

The AI only sends structured arguments; the engine builds the real Firestore calls,
so it can never run anything we did not write a tool for.
"""

from __future__ import annotations

import base64
import datetime as dt
from typing import Any, Literal

from pydantic import BaseModel, Field

from ...config import FirestoreConfig
from ...masking import MASK, Masker
from ...tools.base import Tool, ToolContext, tool

Op = Literal["==", "!=", "<", "<=", ">", ">=", "in", "not-in", "array-contains", "array-contains-any"]


class Filter(BaseModel):
    field: str = Field(description="Field name; use dots for nested fields, e.g. 'address.city'")
    op: Op
    value: Any = Field(description="Value to compare with (a list for in / not-in / array-contains-any)")
    value_type: Literal["auto", "timestamp", "reference"] = Field(
        "auto",
        description="'timestamp' if value is an ISO date/time string compared to a timestamp field; 'reference' if value is a document path compared to a reference field",
    )


class OrderBy(BaseModel):
    field: str
    direction: Literal["asc", "desc"] = "asc"


class Aggregation(BaseModel):
    op: Literal["count", "sum", "avg"]
    field: str | None = Field(None, description="Required for sum and avg")
    alias: str | None = None


# ----------------------------------------------------------------------- value helpers


def serialize(v: Any) -> Any:
    """Firestore values -> JSON-safe values."""
    from google.cloud.firestore_v1 import DocumentReference, GeoPoint

    if v is None or isinstance(v, (str, int, float, bool)):
        return v
    if isinstance(v, dt.datetime):
        return v.isoformat()
    if isinstance(v, GeoPoint):
        return {"lat": v.latitude, "lng": v.longitude}
    if isinstance(v, DocumentReference):
        return v.path
    if isinstance(v, bytes):
        return {"$bytes_base64": base64.b64encode(v[:128]).decode(), "length": len(v)}
    if isinstance(v, dict):
        return {str(k): serialize(x) for k, x in v.items()}
    if isinstance(v, (list, tuple)):
        return [serialize(x) for x in v]
    return str(v)


def type_name(v: Any) -> str:
    from google.cloud.firestore_v1 import DocumentReference, GeoPoint

    if v is None:
        return "null"
    if isinstance(v, bool):
        return "boolean"
    if isinstance(v, int):
        return "integer"
    if isinstance(v, float):
        return "number"
    if isinstance(v, str):
        return "string"
    if isinstance(v, dt.datetime):
        return "timestamp"
    if isinstance(v, GeoPoint):
        return "geopoint"
    if isinstance(v, DocumentReference):
        return "reference"
    if isinstance(v, dict):
        return "map"
    if isinstance(v, (list, tuple)):
        return "array"
    if isinstance(v, bytes):
        return "bytes"
    return type(v).__name__


def _parse_ts(s: Any) -> Any:
    if isinstance(s, list):
        return [_parse_ts(x) for x in s]
    if not isinstance(s, str):
        return s
    t = dt.datetime.fromisoformat(s.replace("Z", "+00:00"))
    return t if t.tzinfo else t.replace(tzinfo=dt.timezone.utc)


def _segments(path: str) -> list[str]:
    return [p for p in path.strip().strip("/").split("/") if p]


def _cut(s: str, n: int = 80) -> str:
    return s if len(s) <= n else s[: n - 1] + "…"


def _friendly_error(e: Exception) -> Exception:
    msg = str(e)
    if "index" in msg.lower() and ("requires" in msg.lower() or "FAILED_PRECONDITION" in msg):
        return RuntimeError(
            "This query needs a composite index that does not exist in Firestore. "
            f"Details: {_cut(msg, 400)}. "
            "Alternative: query with fewer filters or without order_by, then filter/sort the saved file with run_python."
        )
    return RuntimeError(f"Firestore error: {_cut(msg, 500)}")


# ----------------------------------------------------------------------- tool factory


def make_firestore_tools(cfg: FirestoreConfig, masker: Masker, client: Any = None) -> list[Tool]:
    _client: list[Any] = [client]

    def db() -> Any:
        if _client[0] is None:
            from .client import make_client

            _client[0] = make_client(cfg)
        return _client[0]

    # ------------------------------------------------------------------ explore
    @tool(
        name="firestore_explore",
        timeout=60,
        status_text=lambda a: f"Looking at {a.get('path') or 'the database'}…",
    )
    def firestore_explore(path: str = "") -> dict:
        """Explore the Firestore database structure. Firestore has no fixed schema, so use this first.
        - path empty: list the top-level collections.
        - path is a collection (e.g. "products" or "stores/s1/orders"): its fields and types (guessed from sample documents), document count, subcollections.
        - path is a document (e.g. "products/abc123"): that document's data and subcollections.

        Args:
            path: Empty, a collection path or a document path.
        """
        try:
            client = db()
            seg = _segments(path)
            if not seg:
                cols = [c.id for c in client.collections()]
                return {"collections": cols, "hint": "Call firestore_explore with a collection name to see its fields."}

            if len(seg) % 2 == 1:  # collection
                coll_path = "/".join(seg)
                coll = client.collection(coll_path)
                docs = list(coll.limit(cfg.sample_size).stream())
                hidden = masker.fields_for(seg[-1])
                fields: dict[str, dict[str, Any]] = {}
                for d in docs:
                    for k, v in (d.to_dict() or {}).items():
                        f = fields.setdefault(k, {"types": set(), "present": 0, "example": None})
                        f["types"].add(type_name(v))
                        f["present"] += 1
                        if f["example"] is None and v is not None:
                            if k in hidden:
                                f["example"] = MASK
                            elif isinstance(v, dict):
                                f["example"] = "map with keys: " + ", ".join(list(v)[:10])
                            else:
                                f["example"] = _cut(str(serialize(v)))
                try:
                    count = client.collection(coll_path).count().get()[0][0].value
                except Exception:
                    count = None
                subs: set[str] = set()
                for d in docs[:3]:
                    subs.update(c.id for c in d.reference.collections())
                return {
                    "collection": coll_path,
                    "document_count": count,
                    "sampled_documents": len(docs),
                    "fields": [
                        {"name": k, "types": sorted(f["types"]), "present_in_sample": f"{f['present']}/{len(docs)}", "example": f["example"]}
                        for k, f in fields.items()
                    ],
                    "subcollections": sorted(subs),
                    "example_document_ids": [d.id for d in docs[:5]],
                    "note": "Each document also has an id (shown as _id in query results). Timestamp fields need value_type='timestamp' in filters.",
                }

            snap = client.document("/".join(seg)).get()
            if not snap.exists:
                raise RuntimeError(f"No document exists at '{'/'.join(seg)}'.")
            data = masker.apply(serialize(snap.to_dict() or {}), seg[-2])
            return {
                "path": snap.reference.path,
                "id": snap.id,
                "data": data,
                "subcollections": [c.id for c in snap.reference.collections()],
            }
        except RuntimeError:
            raise
        except Exception as e:
            raise _friendly_error(e) from None

    # ------------------------------------------------------------------ query
    @tool(
        name="firestore_query",
        timeout=120,
        soft_timeout=45,
        status_text=lambda a: ("Calculating on " if a.get("aggregate") else "Querying ") + f"{a.get('collection')}…",
    )
    def firestore_query(
        collection: str,
        filters: list[Filter] | None = None,
        order_by: list[OrderBy] | None = None,
        limit: int | None = None,
        select: list[str] | None = None,
        aggregate: list[Aggregation] | None = None,
        collection_group: bool = False,
    ) -> Any:
        """Query documents in a Firestore collection.
        - With `aggregate`: counts/sums/averages are computed by Firestore itself and only the numbers are returned (fast; best for totals).
        - Without `aggregate`: returns matching documents (each with its _id). Big results are saved to a workspace file automatically and you get a preview.
        Firestore cannot join collections; fetch each collection and combine with run_python if needed.

        Args:
            collection: Collection path, e.g. "products" or "stores/s1/orders" (or just a collection id when collection_group is true).
            filters: Conditions that must all be true.
            order_by: Sort order. Combining order_by with filters on other fields may need an index.
            limit: Maximum number of documents. Leave empty to fetch all matching documents (up to the server limit).
            select: Only return these fields (smaller output).
            aggregate: e.g. [{"op": "count"}] or [{"op": "sum", "field": "stock"}].
            collection_group: Search every collection with this id, at any depth (e.g. all "orders" subcollections).
        """
        from google.cloud.firestore_v1 import FieldFilter, Query
        from google.cloud.firestore_v1.aggregation import AggregationQuery

        try:
            client = db()
            seg = _segments(collection)
            if collection_group:
                if len(seg) != 1:
                    raise RuntimeError("With collection_group=true, 'collection' must be a single collection id like 'orders'.")
                q: Any = client.collection_group(seg[0])
            else:
                if len(seg) % 2 == 0:
                    raise RuntimeError(f"'{collection}' is a document path, not a collection. Use firestore_explore to read one document.")
                q = client.collection("/".join(seg))

            for f in filters or []:
                value = f.value
                if f.value_type == "timestamp":
                    value = _parse_ts(value)
                elif f.value_type == "reference":
                    value = [client.document(v) for v in value] if isinstance(value, list) else client.document(value)
                q = q.where(filter=FieldFilter(f.field, f.op, value))

            if aggregate:
                # A bare CollectionReference (no filters yet) is not a Query; _query() converts it.
                base = q._query() if hasattr(q, "_query") else q
                aq = AggregationQuery(base.limit(limit) if limit else base)
                aliases = []
                for a in aggregate:
                    base = a.alias or (f"{a.op}_{a.field}" if a.field else a.op)
                    alias, n = base, 2
                    while alias in aliases:
                        alias, n = f"{base}_{n}", n + 1
                    aliases.append(alias)
                    if a.op == "count":
                        aq.count(alias=alias)
                    elif not a.field:
                        raise RuntimeError(f"'{a.op}' needs a field.")
                    elif a.op == "sum":
                        aq.sum(a.field, alias=alias)
                    else:
                        aq.avg(a.field, alias=alias)
                values: dict[str, Any] = {}
                for result_group in aq.get():
                    for r in result_group:
                        values[r.alias] = r.value
                return {"collection": collection, "filters": [f.model_dump() for f in filters or []], "results": values}

            for o in order_by or []:
                q = q.order_by(o.field, direction=Query.DESCENDING if o.direction == "desc" else Query.ASCENDING)
            if select:
                q = q.select(select)
            cap = min(limit, cfg.max_docs) if limit else cfg.max_docs
            q = q.limit(cap + 1)

            coll_id = seg[-1]
            rows: list[dict[str, Any]] = []
            more = False
            for snap in q.stream():
                if len(rows) >= cap:
                    more = True
                    break
                row: dict[str, Any] = {"_id": snap.id}
                if collection_group:
                    row["_path"] = snap.reference.path
                row.update(serialize(snap.to_dict() or {}))
                rows.append(masker.apply(row, coll_id))

            if not rows:
                return {
                    "rows": [],
                    "count": 0,
                    "note": "No documents matched. Check field names and value types with firestore_explore (timestamps need value_type='timestamp'; numbers stored as strings won't match numbers).",
                }
            if more and not limit:
                return {
                    "rows": rows,
                    "count": len(rows),
                    "note": f"Stopped at the server limit of {cfg.max_docs} documents; more documents match. Use aggregate for totals or add filters.",
                }
            return rows
        except RuntimeError:
            raise
        except Exception as e:
            raise _friendly_error(e) from None

    # ------------------------------------------------------------------ write
    @tool(
        name="firestore_write",
        requires_approval=True,
        enabled=False,
        timeout=60,
        status_text=lambda a: f"Writing ({a.get('op')}) {a.get('path')}…",
    )
    def firestore_write(op: Literal["set", "update", "delete", "add"], path: str, ctx: ToolContext, data: dict | None = None, merge: bool = False) -> dict:
        """Change data in Firestore. Every call is shown to the user for approval first.
        - set: create or replace the document at path (merge=true keeps fields not in data)
        - update: change only the given fields of an existing document
        - delete: delete the document at path
        - add: create a new document with an automatic id in the collection at path

        Args:
            op: set, update, delete or add.
            path: Document path (set/update/delete) or collection path (add).
            data: Field values for set/update/add. Write timestamps as {"$timestamp": "2026-01-31T10:00:00Z"}.
            merge: For set only: merge into the existing document instead of replacing it.
        """
        allowed_ops = ctx.options.get("allowed_ops")
        if allowed_ops and op not in allowed_ops:
            raise RuntimeError(f"Operation '{op}' is not allowed in this project (allowed: {allowed_ops}).")
        seg = _segments(path)
        allowed_cols = ctx.options.get("allowed_collections")
        if allowed_cols and not any(s in allowed_cols for s in seg[0::2]):
            raise RuntimeError(f"Writing to '{path}' is not allowed in this project (allowed collections: {allowed_cols}).")

        def convert(v: Any) -> Any:
            if isinstance(v, dict):
                if set(v) == {"$timestamp"}:
                    return _parse_ts(v["$timestamp"])
                return {k: convert(x) for k, x in v.items()}
            if isinstance(v, list):
                return [convert(x) for x in v]
            return v

        try:
            client = db()
            if op == "add":
                if len(seg) % 2 == 0:
                    raise RuntimeError("For 'add', path must be a collection.")
                _, ref = client.collection("/".join(seg)).add(convert(data or {}))
                return {"ok": True, "op": op, "path": ref.path}
            if len(seg) % 2 == 1 or not seg:
                raise RuntimeError(f"For '{op}', path must be a document path like 'collection/docId'.")
            ref = client.document("/".join(seg))
            if op == "set":
                ref.set(convert(data or {}), merge=merge)
            elif op == "update":
                if not data:
                    raise RuntimeError("update needs data")
                ref.update(convert(data))
            else:
                ref.delete()
            return {"ok": True, "op": op, "path": ref.path}
        except RuntimeError:
            raise
        except Exception as e:
            raise _friendly_error(e) from None

    return [firestore_explore, firestore_query, firestore_write]
