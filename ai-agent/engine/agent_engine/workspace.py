"""A session's private folder: saved query results and files made by scripts.

Every session gets workspaces/<session_id>/. Tools only reach files through
Workspace.path(), which refuses anything that would leave the folder
("../other_session/x.csv", absolute paths, symlinks pointing outside).
"""

from __future__ import annotations

import os
import shutil
import threading
from pathlib import Path


class WorkspacePathError(ValueError):
    pass


class Workspace:
    def __init__(self, root: str | Path) -> None:
        self.root = Path(root).resolve()
        self.root.mkdir(parents=True, exist_ok=True)
        self._lock = threading.Lock()

    def path(self, name: str) -> Path:
        """Safe absolute path for a file name inside this workspace."""
        if not name or name.strip() in (".", ""):
            raise WorkspacePathError("empty file name")
        candidate = (self.root / name).resolve()
        if candidate != self.root and not candidate.is_relative_to(self.root):
            raise WorkspacePathError(f"'{name}' is outside the workspace")
        return candidate

    def new_name(self, prefix: str, ext: str) -> str:
        """Next free name like result_3.csv (thread-safe)."""
        ext = ext.lstrip(".")
        with self._lock:
            n = 1
            while (self.root / f"{prefix}_{n}.{ext}").exists() or (self.root / f"{prefix}_{n}.json").exists():
                n += 1
            # reserve the name immediately so a parallel call can't take it
            (self.root / f"{prefix}_{n}.{ext}").touch()
            return f"{prefix}_{n}.{ext}"

    def files(self) -> list[dict[str, object]]:
        out = []
        for p in sorted(self.root.rglob("*")):
            if p.is_file() and not p.is_symlink():
                st = p.stat()
                out.append({"name": p.relative_to(self.root).as_posix(), "size": st.st_size, "modified": st.st_mtime})
        return out

    def snapshot(self) -> dict[str, tuple[int, float]]:
        return {str(f["name"]): (int(f["size"]), float(f["modified"])) for f in self.files()}  # type: ignore[arg-type]

    def remove_symlinks(self) -> None:
        """Files copied out of a sandbox must never be links pointing elsewhere."""
        for dirpath, dirnames, filenames in os.walk(self.root):
            for n in dirnames + filenames:
                p = Path(dirpath) / n
                if p.is_symlink():
                    p.unlink()

    def delete(self) -> None:
        shutil.rmtree(self.root, ignore_errors=True)
