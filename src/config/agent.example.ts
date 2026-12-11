/**
 * Assistant (AI Agent Engine) connection settings: EXAMPLE, committed.
 *
 * Your real settings live in `src/config/agent.local.ts` (gitignored). `npm install` creates it from
 * this file if it doesn't exist; then put in the same key the engine was started with
 * (the VOLT_AGENT_KEY environment variable, see ai-agent/README.md).
 *
 * AGENT_URL
 *   Android emulator: http://10.0.2.2:8000 (10.0.2.2 is the PC as seen from the emulator)
 *   Real phone:       http://<PC LAN IP>:8000, with the engine started with --host 0.0.0.0
 *
 * AGENT_KEY: for LOCAL TESTING ONLY. A key inside an app can be extracted by anyone who has the app.
 *   Before a real release the engine must verify the user's Firebase ID token instead, and no key
 *   ships in the app (only authHeaders() in src/lib/agent.ts has to change).
 */
export const AGENT_URL = 'http://10.0.2.2:8000';
export const AGENT_KEY = 'paste-the-VOLT_AGENT_KEY-value-here';
