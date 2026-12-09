import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { insideWorktree } from '../server/routes/surfaces';
import { executeStrataActions } from '../server/actions';
import { sanitizePlan } from '../server/canvas/finalize';
import type { FinalizePlan, PlanTask } from '../src/types/strata';
import { upsert } from '../server/db/store';
import { applyOps, diff } from '../src/lib/history';
import { fitView } from '../src/lib/keybinds';
import { makeApp } from './helpers';

describe('surfaces file guard', () => {
  const root = path.resolve('/tmp/wt');
  it('allows files inside the worktree', () => {
    expect(insideWorktree(root, 'src/app.ts')).toBe(path.join(root, 'src/app.ts'));
  });
  it('rejects escapes, the root itself and .git (case-insensitive)', () => {
    for (const bad of ['../etc/passwd', '/etc/passwd', '', '.', '.git/config', '.GIT/config', 'sub/.git/HEAD', 'a/../../x']) {
      expect(insideWorktree(root, bad)).toBeNull();
    }
  });
});

describe('surfaces & security regressions', () => {
  it('blocks symlink escapes in /files/content while serving normal files', async () => {
    const { ctx, get, dir } = await makeApp();
    const wt = path.join(dir, 'wt-sym');
    const outside = path.join(dir, 'secret.txt');
    fs.mkdirSync(wt, { recursive: true });
    fs.writeFileSync(path.join(wt, 'ok.txt'), 'hello');
    fs.writeFileSync(outside, 'top-secret');
    fs.symlinkSync(outside, path.join(wt, 'escape.txt'));

    const thread = (await ctx.store.all('threads'))[0];
    await ctx.store.save('threads', { ...thread, worktreePath: wt });

    const ok = await get(`/api/threads/${thread.id}/files/content?path=ok.txt`);
    expect(ok.status).toBe(200);
    expect(ok.data.content).toBe('hello');

    const bad = await get(`/api/threads/${thread.id}/files/content?path=escape.txt`);
    expect(bad.status).toBe(404);
  });

  it('prevents generic PUT /collections from overwriting server-controlled fields, while allowing server clears', async () => {
    const { ctx, put } = await makeApp();
    const thread = (await ctx.store.all('threads'))[0];
    await ctx.store.save('threads', { ...thread, worktreePath: '/real/wt' });

    const res = await put(`/api/collections/threads/${thread.id}`, { ...thread, title: 'Renamed', worktreePath: '/evil/path' });
    expect(res.status).toBe(200);
    const saved = await ctx.store.get('threads', thread.id);
    expect(saved?.title).toBe('Renamed');
    expect(saved?.worktreePath).toBe('/real/wt');

    // Internal server clear must actually clear worktreePath in SQLite
    await ctx.store.apply([upsert('threads', { ...saved!, worktreePath: undefined })]);
    const cleared = await ctx.store.get('threads', thread.id);
    expect(cleared?.worktreePath).toBeUndefined();
  });

  it('allows agents to tick task checklist items via update_task checkItems', async () => {
    const { ctx } = await makeApp();
    const task = (await ctx.store.all('tasks')).find((t) => t.checklist.length >= 2);
    expect(task).toBeDefined();
    const first = task!.checklist[0];
    const second = task!.checklist[1];
    const res = await executeStrataActions(
      ctx,
      [
        {
          action: 'update_task',
          taskId: task!.id,
          checkItems: [first.id, second.text.slice(0, 10)],
        },
      ],
      { projectId: task!.projectId, actorName: 'Claude', modelId: 'claude-opus' }
    );
    expect(res.changes.length).toBeGreaterThan(0);
    const updated = await ctx.store.get('tasks', task!.id);
    expect(updated?.checklist[0].done).toBe(true);
    expect(updated?.checklist[1].done).toBe(true);
  });

  it('deduplicates locked tasks in sanitizePlan even when the model omits existingId', () => {
    const locked: PlanTask[] = [
      { key: 'T-101', existingId: 'T-101', title: 'Build auth flow', description: 'Already started', checklist: [], milestone: 'Core', locked: true },
    ];
    const base: FinalizePlan = { mode: 'update', milestones: ['Core'], tasks: [] };
    const plan = sanitizePlan(
      {
        milestones: ['Core'],
        tasks: [
          { title: 'Build auth flow', description: 'Duplicate without id', milestone: 'Core', checklist: [] },
          { title: 'Add settings page', description: 'Net new', milestone: 'Core', checklist: [] },
        ],
      },
      base,
      locked
    );
    expect(plan.tasks.filter((t) => t.title.toLowerCase() === 'build auth flow')).toHaveLength(1);
    expect(plan.tasks.some((t) => t.title === 'Add settings page')).toBe(true);
  });

  it('removes newly added fields when undoing canvas history ops and guards fitView against zero size', () => {
    type Node = { id: string; title: string; tag?: string };
    const before: Node[] = [{ id: 'n1', title: 'A' }];
    const after: Node[] = [{ id: 'n1', title: 'A', tag: 'new' }];
    const ops = diff(before, after);
    const undone = applyOps(after, ops, 'undo');
    expect('tag' in undone[0]).toBe(false);

    const view = fitView([{ x: 10, y: 10, w: 0, h: 0 }], 800, 600);
    expect(Number.isFinite(view.zoom)).toBe(true);
    expect(Number.isFinite(view.x)).toBe(true);
    expect(Number.isFinite(view.y)).toBe(true);
  });
});
