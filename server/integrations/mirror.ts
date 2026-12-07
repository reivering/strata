/*
 * Two-way Files mirror. Strata Files <-> one Google Drive folder or SharePoint / OneDrive folder.
 * Delta APIs (Drive Changes, Graph delta) skip the walk when nothing changed on either side.
 */
import fs from 'node:fs';
import type { Change, CloudMirrorConfig, DriveFileItem, Project } from '../../src/types/strata';
import { mimeFor } from '../app';
import { background, commit, type AppContext } from '../context';
import { del, upsert } from '../db/store';
import { kindFor, previewFor, removeStoredFile, storedFilePath, writeStoredFile } from '../files/storage';
import { sizeLabel, uid } from '../util';
import { GoogleDriveAdapter, parseDriveFolderId } from './gdrive';
import type { MirrorAdapter, RemoteItem } from './remote';
import { isSharePointUrl, SharePointAdapter } from './sharepoint';
import { detectSyncRoots, LocalFolderAdapter, rootFor, type SyncRoot } from './localFolder';

export type AdapterFactory = (provider: 'google-drive' | 'sharepoint', token: string, driveId?: string) => MirrorAdapter;

const factories = new WeakMap<AppContext, AdapterFactory>();
/** Tests (and future providers) can swap the adapter implementation. */
export function setAdapterFactory(ctx: AppContext, f: AdapterFactory) {
  factories.set(ctx, f);
}

const rootOverrides = new WeakMap<AppContext, SyncRoot[]>();
let rootCache: { roots: SyncRoot[]; at: number } | undefined;
/** Tests point this at temporary folders instead of the real Drive and OneDrive folders. */
export function setSyncRoots(ctx: AppContext, roots: SyncRoot[]) {
  rootOverrides.set(ctx, roots);
}
/** Google Drive for desktop and OneDrive folders on this computer (cached for a minute). */
export function syncRoots(ctx: AppContext): SyncRoot[] {
  const o = rootOverrides.get(ctx);
  if (o) return o;
  if (!rootCache || Date.now() - rootCache.at > 60_000) rootCache = { roots: detectSyncRoots(), at: Date.now() };
  return rootCache.roots;
}

const SOURCE_LABEL = { 'google-drive': 'Google Drive', onedrive: 'OneDrive', sharepoint: 'SharePoint' } as const;
export const mirrorLabel = (cfg: CloudMirrorConfig) =>
  cfg.provider === 'local-folder' ? SOURCE_LABEL[cfg.localSource ?? 'onedrive'] : cfg.provider === 'google-drive' ? 'Google Drive' : 'SharePoint';

export function providerForUrl(url: string): CloudMirrorConfig['provider'] | null {
  if (/drive\.google\.com|docs\.google\.com/i.test(url) || parseDriveFolderId(url)) return 'google-drive';
  if (isSharePointUrl(url)) return 'sharepoint';
  return null;
}

async function adapterFor(ctx: AppContext, cfg: CloudMirrorConfig): Promise<MirrorAdapter | { error: string }> {
  if (cfg.provider === 'none') return { error: 'No cloud folder linked' };
  if (cfg.provider === 'local-folder') {
    try {
      return new LocalFolderAdapter(cfg.folderUrl, syncRoots(ctx));
    } catch (e) {
      return { error: `${(e as Error).message}. Open Google Drive or OneDrive on this computer, then sync again.` };
    }
  }
  const key = cfg.provider === 'google-drive' ? 'google' : 'microsoft';
  const token = await ctx.auth.accessToken(key);
  if (!token) {
    return {
      error:
        cfg.provider === 'google-drive'
          ? 'Connect Google Drive in Connectors to start syncing. Files stay local until then.'
          : 'Connect SharePoint / OneDrive in Connectors to start syncing. Files stay local until then.',
    };
  }
  const f = factories.get(ctx);
  if (f) return f(cfg.provider, token, cfg.driveId);
  return cfg.provider === 'google-drive' ? new GoogleDriveAdapter(token, ctx.fetch) : new SharePointAdapter(token, cfg.driveId, ctx.fetch);
}

