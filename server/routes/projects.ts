import { Hono } from 'hono';
import { z } from 'zod';
import type { AgentThread, CanvasBoard, Project } from '../../src/types/strata';
import { brief, clarify, forge, loadBoard } from '../canvas/finalize';
import { background, commit, type AppContext } from '../context';
import { upsert } from '../db/store';
import { compilePlan } from '../floorplan/compiler';
import { uid } from '../util';

const modelId = z.enum(['claude-opus', 'codex', 'gemini', 'fable']).default('claude-opus');
const answers = z.array(z.object({ question: z.string().max(300), answer: z.string().max(500) })).max(8).default([]);

const fail = (e: unknown) => ({ error: (e as Error).message, status: ((e as { status?: number }).status ?? 500) as 404 | 500 });

export function projectRoutes(ctx: AppContext) {
  const app = new Hono();

  /** A blank project with one canvas and an agent thread, ready for Finalize design. */
  app.post('/projects', async (c) => {
    const body = z.object({ name: z.string().trim().min(1).max(80) }).safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'Name the project' }, 400);
    const slug = body.data.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'project';
    const project: Project = {
      id: uid(slug),
      name: body.data.name,
      summary: '',
      floorplanSlug: '',
      milestones: ['Milestone 1: Foundations', 'Milestone 2: Core features', 'Milestone 3: Launch'],
      isOnboarding: true,
      cloudMirror: { provider: 'none', folderName: '', folderUrl: '', twoWayEnabled: false, lastSynced: 'Never' },
    };
    const board: CanvasBoard = { id: uid('brd'), projectId: project.id, name: 'Main canvas', scope: 'initial' };
    const thread: AgentThread = { id: uid('th'), projectId: project.id, title: 'Project chat', runnerId: 'claude-opus', status: 'idle', updatedAt: 'Just now', messages: [] };
    const changes = await commit(ctx, [upsert('projects', project), upsert('boards', board), upsert('threads', thread)], c.req.header('x-strata-client'));
    return c.json({ project, board, thread, changes });
  });

  app.post('/projects/:projectId/boards', async (c) => {
    const { name } = (await c.req.json().catch(() => ({}))) as { name?: string };
    const projectId = c.req.param('projectId');
    if (!name?.trim()) return c.json({ error: 'Name the canvas' }, 400);
    if (!(await ctx.store.get('projects', projectId))) return c.json({ error: 'Project not found' }, 404);
    const board: CanvasBoard = { id: uid('brd'), projectId, name: name.trim().slice(0, 80), scope: 'feature' };
    const changes = await commit(ctx, [upsert('boards', board)], c.req.header('x-strata-client'));
    return c.json({ board, changes });
  });

  /** Step 1: the frontier model reads every card, file and Room chat message and asks questions. */
  app.post('/projects/:projectId/finalize/clarify', async (c) => {
    const body = z.object({ boardId: z.string(), modelId }).safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'Invalid request' }, 400);
    try {
      const b = await loadBoard(ctx, c.req.param('projectId'), body.data.boardId);
      return c.json({ questions: await clarify(ctx, b, body.data.modelId), isFeatureExpansion: b.isFeature });
    } catch (e) {
      const f = fail(e);
      return c.json({ error: f.error }, f.status);
    }
  });

  /** Step 2: plain-English brief (or feature delta brief) for explicit confirmation. */
  app.post('/projects/:projectId/finalize/brief', async (c) => {
    const body = z
      .object({ boardId: z.string(), modelId, projectName: z.string().max(80).default(''), answers })
      .safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'Invalid request' }, 400);
    try {
      const b = await loadBoard(ctx, c.req.param('projectId'), body.data.boardId);
      const name = body.data.projectName.trim() || b.project.name;
      return c.json({ brief: await brief(ctx, b, body.data.modelId, name, body.data.answers) });
    } catch (e) {
      const f = fail(e);
      return c.json({ error: f.error }, f.status);
    }
  });

  /** Step 3: Context docs, a Floorplan Blueprint and milestone-grouped Tasks. */
  app.post('/projects/:projectId/finalize/forge', async (c) => {
    const body = z
      .object({
        boardId: z.string(),
        modelId,
        projectName: z.string().max(80).default(''),
        answers,
        brief: z.object({ title: z.string(), summary: z.string().max(4000), scope: z.array(z.object({ title: z.string(), note: z.string() })) }),
        author: z.string().max(60).default('Teammate'),
        assigneeId: z.string().max(40).default('jaime'),
      })
      .safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'Invalid request' }, 400);
    try {
      const b = await loadBoard(ctx, c.req.param('projectId'), body.data.boardId);
      const res = await forge(ctx, b, {
        modelId: body.data.modelId,
        name: body.data.projectName,
        brief: body.data.brief,
        answers: body.data.answers,
        author: body.data.author,
        assigneeId: body.data.assigneeId,
      });
      const changes = await commit(ctx, res.changes, c.req.header('x-strata-client'));
      if (res.floorplan) {
        const fp = res.floorplan;
        background(ctx, 'Floorplan compile', async () => {
          const out = await compilePlan({ root: ctx.config.root, dataDir: ctx.config.dataDir, slug: fp.slug, plan: fp.plan, architecture: fp.architecture });
          if (!out.ok || !out.url) {
            ctx.hub.notice(`Floorplan compile failed: ${out.error ?? 'unknown error'}`.slice(0, 200));
            return;
          }
          const latest = (await ctx.store.get('projects', b.project.id)) as Project;
          await commit(ctx, [upsert('projects', { ...latest, floorplanSlug: out.slug, floorplanUrl: out.url })]);
        });
      }
      return c.json({ changes, createdTaskIds: res.createdTaskIds });
    } catch (e) {
      const f = fail(e);
      return c.json({ error: f.error }, f.status);
    }
  });

  return app;
}
