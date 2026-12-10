/* Shared multimodal attachment resolver, classifier, and PDF/text fallback extractor. */
import fs from 'node:fs';
import path from 'node:path';
import type { DriveFileItem } from '../../src/types/strata';
import type { AppContext } from '../context';
import { storedFilePath } from './storage';

export type AttachmentCategory = 'image' | 'pdf' | 'text' | 'binary';

export interface ResolvedAttachment {
  id: string;
  name: string;
  mimeType: string;
  category: AttachmentCategory;
  absPath: string;
  sizeBytes: number;
  sizeLabel: string;
  /** Bounded UTF-8 text content for text/code/SVG attachments. */
  textContent?: string;
  truncated?: boolean;
  originalChars?: number;
}

export interface AttachmentRef {
  id: string;
  name: string;
  mimeType?: string;
  sizeLabel?: string;
  url?: string;
}

export interface BackendCapabilities {
  nativeImages: boolean;
  nativePdfs: boolean;
  /** Pass local file paths via CLI flags (e.g. `codex exec -i <file>`). */
  imagePaths?: boolean;
}

export interface PreparedMultimodal {
  /** Final prompt text with text/CSV/MD/SVG content, PDF fallback text, and binary/size notices appended. */
  promptText: string;
  /** Raster images eligible for native base64 multimodal blocks. */
  nativeImages: ResolvedAttachment[];
  /** PDFs eligible for native base64 document blocks. */
  nativePdfs: ResolvedAttachment[];
  /** Raster image file paths for CLI flags such as `codex exec -i`. */
  imagePaths: string[];
}

export const MAX_NATIVE_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_NATIVE_PDF_BYTES = 20 * 1024 * 1024;
export const MAX_TEXT_CHARS_PER_FILE = 24_000;
export const MAX_PDF_TEXT_CHARS = 40_000;

const RASTER_IMAGE_MIMES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

const TEXT_EXTS = new Set([
  '.txt', '.md', '.markdown', '.csv', '.tsv', '.html', '.htm', '.xml', '.svg',
  '.json', '.yaml', '.yml', '.toml', '.ini', '.env', '.log', '.sql', '.graphql',
  '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.css', '.scss', '.less',
  '.py', '.rb', '.go', '.rs', '.java', '.kt', '.c', '.cpp', '.h', '.hpp', '.cs', '.php', '.sh', '.bash', '.ps1',
]);

export function inferMimeType(name: string, fallback?: string): string {
  const ext = path.extname(name).toLowerCase();
  if (RASTER_IMAGE_MIMES[ext]) return RASTER_IMAGE_MIMES[ext];
  if (ext === '.svg') return 'image/svg+xml';
  if (ext === '.pdf') return 'application/pdf';
  if (ext === '.csv') return 'text/csv';
  if (ext === '.md' || ext === '.markdown') return 'text/markdown';
  if (ext === '.html' || ext === '.htm') return 'text/html';
  if (ext === '.json') return 'application/json';
  if (TEXT_EXTS.has(ext)) return 'text/plain';
  return fallback?.trim() || 'application/octet-stream';
}

