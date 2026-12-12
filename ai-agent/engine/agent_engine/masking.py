"""Remove sensitive fields before data reaches the AI.

Config example:
    masked_fields: [password, users.phone, users.address]

"password"     -> removed wherever a key with that name appears
"users.phone"  -> removed only from documents of the "users" collection
"""

from __future__ import annotations

from typing import Any

MASK = "[hidden]"


class Masker:
    def __init__(self, fields: list[str]) -> None:
        self.everywhere: set[str] = set()
        self.by_collection: dict[str, set[str]] = {}
        for f in fields:
            if "." in f:
                coll, field = f.rsplit(".", 1)
                self.by_collection.setdefault(coll.split("/")[-1], set()).add(field)
            else:
                self.everywhere.add(f)

    def fields_for(self, collection: str | None) -> set[str]:
        names = set(self.everywhere)
        if collection:
            names |= self.by_collection.get(collection.strip("/").split("/")[-1], set())
        return names

    def apply(self, value: Any, collection: str | None = None) -> Any:
        names = self.fields_for(collection)
        return _mask(value, names) if names else value


def _mask(value: Any, names: set[str]) -> Any:
    if isinstance(value, dict):
        return {k: (MASK if k in names else _mask(v, names)) for k, v in value.items()}
    if isinstance(value, list):
        return [_mask(v, names) for v in value]
    return value