/** Link a project to a cloud folder (resolving its id and name) and run the first sync. */
export async function linkMirror(ctx: AppContext, projectId: string, folderUrl: string): Promise<{ project: Project; error?: string }> {
  const project = (await ctx.store.get('projects', projectId)) as Project;
  const local = rootFor(folderUrl, syncRoots(ctx));
  if (local) {
    const adapter = new LocalFolderAdapter(folderUrl, syncRoots(ctx));
    const r = await adapter.resolve();
    const cfg: CloudMirrorConfig = {
      provider: 'local-folder',
      localSource: local.source,
      folderName: r.name,
      folderUrl: fs.realpathSync(folderUrl),
      folderId: r.folderId,
      twoWayEnabled: true,
      lastSynced: 'Not synced yet',
    };
    const updated = { ...project, cloudMirror: cfg };
    await commit(ctx, [upsert('projects', updated)]);
    queueSync(ctx, projectId, 0);
    return { project: updated };
  }
  const provider = providerForUrl(folderUrl);
  if (!provider) throw Object.assign(new Error('Paste a Google Drive or SharePoint / OneDrive folder link, or pick a folder on this computer'), { status: 400 });
  let cfg: CloudMirrorConfig = {
    provider,
    folderName: provider === 'google-drive' ? 'Google Drive folder' : 'SharePoint folder',
    folderUrl,
    twoWayEnabled: true,
    lastSynced: 'Not synced yet',
  };
  const adapter = await adapterFor(ctx, cfg);
  let error: string | undefined;
  if ('error' in adapter) {
    error = adapter.error;
    if (provider === 'google-drive') cfg.folderId = parseDriveFolderId(folderUrl) ?? undefined;
  } else {
    try {
      const r = await adapter.resolve(folderUrl);
      cfg = { ...cfg, folderId: r.folderId, driveId: r.driveId, folderName: r.name };
    } catch (e) {
      error = (e as Error).message;
    }
  }
  cfg.lastError = error;
  const updated = { ...project, cloudMirror: cfg };
  await commit(ctx, [upsert('projects', updated)]);
  if (!error) queueSync(ctx, projectId, 0);
  return { project: updated, error };
}

const timers = new Map<string, NodeJS.Timeout>();
const running = new Map<string, Promise<unknown>>();

/** Debounced sync after a local edit (upload, rename, move, delete, save from Canvas). */
export function mirrorAfterLocalChange(ctx: AppContext, projectId: string): void {
  queueSync(ctx, projectId, 1500);
}

export function queueSync(ctx: AppContext, projectId: string, delayMs: number): void {
  const key = `${projectId}`;
  clearTimeout(timers.get(key));
  const fire = () => {
    timers.delete(key);
    background(ctx, 'Cloud mirror sync', () => syncProject(ctx, projectId));
  };
  if (delayMs <= 0) fire();
  else timers.set(key, setTimeout(fire, delayMs));
}

export interface SyncReport {
  pulled: number;
  pushed: number;
  deletedLocal: number;
  skipped: boolean;
  error?: string;
}

/** Run one two-way sync for a project. Concurrent calls for the same project are serialized. */
export async function syncProject(ctx: AppContext, projectId: string): Promise<SyncReport> {
  const prev = running.get(projectId) ?? Promise.resolve();
  const next = prev.catch(() => undefined).then(() => doSync(ctx, projectId));
  running.set(projectId, next);
  try {
    return await next;
  } finally {
    if (running.get(projectId) === next) running.delete(projectId);
  }
}

