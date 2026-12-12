"""Sandbox isolation tests. They need Docker running and are skipped otherwise."""

from __future__ import annotations

import asyncio
import subprocess
import time

import pytest

from agent_engine.config import SandboxConfig
from agent_engine.sandbox.docker import SandboxManager
from agent_engine.workspace import Workspace


def _docker_ok() -> bool:
    try:
        return subprocess.run(["docker", "info"], capture_output=True, timeout=20).returncode == 0
    except Exception:
        return False


pytestmark = pytest.mark.skipif(not _docker_ok(), reason="Docker is not running")


@pytest.fixture
async def sandbox():
    sb = SandboxManager(SandboxConfig(pool_size=1, memory="256m"))
    assert await sb.available()
    sb.start_background()
    yield sb
    await sb.close()


async def test_files_in_and_out_and_libraries(sandbox, tmp_path):
    ws = Workspace(tmp_path / "s1")
    ws.path("data.csv").write_text("brand,stock\nA,3\nB,5\nA,4\n")
    code = """
import pandas as pd, matplotlib.pyplot as plt
df = pd.read_csv("data.csv")
s = df.groupby("brand")["stock"].sum()
print(s.to_dict())
s.plot.bar(); plt.savefig("chart.png")
"""
    t = time.time()
    r = await sandbox.run("s1", ws, code, timeout=60)
    assert r.exit_code == 0, r.stderr
    assert "{'A': 7, 'B': 5}" in r.stdout
    assert r.new_files == ["chart.png"] and ws.path("chart.png").stat().st_size > 1000
    print(f"first run: {time.time() - t:.2f}s")
    # second run in the same session sees the chart from before
    t = time.time()
    r2 = await sandbox.run("s1", ws, "import os; print(sorted(os.listdir('.')))", timeout=30)
    assert "chart.png" in r2.stdout and "data.csv" in r2.stdout
    print(f"second run: {time.time() - t:.2f}s")


async def test_no_network(sandbox, tmp_path):
    ws = Workspace(tmp_path / "s2")
    code = """
import urllib.request
try:
    urllib.request.urlopen("http://example.com", timeout=5); print("NETWORK OK")
except Exception as e:
    print("BLOCKED", type(e).__name__)
"""
    r = await sandbox.run("s2", ws, code, timeout=30)
    assert "BLOCKED" in r.stdout and "NETWORK OK" not in r.stdout


async def test_cannot_see_host_or_change_system(sandbox, tmp_path):
    ws = Workspace(tmp_path / "s3")
    code = """
import os
print("ws:", os.listdir("/workspace"))
for p in ["/usr/bin/evil", "/etc/evil"]:
    try:
        open(p, "w").write("x"); print("WROTE", p)
    except Exception as e:
        print("DENIED", p, type(e).__name__)
print("uid", os.getuid())
"""
    r = await sandbox.run("s3", ws, code, timeout=30)
    assert "WROTE" not in r.stdout and r.stdout.count("DENIED") == 2
    assert "uid 1000" in r.stdout


async def test_sessions_are_separate(sandbox, tmp_path):
    a, b = Workspace(tmp_path / "a"), Workspace(tmp_path / "b")
    a.path("secret_a.txt").write_text("A")
    await sandbox.run("a", a, "print(1)", timeout=30)
    r = await sandbox.run("b", b, "import os; print(os.listdir('.'))", timeout=30)
    assert "secret_a" not in r.stdout


async def test_infinite_loop_is_killed(sandbox, tmp_path):
    ws = Workspace(tmp_path / "s4")
    t = time.time()
    r = await sandbox.run("s4", ws, "while True: pass", timeout=3)
    assert r.killed and time.time() - t < 20
    # the session still works afterwards
    r2 = await sandbox.run("s4", ws, "print('alive')", timeout=30)
    assert "alive" in r2.stdout


async def test_memory_bomb_is_killed(sandbox, tmp_path):
    ws = Workspace(tmp_path / "s5")
    r = await sandbox.run("s5", ws, "x = bytearray(2 * 1024**3); print('allocated')", timeout=30)
    assert "allocated" not in r.stdout


async def test_symlink_escape_is_not_copied_back(sandbox, tmp_path):
    ws = Workspace(tmp_path / "s6")
    r = await sandbox.run("s6", ws, "import os; os.symlink('/etc/passwd', 'link'); open('ok.txt','w').write('fine')", timeout=30)
    assert r.new_files == ["ok.txt"]
    assert not (ws.root / "link").exists()


async def test_cancel_kills_script(sandbox, tmp_path):
    ws = Workspace(tmp_path / "s7")
    task = asyncio.ensure_future(sandbox.run("s7", ws, "import time; time.sleep(60)", timeout=120))
    await asyncio.sleep(3)
    task.cancel()
    await asyncio.gather(task, return_exceptions=True)
    assert "s7" not in sandbox._assigned
