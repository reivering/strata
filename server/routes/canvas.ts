import fs from 'node:fs';
import path from 'node:path';
import { Hono } from 'hono';
import { z } from 'zod';
import { RUNNERS } from '../../src/data/mockData';
import type { CanvasBoard, CanvasEdge, CanvasNode, CanvasRoomMessage, Change, DriveFileItem, Project } from '../../src/types/strata';
import { mimeFor } from '../app';
import { assetDir, generateArtifact } from '../canvas/generate';
import { background, commit, type AppContext } from '../context';
import { upsert } from '../db/store';
import { kindFor, previewFor, writeStoredFile } from '../files/storage';
import { mirrorAfterLocalChange } from '../integrations/mirror';
import { tidyCopy, uid } from '../util';
import { cardKind, inferIntent } from '../canvas/intent';
import { extractJson, projectContext } from '../projectContext';
import { actorId, allMembers, extractMentions, inboxItem, notify } from '../inbox';
import { tryDelegateReply } from './threads';

const modelIds = z.enum(['claude-opus', 'codex', 'gemini', 'fable']);
const generateSchema = z.object({
  boardId: z.string(),
  prompt: z.string().min(1).max(2000),
  /** Leave out to let Strata work it out from the words. */
  kind: z.enum(['note', 'wireframe', 'visual', 'file']).optional(),
  modelId: modelIds.default('claude-opus'),
  fileFormat: z.enum(['pdf', 'txt', 'md', 'csv', 'html']).optional(),
  authorName: z.string().max(60).default('Teammate'),
  /** Skip the echo of the prompt into Room chat when it was already posted there. */
  fromRoom: z.boolean().optional(),
});

const OPEN_SPOTS = [
  { x: 48, y: 376 },
  { x: 696, y: 72 },
  { x: 696, y: 386 },
  { x: 48, y: 80 },
  { x: 364, y: 72 },
];

export function openSpot(existing: CanvasNode[]) {
  for (const pos of OPEN_SPOTS) {
    if (!existing.some((n) => Math.abs(n.x - pos.x) < 230 && Math.abs(n.y - pos.y) < 190)) return pos;
  }
  return { x: 48 + (existing.length % 3) * 320, y: 90 + Math.floor(existing.length / 3) * 260 };
}

