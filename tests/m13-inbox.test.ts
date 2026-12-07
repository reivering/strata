import { describe, expect, it } from 'vitest';
import { makeApp } from './helpers';
import { MAX_AUTO_RESUMES, ownerMemberId } from '../server/inbox';
import { members } from '../server/db/schema';

type App = Awaited<ReturnType<typeof makeApp>>;

const ASK = (extra: Record<string, unknown> = {}) =>
  'I need a decision.\n```strata-question\n' +
  JSON.stringify({ prompt: 'Which database?', options: [{ label: 'Postgres', summary: 'Use Postgres for storage' }, { label: 'SQLite', summary: 'Use SQLite for storage' }], ...extra }) +
  '\n```';

/** Script the agent's replies; once the script runs out it just says Done. */
function script(t: App, replies: string[]) {
  const queue = [...replies];
  const calls: string[] = [];
  t.ctx.runners.run = (async (req: { prompt: string; fallback?: () => string; onDelta?: (d: string) => void }) => {
    calls.push(req.prompt);
    const isAgentTurn = !/Reply with JSON only/.test(req.prompt);
    const text = isAgentTurn ? (queue.shift() ?? 'Done.') : (req.fallback?.() ?? '');
    return { text, backend: 'local' };
  }) as never;
  return { calls, push: (r: string) => queue.push(r) };
}

async function setup(opts: { team?: boolean; reviewer?: string; agentReplies?: string[]; task?: Record<string, unknown> } = {}) {
  const t = await makeApp();
  if (opts.team !== false) await t.ctx.store.setSetting('accessMode', 'team');
  const s = script(t, opts.agentReplies ?? [ASK()]);
  const ws = (await t.get('/api/workspace')).data;
  const project = ws.projects[0];
  const task = {
    id: 'T-900',
    projectId: project.id,
    title: 'Pick storage',
    milestone: project.milestones[0],
    status: 'Ready',
    assigneeId: 'jaime',
    description: 'Choose where data lives',
    checklist: [],
    comments: [],
    startWeek: 1,
    durationWeeks: 1,
    ...(opts.reviewer ? { reviewerId: opts.reviewer } : {}),
    ...opts.task,
  };
  expect((await t.put('/api/collections/tasks/T-900', task)).status).toBe(200);
  const d = await t.post('/api/tasks/T-900/dispatch', { runnerId: 'codex', author: { name: 'Jaime', memberId: 'jaime' } });
  expect(d.status).toBe(200);
  await t.settle();
  const owner = await ownerMemberId(t.ctx);
  return { t, s, threadId: d.data.threadId as string, owner, projectId: project.id as string };
}

const state = async (t: App) => (await t.get('/api/workspace')).data;
const thread = async (t: App, id: string) => (await state(t)).threads.find((x: { id: string }) => x.id === id);
const task = async (t: App) => (await state(t)).tasks.find((x: { id: string }) => x.id === 'T-900');
const inbox = async (t: App, who?: string) => (await state(t)).inbox.filter((i: { recipientId: string }) => !who || i.recipientId === who);
const questionMsg = async (t: App, id: string) => (await thread(t, id)).messages.find((m: { question?: unknown }) => m.question);

describe('who an agent question goes to', () => {
  it('goes to the task reviewer by default', async () => {
    const { t, threadId } = await setup({ reviewer: 'nuha' });
    const msg = await questionMsg(t, threadId);
    expect(msg.question.to).toBe('nuha');
    const items = await inbox(t, 'nuha');
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: 'question', title: 'Which database?', taskId: 'T-900', messageId: msg.id });
    expect((await task(t)).blockedQuestion).toBe('Which database?');
  });

  it('falls back to the owner when the task has no reviewer', async () => {
    const { t, threadId, owner } = await setup();
    expect((await questionMsg(t, threadId)).question.to).toBe(owner);
    expect(await inbox(t, owner)).toHaveLength(1);
  });

  it('honours "to" from the agent, member id or owner', async () => {
    const a = await setup({ reviewer: 'nuha', agentReplies: [ASK({ to: 'jaime' })] });
    expect((await questionMsg(a.t, a.threadId)).question.to).toBe('jaime');
    const b = await setup({ reviewer: 'nuha', agentReplies: [ASK({ to: 'owner' })] });
    expect((await questionMsg(b.t, b.threadId)).question.to).toBe(b.owner);
  });

  it('in solo mode every question comes to you', async () => {
    const { t, threadId, owner } = await setup({ team: false, reviewer: 'nuha', agentReplies: [ASK({ to: 'jaime' })] });
    expect((await questionMsg(t, threadId)).question.to).toBe(owner);
  });
});

