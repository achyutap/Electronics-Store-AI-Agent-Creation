"""run_python: run AI-written Python inside the session's Docker sandbox."""

from __future__ import annotations

from ..base import Tool, ToolContext, tool

MAX_STDOUT_FOR_AI = 6000
MAX_STDERR_FOR_AI = 3000


def make_run_python() -> Tool:
    @tool(name="run_python", timeout=120, soft_timeout=45, status_text=lambda a: "Running Python in the sandbox…")
    async def run_python(code: str, ctx: ToolContext) -> dict:
        """Run a Python 3.12 script in an isolated sandbox and get its printed output.

        The working directory is your workspace: workspace files (e.g. result_1.csv) can be opened by name, and files you save (e.g. plt.savefig("chart.png"), df.to_csv("summary.csv")) are kept and shown to the user. Installed: pandas, numpy, matplotlib, seaborn, scipy, openpyxl. There is NO internet and NO database access inside the sandbox. Print only what you need (summaries, not whole tables). Variables are not kept between calls; files are.

        Args:
            code: The complete Python script to run.
        """
        if ctx.sandbox is None:
            return {"error": "The Python sandbox is not available on this server."}
        res = await ctx.sandbox.run(ctx.session_id, ctx.workspace, code, timeout=ctx.timeout or 120)
        if ctx.emit:
            for f in res.new_files:
                await ctx.emit("artifact", {"name": f, "kind": "file", "tool": "run_python"})
        out = {
            "exit_code": res.exit_code,
            "stdout": _cut(res.stdout, MAX_STDOUT_FOR_AI),
            "stderr": _cut(res.stderr, MAX_STDERR_FOR_AI),
            "files_created_or_changed": res.new_files,
        }
        if res.skipped_files:
            out["files_not_kept_too_large"] = res.skipped_files
        return out

    return run_python


def _cut(s: str, n: int) -> str:
    if len(s) <= n:
        return s
    half = n // 2
    return s[:half] + f"\n…[{len(s) - n} characters cut]…\n" + s[-half:]
