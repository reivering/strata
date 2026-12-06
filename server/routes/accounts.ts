import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context';
import { actorId, memberName, ownerMemberId } from '../inbox';

/** Codex device sign-ins in progress, by account id. */
const logins = new Map<string, { state: 'waiting' | 'done' | 'failed'; url?: string; code?: string; error?: string }>();

/** Pull the sign-in page and one-time code out of `codex login --device-auth` output. */
export function parseDeviceAuth(text: string): { url?: string; code?: string } {
  const clean = text.replace(/\x1b\[[0-9;]*m/g, '');
  const url = clean.match(/https:\/\/\S+/)?.[0]?.replace(/[).,]+$/, '');
  const code = clean.match(/\b([A-Z0-9]{4}-[A-Z0-9]{4,5})\b/)?.[1];
  return { url, code };
}

export function accountRoutes(ctx: AppContext, opts: { spawnCodex?: (home: string) => ReturnType<typeof spawn> } = {}) {
  const app = new Hono();
  const isOwner = async (me: string) => me === (await ownerMemberId(ctx));

  app.get('/ai-accounts', async (c) => {
    const me = await actorId(ctx, c);
    return c.json({ accounts: await ctx.accounts.visible(me, await isOwner(me)), me });
  });

  /** Add an account. Personal accounts are used for your own runs first; shared ones serve everyone. */
  app.post('/ai-accounts', async (c) => {
    const body = z
      .object({
        provider: z.enum(['claude', 'codex', 'gemini']),
        kind: z.enum(['api-key', 'claude-token', 'codex-home']),
        label: z.string().max(60).optional(),
        secret: z.string().max(4000).optional(),
        personal: z.boolean().default(false),
      })
      .safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'Invalid account' }, 400);
    const { provider, kind, secret, personal, label } = body.data;
    if (kind === 'claude-token' && provider !== 'claude') return c.json({ error: 'Subscription tokens are for Claude' }, 400);
    if (kind === 'codex-home' && provider !== 'codex') return c.json({ error: 'Device sign-in is for ChatGPT' }, 400);
    if (kind === 'api-key' && !secret?.trim()) return c.json({ error: 'Paste the API key' }, 400);
    const me = await actorId(ctx, c);
    const team = (await ctx.access.mode()) !== 'local';
    if (!personal && team && !(await isOwner(me))) return c.json({ error: 'Only the owner can add shared accounts. Add it as your own instead.' }, 403);
    let finalLabel = label?.trim();
    if (!finalLabel) {
      const provName = provider === 'codex' ? 'ChatGPT' : provider === 'gemini' ? 'Gemini' : 'Claude';
      const who = personal ? (await memberName(ctx, me).catch(() => '')).split(/\s+/)[0] : '';
      finalLabel = who ? `${who}'s ${provName}` : team ? `Team ${provName}` : provName;
    }
    const account = await ctx.accounts.add({ provider, kind, label: finalLabel, secret, memberId: personal ? me : undefined });
    return c.json({ account: ctx.accounts.view(account) });
  });

  app.delete('/ai-accounts/:id', async (c) => {
    const a = await ctx.accounts.get(c.req.param('id'));
    if (!a) return c.json({ error: 'Account not found' }, 404);
    const me = await actorId(ctx, c);
    if (a.memberId !== me && !(await isOwner(me))) return c.json({ error: 'Only its owner can remove this account' }, 403);
    await ctx.accounts.remove(a.id);
    if (a.home) fs.rmSync(a.home, { recursive: true, force: true });
    return c.json({ ok: true });
  });

  /** Start `codex login --device-auth` in the account's own folder and hand back the page and code. */
  app.post('/ai-accounts/:id/codex-login', async (c) => {
    const a = await ctx.accounts.get(c.req.param('id'));
    if (!a || a.kind !== 'codex-home' || !a.home) return c.json({ error: 'Account not found' }, 404);
    const me = await actorId(ctx, c);
    if (a.memberId && a.memberId !== me && !(await isOwner(me))) return c.json({ error: 'Only its owner can sign this account in' }, 403);
    fs.mkdirSync(a.home, { recursive: true });
    const state: { state: 'waiting' | 'done' | 'failed'; url?: string; code?: string; error?: string } = { state: 'waiting' };
    logins.set(a.id, state);
    let out = '';
    const child = opts.spawnCodex
      ? opts.spawnCodex(a.home)
      : spawn('codex', ['login', '--device-auth'], { env: { ...process.env, CODEX_HOME: a.home }, windowsHide: true, shell: process.platform === 'win32' });
    const onData = (d: Buffer | string) => {
      out += d.toString();
      Object.assign(state, Object.fromEntries(Object.entries(parseDeviceAuth(out)).filter(([, v]) => v)));
    };
    child.stdout?.on('data', onData);
    child.stderr?.on('data', onData);
    child.on('error', (e) => Object.assign(state, { state: 'failed', error: `Codex CLI not found: ${e.message}` }));
    child.on('close', (code) => {
      if (state.state !== 'waiting') return;
      Object.assign(state, code === 0 ? { state: 'done' } : { state: 'failed', error: out.trim().split('\n').pop()?.slice(0, 200) || `codex exited with ${code}` });
    });
    // Give the CLI a moment to print the page and code.
    for (let i = 0; i < 40 && state.state === 'waiting' && !state.code; i++) await new Promise((r) => setTimeout(r, 100));
    return c.json(state);
  });

  app.get('/ai-accounts/:id/codex-login', async (c) => {
    const s = logins.get(c.req.param('id'));
    if (!s) return c.json({ state: 'idle' });
    return c.json(s);
  });

  /** Start `claude setup-token` so the user can click the browser OAuth URL directly and Strata saves the token automatically. */
  app.post('/ai-accounts/:id/claude-login', async (c) => {
    const a = await ctx.accounts.get(c.req.param('id'));
    if (!a || a.kind !== 'claude-token') return c.json({ error: 'Account not found' }, 404);
    const me = await actorId(ctx, c);
    if (a.memberId && a.memberId !== me && !(await isOwner(me))) return c.json({ error: 'Only its owner can sign this account in' }, 403);
    const state: { state: 'waiting' | 'done' | 'failed'; url?: string; code?: string; error?: string } = { state: 'waiting' };
    logins.set(a.id, state);
    let out = '';
    const child = spawn('claude', ['setup-token'], { env: { ...process.env }, windowsHide: true, shell: process.platform === 'win32' });
    const onData = (d: Buffer | string) => {
      out += d.toString();
      const clean = out.replace(/\x1b\[[0-9;]*m/g, '');
      const urlMatch = clean.match(/https:\/\/(?:claude\.ai|console\.anthropic\.com)\/\S+/);
      if (urlMatch && !state.url) state.url = urlMatch[0].replace(/[).,]+$/, '');
      const tokMatch = clean.match(/\b(sk-ant-oat[A-Za-z0-9_-]{20,})\b/);
      if (tokMatch && state.state === 'waiting') {
        void ctx.accounts.setSecret(a.id, tokMatch[1]).then(() => {
          Object.assign(state, { state: 'done' });
        });
      }
    };
    child.stdout?.on('data', onData);
    child.stderr?.on('data', onData);
    child.on('error', (e) => Object.assign(state, { state: 'failed', error: `Claude CLI not found: ${e.message}` }));
    child.on('close', (code) => {
      if (state.state !== 'waiting') return;
      const clean = out.replace(/\x1b\[[0-9;]*m/g, '');
      const tokMatch = clean.match(/\b(sk-ant-oat[A-Za-z0-9_-]{20,})\b/);
      if (tokMatch) {
        void ctx.accounts.setSecret(a.id, tokMatch[1]).then(() => Object.assign(state, { state: 'done' }));
        return;
      }
      Object.assign(state, {
        state: 'failed',
        error: clean.trim().split('\n').pop()?.slice(0, 220) || `claude setup-token exited with ${code}`,
      });
    });
    for (let i = 0; i < 40 && state.state === 'waiting' && !state.url; i++) await new Promise((r) => setTimeout(r, 100));
    return c.json(state);
  });

  app.get('/ai-accounts/:id/claude-login', async (c) => {
    const s = logins.get(c.req.param('id'));
    if (!s) return c.json({ state: 'idle' });
    return c.json(s);
  });

  /** Save a pasted token onto an existing claude-token account (fallback if browser OAuth printed it manually). */
  app.post('/ai-accounts/:id/token', async (c) => {
    const a = await ctx.accounts.get(c.req.param('id'));
    if (!a || a.kind !== 'claude-token') return c.json({ error: 'Account not found' }, 404);
    const me = await actorId(ctx, c);
    if (a.memberId && a.memberId !== me && !(await isOwner(me))) return c.json({ error: 'Only its owner can update this account' }, 403);
    const body = z.object({ secret: z.string().trim().min(10).max(4000) }).safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'Paste the token from claude setup-token' }, 400);
    await ctx.accounts.setSecret(a.id, body.data.secret);
    logins.set(a.id, { state: 'done' });
    const updated = (await ctx.accounts.get(a.id))!;
    return c.json({ account: ctx.accounts.view(updated) });
  });

  return app;
}
