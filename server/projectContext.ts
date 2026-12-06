import type { Member, Project } from '../src/types/strata';
import { members as membersTable, users as usersTable } from './db/schema';
import type { Store } from './db/store';
import { STRATA_ACTIONS_GUIDE } from './actions';

/** Plain-text project context every agent thread and generation reads before answering. */
export async function projectContext(store: Store, projectId: string, opts: { maxChars?: number; includeActions?: boolean } = {}): Promise<string> {
  const project = (await store.get('projects', projectId)) as Project | undefined;
  if (!project) return '';
  const [docs, bps, tasks, files, channels, nodes, roomMessages, rawMembers, rawUsers] = await Promise.all([
    store.all('contextDocs'),
    store.all('blueprints'),
    store.all('tasks'),
    store.all('files'),
    store.all('channels'),
    store.all('nodes'),
    store.all('roomMessages'),
    store.db.select().from(membersTable),
    store.db.select({ memberId: usersTable.memberId }).from(usersTable),
  ]);
  const realIds = rawUsers.length ? new Set(rawUsers.map((u) => u.memberId)) : null;
  const team = (rawMembers as Member[]).filter((m) => !realIds || realIds.has(m.id));

  const lines: string[] = [];
  lines.push(`You are an agent working inside Strata on the project "${project.name}".`);
  lines.push(`Project summary: ${project.summary}`);
  lines.push(`Milestones: ${project.milestones.join('; ')}`);
  lines.push('Write in sentence case. Do not use em dashes or exclamation marks.');
  if (team.length) {
    lines.push('\n## Team members');
    for (const m of team) {
      const lead = project.leadMemberId === m.id ? ', project lead' : '';
      lines.push(`- ${m.name} (${m.handle}, id: ${m.id}, role: ${m.role}${lead})`);
    }
  }
  const pDocs = docs.filter((d) => d.projectId === projectId);
  if (pDocs.length) {
    lines.push('\n## Context documents');
    for (const d of pDocs) {
      lines.push(`### ${d.id} ${d.title} (${d.section})`, d.summary);
      for (const b of d.blocks.slice(0, 8)) lines.push(`- ${b.heading}: ${b.body}`);
    }
  }
  const pBps = bps.filter((b) => b.projectId === projectId);
  if (pBps.length) {
    lines.push('\n## Blueprints');
    for (const b of pBps) lines.push(`- ${b.id} ${b.title} [${b.category}]: ${b.summary} Files: ${b.files.join(', ')}`);
  }
  const pTasks = tasks.filter((t) => t.projectId === projectId);
  if (pTasks.length) {
    lines.push('\n## Tasks');
    for (const t of pTasks.slice(0, 40)) {
      const done = t.checklist.filter((c) => c.done).length;
      const owner = team.find((m) => m.id === t.assigneeId)?.name;
      lines.push(`- ${t.id} [${t.status}] ${t.title} (${t.milestone}${owner ? `, assignee ${owner}` : ''}, checklist ${done}/${t.checklist.length}${t.branch ? `, branch ${t.branch}` : ''})`);
    }
  }
  const pNodes = nodes.filter((n) => n.projectId === projectId);
  if (pNodes.length) {
    lines.push('\n## Canvas cards');
    for (const n of pNodes.slice(0, 40)) {
      lines.push(`- ${n.id} [${n.kind}] "${n.title}" (pos ${n.x},${n.y}): ${n.note.slice(0, 1200)}`);
    }
  }
  const pRoom = roomMessages.filter((m) => m.projectId === projectId && m.status !== 'thinking');
  if (pRoom.length) {
    lines.push('\n## Canvas Room chat (earliest premise + recent messages)');
    // Always preserve the earliest 8 messages (where core premise/audience is established) + latest 40 messages.
    const selected =
      pRoom.length <= 48
        ? pRoom
        : [...pRoom.slice(0, 8), null, ...pRoom.slice(-40)];
    for (const m of selected) {
      if (!m) {
        lines.push('  ... (earlier middle messages omitted) ...');
        continue;
      }
      lines.push(`- ${m.senderName}${m.senderType === 'agent' ? ' (AI)' : ''}: ${m.text.slice(0, 800)}`);
    }
  }
  const pChannels = channels.filter((ch) => ch.projectId === projectId && ch.messages.length > 0);
  if (pChannels.length) {
    lines.push('\n## Team discussions (Humans)');
    for (const ch of pChannels.slice(0, 10)) {
      lines.push(`### #${ch.name}${ch.topic ? ` (${ch.topic})` : ''}`);
      for (const m of ch.messages.slice(-30)) {
        lines.push(`- ${m.senderName}${m.role === 'agent' ? ' (AI)' : ''}: ${m.text.slice(0, 600)}`);
      }
    }
  }
  const pFiles = files.filter((f) => f.projectId === projectId && f.kind !== 'folder');
  if (pFiles.length) {
    lines.push('\n## Files');
    for (const f of pFiles.slice(0, 40)) lines.push(`- ${f.name}${f.previewText ? `: ${f.previewText.slice(0, 160).replace(/\s+/g, ' ')}` : ''}`);
  }
  if (opts.includeActions !== false) {
    lines.push('\n' + STRATA_ACTIONS_GUIDE);
  }
  const text = lines.join('\n');
  const max = opts.maxChars ?? 48_000;
  return text.length > max ? `${text.slice(0, max)}\n[context truncated]` : text;
}

/** Pull the first JSON object or array out of a model answer. */
export function extractJson<T>(text: string): T | undefined {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidates = [fenced?.[1], text];
  for (const c of candidates) {
    if (!c) continue;
    const start = c.search(/[[{]/);
    if (start < 0) continue;
    const open = c[start];
    const close = open === '{' ? '}' : ']';
    const end = c.lastIndexOf(close);
    if (end <= start) continue;
    try {
      return JSON.parse(c.slice(start, end + 1)) as T;
    } catch {
      /* try next candidate */
    }
  }
  return undefined;
}
