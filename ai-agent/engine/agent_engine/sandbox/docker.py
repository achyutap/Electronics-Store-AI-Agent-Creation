"""Docker sandbox: where AI-written Python runs, fully cut off from the server.

Each container is started with:
  --network none         no internet, cannot send data anywhere
  --read-only            the container's own system files cannot be changed
  --tmpfs /workspace     a small in-memory disk; the server's folders are NOT mounted
  --cap-drop ALL, --security-opt no-new-privileges, --user 1000   no admin powers
  --memory / --cpus / --pids-limit                                no resource exhaustion
  timeout -s KILL        every script is killed after the tool's hard timeout

Files move by copying, never by sharing a folder:
  before a script: new/changed workspace files are streamed INTO the container (tar)
  after a script:  new/changed files are streamed OUT, checked (no links, no paths
                   escaping the workspace, size limit) and saved in the workspace.

Speed: the image is built once with all libraries. Containers start in about a
second, only when a session first runs Python, and a small pool of idle
containers is kept ready so even that second is usually skipped.
"""

from __future__ import annotations

import asyncio
import io
import logging
import tarfile
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Awaitable, Callable

from ..config import SandboxConfig
from ..workspace import Workspace

log = logging.getLogger("agent_engine.sandbox")
LABEL = "agent-engine.sandbox=1"
DOCKERFILE_DIR = Path(__file__).parent
MAX_STDOUT = 200_000
MAX_STDERR = 50_000


class SandboxUnavailableError(Exception):
    pass


@dataclass
class ExecResult:
    exit_code: int
    stdout: str
    stderr: str
    killed: bool
    new_files: list[str]
    skipped_files: list[str]


async def _docker(*args: str, stdin: bytes | None = None, timeout: float | None = 120, limit: int = MAX_STDOUT) -> tuple[int, bytes, bytes]:
    proc = await asyncio.create_subprocess_exec(
        "docker",
        *args,
        stdin=asyncio.subprocess.PIPE if stdin is not None else asyncio.subprocess.DEVNULL,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )

    async def feed() -> None:
        if stdin is not None and proc.stdin:
            try:
                proc.stdin.write(stdin)
                await proc.stdin.drain()
            finally:
                proc.stdin.close()

    async def read(stream: asyncio.StreamReader | None, cap: int) -> bytes:
        buf = bytearray()
        if stream is None:
            return b""
        while chunk := await stream.read(65536):
            if len(buf) < cap:
                buf.extend(chunk[: cap - len(buf)])
            # beyond the cap we keep reading (so the process doesn't block) but discard
        return bytes(buf)

    try:
        _, out, err = await asyncio.wait_for(
            asyncio.gather(feed(), read(proc.stdout, limit), read(proc.stderr, MAX_STDERR)), timeout=timeout
        )
        rc = await proc.wait()
        return rc, out, err
    except BaseException:
        if proc.returncode is None:
            proc.kill()
        raise


