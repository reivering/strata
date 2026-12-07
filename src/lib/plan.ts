/* Finalize plan rules shared by the browser and the server, so the summary always matches what is written. */
import type { CanvasBoard, CanvasNode, FinalizePlan, PlanImpact, PlanMode, PlanTask, Project, TaskItem } from '../types/strata';

/** Small stable string hash (FNV-1a), enough to notice edits. */
export function hash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

/** What a task looked like when Finalize wrote it. Assignee is included, so reassigning counts as a hand edit. */
export function taskFingerprint(t: Pick<TaskItem, 'title' | 'description' | 'checklist' | 'milestone' | 'assigneeId'>): string {
  return hash([t.title, t.description, t.milestone, t.assigneeId, ...t.checklist.map((c) => `${c.done ? 1 : 0}${c.text}`)].join('\u0001'));
}

/** Why Finalize must leave a task alone, or null when it may still change or remove it. */
export function lockReason(t: TaskItem): string | null {
  if (t.status !== 'Ready' && t.status !== 'Backlog') return `${t.status}`;
  if (t.branch || t.pr) return 'An agent has started it';
  if (t.comments.length) return 'Has comments';
  if (t.checklist.some((c) => c.done)) return 'Partly done';
  if (!t.generatedHash || t.generatedHash !== taskFingerprint(t)) return 'Edited by hand';
  return null;
}

/** Fingerprint of a canvas's cards: notes, sketches and files, not the chat around them. */
export function boardFingerprint(nodes: Pick<CanvasNode, 'id' | 'title' | 'note' | 'kind'>[]): string {
  return hash(
    [...nodes]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((n) => `${n.id}|${n.kind}|${n.title}|${n.note}`)
      .join('\n')
  );
}

export type BoardState = 'draft' | 'finalized' | 'changed';

export function boardState(board: CanvasBoard, nodes: CanvasNode[]): BoardState {
  if (!board.finalizedAt) return 'draft';
  const own = nodes.filter((n) => n.boardId === board.id);
  return board.finalizedHash === boardFingerprint(own) ? 'finalized' : 'changed';
}

/** The project's first finalize sets it up; after that a new canvas adds a feature and a finalized one updates. */
export function planMode(project: Project, board: CanvasBoard): PlanMode {
  if (project.isOnboarding) return 'setup';
  return board.finalizedAt ? 'update' : 'add';
}

const same = (a: PlanTask, t: TaskItem) =>
  a.title === t.title &&
  a.description === t.description &&
  a.milestone === t.milestone &&
  a.checklist.length === t.checklist.length &&
  a.checklist.every((c, i) => c === t.checklist[i].text);

/**
 * What creating this plan will do to the project. `boardId` is the canvas being finalized; tasks
 * that other canvases made, or that people added by hand, are always untouched.
 */
export function planImpact(plan: FinalizePlan, project: Project, projectTasks: TaskItem[], boardId: string, setupBoardIds: string[] = [boardId]): PlanImpact {
  const own = projectTasks.filter((t) => t.sourceBoardId && (plan.mode === 'setup' ? setupBoardIds.includes(t.sourceBoardId) : t.sourceBoardId === boardId));
  const inPlan = new Map(plan.tasks.filter((p) => p.existingId).map((p) => [p.existingId!, p]));
  let updates = 0;
  let removes = 0;
  let kept = 0;
  for (const t of own) {
    if (lockReason(t)) {
      kept++;
      continue;
    }
    const p = inPlan.get(t.id);
    if (!p) removes++;
    else if (!same(p, t)) updates++;
  }
  const usedMilestones = new Set(plan.tasks.map((t) => t.milestone));
  const known = plan.mode === 'setup' ? [] : project.milestones;
  return {
    adds: plan.tasks.filter((p) => !p.existingId).length,
    newMilestones: plan.milestones.filter((m) => !known.includes(m) && usedMilestones.has(m)).length,
    updates,
    removes,
    kept,
    untouched: projectTasks.length - own.length,
  };
}

const n = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/** One readable line, for example "Adds 6 tasks and 1 milestone. Updates 2 tasks from this canvas. 14 other tasks untouched." */
export function impactLine(i: PlanImpact): string {
  const parts: string[] = [];
  const add = [i.adds ? n(i.adds, 'task') : '', i.newMilestones ? n(i.newMilestones, 'milestone') : ''].filter(Boolean);
  if (add.length) parts.push(`Adds ${add.join(' and ')}.`);
  if (i.updates) parts.push(`Updates ${n(i.updates, 'task')} from this canvas.`);
  if (i.removes) parts.push(`Removes ${n(i.removes, 'unstarted task')} this canvas no longer needs.`);
  if (i.kept) parts.push(`Keeps ${n(i.kept, 'task')} people have started or edited.`);
  if (i.untouched) parts.push(`${n(i.untouched, 'other task')} untouched.`);
  return parts.join(' ') || 'No changes to your tasks.';
}