/** Create a generated card immediately (status "generating") and fill it in the background. */
export async function startGeneration(ctx: AppContext, projectId: string, raw: z.infer<typeof generateSchema>, origin?: string) {
  const input = { ...raw, ...(raw.kind ? { kind: raw.kind } : cardKind(raw.prompt)) } as z.infer<typeof generateSchema> & { kind: CanvasNode['kind'] };
  if (input.kind === 'file' && !input.fileFormat) input.fileFormat = 'pdf';
  const project = (await ctx.store.get('projects', projectId)) as Project | undefined;
  const board = (await ctx.store.get('boards', input.boardId)) as CanvasBoard | undefined;
  if (!project || !board || board.projectId !== projectId) throw Object.assign(new Error('Board not found'), { status: 404 });
  const nodes = (await ctx.store.all('nodes')).filter((n) => n.boardId === board.id);
  const runner = await ctx.runners.runner(input.modelId);
  const prompt = input.prompt.replace(/^@ai\s*/i, '').trim();
  const title = prompt.length > 42 ? `${prompt.slice(0, 42).trim()}...` : prompt;
  const spot = openSpot(nodes);
  const node: CanvasNode = {
    id: uid('gen'),
    projectId,
    boardId: board.id,
    title: title.charAt(0).toUpperCase() + title.slice(1),
    note: `${runner.name} is drafting "${prompt}"`,
    kind: input.kind,
    authorId: 'agent',
    generatedByModel: input.modelId,
    wireframeVariant: input.kind === 'wireframe' ? 'custom' : undefined,
    status: 'generating',
    x: spot.x,
    y: spot.y,
    votes: 1,
    milestone: project.milestones[Math.min(1, project.milestones.length - 1)] ?? '',
    comments: [],
  };
  const changes: Change[] = [upsert('nodes', node)];
  const anchor = nodes[nodes.length - 1];
  if (anchor) {
    const edge: CanvasEdge = { id: uid('ed'), projectId, boardId: board.id, from: anchor.id, to: node.id };
    changes.push(upsert('edges', edge));
  }
  if (!input.fromRoom) {
    const msg: CanvasRoomMessage = { id: uid('crm'), projectId, boardId: board.id, senderName: input.authorName, senderType: 'human', timestamp: 'Just now', text: prompt };
    changes.push(upsert('roomMessages', msg));
  }
  const out = await commit(ctx, changes, origin);

  background(ctx, 'Canvas generation', async () => {
    let done: CanvasNode;
    try {
      const art = await generateArtifact(ctx, { projectId, nodeId: node.id, prompt, kind: input.kind, format: input.fileFormat, modelId: input.modelId }, project.name);
      done = {
        ...node,
        note: input.kind === 'note' ? art.note : `Drafted by ${runner.name}: "${prompt}"`,
        status: 'ready',
        assetUrl: art.assetUrl,
        fileMeta: art.fileMeta,
      };
    } catch (e) {
      done = { ...node, status: 'error', note: `Generation failed: ${(e as Error).message.slice(0, 160)}` };
    }
    // Keep any moves or comments teammates made while the card was generating.
    const latest = (await ctx.store.get('nodes', node.id)) as CanvasNode | undefined;
    if (!latest) return;
    done = { ...done, x: latest.x, y: latest.y, votes: latest.votes, comments: latest.comments, milestone: latest.milestone };
    const reply: CanvasRoomMessage = {
      id: uid('crm'),
      projectId,
      boardId: board.id,
      senderName: runner.name,
      senderType: 'agent',
      modelId: input.modelId,
      timestamp: 'Just now',
      text:
        done.status === 'error'
          ? `Could not generate "${node.title}". ${done.note}`
          : input.kind === 'file'
            ? `Generated ${done.fileMeta?.filename} and placed it on the canvas. Click Save to Files to mirror it to cloud storage.`
            : `Generated a ${input.kind} card for "${node.title}" and linked it onto the canvas.`,
      createdNodeId: node.id,
    };
    await commit(ctx, [upsert('nodes', done), upsert('roomMessages', reply)]);
  });

  return { node, changes: out };
}

/**
 * The AI answers in Room chat. A "thinking" message goes out at once so everyone sees it working;
 * it never places a card itself, only suggests one for someone to add.
 */
