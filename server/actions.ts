/*
 * Universal Strata Workspace Action protocol.
 * Any AI running anywhere in Strata (Canvas prompt bar, Room chat, Card comments, Humans chat,
 * Agents threads) can emit fenced ```strata-action JSON blocks to perform real workspace actions
 * just like a human: create/regenerate/link/delete Canvas cards, save assets to Files,
 * create/update Tasks, propose Context updates, or post to Humans channels.
 */
import fs from 'node:fs';
import path from 'node:path';
import type {
  AgentModelId,
  CanvasBoard,
  CanvasEdge,
  CanvasNode,
  CanvasNodeKind,
  Change,
  ContextDoc,
  DriveFileItem,
  GeneratedFileFormat,
  HumanChannel,
  Project,
  TaskItem,
  TaskStatus,
} from '../src/types/strata';
import { mimeFor } from './app';
import { assetDir, generateArtifact } from './canvas/generate';
import { commit, type AppContext } from './context';
import { del, upsert } from './db/store';
import { kindFor, previewFor, writeStoredFile } from './files/storage';
import { allMembers, ownerMemberId } from './inbox';
import { mirrorAfterLocalChange } from './integrations/mirror';
import { isoDate, sizeLabel, slugify, tidyCopy, uid } from './util';

export const STRATA_ACTIONS_GUIDE = `
## Strata workspace actions
Your text reply is posted directly in Strata (never try to open Chrome or a browser to post or edit in Strata).
Whenever the user asks you to actually create, edit, regenerate, link, delete, or save anything in Strata (cards, images/visuals, wireframes, files, tasks, context docs, or team channels), ALWAYS include one or more fenced \`\`\`strata-action JSON blocks in your reply — do NOT just describe what you would do! Strata strips the blocks and executes them immediately.

Supported actions:
- Create a Canvas card (and optionally link it to an existing card):
  \`\`\`strata-action
  {"action":"create_card","kind":"note|wireframe|visual|file","title":"Short title","prompt":"Detailed prompt for the card or artwork","fileFormat":"pdf|md|txt|csv|html","linkToTitle":"Optional existing card title"}
  \`\`\`
- Update or regenerate an existing Canvas card (use regeneratePrompt to actually redraw a visual/wireframe/file in place!):
  \`\`\`strata-action
  {"action":"update_card","nodeId":"nd-or-gen-id","title":"Optional new title","note":"Optional new note","regeneratePrompt":"Detailed instructions to regenerate the card visual/wireframe/file","linkToTitle":"Optional existing card title"}
  \`\`\`
- Save a Canvas card (visual, wireframe, file, or note) into the project's Files tab:
  \`\`\`strata-action
  {"action":"save_card_to_files","nodeId":"nd-or-gen-id","filename":"Optional filename"}
  \`\`\`
- Delete a Canvas card:
  \`\`\`strata-action
  {"action":"delete_card","nodeId":"nd-or-gen-id"}
  \`\`\`
- Create a Task on the Tasks board:
  \`\`\`strata-action
  {"action":"create_task","title":"Task title","description":"Details","milestone":"Optional milestone","status":"Backlog|Ready|In progress","assignee":"Optional teammate name or @handle"}
  \`\`\`
- Update an existing Task:
  \`\`\`strata-action
  {"action":"update_task","taskId":"T-101","title":"Optional","description":"Optional","status":"Backlog|Ready|In progress|In review|Done","milestone":"Optional","assignee":"Optional teammate name or @handle"}
  \`\`\`
- Propose a tracked Context update:
  \`\`\`strata-action
  {"action":"propose_context","docId":"Optional CTX id","title":"Optional doc title","afterText":"Updated spec text","reason":"Why"}
  \`\`\`
- Post a message to a Humans channel:
  \`\`\`strata-action
  {"action":"post_channel","channelName":"general","text":"Message text"}
  \`\`\`
`.trim();

export interface RawStrataAction {
  action: string;
  [key: string]: unknown;
}

const ACTION_FENCE = /```strata-action\s*([\s\S]*?)```/gi;

