# Volt Assistant: running the AI Agent Engine for this app

The **Assistant** tab (owner, and employees if the owner allows it) sends questions to the
[AI Agent Engine](engine/) (included in this repo under `ai-agent/engine/`) running on your PC. The engine lets an AI model query
Firestore (read-only), run Python in a Docker sandbox for charts and CSVs, and send emails
(only after you approve them in the app). It streams its progress to the app.

```
Phone / emulator ──HTTP──▶ engine (python -m server, port 8000) ──▶ Firestore (read-only key)
                                         ├──▶ Docker sandbox (charts, CSV)
                                         └──▶ SMTP (fake server on :1025 while testing)
```

This folder holds the engine's source code in [`engine/`](engine/) and the store's config in
[`agent.yaml`](agent.yaml) (models, tools, masked fields and a description of the store's data for the AI).
The engine is a general-purpose Python service; `agent.yaml` is what turns it into the Volt assistant. It contains **no secrets**: keys come from
environment variables. `agent_data/` (the engine's database and session files) is gitignored.

## One-time setup

0. **Install the engine** (Python 3.11+), from the repo root:
   ```powershell
   cd ai-agent\engine
   python -m venv .venv
   .venv\Scripts\pip install -e ".[all]"
   ```
1. **AI keys** (free tiers work for testing; use fake data with free tiers):
   ```powershell
   setx GEMINI_API_KEY "…"     # primary model gemini-3.5-flash      (https://aistudio.google.com)
   setx GROQ_API_KEY "…"       # fallback model openai/gpt-oss-120b  (https://console.groq.com)
   ```
2. **Read-only service account for the engine**: Google Cloud console → IAM & Admin → Service
   accounts → *Create* → role **Cloud Datastore Viewer** → Keys → *Add key* → JSON. Save it
   **outside every repo**, e.g. `$HOME\secrets\volt-agent-readonly.json`, then:
   ```powershell
   setx VOLT_AGENT_SA "$HOME\secrets\volt-agent-readonly.json"
   ```
   (While testing you may point `VOLT_AGENT_SA` at the admin key below; the engine still can't
   write because `firestore_write` is disabled in `agent.yaml`. Switch to the read-only key for
   anything beyond testing.)
3. **Seeding key** (write access, only for `scripts/seed-test-data.mjs`): Firebase console →
   Project settings → Service accounts → *Generate new private key* → save as
   `$HOME\secrets\volt-admin.json`. **Delete this key in the console when testing is done.**
4. **Engine API key** for local testing: a long random string in `VOLT_AGENT_KEY`, and the same value
   in the app's `src/config/agent.local.ts` (gitignored; copy `src/config/agent.example.ts`):
   ```powershell
   setx VOLT_AGENT_KEY "<40+ random characters>"
   ```
5. **Docker Desktop** running (needed for charts and CSV files).
6. **Publish the Firestore rules**: Firebase console → Firestore → Rules → paste `firestore.rules`
   from the repo root → *Publish* (they include the `assistantChats` collection).
7. **Store owner exists**: open the app once and create the owner ("First time here?") before
   seeding; the seed keeps the owner and links its test employees to them.

`setx` values only appear in terminals opened **after** running it.

## Every time

```powershell
# terminal 0: 9router (local AI router; the engine uses its "volt-assistant" combo)
9router --no-browser --host 127.0.0.1
#   dashboard: http://127.0.0.1:20128/dashboard  (Combos -> volt-assistant to change models/order)
#   the engine reads the router key from NINEROUTER_API_KEY (set once with setx)
#   if 9router isn't running the engine falls back to gemini-flash-lite-latest with GEMINI_API_KEY

# terminal 1: fake email server (emails are printed here, not sent)
cd ai-agent\engine
.venv\Scripts\python -m aiosmtpd -n -l localhost:1025

# terminal 2: the engine
cd ai-agent\engine
$env:AGENT_CONFIG=(Resolve-Path ..\agent.yaml).Path
$env:AGENT_API_KEY=$env:VOLT_AGENT_KEY
.venv\Scripts\python -m server --host 127.0.0.1 --port 8000
# check http://localhost:8000/health → sandbox.available: true and firestore_* tools listed

# terminal 3: test data (TEST PROJECT ONLY: it first DELETES all users except the owner, all
# products and all orders, then creates a year of data: ~140 products, 450 customers, 12 employees,
# 2,800 orders, reviews, carts, wishlists; about 5,500 writes of the 20,000/day free quota)
cd <this repo>
$env:SEED_SERVICE_ACCOUNT="$HOME\secrets\volt-admin.json"; node scripts/seed-test-data.mjs
#   --dry-run  only prints what it would delete and create
#   --clear    only deletes
#   Logins afterwards (password Volt@12345): the owner, ravi@volt.example.com (employee; every
#   employee is <first name>@volt.example.com), aarav@example.com (customer).
#   The owner's password is reset to Volt@12345 too.

# terminals 4 + 5: the app
npm start
npm run android
```

**Real phone instead of the emulator:** start the engine with `--host 0.0.0.0`, put the PC's LAN
IP in `src/config/agent.local.ts` (`http://192.168.x.x:8000`), and allow inbound TCP port 8000 in
Windows Firewall. Debug builds allow plain HTTP; release builds don't (and must not ship the key).

## Phone without USB (standalone app over Wi-Fi)

The development build loads its code from Metro over USB. For use without a cable, install the
standalone (release) build, which has the code inside it:

```powershell
cd android; .\gradlew assembleRelease          # → android\app\build\outputs\apk\release\app-release.apk
adb install -r app\build\outputs\apk\release\app-release.apk   # USB once (same signature: data kept)
```

- Store features (catalogue, orders, logins) work anywhere the phone has internet (Firebase).
- The Assistant needs the phone on the **same Wi-Fi / hotspot as the laptop** and the engine running
  (start-volt starts it with `--host 0.0.0.0` and prints the address, e.g. `http://192.168.1.5:8000`).
- The laptop's IP changes between networks. In the app: Assistant tab → **Address** (shown when
  offline) or long-press the status line → type the IP → Save. It is remembered on the phone.
  The built-in default is `AGENT_URL` in `src/config/agent.local.ts` (rebuild to change it).
- Some networks (offices, colleges, public Wi-Fi) block devices from reaching each other ("client
  isolation"); then use a phone hotspot for the laptop.
- On a shared network anyone there can reach port 8000; every `/v1` call still needs the app key.
- After changing app code, rebuild the release APK: it does not use Metro.

## Notes

- **Models / free limits:** free tiers allow only a few requests per minute and per day *per model*,
  and one question uses several requests. The `volt-assistant` combo in 9router chains models that
  were tested with this engine on the seeded data (count, chart, top-5, email approval); when one
  runs out, 9router moves to the next. Only add a model to the combo after testing it the same way:
  some models call the tools but return wrong numbers (e.g. gemini-3.1-flash-lite-preview).
  Groq's free tier (8,000 tokens/minute) is too small for multi-step questions; it's the last resort.
- **Run only one engine at a time on a PC:** on startup the engine removes *every* sandbox container
  (label `agent-engine.sandbox=1`), including those of another running engine, whose charts then
  fail with `BrokenPipeError`.

- **Quota:** the Spark plan allows 50,000 document reads per day. `max_docs: 5000` caps a single
  query; the AI is told to prefer aggregate queries (count/sum), which are cheap.
- **Composite indexes:** some queries (filter on one field + order by another) need an index on
  the real project. The engine tells the AI, which usually works around it; the Firestore error
  also contains a console link to create the index if a question keeps needing it.
- **Privacy:** `phone`, `email`, `line1`, `line2` and `pincode` are removed from everything the AI
  reads. Free AI tiers may use prompts for training: test with the seeded fake data only.
- **Sessions:** the engine forgets a chat (and its charts/CSVs) after 30 idle minutes. The app keeps
  the text of old chats in Firestore (`assistantChats`) and shows "expired" for files that are gone.
- **Security:** the engine key inside the app is for local testing only. Before a real release the
  engine has to verify the user's Firebase ID token instead, so no key ships in the app.
