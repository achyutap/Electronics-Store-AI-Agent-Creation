# How the Agent Engine works

This guide explains, in plain language, what the engine does and what every part of the source code is for. It doesn't assume you know about AI agents. To *use* the engine in a project, read [INTEGRATION_GUIDE.md](INTEGRATION_GUIDE.md).

---

## 1. The idea in one minute

An AI model (Llama, Gemini, Claude, GPT…) can only **write text**. It cannot open a database or send an email.

Modern models can do one extra thing. If we give them a list of **tools** ("`firestore_query` gets documents", "`send_email` sends a mail"), they can reply with a **request to use a tool** instead of normal text:

```json
{ "tool": "firestore_query", "arguments": { "collection": "products", "aggregate": [{"op": "count"}] } }
```

The model does **not** run anything. **The engine** reads that request, runs the real code, and sends the result back. The model reads the result and decides the next step. This repeats until the model replies with plain text and no tool request. That reply is the final answer.

```
 user prompt ──► ENGINE ──► AI: "call firestore_query(...)"
                   │
                   ├─ runs the query on Firestore, gets 42
                   ▼
                 ENGINE ──► AI: "result: 42"  ──► AI: "call send_email(...)"
                   │
                   ├─ asks the user "approve this email?" ─► user: approve
                   ├─ sends the email
                   ▼
                 ENGINE ──► AI: "sent" ──► AI: "Done! 42 TVs, email sent."  ──► user
```

The AI has **no memory**. Every time the engine calls it, it sends the whole conversation again: the prompt, every tool call so far and every result. That's how it "remembers".

---

## 2. A request's journey through the code

Example: *"How many TVs are in stock? Make a chart by brand and email it to boss@example.com."*