export function classifyAttachment(name: string, mimeType: string): AttachmentCategory {
  const ext = path.extname(name).toLowerCase();
  const mime = mimeType.toLowerCase().split(';')[0].trim();
  // SVG is XML text; raster image blocks in provider APIs reject image/svg+xml.
  if (ext === '.svg' || mime === 'image/svg+xml') return 'text';
  if (RASTER_IMAGE_MIMES[ext] || /^image\/(png|jpeg|jpg|webp|gif)$/.test(mime)) return 'image';
  if (ext === '.pdf' || mime === 'application/pdf') return 'pdf';
  if (
    TEXT_EXTS.has(ext) ||
    mime.startsWith('text/') ||
    mime === 'application/json' ||
    mime === 'application/xml' ||
    mime === 'application/javascript' ||
    mime === 'application/typescript'
  ) {
    return 'text';
  }
  return 'binary';
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function resolveAssetPath(dataDir: string, projectId: string, url?: string): string | null {
  if (!url) return null;
  const m = url.match(/^\/api\/assets\/([^/]+)\/([^/?#]+)$/);
  if (!m) return null;
  const urlProject = decodeURIComponent(m[1]);
  const filename = decodeURIComponent(m[2]);
  if (urlProject !== projectId || filename.includes('/') || filename.includes('\\') || filename.includes('..')) return null;
  const root = path.resolve(dataDir, 'assets', projectId);
  const abs = path.resolve(root, filename);
  return abs.startsWith(root + path.sep) && fs.existsSync(abs) ? abs : null;
}

/**
 * Resolve chat attachment references against the project's Files store (or ephemeral assets).
 * Missing/deleted files are safely skipped without throwing.
 */
export async function resolveAttachments(
  ctx: AppContext,
  projectId: string,
  refs?: AttachmentRef[]
): Promise<ResolvedAttachment[]> {
  if (!refs?.length) return [];
  const seen = new Set<string>();
  const out: ResolvedAttachment[] = [];

  for (const ref of refs) {
    if (!ref?.id || seen.has(ref.id)) continue;
    seen.add(ref.id);

    let absPath: string | null = null;
    let name = ref.name;
    let sizeLabel = ref.sizeLabel ?? '';

    const stored = (await ctx.store.get('files', ref.id)) as DriveFileItem | undefined;
    if (stored && stored.projectId === projectId && stored.storagePath) {
      absPath = storedFilePath(ctx.config.dataDir, projectId, stored.storagePath);
      name = stored.name || name;
      sizeLabel = typeof stored.size === 'string' && stored.size ? stored.size : sizeLabel;
    } else {
      absPath = resolveAssetPath(ctx.config.dataDir, projectId, ref.url);
    }

    if (!absPath) continue;
    let stat: fs.Stats;
    try {
      stat = fs.statSync(absPath);
      if (!stat.isFile()) continue;
    } catch {
      continue;
    }

    const mimeType = inferMimeType(name, ref.mimeType);
    const category = classifyAttachment(name, mimeType);
    const resolved: ResolvedAttachment = {
      id: ref.id,
      name,
      mimeType,
      category,
      absPath,
      sizeBytes: stat.size,
      sizeLabel: sizeLabel || formatBytes(stat.size),
    };

    if (category === 'text') {
      try {
        const raw = fs.readFileSync(absPath, 'utf8');
        if (raw.length > MAX_TEXT_CHARS_PER_FILE) {
          resolved.textContent = raw.slice(0, MAX_TEXT_CHARS_PER_FILE);
          resolved.truncated = true;
          resolved.originalChars = raw.length;
        } else {
          resolved.textContent = raw;
        }
      } catch {
        /* unreadable text file falls through */
      }
    }

    out.push(resolved);
  }

  return out;
}

/**
 * Extract bounded, page-marked text from a PDF file using `unpdf` (used by backends without native PDF blocks
 * or when a PDF exceeds the native inline size limit).
 */
export async function extractPdfText(
  absPath: string,
  maxChars = MAX_PDF_TEXT_CHARS
): Promise<{ text: string; totalPages: number; truncated: boolean; originalChars: number; empty: boolean }> {
  const buf = fs.readFileSync(absPath);
  const { extractText } = await import('unpdf');
  const { totalPages, text: pages } = await extractText(new Uint8Array(buf), { mergePages: false });
  const pageList = Array.isArray(pages) ? pages : [String(pages ?? '')];
  const chunks: string[] = [];
  let totalChars = 0;

  for (let i = 0; i < pageList.length; i++) {
    const cleaned = String(pageList[i] ?? '').replace(/\r\n/g, '\n').trim();
    if (!cleaned) continue;
    const block = `[Page ${i + 1}]\n${cleaned}`;
    chunks.push(block);
    totalChars += block.length + 2;
  }

  const joined = chunks.join('\n\n');
  if (!joined.trim()) {
    return { text: '', totalPages: totalPages || pageList.length, truncated: false, originalChars: 0, empty: true };
  }
  if (joined.length > maxChars) {
    return {
      text: joined.slice(0, maxChars),
      totalPages: totalPages || pageList.length,
      truncated: true,
      originalChars: joined.length,
      empty: false,
    };
  }
  return {
    text: joined,
    totalPages: totalPages || pageList.length,
    truncated: false,
    originalChars: joined.length,
    empty: false,
  };
}

/**
 * Partition resolved attachments for a given backend's native multimodal capabilities and build the
 * enriched prompt text (with bounded text/PDF fallback content and explicit binary/truncation notices).
 */
export async function prepareMultimodalPayload(
  prompt: string,
  attachments: ResolvedAttachment[] | undefined,
  caps: BackendCapabilities
): Promise<PreparedMultimodal> {
  if (!attachments?.length) {
    return { promptText: prompt, nativeImages: [], nativePdfs: [], imagePaths: [] };
  }

  const nativeImages: ResolvedAttachment[] = [];
  const nativePdfs: ResolvedAttachment[] = [];
  const imagePaths: string[] = [];
  const sections: string[] = [];

  for (const att of attachments) {
    if (att.category === 'image') {
      if (caps.nativeImages && att.sizeBytes <= MAX_NATIVE_IMAGE_BYTES) {
        nativeImages.push(att);
        sections.push(`[Attached image: ${att.name} (${att.mimeType}, ${att.sizeLabel}) - provided natively in this message.]`);
      } else if (caps.imagePaths && att.sizeBytes <= MAX_NATIVE_IMAGE_BYTES) {
        imagePaths.push(att.absPath);
        sections.push(`[Attached image: ${att.name} (${att.mimeType}, ${att.sizeLabel}) - provided via image attachment.]`);
      } else if (att.sizeBytes > MAX_NATIVE_IMAGE_BYTES) {
        sections.push(
          `[Attached image: ${att.name} (${att.sizeLabel}) exceeds the ${formatBytes(MAX_NATIVE_IMAGE_BYTES)} inline image limit and cannot be inspected directly. Ask the user for a smaller image if needed.]`
        );
      } else {
        sections.push(
          `[Attached image: ${att.name} (${att.mimeType}, ${att.sizeLabel}) - this runner does not accept inline images in chat mode. Do not run shell commands to locate it; ask the user to describe it or switch to a vision-capable model.]`
        );
      }
      continue;
    }

    if (att.category === 'pdf') {
      if (caps.nativePdfs && att.sizeBytes <= MAX_NATIVE_PDF_BYTES) {
        nativePdfs.push(att);
        sections.push(`[Attached PDF document: ${att.name} (${att.sizeLabel}) - provided natively in this message.]`);
      } else {
        try {
          const extracted = await extractPdfText(att.absPath);
          if (extracted.empty) {
            sections.push(
              `[Attached PDF: ${att.name} (${att.sizeLabel}, ${extracted.totalPages} pages) - no extractable text layer was found (it may contain scanned images). Do not run shell commands; ask the user to switch to a native PDF model such as Claude, Gemini, or OpenAI API.]`
            );
          } else {
            const truncNote = extracted.truncated
              ? `\n[Note: PDF text truncated to ${extracted.text.length} of ${extracted.originalChars} characters across ${extracted.totalPages} pages.]`
              : '';
            sections.push(
              `--- Attached PDF: ${att.name} (${extracted.totalPages} pages, ${att.sizeLabel}) ---\n${extracted.text}${truncNote}\n--- End of ${att.name} ---`
            );
          }
        } catch (e) {
          sections.push(
            `[Attached PDF: ${att.name} (${att.sizeLabel}) - could not extract PDF text (${(e as Error).message}). Do not run shell commands to locate the file.]`
          );
        }
      }
      continue;
    }

    if (att.category === 'text' && att.textContent !== undefined) {
      const truncNote = att.truncated
        ? `\n[Note: File truncated to ${att.textContent.length} of ${att.originalChars} characters.]`
        : '';
      sections.push(
        `--- Attached file: ${att.name} (${att.mimeType}, ${att.sizeLabel}) ---\n${att.textContent}${truncNote}\n--- End of ${att.name} ---`
      );
      continue;
    }

    sections.push(
      `[Attached binary file: ${att.name} (${att.mimeType}, ${att.sizeLabel}) - binary content is not directly readable in chat mode. Do not attempt to run shell or Bash commands to inspect it; ask the user for a PDF, image, or text export if needed.]`
    );
  }

  const promptText = sections.length ? `${prompt}\n\n${sections.join('\n\n')}` : prompt;
  return { promptText, nativeImages, nativePdfs, imagePaths };
}

/** Read an attachment as base64 for native API/stream-json multimodal blocks. */
export function readAttachmentBase64(att: ResolvedAttachment): string {
  return fs.readFileSync(att.absPath).toString('base64');
}
