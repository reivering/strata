import fs from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context';
import { actorId, memberName, ownerMemberId } from '../inbox';

/** Codex device sign-ins in progress, by account id. */
const logins = new Map<string, { state: 'waiting' | 'done' | 'failed'; url?: string; code?: string; error?: string }>();

/** Claude OAuth PKCE sessions in progress, by account id. */
const claudePkce = new Map<string, { verifier: string; state: string; url: string; createdAt: number }>();

const CLAUDE_OAUTH_CLIENT_ID = '9d1c250a-e61b-44d9-88ed-5944d1962f5e';
const CLAUDE_OAUTH_AUTHORIZE_URL = 'https://claude.ai/oauth/authorize';
const CLAUDE_OAUTH_REDIRECT_URI = 'https://console.anthropic.com/oauth/code/callback';
const CLAUDE_OAUTH_TOKEN_URL = 'https://console.anthropic.com/v1/oauth/token';
const CLAUDE_OAUTH_SCOPES = 'org:create_api_key user:profile user:inference';

function buildClaudePkce(): { verifier: string; state: string; url: string } {
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const state = randomBytes(24).toString('base64url');
  const params = new URLSearchParams({
    code: 'true',
    client_id: CLAUDE_OAUTH_CLIENT_ID,
    response_type: 'code',
    redirect_uri: CLAUDE_OAUTH_REDIRECT_URI,
    scope: CLAUDE_OAUTH_SCOPES,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state,
  });
  return { verifier, state, url: `${CLAUDE_OAUTH_AUTHORIZE_URL}?${params.toString()}` };
}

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

  /** Update an account's display name or sharing scope (Just me vs Team shared). */
  app.patch('/ai-accounts/:id', async (c) => {
    const a = await ctx.accounts.get(c.req.param('id'));
    if (!a) return c.json({ error: 'Account not found' }, 404);
    const me = await actorId(ctx, c);
    const owner = await isOwner(me);
    if (a.memberId !== me && !owner) return c.json({ error: 'Only its owner can edit this account' }, 403);
    const body = z
      .object({ label: z.string().trim().min(1).max(60).optional(), personal: z.boolean().optional() })
      .safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'Invalid update' }, 400);
    if (body.data.personal === false && !owner) {
      return c.json({ error: 'Only the workspace owner can share an account with the team' }, 403);
    }
    const updated = await ctx.accounts.update(a.id, {
      ...(body.data.label ? { label: body.data.label } : {}),
      ...(body.data.personal !== undefined ? { memberId: body.data.personal ? a.memberId ?? me : null } : {}),
    });
    return c.json({ account: updated ? ctx.accounts.view(updated) : null });
  });

  app.delete('/ai-accounts/:id', async (c) => {
    const a = await ctx.accounts.get(c.req.param('id'));
    if (!a) return c.json({ error: 'Account not found' }, 404);
    const me = await actorId(ctx, c);
    if (a.memberId !== me && !(await isOwner(me))) return c.json({ error: 'Only its owner can remove this account' }, 403);
    await ctx.accounts.remove(a.id);
    if (a.home) fs.rmSync(a.home, { recursive: true, force: true });
    logins.delete(a.id);
    claudePkce.delete(a.id);
    return c.json({ ok: true });
  });

  /** Start `codex login --device-auth` in the account's own folder and hand back the page and verification code. */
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
    for (let i = 0; i < 40 && state.state === 'waiting' && !state.code; i++) await new Promise((r) => setTimeout(r, 100));
    return c.json(state);
  });

  app.get('/ai-accounts/:id/codex-login', async (c) => {
    const a = await ctx.accounts.get(c.req.param('id'));
    if (a && ctx.accounts.view(a).ready) {
      return c.json({ state: 'done' });
    }
    const s = logins.get(c.req.param('id'));
    if (!s) return c.json({ state: 'idle' });
    return c.json(s);
  });

  /** Paperclip-style Claude OAuth Step 1: immediately generate PKCE authorization URL (no CLI hang). */
  app.post('/ai-accounts/:id/claude-login', async (c) => {
    const a = await ctx.accounts.get(c.req.param('id'));
    if (!a || a.kind !== 'claude-token') return c.json({ error: 'Account not found' }, 404);
    const me = await actorId(ctx, c);
    if (a.memberId && a.memberId !== me && !(await isOwner(me))) return c.json({ error: 'Only its owner can sign this account in' }, 403);
    const pkce = buildClaudePkce();
    claudePkce.set(a.id, { ...pkce, createdAt: Date.now() });
    const state = { state: 'waiting' as const, url: pkce.url };
    logins.set(a.id, state);
    return c.json(state);
  });

  app.get('/ai-accounts/:id/claude-login', async (c) => {
    const a = await ctx.accounts.get(c.req.param('id'));
    if (a && ctx.accounts.view(a).ready) return c.json({ state: 'done' });
    const pkce = claudePkce.get(c.req.param('id'));
    if (pkce) return c.json({ state: 'waiting', url: pkce.url });
    const s = logins.get(c.req.param('id'));
    return c.json(s ?? { state: 'idle' });
  });

  /** Paperclip-style Claude OAuth Step 2: exchange pasted authorization code (or accept a direct sk-ant-oat token). */
  app.post('/ai-accounts/:id/claude-exchange', async (c) => {
    const a = await ctx.accounts.get(c.req.param('id'));
    if (!a || a.kind !== 'claude-token') return c.json({ error: 'Account not found' }, 404);
    const me = await actorId(ctx, c);
    if (a.memberId && a.memberId !== me && !(await isOwner(me))) return c.json({ error: 'Only its owner can update this account' }, 403);
    const body = z.object({ code: z.string().trim().min(6).max(4000) }).safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'Paste the authorization code from Claude' }, 400);

    const raw = body.data.code.trim();
    // Direct OAuth token fallback (from `claude setup-token`)
    if (/^sk-ant-oat/i.test(raw)) {
      await ctx.accounts.setSecret(a.id, raw);
      claudePkce.delete(a.id);
      logins.set(a.id, { state: 'done' });
      const updated = (await ctx.accounts.get(a.id))!;
      return c.json({ state: 'done', account: ctx.accounts.view(updated) });
    }

    const session = claudePkce.get(a.id);
    if (!session || Date.now() - session.createdAt > 15 * 60_000) {
      return c.json({ error: 'This sign-in session expired. Click Start sign-in again.' }, 400);
    }

    // Anthropic callback displays `<code>#<state>` (or sometimes just `<code>`)
    const [authCode, pastedState] = raw.split('#');
    const res = await ctx.fetch(CLAUDE_OAUTH_TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        grant_type: 'authorization_code',
        client_id: CLAUDE_OAUTH_CLIENT_ID,
        code: authCode.trim(),
        state: (pastedState || session.state).trim(),
        redirect_uri: CLAUDE_OAUTH_REDIRECT_URI,
        code_verifier: session.verifier,
      }),
    });
    const text = await res.text();
    let parsed: { access_token?: string; error?: string; error_description?: string } = {};
    try {
      parsed = JSON.parse(text);
    } catch {
      /* raw text */
    }
    if (!res.ok || !parsed.access_token) {
      return c.json(
        { error: parsed.error_description || parsed.error || `Anthropic rejected the code (${res.status}). Start sign-in again.` },
        400
      );
    }
    await ctx.accounts.setSecret(a.id, parsed.access_token);
    claudePkce.delete(a.id);
    logins.set(a.id, { state: 'done' });
    const updated = (await ctx.accounts.get(a.id))!;
    return c.json({ state: 'done', account: ctx.accounts.view(updated) });
  });

  /** Save a pasted token directly onto an existing claude-token account. */
  app.post('/ai-accounts/:id/token', async (c) => {
    const a = await ctx.accounts.get(c.req.param('id'));
    if (!a || a.kind !== 'claude-token') return c.json({ error: 'Account not found' }, 404);
    const me = await actorId(ctx, c);
    if (a.memberId && a.memberId !== me && !(await isOwner(me))) return c.json({ error: 'Only its owner can update this account' }, 403);
    const body = z.object({ secret: z.string().trim().min(10).max(4000) }).safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'Paste the token from Claude' }, 400);
    await ctx.accounts.setSecret(a.id, body.data.secret);
    logins.set(a.id, { state: 'done' });
    const updated = (await ctx.accounts.get(a.id))!;
    return c.json({ account: ctx.accounts.view(updated) });
  });

  return app;
}
