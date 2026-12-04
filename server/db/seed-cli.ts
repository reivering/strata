/*
 * npm run seed -- --reset   wipe the database and start fresh (first visit sets up the owner again)
 * npm run seed -- --invite  print a new invite link, for example when you lost your session cookie
 */
import fs from 'node:fs';
import { hashToken, newToken } from '../auth/session';
import { loadConfig, loadDotEnv } from '../config';
import { openDb } from './client';
import { invites } from './schema';
import { ensureConnectors } from './seed';
import { Store } from './store';

loadDotEnv(process.cwd());
const config = loadConfig();
if (process.argv.includes('--reset') && config.dbUrl.startsWith('file:')) {
  const file = config.dbUrl.slice(5);
  for (const f of [file, `${file}-wal`, `${file}-shm`]) fs.rmSync(f, { force: true });
}
const store = new Store(await openDb(config.dbUrl));
await ensureConnectors(store);
if (process.argv.includes('--invite')) {
  const token = newToken();
  await store.db.insert(invites).values({
    id: `inv-cli-${Date.now().toString(36)}`,
    tokenHash: hashToken(token),
    email: 'cli@localhost',
    createdBy: 'cli',
    createdAt: new Date().toISOString(),
  });
  console.log(`[strata] one-time invite: ${config.publicUrl}/?invite=${token}`);
} else {
  console.log(`[strata] ready: ${config.dbUrl}`);
}
