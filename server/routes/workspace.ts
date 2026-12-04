import { Hono } from 'hono';
import { z } from 'zod';
import type { CollectionName, WorkspaceSnapshot } from '../../src/types/strata';
import { members } from '../db/schema';
import { COLLECTIONS, del, isCollection, upsert } from '../db/store';
import { commit, type AppContext } from '../context';
import { refreshNativeConnectors } from './connectors';

const entitySchema = z.looseObject({ id: z.string().min(1).max(200) });

export function workspaceRoutes(ctx: AppContext) {
  const app = new Hono();

  app.get('/workspace', async (c) => {
    await refreshNativeConnectors(ctx).catch((e) => console.error('[strata] connector refresh', e));
    const snapshot: Partial<WorkspaceSnapshot> = {};
    for (const name of COLLECTIONS) {
      (snapshot as Record<CollectionName, unknown>)[name] = await ctx.store.all(name);
    }
    snapshot.members = (await ctx.store.db.select().from(members)) as WorkspaceSnapshot['members'];
    snapshot.runners = await ctx.runners.runners();
    snapshot.onboardingComplete = !!(await ctx.store.getSetting<boolean>('onboardingComplete'));
    return c.json(snapshot as WorkspaceSnapshot);
  });

  app.get('/runners', async (c) => c.json(await ctx.runners.runners()));

  /** Providers with their models, live from each provider when a key is set. */
  app.get('/models', async (c) => c.json({ providers: await ctx.runners.catalog() }));

  /** Pick the model a provider uses. Any id the provider accepts works, so new models need no update. */
  app.put('/models', async (c) => {
    const body = z
      .object({ runnerId: z.enum(['claude-opus', 'codex', 'gemini']), model: z.string().trim().min(1).max(120).regex(/^[\w.:/-]+$/) })
      .safeParse(await c.req.json().catch(() => ({})));
    if (!body.success) return c.json({ error: 'Pick a provider and a model id' }, 400);
    const prefs = (await ctx.store.getSetting<Record<string, string>>('modelPrefs')) ?? {};
    await ctx.store.setSetting('modelPrefs', { ...prefs, [body.data.runnerId]: body.data.model });
    return c.json({ runners: await ctx.runners.runners() });
  });

  /** Generic upsert used for simple edits (moving cards, checklists, comments, statuses). */
  app.put('/collections/:collection/:id', async (c) => {
    const name = c.req.param('collection');
    if (!isCollection(name)) return c.json({ error: 'Unknown collection' }, 404);
    const parsed = entitySchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success || parsed.data.id !== c.req.param('id')) return c.json({ error: 'Invalid entity' }, 400);
    const changes = await commit(ctx, [upsert(name, parsed.data)], c.req.header('x-strata-client'));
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
