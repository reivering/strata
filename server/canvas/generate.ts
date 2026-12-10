import fs from 'node:fs';
import path from 'node:path';
import type { AgentModelId, CanvasNodeKind, GeneratedFileFormat } from '../../src/types/strata';
import type { AppContext } from '../context';
import type { ResolvedAttachment } from '../files/attachments';
import { projectContext } from '../projectContext';
import { sizeLabel, slugify, tidyCopy } from '../util';
import { textToPdf } from './pdf';

export interface GenerateInput {
  projectId: string;
  nodeId: string;
  prompt: string;
  kind: CanvasNodeKind;
  format?: GeneratedFileFormat;
  modelId: AgentModelId;
  accountId?: string;
  signal?: AbortSignal;
  attachments?: ResolvedAttachment[];
}

export interface GeneratedArtifact {
  note: string;
  assetUrl?: string;
  absPath?: string;
  fileMeta?: { filename: string; format: GeneratedFileFormat; sizeLabel: string; excerpt: string };
}

export const assetDir = (dataDir: string, projectId: string) => path.join(dataDir, 'files', projectId, 'generated');

const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

const INSTRUCTIONS: Record<string, string> = {
  note: 'Write a short canvas note (two to four sentences) that develops this idea for the team. Return plain text only.',
  wireframe:
    'Return one complete, self-contained HTML document for a low-fidelity grayscale wireframe of the screen described. Use inline CSS only, no scripts, no external assets, a neutral graphite palette, labelled boxes and realistic short copy. Return only the HTML.',
  visual:
    'Return one rich, expressive, self-contained SVG illustration (viewBox="0 0 800 500") that brings the user’s visual request to life. Use bold colors, gradients, layered shapes, dynamic composition, and clean typography whenever the request asks for artwork, posters, covers, or colorful visuals (or clean diagram styling for architecture/flowcharts). No scripts or external URLs. Return only the <svg>...</svg>.',
  md: 'Write the requested document in Markdown with short headings and bullet lists. Return only the Markdown.',
  txt: 'Write the requested document as plain text with short sections. Return only the text.',
  pdf: 'Write the requested document as plain text with short titled sections, ready to be laid out as a PDF. Return only the text.',
  html: 'Write the requested document as one self-contained HTML page with inline CSS and no scripts. Return only the HTML.',
  csv: 'Return the requested data as CSV with a header row and at least six rows. Return only the CSV.',
};

function stripFence(text: string): string {
  const m = text.match(/```[a-z]*\s*([\s\S]*?)```/i);
  return (m ? m[1] : text).trim();
}

function pickHtml(text: string): string | undefined {
  const t = stripFence(text);
  const m = t.match(/<!doctype html[\s\S]*<\/html>|<html[\s\S]*<\/html>/i);
  return m?.[0];
}