describe('answering', () => {
  it('records the ruling, unblocks the task and resumes the agent in the same thread', async () => {
    const { t, s, threadId } = await setup({ reviewer: 'nuha' });
    const msg = await questionMsg(t, threadId);
    const before = (await thread(t, threadId)).messages.length;
    const res = await t.post(`/api/threads/${threadId}/answer`, { messageId: msg.id, optionId: 'opt-1', author: { name: 'Nuha', memberId: 'nuha' } });
    expect(res.status).toBe(200);
    expect(res.data.resume).toBe('started');
    await t.settle();
    const th = await thread(t, threadId);
    const q = th.messages.find((m: { id: string }) => m.id === msg.id).question;
    expect(q).toMatchObject({ resolvedOptionId: 'opt-1', answeredById: 'nuha', resolvedBy: 'Nuha' });
    expect(th.messages.some((m: { text: string }) => m.text.startsWith('Nuha answered: Postgres'))).toBe(true);
    expect(th.messages.length).toBe(before + 2);
    expect(s.calls.at(-1)).toContain('Nuha answered: Postgres');
    const tk = await task(t);
    expect(tk.blockedQuestion).toBeUndefined();
    expect(tk.status).toBe('In review');
    const ws = await state(t);
    expect(ws.contextDocs.some((d: { suggestions: { afterText: string }[] }) => d.suggestions.some((x) => x.afterText === 'Use Postgres for storage'))).toBe(true);
    expect((await inbox(t, 'nuha')).find((i: { kind: string }) => i.kind === 'question').doneBy).toBe('nuha');
    expect((await inbox(t, 'jaime')).some((i: { kind: string; title: string }) => i.kind === 'note' && i.title.includes('Nuha answered'))).toBe(true);
  });

  it('accepts an answer in your own words for free questions', async () => {
    const { t, threadId } = await setup({ reviewer: 'nuha', agentReplies: [ASK({ free: true, options: [] })] });
    const msg = await questionMsg(t, threadId);
    expect(msg.question.free).toBe(true);
    const res = await t.post(`/api/threads/${threadId}/answer`, { messageId: msg.id, text: 'Use DynamoDB', author: { memberId: 'nuha' } });
    expect(res.status).toBe(200);
    await t.settle();
    expect((await questionMsg(t, threadId)).question.answerText).toBe('Use DynamoDB');
  });

  it('only the reviewer, the assignee or the owner may answer, and only once', async () => {
    const { t, threadId } = await setup({ reviewer: 'nuha', task: { assigneeId: 'jaime' } });
    const msg = await questionMsg(t, threadId);
    await t.ctx.store.db.insert(members).values({ id: 'sam', name: 'Sam', handle: '@sam', role: 'Design', initials: 'SM' });
    const res = await t.post(`/api/threads/${threadId}/answer`, { messageId: msg.id, optionId: 'opt-1', author: { memberId: 'sam' } });
    expect(res.status).toBe(403);
    expect((await t.post(`/api/threads/${threadId}/answer`, { messageId: msg.id, optionId: 'opt-2', author: { memberId: 'jaime' } })).status).toBe(200);
    expect((await t.post(`/api/threads/${threadId}/answer`, { messageId: msg.id, optionId: 'opt-1', author: { memberId: 'nuha' } })).status).toBe(409);
    await t.settle();
  });
});

