import { describe, expect, it } from 'vitest';
import { makeApp } from './helpers';
import { Orchestrator } from '../server/runners/orchestrator';
import { actingMember, limitEnds } from '../server/runners/accounts';
import { parseDeviceAuth } from '../server/routes/accounts';

const ok = (text: string) =>
  new Response(`data: ${JSON.stringify({ type: 'content_block_delta', delta: { type: 'text_delta', text } })}\n\n`, { headers: { 'content-type': 'text/event-stream' } });

/** Anthropic stand-in: keys listed in `limited` answer 429, the rest answer with their own name. */
function fakeAnthropic(limited: Set<string>, seen: string[]) {
  return (async (_url: string, init: RequestInit) => {
    const key = String((init.headers as Record<string, string>)['x-api-key']);
    seen.push(key);
    if (limited.has(key)) return new Response('{"error":{"type":"rate_limit_error","message":"rate limit, retry after 120"}}', { status: 429 });
    return ok(`answered by ${key}`);
  }) as unknown as typeof fetch;
}

async function setup(limited: string[] = []) {
  const seen: string[] = [];
  const f = fakeAnthropic(new Set(limited), seen);
  const t = await makeApp({ fetch: f, config: { runnerMode: 'auto', env: {} } });
  const orch = new Orchestrator(t.ctx.auth, t.ctx.config, f, async () => ({}), t.ctx.accounts);
  return { t, orch, seen };
}

describe('several AI accounts per provider', () => {
  it('moves to the next account when one hits its limit and shows real status', async () => {
    const { t, orch, seen } = await setup(['key-a']);
    const a = await t.post('/api/ai-accounts', { provider: 'claude', kind: 'api-key', secret: 'key-a', label: 'Work' });
    expect(a.status).toBe(200);
    expect(a.data.account.hint).toBe('ends in ey-a');
    expect(JSON.stringify(a.data)).not.toContain('"key-a"');
    await t.post('/api/ai-accounts', { provider: 'claude', kind: 'api-key', secret: 'key-b' });

    const res = await orch.run({ runnerId: 'claude-opus', prompt: 'hi' });
    expect(res.text).toBe('answered by key-b');
    expect(seen).toEqual(['key-a', 'key-b']);

    const limitedA = (await t.ctx.accounts.all()).find((x) => x.secret === 'key-a')!;
    expect(limitedA.limitedUntil! - Date.now()).toBeGreaterThan(100_000);
    let status = (await orch.runners()).find((r) => r.id === 'claude-opus')!;
    expect(status).toMatchObject({ available: true, accounts: 2 });
    expect(status.limitedUntil).toBeUndefined();

    // The next run skips the limited account.
    seen.length = 0;
    await orch.run({ runnerId: 'claude-opus', prompt: 'again' });
    expect(seen).toEqual(['key-b']);

    // Once every account is at its limit, status says until when.
    await t.ctx.accounts.markLimited((await t.ctx.accounts.all()).find((x) => x.secret === 'key-b')!.id, 'claude', Date.now() + 600_000);
    status = (await orch.runners()).find((r) => r.id === 'claude-opus')!;
    expect(status.limitedUntil).toBeTruthy();
  });

  it('tries your own accounts before shared ones', async () => {
    const { t, orch, seen } = await setup();
    await t.ctx.accounts.add({ provider: 'claude', kind: 'api-key', secret: 'shared-key' });
    await t.ctx.accounts.add({ provider: 'claude', kind: 'api-key', secret: 'nuha-key', memberId: 'nuha' });
    const mine = await actingMember.run('nuha', () => orch.run({ runnerId: 'claude-opus', prompt: 'hi' }));
    expect(mine.text).toBe('answered by nuha-key');
    const theirs = await orch.run({ runnerId: 'claude-opus', prompt: 'hi', memberId: 'jaime' });
    expect(theirs.text).toBe('answered by shared-key');
    expect(seen).toEqual(['nuha-key', 'shared-key']);
  });

  it('only the owner adds shared accounts in team mode, and people see only their own and shared ones', async () => {
    const { t } = await setup();
    await t.ctx.store.setSetting('accessMode', 'team');
    await t.ctx.accounts.add({ provider: 'gemini', kind: 'api-key', secret: 'g-nuha', memberId: 'nuha' });
    const owner = await t.get('/api/ai-accounts');
    expect(owner.data.accounts).toHaveLength(1);
    expect(JSON.stringify(owner.data)).not.toContain('g-nuha');
    const views = await t.ctx.accounts.visible('jaime', false);
    expect(views).toHaveLength(0);
  });

  it('checks what each kind of account needs', async () => {
    const { t } = await setup();
    expect((await t.post('/api/ai-accounts', { provider: 'claude', kind: 'api-key' })).status).toBe(400);
    expect((await t.post('/api/ai-accounts', { provider: 'codex', kind: 'claude-token', secret: 'x' })).status).toBe(400);
    const codex = await t.post('/api/ai-accounts', { provider: 'codex', kind: 'codex-home' });
    expect(codex.status).toBe(200);
    expect(codex.data.account.ready).toBe(false);
    expect((await t.del(`/api/ai-accounts/${codex.data.account.id}`)).status).toBe(200);
    expect(await t.ctx.accounts.all()).toHaveLength(0);
  });

  it('reads when a limit lifts and the device sign-in code', () => {
    const now = 1_000_000;
    expect(limitEnds('retry-after: 30', now)).toBe(now + 30_000);
    expect(limitEnds('Usage limit reached. Try again in 2 hours.', now)).toBe(now + 7_200_000);
    expect(limitEnds('quota', now)).toBe(now + 3_600_000);
    expect(parseDeviceAuth('Open \x1b[1mhttps://auth.openai.com/codex/device\x1b[0m and enter code ABCD-12345.')).toEqual({ url: 'https://auth.openai.com/codex/device', code: 'ABCD-12345' });
  });
});
