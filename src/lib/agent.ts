/**
 * All communication with the AI Agent Engine ("Assistant") lives in this module.
 * HTTP API and event reference: AI-agent-engine/docs/INTEGRATION_GUIDE.md, sections 11 and 12.
 *
 * SECURITY: the engine API key inside the app (src/config/agent.local.ts) is for LOCAL TESTING ONLY.
 * Anyone with the app could extract it. Before a real release the engine must verify the signed-in
 * user's Firebase ID token instead (to be added on the engine side), so that no key ships in the app.
 * Only authHeaders() below would have to change (e.g. `Authorization: Bearer <idToken>`).
 */
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AGENT_KEY, AGENT_URL } from '../config/agent.local';

// ───────────────────────── engine address ─────────────────────────
// Default from agent.local.ts; staff can change it in the Assistant tab (e.g. when the PC gets a new
// Wi-Fi address). The choice is saved on the phone.
const URL_KEY = 'volt.agentUrl';
const DEFAULT_URL = AGENT_URL.replace(/\/+$/, '');
let BASE = DEFAULT_URL;
let urlLoaded: Promise<void> | null = null;

/** Loads the saved address once (later calls reuse the same promise). */
export function loadEngineUrl(): Promise<void> {
  urlLoaded ??= AsyncStorage.getItem(URL_KEY)
    .then((v) => {
      if (v) BASE = v;
    })
    .catch(() => {});
  return urlLoaded;
}

export const getEngineUrl = () => BASE;