describe('guardrails on resuming', () => {
  it('holds the run when the task asks before resuming, then runs on approval', async () => {
    const { t, s, threadId } = await setup({ reviewer: 'nuha', task: { askBeforeResume: true } });
    const msg = await questionMsg(t, threadId);
    const res = await t.post(`/api/threads/${threadId}/answer`, { messageId: msg.id, optionId: 'opt-1', author: { memberId: 'nuha' } });
    expect(res.data.resume).toBe('held');
    await t.settle();
    const tk = await task(t);
    expect(tk.heldRun.prompt).toContain('Nuha answered');
    const held = (await inbox(t, 'jaime')).find((i: { kind: string }) => i.kind === 'held');
    expect(held).toBeTruthy();
    const calls = s.calls.length;
    expect((await t.post('/api/tasks/T-900/held', { action: 'approve', author: { memberId: 'nuha' } })).status).toBe(403);
    const ok = await t.post('/api/tasks/T-900/held', { action: 'approve', prompt: 'Use Postgres 16 please', author: { memberId: 'jaime' } });
    expect(ok.data.agent).toBe('started');
    await t.settle();
    expect(s.calls.length).toBe(calls + 1);
    expect(s.calls.at(-1)).toBe('Use Postgres 16 please');
    expect((await task(t)).heldRun).toBeUndefined();
    expect((await inbox(t, 'jaime')).find((i: { kind: string }) => i.kind === 'held').doneAt).toBeTruthy();
  });

  it('the assignee default and the team default hold too, and are off unless set', async () => {
    const a = await setup({ reviewer: 'nuha' });
    await a.t.ctx.store.setSetting('inboxPrefs:jaime', { askBeforeResume: 'always' });
    const ma = await questionMsg(a.t, a.threadId);
    expect((await a.t.post(`/api/threads/${a.threadId}/answer`, { messageId: ma.id, optionId: 'opt-1', author: { memberId: 'nuha' } })).data.resume).toBe('held');

    const b = await setup({ reviewer: 'nuha' });
    await b.t.ctx.store.setSetting('inbox.askBeforeResume', true);
    const mb = await questionMsg(b.t, b.threadId);
    expect((await b.t.post(`/api/threads/${b.threadId}/answer`, { messageId: mb.id, optionId: 'opt-1', author: { memberId: 'nuha' } })).data.resume).toBe('held');

    const c = await setup({ reviewer: 'nuha' });
    const mc = await questionMsg(c.t, c.threadId);
    expect((await c.t.post(`/api/threads/${c.threadId}/answer`, { messageId: mc.id, optionId: 'opt-1', author: { memberId: 'nuha' } })).data.resume).toBe('started');
    await Promise.all([a.t.settle(), b.t.settle(), c.t.settle()]);
  });

  it(`stops after ${MAX_AUTO_RESUMES} automatic resumes in a row`, async () => {
    const replies = Array.from({ length: MAX_AUTO_RESUMES + 1 }, () => ASK());
    const { t, threadId } = await setup({ reviewer: 'nuha', agentReplies: replies });
    const results: string[] = [];
    for (let i = 0; i <= MAX_AUTO_RESUMES; i++) {
      const th = await thread(t, threadId);
      const open = [...th.messages].reverse().find((m: { question?: { resolvedOptionId?: string } }) => m.question && !m.question.resolvedOptionId);
      const res = await t.post(`/api/threads/${threadId}/answer`, { messageId: open.id, optionId: 'opt-1', author: { memberId: 'nuha' } });
      results.push(res.data.resume);
      await t.settle();
    }
    expect(results.slice(0, MAX_AUTO_RESUMES).every((r) => r === 'started')).toBe(true);
    expect(results.at(-1)).toBe('held');
    expect((await task(t)).heldRun.reason).toMatch(/automatic resumes/);
  });

  it('runs one agent per task at a time', async () => {
    const { t, threadId } = await setup({ reviewer: 'nuha', agentReplies: [] });
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    t.ctx.runners.run = (async () => {
      await gate;
      return { text: 'Done.', backend: 'local' };
    }) as never;
    const first = await t.post('/api/tasks/T-900/comments', { text: 'Add tests', target: 'agent', author: { memberId: 'jaime' } });
    expect(first.data.agent).toBe('started');
    const second = await t.post('/api/tasks/T-900/comments', { text: 'Also docs', target: 'agent', author: { memberId: 'jaime' } });
    expect(second.data.agent).toBe('held');
    release();
    await t.settle();
    expect((await thread(t, threadId)).messages.filter((m: { role: string }) => m.role === 'agent').length).toBeGreaterThanOrEqual(2);
  });
});

describe('review and comments', () => {
  it('request changes sends the note to the agent and moves the task back to In progress', async () => {
    const { t, s, threadId } = await setup({ reviewer: 'nuha', agentReplies: ['Implemented it.'] });
    expect((await task(t)).status).toBe('In review');
    expect((await inbox(t, 'nuha')).some((i: { kind: string }) => i.kind === 'review')).toBe(true);
    expect((await t.post('/api/tasks/T-900/review', { action: 'request-changes', note: 'Add an index', author: { memberId: 'nuha' } })).status).toBe(200);
    expect((await task(t)).status).toBe('In progress');
    await t.settle();
    expect(s.calls.at(-1)).toContain('Add an index');
    expect((await inbox(t, 'jaime')).some((i: { title: string }) => i.title.includes('requested changes'))).toBe(true);
    expect((await inbox(t, 'nuha')).some((i: { kind: string; doneAt?: number }) => i.kind === 'review' && i.doneAt)).toBe(true);
    expect((await thread(t, threadId)).messages.length).toBeGreaterThan(1);
  });

  it('ordinary comments stay with people; @agent or Send to agent reach the agent', async () => {
    const { t, s } = await setup({ reviewer: 'nuha', agentReplies: ['Implemented it.'] });
    const calls = s.calls.length;
    const plain = await t.post('/api/tasks/T-900/comments', { text: 'Looks good so far', author: { memberId: 'nuha' } });
    expect(plain.data.agent).toBeUndefined();
    await t.settle();
    expect(s.calls.length).toBe(calls);
    await t.post('/api/tasks/T-900/comments', { text: '@agent rename the table', author: { memberId: 'jaime' } });
    await t.settle();
    expect(s.calls.length).toBe(calls + 1);
    const toAssignee = await t.post('/api/tasks/T-900/comments', { text: 'Can you check this', target: 'assignee', author: { memberId: 'nuha' } });
    expect(toAssignee.data.agent).toBeUndefined();
    expect((await task(t)).sendTarget).toBe('assignee');
    expect((await inbox(t, 'jaime')).some((i: { body?: string }) => i.body === 'Can you check this')).toBe(true);
  });
});

