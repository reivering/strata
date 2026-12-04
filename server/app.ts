import fs from 'node:fs';
import path from 'node:path';
import { Hono } from 'hono';
import { AuthService, authRoutes } from './auth/oauth';
import { loadConfig, type Config } from './config';
import { openDb } from './db/client';
import { seedIfEmpty } from './db/seed';
import { Store } from './db/store';
import { Hub } from './events';
import { Orchestrator } from './runners/orchestrator';
import type { AppContext } from './context';
import { workspaceRoutes } from './routes/workspace';
import { canvasRoutes } from './routes/canvas';
import { projectRoutes } from './routes/projects';
import { threadRoutes } from './routes/threads';

export interface CreateOptions {
  config?: Partial<Config>;
  fetch?: typeof fetch;
  detectCli?: (cli: string) => Promise<{ ok: boolean; version: string }>;
  seed?: boolean;
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.json': 'application/json',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
};
export const mimeFor = (file: string) => MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream';

/** Serve a file from inside `root`, refusing any path that escapes it. */
export function serveFrom(root: string, rel: string): Response | null {
  const resolved = path.resolve(root, rel.replace(/^\/+/, ''));
  if (!resolved.startsWith(path.resolve(root) + path.sep) && resolved !== path.resolve(root)) return null;
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) return null;
  return new Response(fs.readFileSync(resolved), {
    headers: { 'content-type': mimeFor(resolved), 'cache-control': 'no-cache' },
  });
}

export async function createApp(opts: CreateOptions = {}) {
  const config = loadConfig(opts.config);
  fs.mkdirSync(config.dataDir, { recursive: true });
  const db = await openDb(config.dbUrl);
  const store = new Store(db);
  if (opts.seed !== false) await seedIfEmpty(store);
  const fetchFn = opts.fetch ?? fetch;
  const auth = new AuthService(store, config, fetchFn, opts.detectCli);
  const ctx: AppContext = {
    config,
    store,
    hub: new Hub(),
    auth,
    runners: new Orchestrator(auth, config, fetchFn),
    fetch: fetchFn,
    jobs: new Set(),
  };

  const app = new Hono();
  app.onError((err, c) => {
    console.error('[strata]', err);
    return c.json({ error: err.message }, 500);
  });

  app.get('/api/health', (c) => c.json({ ok: true, runnerMode: config.runnerMode }));
  app.route('/api', workspaceRoutes(ctx));
  app.route('/api/auth', authRoutes(auth, store, config));
  app.route('/api', canvasRoutes(ctx));
  app.route('/api', projectRoutes(ctx));
  app.route('/api', threadRoutes(ctx));

  // Runtime-compiled Floorplans and generated canvas assets.
  app.get('/floorplans/*', (c) => {
    const rel = decodeURIComponent(c.req.path.slice('/floorplans/'.length));
    return serveFrom(path.join(config.dataDir, 'floorplans'), rel) ?? c.notFound();
  });

  return { app, ctx };
}

/** In production the same server also serves the built frontend from dist/. */
export function attachStatic(app: Hono, distDir: string) {
  app.get('*', (c) => {
    const rel = decodeURIComponent(c.req.path);
    return serveFrom(distDir, rel === '/' ? 'index.html' : rel) ?? serveFrom(distDir, 'index.html') ?? c.notFound();
  });
}
