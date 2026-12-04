import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp, type CreateOptions } from '../server/app';
import { settle } from '../server/context';
import { loadSample } from './fixtures/sample';

export async function makeApp(opts: CreateOptions & { sample?: boolean } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'strata-test-'));
  const { app, ctx } = await createApp({
    ...opts,
    config: {
      root: path.resolve(__dirname, '..'),
      dataDir: dir,
      dbUrl: `file:${path.join(dir, 'test.db').replace(/\\/g, '/')}`,
      runnerMode: 'local',
      publicUrl: 'http://localhost:5173',
      env: {},
      ...(opts.config ?? {}),
    },
    detectCli: opts.detectCli ?? (async () => ({ ok: false, version: '' })),
  });
  // Sign in as the workspace owner, then load the fixture projects owned by that member.
  const setup = await app.request('/api/setup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Jaime', role: 'Product designer' }) });
  const cookie = setup.headers.get('set-cookie')!.split(';')[0];
  const owner = ((await setup.json()) as { member: { id: string } }).member;
  if (opts.sample !== false) await loadSample(ctx.store, owner.id);
  const signedIn = {
    request: (input: string, init: RequestInit = {}) => app.request(input, { ...init, headers: { cookie, ...(init.headers as Record<string, string>) } }),
  };
  const json = async (method: string, url: string, body?: unknown) => {
    const res = await signedIn.request(url, {
      method,
      headers: body === undefined ? {} : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let data: any; // eslint-disable-line @typescript-eslint/no-explicit-any
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
    return { status: res.status, data, res };
  };
  return {
    app: signedIn,
    raw: app,
    owner,
    cookie,
    ctx,
    dir,
    get: (url: string) => json('GET', url),
    post: (url: string, body?: unknown) => json('POST', url, body ?? {}),
    put: (url: string, body: unknown) => json('PUT', url, body),
    del: (url: string) => json('DELETE', url),
    settle: () => settle(ctx),
  };
}
