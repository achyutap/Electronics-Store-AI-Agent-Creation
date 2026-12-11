/**
 * Turns the engine's event stream for ONE run into UI state:
 * { status, statusLine, checkpoints[], steps[], pendingInteraction, files[], answer, error }.
 * The chat screen keeps finished turns itself; this hook drives the turn that is running.
 */
import { useCallback, useEffect, useReducer, useRef } from 'react';
import {
  AgentError,
  AgentEvent,
  FINISHED,
  RunStatus,
  answerInteraction,
  cancelRun,
  errorMessage,
  startRun,
  streamRun,
} from '../lib/agent';

export type StepStatus = 'running' | 'ok' | 'error' | 'rejected' | 'stopped' | 'timeout';

export type Step = {
  index: number;
  tool: string;
  args: any;
  status: StepStatus;
  summary?: string;
  resultPreview?: string;
  duration?: number;
};

export type Interaction = {
  id: string;
  kind: 'approval' | 'step_limit' | 'soft_timeout' | 'ask_user' | string;
  message: string;
  options: string[];
  default: string;
  details: any;
  allowText: boolean;
  deadline: number; // ms epoch when the default is used
  resolved?: { choice: string; text?: string | null; by: 'user' | 'default' | 'system' | string };
};

/** kind 'file' = made for the user (charts, CSVs from Python); 'data' = raw query dumps. */
export type FileRef = { name: string; kind: 'file' | 'data' };

export type RunState = {
  runId: string | null;
  sessionId: string | null;
  prompt: string;
  status: 'idle' | 'starting' | RunStatus;
  statusLine: string;
  checkpoints: string[];
  steps: Step[];
  interactions: Interaction[];
  files: FileRef[];
  answer: string;
  error: string;
  lastSeq: number;
};

export const initialRun: RunState = {
  runId: null,
  sessionId: null,
  prompt: '',
  status: 'idle',
  statusLine: '',
  checkpoints: [],
  steps: [],
  interactions: [],
  files: [],
  answer: '',
  error: '',
  lastSeq: 0,
};

/** Auto-saved query results (result_1.csv / .json) are raw data, not something the user asked for. */
const RAW_DATA = /^result_\d+\.(csv|json)$/i;

const addFile = (files: FileRef[], name: string, kind?: string): FileRef[] =>
  files.some((f) => f.name === name)
    ? files
    : [...files, { name, kind: kind === 'data' || (!kind && RAW_DATA.test(name)) ? 'data' : 'file' }];

const toInteraction = (d: any): Interaction => ({
  id: d.id,
  kind: d.kind,
  message: d.message,
  options: d.options || [],
  default: d.default,
  details: d.details || {},
  allowText: !!d.allow_text,
  deadline: ((d.created || Date.now() / 1000) + (d.timeout || 600)) * 1000,
});

type Action =
  | { type: 'reset'; state?: Partial<RunState> }
  | { type: 'starting'; prompt: string; sessionId: string }
  | { type: 'started'; runId: string; sessionId: string }
  | { type: 'event'; ev: AgentEvent }
  | { type: 'error'; message: string; fatal?: boolean }
  | { type: 'answered'; id: string; choice: string; text?: string };

export function reduceEvent(s: RunState, ev: AgentEvent): RunState {
  const d = ev.data || {};
  const seq = typeof ev.seq === 'number' && ev.type !== 'snapshot' ? Math.max(s.lastSeq, ev.seq) : s.lastSeq;
  const base = { ...s, lastSeq: seq, runId: s.runId || ev.run_id, sessionId: s.sessionId || ev.session_id };
  switch (ev.type) {
    case 'run_started':
      return { ...base, status: 'running', prompt: s.prompt || d.prompt || '' };
    case 'status':
      return { ...base, statusLine: d.text || base.statusLine };
    case 'checkpoint':
      return { ...base, checkpoints: [...s.checkpoints, d.message] };
    case 'step_started':
      return {
        ...base,
        steps: [...s.steps.filter((x) => x.index !== d.index), { index: d.index, tool: d.tool, args: d.args, status: 'running' }],
      };
    case 'step_finished': {
      const done: Step = {
        index: d.index,
        tool: d.tool,
        args: d.args,
        status: d.status,
        summary: d.summary,
        resultPreview: d.result_preview,
        duration: d.duration,
      };
      const exists = s.steps.some((x) => x.index === d.index);
      let files = s.files;
      (d.files || []).forEach((f: string) => (files = addFile(files, f)));
      return { ...base, files, steps: exists ? s.steps.map((x) => (x.index === d.index ? done : x)) : [...s.steps, done] };
    }
    case 'interaction_required':
      return {
        ...base,
        status: 'waiting',
        interactions: [...s.interactions.filter((i) => i.id !== d.id), toInteraction(d)],
      };
    case 'interaction_resolved':
      return {
        ...base,
        status: s.status === 'waiting' ? 'running' : s.status,
        interactions: s.interactions.map((i) => (i.id === d.id ? { ...i, resolved: { choice: d.choice, text: d.text, by: d.by } } : i)),
      };
    case 'artifact':
      return { ...base, files: addFile(s.files, d.name, d.kind) };
    case 'final': {
      let files = s.files;
      (d.files || []).forEach((f: string) => (files = addFile(files, f)));
      return {
        ...base,
        status: d.status,
        answer: d.answer || '',
        error: d.status === 'done' ? '' : d.error || '',
        statusLine: '',
        files,
        interactions: s.interactions.map((i) => (i.resolved ? i : { ...i, resolved: { choice: i.default, by: 'system' } })),
        steps: s.steps.map((x) => (x.status === 'running' ? { ...x, status: 'stopped' } : x)),
      };
    }
    case 'snapshot': {
      // Polling fallback: rebuild from GET /v1/runs/{id}.
      const run = d;
      const steps: Step[] = (run.steps || []).map((x: any) => ({
        index: x.idx,
        tool: x.tool,
        args: x.args,
        status: x.status || 'running',
        summary: x.summary,
        resultPreview: x.result_preview,
        duration: x.started && x.finished ? x.finished - x.started : undefined,
      }));
      let files = s.files;
      (run.steps || []).forEach((x: any) => (x.files || []).forEach((f: string) => (files = addFile(files, f))));
      const pending = (run.pending_interactions || []).map(toInteraction);
      const interactions = [
        ...s.interactions.map((i) =>
          i.resolved || pending.some((p) => p.id === i.id) ? i : { ...i, resolved: { choice: '?', by: 'system' } }
        ),
        ...pending.filter((p) => !s.interactions.some((i) => i.id === p.id)),
      ];
      const finished = FINISHED.includes(run.status);
      return {
        ...base,
        status: run.status,
        steps,
        files,
        interactions,
        answer: finished ? run.answer || '' : s.answer,
        error: finished && run.status !== 'done' ? run.error || '' : '',
        statusLine: finished ? '' : run.status === 'waiting' ? 'Waiting for your answer…' : 'Working…',
      };
    }
    default:
      return base; // note, unknown types
  }
}