/** Extract all ```strata-action JSON blocks from an AI reply and return the clean visible text + parsed actions. */
export function extractStrataActions(raw: string): { cleanText: string; actions: RawStrataAction[] } {
  const actions: RawStrataAction[] = [];
  const cleanText = raw
    .replace(ACTION_FENCE, (_match, body: string) => {
      const trimmed = body.trim();
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            if (item && typeof item === 'object' && typeof item.action === 'string') actions.push(item as RawStrataAction);
          }
        } else if (parsed && typeof parsed === 'object' && typeof parsed.action === 'string') {
          actions.push(parsed as RawStrataAction);
        }
      } catch {
        // Ignore malformed action blocks
      }
      return '';
    })
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return { cleanText, actions };
}

const OPEN_SPOTS = [
  { x: 48, y: 376 },
  { x: 696, y: 72 },
  { x: 696, y: 386 },
  { x: 48, y: 80 },
  { x: 364, y: 72 },
];

function openSpot(existing: CanvasNode[]) {
  for (const pos of OPEN_SPOTS) {
    if (!existing.some((n) => Math.abs(n.x - pos.x) < 230 && Math.abs(n.y - pos.y) < 190)) return pos;
  }
  return { x: 48 + (existing.length % 3) * 320, y: 90 + Math.floor(existing.length / 3) * 260 };
}

function findNodeMatch(nodes: CanvasNode[], idOrTitle: unknown): CanvasNode | undefined {
  if (typeof idOrTitle !== 'string' || !idOrTitle.trim()) return undefined;
  const q = idOrTitle.trim().toLowerCase();
  return (
    nodes.find((n) => n.id.toLowerCase() === q) ??
    nodes.find((n) => n.title.toLowerCase() === q) ??
    nodes.find((n) => n.title.toLowerCase().includes(q) || q.includes(n.title.toLowerCase()))
  );
}

export interface ExecuteContext {
  projectId: string;
  boardId?: string;
  defaultNodeId?: string;
  modelId: AgentModelId;
  accountId?: string;
  actorName: string;
  actorId?: string;
  origin?: string;
}

export interface ExecutedSummary {
  summaries: string[];
  changes: Change[];
}

