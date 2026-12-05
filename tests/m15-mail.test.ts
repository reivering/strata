import { describe, expect, it } from 'vitest';
import { makeApp } from './helpers';
import type { MailSettings } from '../server/access/mail';

type T = Awaited<ReturnType<typeof makeApp>>;
const OWNER = { name: 'Ana Owner', email: 'ana@example.com', password: 'correct horse' };

async function req(t: T, method: string, url: string, opts: { cookie?: string; body?: unknown } = {}) {
  const headers: Record<string, string> = { host: 'localhost:5173' };
  if (opts.cookie) headers.cookie = opts.cookie;
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  const res = await t.app.request(url, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) });
  return { status: res.status, data: (await res.json().catch(() => ({}))) as any, cookie: res.headers.get('set-cookie')?.split(';')[0] }; // eslint-disable-line @typescript-eslint/no-explicit-any
}

/** Records mail instead of sending it; `fail` makes the server refuse. */
function fakeMail(opts: { fail?: string } = {}) {
  const sent: Record<string, unknown>[] = [];
  const used: MailSettings[] = [];
  const factory = (s: MailSettings) => {
    used.push(s);
    return {
      verify: async () => {
        if (opts.fail) throw new Error(opts.fail);
        return true;
      },
      sendMail: async (m: Record<string, unknown>) => {
        if (opts.fail) throw new Error(opts.fail);
        sent.push(m);
        return {};
      },
    };
  };
  return { factory, sent, used };
}

async function teamApp(opts: Parameters<typeof makeApp>[0] = {}) {
  const t = await makeApp(opts);
  const owner = (await req(t, 'POST', '/api/access/claim', { body: OWNER })).cookie!;
  await req(t, 'POST', '/api/access/workspace', { cookie: owner, body: { name: 'Studio', mode: 'team' } });
  await t.ctx.store.setSetting('publicUrl', 'https://strata.example.com');
  t.ctx.config.publicUrl = 'https://strata.example.com';
  await t.ctx.address.init();
  return { t, owner };
}

describe('invite emails', () => {
  it('saves a preset, never returns the password and keeps it when left blank', async () => {
    const mail = fakeMail();
    const { t, owner } = await teamApp({ mailTransport: mail.factory });
    const saved = await req(t, 'PUT', '/api/access/mail', { cookie: owner, body: { preset: 'gmail', user: 'ana@gmail.com', pass: 'app-pass', from: 'Ana <ana@gmail.com>' } });
    expect(saved.status).toBe(200);
    expect(saved.data.mail).toMatchObject({ host: 'smtp.gmail.com', port: 465, secure: true, configured: true, hasPassword: true });
    expect(JSON.stringify(saved.data)).not.toContain('app-pass');
    const again = await req(t, 'PUT', '/api/access/mail', { cookie: owner, body: { from: 'Studio <ana@gmail.com>', pass: '' } });
    expect(again.data.mail.hasPassword).toBe(true);
    const read = await req(t, 'GET', '/api/access/mail', { cookie: owner });
    expect(JSON.stringify(read.data)).not.toContain('app-pass');
    expect(read.data.presets.resend.host).toBe('smtp.resend.com');
    expect((await req(t, 'POST', '/api/access/mail/verify', { cookie: owner })).data.ok).toBe(true);
    expect(mail.used.at(-1)).toMatchObject({ pass: 'app-pass', user: 'ana@gmail.com' });
  });

  it('sends a test email and the invite email with the saved address', async () => {
    const mail = fakeMail();
    const { t, owner } = await teamApp({ mailTransport: mail.factory });
    await req(t, 'PUT', '/api/access/mail', { cookie: owner, body: { preset: 'resend', pass: 're_key', from: 'Studio <team@studio.dev>' } });
    expect((await req(t, 'POST', '/api/access/mail/test', { cookie: owner, body: { to: 'ana@example.com' } })).data.ok).toBe(true);
    const inv = await req(t, 'POST', '/api/access/invites', { cookie: owner, body: { email: 'sam@example.com' } });
    expect(inv.status).toBe(200);
    expect(inv.data.emailed).toBe(true);
    const last = mail.sent.at(-1)!;
    expect(last.to).toBe('sam@example.com');
    expect(String(last.text)).toContain(inv.data.link);
    expect(inv.data.link.startsWith('https://strata.example.com/invite/')).toBe(true);
    expect(String(last.subject)).toBe('Ana Owner invited you to Studio on Strata');
  });

  it('still creates the invite when the email fails, and says why', async () => {
    const mail = fakeMail({ fail: 'Invalid login' });
    const { t, owner } = await teamApp({ mailTransport: mail.factory });
    await req(t, 'PUT', '/api/access/mail', { cookie: owner, body: { preset: 'outlook', user: 'ana@outlook.com', pass: 'x', from: 'ana@outlook.com' } });
    const verify = await req(t, 'POST', '/api/access/mail/verify', { cookie: owner });
    expect(verify.status).toBe(400);
    expect(verify.data.error).toContain('Invalid login');
    const inv = await req(t, 'POST', '/api/access/invites', { cookie: owner, body: { email: 'sam@example.com' } });
    expect(inv.status).toBe(200);
    expect(inv.data.emailed).toBe(false);
    expect(inv.data.emailError).toContain('Invalid login');
    expect(inv.data.link).toContain('/invite/');
  });

  it('SMTP_* env vars lock the settings', async () => {
    const mail = fakeMail();
    const { t, owner } = await teamApp({ mailTransport: mail.factory, config: { env: { SMTP_HOST: 'mail.example.com', SMTP_PORT: '465', SMTP_USER: 'u', SMTP_PASS: 'secret-pass', SMTP_FROM: 'Strata <s@example.com>' } } });
    const read = await req(t, 'GET', '/api/access/mail', { cookie: owner });
    expect(read.data.mail).toMatchObject({ locked: true, host: 'mail.example.com', port: 465, secure: true, configured: true });
    expect(JSON.stringify(read.data)).not.toContain('secret-pass');
    expect((await req(t, 'PUT', '/api/access/mail', { cookie: owner, body: { preset: 'gmail' } })).status).toBe(409);
  });

  it('only the owner sees or changes email settings', async () => {
    const { t, owner } = await teamApp({ mailTransport: fakeMail().factory });
    const inv = await req(t, 'POST', '/api/access/invites', { cookie: owner, body: {} });
    const token = inv.data.link.split('/invite/')[1];
    const member = (await req(t, 'POST', '/api/access/join', { body: { token, name: 'Sam', email: 'sam@example.com', password: 'another horse' } })).cookie!;
    expect((await req(t, 'GET', '/api/access/mail', { cookie: member })).status).toBe(403);
    expect((await req(t, 'PUT', '/api/access/mail', { cookie: member, body: { preset: 'gmail' } })).status).toBe(403);
  });
});