| # | What happens | Where in the code |
|---|---|---|
| 1 | The project calls `agent.arun(prompt, session_id)`, or `POST /v1/runs` on the server | `agent.py` → `Agent.start_run`, `server/app.py` |
| 2 | The engine finds or creates the **session** (chat thread): its history and its private file folder | `session.py` → `SessionManager.get_or_create` |
| 3 | The **runner** builds the messages: the system prompt (rules, step budget, today's date, list of workspace files), earlier turns of this session, and the new prompt | `runner.py` → `Runner.run`, `_system_prompt` |
| 4 | It asks the AI, sending the descriptions of the **enabled** tools only | `llm.py` → `LLMClient.chat`, `tools/registry.py` → `schemas()` |
| 5 | The AI asks for `firestore_explore("products")` to learn the fields | `connectors/firestore/tools.py` |
| 6 | The AI asks for `firestore_query` with `aggregate: count, sum(stock)`. Firestore computes it on its side and only the numbers come back | same file |
| 7 | The AI calls `show_to_user("There are 76 TVs, 1,523 units in stock")`. The UI shows it **immediately** as a checkpoint | `tools/builtin/notify.py`, event `checkpoint` |
| 8 | The AI fetches the TV documents. There are too many to send to the AI, so the engine saves them to `result_1.csv` and sends only a **preview** (columns, first 20 rows, stats, file name) | `tools/output.py` → `format_output` |
| 9 | The AI writes a pandas/matplotlib script. It runs in a **locked Docker container**, the chart `tv_stock.png` is copied back into the session folder, and the UI gets an `artifact` event | `tools/builtin/python_runner.py`, `sandbox/docker.py` |
| 10 | The AI calls `send_email(..., attachments=["tv_stock.png"])`. This tool **requires approval**, so the run **pauses** and the UI shows the exact email with Approve / Reject | `runner.py` → `_call_tool`, `interactions.py` |
| 11 | The user approves, and the email is sent | `tools/builtin/email.py` |
| 12 | The AI replies with plain text, so the run is **done**. The answer, steps and files are saved, and a `final` event is sent | `runner.py`, `run_store.py`, `events.py` |
| 13 | Later: *"Now make it a pie chart"*, in the **same session**. The AI sees the earlier turn and the workspace still has `result_1.csv`, so it just writes a new script | `session.py` → `history_messages` |

---

## 3. The parts, file by file

```
agent_engine/
  agent.py              the front door: one Agent object wires everything together
  config.py             the per-project settings (YAML) and their defaults
  llm.py                talks to any AI provider, with a fallback chain
  runner.py             THE LOOP: ask AI → run tools → repeat
  tools/base.py         what a tool is + the @tool decorator
  tools/registry.py     the list of tools, enabled/disabled, lookup by name
  tools/output.py       shrinks big results: preview + file
  tools/remote.py       tools that live in another app (called over HTTP)
  tools/builtin/        show_to_user, ask_user, send_email, run_python
  connectors/firestore/ firestore_explore, firestore_query, firestore_write
  sandbox/              Docker sandbox for Python (+ its Dockerfile)
  session.py            chat threads: history, workspace, cleanup
  workspace.py          a session's private folder, with path checks
  interactions.py       pause, ask the user, continue
  events.py             live progress events
  masking.py            hides sensitive fields from the AI
  run_store.py          SQLite record of sessions, runs, steps, events
server/
  app.py                HTTP API (FastAPI) around the engine
```

### `agent.py`: the front door
`Agent` creates and connects all the other parts. It registers the built-in tools that the config enables, and lets a project add its own with `@agent.tool`. It offers `run()` (blocking), `arun()` (async) and `start_run()` (background, for servers), plus `answer()`, `events()`, `cancel_run()` and `get_run()`.

`start()` checks that Docker works. If it doesn't, `run_python` is switched off (there is no unsafe fallback). If it does, the sandbox gets ready in the background.

### `config.py`: settings
One `AgentConfig` per project, usually loaded from YAML. `${VAR}` in the file is replaced with an environment variable, so secrets stay out of the file. It covers models, limits, sessions, per-tool overrides, masked fields, Firestore, email, sandbox and remote tools. Every field has a sensible default.

### `llm.py`: talking to the AI
It uses **LiteLLM**, a library that speaks to 100+ providers through one function in the OpenAI message format. Changing provider means changing a string like `groq/llama-3.3-70b-versatile` → `gemini/gemini-2.5-flash`.

**Fallback chain:** models are tried in order.
- A temporary error (rate limit, timeout, provider down) gets `max_retries` retries on the same model, then moves to the next model.
- A permanent error (wrong key, unknown model) moves to the next model immediately.
- If all of them fail, the run ends with status `failed` and a polite message.

It also normalises tool calls into `ToolCall(id, name, arguments)`. If the AI sends broken JSON, `arguments` is `None` and the runner tells the AI its JSON was invalid.

### `runner.py`: the loop
The heart of the engine. In `Runner._loop`:
1. If the step budget is used up: ask the user *continue / stop*, or summarise (setting `on_max_steps`).
2. Rebuild the system prompt. It shows "this is step 3 of 15", so the AI plans to finish within budget and batches independent calls.
3. Call the AI. **No tool calls → done.** Text next to tool calls → a `note` event.
4. For each tool call → `_call_tool`:
   - unknown tool / bad JSON → an error message goes back to the AI (it can correct itself)
   - `requires_approval` → **pause** for approve/reject
   - run with timeouts (`_run_with_timeouts`): at the **soft timeout** the user is asked *keep waiting / stop* while the tool keeps running; at the **hard timeout** it is always stopped
   - mask hidden fields → shrink output → add the result to the conversation
   - save the step (exact arguments, status, summary, preview, files) and emit `step_started` / `step_finished`
5. At the end: save the turn into the session history, save the run, and emit `final`.

The runner never crashes the server. Every exception becomes a run status (`failed`, `timed_out`, `cancelled`) with a readable answer.

**A step** is one AI reply. One step can contain several tool calls.

### `tools/base.py`: what a tool is, and the @tool decorator
A `Tool` holds: name, description, JSON schema of its arguments, a handler (the real code), and settings (`enabled`, `requires_approval`, `timeout`, `soft_timeout`).

The `@tool` decorator **writes the description for you** by inspecting the function. Python can read a function's name, its docstring and its type-hinted parameters while running. Pydantic turns those parameters into JSON schema:

```python
@tool
def get_customer(customer_id: int, include_orders: bool = False) -> dict:
    """Get one customer by id.

    Args:
        customer_id: The numeric customer id.
    """
```
becomes
```json
{"name": "get_customer", "description": "Get one customer by id.",
 "parameters": {"type": "object", "required": ["customer_id"], "properties": {
   "customer_id": {"type": "integer", "description": "The numeric customer id."},
   "include_orders": {"type": "boolean", "default": false}}}}
```
When the AI calls the tool, the **same pydantic model checks the arguments**: wrong types and unknown fields are rejected with a clear message the AI can act on. A parameter named `ctx` is never shown to the AI; it receives a `ToolContext` (workspace, session id, `emit` for events, `ask` for questions, tool options).

Sync functions run in a worker thread, so one slow tool doesn't freeze other users.

### `tools/registry.py`: the phone book
A class that wraps a dict `{name: Tool}`:
- `register()` adds a tool and applies the project's config overrides. A project tool with a built-in's name **replaces** the built-in.
- `schemas()` returns descriptions of **enabled** tools only, so disabled tools cost no tokens and the AI never knows about them.
- `execute(name, args, ctx)` finds the tool by the name the AI said and runs it.

### `tools/output.py`: big results without flooding the AI
- A table with ≤ `inline_rows` (50) rows is sent in full.
- A bigger table is saved **in full** as `result_N.csv` + `result_N.json` in the workspace. The AI gets a **preview**: total rows, columns, first `preview_rows` rows, min/max/avg of numeric columns, and the file name. It is told clearly that the data is truncated, so it never mistakes a preview for everything. To compute something over all rows it uses an aggregate query or `run_python` on the file.
- Other long output (> `max_output_chars`) is saved to a file and cut, with an explicit note.

The full data is never lost; it's just not pushed into the AI's limited context.

### `connectors/firestore/`: Firestore tools
Firestore is a NoSQL document database: collections of documents, no fixed schema, no SQL, no joins.
- `firestore_explore(path)`: with no path, lists collections. With a collection, samples documents to **guess the fields and types**, plus count and subcollections. With a document, returns that document.
- `firestore_query(...)`: structured filters, order, limit, select. With `aggregate` (count/sum/avg), Firestore computes the totals itself, which is fast and cheap. Supports collection-group queries (e.g. every `orders` subcollection). Timestamps are compared correctly via `value_type: "timestamp"`.
- `firestore_write(...)`: set/update/delete/add. **Off by default**, needs approval, and can be limited with `allowed_ops` / `allowed_collections`.

The AI only sends structured arguments, and the engine builds the real Firestore calls. The AI can't do anything these tools don't offer. Firestore values (timestamps, geopoints, references) are converted to JSON. Errors, such as a missing composite index, are rewritten into advice the AI can follow.

### `sandbox/`: running AI-written Python safely
AI-written code is untrusted, so it never runs on the server. Each session gets its own Docker container, started from an image built once with pandas, numpy, matplotlib, seaborn, scipy and openpyxl:

| Protection | Effect |
|---|---|
| `--network none` | no internet: can't leak data or download anything |
| server folders not mounted | can't see or touch anything on the server |
| `--read-only` + tmpfs | can't modify the container's system; only a small in-memory `/workspace` and `/tmp` |
| `--user 1000`, `--cap-drop ALL`, `no-new-privileges` | no admin powers |
| `--memory`, `--cpus`, `--pids-limit` | can't exhaust the machine |
| `timeout -s KILL` | killed after the tool's hard timeout |
| no credentials inside | can't reach Firestore or email even if it tried |

**Files move by copying, not sharing.** Before a script runs, new or changed workspace files are streamed into the container. Afterwards, new or changed files are streamed out. Symlinks, paths that escape the folder and files over `max_file_mb` are rejected.

**Speed:** the image is built once (about a minute). Containers are created only when a session first runs Python, and `pool_size` idle containers are kept ready. Measured on this machine: about 2.7 s for a session's first script, then about 0.4 s per script. If a script is stopped (user or timeout), its container is destroyed and the next script gets a fresh one. The session's files stay safe on the host.

### `session.py` + `workspace.py`: chat threads and their folders
A **session** is a chat thread. Consecutive prompts with the same `session_id` share:
- **history**: the last `keep_turns` (4) turns in detail (prompt, answer, which tools ran). Older turns become a short text summary, with no AI call needed, so tokens don't grow forever.
- **workspace**: the folder `agent_data/workspaces/<session_id>/`. `Workspace.path()` refuses any name that would leave it (`../other/x`, absolute paths).
- **sandbox**: at most one container.

Different users use different session ids, so they never see each other's history or files. Only one prompt runs per session at a time (`SessionBusyError` / HTTP 409). Idle sessions are deleted after `idle_timeout_minutes`, together with their files and container.

### `interactions.py`: pausing to ask the user
One mechanism covers every decision a person must make:

| kind | when | options | default if nobody answers |
|---|---|---|---|
| `approval` | a tool with `requires_approval` | approve / reject | reject |
| `step_limit` | step budget used up | continue / stop | stop |
| `soft_timeout` | a tool runs longer than its soft timeout | keep_waiting / stop | stop |
| `ask_user` | the AI asks a clarifying question | free text (+ suggested choices) | "no answer" |

The run creates an `Interaction`, emits `interaction_required`, and waits. A UI calls `agent.answer(id, choice)` (or `POST /v1/interactions/{id}`). After `interaction_timeout` the safe default applies, so a run never hangs forever. Scripts can pass an `interaction_handler` function instead (e.g. asking in the terminal).

### `events.py`: live progress
Everything the engine does becomes an event: `run_started`, `status` (dim "Querying products…" lines), `note`, `checkpoint`, `step_started`, `step_finished`, `interaction_required`, `interaction_resolved`, `artifact`, `final`. Subscribers get past events first, then live ones, so a UI that connects late misses nothing. Events are also saved in SQLite.

### `masking.py`: hiding fields
`masked_fields: [password, users.phone]`. A bare name is hidden everywhere, and `collection.field` only in that collection. Values become `"[hidden]"` before anything reaches the AI or the sandbox.

### `run_store.py`: the record
SQLite tables for sessions, runs, steps (exact arguments and result previews) and events. This lets a UI show any past run step by step, even after a restart.

### `server/app.py`: the HTTP API
A FastAPI app exposing the same functions over HTTP, with API-key auth per project and live events over Server-Sent Events. One server can host several projects, each with its own config, data and key.

---

## 4. Safety summary

- **Credentials** (service account, SMTP password, AI keys) live in env/config and are used only by the engine. They are never sent to the AI or into the sandbox.
- **Data** (query results) *is* sent to the AI. That's how it can answer and write emails. Hide sensitive fields with `masked_fields`. **Free API tiers may use your data for training**, so test with fake data only.
- **The database is read-only by default.** Writes need `firestore_write` enabled, and approval.
- **Risky tools need approval** (email by default; configurable per tool).
- **AI code runs only in the sandbox.** If Docker isn't available, `run_python` is disabled.
- **Limits everywhere**: steps, tool timeouts, run timeout, output size, file size, memory/CPU.

## 5. Known limitations (v1)

- **Restart = interrupted runs.** Finished runs, steps and session history survive a restart. A run that was in progress (or waiting for approval) is marked `interrupted`; the user sends the prompt again.
- **Timeouts on ordinary Python tools.** When a sync tool (e.g. a slow Firestore query) times out, the engine stops waiting and tells the AI, but Python cannot kill a running thread, so the call finishes quietly in the background. `run_python` is different: its container is really killed.
- **Firestore has no joins**, and some filter + sort combinations need a composite index. The AI is told to fetch and combine with `run_python` instead.
- **Small free models** sometimes pick wrong tools or arguments. Errors go back to the AI so it can correct itself, but a bigger model needs fewer steps.
- **Tool descriptions are sent on every AI call** (about 1,600 tokens for all built-ins together; `firestore_query` is the largest at about half). Disable tools a project doesn't need.
- **Running the server in Docker** needs the host's Docker socket for the sandbox (see the `Dockerfile` note). Running `python -m server` directly on the host avoids that.
