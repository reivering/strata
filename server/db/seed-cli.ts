import fs from 'node:fs';
import { loadConfig, loadDotEnv } from '../config';
import { openDb } from './client';
import { seed } from './seed';
import { Store } from './store';

loadDotEnv(process.cwd());
const config = loadConfig();
const reset = process.argv.includes('--reset');
if (reset && config.dbUrl.startsWith('file:')) {
  const file = config.dbUrl.slice(5);
  for (const f of [file, `${file}-wal`, `${file}-shm`]) fs.rmSync(f, { force: true });
}
const store = new Store(await openDb(config.dbUrl));
await seed(store);
console.log(`[strata] seeded ${config.dbUrl}`);
