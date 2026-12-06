import fs from 'node:fs';
import { Hono } from 'hono';
import { z } from 'zod';
import type { Change, DriveFileItem, Project } from '../../src/types/strata';
import { mimeFor } from '../app';
import { commit, type AppContext } from '../context';
import { del, upsert } from '../db/store';
import { kindFor, previewFor, removeStoredFile, storedFilePath, writeStoredFile } from '../files/storage';
import { linkMirror, mirrorAfterLocalChange, syncProject, syncRoots, trashRemote } from '../integrations/mirror';
import { browseFolder, createSyncFolder } from '../integrations/localFolder';
import { sizeLabel, uid } from '../util';

const MAX_UPLOAD = 100 * 1024 * 1024;

export function fileRoutes(ctx: AppContext) {
  const app = new Hono();

  const project = async (id: string) => (await ctx.store.get('projects', id)) as Project | undefined;
  const mirrored = (p: Project) => p.cloudMirror.provider !== 'none' && !p.cloudMirror.lastError;

  /** Drag-and-drop upload (multipart field `files`, optional `parentId` and `updatedBy`). */
  app.post('/projects/:projectId/files/upload', async (c) => {
    const p = await project(c.req.param('projectId'));
    if (!p) return c.json({ error: 'Project not found' }, 404);
    const form = await c.req.parseBody({ all: true });
    const raw = form['files'] ?? form['file'];
    const list = (Array.isArray(raw) ? raw : raw ? [raw] : []).filter((f): f is File => typeof f === 'object' && 'arrayBuffer' in f);
    if (!list.length) return c.json({ error: 'No files received' }, 400);
    const parentId = typeof form['parentId'] === 'string' && form['parentId'] ? (form['parentId'] as string) : null;
    const updatedBy = typeof form['updatedBy'] === 'string' ? (form['updatedBy'] as string).slice(0, 60) : 'Teammate';
    if (parentId) {
      const parent = (await ctx.store.get('files', parentId)) as DriveFileItem | undefined;
      if (!parent || parent.kind !== 'folder' || parent.projectId !== p.id) return c.json({ error: 'Folder not found' }, 404);
    }
    const created: DriveFileItem[] = [];
    for (const f of list) {
      if (f.size > MAX_UPLOAD) return c.json({ error: `${f.name} is larger than 100 MB` }, 413);
      const data = Buffer.from(await f.arrayBuffer());
      const id = uid('fl');
      const storagePath = writeStoredFile(ctx.config.dataDir, p.id, id, f.name, data);
      created.push({
        id,
        projectId: p.id,
        parentId,
        name: f.name,
        kind: kindFor(f.name, f.type),
        sizeLabel: sizeLabel(data.length),
        updatedAt: new Date().toISOString(),
        updatedBy,
        syncState: mirrored(p) ? 'syncing' : 'local',
        previewText: previewFor(f.name, data),
        size: data.length,
        mimeType: f.type || mimeFor(f.name),
        storagePath,
        localModified: new Date().toISOString(),
      });
    }
    const changes = await commit(ctx, created.map((f) => upsert('files', f)), c.req.header('x-strata-client'));
    if (mirrored(p)) mirrorAfterLocalChange(ctx, p.id);
    return c.json({ changes, files: created });
  });

  app.post('/projects/:projectId/folders', async (c) => {
    const p = await project(c.req.param('projectId'));
    const body = z.object({ name: z.string().min(1).max(120), parentId: z.string().nullable().default(null), updatedBy: z.string().max(60).default('Teammate') }).safeParse(await c.req.json().catch(() => null));
    if (!p || !body.success) return c.json({ error: 'Invalid folder' }, 400);
    const folder: DriveFileItem = {
      id: uid('fld'),
      projectId: p.id,
      parentId: body.data.parentId,
      name: body.data.name.trim(),
      kind: 'folder',
      sizeLabel: '0 items',
      updatedAt: new Date().toISOString(),
      updatedBy: body.data.updatedBy,
      syncState: mirrored(p) ? 'syncing' : 'local',
      localModified: new Date().toISOString(),
    };
    const changes = await commit(ctx, [upsert('files', folder)], c.req.header('x-strata-client'));
    if (mirrored(p)) mirrorAfterLocalChange(ctx, p.id);
    return c.json({ changes, folder });
  });

  /** Drag into a folder (or back to the root with parentId null). */
  app.post('/files/:fileId/move', async (c) => {
    const body = z.object({ parentId: z.string().nullable() }).safeParse(await c.req.json().catch(() => null));
    const file = (await ctx.store.get('files', c.req.param('fileId'))) as DriveFileItem | undefined;
    if (!body.success || !file) return c.json({ error: 'Invalid move' }, 400);
    if (body.data.parentId) {
      // Refuse moving a folder into itself or one of its descendants.
      const all = (await ctx.store.all('files')).filter((f) => f.projectId === file.projectId);
      let cur: string | null = body.data.parentId;
      while (cur) {
        if (cur === file.id) return c.json({ error: 'A folder cannot move inside itself' }, 400);
        cur = all.find((f) => f.id === cur)?.parentId ?? null;
      }
    }
    const p = (await project(file.projectId))!;
    // Moving changes the cloud location: re-create it there on the next sync.
    if (file.remoteId && mirrored(p)) await trashRemote(ctx, p, file).catch(() => undefined);
    const moved: DriveFileItem = { ...file, parentId: body.data.parentId, remoteId: undefined, syncState: mirrored(p) ? 'syncing' : file.syncState, localModified: new Date().toISOString() };
    const changes = await commit(ctx, [upsert('files', moved)], c.req.header('x-strata-client'));
    if (mirrored(p)) mirrorAfterLocalChange(ctx, p.id);
    return c.json({ changes });
  });

  app.delete('/files/:fileId', async (c) => {
    const file = (await ctx.store.get('files', c.req.param('fileId'))) as DriveFileItem | undefined;
    if (!file) return c.json({ error: 'File not found' }, 404);
    const p = (await project(file.projectId))!;
    const all = (await ctx.store.all('files')).filter((f) => f.projectId === file.projectId);
    const doomed: DriveFileItem[] = [];
    const collect = (f: DriveFileItem) => {
      doomed.push(f);
      all.filter((x) => x.parentId === f.id).forEach(collect);
    };
    collect(file);
    if (mirrored(p)) await trashRemote(ctx, p, file).catch(() => undefined);
    for (const f of doomed) removeStoredFile(ctx.config.dataDir, p.id, f.storagePath);
    const changes: Change[] = await commit(ctx, doomed.map((f) => del('files', f.id)), c.req.header('x-strata-client'));
    return c.json({ changes });
  });

  /** File bytes for preview and download. Seed files without bytes fall back to their preview text. */
  app.get('/files/:fileId/content', async (c) => {
    const file = (await ctx.store.get('files', c.req.param('fileId'))) as DriveFileItem | undefined;
    if (!file || file.kind === 'folder') return c.notFound();
    const abs = file.storagePath ? storedFilePath(ctx.config.dataDir, file.projectId, file.storagePath) : null;
    const disposition = `${c.req.query('download') ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(file.name)}`;
    const headers: Record<string, string> = { 'content-disposition': disposition, 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff' };
    // Everything except PDFs (which need the browser viewer) renders as a sandboxed, script-free document.
    if (!/\.pdf$/i.test(file.name)) headers['content-security-policy'] = "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:";
    if (!abs) return new Response(file.previewText ?? '', { headers: { ...headers, 'content-type': 'text/plain; charset=utf-8' } });
    // The type comes from the extension, never from the uploader's claimed MIME type.
    return new Response(fs.readFileSync(abs), { headers: { ...headers, 'content-type': mimeFor(file.name) } });
  });

  /** Google Drive for desktop and OneDrive folders on this computer, for one-click mirroring. */
  app.get('/sync-folders', (c) => c.json({ roots: syncRoots(ctx) }));

  app.get('/sync-folders/browse', (c) => {
    try {
      return c.json(browseFolder(c.req.query('path') ?? '', syncRoots(ctx)));
    } catch (e) {
      return c.json({ error: (e as Error).message }, 400);
    }
  });

  app.post('/sync-folders/create', async (c) => {
    const { parent, name } = (await c.req.json().catch(() => ({}))) as { parent?: string; name?: string };
    try {
      const created = createSyncFolder(parent ?? '', name ?? 'Strata', syncRoots(ctx));
      return c.json(browseFolder(created, syncRoots(ctx)));
    } catch (e) {
      return c.json({ error: (e as Error).message }, 400);
    }
  });

  app.post('/projects/:projectId/mirror', async (c) => {
    const { folderUrl } = (await c.req.json().catch(() => ({}))) as { folderUrl?: string };
    if (!folderUrl?.trim()) return c.json({ error: 'Paste a folder link' }, 400);
    if (!(await project(c.req.param('projectId')))) return c.json({ error: 'Project not found' }, 404);
    try {
      const res = await linkMirror(ctx, c.req.param('projectId'), folderUrl.trim());
      return c.json(res);
    } catch (e) {
      return c.json({ error: (e as Error).message }, ((e as { status?: number }).status ?? 500) as 400);
    }
  });

  app.post('/projects/:projectId/mirror/sync', async (c) => {
    if (!(await project(c.req.param('projectId')))) return c.json({ error: 'Project not found' }, 404);
    return c.json(await syncProject(ctx, c.req.param('projectId')));
  });

  app.delete('/projects/:projectId/mirror', async (c) => {
    const p = await project(c.req.param('projectId'));
    if (!p) return c.json({ error: 'Project not found' }, 404);
    const changes = await commit(ctx, [
      upsert('projects', { ...p, cloudMirror: { provider: 'none', folderName: '', folderUrl: '', twoWayEnabled: false, lastSynced: 'Not linked' } }),
    ]);
    return c.json({ changes });
  });

  return app;
}
