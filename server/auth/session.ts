/* Name profiles: a browser session cookie identifies the member. No passwords. */
import { createHash, randomBytes } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { Member } from '../../src/types/strata';
import { members, sessions } from '../db/schema';
import type { Store } from '../db/store';

export const SESSION_COOKIE = 'strata_session';

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
export const newToken = () => randomBytes(24).toString('base64url');

export async function createSession(store: Store, memberId: string): Promise<string> {
  const token = newToken();
  await store.db.insert(sessions).values({ tokenHash: hashToken(token), memberId, createdAt: new Date().toISOString() });
  return token;
}

export async function memberForToken(store: Store, token: string | undefined): Promise<Member | undefined> {
  if (!token) return undefined;
  const [row] = await store.db
    .select({ member: members })
    .from(sessions)
    .innerJoin(members, eq(sessions.memberId, members.id))
    .where(eq(sessions.tokenHash, hashToken(token)));
  return row?.member as Member | undefined;
}

/** Read the session cookie from a raw Cookie header (used by the WebSocket upgrade). */
export function tokenFromCookieHeader(header: string | undefined): string | undefined {
  for (const part of (header ?? '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === SESSION_COOKIE) return decodeURIComponent(v.join('='));
  }
  return undefined;
}

export function profileFields(name: string, role: string) {
  const clean = name.trim().replace(/\s+/g, ' ');
  const words = clean.split(' ');
  const initials = (words.length > 1 ? words[0][0] + words[words.length - 1][0] : clean.slice(0, 2)).toUpperCase();
  const handle = `@${clean.toLowerCase().replace(/[^a-z0-9]+/g, '') || 'member'}`;
  return { name: clean, role: role.trim(), initials, handle };
}
