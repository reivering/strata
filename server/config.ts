import fs from 'node:fs';
import path from 'node:path';

export interface Config {
  root: string;
  dataDir: string;
  dbUrl: string;
  port: number;
  publicUrl: string;
  /** `auto` uses detected CLIs and API keys, `local` never calls an external model. */
  runnerMode: 'auto' | 'local';
  env: Record<string, string | undefined>;
}

/** Minimal .env loader so `npm run dev` picks up keys without extra dependencies. */
export function loadDotEnv(root: string): void {
  for (const name of ['.env', '.env.local']) {
    const file = path.join(root, name);
    if (!fs.existsSync(file)) continue;
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
      if (!m || process.env[m[1]] !== undefined) continue;
      process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
    }
  }
}

export function loadConfig(overrides: Partial<Config> = {}): Config {
  const root = overrides.root ?? process.cwd();
  const env = overrides.env ?? process.env;
  const dataDir = path.resolve(root, overrides.dataDir ?? env.STRATA_DATA_DIR ?? 'data');
  const port = overrides.port ?? Number(env.PORT ?? 8787);
  const prod = env.NODE_ENV === 'production';
  return {
    root,
    dataDir,
    dbUrl: overrides.dbUrl ?? env.DATABASE_URL ?? `file:${path.join(dataDir, 'strata.db').replace(/\\/g, '/')}`,
    port,
    publicUrl: (overrides.publicUrl ?? env.STRATA_PUBLIC_URL ?? (prod ? `http://localhost:${port}` : 'http://localhost:5173')).replace(/\/$/, ''),
    runnerMode: overrides.runnerMode ?? (env.STRATA_RUNNERS === 'local' ? 'local' : 'auto'),
    env,
  };
}