function reducer(s: RunState, a: Action): RunState {
  switch (a.type) {
    case 'reset':
      return { ...initialRun, ...(a.state || {}) };
    case 'starting':
      return { ...initialRun, status: 'starting', prompt: a.prompt, sessionId: a.sessionId, statusLine: 'Sending…' };
    case 'started':
      return { ...s, runId: a.runId, sessionId: a.sessionId, status: 'running', statusLine: 'Thinking…' };
    case 'event':
      return reduceEvent(s, a.ev);
    case 'error':
      return a.fatal ? { ...s, status: 'failed', error: a.message, statusLine: '' } : { ...s, statusLine: a.message };
    case 'answered':
      return {
        ...s,
        interactions: s.interactions.map((i) => (i.id === a.id ? { ...i, resolved: { choice: a.choice, text: a.text, by: 'user' } } : i)),
      };
  }
}

export const isActive = (s: RunState) => s.status === 'starting' || s.status === 'running' || s.status === 'waiting';
export const pendingInteraction = (s: RunState) => s.interactions.find((i) => !i.resolved) || null;

/**
 * @param onFinished called once with the final state when a run ends (to save the turn).
 */
export function useAgentRun(onFinished?: (s: RunState) => void) {
  const [state, dispatch] = useReducer(reducer, initialRun);
  const streamRef = useRef<ReturnType<typeof streamRun> | null>(null);
  const stateRef = useRef(state);
  const finishedRef = useRef<string | null>(null);
  const onFinishedRef = useRef(onFinished);

  useEffect(() => {
    stateRef.current = state;
    onFinishedRef.current = onFinished;
  });

  // Report each finished run exactly once.
  useEffect(() => {
    if (state.runId && FINISHED.includes(state.status as RunStatus) && finishedRef.current !== state.runId) {
      finishedRef.current = state.runId;
      onFinishedRef.current?.(state);
    }
  }, [state]);

  useEffect(() => () => streamRef.current?.close(), []);

  const follow = useCallback((runId: string, after = 0) => {
    streamRef.current?.close();
    streamRef.current = streamRun(runId, (ev) => dispatch({ type: 'event', ev }), {
      after,
      onError: (e: AgentError) => dispatch({ type: 'error', message: e.message, fatal: e.code === 'auth' }),
    });
  }, []);

  /** Sends a prompt; resolves with the run id (or throws a friendly AgentError). */
  const start = useCallback(
    async (prompt: string, sessionId: string) => {
      streamRef.current?.close();
      dispatch({ type: 'starting', prompt, sessionId });
      try {
        const r = await startRun(prompt, sessionId);
        dispatch({ type: 'started', runId: r.run_id, sessionId: r.session_id });
        follow(r.run_id, 0);
        return r.run_id;
      } catch (e) {
        dispatch({ type: 'reset' });
        throw e;
      }
    },
    [follow]
  );

  /** Re-attach to a run that is still going (e.g. after the app was closed). Replays all events. */
  const attach = useCallback(
    (runId: string, sessionId: string, prompt: string) => {
      dispatch({ type: 'reset', state: { runId, sessionId, prompt, status: 'running', statusLine: 'Reconnecting…' } });
      finishedRef.current = null;
      follow(runId, 0);
    },
    [follow]
  );

  const stop = useCallback(async () => {
    const id = stateRef.current.runId;
    if (!id) return;
    dispatch({ type: 'error', message: 'Stopping…' });
    await cancelRun(id); // the final event (status "cancelled") arrives through the stream
  }, []);

  const answer = useCallback(async (id: string, choice: string, text?: string) => {
    await answerInteraction(id, choice, text);
    dispatch({ type: 'answered', id, choice, text });
  }, []);

  const reset = useCallback(() => {
    streamRef.current?.close();
    streamRef.current = null;
    finishedRef.current = null;
    dispatch({ type: 'reset' });
  }, []);

  return { state, start, attach, stop, answer, reset, errorMessage };
}
