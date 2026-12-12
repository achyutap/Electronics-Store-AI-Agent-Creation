"""show_to_user and ask_user: the AI talking to the user in the middle of a task."""

from __future__ import annotations

from ..base import Tool, ToolContext, tool


def make_show_to_user() -> Tool:
    @tool(name="show_to_user", timeout=10, status_text=lambda a: "Sharing progress…")
    async def show_to_user(message: str, ctx: ToolContext) -> str:
        """Show a short progress update or partial result to the user immediately, while you continue working. Use it when a sub-task finishes (e.g. "There are 42 TVs in stock."). Do not use it for the final answer.

        Args:
            message: Short user-facing text.
        """
        if ctx.emit:
            await ctx.emit("checkpoint", {"message": message})
        return "Shown to the user. Continue with the task."

    return show_to_user


def make_ask_user(interaction_timeout: float) -> Tool:
    @tool(name="ask_user", timeout=interaction_timeout + 30, status_text=lambda a: "Waiting for your answer…")
    async def ask_user(question: str, ctx: ToolContext, choices: list[str] | None = None) -> str:
        """Ask the user one short clarifying question and wait for the answer. Only use this when the request is truly ambiguous.

        Args:
            question: The question to ask.
            choices: Optional suggested answers the user can pick from.
        """
        if ctx.ask is None:
            return "Asking the user is not possible here. Make a reasonable assumption and state it."
        ans = await ctx.ask(
            kind="ask_user",
            message=question,
            options=list(choices or []),
            default="no_answer",
            allow_text=True,
            timeout=interaction_timeout,
        )
        if ans.by == "default":
            return "The user did not answer. Make a reasonable assumption and state it in your answer, or stop and explain."
        return f"The user answered: {ans.text if ans.text else ans.choice}"

    return ask_user
