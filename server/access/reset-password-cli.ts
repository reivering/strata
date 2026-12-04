/*
 * Reset a forgotten password from the machine that runs Strata:
 *   npm run reset-password -- you@example.com
 * Prints a new random password and signs that account out everywhere.
 */
import { randomBytes } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { loadConfig, loadDotEnv } from '../config';
import { openDb } from '../db/client';
import { sessions, users } from '../db/schema';
import { hashPassword } from './service';

loadDotEnv(process.cwd());
const email = (process.argv.slice(2).find((a) => a.includes('@')) ?? '').trim().toLowerCase();
const db = await openDb(loadConfig().dbUrl);

if (!email) {
  const all = await db.select({ email: users.email, role: users.role }).from(users);
  console.log('Usage: npm run reset-password -- <email>');
  console.log(all.length ? `Accounts: ${all.map((u) => `${u.email} (${u.role})`).join(', ')}` : 'No accounts yet.');
  process.exit(1);
}

const [user] = await db.select().from(users).where(eq(users.email, email));
if (!user) {
  console.error(`No account with the email ${email}`);
  process.exit(1);
}
const password = randomBytes(9).toString('base64url');
await db.update(users).set({ passwordHash: await hashPassword(password) }).where(eq(users.id, user.id));
await db.delete(sessions).where(eq(sessions.userId, user.id));
console.log(`New password for ${email}: ${password}`);
console.log('Sign in with it, and keep it somewhere safe.');