/** "192.168.1.5" → "http://192.168.1.5:8000". Returns null if it isn't a usable address. */
export function normalizeEngineUrl(input: string): string | null {
  let u = input.trim().replace(/\/+$/, '');
  if (!u) return null;
  if (!/^https?:\/\//i.test(u)) u = 'http://' + u;
  const m = u.match(/^(https?):\/\/([^/:?#\s]+)(:\d{1,5})?(\/[^\s?#]*)?$/i);
  if (!m) return null;
  const port = m[3] || (m[1].toLowerCase() === 'http' ? ':8000' : '');
  return `${m[1].toLowerCase()}://${m[2]}${port}${m[4] || ''}`;
}

/** Saves a new engine address (empty = back to the default). Returns the address now in use. */
export async function setEngineUrl(input: string): Promise<string> {
  const url = input.trim() ? normalizeEngineUrl(input) : DEFAULT_URL;
  if (!url) throw new AgentError('bad_request', 'Enter an address like 192.168.1.5 or http://192.168.1.5:8000');
  BASE = url;
  if (url === DEFAULT_URL) await AsyncStorage.removeItem(URL_KEY);
  else await AsyncStorage.setItem(URL_KEY, url);
  return url;
}

// ───────────────────────── types ─────────────────────────

export type RunStatus =
  | 'running'
  | 'waiting'
  | 'done'
  | 'incomplete'
  | 'failed'
  | 'cancelled'
  | 'timed_out'
  | 'interrupted';

export const FINISHED: RunStatus[] = ['done', 'incomplete', 'failed', 'cancelled', 'timed_out', 'interrupted'];

export type AgentEvent = {
  type: string;
  run_id: string;
  session_id: string;
  seq: number;
  ts?: number | string;
  data: any;
};

export type Health = {
  online: boolean; // engine reachable
  authOk: boolean; // our key is accepted
  sandbox: boolean; // Python/charts available (Docker running)
  tools: string[];
  message: string; // short, friendly status for the header
};

export type ErrorCode = 'offline' | 'auth' | 'busy' | 'expired' | 'bad_request' | 'server';

export class AgentError extends Error {
  code: ErrorCode;
  status?: number;
  constructor(code: ErrorCode, message: string, status?: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

// ───────────────────────── auth + low-level calls ─────────────────────────

/** The only place that knows how the app authenticates to the engine. */
export function authHeaders(): Record<string, string> {
  return { 'X-API-Key': AGENT_KEY };
}

const offlineMsg = () => `Assistant offline: can't reach the engine at ${BASE}. Is the PC on the same Wi-Fi with the engine running?`;

function friendly(status: number, detail: string, ctx?: { notFound?: ErrorCode }): AgentError {
  if (status === 401) return new AgentError('auth', 'The engine rejected the app key. Check AGENT_KEY in src/config/agent.local.ts.', status);
  if (status === 409) return new AgentError('busy', 'This chat is still working on something. Wait for it or press Stop.', status);
  if (status === 404) {
    if (ctx?.notFound === 'expired')
      return new AgentError('expired', 'This chat expired on the engine (30 minutes idle). Its files are gone; new questions start fresh.', status);
    return new AgentError('bad_request', detail || 'Not found.', status);
  }
  if (status === 400) return new AgentError('bad_request', detail || 'The engine did not accept this request.', status);
  return new AgentError('server', `The engine had a problem (${status}). ${detail || ''}`.trim(), status);
}

async function call<T = any>(
  path: string,
  opts: { method?: string; body?: any; timeoutMs?: number; auth?: boolean; notFound?: ErrorCode; raw?: boolean } = {}
): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 15000);
  let res: Response;
  try {
    res = await fetch(BASE + path, {
      method: opts.method || 'GET',
      headers: {
        ...(opts.auth === false ? {} : authHeaders()),
        ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: ctrl.signal,
    });
  } catch {
    throw new AgentError('offline', offlineMsg());
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    let detail = '';
    try {
      const j = await res.json();
      detail = typeof j?.detail === 'string' ? j.detail : '';
    } catch {}
    throw friendly(res.status, detail, { notFound: opts.notFound });
  }
  if (opts.raw) return (await res.text()) as any;
  return (await res.json()) as T;
}

// ───────────────────────── API ─────────────────────────

/** Reachability + key check + sandbox status, for the header dot. Never throws. */
export async function health(): Promise<Health> {
  await loadEngineUrl();
  let h: any;
  try {
    h = await call('/health', { auth: false, timeoutMs: 5000 });
  } catch {
    return { online: false, authOk: false, sandbox: false, tools: [], message: offlineMsg() };
  }
  const project: any = Object.values(h?.projects || {})[0] || {};
  const tools: string[] = project.tools || [];
  const sandbox = !!project.sandbox?.available;
  try {
    await call('/v1/tools', { timeoutMs: 5000 });
  } catch (e) {
    const msg = e instanceof AgentError ? e.message : offlineMsg();
    return { online: true, authOk: false, sandbox, tools, message: msg };
  }
  return {
    online: true,
    authOk: true,
    sandbox,
    tools,
    message: sandbox ? 'Online' : 'Online · charts off (start Docker Desktop)',
  };
}

/** Session ids: letters, digits, _ and -, max 64 characters. */
export function sessionIdFor(uid: string, chatId: string) {
  return `volt-${uid}-${chatId}`.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
}

export const createSession = (sessionId: string) =>
  call<{ session_id: string }>('/v1/sessions', { method: 'POST', body: { session_id: sessionId } });

/** True if the engine still has this session (history + files); false after the idle timeout. */
export async function sessionExists(sessionId: string) {
  try {
    await call(`/v1/sessions/${encodeURIComponent(sessionId)}/files`, { notFound: 'expired' });
    return true;
  } catch (e) {
    if (e instanceof AgentError && e.code === 'expired') return false;
    throw e;
  }
}

export const listFiles = (sessionId: string) =>
  call<{ name: string; size: number; modified: string }[]>(`/v1/sessions/${encodeURIComponent(sessionId)}/files`, {
    notFound: 'expired',
  });

export async function deleteSession(sessionId: string) {
  try {
    await call(`/v1/sessions/${encodeURIComponent(sessionId)}`, { method: 'DELETE' });
  } catch (e) {
    // Already gone (expired) or offline: nothing to clean up on the engine.
    if (e instanceof AgentError && (e.status === 404 || e.code === 'offline')) return;
    throw e;
  }
}

export const startRun = (prompt: string, sessionId: string) =>
  call<{ run_id: string; session_id: string }>('/v1/runs', { method: 'POST', body: { prompt, session_id: sessionId } });

export const getRun = (runId: string) => call<any>(`/v1/runs/${encodeURIComponent(runId)}`, { notFound: 'expired' });

export const cancelRun = (runId: string) =>
  call<{ cancelled: boolean }>(`/v1/runs/${encodeURIComponent(runId)}/cancel`, { method: 'POST' });

export async function answerInteraction(id: string, choice: string, text?: string) {
  try {
    return await call(`/v1/interactions/${encodeURIComponent(id)}`, { method: 'POST', body: { choice, ...(text ? { text } : {}) } });
  } catch (e) {
    if (e instanceof AgentError && e.status === 404)
      throw new AgentError('bad_request', 'This question was already answered or timed out.', 404);
    throw e;
  }
}

export const fileUrl = (sessionId: string, name: string) =>
  `${BASE}/v1/sessions/${encodeURIComponent(sessionId)}/files/${name.split('/').map(encodeURIComponent).join('/')}`;

/** For <Image source={fileSource(...)} />: the URL plus the auth header. */
export const fileSource = (sessionId: string, name: string) => ({ uri: fileUrl(sessionId, name), headers: authHeaders() });

/** Text content of a workspace file (e.g. a CSV preview). */
export const fetchFileText = (sessionId: string, name: string) =>
  call<string>(`/v1/sessions/${encodeURIComponent(sessionId)}/files/${name.split('/').map(encodeURIComponent).join('/')}`, {
    raw: true,
    notFound: 'expired',
    timeoutMs: 20000,
  });

// ───────────────────────── live events (SSE over XHR) ─────────────────────────

/**
 * Streams a run's events. React Native's fetch can't read a body while it arrives, so this uses
 * XMLHttpRequest progress events (RN delivers text incrementally when onprogress is set).
 *
 * - Remembers the last `seq`; reconnects with ?after=<seq> after a drop, a stall, or when the app
 *   returns from the background (the engine replays missed events). Duplicates are skipped.
 * - Stops after the `final` event.
 * - If streaming keeps failing, falls back to polling getRun() every 1.5 s and reports a
 *   synthetic { type: 'snapshot', data: <run> } event instead.
 */
export function streamRun(
  runId: string,
  onEvent: (ev: AgentEvent) => void,
  opts: { after?: number; onError?: (e: AgentError) => void } = {}
) {
  let lastSeq = opts.after ?? 0;
  let xhr: XMLHttpRequest | null = null;
  let closed = false;
  let finished = false;
  let failures = 0;
  let polling = false;
  let retryTimer: any = null;
  let stallTimer: any = null;
  let pollTimer: any = null;

  const finish = () => {
    finished = true;
    close();
  };

  const emit = (ev: AgentEvent) => {
    if (closed) return;
    if (typeof ev.seq === 'number') {
      if (ev.seq <= lastSeq) return; // replayed duplicate
      lastSeq = ev.seq;
    }
    onEvent(ev);
    if (ev.type === 'final') finish();
  };

  const parseBlock = (block: string) => {
    let data = '';
    for (const line of block.split('\n')) {
      if (line.startsWith('data:')) data += line.slice(5).trimStart();
    }
    if (!data) return; // comment / ping
    try {
      emit(JSON.parse(data));
    } catch {
      // ignore malformed block
    }
  };

  const armStall = () => {
    clearTimeout(stallTimer);
    // The engine pings every 15 s; 40 s of silence means the connection is dead.
    stallTimer = setTimeout(() => reconnect(), 40000);
  };

  const connect = () => {
    if (closed || polling) return;
    const req = new XMLHttpRequest();
    xhr = req;
    let seen = 0;
    let buffer = '';
    let gotData = false;
    req.open('GET', `${BASE}/v1/runs/${encodeURIComponent(runId)}/events?after=${lastSeq}`);
    Object.entries(authHeaders()).forEach(([k, v]) => req.setRequestHeader(k, v));
    req.setRequestHeader('Accept', 'text/event-stream');
    req.setRequestHeader('Cache-Control', 'no-cache');
    req.onprogress = () => {
      if (xhr !== req || closed) return;
      const text = req.responseText || '';
      if (req.status && req.status !== 200) return;
      buffer += text.slice(seen).replace(/\r\n/g, '\n');
      seen = text.length;
      if (!gotData) {
        gotData = true;
        failures = 0;
      }
      armStall();
      let i;
      while ((i = buffer.indexOf('\n\n')) >= 0) {
        const block = buffer.slice(0, i);
        buffer = buffer.slice(i + 2);
        parseBlock(block);
        if (closed) return;
      }
    };
    req.onreadystatechange = () => {
      if (xhr !== req || closed || req.readyState !== 4) return;
      // Stream ended. A clean end after `final` was handled in emit(); anything else is a drop.
      if (req.status === 401 || req.status === 404) {
        const err = friendly(req.status, '', { notFound: 'expired' });
        opts.onError?.(err);
        if (req.status === 401) return close();
        return startPolling(); // run unknown to the stream: let polling decide
      }
      if (!gotData) failures++;
      scheduleReconnect();
    };
    req.onerror = () => {
      // readyState 4 follows and handles the retry.
    };
    req.send();
    armStall();
  };

  const scheduleReconnect = () => {
    if (closed || polling) return;
    clearTimeout(retryTimer);
    if (failures >= 4) return startPolling();
    const delay = Math.min(1000 * 2 ** failures, 8000);
    retryTimer = setTimeout(connect, delay);
  };

  const reconnect = () => {
    if (closed || polling) return;
    const old = xhr;
    xhr = null;
    old?.abort();
    clearTimeout(retryTimer);
    connect();
  };

  const startPolling = () => {
    if (closed || polling) return;
    polling = true;
    const old = xhr;
    xhr = null;
    old?.abort();
    clearTimeout(stallTimer);
    const tick = async () => {
      if (closed) return;
      try {
        const run = await getRun(runId);
        if (closed) return;
        onEvent({ type: 'snapshot', run_id: runId, session_id: run.session_id, seq: lastSeq, data: run });
        if (FINISHED.includes(run.status)) return finish();
      } catch (e) {
        opts.onError?.(e instanceof AgentError ? e : new AgentError('offline', offlineMsg()));
      }
      pollTimer = setTimeout(tick, 1500);
    };
    tick();
  };

  // Coming back from the background: the OS may have killed the socket silently.
  const sub = AppState.addEventListener('change', (s) => {
    if (s === 'active' && !closed && !polling) reconnect();
  });

  function close() {
    if (closed) return;
    closed = true;
    sub.remove();
    clearTimeout(retryTimer);
    clearTimeout(stallTimer);
    clearTimeout(pollTimer);
    const old = xhr;
    xhr = null;
    old?.abort();
  }

  connect();
  return {
    close,
    get lastSeq() {
      return lastSeq;
    },
    get finished() {
      return finished;
    },
  };
}

// ───────────────────────── helpers for the UI ─────────────────────────

/** Human message for any thrown error. */
export function errorMessage(e: any) {
  if (e instanceof AgentError) return e.message;
  return e?.message || 'Something went wrong talking to the assistant.';
}

export const isImage = (name: string) => /\.(png|jpe?g|gif|webp)$/i.test(name);
export const isCsv = (name: string) => /\.csv$/i.test(name);
