/* 3-step Frontier Model Finalize: clarifying questions -> project brief -> milestones for Tasks. */
import type {
  AgentModelId,
  BlueprintDoc,
  CanvasBoard,
  CanvasNode,
  CanvasRoomMessage,
  Change,
  ClarifyQuestion,
  ContextDoc,
  FinalizeBrief,
  Project,
  TaskItem,
} from '../../src/types/strata';
import { upsert, del } from '../db/store';
import type { AppContext } from '../context';
import type { Architecture, PlanFile } from '../floorplan/compiler';
import { extractJson, projectContext } from '../projectContext';
import { isoDate, slugify, tidyCopy } from '../util';

export interface BoardSnapshot {
  project: Project;
  board: CanvasBoard;
  nodes: CanvasNode[];
  messages: CanvasRoomMessage[];
  isFeature: boolean;
}

export async function loadBoard(ctx: AppContext, projectId: string, boardId: string): Promise<BoardSnapshot> {
  const project = (await ctx.store.get('projects', projectId)) as Project | undefined;
  const board = (await ctx.store.get('boards', boardId)) as CanvasBoard | undefined;
  if (!project || !board || board.projectId !== projectId) throw Object.assign(new Error('Board not found'), { status: 404 });
  const nodes = (await ctx.store.all('nodes')).filter((n) => n.boardId === boardId);
  const messages = (await ctx.store.all('roomMessages')).filter((m) => m.boardId === boardId);
  return { project, board, nodes, messages, isFeature: board.scope === 'feature' && !project.isOnboarding };
}

function boardDigest(b: BoardSnapshot): string {
  const lines = [`Canvas board "${b.board.name}" (${b.isFeature ? 'feature expansion of a shipped project' : 'new project'}).`, '', 'Cards:'];
  for (const n of b.nodes) {
    lines.push(`- [${n.kind}] ${n.title}: ${n.note}${n.fileMeta ? ` (file ${n.fileMeta.filename}: ${n.fileMeta.excerpt})` : ''} votes ${n.votes}, milestone ${n.milestone}`);
    for (const c of n.comments) lines.push(`  - ${c.authorName}: ${c.text}`);
  }
  if (b.messages.length) {
    lines.push('', 'Room chat:');
    for (const m of b.messages.slice(-30)) lines.push(`- ${m.senderName}: ${m.text}`);
  }
  return lines.join('\n');
}

const DEFAULT_QUESTIONS: ClarifyQuestion[] = [
  {
    id: 'q-sync',
    question: 'How should teammates stay synced while editing together?',
    options: ['Live multi-user sync via WebSockets with conflict-free edits', 'Async branch snapshots merged on save'],
  },
  {
    id: 'q-conflict',
    question: 'When an agent spots a spec conflict, how should it respond?',
    options: ['Flag conflicts as inline suggestions for teammates to approve', 'Pause the task and ask in the Agents thread before continuing'],
  },
];

function featureQuestions(b: BoardSnapshot): ClarifyQuestion[] {
  const first = b.nodes[0]?.title ?? b.board.name;
  return [
    {
      id: 'q-integrate',
      question: `Should "${b.board.name}" reuse the existing data model or add its own tables?`,
      options: ['Extend the existing data model and Blueprints', 'Add a separate module with its own storage'],
    },
    {
      id: 'q-first',
      question: `Which part should agents build first?`,
      options: [`Start with ${first}`, 'Start with the riskiest technical spike'],
    },
  ];
}

const sanitizeQuestions = (qs: unknown): ClarifyQuestion[] | undefined => {
  if (!Array.isArray(qs)) return undefined;
  const out = qs
    .filter((q): q is { question: string; options: unknown[] } => !!q && typeof q.question === 'string' && Array.isArray(q.options))
    .slice(0, 4)
    .map((q, i) => ({
      id: `q-${i + 1}`,
      question: tidyCopy(q.question).slice(0, 200),
      options: q.options.filter((o): o is string => typeof o === 'string').slice(0, 3).map((o) => tidyCopy(o).slice(0, 160)),
    }))
    .filter((q) => q.options.length >= 2);
  return out.length ? out : undefined;
};

