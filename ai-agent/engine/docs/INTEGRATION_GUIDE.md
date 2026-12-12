# Integration guide: using the Agent Engine in a project

This guide is for plugging the engine into a new project: installing it, configuring models and tools, writing your own tools, and calling it from any language. For *how it works inside*, see [HOW_IT_WORKS.md](HOW_IT_WORKS.md).

**Contents**
1. [Pick a mode: library or service](#1-pick-a-mode)
2. [Install](#2-install)
3. [Config file reference](#3-config-file-reference)
4. [AI models and fallback](#4-ai-models-and-fallback)
5. [Connect Firestore](#5-connect-firestore)
6. [Email](#6-email)
7. [Python sandbox (Docker)](#7-python-sandbox-docker)
8. [Use as a Python library](#8-use-as-a-python-library)
9. [Write your own tools](#9-write-your-own-tools)
10. [Tools in other languages (webhook tools)](#10-tools-in-other-languages-webhook-tools)
11. [Use as an HTTP service](#11-use-as-an-http-service)
12. [Events reference and building a UI](#12-events-reference-and-building-a-ui)
13. [Safety checklist](#13-safety-checklist)
14. [Troubleshooting](#14-troubleshooting)

---

## 1. Pick a mode

| Your project | Use |
|---|---|
| Python backend (FastAPI, Django, Flask, scripts) | **Library**: `from agent_engine import Agent` |
| Anything else (Node, Java, PHP, Go, mobile backend) | **Service**: run `python -m server`, call its HTTP API |
| Several projects on one machine | **Service** with one config per project (one server, one API key each) |

Both modes use the same engine, config file and tools.

## 2. Install

Requires Python 3.11+.

```bash
# from a local checkout (editable: changes to the engine apply to every project using it)
pip install -e "C:/path/to/AI-agent-engine[all]"

# or from git
pip install "agent-engine[all] @ git+https://github.com/achyutap/Electronics-Store-AI-Agent-Creation#subdirectory=ai-agent/engine"
```

Extras: `[firestore]` (Firestore tools), `[server]` (HTTP service), `[all]` (both), `[dev]` (tests).

## 3. Config file reference

One YAML file per project. `${VAR}` / `${VAR:-default}` are replaced by environment variables, so **never write secrets in the file**. Relative paths are relative to the YAML file. Only `models` is required; everything else has defaults.

```yaml
name: my-project                     # label (used in logs; project name on the server)
system_prompt: |                     # extra instructions for the AI in this project
  You help the sales team. Currency is INR.

models:                              # fallback chain, tried in order (see section 4)
  - model: groq/llama-3.3-70b-versatile
    api_key_env: GROQ_API_KEY        # env var holding the key
    temperature: 0.2                 # default 0.2
    timeout: 60                      # seconds per AI reply, default 60
    max_retries: 1                   # retries on temporary errors before the next model
  - gemini/gemini-2.5-flash          # short form: just the model string

data_dir: ./agent_data               # SQLite file + session workspaces

limits:
  max_steps: 15                      # one step = one AI reply (can hold several tool calls)
  step_extension: 10                 # steps added when the user chooses "continue"
  on_max_steps: ask                  # ask (continue/stop) | summarize (stop and summarize)
  interaction_timeout: 600           # seconds to wait for a user answer, then the safe default
  run_timeout: 1800                  # whole prompt, including waiting for answers
  inline_rows: 50                    # tables up to this size are sent to the AI in full
  preview_rows: 20                   # preview size for bigger tables (rest goes to a file)
  max_output_chars: 8000             # longer outputs are saved to a file and cut

session:
  idle_timeout_minutes: 30           # idle sessions (history+files+container) are deleted
  keep_turns: 4                      # earlier prompts kept in detail; older ones summarized

tools:                               # per-tool overrides (any tool, built-in or yours)
  send_email: { requires_approval: true }
  run_python: { timeout: 120, soft_timeout: 45 }
  firestore_write: false             # shorthand for { enabled: false }
  my_tool: { enabled: true, requires_approval: false, timeout: 30, soft_timeout: null, options: { any: value } }

masked_fields:                       # never sent to the AI
  - password                         # this key anywhere
  - users.phone                      # only in the "users" collection

firestore:     { enabled: false, project_id: null, credentials_path: null, emulator_host: null, database: null, sample_size: 20, max_docs: 50000 }
email:         { enabled: false, smtp_host: localhost, smtp_port: 587, username: null, password_env: null, from_addr: agent@localhost, starttls: true, allowed_domains: [] }
sandbox:       { enabled: true, image: agent-engine-sandbox:latest, memory: 1g, cpus: 1.0, pids: 128, workspace_size: 256m, pool_size: 2, max_file_mb: 50 }
remote_tools:  []                    # see section 10
```

You can also build the config in code: `AgentConfig.model_validate({...})` or `AgentConfig(models=[...], ...)`.

## 4. AI models and fallback

Any provider supported by [LiteLLM](https://docs.litellm.ai/docs/providers) works. The model string is `provider/model-name`:

| Provider | Example model string | Key env var | Notes |
|---|---|---|---|
| Groq | `groq/llama-3.3-70b-versatile` | `GROQ_API_KEY` | free tier, very fast |
| Google Gemini | `gemini/gemini-2.5-flash` | `GEMINI_API_KEY` | free tier ([aistudio.google.com](https://aistudio.google.com)) |
| OpenRouter | `openrouter/<model>:free` | `OPENROUTER_API_KEY` | some free models |
| Anthropic | `anthropic/claude-sonnet-5-5` | `ANTHROPIC_API_KEY` | paid, strongest tool use |
| OpenAI | `openai/<model>` | `OPENAI_API_KEY` | paid |
| Ollama (local) | `ollama/qwen2.5` + `api_base: http://localhost:11434` | none | runs on your machine |

Model names change over time, so check the provider's current list. The model **must support tool calling**.

**Fallback:** list several models. On rate limits, timeouts or outages the engine retries (`max_retries`), then moves to the next model. A wrong key or unknown model skips straight to the next. A run can even switch models in the middle, because the conversation is in one common format. `RunResult.models` shows which models answered.

> ⚠️ Free tiers may use your prompts and data for training. Use fake data while testing, and a paid tier (or a local model) for real company data.

## 5. Connect Firestore

```yaml
firestore:
  enabled: true
  project_id: my-firebase-project
  credentials_path: ./service-account.json     # keep it out of git (it's in .gitignore)
```

1. Firebase console → Project settings → Service accounts → *Generate new private key*.
2. **Read-only projects (recommended):** in Google Cloud IAM, create a separate service account with only the **Cloud Datastore Viewer** role (`roles/datastore.viewer`) and use its key. Then Google itself refuses writes, even if something went wrong in our code.
3. Without `credentials_path`, Application Default Credentials are used (e.g. on Google Cloud).

**Local testing with the emulator (no real data needed):**
```bash
npx firebase-tools emulators:start --only firestore --project demo-agent-engine   # needs Java 21+
python examples/seed_firestore.py           # fake store data on localhost:8080
```
and set `emulator_host: localhost:8080`.

**Allowing writes** (optional):
```yaml
tools:
  firestore_write:
    enabled: true                 # always asks the user for approval
    options:
      allowed_ops: [update, add]                # set / update / delete / add
      allowed_collections: [orders, notes]
```

## 6. Email

```yaml
email:
  enabled: true
  smtp_host: smtp.gmail.com
  smtp_port: 587
  username: you@gmail.com
  password_env: SMTP_PASSWORD     # Gmail: an "App password", not your normal password
  from_addr: you@gmail.com
  allowed_domains: [mycompany.com]   # optional: only these recipients
```
`send_email` asks for approval by default. The user sees recipients, subject, body and attachments first. For local testing, run a fake mail server that just prints mails: `python -m aiosmtpd -n -l localhost:1025` (with `smtp_port: 1025`, `starttls: false`).

## 7. Python sandbox (Docker)

1. Install and start **Docker Desktop**.
2. That's all. On first use the engine builds the image `agent-engine-sandbox:latest` (about a minute, about 730 MB, one time). To build it ahead of time: `docker build -t agent-engine-sandbox:latest agent_engine/sandbox`.
3. If Docker isn't running when the agent starts, `run_python` is switched off and a warning is logged. Nothing unsafe runs instead.

To add libraries, edit `agent_engine/sandbox/Dockerfile`, then rebuild with the command above. To turn Python off for a project: `tools: { run_python: false }` or `sandbox: { enabled: false }`.

## 8. Use as a Python library

### Simplest
```python
from agent_engine import Agent

agent = Agent.from_yaml("agent.yaml")
result = agent.run("How many TVs are in stock?")      # blocking
print(result.status, result.answer)                   # "done", "There are 76 TVs…"
agent.close()
```

### With a session, live events and questions (async)
```python
from agent_engine import Agent, Event, Interaction

def on_event(ev: Event):                 # sync or async
    if ev.type == "status":     print("…", ev.data["text"])
    if ev.type == "checkpoint": print("»", ev.data["message"])

async def ask(it: Interaction):          # called for approval / step_limit / soft_timeout / ask_user
    print(it.message, it.details)
    return "approve"                     # or "reject", "continue", "stop", "keep_waiting", free text

agent = Agent.from_yaml("agent.yaml", on_event=on_event, interaction_handler=ask)
await agent.start()                      # optional; arun() calls it

r1 = await agent.arun("Top 5 products by stock", session_id="user42-chat1")
r2 = await agent.arun("Now chart them", session_id="user42-chat1")   # follow-up: same session
await agent.aclose()
```

`RunResult` fields: `run_id`, `session_id`, `status` (`done` | `incomplete` | `failed` | `cancelled` | `timed_out`), `answer`, `steps` (list with `tool`, `args`, `status`, `summary`, `result_preview`, `files`), `files` (workspace files created/changed by this run), `models`, `usage` (tokens), `error`.

Files live in `agent.sessions.get_or_create(session_id).workspace.root`.

### Inside a web backend (non-blocking, answers come from your UI)
```python
run_id, session_id = await agent.start_run(prompt, session_id)   # returns immediately
async for ev in agent.events(run_id):                            # stream to your frontend
    ...
agent.answer(interaction_id, "approve")                          # when the user clicks
agent.get_run(run_id)          # status, answer, steps, pending_interactions
await agent.cancel_run(run_id)
```
Don't pass `interaction_handler` in this mode, so questions wait for `agent.answer()`. `start_run` raises `SessionBusyError` if the session is already running a prompt.

### Session ids
Use your own ids (letters, digits, `_`, `-`; max 64), e.g. `f"{user_id}-{chat_id}"`. Different users must have different ids. `None` creates a new random session.

## 9. Write your own tools

### The basics
```python
@agent.tool
def get_exchange_rate(currency: str) -> float:
    """Current exchange rate of a currency against USD.

    Args:
        currency: ISO code like "EUR" or "INR".
    """
    return rates_api.get(currency)
```
- The **function name** becomes the tool name, and the **docstring's first part** the description the AI reads. Write it for the AI: what it does and when to use it.
- The **type hints** become the argument schema (`int`, `float`, `str`, `bool`, `list[str]`, `dict`, `Literal["a","b"]`, `X | None`, pydantic models).
- The **`Args:` section** gives each argument a description.
- Parameters with defaults are optional.
- It can be `def` (runs in a thread) or `async def`.
- Return anything JSON-like: str, number, dict, list of dicts (a table, which is auto-shrunk if big), pydantic models, dates.
- **Raise an exception** to report an error. The message goes to the AI so it can fix the call.

### Options
```python
@agent.tool(
    name="refund_order",            # default: function name
    requires_approval=True,         # pause for approve/reject
    timeout=30,                     # hard timeout (seconds)
    soft_timeout=10,                # ask "keep waiting?" after this
    enabled=True,
    status_text=lambda a: f"Refunding order {a['order_id']}…",   # dim status line
)
def refund_order(order_id: str, reason: str) -> dict: ...
```
Config overrides (`tools: { refund_order: {...} }`) always win over these defaults.

### Structured arguments with pydantic
```python
from pydantic import BaseModel, Field

class DateRange(BaseModel):
    start: str = Field(description="ISO date")
    end: str

@agent.tool
def sales_report(region: Literal["north", "south"], period: DateRange) -> list[dict]:
    """Sales per product for a region and period."""
```

### Using the context (`ctx`)
Add a parameter named `ctx` (hidden from the AI):
```python
from agent_engine import ToolContext

@agent.tool
async def export_report(name: str, ctx: ToolContext) -> str:
    """Create a report file the user can download."""
    path = ctx.workspace.path(f"{name}.txt")                 # safe path inside the session folder
    path.write_text("...")
    await ctx.emit("artifact", {"name": path.name, "kind": "file", "tool": "export_report"})
    await ctx.emit("status", {"text": "Report written"})    # dim status line
    ans = await ctx.ask(kind="ask_user", message="Include prices?", options=["yes", "no"], default="no")
    limit = ctx.options.get("max_rows", 100)                  # from config: tools.export_report.options
    return f"saved {path.name}"
```
`ctx` also has `session_id`, `run_id`, `config` and `timeout`.

### Replacing a built-in
Register a tool with the same name, e.g. your own `send_email` that uses your company mail API. It replaces the built-in for this project.

### Without the decorator
```python
from agent_engine import Tool
async def handler(args: dict, ctx): ...
agent.add_tool(Tool("lookup", "Look something up.", {"type": "object", "properties": {"q": {"type": "string"}}, "required": ["q"]}, handler))
```

### Tips for tools the AI uses well
- Prefer a **few general tools** with clear arguments over many narrow ones (each description costs tokens on every call).
- Return **compact** data and use `select`-style arguments. Big tables are auto-saved, but small ones are better.
- Error messages should say **how to fix** the call.
- Mark anything that changes data or contacts people with `requires_approval=True`.

## 10. Tools in other languages (webhook tools)

A Node/Java/PHP app can give the AI its own tools without writing Python:

```yaml
remote_tools:
  - name: get_invoice
    description: Get an invoice by its number, including line items and status.
    url: https://my-node-app.internal/agent-tools/get_invoice
    headers: { Authorization: "Bearer ${TOOLS_SECRET}" }
    requires_approval: false
    timeout: 30
    parameters:                       # JSON schema of the arguments
      type: object
      properties:
        invoice_no: { type: string, description: "e.g. INV-2026-0042" }
      required: [invoice_no]
```
When the AI calls it, the engine sends:
```http
POST https://my-node-app.internal/agent-tools/get_invoice
{"tool": "get_invoice", "arguments": {"invoice_no": "INV-2026-0042"}, "session_id": "…", "run_id": "…"}
```
Reply with any JSON (or `{"result": ...}`). A status ≥ 400 becomes an error message for the AI.

```js
// Express example
app.post("/agent-tools/get_invoice", auth, async (req, res) => {
  const inv = await db.invoices.findOne({ no: req.body.arguments.invoice_no });
  if (!inv) return res.status(404).send("Invoice not found");
  res.json({ result: inv });
});
```
Always check the `Authorization` header in your endpoint.

## 11. Use as an HTTP service

### Start
One project:
```bash
set AGENT_CONFIG=C:\path\to\agent.yaml
set AGENT_API_KEY=some-long-random-string
set GROQ_API_KEY=...
python -m server --host 127.0.0.1 --port 8000
```
Several projects: create `server.yaml` and set `AGENT_SERVER_CONFIG=server.yaml`:
```yaml
projects:
  shop:
    config: ./shop/agent.yaml
    api_key_env: SHOP_API_KEY
  hr:
    config: ./hr/agent.yaml
    api_key_env: HR_API_KEY
```
Each request's API key picks the project. For local experiments only, `AGENT_AUTH=none` disables auth. Interactive API docs: `http://localhost:8000/docs`.

Docker: see the top of the `Dockerfile` (the sandbox needs the Docker socket, or run the server directly on the host).

### Endpoints
Send `X-API-Key: <key>` (or `Authorization: Bearer <key>`) with every request except `/health`.

| Method & path | Body | Returns |
|---|---|---|
| `GET /health` | | sandbox status, enabled tools |
| `GET /v1/tools` | | all tools with settings and schemas |
| `POST /v1/sessions` | `{"session_id": "optional-own-id"}` | `{"session_id"}` |
| `DELETE /v1/sessions/{sid}` | | deletes history, files, container |
| `GET /v1/sessions/{sid}/runs` | | prompts of that session |
| `GET /v1/sessions/{sid}/files` | | `[{name, size, modified}]` |
| `GET /v1/sessions/{sid}/files/{name}` | | the file (charts, CSVs) |
| `POST /v1/runs` | `{"prompt", "session_id"?, "wait"?: false}` | `202 {run_id, session_id, events_url, status_url}`; with `wait: true`, the finished run |
| `GET /v1/runs/{run_id}` | | `{status, answer, steps[], pending_interactions[], …}` |
| `GET /v1/runs/{run_id}/events?after=N` | | Server-Sent Events stream (below) |
| `POST /v1/runs/{run_id}/cancel` | | `{cancelled}` |
| `POST /v1/interactions/{id}` | `{"choice": "approve", "text"?: "…"}` | `{ok}` |

Errors: `401` bad key, `404` unknown id, `409` session busy, `400` invalid input or choice.

Run `status` values: `running`, `waiting` (needs an answer), `done`, `incomplete` (step limit), `failed`, `cancelled`, `timed_out`, `interrupted` (server restarted mid-run).

### Example with curl
```bash
curl -s -X POST localhost:8000/v1/runs -H "X-API-Key: $KEY" -H "Content-Type: application/json" \
     -d '{"prompt": "How many TVs are in stock?", "session_id": "demo-1"}'
curl -N localhost:8000/v1/runs/r_123/events -H "X-API-Key: $KEY"           # watch live
curl -s -X POST localhost:8000/v1/interactions/int_abc -H "X-API-Key: $KEY" \
     -H "Content-Type: application/json" -d '{"choice": "approve"}'
```

### Example from Node (backend)
```js
const H = { "X-API-Key": process.env.AGENT_KEY, "Content-Type": "application/json" };
const { run_id } = await (await fetch(`${ENGINE}/v1/runs`, { method: "POST", headers: H,
  body: JSON.stringify({ prompt, session_id: `${userId}-${chatId}` }) })).json();

const res = await fetch(`${ENGINE}/v1/runs/${run_id}/events`, { headers: H });
const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
let buf = "";
for (;;) {
  const { value, done } = await reader.read(); if (done) break;
  buf += value;
  let i;
  while ((i = buf.indexOf("\n\n")) >= 0) {
    const block = buf.slice(0, i); buf = buf.slice(i + 2);
    const data = block.split("\n").find(l => l.startsWith("data: "));
    if (data) forwardToClient(JSON.parse(data.slice(6)));   // e.g. over your websocket
  }
}
```

**Keep the API key on your backend.** Browsers and mobile apps should talk to *your* backend, which calls the engine and forwards events to them (websocket, SSE, polling). The browser `EventSource` can't send headers anyway.

## 12. Events reference and building a UI

Each SSE message: `id: <seq>`, `event: <type>`, `data: {"type", "run_id", "session_id", "seq", "ts", "data": {...}}`. To resume after a disconnect, reconnect with `?after=<last seq>` (or the `Last-Event-ID` header). Past events are replayed first.

| `type` | `data` fields | Suggested UI |
|---|---|---|
| `run_started` | `prompt, max_steps` | show the spinner |
| `status` | `text`, (`step, max_steps`) | **dim** line: "Querying products…" (not part of the answer) |
| `note` | `text` | optional dim "AI thinking" text |
| `checkpoint` | `message` | **partial result**, shown right away: "There are 76 TVs." |
| `step_started` | `index, tool, args, requires_approval` | add a collapsed row to the step list |
| `step_finished` | `index, tool, args, status, summary, result_preview, files, duration` | update the row; on expand show `args` (exact query/script/email) and `result_preview` |
| `interaction_required` | `id, kind, message, options, default, details, allow_text, timeout` | show buttons for `options` (+ a text box if `allow_text`); `details.args` holds the exact action to approve |
| `interaction_resolved` | `id, kind, choice, text, by` (`user`/`default`/`system`) | hide the buttons |
| `artifact` | `name, kind` (`file`/`data`), `tool` | show a download link: `/v1/sessions/{sid}/files/{name}` |
| `final` | `status, answer, files, steps_used, error` | show the answer; collapse the steps into "▸ Show steps (n)" |

`step_finished.status`: `ok`, `error`, `rejected`, `stopped` (user stopped it at the soft timeout), `timeout`.

Interaction kinds and choices: `approval` → `approve`/`reject` · `step_limit` → `continue`/`stop` · `soft_timeout` → `keep_waiting`/`stop` · `ask_user` → one of `options`, or `choice: "answer"` with `text`.

## 13. Safety checklist

- [ ] Secrets only in environment variables (`api_key_env`, `password_env`, `${VAR}`), never in YAML or git.
- [ ] A **read-only service account** for Firestore unless the project really needs writes.
- [ ] `masked_fields` for personal data (phones, addresses, tokens…).
- [ ] `requires_approval` on every tool that changes data, spends money or contacts people.
- [ ] `email.allowed_domains` set for company use.
- [ ] Docker running, so `run_python` is sandboxed (check `GET /health` → `sandbox.available: true`).
- [ ] A strong, unique `AGENT_API_KEY` per project; the engine is not exposed to the internet without HTTPS in front of it.
- [ ] Paid/no-training AI tier (or a local model) for real company data.

## 14. Troubleshooting

| Problem | Fix |
|---|---|
| `All models failed: AuthenticationError` | key env var not set in the shell/service that runs the engine |
| `RateLimitError` on free tiers | add a second provider to `models`; lower usage; wait |
| AI calls tools with wrong arguments a lot | use a bigger model; improve tool docstrings; reduce enabled tools |
| `run_python disabled: …` warning | start Docker Desktop, then restart the agent |
| Firestore "needs a composite index" | the AI is told to work around it; or create the index from the link in the error |
| Timestamp filters find nothing | the AI must use `value_type: "timestamp"` (it's in the tool description); check the field type with `firestore_explore` |
| `409 session busy` | wait for the run to finish, or cancel it |
| Run status `interrupted` | the server restarted during the run; send the prompt again |
| Emulator: "Java version before 21" | install JDK 21+ and put it first in `PATH` / set `JAVA_HOME` |