describe('letting your AI answer', () => {
  it('"Let my AI answer" labels the answer as AI and logs it', async () => {
    const { t, threadId } = await setup({ reviewer: 'nuha' });
    const item = (await inbox(t, 'nuha')).find((i: { kind: string }) => i.kind === 'question');
    expect((await t.post(`/api/inbox/${item.id}/ai-answer`, { author: { memberId: 'jaime' } })).status).toBe(403);
    const res = await t.post(`/api/inbox/${item.id}/ai-answer`, { author: { memberId: 'nuha' } });
    expect(res.status).toBe(200);
    await t.settle();
    const q = (await questionMsg(t, threadId)).question;
    expect(q).toMatchObject({ answeredByAi: true, answeredById: 'nuha', resolvedBy: "Nuha's AI" });
    expect((await thread(t, threadId)).messages.some((m: { text: string }) => m.text.startsWith('AI answer for Nuha'))).toBe(true);
    const log = (await state(t)).inbox.filter((i: { aiAnswer?: boolean }) => i.aiAnswer);
    expect(log).toHaveLength(1);
    expect(log[0].recipientId).toBe('nuha');
  });

  it('auto-answer rules are off by default and answer only what they cover', async () => {
    const off = await setup({ reviewer: 'nuha' });
    expect((await questionMsg(off.t, off.threadId)).question.resolvedOptionId).toBeUndefined();

    const t = await makeApp();
    await t.ctx.store.setSetting('accessMode', 'team');
    await t.ctx.store.setSetting('inboxPrefs:nuha', { autoAnswer: { enabled: true, rules: 'For storage always choose SQLite.' } });
    const s2 = await setupWith(t, [ASK()]);
    const q = (await questionMsg(t, s2)).question;
    expect(q).toMatchObject({ resolvedOptionId: 'opt-2', answeredByAi: true });

    const u = await makeApp();
    await u.ctx.store.setSetting('accessMode', 'team');
    await u.ctx.store.setSetting('inboxPrefs:nuha', { autoAnswer: { enabled: true, rules: 'Only answer questions about colours.' } });
    const s3 = await setupWith(u, [ASK()]);
    expect((await questionMsg(u, s3)).question.resolvedOptionId).toBeUndefined();
  });

  it('prefs are per person and the team default is owner only', async () => {
    const t = await makeApp();
    expect((await t.get('/api/inbox/prefs')).data.prefs).toMatchObject({ askBeforeResume: 'team', autoAnswer: { enabled: false } });
    expect((await t.put('/api/inbox/prefs', { askBeforeResume: 'always' })).data.prefs.askBeforeResume).toBe('always');
    expect((await t.put('/api/inbox/team', { askBeforeResume: true })).status).toBe(200);
    expect((await t.get('/api/inbox/prefs')).data.team.askBeforeResume).toBe(true);
  });
});

/** Same as setup, on an app that already has its settings. */
async function setupWith(t: App, replies: string[]): Promise<string> {
  script(t, replies);
  const project = (await state(t)).projects[0];
  await t.put('/api/collections/tasks/T-900', {
    id: 'T-900', projectId: project.id, title: 'Pick storage', milestone: project.milestones[0], status: 'Ready', assigneeId: 'jaime', reviewerId: 'nuha',
    description: 'Choose where data lives', checklist: [], comments: [], startWeek: 1, durationWeeks: 1,
  });
  const d = await t.post('/api/tasks/T-900/dispatch', { runnerId: 'codex', author: { memberId: 'jaime' } });
  await t.settle();
  return d.data.threadId;
}
