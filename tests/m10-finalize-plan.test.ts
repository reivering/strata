import { describe, expect, it } from 'vitest';
import { makeApp } from './helpers';
import { impactLine, planImpact } from '../src/lib/plan';

type Task = { id: string; projectId: string; title: string; status: string; sourceBoardId?: string; milestone: string; description: string };
type App = Awaited<ReturnType<typeof makeApp>>;

let cardSeq = 0;
async function addCard(t: App, projectId: string, boardId: string, title: string) {
  const id = `nd-test-${++cardSeq}`;
  const node = { id, projectId, boardId, title, note: `Notes about ${title}`, kind: 'note', authorId: 'jaime', x: 0, y: 0, votes: 0, comments: [], milestone: '' };
  const res = await t.put(`/api/collections/nodes/${id}`, node);
  if (res.status !== 200) throw new Error(`add card failed ${res.status} ${JSON.stringify(res.data)}`);
}

/** Clarify, brief, plan and create, editing the plan on the way if asked. */
async function finalize(t: App, projectId: string, boardId: string, edit?: (plan: any) => any) {
  const q = await t.post(`/api/projects/${projectId}/finalize/clarify`, { boardId });
  const answers = q.data.questions.map((x: { question: string; options: string[] }) => ({ question: x.question, answer: x.options[0] }));
  const br = await t.post(`/api/projects/${projectId}/finalize/brief`, { boardId, projectName: 'Habit app', answers });
  const pl = await t.post(`/api/projects/${projectId}/finalize/plan`, { boardId, brief: br.data.brief });
  expect(pl.status).toBe(200);
  const plan = edit ? edit(pl.data.plan) : pl.data.plan;
  const fg = await t.post(`/api/projects/${projectId}/finalize/forge`, { boardId, projectName: 'Habit app', answers, brief: br.data.brief, plan, assigneeId: 'jaime' });
  expect(fg.status).toBe(200);
  await t.settle();
  return { plan, fg: fg.data, pl: pl.data };
}

const tasksOf = async (t: App, pid: string): Promise<Task[]> => (await t.get('/api/workspace')).data.tasks.filter((x: Task) => x.projectId === pid);

async function blankProject(t: App) {
  const { project, board } = (await t.post('/api/projects', {})).data;
  await addCard(t, project.id, board.id, 'Daily check in');
  await addCard(t, project.id, board.id, 'Streak counter');
  return { pid: project.id as string, main: board.id as string };
}

