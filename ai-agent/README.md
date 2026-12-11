# Volt Assistant: running the AI Agent Engine for this app

The **Assistant** tab (owner, and employees if the owner allows it) sends questions to the
[AI Agent Engine](../../AI-agent-engine) running on your PC. The engine lets an AI model query
Firestore (read-only), run Python in a Docker sandbox for charts and CSVs, and send emails
(only after you approve them in the app). It streams its progress to the app.

```
Phone / emulator ──HTTP──▶ engine (python -m server, port 8000) ──▶ Firestore (read-only key)
                                         ├──▶ Docker sandbox (charts, CSV)
                                         └──▶ SMTP (fake server on :1025 while testing)
```

This folder holds only config: [`agent.yaml`](agent.yaml) (models, tools, masked fields and a
description of the store's data for the AI). It contains **no secrets**: keys come from
environment variables. `agent_data/` (the engine's database and session files) is gitignored.

## One-time setup

1. **AI keys** (free tiers work for testing; use fake data with free tiers):
   ```powershell
   setx GEMINI_API_KEY "…"     # primary model gemini-3.5-flash      (https://aistudio.google.com)
   setx GROQ_API_KEY "…"       # fallback model openai/gpt-oss-120b  (https://console.groq.com)
   ```
2. **Read-only service account for the engine**: Google Cloud console → IAM & Admin → Service
   accounts → *Create* → role **Cloud Datastore Viewer** → Keys → *Add key* → JSON. Save it
   **outside every repo**, e.g. `C:\Users\achyu\secrets\volt-agent-readonly.json`, then:
   ```powershell
   setx VOLT_AGENT_SA "C:\Users\achyu\secrets\volt-agent-readonly.json"
   ```
   (While testing you may point `VOLT_AGENT_SA` at the admin key below; the engine still can't
   write because `firestore_write` is disabled in `agent.yaml`. Switch to the read-only key for
   anything beyond testing.)
3. **Seeding key** (write access, only for `scripts/seed-test-data.mjs`): Firebase console →
   Project settings → Service accounts → *Generate new private key* → save as
   `C:\Users\achyu\secrets\volt-admin.json`. **Delete this key in the console when testing is done.**
4. **Engine API key** for local testing: a long random string in `VOLT_AGENT_KEY`, and the same value
   in the app's `src/config/agent.local.ts` (gitignored; copy `src/config/agent.example.ts`):
   ```powershell
   setx VOLT_AGENT_KEY "<40+ random characters>"
   ```
5. **Docker Desktop** running (needed for charts and CSV files).
6. **Publish the Firestore rules**: Firebase console → Firestore → Rules → paste `firestore.rules`
   from the repo root → *Publish* (they include the `assistantChats` collection).
7. **Store owner exists**: open the app once and create the owner ("First time here?") before
   seeding; the seed links its test employees to the owner.

`setx` values only appear in terminals opened **after** running it.

## Every time

```powershell
# terminal 1: fake email server (emails are printed here, not sent)
cd C:\Users\achyu\Github_Repo\AI-agent-engine
.venv\Scripts\python -m aiosmtpd -n -l localhost:1025

# terminal 2: the engine
cd C:\Users\achyu\Github_Repo\AI-agent-engine
$env:AGENT_CONFIG="C:\Users\achyu\Github_Repo\Electronic_store\ai-agent\agent.yaml"
$env:AGENT_API_KEY=$env:VOLT_AGENT_KEY
.venv\Scripts\python -m server --host 127.0.0.1 --port 8000
# check http://localhost:8000/health → sandbox.available: true and firestore_* tools listed

# terminal 3: test data (once; safe to repeat, it overwrites instead of duplicating)
cd C:\Users\achyu\Github_Repo\Electronic_store
$env:SEED_SERVICE_ACCOUNT="C:\Users\achyu\secrets\volt-admin.json"; node scripts/seed-test-data.mjs
#   --dry-run  only prints what it would write
#   --clear    removes only the seeded data (seed: true) and restores products that existed before

# terminals 4 + 5: the app
npm start
npm run android
```

**Real phone instead of the emulator:** start the engine with `--host 0.0.0.0`, put the PC's LAN
IP in `src/config/agent.local.ts` (`http://192.168.x.x:8000`), and allow inbound TCP port 8000 in
Windows Firewall. Debug builds allow plain HTTP; release builds don't (and must not ship the key).

## Notes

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
