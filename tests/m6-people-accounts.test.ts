import { describe, expect, it } from 'vitest';
import { makeApp } from './helpers';

type T = Awaited<ReturnType<typeof makeApp>>;
const asGuest = (t: T, url: string, init: RequestInit = {}) => t.raw.request(url, init);
const joinBody = (name: string) => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, role: 'Engineer' }) });

describe('profiles and invites', () => {
  it('starts empty, needs an owner, and refuses a second owner', async () => {
    const t = await makeApp({ sample: false });
    const snap = (await t.get('/api/workspace')).data;
    expect(snap.projects).toEqual([]);
    expect((await asGuest(t, '/api/workspace')).status).toBe(401);
    expect(await (await asGuest(t, '/api/me')).json()).toEqual({ member: null, hasOwner: true });
    expect((await asGuest(t, '/api/setup', joinBody('Mallory'))).status).toBe(409);
  });

  it('joins by a reusable link invite and by a single-use email invite', async () => {
    const t = await makeApp({ sample: false });
    const link = (await t.post('/api/invites', {})).data;
    const token = new URL(link.url).searchParams.get('invite')!;
    for (const name of ['Ana', 'Bo']) {
      const res = await asGuest(t, `/api/join/${token}`, joinBody(name));
      expect(res.status).toBe(200);
      const cookie = res.headers.get('set-cookie')!.split(';')[0];
      const me = await (await asGuest(t, '/api/me', { headers: { cookie } })).json();
      expect(me.member).toMatchObject({ name, isOwner: false });
    }
    const mail = (await t.post('/api/invites', { email: 'sam@example.com' })).data;
    const mailToken = new URL(mail.url).searchParams.get('invite')!;
    expect(await (await asGuest(t, `/api/join/${mailToken}`)).json()).toEqual({ email: 'sam@example.com' });
    expect((await asGuest(t, `/api/join/${mailToken}`, joinBody('Sam'))).status).toBe(200);
    expect((await asGuest(t, `/api/join/${mailToken}`, joinBody('Sam again'))).status).toBe(404);
    expect((await t.post('/api/invites', { email: 'not-an-email' })).status).toBe(400);
    await t.del(`/api/invites/${link.invite.id}`);
    expect((await asGuest(t, `/api/join/${token}`, joinBody('Late'))).status).toBe(404);
    expect((await t.get('/api/members')).data.members).toHaveLength(4);
  });

  it('lets only the owner remove people, and a removed session stops working', async () => {
    const t = await makeApp({ sample: false });
    const token = new URL((await t.post('/api/invites', {})).data.url).searchParams.get('invite')!;
    const res = await asGuest(t, `/api/join/${token}`, joinBody('Ana'));
    const ana = (await res.json()).member;
    const anaCookie = res.headers.get('set-cookie')!.split(';')[0];
    expect((await asGuest(t, `/api/members/${t.owner.id}`, { method: 'DELETE', headers: { cookie: anaCookie } })).status).toBe(403);
    expect((await t.del(`/api/members/${ana.id}`)).status).toBe(200);
    expect((await asGuest(t, '/api/workspace', { headers: { cookie: anaCookie } })).status).toBe(401);
  });

  it('creates a blank project with a canvas and a thread', async () => {
    const t = await makeApp({ sample: false });
    const res = await t.post('/api/projects', { name: 'Garden planner' });
    expect(res.data.project).toMatchObject({ name: 'Garden planner', isOnboarding: true });
    const snap = (await t.get('/api/workspace')).data;
    expect(snap.boards.filter((b: { projectId: string }) => b.projectId === res.data.project.id)).toHaveLength(1);
    expect((await t.post('/api/projects', { name: ' ' })).status).toBe(400);
  });
});
