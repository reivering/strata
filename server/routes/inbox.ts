import { Hono } from 'hono';
import { z } from 'zod';
import type { InboxPrefs, TaskComment, TaskItem } from '../../src/types/strata';
import { commit, type AppContext } from '../context';
import { upsert } from '../db/store';
import { actorId, closeItems, inboxItem, memberName, notify, ownerMemberId, prefsFor, recipientFor, teamAskBeforeResume } from '../inbox';
import { uid } from '../util';
import { aiAnswer, answerQuestion, resumeAgent } from './threads';

const author = z.object({ name: z.string().max(60).optional(), memberId: z.string().max(40).optional() }).default({});
const json = async (c: { req: { json: () => Promise<unknown> } }) => c.req.json().catch(() => null);

export function inboxRoutes(ctx: AppContext) {
  const app = new Hono();

  /**
   * Comment on a task. "agent" sends it to the agent (also any comment that mentions @agent),
   * "assignee" puts it in the assignee's Inbox. The choice is remembered on the task.
   */
  app.post('/tasks/:taskId/comments', async (c) => {
    const body = z
      .object({ text: z.string().min(1).max(8000), target: z.enum(['agent', 'assignee', 'none']).default('none'), author })
      .safeParse(await json(c));
    if (!body.success) return c.json({ error: 'Invalid comment' }, 400);
    const task = (await ctx.store.get('tasks', c.req.param('taskId'))) as TaskItem | undefined;
    if (!task) return c.json({ error: 'Task not found' }, 404);
    const me = await actorId(ctx, c, body.data.author.memberId);
    const origin = c.req.header('x-strata-client');
    const { text, target } = body.data;
    const comment: TaskComment = { id: uid('cm'), authorId: me, timestamp: 'Just now', body: text };
    const next: TaskItem = { ...task, comments: [...task.comments, comment], sendTarget: target };
    const changes = await commit(ctx, [upsert('tasks', next)], origin);
    let agent: string | undefined;
    if (target === 'agent' || /(^|\s)@agent\b/i.test(text)) {
      agent = await resumeAgent(ctx, { taskId: task.id, actorId: me, prompt: `${await memberName(ctx, me)} commented on ${task.id}: ${text}`, origin });
    }
    if (target === 'assignee' && task.assigneeId !== me) {
      changes.push(
        ...(await notify(ctx, [inboxItem({ projectId: task.projectId, recipientId: task.assigneeId, kind: 'note', title: `${await memberName(ctx, me)} commented on ${task.id}`, body: text, taskId: task.id })]))
      );
    }
    return c.json({ changes, agent });
  });

  /** Reviewer asks for changes: the note goes to the agent and the task moves back to In progress. */
  app.post('/tasks/:taskId/review', async (c) => {
    const body = z.object({ action: z.literal('request-changes'), note: z.string().min(1).max(8000), author }).safeParse(await json(c));
    if (!body.success) return c.json({ error: 'Write what should change' }, 400);
    const task = (await ctx.store.get('tasks', c.req.param('taskId'))) as TaskItem | undefined;
    if (!task) return c.json({ error: 'Task not found' }, 404);
    const me = await actorId(ctx, c, body.data.author.memberId);
    const reviewer = await recipientFor(ctx, task);
    if (me !== reviewer && me !== task.reviewerId && me !== (await ownerMemberId(ctx))) return c.json({ error: 'Only the reviewer or the owner can request changes' }, 403);
    const origin = c.req.header('x-strata-client');
    const name = await memberName(ctx, me);
    const comment: TaskComment = { id: uid('cm'), authorId: me, timestamp: 'Just now', body: `Requested changes: ${body.data.note}` };
    const changes = await commit(ctx, [upsert('tasks', { ...task, status: 'In progress', comments: [...task.comments, comment] })], origin);
    changes.push(...(await closeItems(ctx, (i) => i.kind === 'review' && i.taskId === task.id, me, origin)));
    if (task.assigneeId !== me) {
      changes.push(...(await notify(ctx, [inboxItem({ projectId: task.projectId, recipientId: task.assigneeId, kind: 'note', title: `${name} requested changes on ${task.id}`, body: body.data.note, taskId: task.id })])));
    }
    const agent = await resumeAgent(ctx, { taskId: task.id, actorId: me, prompt: `${name} reviewed your work on ${task.id} and requested changes:\n${body.data.note}\nMake these changes in the same worktree, run the tests and summarize.`, origin });
    return c.json({ changes, agent });
  });

  /** A held run: the assignee (or owner) approves it as is, edits it first, or drops it. */
  app.post('/tasks/:taskId/held', async (c) => {
    const body = z.object({ action: z.enum(['approve', 'discard']), prompt: z.string().max(8000).optional(), author }).safeParse(await json(c));
    if (!body.success) return c.json({ error: 'Invalid request' }, 400);
    const task = (await ctx.store.get('tasks', c.req.param('taskId'))) as TaskItem | undefined;
    if (!task?.heldRun) return c.json({ error: 'Nothing is waiting on this task' }, 404);
    const me = await actorId(ctx, c, body.data.author.memberId);
    if (me !== task.assigneeId && me !== (await ownerMemberId(ctx))) return c.json({ error: 'Only the assignee or the owner can run this' }, 403);
    const origin = c.req.header('x-strata-client');
    const prompt = body.data.prompt?.trim() || task.heldRun.prompt;
    const changes = await commit(ctx, [upsert('tasks', { ...task, heldRun: undefined })], origin);
    changes.push(...(await closeItems(ctx, (i) => i.kind === 'held' && i.taskId === task.id, me, origin)));
    if (body.data.action === 'discard') return c.json({ changes, agent: 'discarded' });
    const agent = await resumeAgent(ctx, { taskId: task.id, actorId: me, prompt, manual: true, origin });
    return c.json({ changes, agent });
  });

  /** "Let my AI answer" a question waiting on you. The answer is labelled as your AI's. */
  app.post('/inbox/:id/ai-answer', async (c) => {
    const item = (await ctx.store.get('inbox', c.req.param('id'))) as ReturnType<typeof inboxItem> | undefined;
    if (!item || item.kind !== 'question' || !item.threadId || !item.messageId) return c.json({ error: 'Question not found' }, 404);
    const body = z.object({ author }).safeParse((await json(c)) ?? {});
    const me = await actorId(ctx, c, body.success ? body.data.author.memberId : undefined);
    if (me !== item.recipientId && me !== (await ownerMemberId(ctx))) return c.json({ error: 'This question is waiting on someone else' }, 403);
    const thread = await ctx.store.get('threads', item.threadId);
    const q = thread?.messages.find((m) => m.id === item.messageId)?.question;
    if (!thread || !q) return c.json({ error: 'Question not found' }, 404);
    const answer = await aiAnswer(ctx, q, { runnerId: thread.runnerId, projectId: thread.projectId });
    if (!answer) return c.json({ error: 'The AI could not answer this one. Connect an AI account in Setup guide, or answer it yourself.' }, 422);
    const res = await answerQuestion(ctx, { threadId: thread.id, messageId: item.messageId, actorId: me, ...answer, byAi: true, origin: c.req.header('x-strata-client') });
    if (!res.ok) return c.json({ error: res.error }, res.status);
    return c.json({ changes: res.changes, resume: res.resume });
  });

  /** Every answer an AI gave on someone's behalf. */
  app.get('/inbox/ai-log', async (c) => {
    const me = await actorId(ctx, c);
    const owner = me === (await ownerMemberId(ctx));
    const items = (await ctx.store.all('inbox')).filter((i) => i.aiAnswer && (owner || i.recipientId === me));
    return c.json({ items });
  });

  app.get('/inbox/prefs', async (c) => {
    const me = await actorId(ctx, c);
    return c.json({ prefs: await prefsFor(ctx, me), team: { askBeforeResume: await teamAskBeforeResume(ctx) }, isOwner: me === (await ownerMemberId(ctx)) });
  });

  app.put('/inbox/prefs', async (c) => {
    const body = z
      .object({ askBeforeResume: z.enum(['team', 'always', 'never']).optional(), autoAnswer: z.object({ enabled: z.boolean(), rules: z.string().max(4000) }).optional() })
      .safeParse(await json(c));
    if (!body.success) return c.json({ error: 'Invalid preferences' }, 400);
    const me = await actorId(ctx, c);
    const prefs: InboxPrefs = { ...(await prefsFor(ctx, me)), ...body.data };
    await ctx.store.setSetting(`inboxPrefs:${me}`, prefs);
    return c.json({ prefs });
  });

  /** Team default for "Ask me before resuming". Owner only. */
  app.put('/inbox/team', async (c) => {
    const body = z.object({ askBeforeResume: z.boolean() }).safeParse(await json(c));
    if (!body.success) return c.json({ error: 'Invalid request' }, 400);
    if ((await actorId(ctx, c)) !== (await ownerMemberId(ctx))) return c.json({ error: 'Only the owner can change the team default' }, 403);
    await ctx.store.setSetting('inbox.askBeforeResume', body.data.askBeforeResume);
    return c.json({ team: body.data });
  });

  return app;
}