export async function clarify(ctx: AppContext, b: BoardSnapshot, modelId: AgentModelId): Promise<ClarifyQuestion[]> {
  const fallback = b.isFeature ? featureQuestions(b) : DEFAULT_QUESTIONS;
  if (!b.nodes.length) return fallback;
  const res = await ctx.runners.run({
    runnerId: modelId,
    system: await projectContext(ctx.store, b.project.id, { maxChars: 10_000 }),
    prompt: `${boardDigest(b)}\n\nRead every card, file and chat message above. Ask the two or three most important clarifying questions the team must answer before a project brief can be written. Each question needs two or three short answer options. Reply with JSON only: {"questions":[{"question":"...","options":["...","..."]}]}`,
    fallback: () => JSON.stringify({ questions: fallback }),
  });
  return sanitizeQuestions(extractJson<{ questions?: unknown }>(res.text)?.questions) ?? fallback;
}

function fallbackBrief(b: BoardSnapshot, name: string, answers: { question: string; answer: string }[]): FinalizeBrief {
  const titles = b.nodes.map((n) => n.title.toLowerCase());
  const summary = b.isFeature
    ? `New section "${b.board.name}" extends ${b.project.name} with ${titles.join(', ') || 'the ideas on this canvas'}. It integrates with existing Context and Blueprints while appending new milestone tasks.`
    : `${name} brings ${titles.slice(0, 4).join(', ') || 'the ideas on this canvas'} into one shared workspace.${answers
        .map((a) => ` ${a.question.replace(/\?$/, '')}: ${a.answer.toLowerCase()}.`)
        .join('')}`;
  return {
    title: b.isFeature ? `${b.project.name}: ${b.board.name}` : name,
    summary: tidyCopy(summary),
    scope: b.nodes.map((n) => ({ title: n.title, note: n.note })),
  };
}

export async function brief(
  ctx: AppContext,
  b: BoardSnapshot,
  modelId: AgentModelId,
  name: string,
  answers: { question: string; answer: string }[]
): Promise<FinalizeBrief> {
  const fb = fallbackBrief(b, name, answers);
  const res = await ctx.runners.run({
    runnerId: modelId,
    system: await projectContext(ctx.store, b.project.id, { maxChars: 10_000 }),
    prompt: `${boardDigest(b)}\n\nConfirmed answers:\n${answers.map((a) => `- ${a.question} ${a.answer}`).join('\n')}\n\nWrite a clear plain-English ${b.isFeature ? 'feature delta brief' : 'project brief'} for "${fb.title}". Reply with JSON only: {"summary":"three to five sentences","scope":[{"title":"short","note":"one sentence"}]}`,
    fallback: () => JSON.stringify(fb),
  });
  const parsed = extractJson<{ summary?: string; scope?: { title?: string; note?: string }[] }>(res.text);
  if (!parsed?.summary) return fb;
  const scope = Array.isArray(parsed.scope)
    ? parsed.scope.filter((s) => s?.title).map((s) => ({ title: tidyCopy(String(s.title)).slice(0, 80), note: tidyCopy(String(s.note ?? '')).slice(0, 240) }))
    : [];
  return { title: fb.title, summary: tidyCopy(parsed.summary).slice(0, 1200), scope: scope.length ? scope : fb.scope };
}

async function nextNumber(ctx: AppContext, collection: 'tasks' | 'contextDocs' | 'blueprints', prefix: string): Promise<() => string> {
  const items = await ctx.store.all(collection);
  let n = items.reduce((max, it) => {
    const m = it.id.match(new RegExp(`^${prefix}-(\\d+)$`));
    return m ? Math.max(max, Number(m[1])) : max;
  }, 100);
  return () => `${prefix}-${++n}`;
}

interface DraftTask {
  title: string;
  milestone: string;
  description: string;
  checklist: string[];
}

