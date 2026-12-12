# Agent Engine

A plug-in AI agent engine. A project sends a prompt; an AI model decides which **tools** to call (query Firestore, run Python, send email, your own tools…); the engine **runs them safely**, feeds results back and loops until the task is done, streaming live progress the whole time.

Write it once, use it in every project: as a **Python library** or as an **HTTP service** for any language.

```python
from agent_engine import Agent

agent = Agent.from_yaml("agent.yaml")          # models, tools, limits, database
result = agent.run("How many TVs are in stock? Chart them by brand and email it to my boss.")
print(result.answer)
```

## Features
- **Any AI provider** (Groq, Gemini, OpenRouter, Claude, OpenAI, Ollama…) via LiteLLM, with a **fallback chain**
- **Firestore tools**: explore structure, query, server-side count/sum/avg, optional writes
- **Python sandbox**: AI-written pandas/matplotlib code runs in a locked Docker container (no network, no host access)
- **Email** with attachments; **webhook tools** from apps in any language; your own tools with one decorator
- **Approvals** for risky actions, **step limits** with continue/stop, **soft/hard timeouts**, clarifying questions
- **Live events**: dim status lines, partial results (checkpoints), expandable step trace, file artifacts
- **Sessions**: follow-up prompts keep history and files; users are isolated from each other
- **Big results** saved to files with a preview for the AI; **masked fields** never reach the AI

## Quick start
```bash
python -m venv .venv && .venv\Scripts\activate
pip install -e ".[all,dev]"
set GROQ_API_KEY=...                         # or GEMINI_API_KEY (free tiers)

# optional, for the demo: Firestore emulator with fake data + Docker Desktop running
npx firebase-tools emulators:start --only firestore --project demo-agent-engine
python examples/seed_firestore.py
python -m aiosmtpd -n -l localhost:1025       # fake mail server that prints emails

python examples/embed_example.py             # chat with the agent in the terminal
```
As a service: `set AGENT_CONFIG=examples\agent.yaml` + `set AGENT_API_KEY=...` → `python -m server` → http://localhost:8000/docs

## Docs
- **[How it works](docs/HOW_IT_WORKS.md)**: plain-language tour of the design and every source file
- **[Integration guide](docs/INTEGRATION_GUIDE.md)**: config reference, models, Firestore, writing tools, HTTP API, events, safety checklist

## Tests
```bash
pytest            # sandbox tests need Docker; Firestore tests need the emulator on localhost:8080 (skipped otherwise)
```
