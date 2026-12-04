/*
 * One-click cloud mirroring without OAuth apps: Google Drive for desktop and OneDrive already keep
 * a folder on this computer in sync with the cloud. Strata finds those folders and mirrors a
 * project's Files with one of them, and the desktop app does the rest.
 *
 * Only folders inside a detected sync root can be linked or browsed, so a teammate in Team mode
 * cannot point the mirror at anything else on this computer.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { MirrorAdapter, RemoteItem } from './remote';

export type SyncSource = 'google-drive' | 'onedrive' | 'sharepoint';

export interface SyncRoot {
  source: SyncSource;
  label: string;
  path: string;
}

const isDir = (p: string) => {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
};

const subdirs = (p: string) => {
  try {
    return fs
      .readdirSync(p, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !d.name.startsWith('.'))
      .map((d) => path.join(p, d.name));
  } catch {
    return [];
  }
};

/** Find Google Drive for desktop, OneDrive and synced SharePoint libraries on this computer. */
export function detectSyncRoots(env: Record<string, string | undefined> = process.env, home = os.homedir()): SyncRoot[] {
  const roots: SyncRoot[] = [];
  const add = (source: SyncSource, label: string, p: string | undefined) => {
    if (!p || !isDir(p)) return;
    const real = fs.realpathSync(p);
    if (!roots.some((r) => r.path === real)) roots.push({ source, label, path: real });
  };

  if (process.platform === 'win32') {
    // Google Drive for desktop mounts a drive letter (G: by default) with "My Drive" inside.
    for (const letter of 'GDEFHIJKLMNOPQRSTUVWXYZ') add('google-drive', 'Google Drive', `${letter}:\\My Drive`);
    add('google-drive', 'Google Drive', path.join(home, 'Google Drive'));
    add('google-drive', 'Google Drive', path.join(home, 'My Drive'));
    add('onedrive', 'OneDrive', env.OneDriveConsumer);
    const work = env.OneDriveCommercial;
    if (work) {
      const org = path.basename(work).replace(/^OneDrive - /, '');
      add('onedrive', `OneDrive (${org})`, work);
      // Synced SharePoint libraries live in %USERPROFILE%\<Organisation>\<Site - Library>.
      for (const lib of subdirs(path.join(home, org))) add('sharepoint', `SharePoint: ${path.basename(lib)}`, lib);
    }
    if (!env.OneDriveConsumer && !work) add('onedrive', 'OneDrive', env.OneDrive);
  } else if (process.platform === 'darwin') {
    const cloud = path.join(home, 'Library', 'CloudStorage');
    for (const dir of subdirs(cloud)) {
      const name = path.basename(dir);
      if (name.startsWith('GoogleDrive-')) add('google-drive', `Google Drive (${name.slice(12)})`, path.join(dir, 'My Drive'));
      else if (name.startsWith('OneDrive-SharedLibraries-')) for (const lib of subdirs(dir)) add('sharepoint', `SharePoint: ${path.basename(lib)}`, lib);
      else if (name.startsWith('OneDrive')) add('onedrive', name.replace(/^OneDrive-?/, 'OneDrive ').trim(), dir);
    }
    add('google-drive', 'Google Drive', path.join(home, 'Google Drive'));
    add('onedrive', 'OneDrive', path.join(home, 'OneDrive'));
  }
  return roots;
}

/** The sync root containing `p`, or undefined when `p` is outside every root. */
export function rootFor(p: string, roots: SyncRoot[]): SyncRoot | undefined {
  let real: string;
  try {
    real = fs.realpathSync(p);
  } catch {
    return undefined;
  }
  const norm = (x: string) => (process.platform === 'win32' ? x.toLowerCase() : x);
  return roots.find((r) => norm(real) === norm(r.path) || norm(real).startsWith(norm(r.path) + path.sep));
}