/** Execute parsed ```strata-action blocks against the project's live store and broadcast changes. */
export async function executeStrataActions(
  ctx: AppContext,
  actions: RawStrataAction[],
  exec: ExecuteContext
): Promise<ExecutedSummary> {
  if (!actions.length) return { summaries: [], changes: [] };
  const project = (await ctx.store.get('projects', exec.projectId)) as Project | undefined;
  if (!project) return { summaries: [], changes: [] };

  const allBoards = (await ctx.store.all('boards')).filter((b) => b.projectId === exec.projectId);
  const board = (exec.boardId ? allBoards.find((b) => b.id === exec.boardId) : undefined) ?? allBoards[0];
  const roster = await allMembers(ctx);
  const fallbackOwner = exec.actorId ?? (await ownerMemberId(ctx));
  const resolveMember = (who: unknown): string => {
    if (typeof who !== 'string' || !who.trim()) return fallbackOwner;
    const q = who.trim().replace(/^@/, '').toLowerCase();
    const hit = roster.find(
      (m) => m.id.toLowerCase() === q || m.handle.replace(/^@/, '').toLowerCase() === q || m.name.toLowerCase().includes(q)
    );
    return hit?.id ?? fallbackOwner;
  };

  const summaries: string[] = [];
  const allChanges: Change[] = [];

  for (const act of actions.slice(0, 6)) {
    try {
      if (act.action === 'create_card' && board) {
        const kinds: CanvasNodeKind[] = ['note', 'wireframe', 'visual', 'file'];
        const kind: CanvasNodeKind = kinds.includes(act.kind as CanvasNodeKind) ? (act.kind as CanvasNodeKind) : 'note';
        const prompt = String(act.prompt || act.note || act.title || '').trim();
        if (!prompt) continue;
        const title = tidyCopy(String(act.title || prompt.slice(0, 48))).slice(0, 80);
        const formats: GeneratedFileFormat[] = ['pdf', 'txt', 'md', 'csv', 'html'];
        const format = kind === 'file' && formats.includes(act.fileFormat as GeneratedFileFormat) ? (act.fileFormat as GeneratedFileFormat) : kind === 'file' ? 'pdf' : undefined;

        const boardNodes = (await ctx.store.all('nodes')).filter((n) => n.boardId === board.id);
        const nodeId = uid('gen');
        const art = await generateArtifact(
          ctx,
          { projectId: exec.projectId, nodeId, prompt, kind, format, modelId: exec.modelId, accountId: exec.accountId },
          project.name
        );
        const runner = await ctx.runners.runner(exec.modelId);
        const spot = openSpot(boardNodes);
        const node: CanvasNode = {
          id: nodeId,
          projectId: exec.projectId,
          boardId: board.id,
          title,
          note: kind === 'note' ? art.note : `Drafted by ${runner.name}: "${prompt.slice(0, 220)}"`,
          kind,
          authorId: 'agent',
          generatedByModel: exec.modelId,
          wireframeVariant: kind === 'wireframe' ? 'custom' : undefined,
          status: 'ready',
          assetUrl: art.assetUrl,
          fileMeta: art.fileMeta,
          x: spot.x,
          y: spot.y,
          votes: 1,
          milestone: project.milestones[0] ?? '',
          comments: [],
        };
        const out: Change[] = [upsert('nodes', node)];
        const linkTarget = findNodeMatch(boardNodes, act.linkToNodeId ?? act.linkToTitle) ?? boardNodes[boardNodes.length - 1];
        if (linkTarget) {
          const edge: CanvasEdge = { id: uid('ed'), projectId: exec.projectId, boardId: board.id, from: linkTarget.id, to: node.id };
          out.push(upsert('edges', edge));
        }
        allChanges.push(...(await commit(ctx, out, exec.origin)));
        summaries.push(`Created ${kind} card "${title}" on Canvas${linkTarget ? ` (linked to "${linkTarget.title}")` : ''}`);
      } else if (act.action === 'update_card') {
        const boardNodes = (await ctx.store.all('nodes')).filter((n) => n.projectId === exec.projectId);
        const target = findNodeMatch(boardNodes, act.nodeId ?? exec.defaultNodeId ?? act.title);
        if (!target) continue;
        let updated: CanvasNode = {
          ...target,
          ...(typeof act.title === 'string' && act.title.trim() ? { title: tidyCopy(act.title).slice(0, 80) } : {}),
          ...(typeof act.note === 'string' && act.note.trim() ? { note: tidyCopy(act.note).slice(0, 1600) } : {}),
        };
        const regenPrompt = typeof act.regeneratePrompt === 'string' ? act.regeneratePrompt.trim() : '';
        if (regenPrompt) {
          const runner = await ctx.runners.runner(exec.modelId);
          const art = await generateArtifact(
            ctx,
            {
              projectId: exec.projectId,
              nodeId: `${target.id}-${Date.now().toString(36)}`,
              prompt: regenPrompt,
              kind: target.kind,
              format: target.fileMeta?.format,
              modelId: exec.modelId,
              accountId: exec.accountId,
            },
            project.name
          );
          updated = {
            ...updated,
            status: 'ready',
            generatedByModel: exec.modelId,
            assetUrl: art.assetUrl ?? updated.assetUrl,
            fileMeta: art.fileMeta ?? updated.fileMeta,
            note: target.kind === 'note' ? art.note : `Updated by ${runner.name}: "${regenPrompt.slice(0, 220)}"`,
          };
        }
        const out: Change[] = [upsert('nodes', updated)];
        if (act.linkToNodeId || act.linkToTitle) {
          const other = findNodeMatch(boardNodes, act.linkToNodeId ?? act.linkToTitle);
          if (other && other.id !== target.id) {
            out.push(upsert('edges', { id: uid('ed'), projectId: exec.projectId, boardId: target.boardId, from: other.id, to: target.id }));
          }
        }
        allChanges.push(...(await commit(ctx, out, exec.origin)));
        summaries.push(regenPrompt ? `Regenerated ${target.kind} on "${updated.title}"` : `Updated card "${updated.title}"`);
      } else if (act.action === 'save_card_to_files') {
        const allNodes = (await ctx.store.all('nodes')).filter((n) => n.projectId === exec.projectId);
        const node = findNodeMatch(allNodes, act.nodeId ?? exec.defaultNodeId ?? act.title);
        if (!node) continue;
        let data: Buffer;
        let filename = typeof act.filename === 'string' && act.filename.trim() ? act.filename.trim() : '';
        if (node.assetUrl) {
          const src = path.join(assetDir(ctx.config.dataDir, node.projectId), decodeURIComponent(node.assetUrl.split('/').pop() ?? ''));
          if (fs.existsSync(src)) {
            data = fs.readFileSync(src);
            if (!filename) filename = node.fileMeta?.filename || path.basename(src);
          } else {
            data = Buffer.from(node.fileMeta?.excerpt || `${node.title}\n\n${node.note}`, 'utf8');
            if (!filename) filename = node.fileMeta?.filename || `${slugify(node.title, 40)}.md`;
          }
        } else {
          data = Buffer.from(`# ${node.title}\n\n${node.note}\n`, 'utf8');
          if (!filename) filename = `${slugify(node.title, 40)}.md`;
        }
        const id = uid('fl');
        const storagePath = writeStoredFile(ctx.config.dataDir, node.projectId, id, filename, data);
        const mirrored = project.cloudMirror.provider !== 'none';
        const file: DriveFileItem = {
          id,
          projectId: node.projectId,
          parentId: null,
          name: filename,
          kind: kindFor(filename),
          sizeLabel: sizeLabel(data.length),
          updatedAt: 'Just now',
          updatedBy: exec.actorName,
          syncState: mirrored ? 'syncing' : 'local',
          previewText: previewFor(filename, data) ?? `${node.title}\n\n${node.note}`,
          size: data.length,
          mimeType: mimeFor(filename),
          storagePath,
          localModified: new Date().toISOString(),
        };
        const out: Change[] = [upsert('files', file)];
        if (node.fileMeta) out.push(upsert('nodes', { ...node, fileMeta: { ...node.fileMeta, savedToFiles: true } }));
        allChanges.push(...(await commit(ctx, out, exec.origin)));
        if (mirrored) mirrorAfterLocalChange(ctx, node.projectId);
        summaries.push(`Saved "${filename}" to Files`);
      } else if (act.action === 'delete_card') {
        const allNodes = (await ctx.store.all('nodes')).filter((n) => n.projectId === exec.projectId);
        const node = findNodeMatch(allNodes, act.nodeId ?? exec.defaultNodeId ?? act.title);
        if (!node) continue;
        const edges = (await ctx.store.all('edges')).filter((e) => e.from === node.id || e.to === node.id);
        allChanges.push(...(await commit(ctx, [del('nodes', node.id), ...edges.map((e) => del('edges', e.id))], exec.origin)));
        summaries.push(`Deleted card "${node.title}"`);
      } else if (act.action === 'create_task') {
        const title = tidyCopy(String(act.title ?? '')).slice(0, 120);
        if (!title) continue;
        const allTasks = await ctx.store.all('tasks');
        const maxN = allTasks.reduce((m, t) => Math.max(m, Number(t.id.match(/^T-(\d+)$/)?.[1] ?? 0)), 100);
        const statuses: TaskStatus[] = ['Backlog', 'Ready', 'In progress', 'In review', 'Done'];
        const status: TaskStatus = statuses.includes(act.status as TaskStatus) ? (act.status as TaskStatus) : 'Ready';
        const task: TaskItem = {
          id: `T-${maxN + 1}`,
          projectId: exec.projectId,
          title,
          milestone: (typeof act.milestone === 'string' && act.milestone.trim()) || project.milestones[0] || 'Backlog',
          status,
          assigneeId: resolveMember(act.assignee),
          dueDate: isoDate(7),
          description: tidyCopy(String(act.description ?? '')).slice(0, 2000),
          checklist: [],
          comments: [],
          startWeek: 1,
          durationWeeks: 2,
        };
        allChanges.push(...(await commit(ctx, [upsert('tasks', task)], exec.origin)));
        summaries.push(`Created task ${task.id}: "${task.title}"`);
      } else if (act.action === 'update_task') {
        const allTasks = (await ctx.store.all('tasks')).filter((t) => t.projectId === exec.projectId);
        const q = String(act.taskId ?? act.title ?? '').trim().toLowerCase();
        const task = allTasks.find((t) => t.id.toLowerCase() === q) ?? allTasks.find((t) => t.title.toLowerCase().includes(q));
        if (!task) continue;
        const statuses: TaskStatus[] = ['Backlog', 'Ready', 'In progress', 'In review', 'Done'];
        const updated: TaskItem = {
          ...task,
          ...(typeof act.title === 'string' && act.title.trim() ? { title: tidyCopy(act.title).slice(0, 120) } : {}),
          ...(typeof act.description === 'string' && act.description.trim() ? { description: tidyCopy(act.description).slice(0, 2000) } : {}),
          ...(statuses.includes(act.status as TaskStatus) ? { status: act.status as TaskStatus } : {}),
          ...(typeof act.milestone === 'string' && act.milestone.trim() ? { milestone: act.milestone.trim() } : {}),
          ...(typeof act.assignee === 'string' && act.assignee.trim() ? { assigneeId: resolveMember(act.assignee) } : {}),
        };
        allChanges.push(...(await commit(ctx, [upsert('tasks', updated)], exec.origin)));
        summaries.push(`Updated task ${updated.id} (${updated.status})`);
      } else if (act.action === 'propose_context') {
        const afterText = String(act.afterText ?? act.text ?? '').trim();
        if (!afterText) continue;
        const docs = (await ctx.store.all('contextDocs')).filter((d) => d.projectId === exec.projectId);
        let doc = (typeof act.docId === 'string' ? docs.find((d) => d.id === act.docId) : undefined) ?? docs[0];
        if (!doc) {
          doc = {
            id: `CTX-${uid('doc').slice(0, 8)}`,
            projectId: exec.projectId,
            section: 'Product Overview',
            title: tidyCopy(String(act.title ?? `${project.name} Notes`)).slice(0, 80),
            updatedAt: 'Just now',
            updatedBy: exec.actorName,
            summary: afterText.slice(0, 200),
            blocks: [{ heading: 'Update', body: afterText }],
            suggestions: [],
            comments: [],
          };
        } else {
          doc = {
            ...doc,
            updatedAt: 'Just now',
            suggestions: [
              {
                id: uid('sug'),
                author: exec.actorName,
                createdAt: 'Just now',
                beforeText: '',
                afterText,
                reason: tidyCopy(String(act.reason ?? 'Proposed by AI')).slice(0, 160),
                status: 'pending',
              },
              ...doc.suggestions,
            ],
          };
        }
        allChanges.push(...(await commit(ctx, [upsert('contextDocs', doc)], exec.origin)));
        summaries.push(`Proposed Context update on "${doc.title}"`);
      } else if (act.action === 'post_channel') {
        const text = String(act.text ?? '').trim();
        if (!text) continue;
        const channels = (await ctx.store.all('channels')).filter((ch) => ch.projectId === exec.projectId);
        const q = String(act.channelName ?? 'general').replace(/^#/, '').toLowerCase();
        const ch = channels.find((c) => c.name.toLowerCase() === q) ?? channels[0];
        if (!ch) continue;
        const updated: HumanChannel = {
          ...ch,
          updatedAt: 'Just now',
          messages: [
            ...ch.messages,
            { id: uid('hm'), role: 'agent', senderName: exec.actorName, runnerId: exec.modelId, timestamp: 'Just now', text },
          ],
        };
        allChanges.push(...(await commit(ctx, [upsert('channels', updated)], exec.origin)));
        summaries.push(`Posted update in #${ch.name}`);
      }
    } catch {
      // Keep running remaining actions even if one fails
    }
  }

  return { summaries, changes: allChanges };
}
