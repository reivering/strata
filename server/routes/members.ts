import { and, desc, eq } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { z } from 'zod';
import type { Member } from '../../src/types/strata';
import { invites, members, sessions } from '../db/schema';
import { SESSION_COOKIE, createSession, hashToken, memberForToken, newToken, profileFields } from '../auth/session';
import type { AppContext } from '../context';
import { uid } from '../util';

const profile = z.object({ name: z.string().trim().min(1).max(60), role: z.string().trim().max(60).default('') });

export const currentMember = (ctx: AppContext, c: Context) => memberForToken(ctx.store, getCookie(c, SESSION_COOKIE));

export async function listMembers(ctx: AppContext): Promise<Member[]> {
  return (await ctx.store.db.select().from(members)) as Member[];
}

/** Routes that work before anyone is signed in: who am I, first-run setup and joining by invite. */
export function publicMemberRoutes(ctx: AppContext) {
  const app = new Hono();

  const signIn = async (c: Context, memberId: string) => {
    setCookie(c, SESSION_COOKIE, await createSession(ctx.store, memberId), {
      httpOnly: true,
      sameSite: 'Lax',
      path: '/',
      secure: ctx.config.publicUrl.startsWith('https:'),
      maxAge: 60 * 60 * 24 * 400,
    });
  };

  const addMember = async (name: string, role: string, isOwner: boolean): Promise<Member> => {
    const member = { id: uid('mem'), ...profileFields(name, role), isOwner };
    await ctx.store.db.insert(members).values(member);
    ctx.hub.members(await listMembers(ctx));
    return member;
  };

  const findInvite = async (token: string) => {
    const [row] = await ctx.store.db.select().from(invites).where(eq(invites.tokenHash, hashToken(token)));
    return row && !row.revoked && !(row.email && row.usedBy) ? row : undefined;
  };

  app.get('/me', async (c) => {
    const member = await currentMember(ctx, c);
    const hasOwner = (await ctx.store.db.select({ id: members.id }).from(members).limit(1)).length > 0;
    return c.json({ member: member ?? null, hasOwner });
  });

  /** First run only: the person who opens a fresh Strata becomes its owner. */
  app.post('/setup', async (c) => {
    const body = profile.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'Enter your name' }, 400);
    if ((await ctx.store.db.select({ id: members.id }).from(members).limit(1)).length) {
      return c.json({ error: 'This workspace already has an owner. Ask them for an invite link.' }, 409);
    }
    const member = await addMember(body.data.name, body.data.role, true);
    await signIn(c, member.id);
    return c.json({ member });
  });

  app.get('/join/:token', async (c) => {
    const invite = await findInvite(c.req.param('token'));
    if (!invite) return c.json({ error: 'This invite link is no longer valid' }, 404);
    return c.json({ email: invite.email });
  });

  app.post('/join/:token', async (c) => {
    const invite = await findInvite(c.req.param('token'));
    if (!invite) return c.json({ error: 'This invite link is no longer valid' }, 404);
    const body = profile.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'Enter your name' }, 400);
    const member = await addMember(body.data.name, body.data.role, false);
    if (invite.email) await ctx.store.db.update(invites).set({ usedBy: member.id }).where(eq(invites.id, invite.id));
    await signIn(c, member.id);
    return c.json({ member });
  });

  return app;
}

/** Routes for signed-in members: profile, people and invites. */
export function memberRoutes(ctx: AppContext) {
  const app = new Hono();

  app.get('/members', async (c) => c.json({ members: await listMembers(ctx) }));

  app.patch('/members/me', async (c) => {
    const me = (await currentMember(ctx, c))!;
    const body = profile.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'Enter your name' }, 400);
    const member = { ...me, ...profileFields(body.data.name, body.data.role) };
    await ctx.store.db.update(members).set(member).where(eq(members.id, me.id));
    ctx.hub.members(await listMembers(ctx));
    return c.json({ member });
  });

  app.delete('/members/:id', async (c) => {
    const me = (await currentMember(ctx, c))!;
    const id = c.req.param('id');
    if (!me.isOwner) return c.json({ error: 'Only the workspace owner can remove people' }, 403);
    if (id === me.id) return c.json({ error: 'You cannot remove yourself' }, 400);
    // shortcut: a removed member's open WebSocket stays up until they reload; every API call fails at once.
    await ctx.store.db.delete(sessions).where(eq(sessions.memberId, id));
    await ctx.store.db.delete(members).where(eq(members.id, id));
    ctx.hub.members(await listMembers(ctx));
    return c.json({ ok: true });
  });

  app.post('/sign-out', async (c) => {
    const token = getCookie(c, SESSION_COOKIE);
    if (token) await ctx.store.db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)));
    deleteCookie(c, SESSION_COOKIE, { path: '/' });
    return c.json({ ok: true });
  });

  app.get('/invites', async (c) => {
    const rows = await ctx.store.db.select().from(invites).where(eq(invites.revoked, false)).orderBy(desc(invites.createdAt));
    return c.json({ invites: rows.filter((r) => !r.usedBy).map(({ tokenHash: _t, ...r }) => r) });
  });

  /** Plain link invites can be shared with several people; email invites work once. */
  app.post('/invites', async (c) => {
    const me = (await currentMember(ctx, c))!;
    const body = z.object({ email: z.email().max(200).optional() }).safeParse(await c.req.json().catch(() => ({})));
    if (!body.success) return c.json({ error: 'Enter a valid email address' }, 400);
    const token = newToken();
    const invite = { id: uid('inv'), tokenHash: hashToken(token), email: body.data.email ?? null, createdBy: me.id, createdAt: new Date().toISOString(), usedBy: null, revoked: false };
    await ctx.store.db.insert(invites).values(invite);
    const { tokenHash: _t, ...out } = invite;
    return c.json({ invite: out, url: `${ctx.config.publicUrl}/?invite=${token}` });
  });

  app.delete('/invites/:id', async (c) => {
    await ctx.store.db.update(invites).set({ revoked: true }).where(and(eq(invites.id, c.req.param('id')), eq(invites.revoked, false)));
    return c.json({ ok: true });
  });

  return app;
}
