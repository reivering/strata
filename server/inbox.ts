/* Inbox: who an agent question goes to, mentions, delegate boundaries, and resume guardrails. */
import type { AutoApproveCategory, EscalateCategory, InboxItem, InboxPrefs, Member, Project, TaskItem } from '../src/types/strata';
import { commit, type AppContext } from './context';
import { members, users } from './db/schema';
import { upsert } from './db/store';
import { uid } from './util';

/** Automatic resumes allowed in a row before a person must run the agent again. */
export const MAX_AUTO_RESUMES = 5;

export const AUTO_APPROVE_DESCRIPTIONS: Record<AutoApproveCategory, string> = {
  naming: 'Naming, variable/file conventions, and code style',
  tests: 'Test structure, fixtures, and verification helpers',
  'ui-polish': 'Minor UI copy, spacing, and visual tweaks matching existing patterns',
  docs: 'Documentation, comments, and README updates',
  tooling: 'Non-breaking scripts, lint rules, and dev tooling',
};

export const ESCALATE_DESCRIPTIONS: Record<EscalateCategory, string> = {
  schema: 'Database schema, migrations, or data-loss risks',
  'auth-security': 'Authentication, permissions, secrets, or security boundaries',
  'api-breaking': 'Breaking API contracts or public interface changes',
  billing: 'Billing, payments, pricing, or paid external service costs',
  scope: 'Product scope changes, new major features, or milestone cuts',
};

export const DEFAULT_PREFS: InboxPrefs = {
  askBeforeResume: 'team',
  autoAnswer: {
    enabled: false,
    rules: '',
    delegateRunnerId: 'claude-opus',
    delegateReasoning: 'medium',
    autoApprove: [],
    escalate: ['schema', 'auth-security', 'api-breaking', 'billing', 'scope'],
    handleTeammateQuestions: true,
  },
};

export async function allMembers(ctx: AppContext): Promise<Member[]> {
  const list = (await ctx.store.db.select().from(members)) as Member[];
  const realUsers = await ctx.store.db.select({ memberId: users.memberId }).from(users);
  if (realUsers.length > 0) {
    const ids = new Set(realUsers.map((u) => u.memberId));
    return list.filter((m) => ids.has(m.id));
  }
  return list;
}

/** Extract mentioned members from `@handle` or `@firstname` tokens in text. */
export function extractMentions(text: string, roster: Member[], excludeId?: string): Member[] {
  const found = new Map<string, Member>();
  const matches = text.matchAll(/(?:^|[\s(])@([a-z0-9_-]{2,40})\b/gi);
  for (const m of matches) {
    const token = m[1].toLowerCase();
    if (['ai', 'agent', 'claude', 'codex', 'gemini', 'opus', 'sonnet', 'haiku'].includes(token)) continue;
    const hit = roster.find(
      (person) =>
        person.id !== excludeId &&
        (person.handle.toLowerCase().replace(/^@/, '') === token ||
          person.name.toLowerCase().split(/\s+/)[0]?.replace(/[^a-z0-9]/g, '') === token ||
          person.id.toLowerCase() === token)
    );
    if (hit) found.set(hit.id, hit);
  }
  return [...found.values()];
}

/** Build the structured policy prompt telling a person's AI delegate what it may auto-approve vs. escalate. */
export function buildBoundaryPrompt(prefs: InboxPrefs['autoAnswer']): string {
  const parts: string[] = [];
  if (prefs.autoApprove?.length) {
    parts.push('Routine areas you MAY auto-approve and brief the user about later:');
    for (const c of prefs.autoApprove) parts.push(`- ${AUTO_APPROVE_DESCRIPTIONS[c]}`);
  }
  if (prefs.escalate?.length) {
    parts.push('Major decision boundaries you MUST NEVER auto-approve (always return {"answer":false} so the human approves manually):');
    for (const c of prefs.escalate) parts.push(`- ${ESCALATE_DESCRIPTIONS[c]}`);
  }
  if (prefs.rules.trim()) {
    parts.push(`Custom rules from this person:\n${prefs.rules.trim()}`);
  }
  return parts.join('\n');
}

export function hasAutoAnswerPolicy(prefs: InboxPrefs['autoAnswer']): boolean {
  return !!prefs.enabled && (!!prefs.rules.trim() || (prefs.autoApprove?.length ?? 0) > 0);
}

/** The member who owns this workspace: the owner account, else the first Owner member. */
export async function ownerMemberId(ctx: AppContext): Promise<string> {
  const owner = await ctx.access.owner();
  if (owner?.memberId) return owner.memberId;
  const list = await allMembers(ctx);
  return (list.find((m) => /owner/i.test(m.role)) ?? list[0])?.id ?? 'owner';
}

/** Appointed Project Lead/Head for a project, else workspace owner. */
export async function projectLeadId(ctx: AppContext, projectId?: string): Promise<string> {
  if (projectId) {
    const project = (await ctx.store.get('projects', projectId)) as Project | undefined;
    if (project?.leadMemberId) {
      const known = (await allMembers(ctx)).some((m) => m.id === project.leadMemberId);
      if (known) return project.leadMemberId;
    }
  }
  return ownerMemberId(ctx);
}

/** Default recipient: an explicit member, else the task reviewer, else the project lead, else the owner. Solo sends everything to you. */
export async function recipientFor(ctx: AppContext, task: TaskItem | undefined, to?: string): Promise<string> {
  const owner = await ownerMemberId(ctx);
  if ((await ctx.access.mode()) === 'local') return owner;
  if (to && to !== 'owner' && to !== 'lead') {
    const roster = await allMembers(ctx);
    const needle = to.toLowerCase().replace(/^@/, '');
    const hit = roster.find(
      (m) => m.id === to || m.handle.toLowerCase().replace(/^@/, '') === needle || m.name.toLowerCase() === needle
    );
    if (hit) return hit.id;
  }
  if (to === 'owner') return owner;
  if (to === 'lead') return projectLeadId(ctx, task?.projectId);
  return task?.reviewerId ?? (await projectLeadId(ctx, task?.projectId));
}

/** Only the reviewer, the assignee, the project lead, or the owner may answer for a task, or the person it was sent to. */
export async function mayAnswer(ctx: AppContext, actorId: string, task: TaskItem | undefined, recipientId?: string): Promise<boolean> {
  if (actorId === (await ownerMemberId(ctx))) return true;
  if (task && actorId === (await projectLeadId(ctx, task.projectId))) return true;
  if (recipientId && actorId === recipientId) return true;
  return !!task && (actorId === task.reviewerId || actorId === task.assigneeId);
}

export async function prefsFor(ctx: AppContext, memberId: string): Promise<InboxPrefs> {
  const saved = await ctx.store.getSetting<Partial<InboxPrefs>>(`inboxPrefs:${memberId}`);
  return {
    ...DEFAULT_PREFS,
    ...saved,
    autoAnswer: {
      ...DEFAULT_PREFS.autoAnswer,
      ...saved?.autoAnswer,
    },
  };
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
