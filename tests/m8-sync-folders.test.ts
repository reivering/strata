import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { setSyncRoots } from '../server/integrations/mirror';
import { makeApp } from './helpers';

type T = Awaited<ReturnType<typeof makeApp>>;

async function upload(t: T, projectId: string, name: string, body: string) {
  const form = new FormData();
  form.append('files', new File([body], name, { type: 'text/plain' }));
  const res = await t.app.request(`/api/projects/${projectId}/files/upload`, { method: 'POST', body: form });
  return res.json();
}

/** A fake OneDrive folder with one project folder inside. */
function fakeOneDrive() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'strata-onedrive-')));
  const folder = path.join(root, 'Teenyverse');
  fs.mkdirSync(path.join(folder, 'Specs'), { recursive: true });
  fs.writeFileSync(path.join(folder, 'brief.md'), '# Brief\nFrom the cloud');
  fs.writeFileSync(path.join(folder, 'Specs', 'combat.txt'), 'strike rules');
  fs.writeFileSync(path.join(folder, 'desktop.ini'), 'ignored');
  return { root, folder };
}

describe('mirroring through Google Drive for desktop and OneDrive folders', () => {
  it('lists detected sync folders and browses only inside them', async () => {
    const t = await makeApp();
    const { root, folder } = fakeOneDrive();
    setSyncRoots(t.ctx, [{ source: 'onedrive', label: 'OneDrive', path: root }]);
    expect((await t.get('/api/sync-folders')).data.roots).toHaveLength(1);
    const top = await t.get(`/api/sync-folders/browse?path=${encodeURIComponent(root)}`);
    expect(top.data).toMatchObject({ name: 'OneDrive', parent: null, source: 'onedrive' });
    expect(top.data.folders.map((f: { name: string }) => f.name)).toEqual(['Teenyverse']);
    const inner = await t.get(`/api/sync-folders/browse?path=${encodeURIComponent(folder)}`);
    expect(inner.data.parent).toBe(root);
    expect((await t.get(`/api/sync-folders/browse?path=${encodeURIComponent(os.tmpdir())}`)).status).toBe(400);
  });

  it('links a folder with one click and syncs both ways', async () => {
    const t = await makeApp();
    const { root, folder } = fakeOneDrive();
    setSyncRoots(t.ctx, [{ source: 'onedrive', label: 'OneDrive', path: root }]);

    const link = await t.post('/api/projects/new-project/mirror', { folderUrl: folder });
    expect(link.status).toBe(200);
    expect(link.data.project.cloudMirror).toMatchObject({ provider: 'local-folder', localSource: 'onedrive', folderName: 'Teenyverse' });
    await t.settle();

    const files = (await t.get('/api/workspace')).data.files.filter((f: { projectId: string }) => f.projectId === 'new-project');
    const names = files.map((f: { name: string }) => f.name);
    expect(names).toEqual(expect.arrayContaining(['brief.md', 'Specs', 'combat.txt']));
    expect(names).not.toContain('desktop.ini');
    expect(files.find((f: { name: string }) => f.name === 'brief.md').updatedBy).toBe('OneDrive');

    await upload(t, 'new-project', 'from-strata.txt', 'made in Strata');
    await new Promise((r) => setTimeout(r, 1700));
    await t.settle();
    expect(fs.readFileSync(path.join(folder, 'from-strata.txt'), 'utf8')).toBe('made in Strata');

    fs.writeFileSync(path.join(folder, 'added-in-onedrive.txt'), 'hello');
    await t.post('/api/projects/new-project/mirror/sync');
    const after = (await t.get('/api/workspace')).data.files.map((f: { name: string }) => f.name);
    expect(after).toContain('added-in-onedrive.txt');
  });

  it('refuses folders outside Google Drive and OneDrive', async () => {
    const t = await makeApp();
    const { root } = fakeOneDrive();
    setSyncRoots(t.ctx, [{ source: 'onedrive', label: 'OneDrive', path: root }]);
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'strata-outside-'));
    const res = await t.post('/api/projects/new-project/mirror', { folderUrl: outside });
    expect(res.status).toBe(400);
    const sneaky = await t.post('/api/projects/new-project/mirror', { folderUrl: path.join(root, '..') });
    expect(sneaky.status).toBe(400);
  });

  it('shows a found sync folder in the connector status instead of asking for an OAuth app', async () => {
    const t = await makeApp();
    const { root } = fakeOneDrive();
    setSyncRoots(t.ctx, [{ source: 'onedrive', label: 'OneDrive', path: root }]);
    const ms = (await t.get('/api/auth/status')).data.providers.find((p: { key: string }) => p.key === 'microsoft');
    expect(ms.syncFolder).toBe(root);
    expect(ms.detail).toContain('no sign-in needed');
  });
});

describe('creating a project folder inside a sync root', () => {
  it('creates the folder inside the root and never outside it', async () => {
    const t = await makeApp();
    const { root } = fakeOneDrive();
    setSyncRoots(t.ctx, [{ source: 'onedrive', label: 'OneDrive', path: root }]);
    const made = await t.post('/api/sync-folders/create', { parent: root, name: 'Teeny: verse?' });
    expect(made.status).toBe(200);
    expect(made.data.path).toBe(path.join(root, 'Teeny verse'));
    const dots = await t.post('/api/sync-folders/create', { parent: root, name: '..' });
    expect(dots.data.path).toBe(path.join(root, 'Strata'));
    expect((await t.post('/api/sync-folders/create', { parent: os.tmpdir(), name: 'x' })).status).toBe(400);
  });
});
