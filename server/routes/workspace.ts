import { Hono } from 'hono';
import { z } from 'zod';
import type { CollectionName, ReasoningEffort, TaskItem, WorkspaceSnapshot } from '../../src/types/strata';
import { members, users } from '../db/schema';
import { COLLECTIONS, del, isCollection, upsert } from '../db/store';
import { commit, type AppContext } from '../context';
import { claimTaskIdForPut, reserveTaskIds } from '../taskIds';
import { refreshNativeConnectors } from './connectors';

const entitySchema = z.looseObject({ id: z.string().min(1).max(200) });
const reasoningEnum = z.enum(['low', 'medium', 'high', 'max']);

export function workspaceRoutes(ctx: AppContext) {
  const app = new Hono();

  app.get('/workspace', async (c) => {
    await refreshNativeConnectors(ctx).catch((e) => console.error('[strata] connector refresh', e));
    const snapshot: Partial<WorkspaceSnapshot> = {};
    for (const name of COLLECTIONS) {
      (snapshot as Record<CollectionName, unknown>)[name] = await ctx.store.all(name);
    }
    const allMembers = (await ctx.store.db.select().from(members)) as WorkspaceSnapshot['members'];
    const realUsers = await ctx.store.db.select({ memberId: users.memberId }).from(users);
    if (realUsers.length > 0) {
      const realIds = new Set(realUsers.map((u) => u.memberId));
      snapshot.members = allMembers.filter((m) => realIds.has(m.id));
    } else {
      snapshot.members = allMembers;
    }
    snapshot.runners = await ctx.runners.runners();
    snapshot.onboardingComplete = !!(await ctx.store.getSetting<boolean>('onboardingComplete'));
    return c.json(snapshot as WorkspaceSnapshot);
  });

  app.get('/runners', async (c) => c.json(await ctx.runners.runners()));

  /** Providers with their models, live from each provider when a key is set. */
  app.get('/models', async (c) => c.json({ providers: await ctx.runners.catalog() }));

  /** Pick the model and/or reasoning effort a provider uses. */
  app.put('/models', async (c) => {
    const body = z
      .object({
        runnerId: z.enum(['claude-opus', 'codex', 'gemini']),
        model: z.string().trim().min(1).max(120).regex(/^[\w.:/-]+$/).optional(),
        reasoning: reasoningEnum.optional(),
      })
      .refine((d) => !!d.model || !!d.reasoning, { message: 'Pick a model or reasoning level' })
      .safeParse(await c.req.json().catch(() => ({})));
    if (!body.success) return c.json({ error: 'Pick a provider and a model or reasoning level' }, 400);
    if (body.data.model) {
      const prefs = (await ctx.store.getSetting<Record<string, string>>('modelPrefs')) ?? {};
      await ctx.store.setSetting('modelPrefs', { ...prefs, [body.data.runnerId]: body.data.model });
    }
    if (body.data.reasoning) {
      const rPrefs = (await ctx.store.getSetting<Record<string, ReasoningEffort>>('reasoningPrefs')) ?? {};
      await ctx.store.setSetting('reasoningPrefs', { ...rPrefs, [body.data.runnerId]: body.data.reasoning });
    }
    return c.json({ runners: await ctx.runners.runners(), providers: await ctx.runners.catalog() });
  });

  /** Create a task with a server-allocated unique ID so concurrent creations never collide. */
  app.post('/tasks', async (c) => {
    const body = z
      .object({
        projectId: z.string().min(1),
        title: z.string().trim().min(1).max(200),
        milestone: z.string().max(120).default(''),
        status: z.enum(['Backlog', 'Ready', 'In progress', 'In review', 'Done']).default('Ready'),
        assigneeId: z.string().min(1).max(120),
        dueDate: z.string().max(40).optional(),
        description: z.string().max(8000).default('Created on the Tasks board.'),
        startWeek: z.number().int().min(1).max(52).default(3),
        durationWeeks: z.number().int().min(1).max(52).default(2),
      })
      .safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'Invalid task' }, 400);
    if (!(await ctx.store.get('projects', body.data.projectId))) return c.json({ error: 'Project not found' }, 404);
    const { ids, release } = await reserveTaskIds(ctx, 1);
    try {
      const task: TaskItem = {
        id: ids[0],
        projectId: body.data.projectId,
        title: body.data.title,
        milestone: body.data.milestone,
        status: body.data.status,
        assigneeId: body.data.assigneeId as TaskItem['assigneeId'],
        ...(body.data.dueDate ? { dueDate: body.data.dueDate } : {}),
        description: body.data.description,
        checklist: [],
        comments: [],
        startWeek: body.data.startWeek,
        durationWeeks: body.data.durationWeeks,
      };
      const changes = await commit(ctx, [upsert('tasks', task)], c.req.header('x-strata-client'));
      return c.json({ task, changes });
    } finally {
      release();
    }
  });

  /** Fields controlled by dedicated server endpoints that generic client upserts must never overwrite. */
  const CLIENT_IMMUTABLE: Partial<Record<string, string[]>> = {
    threads: ['worktreePath'],
    files: ['storagePath'],
    projects: ['repoPath', 'repoManaged', 'previewCommand', 'cloudMirror'],
  };

  /** Generic upsert used for simple edits (moving cards, checklists, comments, statuses). */
  app.put('/collections/:collection/:id', async (c) => {
    const name = c.req.param('collection');
    if (!isCollection(name)) return c.json({ error: 'Unknown collection' }, 404);
    const parsed = entitySchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success || parsed.data.id !== c.req.param('id')) return c.json({ error: 'Invalid entity' }, 400);
    if (name === 'tasks') {
      const claim = await claimTaskIdForPut(ctx, parsed.data.id, c.req.header('x-strata-create') === '1', parsed.data.projectId);
      if (!claim.ok) return c.json({ error: claim.error }, 409);
    }
    const sanitized: Record<string, unknown> = { ...parsed.data };
    const protectedKeys = CLIENT_IMMUTABLE[name];
    if (protectedKeys?.length) {
      const existing = (await ctx.store.get(name, parsed.data.id)) as Record<string, unknown> | undefined;
      for (const k of protectedKeys) {
        if (existing && k in existing) sanitized[k] = existing[k];
        else delete sanitized[k];
      }
    }
    const changes = await commit(ctx, [upsert(name, sanitized as typeof parsed.data)], c.req.header('x-strata-client'));
    return c.json({ changes });
  });

  app.delete('/collections/:collection/:id', async (c) => {
    const name = c.req.param('collection');
    if (!isCollection(name)) return c.json({ error: 'Unknown collection' }, 404);
    const changes = await commit(ctx, [del(name, c.req.param('id'))], c.req.header('x-strata-client'));
    return c.json({ changes });
  });

  return app;
}
