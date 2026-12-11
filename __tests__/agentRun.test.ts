/**
 * The event → UI-state reducer of the Assistant (src/hooks/useAgentRun.ts).
 * Event shapes are copied from a real engine run (see INTEGRATION_GUIDE.md section 12).
 */
import { initialRun, isActive, pendingInteraction, reduceEvent } from '../src/hooks/useAgentRun';

jest.mock('../src/config/agent.local', () => ({ AGENT_URL: 'http://10.0.2.2:8000', AGENT_KEY: 'test' }), { virtual: true });

const ev = (seq: number, type: string, data: any) => ({ type, run_id: 'r_1', session_id: 's_1', seq, data });

function play(events: any[], start = { ...initialRun, status: 'running' as const }) {
  return events.reduce(reduceEvent, start);
}

test('chart run with checkpoint, raw data files and an answer', () => {
  const s = play([
    ev(1, 'run_started', { prompt: 'Revenue by category', max_steps: 15 }),
    ev(2, 'status', { text: 'Querying orders…' }),
    ev(3, 'step_started', { index: 1, tool: 'firestore_query', args: { collection: 'orders' } }),
    ev(4, 'artifact', { name: 'result_1.csv', kind: 'data', tool: 'firestore_query' }),
    ev(5, 'step_finished', { index: 1, tool: 'firestore_query', args: {}, status: 'ok', summary: '151 rows', duration: 0.4 }),
    ev(6, 'checkpoint', { message: 'Total revenue is ₹69,86,153.' }),
    ev(7, 'artifact', { name: 'revenue_by_category.png', kind: 'file', tool: 'run_python' }),
    ev(8, 'final', { status: 'done', answer: '• **Phones:** ₹19,72,496', files: ['result_1.csv', 'result_1.json', 'revenue_by_category.png'] }),
  ]);
  expect(s.status).toBe('done');
  expect(s.prompt).toBe('Revenue by category');
  expect(s.checkpoints).toEqual(['Total revenue is ₹69,86,153.']);
  expect(s.steps).toHaveLength(1);
  expect(s.steps[0]).toMatchObject({ status: 'ok', summary: '151 rows', duration: 0.4 });
  expect(s.files).toEqual([
    { name: 'result_1.csv', kind: 'data' },
    { name: 'revenue_by_category.png', kind: 'file' },
    { name: 'result_1.json', kind: 'data' },
  ]);
  expect(s.statusLine).toBe('');
  expect(s.lastSeq).toBe(8);
  expect(isActive(s)).toBe(false);
});

test('approval: waiting, then resolved by the user', () => {
  let s = play([
    ev(1, 'run_started', { prompt: 'Email it' }),
    ev(2, 'step_started', { index: 1, tool: 'send_email', args: { to: ['boss@example.com'] }, requires_approval: true }),
    ev(3, 'interaction_required', {
      id: 'int_1', kind: 'approval', message: 'Allow?', options: ['approve', 'reject'], default: 'reject',
      details: { tool: 'send_email', args: { to: ['boss@example.com'], subject: 'Hi' } }, allow_text: false, timeout: 600, created: 1000,
    }),
  ]);
  expect(s.status).toBe('waiting');
  expect(pendingInteraction(s)).toMatchObject({ id: 'int_1', kind: 'approval', default: 'reject', deadline: 1_600_000 });
  s = reduceEvent(s, ev(4, 'interaction_resolved', { id: 'int_1', kind: 'approval', choice: 'reject', text: null, by: 'user' }));
  expect(s.status).toBe('running');
  expect(pendingInteraction(s)).toBeNull();
  expect(s.interactions[0].resolved).toEqual({ choice: 'reject', text: null, by: 'user' });
});

test('replayed events (reconnect with ?after) do not duplicate', () => {
  const events = [ev(1, 'run_started', {}), ev(2, 'checkpoint', { message: 'A' })];
  const s = play(events);
  // reduceEvent itself is idempotent per step index; checkpoints are de-duplicated by streamRun (seq).
  expect(s.lastSeq).toBe(2);
  const again = reduceEvent(s, ev(3, 'step_started', { index: 1, tool: 't', args: {} }));
  const twice = reduceEvent(again, ev(4, 'step_started', { index: 1, tool: 't', args: {} }));
  expect(twice.steps).toHaveLength(1);
});

test('cancelled run marks running steps stopped and pending questions resolved', () => {
  const s = play([
    ev(1, 'step_started', { index: 1, tool: 'run_python', args: { code: 'x' } }),
    ev(2, 'interaction_required', { id: 'int_2', kind: 'soft_timeout', message: 'Slow', options: ['keep_waiting', 'stop'], default: 'keep_waiting', timeout: 60, created: 1 }),
    ev(3, 'final', { status: 'cancelled', answer: '', error: 'cancelled by user', files: [] }),
  ]);
  expect(s.status).toBe('cancelled');
  expect(s.error).toBe('cancelled by user');
  expect(s.steps[0].status).toBe('stopped');
  expect(pendingInteraction(s)).toBeNull();
});

test('polling snapshot rebuilds state from GET /v1/runs/{id}', () => {
  const s = reduceEvent(
    { ...initialRun, status: 'running' },
    ev(0, 'snapshot', {
      status: 'waiting',
      steps: [{ idx: 1, tool: 'send_email', args: {}, status: null, files: [], started: 10, finished: null }],
      pending_interactions: [{ id: 'int_3', kind: 'approval', message: 'Allow?', options: ['approve', 'reject'], default: 'reject', created: 5, timeout: 10 }],
    })
  );
  expect(s.status).toBe('waiting');
  expect(s.steps[0]).toMatchObject({ tool: 'send_email', status: 'running' });
  expect(pendingInteraction(s)?.id).toBe('int_3');
});
