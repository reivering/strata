/* Preview manager: runs a project's start command in a worktree (or main repo), detects URLs, proxies for teammates, and cleans up reliably. */
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { run } from '../util';

export type PreviewState = 'starting' | 'running' | 'exited' | 'failed' | 'stopped';

export interface PreviewSnapshot {
  targetId: string;
  projectId: string;
  taskId?: string;
  state: PreviewState;
  command: string;
  url?: string;
  localUrl?: string;
  proxyPort?: number;
  exitCode?: number | null;
  logs: string[];
  startedAt: number;
  lastActivityAt: number;
}

interface ActivePreview extends PreviewSnapshot {
  proc?: ChildProcess;
  proxy?: http.Server;
  targetPort?: number;
}

const MAX_PREVIEWS = 3;
const IDLE_MS = 30 * 60_000;
const MAX_LOGS = 200;
const PROXY_MIN = 5300;
const PROXY_MAX = 5399;

const URL_RE = /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::\]|\[::1\]):(\d+)(?:\/[^\s"'<>)]*)?/i;

function pickFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

function listenProxy(server: http.Server, host: string, usedPorts: Set<number>): Promise<number> {
  return new Promise((resolve, reject) => {
    let port = PROXY_MIN;
    const tryNext = () => {
      while (port <= PROXY_MAX && usedPorts.has(port)) port++;
      if (port > PROXY_MAX) {
        reject(new Error('No free preview proxy port in 5300-5399'));
        return;
      }
      const p = port++;
      const onErr = () => {
        server.removeListener('listening', onListen);
        tryNext();
      };
      const onListen = () => {
        server.removeListener('error', onErr);
        resolve(p);
      };
      server.once('error', onErr);
      server.once('listening', onListen);
      server.listen(p, host);
    };
    tryNext();
  });
}

/** Detect the start command from package.json (dev -> start) or saved previewCommand. */
export function detectStartCommand(cwd: string, savedCommand?: string): string | null {
  const pkgPath = path.join(cwd, 'package.json');
  if (fs.existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as {
        scripts?: Record<string, string>;
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
      };
      const hasDev = !!pkg.scripts?.dev;
      const hasStart = !!pkg.scripts?.start;
      if (hasDev || hasStart) {
        const pm = fs.existsSync(path.join(cwd, 'pnpm-lock.yaml'))
          ? 'pnpm'
          : fs.existsSync(path.join(cwd, 'yarn.lock'))
            ? 'yarn'
            : fs.existsSync(path.join(cwd, 'bun.lockb')) || fs.existsSync(path.join(cwd, 'bun.lock'))
              ? 'bun'
              : 'npm';
        const runScript = hasDev ? (pm === 'yarn' ? 'yarn dev' : `${pm} run dev`) : `${pm} start`;
        const hasDeps = Object.keys(pkg.dependencies ?? {}).length > 0 || Object.keys(pkg.devDependencies ?? {}).length > 0;
        const needsInstall = hasDeps && !fs.existsSync(path.join(cwd, 'node_modules'));
        return needsInstall ? `${pm} install && ${runScript}` : runScript;
      }
    } catch {
      /* fall through to savedCommand */
    }
  }
  return savedCommand?.trim() || null;
}

/** Kill a child process and its full descendant process tree (Windows taskkill /T /F or POSIX process group). */
export async function killProcessTree(proc: ChildProcess | undefined): Promise<void> {
  if (!proc?.pid) return;
  const pid = proc.pid;
  if (proc.exitCode !== null || proc.killed) {
    // Still attempt tree kill on Windows because cmd.exe wrapper can exit while children stay alive
    if (process.platform !== 'win32') return;
  }
  if (process.platform === 'win32') {
    await run('taskkill', ['/PID', String(pid), '/T', '/F'], { timeoutMs: 10_000 }).catch(() => undefined);
    return;
  }
  try {
    process.kill(-pid, 'SIGTERM');
  } catch {
    try {
      proc.kill('SIGTERM');
    } catch {
      /* already dead */
    }
  }
  await new Promise((r) => setTimeout(r, 250));
  try {
    process.kill(-pid, 'SIGKILL');
  } catch {
    /* already dead */
  }
}

export class PreviewManager {
  private items = new Map<string, ActivePreview>();
  private idleTimer: ReturnType<typeof setInterval>;

  constructor(
    private opts: {
      isTeam: () => Promise<boolean>;
      teamHost: () => Promise<string>;
      bindHost?: string;
    }
  ) {
    this.idleTimer = setInterval(() => {
      const now = Date.now();
      for (const item of [...this.items.values()]) {
        if ((item.state === 'starting' || item.state === 'running') && now - item.lastActivityAt > IDLE_MS) {
          void this.stopByTarget(item.targetId);
        }
      }
    }, 60_000);
    this.idleTimer.unref();
  }

  private snapshot(p: ActivePreview): PreviewSnapshot {
    return {
      targetId: p.targetId,
      projectId: p.projectId,
      taskId: p.taskId,
      state: p.state,
      command: p.command,
      url: p.url,
      localUrl: p.localUrl,
      proxyPort: p.proxyPort,
      exitCode: p.exitCode,
      logs: p.logs.slice(-MAX_LOGS),
      startedAt: p.startedAt,
      lastActivityAt: p.lastActivityAt,
    };
  }

  get(targetId: string): PreviewSnapshot | undefined {
    const p = this.items.get(targetId);
    if (!p) return undefined;
    p.lastActivityAt = Date.now();
    return this.snapshot(p);
  }

  list(projectId?: string): PreviewSnapshot[] {
    return [...this.items.values()]
      .filter((p) => !projectId || p.projectId === projectId)
      .map((p) => this.snapshot(p));
  }

  async start(args: {
    targetId: string;
    projectId: string;
    taskId?: string;
    cwd: string;
    command: string;
  }): Promise<PreviewSnapshot> {
    // Stop existing preview for the same target if any
    if (this.items.has(args.targetId)) {
      await this.stopByTarget(args.targetId);
    }

    // Enforce max 3 concurrent active previews: starting a 4th stops the oldest
    const running = [...this.items.values()]
      .filter((p) => p.state === 'starting' || p.state === 'running')
      .sort((a, b) => a.startedAt - b.startedAt);
    while (running.length >= MAX_PREVIEWS) {
      const oldest = running.shift()!;
      await this.stopByTarget(oldest.targetId);
    }

    const freePort = await pickFreePort();
    const now = Date.now();
    const entry: ActivePreview = {
      targetId: args.targetId,
      projectId: args.projectId,
      taskId: args.taskId,
      state: 'starting',
      command: args.command,
      logs: [],
      startedAt: now,
      lastActivityAt: now,
    };
    this.items.set(args.targetId, entry);

    const proc = spawn(args.command, {
      cwd: args.cwd,
      shell: true,
      detached: process.platform !== 'win32',
      env: { ...process.env, PORT: String(freePort), FORCE_COLOR: '0' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    entry.proc = proc;

    let urlDetected = false;
    const appendOutput = (chunk: Buffer) => {
      entry.lastActivityAt = Date.now();
      const text = chunk.toString('utf8');
      for (const rawLine of text.split(/\r?\n/)) {
        const line = rawLine.replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '').trimEnd();
        if (!line) continue;
        entry.logs.push(line);
        if (entry.logs.length > MAX_LOGS) entry.logs.splice(0, entry.logs.length - MAX_LOGS);

        if (!urlDetected) {
          const m = line.match(URL_RE);
          if (m) {
            urlDetected = true;
            const detectedPort = Number(m[1]) || freePort;
            void this.attachUrl(entry, detectedPort);
          }
        }
      }
    };

    proc.stdout?.on('data', appendOutput);
    proc.stderr?.on('data', appendOutput);

    proc.on('error', (err) => {
      entry.logs.push(`Process error: ${err.message}`);
      entry.state = 'failed';
      entry.exitCode = -1;
    });

    proc.on('close', (code) => {
      entry.exitCode = code;
      if (entry.state === 'stopped') return;
      if (code === 0) {
        entry.state = urlDetected ? 'stopped' : 'exited';
      } else {
        entry.state = 'failed';
      }
      if (entry.proxy) {
        entry.proxy.close();
        entry.proxy = undefined;
      }
    });

    return this.snapshot(entry);
  }

  private async attachUrl(entry: ActivePreview, port: number): Promise<void> {
    if (entry.state === 'stopped' || entry.state === 'failed') return;
    entry.targetPort = port;
    entry.localUrl = `http://localhost:${port}`;
    const team = await this.opts.isTeam().catch(() => false);
    if (!team) {
      entry.url = entry.localUrl;
      entry.state = 'running';
      return;
    }

    try {
      const used = new Set<number>();
      for (const it of this.items.values()) {
        if (it.proxyPort) used.add(it.proxyPort);
      }
      const proxy = http.createServer((req, res) => {
        entry.lastActivityAt = Date.now();
        const proxyReq = http.request(
          {
            hostname: '127.0.0.1',
            port,
            path: req.url || '/',
            method: req.method,
            headers: { ...req.headers, host: `127.0.0.1:${port}` },
          },
          (proxyRes) => {
            res.writeHead(proxyRes.statusCode ?? 502, proxyRes.headers);
            proxyRes.pipe(res);
          }
        );
        proxyReq.on('error', (e) => {
          if (!res.headersSent) res.writeHead(502, { 'content-type': 'text/plain' });
          res.end(`Preview backend unavailable: ${e.message}`);
        });
        req.pipe(proxyReq);
      });

      // Forward WebSockets (for Vite HMR / game room sockets)
      proxy.on('upgrade', (req, clientSocket, head) => {
        entry.lastActivityAt = Date.now();
        const upstream = net.connect(port, '127.0.0.1', () => {
          const reqLines = [`${req.method || 'GET'} ${req.url || '/'} HTTP/${req.httpVersion}`];
          for (let i = 0; i < req.rawHeaders.length; i += 2) {
            const k = req.rawHeaders[i];
            const v = k.toLowerCase() === 'host' ? `127.0.0.1:${port}` : req.rawHeaders[i + 1];
            reqLines.push(`${k}: ${v}`);
          }
          upstream.write(`${reqLines.join('\r\n')}\r\n\r\n`);
          if (head.length) upstream.write(head);
          upstream.pipe(clientSocket);
          clientSocket.pipe(upstream);
        });
        upstream.on('error', () => clientSocket.destroy());
        clientSocket.on('error', () => upstream.destroy());
      });

      const host = this.opts.bindHost || '0.0.0.0';
      const proxyPort = await listenProxy(proxy, host, used);
      entry.proxy = proxy;
      entry.proxyPort = proxyPort;
      const teamHost = await this.opts.teamHost().catch(() => 'localhost');
      entry.url = `http://${teamHost}:${proxyPort}`;
      entry.state = 'running';
    } catch {
      entry.url = entry.localUrl;
      entry.state = 'running';
    }
  }

  async stopByTarget(targetId: string): Promise<PreviewSnapshot | undefined> {
    const entry = this.items.get(targetId);
    if (!entry) return undefined;
    entry.state = 'stopped';
    if (entry.proxy) {
      await new Promise<void>((r) => entry.proxy!.close(() => r()));
      entry.proxy = undefined;
      entry.proxyPort = undefined;
    }
    await killProcessTree(entry.proc);
    entry.proc = undefined;
    return this.snapshot(entry);
  }

  async stopAll(): Promise<void> {
    clearInterval(this.idleTimer);
    await Promise.all([...this.items.keys()].map((id) => this.stopByTarget(id)));
  }
}