async function doSync(ctx: AppContext, projectId: string): Promise<SyncReport> {
  const project = (await ctx.store.get('projects', projectId)) as Project | undefined;
  const report: SyncReport = { pulled: 0, pushed: 0, deletedLocal: 0, skipped: false };
  if (!project || project.cloudMirror.provider === 'none') return { ...report, skipped: true };
  const cfg = project.cloudMirror;
  const adapter = await adapterFor(ctx, cfg);
  const files = (await ctx.store.all('files')).filter((f) => f.projectId === projectId);
  const changes: Change[] = [];
  const finish = async (patch: Partial<CloudMirrorConfig>, err?: string) => {
    const latest = (await ctx.store.get('projects', projectId)) as Project;
    changes.push(upsert('projects', { ...latest, cloudMirror: { ...latest.cloudMirror, ...patch, lastError: err } }));
    await commit(ctx, changes);
  };

  if ('error' in adapter) {
    for (const f of files) if (f.syncState === 'syncing') changes.push(upsert('files', { ...f, syncState: 'local' }));
    await finish({}, adapter.error);
    return { ...report, error: adapter.error };
  }
  if (!cfg.folderId) {
    await finish({}, 'The cloud folder has not been resolved. Paste the folder link again.');
    return { ...report, error: 'unresolved' };
  }

  try {
    const pendingLocal = files.some((f) => !f.remoteId || f.syncState !== 'synced');
    const delta = await adapter.changes(cfg.deltaToken);
    if (cfg.deltaToken && !delta.changed && !pendingLocal) {
      await finish({ deltaToken: delta.token, lastSynced: 'Just now', lastSyncedAt: new Date().toISOString() });
      return { ...report, skipped: true };
    }
    const lastSync = cfg.lastSyncedAt ?? '';
    const byId = new Map(files.map((f) => [f.id, f] as const));
    const set = (f: DriveFileItem) => {
      byId.set(f.id, f);
      changes.push(upsert('files', f));
    };
    const localChanged = (f: DriveFileItem) => !!f.localModified && (!lastSync || f.localModified > lastSync);

    const pullFile = async (r: RemoteItem, parentId: string | null, existing?: DriveFileItem) => {
      const { data, name } = await adapter.download(r);
      const id = existing?.id ?? uid('fl');
      if (existing?.storagePath) removeStoredFile(ctx.config.dataDir, projectId, existing.storagePath);
      const storagePath = writeStoredFile(ctx.config.dataDir, projectId, id, name, data);
      set({
        id,
        projectId,
        parentId,
        name,
        kind: kindFor(name),
        sizeLabel: sizeLabel(data.length),
        updatedAt: new Date().toISOString(),
        updatedBy: mirrorLabel(cfg),
        syncState: 'synced',
        previewText: previewFor(name, data),
        size: data.length,
        mimeType: mimeFor(name),
        storagePath,
        remoteId: r.id,
        remoteModified: r.modified,
        localModified: existing?.localModified,
      });
      report.pulled++;
    };

    const bytesOf = (f: DriveFileItem): Buffer => {
      const abs = f.storagePath ? storedFilePath(ctx.config.dataDir, projectId, f.storagePath) : null;
      return abs ? fs.readFileSync(abs) : Buffer.from(f.previewText ?? '');
    };

    const pushFile = async (f: DriveFileItem, remoteParent: string) => {
      const r = await adapter.upload(remoteParent, f.name, bytesOf(f), f.mimeType ?? mimeFor(f.name), f.remoteId);
      set({ ...f, remoteId: r.id, remoteModified: r.modified, syncState: 'synced' });
      report.pushed++;
    };

    const removeLocalTree = (f: DriveFileItem) => {
      for (const child of [...byId.values()].filter((x) => x.parentId === f.id)) removeLocalTree(child);
      removeStoredFile(ctx.config.dataDir, projectId, f.storagePath);
      byId.delete(f.id);
      changes.push(del('files', f.id));
      report.deletedLocal++;
    };

    const walk = async (localParent: string | null, remoteFolder: string, depth: number): Promise<void> => {
      if (depth > 8) return;
      const remote = await adapter.list(remoteFolder);
      const locals = [...byId.values()].filter((f) => f.parentId === localParent);
      const seen = new Set<string>();
      for (const r of remote) {
        let local = locals.find((l) => l.remoteId === r.id) ?? locals.find((l) => !l.remoteId && l.name === r.name && (l.kind === 'folder') === r.isFolder);
        if (local) seen.add(local.id);
        if (r.isFolder) {
          if (!local) {
            local = { id: uid('fld'), projectId, parentId: localParent, name: r.name, kind: 'folder', sizeLabel: '', updatedAt: new Date().toISOString(), updatedBy: 'Cloud mirror', syncState: 'synced', remoteId: r.id, remoteModified: r.modified };
            set(local);
            report.pulled++;
          } else if (local.remoteId !== r.id || local.syncState !== 'synced') {
            local = { ...local, remoteId: r.id, remoteModified: r.modified, syncState: 'synced' };
            set(local);
          }
          await walk(local.id, r.id, depth + 1);
        } else if (!local) {
          await pullFile(r, localParent);
        } else if (!local.remoteId) {
          // First link by name: the newer side wins.
          if (local.localModified && local.localModified > r.modified) await pushFile({ ...local, remoteId: r.id }, remoteFolder);
          else await pullFile(r, localParent, local);
        } else {
          const remoteChanged = r.modified !== local.remoteModified;
          if (localChanged(local)) {
            if (remoteChanged) {
              // Both sides changed: keep the cloud version as a separate copy, then push ours.
              const copy = await adapter.download(r);
              const id = uid('fl');
              const name = copy.name.replace(/(\.[^.]+)?$/, ' (cloud copy)$1');
              const storagePath = writeStoredFile(ctx.config.dataDir, projectId, id, name, copy.data);
              set({ id, projectId, parentId: localParent, name, kind: kindFor(name), sizeLabel: sizeLabel(copy.data.length), updatedAt: new Date().toISOString(), updatedBy: 'Cloud mirror', syncState: 'local', size: copy.data.length, storagePath, mimeType: mimeFor(name), localModified: new Date().toISOString() });
            }
            await pushFile(local, remoteFolder);
          } else if (remoteChanged) {
            await pullFile(r, localParent, local);
          } else if (local.syncState !== 'synced') {
            set({ ...local, syncState: 'synced' });
          }
        }
      }
      for (const l of locals) {
        if (seen.has(l.id) || !byId.has(l.id)) continue;
        if (l.remoteId) {
          // Gone from the cloud: delete here too, unless it was edited locally since the last sync.
          if (localChanged(l) && l.kind !== 'folder') await pushFile({ ...l, remoteId: undefined }, remoteFolder);
          else removeLocalTree(l);
        } else if (l.kind === 'folder') {
          const r = await adapter.createFolder(remoteFolder, l.name);
          const f = { ...l, remoteId: r.id, remoteModified: r.modified, syncState: 'synced' as const };
          set(f);
          report.pushed++;
          await walk(f.id, r.id, depth + 1);
        } else {
          await pushFile(l, remoteFolder);
        }
      }
    };

    await walk(null, cfg.folderId, 0);
    // Uploads change the cloud, so take a fresh delta token after the walk.
    const after = await adapter.changes(delta.token);
    await finish({ deltaToken: after.token, lastSynced: 'Just now', lastSyncedAt: new Date().toISOString() });
    return report;
  } catch (e) {
    await finish({}, (e as Error).message.slice(0, 300));
    return { ...report, error: (e as Error).message };
  }
}

/** Mirror a local delete to the cloud (moves the item to the provider's trash). */
export async function trashRemote(ctx: AppContext, project: Project, file: DriveFileItem): Promise<void> {
  if (!file.remoteId || project.cloudMirror.provider === 'none') return;
  const adapter = await adapterFor(ctx, project.cloudMirror);
  if ('error' in adapter) return;
  await adapter.trash(file.remoteId);
}
