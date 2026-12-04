import fs from 'node:fs';
import path from 'node:path';
import type { DriveFileItem } from '../../src/types/strata';

export const projectFilesDir = (dataDir: string, projectId: string) => path.join(dataDir, 'files', projectId, 'store');

const safeName = (name: string) => name.replace(/[<>:"/\\|?*\x00-\x1f]+/g, '_').slice(0, 180) || 'file';

/** Write file bytes for a Files item and return its storage path relative to the project store. */
export function writeStoredFile(dataDir: string, projectId: string, fileId: string, name: string, data: Buffer | string): string {
  const rel = `${fileId}/${safeName(name)}`;
  const abs = path.join(projectFilesDir(dataDir, projectId), rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, data);
  return rel;
}

export function storedFilePath(dataDir: string, projectId: string, rel: string): string | null {
  const root = path.resolve(projectFilesDir(dataDir, projectId));
  const abs = path.resolve(root, rel);
  return abs.startsWith(root + path.sep) && fs.existsSync(abs) ? abs : null;
}

export function removeStoredFile(dataDir: string, projectId: string, rel?: string): void {
  if (!rel) return;
  const abs = storedFilePath(dataDir, projectId, rel);
  if (abs) fs.rmSync(path.dirname(abs), { recursive: true, force: true });
}

export function kindFor(name: string, mime = ''): DriveFileItem['kind'] {
  const ext = path.extname(name).slice(1).toLowerCase();
  if (ext === 'pdf') return 'pdf';
  if (ext === 'md' || ext === 'markdown') return 'md';
  if (ext === 'csv') return 'csv';
  if (ext === 'html' || ext === 'htm') return 'html';
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'].includes(ext) || mime.startsWith('image/')) return 'image';
  return 'txt';
}

const TEXTY = new Set(['txt', 'md', 'csv', 'html']);

/** Short text preview for the Files panel and agent context. */
export function previewFor(name: string, data: Buffer): string | undefined {
  const kind = kindFor(name);
  if (!TEXTY.has(kind) && !/\.(json|ts|tsx|js|py|yml|yaml|toml|sql)$/i.test(name)) return undefined;
  const text = data.subarray(0, 4000).toString('utf8');
  const clean = kind === 'html' ? text.replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<[^>]+>/g, ' ') : text;
  return clean.replace(/[ \t]+/g, ' ').trim().slice(0, 1200);
}