describe('finalize sets up a project, then adds to it', () => {
  it('the first finalize sets up the project and tags tasks with their canvas', async () => {
    const t = await makeApp();
    const { pid, main } = await blankProject(t);
    const { fg, pl } = await finalize(t, pid, main);
    expect(pl.plan.mode).toBe('setup');
    const tasks = await tasksOf(t, pid);
    expect(tasks).toHaveLength(fg.createdTaskIds.length);
    expect(tasks.every((x) => x.sourceBoardId === main)).toBe(true);
    const ws = (await t.get('/api/workspace')).data;
    const project = ws.projects.find((p: { id: string }) => p.id === pid);
    expect(project.isOnboarding).toBe(false);
    expect(project.milestones.length).toBeGreaterThan(0);
    expect(ws.boards.find((b: { id: string }) => b.id === main).finalizedAt).toBeTruthy();
  });

  it('a second canvas adds a feature and never touches earlier tasks', async () => {
    const t = await makeApp();
    const { pid, main } = await blankProject(t);
    await finalize(t, pid, main);
    const before = await tasksOf(t, pid);
    const board = (await t.post(`/api/projects/${pid}/boards`, { name: 'Payments' })).data.board;
    expect(board.scope).toBe('feature');
    await addCard(t, pid, board.id, 'Checkout page');
    const { fg, pl } = await finalize(t, pid, board.id);
    expect(pl.plan.mode).toBe('add');
    expect(pl.plan.milestones).toContain('Payments');
    const after = await tasksOf(t, pid);
    expect(after.length).toBe(before.length + fg.createdTaskIds.length);
    for (const old of before) expect(after.find((x) => x.id === old.id)).toEqual(old);
    const ws = (await t.get('/api/workspace')).data;
    const project = ws.projects.find((p: { id: string }) => p.id === pid);
    expect(project.milestones).toContain('Payments');
    const feature = ws.blueprints.find((b: { sourceBoardId?: string }) => b.sourceBoardId === board.id);
    const mainBp = ws.blueprints.find((b: { sourceBoardId?: string }) => b.sourceBoardId === main);
    expect(feature.parentId).toBe(mainBp.id);
    expect(ws.contextDocs.filter((d: { projectId: string }) => d.projectId === pid)).toHaveLength(2);
  });

  it('finalizing the same canvas again changes only its own unstarted tasks and flags started ones', async () => {
    const t = await makeApp();
    const { pid, main } = await blankProject(t);
    await finalize(t, pid, main);
    const board = (await t.post(`/api/projects/${pid}/boards`, { name: 'Payments' })).data.board;
    await addCard(t, pid, board.id, 'Checkout page');
    await addCard(t, pid, board.id, 'Refunds');
    await finalize(t, pid, board.id);
    const mainTasks = (await tasksOf(t, pid)).filter((x) => x.sourceBoardId === main);
    const own = (await tasksOf(t, pid)).filter((x) => x.sourceBoardId === board.id);
    expect(own.length).toBeGreaterThanOrEqual(2);
    // Someone starts one task.
    const started = own[0];
    await t.put(`/api/collections/tasks/${started.id}`, { ...started, status: 'In progress' });
    await addCard(t, pid, board.id, 'Receipts by email');

    const { fg, pl } = await finalize(t, pid, board.id, (plan) => ({
      ...plan,
      // Drop one unstarted task and rename another.
      tasks: plan.tasks
        .filter((x: { existingId?: string }) => x.existingId !== own[1].id)
        .map((x: { existingId?: string; title: string }) => (x.existingId === own[2]?.id ? { ...x, title: `${x.title} v2` } : x)),
    }));
    expect(pl.plan.mode).toBe('update');
    const lockedRow = pl.plan.tasks.find((x: { existingId?: string }) => x.existingId === started.id);
    expect(lockedRow.locked).toBe(true);
    expect(fg.flagged).toContain(started.id);

    const after = await tasksOf(t, pid);
    expect(after.find((x) => x.id === started.id)).toMatchObject({ title: started.title, status: 'In progress' });
    expect(after.find((x) => x.id === own[1].id)).toBeUndefined();
    for (const m of mainTasks) expect(after.find((x) => x.id === m.id)).toEqual(m);
  });

  it('the summary matches what is written', async () => {
    const t = await makeApp();
    const { pid, main } = await blankProject(t);
    await finalize(t, pid, main);
    const board = (await t.post(`/api/projects/${pid}/boards`, { name: 'Payments' })).data.board;
    await addCard(t, pid, board.id, 'Checkout page');
    const ws = (await t.get('/api/workspace')).data;
    const project = ws.projects.find((p: { id: string }) => p.id === pid);
    const before = await tasksOf(t, pid);
    const q = await t.post(`/api/projects/${pid}/finalize/clarify`, { boardId: board.id });
    const answers = q.data.questions.map((x: { question: string; options: string[] }) => ({ question: x.question, answer: x.options[0] }));
    const br = await t.post(`/api/projects/${pid}/finalize/brief`, { boardId: board.id, answers });
    const pl = (await t.post(`/api/projects/${pid}/finalize/plan`, { boardId: board.id, brief: br.data.brief })).data;
    const predicted = planImpact(pl.plan, project, before as never, board.id);
    expect(pl.impact).toEqual(predicted);
    expect(impactLine(predicted)).toMatch(/^Adds \d+ tasks? and 1 milestone\. \d+ other tasks? untouched\.$/);
    const fg = (await t.post(`/api/projects/${pid}/finalize/forge`, { boardId: board.id, answers, brief: br.data.brief, plan: pl.plan })).data;
    await t.settle();
    const after = await tasksOf(t, pid);
    expect(fg.createdTaskIds.length).toBe(predicted.adds);
    expect(after.length).toBe(before.length + predicted.adds - predicted.removes);
    expect(predicted.untouched).toBe(before.length);
  });

  it('checks a plan for problems before it is created', async () => {
    const t = await makeApp();
    const { pid, main } = await blankProject(t);
    await finalize(t, pid, main);
    const existing = (await tasksOf(t, pid))[0];
    const board = (await t.post(`/api/projects/${pid}/boards`, { name: 'Payments' })).data.board;
    const plan = {
      mode: 'add',
      milestones: ['Payments'],
      tasks: [
        { key: 'a', title: existing.title, description: 'Same as before but again', checklist: ['x'], milestone: 'Payments' },
        { key: 'b', title: 'Pay', description: '', checklist: [], milestone: 'Payments' },
      ],
    };
    const res = await t.post(`/api/projects/${pid}/finalize/check`, { boardId: board.id, plan });
    expect(res.status).toBe(200);
    const text = res.data.issues.map((i: { text: string }) => i.text).join('\n');
    expect(text).toContain(existing.id);
    expect(res.data.issues.some((i: { taskKey?: string }) => i.taskKey === 'b')).toBe(true);
  });

  it('revising by chat without an AI account keeps the plan and says why', async () => {
    const t = await makeApp();
    const { pid, main } = await blankProject(t);
    const plan = { mode: 'setup', milestones: ['Foundation'], tasks: [{ key: 'a', title: 'Set up', description: 'Set up the app', checklist: ['x'], milestone: 'Foundation' }] };
    const res = await t.post(`/api/projects/${pid}/finalize/revise`, { boardId: main, plan, instruction: 'split auth out' });
    expect(res.status).toBe(200);
    expect(res.data.plan.tasks).toHaveLength(1);
    expect(res.data.reply).toMatch(/Connect an AI account/);
  });
});

describe('starting over is deliberate', () => {
  it('reset shows what goes and requires confirmation', async () => {
    const t = await makeApp();
    const { pid, main } = await blankProject(t);
    const { fg } = await finalize(t, pid, main);
    const preview = (await t.get(`/api/projects/${pid}/reset-plan`)).data;
    expect(preview.tasks).toHaveLength(fg.createdTaskIds.length);
    expect((await t.post(`/api/projects/${pid}/reset-plan`, {})).status).toBe(400);
    expect((await tasksOf(t, pid)).length).toBe(fg.createdTaskIds.length);
    const res = await t.post(`/api/projects/${pid}/reset-plan`, { confirm: true });
    expect(res.status).toBe(200);
    await t.settle();
    expect(await tasksOf(t, pid)).toHaveLength(0);
    const ws = (await t.get('/api/workspace')).data;
    expect(ws.projects.find((p: { id: string }) => p.id === pid).isOnboarding).toBe(true);
    expect(ws.boards.find((b: { id: string }) => b.id === main).finalizedAt).toBeUndefined();
  });
});
