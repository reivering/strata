/*
 * Parses the Strata Migration Bundle a user pastes back from an existing Claude, Codex or ChatGPT
 * session. Accepts the JSON the Migration Prompt asks for, Markdown with matching headings, or
 * plain prose (kept as one Context block).
 */
import { extractJson } from '../projectContext';
import { tidyCopy } from '../util';

export interface MigrationBundle {
  projectName?: string;
  summary?: string;
  decisions: { title: string; rationale?: string }[];
  openQuestions: { question: string; owner?: string }[];
  activeTasks: { title: string; branch?: string; status?: string; blocker?: string }[];
  conventions: string[];
  raw?: string;
}

export const MIGRATION_PROMPT = `Export a Strata Migration Bundle as JSON for our current project so we can move into Strata without losing context. Use exactly these keys:
{
  "project_name": "...",
  "summary": "one paragraph product summary",
  "confirmed_decisions": [{ "title": "binding ruling", "rationale": "why" }],
  "open_questions": [{ "question": "...", "owner": "who decides" }],
  "active_tasks": [{ "title": "...", "branch": "git branch", "status": "in progress | blocked | review", "blocker": "optional" }],
  "conventions": ["coding rules, test commands, pitfalls to avoid"]
}`;

const str = (v: unknown) => (typeof v === 'string' ? tidyCopy(v.trim()) : v == null ? '' : tidyCopy(String(v)));
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : v == null || v === '' ? [] : [v]);

function fromJson(j: Record<string, unknown>): MigrationBundle {
  const pick = (...keys: string[]) => keys.map((k) => j[k]).find((v) => v !== undefined);
  return {
    projectName: str(pick('project_name', 'projectName', 'name')) || undefined,
    summary: str(pick('summary', 'short_summary', 'product_summary')) || undefined,
    decisions: arr(pick('confirmed_decisions', 'decisions', 'rulings')).map((d) =>
      typeof d === 'object' && d ? { title: str((d as Record<string, unknown>).title ?? (d as Record<string, unknown>).decision ?? (d as Record<string, unknown>).ruling), rationale: str((d as Record<string, unknown>).rationale) || undefined } : { title: str(d) }
    ).filter((d) => d.title),
    openQuestions: arr(pick('open_questions', 'openQuestions', 'questions')).map((q) =>
      typeof q === 'object' && q ? { question: str((q as Record<string, unknown>).question ?? (q as Record<string, unknown>).title), owner: str((q as Record<string, unknown>).owner) || undefined } : { question: str(q) }
    ).filter((q) => q.question),
    activeTasks: arr(pick('active_tasks', 'activeTasks', 'tasks', 'in_progress')).map((t) => {
      if (typeof t !== 'object' || !t) return { title: str(t) };
      const o = t as Record<string, unknown>;
      return { title: str(o.title ?? o.task ?? o.name), branch: str(o.branch) || undefined, status: str(o.status) || undefined, blocker: str(o.blocker ?? o.blockers) || undefined };
    }).filter((t) => t.title),
    conventions: arr(pick('conventions', 'rules', 'coding_rules')).map((c) => (typeof c === 'object' && c ? str(Object.values(c).join(': ')) : str(c))).filter(Boolean),
  };
}

const SECTION_KEYS: [RegExp, keyof Pick<MigrationBundle, 'decisions' | 'openQuestions' | 'activeTasks' | 'conventions'> | 'summary' | 'projectName'][] = [
  [/decision|ruling/i, 'decisions'],
  [/open question|question/i, 'openQuestions'],
  [/active|in.progress|task|branch/i, 'activeTasks'],
  [/convention|rule|pitfall|test command/i, 'conventions'],
  [/summary|overview/i, 'summary'],
  [/project name|^name$/i, 'projectName'],
];

function fromMarkdown(text: string): MigrationBundle | undefined {
  const out: MigrationBundle = { decisions: [], openQuestions: [], activeTasks: [], conventions: [] };
  let current: (typeof SECTION_KEYS)[number][1] | undefined;
  let matched = false;
  for (const line of text.split(/\r?\n/)) {
    const h = line.match(/^\s*(?:#{1,6}\s+|\d+[.)]\s+)?\**([A-Za-z_ ]{3,40}?)\**\s*:?\s*$/);
    if (h && /^\s*(#|\d)/.test(line)) {
      current = SECTION_KEYS.find(([re]) => re.test(h[1]))?.[1];
      if (current) matched = true;
      continue;
    }
    const item = line.match(/^\s*(?:[-*]|\d+[.)])\s+(.*)$/)?.[1]?.trim();
    const text = item ?? line.trim();
    if (!current || !text) continue;
    if (current === 'summary') out.summary = out.summary ? `${out.summary} ${str(text)}` : str(text);
    else if (current === 'projectName') out.projectName = str(text);
    else if (current === 'decisions') {
      const [title, ...why] = text.split(/\s+(?:because|since|rationale:)\s+/i);
      out.decisions.push({ title: str(title), rationale: why.length ? str(why.join(' ')) : undefined });
    } else if (current === 'openQuestions') {
      const owner = text.match(/\(owner:?\s*([^)]+)\)/i)?.[1];
      out.openQuestions.push({ question: str(text.replace(/\(owner:?[^)]+\)/i, '')), owner: owner ? str(owner) : undefined });
    } else if (current === 'activeTasks') {
      const branch = text.match(/`([\w./-]+)`|branch:?\s*([\w./-]+)/i);
      out.activeTasks.push({ title: str(text.replace(/`[^`]+`/g, '').replace(/branch:?\s*[\w./-]+/i, '').replace(/[,;:\s]+$/, '')), branch: branch?.[1] ?? branch?.[2] });
    } else out.conventions.push(str(text));
  }
  return matched ? out : undefined;
}

export function parseBundle(input: string): MigrationBundle {
  const text = input.trim();
  if (!text) return { decisions: [], openQuestions: [], activeTasks: [], conventions: [] };
  const json = extractJson<Record<string, unknown>>(text);
  if (json && typeof json === 'object' && !Array.isArray(json)) {
    const b = fromJson(json);
    if (b.decisions.length || b.openQuestions.length || b.activeTasks.length || b.conventions.length || b.summary) return b;
  }
  return fromMarkdown(text) ?? { decisions: [], openQuestions: [], activeTasks: [], conventions: [], raw: tidyCopy(text).slice(0, 4000) };
}
