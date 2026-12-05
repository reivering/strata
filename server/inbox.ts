/* Inbox: who an agent question goes to, notes for people, and the guardrails on resuming agents. */
import type { InboxItem, InboxPrefs, Member, TaskItem } from '../src/types/strata';
import { commit, type AppContext } from './context';
import { members } from './db/schema';
import { upsert } from './db/store';
import { uid } from './util';

/** Automatic resumes allowed in a row before a person must run the agent again. */
export const MAX_AUTO_RESUMES = 5;

export const DEFAULT_PREFS: InboxPrefs = { askBeforeResume: 'team', autoAnswer: { enabled: false, rules: '' } };

export async function allMembers(ctx: AppContext): Promise<Member[]> {
  return (await ctx.store.db.select().from(members)) as Member[];
}

/** The member who owns this workspace: the owner account, else the first Owner member. */
export async function ownerMemberId(ctx: AppContext): Promise<string> {
  const owner = await ctx.access.owner();
  if (owner?.memberId) return owner.memberId;
  const list = await allMembers(ctx);
  return (list.find((m) => /owner/i.test(m.role)) ?? list[0])?.id ?? 'owner';
}

/** Default recipient: an explicit member, else the task reviewer, else the owner. Solo sends everything to you. */
export async function recipientFor(ctx: AppContext, task: TaskItem | undefined, to?: string): Promise<string> {
  const owner = await ownerMemberId(ctx);
  if ((await ctx.access.mode()) === 'local') return owner;
  if (to && to !== 'owner') {
    const known = (await allMembers(ctx)).some((m) => m.id === to);
    if (known) return to;
  }
  if (to === 'owner') return owner;
  return task?.reviewerId ?? owner;
}

/** Only the reviewer, the assignee or the owner may answer for a task, or the person it was sent to. */
export async function mayAnswer(ctx: AppContext, actorId: string, task: TaskItem | undefined, recipientId?: string): Promise<boolean> {
  if (actorId === (await ownerMemberId(ctx))) return true;
  if (recipientId && actorId === recipientId) return true;
  return !!task && (actorId === task.reviewerId || actorId === task.assigneeId);
}

export async function prefsFor(ctx: AppContext, memberId: string): Promise<InboxPrefs> {
  const saved = await ctx.store.getSetting<Partial<InboxPrefs>>(`inboxPrefs:${memberId}`);
  return { ...DEFAULT_PREFS, ...saved, autoAnswer: { ...DEFAULT_PREFS.autoAnswer, ...saved?.autoAnswer } };
}

export async function teamAskBeforeResume(ctx: AppContext): Promise<boolean> {
  return (await ctx.store.getSetting<boolean>('inbox.askBeforeResume')) ?? false;
}

/** Task setting wins, then the assignee's own default, then the team default. Off unless someone turns it on. */
export async function shouldHold(ctx: AppContext, task: TaskItem): Promise<boolean> {
  if (typeof task.askBeforeResume === 'boolean') return task.askBeforeResume;
  const prefs = await prefsFor(ctx, task.assigneeId);
  if (prefs.askBeforeResume === 'always') return true;
  if (prefs.askBeforeResume === 'never') return false;
  return teamAskBeforeResume(ctx);
}

export function inboxItem(item: Omit<InboxItem, 'id' | 'createdAt'>): InboxItem {
  return { id: uid('ib'), createdAt: Date.now(), ...item };
}

export async function notify(ctx: AppContext, items: InboxItem[], origin?: string) {
  if (!items.length) return [];
  return commit(ctx, items.map((i) => upsert('inbox', i)), origin);
}

/** Close the open inbox items that match, recording who acted. */
export async function closeItems(ctx: AppContext, match: (i: InboxItem) => boolean, doneBy: string, origin?: string) {
  const open = (await ctx.store.all('inbox')).filter((i) => !i.doneAt && match(i));
  if (!open.length) return [];
  const now = Date.now();
  return commit(ctx, open.map((i) => upsert('inbox', { ...i, doneAt: now, readAt: i.readAt ?? now, doneBy })), origin);
}

/** One agent run per task at a time. */
const running = new Set<string>();
export const isRunning = (taskId: string) => running.has(taskId);
export function markRunning(taskId: string, on: boolean) {
  if (on) running.add(taskId);
  else running.delete(taskId);
}

export async function memberName(ctx: AppContext, id: string): Promise<string> {
  return (await allMembers(ctx)).find((m) => m.id === id)?.name ?? 'Someone';
}

/**
 * Who is acting. A signed-in person is always themselves; before the first account exists only this
 * computer can reach Strata, so the member it names (or the owner) is taken as is.
 */
export async function actorId(ctx: AppContext, c: { get: (k: never) => unknown }, claimed?: string): Promise<string> {
  const who = c.get('who' as never) as { user?: { memberId?: string } } | undefined;
  if (who?.user?.memberId) return who.user.memberId;
  return claimed ?? (await ownerMemberId(ctx));
}