async function draftTasks(ctx: AppContext, b: BoardSnapshot, modelId: AgentModelId, br: FinalizeBrief): Promise<DraftTask[]> {
  const milestones = b.project.milestones;
  const fallback: DraftTask[] = (br.scope.length ? br.scope : b.nodes.map((n) => ({ title: n.title, note: n.note }))).map((s, idx) => {
    const node = b.nodes.find((n) => n.title === s.title);
    return {
      title: s.title,
      milestone: node && milestones.includes(node.milestone) ? node.milestone : milestones[Math.min(Math.floor((idx * milestones.length) / Math.max(1, br.scope.length)), milestones.length - 1)],
      description: s.note,
      checklist: [`Implement core behavior for "${s.title}"`, 'Verify against Blueprint and Context'],
    };
  });
  const res = await ctx.runners.run({
    runnerId: modelId,
    prompt: `Brief: ${br.summary}\nScope:\n${br.scope.map((s) => `- ${s.title}: ${s.note}`).join('\n')}\n\nBreak this into implementation tasks grouped into these milestones: ${milestones.join(' | ')}. Reply with JSON only: {"tasks":[{"title":"...","milestone":"one of the milestones exactly","description":"one sentence","checklist":["...","..."]}]}`,
    fallback: () => JSON.stringify({ tasks: fallback }),
  });
  const parsed = extractJson<{ tasks?: Partial<DraftTask>[] }>(res.text)?.tasks;
  if (!Array.isArray(parsed) || !parsed.length) return fallback;
  return parsed
    .filter((t) => t?.title)
    .slice(0, 24)
    .map((t) => ({
      title: tidyCopy(String(t.title)).slice(0, 90),
      milestone: milestones.includes(String(t.milestone)) ? String(t.milestone) : milestones[0],
      description: tidyCopy(String(t.description ?? '')).slice(0, 400),
      checklist: (Array.isArray(t.checklist) ? t.checklist : []).map((c) => tidyCopy(String(c)).slice(0, 120)).slice(0, 6),
    }));
}

/** Planned Floorplan for a greenfield project: one UI file and one server route per task. */
export function planFromTasks(name: string, summary: string, tasks: DraftTask[]): { plan: Record<string, unknown>; architecture: Architecture; files: string[] } {
  const files: PlanFile[] = [
    { path: 'src/lib/api.ts', name: 'API client', description: 'Typed fetch wrapper the screens use to reach the server.' },
    { path: 'server/db/store.ts', name: 'Data store', description: 'Persists project data in the database.', data: ['db'] },
  ];
  const endpoints: Record<string, unknown>[] = [];
  const seen = new Set<string>();
  for (const t of tasks) {
    let slug = slugify(t.title, 28);
    while (seen.has(slug)) slug = `${slug}-x`;
    seen.add(slug);
    const pascal = slug.replace(/(^|-)([a-z0-9])/g, (_, __, c: string) => c.toUpperCase());
    const route = `/api/${slug}`;
    files.push({
      path: `src/features/${slug}/${pascal}.tsx`,
      name: t.title,
      description: t.description || `Screen for ${t.title}.`,
      uses: ['src/lib/api.ts'],
      calls: [`GET ${route}`],
    });
    files.push({ path: `server/routes/${slug}.ts`, name: `${t.title} API`, description: `Server logic for ${t.title}.`, uses: ['server/db/store.ts'] });
    endpoints.push({ method: 'GET', path: route, file: `server/routes/${slug}.ts`, name: `Read ${t.title}`, description: `Loads data for ${t.title}.`, access: 'signed-in' });
  }
  const plan = {
    $schema: 'floorplan/plan@1',
    source: 'Strata Canvas',
    stack: ['React web app', 'Node API server', 'SQLite database'],
    assumptions: ['Designed together on the Strata Canvas and finalized into milestones.'],
    questions: [],
    files,
    endpoints,
  };
  const architecture: Architecture = {
    $schema: 'floorplan/architecture@1',
    project: { name, summary: summary.slice(0, 400) },
    nodes: [
      { id: 'ui', label: 'Web app', kind: 'ui', summary: 'Screens drafted on the canvas.', paths: ['src/**'] },
      { id: 'api', label: 'API server', kind: 'service', summary: 'Routes and data access.', paths: ['server/**'] },
      { id: 'db', label: 'Database', kind: 'external', summary: 'Stores project data.' },
    ],
    edges: [],
    tour: [
      { node: 'ui', title: 'Web app', note: 'Built from the ideas on your canvas.' },
      { node: 'api', title: 'API server', note: 'Serves and stores the data each screen needs.' },
    ],
  };
  return { plan, architecture, files: files.map((f) => f.path) };
}

export interface ForgeResult {
  changes: Change[];
  floorplan?: { slug: string; plan: Record<string, unknown>; architecture: Architecture };
  createdTaskIds: string[];
}