/** Ensure generated SVGs carry explicit width/height from viewBox so <img> tags never collapse to 0x0. */
export function ensureSvgDimensions(svg: string): string {
  return svg.replace(/<svg\b([^>]*)>/i, (full, attrs: string) => {
    if (/\bwidth\s*=/i.test(attrs) && /\bheight\s*=/i.test(attrs)) return full;
    const vb = attrs.match(/\bviewBox\s*=\s*["']\s*[-+]?\d*\.?\d+[\s,]+[-+]?\d*\.?\d+[\s,]+(\d*\.?\d+)[\s,]+(\d*\.?\d+)\s*["']/i);
    const w = vb?.[1] ?? '800';
    const h = vb?.[2] ?? '500';
    const addW = /\bwidth\s*=/i.test(attrs) ? '' : ` width="${w}"`;
    const addH = /\bheight\s*=/i.test(attrs) ? '' : ` height="${h}"`;
    return `<svg${attrs}${addW}${addH}>`;
  });
}

function pickSvg(text: string): string | undefined {
  const raw = stripFence(text).match(/<svg[\s\S]*<\/svg>/i)?.[0];
  return raw ? ensureSvgDimensions(raw) : undefined;
}

/** Offline wireframe: a tidy graphite layout built from the prompt. */
export function fallbackWireframe(title: string): string {
  const t = escapeHtml(title);
  return `<!doctype html>
<html><head><meta charset="utf-8"><title>${t}</title>
<style>
body{margin:0;font:13px/1.4 Inter,system-ui,sans-serif;background:#141416;color:#ededef}
.bar{height:44px;border-bottom:1px solid #2a2a2e;display:flex;align-items:center;padding:0 16px;gap:12px}
.dot{width:18px;height:18px;border-radius:5px;background:#2a2a2e}.grow{flex:1}
.wrap{display:grid;grid-template-columns:200px 1fr 240px;gap:12px;padding:12px;height:calc(100vh - 69px);box-sizing:border-box}
.box{border:1px solid #2a2a2e;border-radius:8px;background:#1b1b1e;padding:12px}
.line{height:8px;border-radius:4px;background:#2a2a2e;margin:8px 0}.w60{width:60%}.w80{width:80%}.w40{width:40%}
h1{font-size:15px;margin:0;font-weight:600}h2{font-size:12px;margin:0 0 8px;color:#a1a1a8;font-weight:500}
.tiles{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:12px}.tile{height:80px;border:1px solid #2a2a2e;border-radius:6px}
.btn{height:28px;border-radius:6px;background:#ededef;color:#0a0a0b;display:inline-flex;align-items:center;padding:0 12px;font-weight:500}
</style></head><body>
<div class="bar"><div class="dot"></div><h1>${t}</h1><div class="grow"></div><span class="btn">Primary action</span></div>
<div class="wrap">
<div class="box"><h2>Navigation</h2><div class="line w80"></div><div class="line w60"></div><div class="line w80"></div><div class="line w40"></div></div>
<div class="box"><h2>Main view</h2><div class="line w80"></div><div class="line w60"></div><div class="tiles"><div class="tile"></div><div class="tile"></div><div class="tile"></div><div class="tile"></div><div class="tile"></div><div class="tile"></div></div></div>
<div class="box"><h2>Details</h2><div class="line w60"></div><div class="line w80"></div><div class="line w40"></div></div>
</div></body></html>`;
}

/** Offline concept visual: boxes for the key words of the prompt, linked left to right. */
export function fallbackVisual(title: string): string {
  const words = title
    .split(/[^A-Za-z0-9]+/)
    .filter((w) => w.length > 3)
    .slice(0, 4);
  const labels = words.length ? words : ['Idea', 'Build', 'Ship'];
  const gap = 760 / labels.length;
  const boxes = labels
    .map((w, i) => {
      const x = 20 + i * gap;
      const line = i < labels.length - 1 ? `<line x1="${x + gap - 40}" y1="250" x2="${x + gap + 20}" y2="250" stroke="#4a4a50" stroke-width="2"/>` : '';
      return `<rect x="${x}" y="210" width="${gap - 60}" height="80" rx="10" fill="#1b1b1e" stroke="#3a3a40"/><text x="${x + (gap - 60) / 2}" y="256" text-anchor="middle" font-family="Inter, sans-serif" font-size="16" fill="#ededef">${escapeHtml(w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())}</text>${line}`;
    })
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 500" width="800" height="500"><rect width="800" height="500" fill="#141416"/><text x="400" y="80" text-anchor="middle" font-family="Inter, sans-serif" font-size="20" fill="#a1a1a8">${escapeHtml(title)}</text>${boxes}</svg>`;
}

function fallbackDocument(prompt: string, format: GeneratedFileFormat, projectName: string): string {
  const title = prompt.charAt(0).toUpperCase() + prompt.slice(1);
  if (format === 'csv') {
    return ['item,owner,status,notes', `${title.slice(0, 40).replace(/,/g, ' ')},Team,Draft,Created on the canvas`, 'Scope review,Product,Open,Confirm with the team', 'Technical spike,Engineering,Open,Estimate effort', 'Design pass,Design,Open,Wireframes first', 'Agent dispatch,Agents,Planned,After milestones', 'Launch checklist,Team,Planned,Final pass'].join('\n');
  }
  const body = `${title}

Overview
This document was drafted on the ${projectName} canvas from the prompt "${prompt}". It is a starting point for the team to refine together.

Goals
- Describe the outcome the team wants and who it serves.
- List the screens, data and integrations involved.
- Call out open questions before work is dispatched to agents.

Scope
- Must have: the core flow described in the prompt.
- Should have: clear empty states and error handling.
- Later: polish and secondary flows.

Open questions
- Which milestone should this land in.
- Who owns review and sign-off.
`;
  if (format === 'md') return body.replace(/^(Overview|Goals|Scope|Open questions)$/gm, '## $1').replace(/^(.*)\n/, '# $1\n');
  if (format === 'html') return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>body{font:14px/1.6 Inter,system-ui,sans-serif;max-width:720px;margin:40px auto;color:#1b1b1e}</style></head><body><pre style="white-space:pre-wrap;font:inherit">${escapeHtml(body)}</pre></body></html>`;
  return body;
}

/** Generate the artifact for a canvas card, write it to disk and describe it. */
export async function generateArtifact(ctx: AppContext, input: GenerateInput, projectName: string): Promise<GeneratedArtifact> {
  const format = input.kind === 'file' ? input.format ?? 'pdf' : undefined;
  const key = input.kind === 'file' ? format! : input.kind;
  const system = await projectContext(ctx.store, input.projectId, { maxChars: 10_000, includeActions: false });
  const fallback = () => {
    if (input.kind === 'wireframe') return fallbackWireframe(input.prompt);
    if (input.kind === 'visual') return fallbackVisual(input.prompt);
    if (input.kind === 'note') return `Idea from the canvas: ${input.prompt}. Next step is to agree scope with the team and link it to related cards.`;
    return fallbackDocument(input.prompt, format!, projectName);
  };
  const res = await ctx.runners.run({
    runnerId: input.modelId,
    accountId: input.accountId,
    mode: 'chat',
    signal: input.signal,
    attachments: input.attachments,
    system,
    prompt: `${INSTRUCTIONS[key]}\n\nRequest: ${input.prompt}`,
    fallback,
  });
  let content = res.text;

  if (input.kind === 'note') return { note: tidyCopy(stripFence(content)).slice(0, 1200) };

  const dir = assetDir(ctx.config.dataDir, input.projectId);
  fs.mkdirSync(dir, { recursive: true });
  const slug = slugify(input.prompt, 32);
  let ext: string;
  let data: Buffer | string;
  let excerptSource: string;
  if (input.kind === 'wireframe') {
    content = pickHtml(content) ?? fallbackWireframe(input.prompt);
    ext = 'html';
    data = content;
    excerptSource = `HTML wireframe for ${input.prompt}`;
  } else if (input.kind === 'visual') {
    content = pickSvg(content) ?? fallbackVisual(input.prompt);
    ext = 'svg';
    data = content;
    excerptSource = `Concept visual for ${input.prompt}`;
  } else {
    ext = format!;
    const text = format === 'html' ? pickHtml(content) ?? fallbackDocument(input.prompt, 'html', projectName) : stripFence(content);
    excerptSource = format === 'html' ? text.replace(/<[^>]+>/g, ' ') : text;
    data = format === 'pdf' ? textToPdf(input.prompt.charAt(0).toUpperCase() + input.prompt.slice(1), text) : text;
  }
  const filename = `${slug}.${ext}`;
  const stored = `${input.nodeId}-${filename}`;
  const absPath = path.join(dir, stored);
  fs.writeFileSync(absPath, data);
  const bytes = fs.statSync(absPath).size;
  const excerpt = tidyCopy(excerptSource.replace(/\s+/g, ' ').trim()).slice(0, 220);
  return {
    note: '',
    assetUrl: `/api/assets/${encodeURIComponent(input.projectId)}/${encodeURIComponent(stored)}`,
    absPath,
    fileMeta: format ? { filename, format, sizeLabel: sizeLabel(bytes), excerpt } : undefined,
  };
}