export async function replyInRoom(ctx: AppContext, projectId: string, boardId: string, modelId: z.infer<typeof modelIds>, origin?: string) {
  const runner = await ctx.runners.runner(modelId);
  const pending: CanvasRoomMessage = {
    id: uid('crm'),
    projectId,
    boardId,
    senderName: runner.name,
    senderType: 'agent',
    modelId,
    timestamp: 'Just now',
    text: '',
    status: 'thinking',
  };
  const changes = await commit(ctx, [upsert('roomMessages', pending)], origin);
  background(ctx, 'Room chat reply', async () => {
    let done: CanvasRoomMessage;
    try {
      const all = await ctx.store.all('roomMessages');
      const history = all.filter((m) => m.boardId === boardId && m.id !== pending.id && m.status !== 'thinking').slice(-20);
      const cards = (await ctx.store.all('nodes')).filter((n) => n.boardId === boardId);
      const res = await ctx.runners.run({
        runnerId: modelId,
        system: await projectContext(ctx.store, projectId, { maxChars: 8_000 }),
        prompt: `You are in the team's Room chat beside a design canvas. Answer the latest message in the chat, briefly and plainly, like a helpful teammate. Do not make a card. If a card would genuinely help (for example the answer is worth keeping on the canvas), suggest one.\n\nCards on the canvas:\n${cards.map((n) => `- [${n.kind}] ${n.title}: ${n.note.slice(0, 160)}`).join('\n') || '- none yet'}\n\nChat so far:\n${history.map((m) => `${m.senderName}: ${m.text}${m.attachments?.length ? ` [Attached: ${m.attachments.map((a) => `${a.name} (${a.mimeType})`).join(', ')}]` : ''}`).join('\n')}\n\nReply with JSON only: {"reply":"your answer","card":{"kind":"note|wireframe|visual|file","title":"short","note":"one or two sentences"} or null}`,
        fallback: () =>
          JSON.stringify({ reply: 'I can answer once an AI account is connected. Open Setup guide in the sidebar to connect Claude, ChatGPT or Gemini.', card: null }),
      });
      const parsed = extractJson<{ reply?: string; card?: { kind?: string; title?: string; note?: string } | null }>(res.text);
      const text = tidyCopy(String(parsed?.reply ?? res.text ?? '')).slice(0, 4000) || 'I do not have an answer for that yet.';
      const card = parsed?.card && parsed.card.title ? parsed.card : undefined;
      const kinds = ['note', 'wireframe', 'visual', 'file'] as const;
      done = {
        ...pending,
        status: undefined,
        text,
        ...(card
          ? {
              suggestedCard: {
                kind: kinds.includes(card.kind as (typeof kinds)[number]) ? (card.kind as (typeof kinds)[number]) : 'note',
                title: tidyCopy(String(card.title)).slice(0, 80),
                note: tidyCopy(String(card.note ?? '')).slice(0, 400),
              },
            }
          : {}),
      };
    } catch (e) {
      done = { ...pending, status: 'error', text: `Could not answer: ${(e as Error).message.slice(0, 200)}` };
    }
    await commit(ctx, [upsert('roomMessages', done)]);
  });
  return { message: pending, changes };
}