export function browseFolder(p: string, roots: SyncRoot[]): { path: string; name: string; parent: string | null; source: SyncSource; folders: { name: string; path: string }[] } {
  const root = rootFor(p, roots);
  if (!root || !isDir(p)) throw Object.assign(new Error('Choose a folder inside Google Drive or OneDrive'), { status: 400 });
  const real = fs.realpathSync(p);
  const parent = real === root.path ? null : path.dirname(real);
  return {
    path: real,
    name: real === root.path ? root.label : path.basename(real),
    parent,
    source: root.source,
    folders: subdirs(real)
      .filter((d) => !IGNORED.test(path.basename(d)))
      .map((d) => ({ name: path.basename(d), path: d }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
}

/** Create a folder for a project inside a sync root (one click from the picker). */
export function createSyncFolder(parent: string, name: string, roots: SyncRoot[]): string {
  if (!rootFor(parent, roots) || !isDir(parent)) throw Object.assign(new Error('Choose a folder inside Google Drive or OneDrive'), { status: 400 });
  let clean = name.replace(/[<>:"/\\|?*]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (!clean || /^\.+$/.test(clean)) clean = 'Strata';
  let target = path.join(fs.realpathSync(parent), clean);
  for (let i = 2; fs.existsSync(target) && !isDir(target); i++) target = path.join(fs.realpathSync(parent), `${clean} ${i}`);
  fs.mkdirSync(target, { recursive: true });
  return target;
}

/** Sync-client bookkeeping and Office lock files that should never be mirrored. */
const IGNORED = /^(desktop\.ini|thumbs\.db|\.ds_store|\.tmp\.drivedownload|\.tmp\.driveupload|~\$.*|\.~lock\..*|icon\r)$/i;

/** Mirror adapter over a local folder. Item ids are paths relative to the folder, with "." for the folder itself. */
export class LocalFolderAdapter implements MirrorAdapter {
  readonly provider = 'google-drive' as const;
  private root: string;

  constructor(folder: string, roots: SyncRoot[]) {
    if (!rootFor(folder, roots)) throw Object.assign(new Error('This folder is not inside Google Drive or OneDrive on this computer'), { status: 400 });
    this.root = fs.realpathSync(folder);
  }

  private abs(id: string): string {
    const p = path.resolve(this.root, id);
    if (p !== this.root && !p.startsWith(this.root + path.sep)) throw new Error('Path escapes the mirrored folder');
    return p;
  }

  private item(id: string): RemoteItem {
    const st = fs.statSync(this.abs(id));
    return { id, name: path.basename(this.abs(id)), isFolder: st.isDirectory(), modified: st.mtime.toISOString(), size: st.isDirectory() ? undefined : st.size };
  }

  private rel(p: string) {
    return path.relative(this.root, p).split(path.sep).join('/') || '.';
  }

  async resolve(): Promise<{ folderId: string; name: string }> {
    return { folderId: '.', name: path.basename(this.root) };
  }

  async list(folderId: string): Promise<RemoteItem[]> {
    const dir = this.abs(folderId);
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((d) => !IGNORED.test(d.name) && !d.name.startsWith('.') && (d.isFile() || d.isDirectory()))
      .map((d) => this.item(this.rel(path.join(dir, d.name))));
  }

  async download(item: RemoteItem): Promise<{ data: Buffer; name: string }> {
    return { data: fs.readFileSync(this.abs(item.id)), name: item.name };
  }

  async upload(parentId: string, name: string, data: Buffer, _mime: string, existingId?: string): Promise<RemoteItem> {
    const safe = name.replace(/[<>:"/\\|?*]/g, '_');
    const target = existingId && fs.existsSync(this.abs(existingId)) ? this.abs(existingId) : path.join(this.abs(parentId), safe);
    this.abs(this.rel(target));
    fs.writeFileSync(target, data);
    return this.item(this.rel(target));
  }

  async createFolder(parentId: string, name: string): Promise<RemoteItem> {
    const target = path.join(this.abs(parentId), name.replace(/[<>:"/\\|?*]/g, '_'));
    fs.mkdirSync(target, { recursive: true });
    return this.item(this.rel(target));
  }

  /** Deleting inside a sync folder sends the item to the Drive or OneDrive bin, where it can be restored. */
  async trash(id: string): Promise<void> {
    if (id === '.') return;
    fs.rmSync(this.abs(id), { recursive: true, force: true });
  }

  /** A cheap fingerprint of names, sizes and times stands in for a delta API. */
  async changes(token?: string): Promise<{ changed: boolean; token: string }> {
    const h = createHash('sha1');
    const walk = (dir: string, depth: number) => {
      if (depth > 8) return;
      for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
        if (IGNORED.test(d.name) || d.name.startsWith('.')) continue;
        const p = path.join(dir, d.name);
        const st = fs.statSync(p);
        h.update(`${this.rel(p)}|${st.size}|${st.mtimeMs}\n`);
        if (d.isDirectory()) walk(p, depth + 1);
      }
    };
    walk(this.root, 0);
    const next = h.digest('hex');
    return { changed: next !== token, token: next };
  }
}
