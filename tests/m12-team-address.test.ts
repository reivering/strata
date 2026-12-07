import { describe, expect, it } from 'vitest';
import { makeApp } from './helpers';

type T = Awaited<ReturnType<typeof makeApp>>;
const OWNER = { name: 'Ana Owner', email: 'ana@example.com', password: 'correct horse' };

async function req(t: T, method: string, url: string, opts: { cookie?: string; body?: unknown } = {}) {
  const headers: Record<string, string> = { host: 'localhost:5173' };
  if (opts.cookie) headers.cookie = opts.cookie;
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  const res = await t.app.request(url, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) });
  return { status: res.status, data: (await res.json().catch(() => ({}))) as any, cookie: res.headers.get('set-cookie')?.split(';')[0] }; // eslint-disable-line @typescript-eslint/no-explicit-any
}

/** A fetch that answers /api/health at one address with the given instance id. */
function healthAt(address: string, instance: () => string): typeof fetch {
  return (async (url: string) => {
    if (String(url) === `${address}/api/health`) return new Response(JSON.stringify({ ok: true, instance: instance() }), { headers: { 'content-type': 'application/json' } });
    throw new Error('ECONNREFUSED');
  }) as unknown as typeof fetch;
}

async function teamApp(opts: Parameters<typeof makeApp>[0] = {}) {
  const t = await makeApp(opts);
  const owner = (await req(t, 'POST', '/api/access/claim', { body: OWNER })).cookie!;
  expect((await req(t, 'POST', '/api/access/workspace', { cookie: owner, body: { name: 'Studio', mode: 'team' } })).status).toBe(200);
  return { t, owner };
}