export function canvasRoutes(ctx: AppContext) {
  const app = new Hono();

  app.post('/projects/:projectId/canvas/generate', async (c) => {
    const parsed = generateSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? 'Invalid request' }, 400);
    try {
      const projectId = c.req.param('projectId');
      const origin = c.req.header('x-strata-client');
      // A question gets an answer in Room chat, not a card, unless a card type was picked on purpose.
      if (!parsed.data.kind && inferIntent(parsed.data.prompt).action === 'answer') {
        const board = (await ctx.store.get('boards', parsed.data.boardId)) as CanvasBoard | undefined;
        if (!board || board.projectId !== projectId) return c.json({ error: 'Board not found' }, 404);
        const ask: CanvasRoomMessage = { id: uid('crm'), projectId, boardId: board.id, senderName: parsed.data.authorName, senderType: 'human', timestamp: 'Just now', text: parsed.data.prompt.replace(/^@ai\s*/i, '') };
        const changes = await commit(ctx, [upsert('roomMessages', ask)], origin);
        const r = await replyInRoom(ctx, projectId, board.id, parsed.data.modelId, origin);
        return c.json({ answered: true, changes: [...changes, ...r.changes] });
      }
      const res = await startGeneration(ctx, projectId, parsed.data, origin);
      return c.json(res);
    } catch (e) {
      return c.json({ error: (e as Error).message }, ((e as { status?: number }).status ?? 500) as 404);
    }
  });

  /** Room chat. The AI replies when asked (Ask AI, @ai/@claude/@codex/@gemini, or always in solo mode) and never places cards on its own. */
  app.post('/projects/:projectId/canvas/room', async (c) => {
    const attachmentSchema = z.object({
      id: z.string().max(80),
      name: z.string().max(240),
      mimeType: z.string().max(120),
      sizeLabel: z.string().max(40),
      url: z.string().max(500),
    });
    const body = z
      .object({
        boardId: z.string(),
        text: z.string().max(12_000).default(''),
        attachments: z.array(attachmentSchema).max(12).optional(),
        senderName: z.string().max(60).default('Teammate'),
        askAi: z.boolean().optional(),
        modelId: modelIds.optional(),
        /** Older clients. */
        askModel: modelIds.optional(),
      })
      .safeParse(await c.req.json().catch(() => null));
    if (!body.success || (!body.data.text.trim() && !body.data.attachments?.length)) return c.json({ error: 'Invalid message' }, 400);
    const projectId = c.req.param('projectId');
    const board = (await ctx.store.get('boards', body.data.boardId)) as CanvasBoard | undefined;
    if (!board || board.projectId !== projectId) return c.json({ error: 'Board not found' }, 404);
    const msg: CanvasRoomMessage = {
      id: uid('crm'),
      projectId,
      boardId: board.id,
      senderName: body.data.senderName,
      senderType: 'human',
      timestamp: 'Just now',
      text: body.data.text,
      ...(body.data.attachments?.length ? { attachments: body.data.attachments } : {}),
    };
    const origin = c.req.header('x-strata-client');
    const changes = await commit(ctx, [upsert('roomMessages', msg)], origin);
    const me = await actorId(ctx, c).catch(() => undefined);
    const roster = await allMembers(ctx);
    const mentioned = extractMentions(body.data.text, roster, me);
    if (mentioned.length) {
      changes.push(
        ...(await notify(
          ctx,
          mentioned.map((m) =>
            inboxItem({
              projectId,
              recipientId: m.id,
              kind: 'mention',
              title: `${body.data.senderName} tagged you in Canvas chat`,
              body: body.data.text,
              boardId: board.id,
              senderId: me,
              senderName: body.data.senderName,
            })
          )
        ))
      );
      for (const m of mentioned) {
        background(ctx, 'Delegate canvas reply', async () => {
          const reply = await tryDelegateReply(ctx, {
            recipientId: m.id,
            projectId,
            senderName: body.data.senderName,
            questionText: body.data.text,
            sourceLabel: `Canvas "${board.name}" room chat`,
          });
          if (!reply) return;
          const aiMsg: CanvasRoomMessage = {
            id: uid('crm'),
            projectId,
            boardId: board.id,
            senderName: `${m.name}'s AI`,
            senderType: 'agent',
            timestamp: 'Just now',
            text: reply.text,
          };
          await commit(ctx, [upsert('roomMessages', aiMsg)]);
          await notify(ctx, [
            inboxItem({
              projectId,
              recipientId: m.id,
              kind: 'note',
              title: `Your AI answered ${body.data.senderName} in Canvas chat`,
              body: reply.text,
              boardId: board.id,
              aiAnswer: true,
              aiMeta: {
                delegateModel: reply.delegateModel,
                matchedRule: reply.matchedRule,
                rationale: reply.rationale,
                questionPrompt: body.data.text,
              },
            }),
          ]);
        });
      }
    }
    const aiTag = body.data.text.match(/(?:^|\s)@(ai|claude|codex|gemini)\b/i)?.[1]?.toLowerCase();
    const taggedModel: z.infer<typeof modelIds> | undefined =
      aiTag === 'claude' ? 'claude-opus' : aiTag === 'codex' ? 'codex' : aiTag === 'gemini' ? 'gemini' : undefined;
    const wantsAi = body.data.askAi || !!body.data.askModel || !!aiTag;
    if (wantsAi) {
      const targetModel = taggedModel ?? body.data.modelId ?? body.data.askModel ?? 'claude-opus';
      const r = await replyInRoom(ctx, projectId, board.id, targetModel, origin);
      changes.push(...r.changes);
    }
    return c.json({ changes });
  });

  /** Add a card the AI suggested in Room chat. */
  app.post('/canvas/room/:messageId/add-card', async (c) => {
    const msg = (await ctx.store.get('roomMessages', c.req.param('messageId'))) as CanvasRoomMessage | undefined;
    if (!msg?.suggestedCard) return c.json({ error: 'No card to add' }, 404);
    const origin = c.req.header('x-strata-client');
    const { suggestedCard: card, ...plain } = msg;
    if (card.kind !== 'note') {
      const gen = await startGeneration(
        ctx,
        msg.projectId,
        { boardId: msg.boardId, prompt: `${card.title}. ${card.note}`, kind: card.kind, modelId: msg.modelId ?? 'claude-opus', authorName: 'Teammate', fromRoom: true },
        origin
      );
      const changes = await commit(ctx, [upsert('roomMessages', { ...plain, createdNodeId: gen.node.id })], origin);
      return c.json({ node: gen.node, changes: [...gen.changes, ...changes] });
    }
    const nodes = (await ctx.store.all('nodes')).filter((n) => n.boardId === msg.boardId);
    const project = (await ctx.store.get('projects', msg.projectId)) as Project;
    const spot = openSpot(nodes);
    const node: CanvasNode = {
      id: uid('nd'),
      projectId: msg.projectId,
      boardId: msg.boardId,
      title: card.title,
      note: card.note,
      kind: 'note',
      authorId: 'agent',
      generatedByModel: msg.modelId,
      x: spot.x,
      y: spot.y,
      votes: 0,
      milestone: project?.milestones[0] ?? '',
      comments: [],
    };
    const changes = await commit(ctx, [upsert('nodes', node), upsert('roomMessages', { ...plain, createdNodeId: node.id })], origin);
    return c.json({ node, changes });
  });

  /** Promote a generated card into Files (and the cloud mirror). */
  app.post('/canvas/nodes/:nodeId/save-to-files', async (c) => {
    const node = (await ctx.store.get('nodes', c.req.param('nodeId'))) as CanvasNode | undefined;
    if (!node?.fileMeta) return c.json({ error: 'This card has no file to save' }, 400);
    const project = (await ctx.store.get('projects', node.projectId)) as Project;
    const { updatedBy } = (await c.req.json().catch(() => ({}))) as { updatedBy?: string };
    const src = node.assetUrl ? path.join(assetDir(ctx.config.dataDir, node.projectId), decodeURIComponent(node.assetUrl.split('/').pop() ?? '')) : '';
    const data = src && fs.existsSync(src) ? fs.readFileSync(src) : Buffer.from(node.fileMeta.excerpt);
    const id = uid('fl');
    const storagePath = writeStoredFile(ctx.config.dataDir, node.projectId, id, node.fileMeta.filename, data);
    const mirrored = project.cloudMirror.provider !== 'none';
    const file: DriveFileItem = {
      id,
      projectId: node.projectId,
      parentId: null,
      name: node.fileMeta.filename,
      kind: kindFor(node.fileMeta.filename),
      sizeLabel: node.fileMeta.sizeLabel,
      updatedAt: 'Just now',
      updatedBy: (await ctx.runners.runner(node.generatedByModel ?? 'claude-opus')).name ?? updatedBy ?? 'Agent',
      syncState: mirrored ? 'syncing' : 'local',
      previewText: previewFor(node.fileMeta.filename, data) ?? `${node.title}\n\n${node.fileMeta.excerpt}`,
      size: data.length,
      mimeType: mimeFor(node.fileMeta.filename),
      storagePath,
      localModified: new Date().toISOString(),
    };
    const changes = await commit(
      ctx,
      [upsert('files', file), upsert('nodes', { ...node, fileMeta: { ...node.fileMeta, savedToFiles: true } })],
      c.req.header('x-strata-client')
    );
    if (mirrored) mirrorAfterLocalChange(ctx, node.projectId);
    return c.json({ changes, file });
  });

  app.get('/assets/:projectId/:file', (c) => {
    const dir = assetDir(ctx.config.dataDir, c.req.param('projectId'));
    const name = path.basename(c.req.param('file'));
    const abs = path.join(dir, name);
    if (!fs.existsSync(abs)) return c.notFound();
    const headers: Record<string, string> = { 'content-type': mimeFor(abs), 'cache-control': 'no-cache' };
    // Generated HTML and SVG run sandboxed: no scripts, no same-origin access.
    if (/\.(html|svg)$/i.test(name)) headers['content-security-policy'] = "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:";
    return new Response(fs.readFileSync(abs), { headers });
  });

  return app;
}
