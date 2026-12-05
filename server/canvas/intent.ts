/* Works out from plain words whether someone wants an answer or a card, and which kind of card. */
import type { CanvasNodeKind, GeneratedFileFormat } from '../../src/types/strata';

export type Intent = { action: 'answer' } | { action: 'card'; kind: CanvasNodeKind; fileFormat?: GeneratedFileFormat };

const MAKE = /\b(draft|make|create|sketch|design|write|generate|draw|mock ?up|add|build|put|lay ?out|plan out|turn .* into)\b/i;
const QUESTION_START = /^(what|how|why|should|which|can|could|would|is|are|do|does|did|will|when|where|who|any|thoughts|ideas on|explain|compare|tell me)\b/i;

export function inferIntent(raw: string): Intent {
  const text = raw.replace(/^@ai\s*/i, '').trim();
  const asks = /\?\s*$/.test(text) || QUESTION_START.test(text);
  const makes = MAKE.test(text);
  if (asks && !makes) return { action: 'answer' };
  return { action: 'card', ...cardKind(text) };
}

export function cardKind(text: string): { kind: CanvasNodeKind; fileFormat?: GeneratedFileFormat } {
  const t = text.toLowerCase();
  const fmt: [RegExp, GeneratedFileFormat][] = [
    [/\bpdf\b/, 'pdf'],
    [/\b(csv|spreadsheet|table of)\b/, 'csv'],
    [/\b(markdown|\.md|readme)\b/, 'md'],
    [/\b(html page|html file|\.html)\b/, 'html'],
    [/\b(text file|\.txt|plain text)\b/, 'txt'],
  ];
  for (const [re, f] of fmt) if (re.test(t)) return { kind: 'file', fileFormat: f };
  if (/\b(document|doc|report|charter|spec sheet|one[- ]pager|brief file)\b/.test(t)) return { kind: 'file', fileFormat: 'pdf' };
  if (/\b(wireframe|screen|layout|ui|ux|mock ?up|page|dashboard|form|flow of screens|onboarding screen|login|sketch)\b/.test(t)) return { kind: 'wireframe' };
  if (/\b(image|illustration|logo|visual|diagram|picture|icon|poster|moodboard|mood board|chart|map)\b/.test(t)) return { kind: 'visual' };
  return { kind: 'note' };
}
