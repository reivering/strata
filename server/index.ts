import path from 'node:path';
import { serve } from '@hono/node-server';
import { WebSocketServer } from 'ws';
import { attachStatic, createApp } from './app';
import { loadDotEnv } from './config';
import { memberForToken, tokenFromCookieHeader } from './auth/session';
import { uid } from './util';

loadDotEnv(process.cwd());

const { app, ctx } = await createApp();
if (process.env.NODE_ENV === 'production') attachStatic(app, path.resolve('dist'));

const server = serve({ fetch: app.fetch, port: ctx.config.port, hostname: process.env.HOST ?? '127.0.0.1' }, (info) => {
  console.log(`[strata] server on http://${info.address}:${info.port} (runners: ${ctx.config.runnerMode}, db: ${ctx.config.dbUrl})`);
});

/**
 * WebSocket sync:
 *   /ws                              workspace changes only
 *   /ws/canvas/:projectId/:boardId   workspace changes plus live cursors for that board
 */
const wss = new WebSocketServer({ noServer: true });
server.on('upgrade', async (req, socket, head) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const m = url.pathname.match(/^\/ws(?:\/canvas\/([^/]+)\/([^/]+))?\/?$/);
  // Live sync carries the whole workspace, so it needs a signed-in member like the API does.
  if (!m || !(await memberForToken(ctx.store, tokenFromCookieHeader(req.headers.cookie)).catch(() => undefined))) {
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => {
    const clientId = url.searchParams.get('client') || uid('c');
    const client = ctx.hub.join(ws, clientId, m[1] && decodeURIComponent(m[1]), m[2] && decodeURIComponent(m[2]));
    ws.on('message', (data) => ctx.hub.receive(client, String(data)));
    ws.on('close', () => ctx.hub.leave(client));
  });
});

const shutdown = () => {
  wss.close();
  server.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
