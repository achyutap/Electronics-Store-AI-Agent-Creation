"""Use the engine as a Python library, with a tiny terminal "UI".

    set GROQ_API_KEY=...                (or GEMINI_API_KEY; see agent.yaml)
    python examples/embed_example.py

Dim lines = live status, "»" lines = checkpoints, questions (approve / continue) are
asked in the terminal. Prompts typed one after another share one session, so
follow-ups like "now make it a pie chart" work.
"""

from __future__ import annotations

import asyncio
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from agent_engine import Agent, Event, Interaction  # noqa: E402

DIM, BOLD, CYAN, YELLOW, RESET = "\033[2m", "\033[1m", "\033[36m", "\033[33m", "\033[0m"


def show(ev: Event) -> None:
    d = ev.data
    if ev.type == "status":
        print(f"{DIM}  … {d['text']}{RESET}")
    elif ev.type == "checkpoint":
        print(f"{CYAN}  » {d['message']}{RESET}")
    elif ev.type == "note":
        print(f"{DIM}  (AI: {d['text'][:200]}){RESET}")
    elif ev.type == "step_finished":
        print(f"{DIM}  ✓ {d['tool']} [{d['status']}] {d['summary'][:100]} ({d['duration']}s){RESET}")
    elif ev.type == "artifact":
        print(f"{DIM}  📎 file: {d['name']}{RESET}")


async def ask_in_terminal(it: Interaction) -> str:
    print(f"\n{YELLOW}{BOLD}? {it.message}{RESET}")
    if it.details.get("args"):
        print(json.dumps(it.details["args"], indent=2, ensure_ascii=False)[:3000])
    if it.options:
        print(f"  options: {' / '.join(it.options)}")
    answer = (await asyncio.to_thread(input, "  your answer> ")).strip()
    return answer or it.default


async def main() -> None:
    agent = Agent.from_yaml(Path(__file__).parent / "agent.yaml", interaction_handler=ask_in_terminal, on_event=show)

    @agent.tool
    def inr_to_usd(amount_inr: float) -> float:
        """Convert an amount in Indian rupees to US dollars (fixed demo rate).

        Args:
            amount_inr: Amount in INR.
        """
        return round(amount_inr / 84.0, 2)

    await agent.start()
    session_id = None
    print(f"{BOLD}Agent ready.{RESET} Tools: {', '.join(t.name for t in agent.registry.enabled())}. Empty line to quit.")
    try:
        while True:
            prompt = (await asyncio.to_thread(input, f"\n{BOLD}you> {RESET}")).strip()
            if not prompt:
                break
            result = await agent.arun(prompt, session_id=session_id)
            session_id = result.session_id
            print(f"\n{BOLD}agent [{result.status}]>{RESET} {result.answer}")
            if result.files:
                print(f"{DIM}files: {result.files}  (in {agent.sessions.get_or_create(session_id).workspace.root}){RESET}")
            print(f"{DIM}models: {result.models}  tokens: {result.usage}{RESET}")
    finally:
        await agent.aclose()


if __name__ == "__main__":
    asyncio.run(main())
