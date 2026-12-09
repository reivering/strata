import path from 'node:path';
import { serve } from '@hono/node-server';
import { WebSocketServer } from 'ws';
import { attachStatic, createApp } from './app';
import { attachTerminalSocket } from './routes/surfaces';
import { authorize, peerOfReq } from './access/routes';
import { loadDotEnv } from './config';
import { syncProjectPullRequests } from './integrations/repoFlow';
import { uid } from './util';

loadDotEnv(process.cwd());

const { app, ctx } = await createApp();
// The built app is served here in production, and in development for people you share with
// (they never reach the Vite dev server).
attachStatic(app, path.resolve('dist'));

const server = serve({ fetch: app.fetch, port: ctx.config.port, hostname: process.env.HOST ?? '127.0.0.1' }, async (info) => {
  const mode = await ctx.access.mode();
  console.log(`[strata] server on http://${info.address}:${info.port} (mode: ${mode}, runners: ${ctx.config.runnerMode}, db: ${ctx.config.dbUrl})`);
  if (mode !== 'local') {
    const code = await ctx.access.ensureClaimCode();
    if (code) {
      console.log('[strata] This workspace has no owner yet. Open this link to create the owner account:');
      console.log(`[strata]   ${ctx.config.publicUrl}/claim?code=${code}`);
    }
    // If this workspace was previously saved for Tailscale sharing, restore its proxy/forwarder on boot.
    const addr = await ctx.address.info().catch(() => null);
    if (addr && addr.reach === 'tailscale' && !ctx.share.serverDeployment) {
      if (addr.url.startsWith('https://')) {
        void ctx.share.startTailscale().catch(() => undefined);
      } else if (addr.url.includes(`:${ctx.share.lanPort}`)) {
        void ctx.share.startLan().catch(() => undefined);
      }
    }
  }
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
  const termMatch = url.pathname.match(/^\/ws\/terminal\/([^/]+)\/?$/);
  const origin = req.headers.origin;
  const host = req.headers.host;
  let originOk = true;
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      originOk = originHost === host || /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(originHost);
    } catch {
      originOk = false;
    }
  }
  const auth = (m || termMatch) && originOk
    ? await authorize(ctx.access, { peer: peerOfReq(req), host: req.headers.host, cookie: req.headers.cookie }).catch(() => ({ ok: false as const }))
    : { ok: false as const };
  if ((!m && !termMatch) || !originOk || !auth.ok) {
    socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return;
  }
  if (termMatch) {
    const isOwner = auth.who.local || auth.who.user?.role === 'owner';
    if (!isOwner) {
      socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }
    const threadId = decodeURIComponent(termMatch[1]);
    wss.handleUpgrade(req, socket, head, (ws) => {
      void attachTerminalSocket(ctx, ws, threadId);
    });
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => {
    const clientId = url.searchParams.get('client') || uid('c');
    const client = ctx.hub.join(ws, clientId, m![1] && decodeURIComponent(m![1]), m![2] && decodeURIComponent(m![2]), auth.who.user?.id);
    ws.on('message', (data) => ctx.hub.receive(client, String(data)));
    ws.on('close', () => ctx.hub.leave(client));
  });
});

// Refresh GitHub PR state every 60 seconds while anyone is connected.
const prSyncTimer = setInterval(async () => {
  if (ctx.hub.size === 0) return;
  const projects = await ctx.store.all('projects').catch(() => []);
  for (const p of projects) {
    if (p.repoUrl) {
      await syncProjectPullRequests(ctx, p.id).catch(() => undefined);
    }
  }
}, 60_000);
prSyncTimer.unref();

const shutdown = async () => {
  clearInterval(prSyncTimer);
  await ctx.previews?.stopAll().catch(() => undefined);
  await ctx.share.stopAll().catch(() => undefined);
  wss.close();
  server.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