class SandboxManager:
    def __init__(self, cfg: SandboxConfig) -> None:
        self.cfg = cfg
        self._pool: list[str] = []
        self._assigned: dict[str, str] = {}  # session_id -> container id
        self._synced: dict[str, dict[str, tuple[int, float]]] = {}  # session_id -> host files already inside
        self._lock = asyncio.Lock()
        self._session_locks: dict[str, asyncio.Lock] = {}
        self._ready: asyncio.Event | None = None
        self._prepare_task: asyncio.Task[None] | None = None
        self._fill_task: asyncio.Task[None] | None = None
        self._available: bool | None = None
        self.error: str | None = None

    # ------------------------------------------------------------------ setup
    async def available(self) -> bool:
        if self._available is None:
            try:
                rc, out, err = await _docker("version", "--format", "{{.Server.Version}}", timeout=20)
                self._available = rc == 0 and bool(out.strip())
                if not self._available:
                    self.error = err.decode(errors="replace").strip()[:300] or "Docker daemon not reachable"
            except (FileNotFoundError, asyncio.TimeoutError) as e:
                self._available, self.error = False, f"Docker not usable: {e}"
        return self._available

    def start_background(self, emit_status: Callable[[str], Awaitable[None]] | None = None) -> None:
        """Remove leftovers, build the image if needed and fill the pool, without blocking."""
        if self._prepare_task is None:
            self._ready = asyncio.Event()
            self._prepare_task = asyncio.get_running_loop().create_task(self._prepare())

    async def _prepare(self) -> None:
        assert self._ready is not None
        try:
            await self._remove_leftovers()
            await self.ensure_image()
            self._schedule_fill()
        except Exception as e:
            self.error = f"sandbox setup failed: {e}"
            log.error(self.error)
        finally:
            self._ready.set()

    async def ensure_image(self) -> None:
        rc, _, _ = await _docker("image", "inspect", self.cfg.image, timeout=30)
        if rc == 0:
            return
        log.warning("building sandbox image %s (one-time, may take a few minutes)…", self.cfg.image)
        rc, out, err = await _docker("build", "-t", self.cfg.image, str(DOCKERFILE_DIR), timeout=1800)
        if rc != 0:
            raise SandboxUnavailableError("image build failed: " + err.decode(errors="replace")[-1000:])

    async def _remove_leftovers(self) -> None:
        rc, out, _ = await _docker("ps", "-aq", "--filter", f"label={LABEL}", timeout=30)
        ids = out.decode().split()
        if ids:
            await _docker("rm", "-f", *ids, timeout=60)

    async def _create(self) -> str:
        c = self.cfg
        rc, out, err = await _docker(
            "run", "-d",
            "--label", LABEL,
            "--network", "none",
            "--read-only",
            "--tmpfs", "/tmp:rw,size=128m,mode=1777",
            "--tmpfs", f"/workspace:rw,size={c.workspace_size},mode=1777",
            "--cap-drop", "ALL",
            "--security-opt", "no-new-privileges",
            "--pids-limit", str(c.pids),
            "--memory", c.memory,
            "--memory-swap", c.memory,
            "--cpus", str(c.cpus),
            "--user", "1000:1000",
            c.image,
            timeout=120,
        )  # fmt: skip
        if rc != 0:
            raise SandboxUnavailableError("could not start sandbox container: " + err.decode(errors="replace").strip()[:500])
        return out.decode().strip()

    def _schedule_fill(self) -> None:
        if self.cfg.pool_size > 0 and (self._fill_task is None or self._fill_task.done()):
            self._fill_task = asyncio.get_running_loop().create_task(self._fill())

    async def _fill(self) -> None:
        try:
            while len(self._pool) < self.cfg.pool_size:
                cid = await self._create()
                async with self._lock:
                    self._pool.append(cid)
        except Exception as e:
            log.warning("could not pre-start sandbox containers: %s", e)

    async def _container_for(self, session_id: str) -> str:
        if self._ready is not None:
            await self._ready.wait()
        if self.error and not self._pool:
            raise SandboxUnavailableError(self.error)
        async with self._lock:
            cid = self._assigned.get(session_id)
            if cid:
                return cid
            cid = self._pool.pop(0) if self._pool else None
        if cid is None:
            cid = await self._create()
        async with self._lock:
            self._assigned[session_id] = cid
            self._synced[session_id] = {}
        self._schedule_fill()
        return cid

    # ------------------------------------------------------------------ run
    async def run(self, session_id: str, workspace: Workspace, code: str, timeout: float) -> ExecResult:
        lock = self._session_locks.setdefault(session_id, asyncio.Lock())
        async with lock:
            try:
                return await self._run(session_id, workspace, code, timeout)
            except asyncio.CancelledError:
                # the user or a timeout stopped the tool: kill the container so the script really stops
                await asyncio.shield(self.release(session_id))
                raise

    async def _run(self, session_id: str, workspace: Workspace, code: str, timeout: float) -> ExecResult:
        cid = await self._container_for(session_id)
        await self._sync_in(session_id, cid, workspace)
        before = await self._listing(cid)

        t = max(int(timeout), 1)
        rc, out, err = await _docker(
            "exec", "-i", "-w", "/workspace", cid,
            "sh", "-c", f"cat > /tmp/main.py && exec timeout -s KILL {t} python -u /tmp/main.py",
            stdin=code.encode("utf-8"),
            timeout=t + 30,
        )  # fmt: skip
        killed = rc in (137, -9)
        stderr = err.decode("utf-8", errors="replace")
        if killed:
            stderr += f"\n[The script was killed: it exceeded the time limit ({t}s) or the memory limit ({self.cfg.memory}).]"

        after = await self._listing(cid)
        changed = [n for n, meta in after.items() if before.get(n) != meta]
        new_files, skipped = await self._sync_out(session_id, cid, workspace, changed, after)
        return ExecResult(rc, out.decode("utf-8", errors="replace"), stderr, killed, new_files, skipped)

    async def _listing(self, cid: str) -> dict[str, tuple[int, str]]:
        rc, out, _ = await _docker("exec", cid, "find", "/workspace", "-type", "f", "-printf", "%P\\t%s\\t%T@\\n", timeout=30)
        files: dict[str, tuple[int, str]] = {}
        for line in out.decode("utf-8", errors="replace").splitlines():
            parts = line.split("\t")
            if len(parts) == 3:
                files[parts[0]] = (int(parts[1]), parts[2])
        return files

    async def _sync_in(self, session_id: str, cid: str, ws: Workspace) -> None:
        snap = ws.snapshot()
        synced = self._synced.setdefault(session_id, {})
        todo = [n for n, meta in snap.items() if synced.get(n) != meta]
        if not todo:
            return
        buf = io.BytesIO()
        with tarfile.open(fileobj=buf, mode="w") as tar:
            for n in todo:
                tar.add(str(ws.path(n)), arcname=n, recursive=False)
        rc, _, err = await _docker("exec", "-i", cid, "tar", "-x", "-C", "/workspace", "-f", "-", stdin=buf.getvalue(), timeout=300)
        if rc != 0:
            raise SandboxUnavailableError("copying files into the sandbox failed: " + err.decode(errors="replace")[:300])
        synced.update({n: snap[n] for n in todo})

    async def _sync_out(
        self, session_id: str, cid: str, ws: Workspace, changed: list[str], listing: dict[str, tuple[int, str]]
    ) -> tuple[list[str], list[str]]:
        max_bytes = int(self.cfg.max_file_mb * 1024 * 1024)
        wanted = [n for n in changed if listing[n][0] <= max_bytes]
        skipped = [n for n in changed if listing[n][0] > max_bytes]
        if not wanted:
            return [], skipped
        rc, out, err = await _docker(
            "exec", cid, "tar", "-c", "-C", "/workspace", "-f", "-", "--", *wanted, timeout=300, limit=max_bytes * len(wanted) + 1_000_000
        )  # fmt: skip
        if rc != 0:
            raise SandboxUnavailableError("copying files out of the sandbox failed: " + err.decode(errors="replace")[:300])
        saved: list[str] = []
        with tarfile.open(fileobj=io.BytesIO(out), mode="r") as tar:
            for member in tar.getmembers():
                if not member.isfile():
                    continue  # links, devices, etc. are ignored
                try:
                    target = ws.path(member.name)
                except ValueError:
                    continue  # tried to escape the workspace
                target.parent.mkdir(parents=True, exist_ok=True)
                src = tar.extractfile(member)
                if src is None:
                    continue
                target.write_bytes(src.read())
                saved.append(Path(member.name).as_posix())
        ws.remove_symlinks()
        snap = ws.snapshot()
        self._synced.setdefault(session_id, {}).update({n: snap[n] for n in saved if n in snap})
        return saved, skipped

    # ------------------------------------------------------------------ cleanup
    async def release(self, session_id: str) -> None:
        async with self._lock:
            cid = self._assigned.pop(session_id, None)
            self._synced.pop(session_id, None)
        if cid:
            await _docker("rm", "-f", cid, timeout=60)

    async def close(self) -> None:
        for t in (self._prepare_task, self._fill_task):
            if t and not t.done():
                t.cancel()
        async with self._lock:
            ids = list(self._assigned.values()) + self._pool
            self._assigned.clear()
            self._pool.clear()
            self._synced.clear()
        if ids:
            try:
                await _docker("rm", "-f", *ids, timeout=60)
            except Exception:
                pass

    def info(self) -> dict[str, Any]:
        return {"available": self._available, "error": self.error, "pool": len(self._pool), "active": len(self._assigned)}