describe('where the team opens Strata', () => {
  it('saves the address after checking it reaches this instance, and reads it back', async () => {
    let t!: T;
    const fetchFn = healthAt('https://strata.example.com', () => t.ctx.address.instanceId);
    const made = await teamApp({ fetch: fetchFn });
    t = made.t;
    const saved = await req(t, 'POST', '/api/access/address', { cookie: made.owner, body: { reach: 'server', url: 'strata.example.com/' } });
    expect(saved.status).toBe(422);
    const ok = await req(t, 'POST', '/api/access/address', { cookie: made.owner, body: { reach: 'server', url: 'https://strata.example.com/' } });
    expect(ok.status).toBe(200);
    expect(ok.data).toMatchObject({ url: 'https://strata.example.com', locked: false, reach: 'server', isLocal: false });
    expect((await req(t, 'GET', '/api/access/address', { cookie: made.owner })).data.url).toBe('https://strata.example.com');
    expect(t.ctx.config.publicUrl).toBe('https://strata.example.com');
    expect((await req(t, 'GET', '/api/access/session', { cookie: made.owner })).data.address).toMatchObject({ url: 'https://strata.example.com', isLocal: false });
  });

  it('rejects an address that opens a different Strata', async () => {
    const { t, owner } = await teamApp({ fetch: healthAt('https://other.example.com', () => 'someone-else') });
    const res = await req(t, 'POST', '/api/access/address', { cookie: owner, body: { reach: 'server', url: 'https://other.example.com' } });
    expect(res.status).toBe(422);
    expect(res.data.error).toMatch(/different Strata/);
    expect((await req(t, 'GET', '/api/access/address', { cookie: owner })).data.isLocal).toBe(true);
  });

  it('lets STRATA_PUBLIC_URL override the setting and locks it', async () => {
    const { t, owner } = await teamApp({ config: { env: { STRATA_PUBLIC_URL: 'https://team.example.com/' } } });
    const info = (await req(t, 'GET', '/api/access/address', { cookie: owner })).data;
    expect(info).toMatchObject({ url: 'https://team.example.com', locked: true });
    expect((await req(t, 'POST', '/api/access/address', { cookie: owner, body: { reach: 'server', url: 'https://x.example.com' } })).status).toBe(409);
  });

  it('builds invite links on the saved address', async () => {
    let t!: T;
    const made = await teamApp({ fetch: healthAt('http://my-pc.tail1234.ts.net:5173', () => t.ctx.address.instanceId) });
    t = made.t;
    expect((await req(t, 'POST', '/api/access/address', { cookie: made.owner, body: { reach: 'tailscale', url: 'http://my-pc.tail1234.ts.net:5173' } })).status).toBe(200);
    const invite = await req(t, 'POST', '/api/access/invites', { cookie: made.owner, body: {} });
    expect(invite.status).toBe(200);
    expect(invite.data.link).toBe(`http://my-pc.tail1234.ts.net:5173/invite/${invite.data.token}`);
  });

  it('blocks invites while the address is localhost, and in solo mode', async () => {
    const { t, owner } = await teamApp();
    const res = await req(t, 'POST', '/api/access/invites', { cookie: owner, body: {} });
    expect(res.status).toBe(409);
    expect(res.data.code).toBe('address-local');
    expect(res.data.error).toMatch(/only opens on this computer/);
    await req(t, 'POST', '/api/access/workspace', { cookie: owner, body: { mode: 'local' } });
    expect((await req(t, 'POST', '/api/access/invites', { cookie: owner, body: {} })).data.code).toBe('solo');
  });

  it('offers the Tailscale name this computer has', async () => {
    const { t, owner } = await teamApp({ tailscaleStatus: async () => ({ found: true, running: true, dnsName: 'my-pc.tail1234.ts.net', httpsUrl: 'https://my-pc.tail1234.ts.net', directUrl: 'http://my-pc.tail1234.ts.net:8790', suggested: 'https://my-pc.tail1234.ts.net' }) });
    const info = (await req(t, 'GET', '/api/access/address', { cookie: owner })).data;
    expect(info.tailscale).toMatchObject({ found: true, suggested: 'https://my-pc.tail1234.ts.net' });
  });

  it('auto-enables Tailscale HTTPS when requested, and falls back cleanly when Serve is disabled', async () => {
    let t!: T;
    let serveOn = false;
    const made = await teamApp({
      fetch: (async (url: string) => {
        if (serveOn && String(url) === 'https://any-user.tail9999.ts.net/api/health') {
          return new Response(JSON.stringify({ ok: true, instance: t.ctx.address.instanceId }), { headers: { 'content-type': 'application/json' } });
        }
        throw new Error('ECONNREFUSED');
      }) as unknown as typeof fetch,
      tailscaleStatus: async () => ({
        found: true,
        running: true,
        dnsName: 'any-user.tail9999.ts.net',
        httpsUrl: 'https://any-user.tail9999.ts.net',
        directUrl: 'http://any-user.tail9999.ts.net:8790',
        suggested: 'https://any-user.tail9999.ts.net',
      }),
    });
    t = made.t;
    t.ctx.share.ensureWebBuild = async () => undefined;
    // Simulate Tailscale Serve not yet enabled on the user's tailnet
    t.ctx.share.startTailscale = async () => {
      throw Object.assign(new Error('Tailscale Serve is not enabled on your tailnet yet.'), {
        enableServeUrl: 'https://login.tailscale.com/f/serve?node=abc',
      });
    };
    const disabled = await req(t, 'POST', '/api/access/address', {
      cookie: made.owner,
      body: { reach: 'tailscale', url: 'https://any-user.tail9999.ts.net', autoEnable: true },
    });
    expect(disabled.status).toBe(422);
    expect(disabled.data.enableServeUrl).toBe('https://login.tailscale.com/f/serve?node=abc');
    expect(disabled.data.canFallbackDirect).toBe(true);
    expect(disabled.data.directUrl).toBe('http://any-user.tail9999.ts.net:8790');

    // Now simulate Tailscale Serve succeeding and exposing /api/health
    t.ctx.share.startTailscale = async () => {
      serveOn = true;
      return 'https://any-user.tail9999.ts.net';
    };
    const enabled = await req(t, 'POST', '/api/access/address', {
      cookie: made.owner,
      body: { reach: 'tailscale', url: 'https://any-user.tail9999.ts.net', autoEnable: true },
    });
    expect(enabled.status).toBe(200);
    expect(enabled.data).toMatchObject({ url: 'https://any-user.tail9999.ts.net', reach: 'tailscale', isLocal: false, insecure: false });
  });
});

describe('a fresh install', () => {
  it('starts empty, and the example is there only when asked for', async () => {
    const t = await makeApp({ seed: 'none' });
    const ws = (await req(t, 'GET', '/api/workspace')).data;
    expect(ws.projects).toHaveLength(0);
    expect(ws.members ?? []).toHaveLength(0);
    const ex = await req(t, 'POST', '/api/example', { body: {} });
    expect(ex.status).toBe(200);
    const after = (await req(t, 'GET', '/api/workspace')).data;
    expect(after.projects.map((p: { name: string }) => p.name)).toEqual(['Example canvas']);
  });

  it('records the onboarding choices', async () => {
    const t = await makeApp({ seed: 'none' });
    const owner = (await req(t, 'POST', '/api/access/claim', { body: OWNER })).cookie!;
    expect((await req(t, 'GET', '/api/access/session', { cookie: owner })).data.needsSetup).toBe(true);
    await req(t, 'POST', '/api/access/workspace', { cookie: owner, body: { name: 'Studio', mode: 'local', setupDone: true } });
    const s = (await req(t, 'GET', '/api/access/session', { cookie: owner })).data;
    expect(s).toMatchObject({ needsSetup: false, workspaceName: 'Studio', mode: 'local' });
  });
});