export async function forge(
  ctx: AppContext,
  b: BoardSnapshot,
  opts: { modelId: AgentModelId; name: string; brief: FinalizeBrief; answers: { question: string; answer: string }[]; author: string; assigneeId: string }
): Promise<ForgeResult> {
  const drafts = await draftTasks(ctx, b, opts.modelId, opts.brief);
  const nextTask = await nextNumber(ctx, 'tasks', 'T');
  const nextCtx = await nextNumber(ctx, 'contextDocs', 'CTX');
  const nextBp = await nextNumber(ctx, 'blueprints', 'BP');
  const changes: Change[] = [];
  const pid = b.project.id;
  const ctxId = nextCtx();
  const bpId = nextBp();
  const name = opts.name.trim() || b.project.name;
  const { plan, architecture, files } = planFromTasks(name, opts.brief.summary, drafts);

  const doc: ContextDoc = {
    id: ctxId,
    projectId: pid,
    section: b.isFeature ? 'Feature Context' : 'Product Overview',
    title: b.isFeature ? b.board.name : `${name} project brief`,
    updatedAt: 'Just now',
    updatedBy: opts.author,
    summary: opts.brief.summary,
    blocks: [
      ...opts.answers.map((a) => ({ heading: a.question, body: a.answer })),
      ...opts.brief.scope.map((s) => ({ heading: s.title, body: s.note })),
    ],
    suggestions: [],
    comments: [],
  };
  const bp: BlueprintDoc = {
    id: bpId,
    projectId: pid,
    category: b.isFeature ? 'Feature Blueprints' : 'Containers',
    title: b.isFeature ? `Feature blueprint: ${b.board.name}` : `${name} system architecture`,
    updatedAt: 'Just now',
    summary: b.isFeature ? `Planned additions for ${b.board.name}, linked to existing Blueprints.` : 'Generated from your collaborative canvas and mapped in Floorplan.',
    files: files.slice(0, 12),
    body: 'Combines a reactive web workspace, an API server and a database, with agent work dispatched per task.',
    mermaidDiagram: {
      nodes: [
        { id: 'ui', label: 'Web app', sub: 'src/features', x: 36, y: 110 },
        { id: 'srv', label: 'API server', sub: 'server/routes', x: 335, y: 110 },
        { id: 'db', label: 'Database', sub: 'server/db/store.ts', x: 634, y: 110 },
      ],
      edges: [
        { from: 'ui', to: 'srv', label: 'Live updates' },
        { from: 'srv', to: 'db', label: 'Persist state' },
      ],
    },
    suggestions: [],
  };

  const created: TaskItem[] = drafts.map((d, idx) => ({
    id: nextTask(),
    projectId: pid,
    title: d.title,
    milestone: d.milestone,
    status: b.isFeature ? 'Ready' : idx === 0 ? 'In progress' : 'Ready',
    assigneeId: opts.assigneeId as TaskItem['assigneeId'],
    dueDate: isoDate(7 + idx * 3),
    description: d.description,
    checklist: d.checklist.map((text, i) => ({ id: `ck-${Date.now().toString(36)}-${idx}-${i}`, text, done: false })),
    comments: [],
    linkedContextId: ctxId,
    linkedBlueprintId: bpId,
    startWeek: 1 + Math.floor(idx / 2),
    durationWeeks: 2,
  }));

  if (!b.isFeature) {
    // A new project replaces its onboarding drafts; shipped projects are never overwritten.
    for (const d of (await ctx.store.all('contextDocs')).filter((x) => x.projectId === pid)) changes.push(del('contextDocs', d.id));
    for (const d of (await ctx.store.all('blueprints')).filter((x) => x.projectId === pid)) changes.push(del('blueprints', d.id));
    for (const t of (await ctx.store.all('tasks')).filter((x) => x.projectId === pid)) changes.push(del('tasks', t.id));
    changes.push(upsert('projects', { ...b.project, name, summary: opts.brief.summary.slice(0, 280), isOnboarding: false }));
  }
  changes.push(upsert('contextDocs', doc), upsert('blueprints', bp));
  // Tasks list newest first, so add them in reverse to keep milestone order on the board.
  for (const t of [...created].reverse()) changes.push(upsert('tasks', t));

  return {
    changes,
    createdTaskIds: created.map((t) => t.id),
    floorplan: b.isFeature ? undefined : { slug: `${pid}-${slugify(name, 30)}`, plan, architecture },
  };
}
