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

  // 1. Explicit export/format request ("as a PDF", "export ... to CSV") wins first.
  const explicitExport = /\b(?:export(?:\s+\S+){0,4}\s+(?:as|to)|save(?:\s+\S+){0,3}\s+as|as\s+(?:a|an))\s+(pdf|csv|spreadsheet|markdown|\.md|html(?:\s+(?:page|file))?|text\s+file|\.txt)\b/;
  const expMatch = t.match(explicitExport);
  if (expMatch) {
    const token = expMatch[1];
    for (const [re, f] of fmt) if (re.test(token)) return { kind: 'file', fileFormat: f };
  }

  // 2. Explicit wireframe or visual deliverable intent beats incidental format words in the subject
  //    (e.g. "Generate a wireframe card titled Relay CSV import review").
  const explicitWireframe =
    /\b(wireframe|mock ?up)\b/.test(t) ||
    /\b(generate|create|make|draw|sketch|design|build|draft|lay ?out)\s+(a|an|the)?\s*(?:[\w-]+\s+){0,3}(wireframe|mock ?up|screen|layout|ui|ux|page|dashboard|form|interface)\b/.test(t);
  if (explicitWireframe) return { kind: 'wireframe' };

  const explicitVisual =
    /\b(generate|create|make|draw|sketch|design|draft)\s+(a|an|the)?\s*(?:[\w-]+\s+){0,3}(image|illustration|logo|visual|diagram|picture|icon|poster|mood ?board|moodboard|chart|flowchart)\b/.test(t);
  if (explicitVisual) return { kind: 'visual' };

  // 3. File formats and documents.
  for (const [re, f] of fmt) if (re.test(t)) return { kind: 'file', fileFormat: f };
  if (/\b(document|doc|report|charter|spec sheet|one[- ]pager|brief file)\b/.test(t)) return { kind: 'file', fileFormat: 'pdf' };

  // 4. General wireframe and visual hints.
  if (/\b(wireframe|screen|layout|ui|ux|mock ?up|page|dashboard|form|flow of screens|onboarding screen|login|sketch)\b/.test(t)) return { kind: 'wireframe' };
  if (/\b(image|illustration|logo|visual|diagram|picture|icon|poster|moodboard|mood board|chart|map)\b/.test(t)) return { kind: 'visual' };
  return { kind: 'note' };
}
