import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import type { Config } from '../config';
import { run } from '../util';

/**
 * Ways to reach this workspace from other devices. Every route forwards to Strata's own server
 * (never the Vite dev server), so sign-in is enforced on every request.
 *   lan         a small TCP forwarder on 0.0.0.0 for people on the same Wi-Fi
 *   tailscale   `tailscale serve` for people on your tailnet, with HTTPS
 *   cloudflare  a temporary public link through `cloudflared` quick tunnels
 */
export interface ShareStatus {
  /** Strata runs on a server that is already reachable directly (Docker, STRATA_MODE set, HOST=0.0.0.0). */
  serverDeployment: boolean;
  publicUrl: string;
  web: { state: 'ready' | 'building' | 'missing' | 'error'; detail?: string };
  lan: { active: boolean; port: number; urls: string[]; error?: string };
  tailscale: { installed: boolean; running: boolean; active: boolean; url?: string; error?: string };
  cloudflare: { installed: boolean; active: boolean; starting: boolean; url?: string; error?: string };
}

const isWin = process.platform === 'win32';

/** Adapters that are not the Wi-Fi or Ethernet people share: VPNs, VMs, WSL and containers. */
const VIRTUAL_ADAPTER = /vethernet|virtualbox|vmware|vmnet|wsl|hyper-v|docker|^br-|^veth|tailscale|zerotier|utun|loopback|npcap|bluetooth/i;

const isCgnat = (ip: string) => {
  const [a, b] = ip.split('.').map(Number);
  return a === 100 && b! >= 64 && b! <= 127; // Tailscale and carrier NAT, not your Wi-Fi
};

/** Wi-Fi and Ethernet addresses, home and office ranges first. */
export function lanAddresses(): string[] {
  const found: { ip: string; name: string }[] = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    if (VIRTUAL_ADAPTER.test(name)) continue;
    for (const a of list ?? []) {
      if (a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.') && !isCgnat(a.address)) found.push({ ip: a.address, name });
    }
  }
  const rank = ({ ip, name }: { ip: string; name: string }) =>
    (/wi-?fi|wlan|wlp|airport|^en0$/i.test(name) ? 0 : 10) +
    // 192.168.56.x is VirtualBox's host-only network, which often hides behind a generic name.
    (ip.startsWith('192.168.56.') ? 20 : ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ? 2 : 3);
  return found.sort((x, y) => rank(x) - rank(y)).map((f) => f.ip);
}

function newestMtime(dir: string): number {
  let newest = 0;
  if (!fs.existsSync(dir)) return 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    newest = Math.max(newest, entry.isDirectory() ? newestMtime(p) : fs.statSync(p).mtimeMs);
  }
  return newest;
}

export class ShareService {
  private lanServer: net.Server | null = null;
  private lanError: string | undefined;
  private tunnel: ChildProcess | null = null;
  private tunnelUrl: string | undefined;
  private tunnelStarting = false;
  private tunnelError: string | undefined;
  private tailscaleUrl: string | undefined;
  private tailscaleError: string | undefined;
  private build: Promise<void> | null = null;
  private buildError: string | undefined;
  readonly lanPort: number;

  constructor(
    private config: Config,
    /** The port Strata's own server listens on; every share route forwards here. */
    private apiPort: number = config.port
  ) {
    this.lanPort = Number(config.env.STRATA_SHARE_PORT ?? 8790);
  }

  get distDir() {
    return path.join(this.config.root, 'dist');
  }

  get serverDeployment(): boolean {
    const host = this.config.env.HOST;
    return host === '0.0.0.0' || host === '::' || !!this.config.env.STRATA_MODE;
  }

  private webState(): ShareStatus['web'] {
    if (this.build) return { state: 'building', detail: 'Preparing the shared version of the app' };
    if (this.buildError) return { state: 'error', detail: this.buildError };
    return fs.existsSync(path.join(this.distDir, 'index.html')) ? { state: 'ready' } : { state: 'missing' };
  }

  /**
   * Shared visitors get the built app from Strata's server. In development, build it when it is
   * missing or older than the source, so people never reach the Vite dev server.
   */
  ensureWebBuild(): Promise<void> {
    if (this.build) return this.build;
    const index = path.join(this.distDir, 'index.html');
    const stale = !fs.existsSync(index) || (this.config.env.NODE_ENV !== 'production' && newestMtime(path.join(this.config.root, 'src')) > fs.statSync(index).mtimeMs);
    if (!stale) return Promise.resolve();
    const vite = path.join(this.config.root, 'node_modules', 'vite', 'bin', 'vite.js');
    this.buildError = undefined;
    this.build = run(process.execPath, [vite, 'build'], { cwd: this.config.root, timeoutMs: 5 * 60_000 })
      .then((res) => {
        if (res.code !== 0) this.buildError = `Building the app failed: ${res.stderr.slice(-300)}`;
      })
      .finally(() => {
        this.build = null;
      });
    return this.build;
  }

  async startLan(): Promise<void> {
    if (this.lanServer) return;
    this.lanError = undefined;
    const server = net.createServer((client) => {
      const upstream = net.connect(this.apiPort, '127.0.0.1');
      client.pipe(upstream).pipe(client);
      const end = () => {
        client.destroy();
        upstream.destroy();
      };
      client.on('error', end);
      upstream.on('error', end);
    });
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(this.lanPort, '0.0.0.0', () => resolve());
    }).catch((e: NodeJS.ErrnoException) => {
      this.lanError = e.code === 'EADDRINUSE' ? `Port ${this.lanPort} is in use. Set STRATA_SHARE_PORT to another port.` : e.message;
      throw new Error(this.lanError);
    });
    this.lanServer = server;
  }

  stopLan(): void {
    this.lanServer?.close();
    this.lanServer = null;
  }

  private async tailscaleInfo(): Promise<{ installed: boolean; running: boolean; dnsName?: string }> {
    const res = await run('tailscale', ['status', '--json'], { timeoutMs: 8_000 });
    if (res.code !== 0 && !res.stdout) return { installed: !/not found|ENOENT|not recognized/i.test(res.stderr), running: false };
    try {
      const j = JSON.parse(res.stdout) as { BackendState?: string; Self?: { DNSName?: string } };
      return { installed: true, running: j.BackendState === 'Running', dnsName: j.Self?.DNSName?.replace(/\.$/, '') };
    } catch {
      return { installed: true, running: false };
    }
  }

  async startTailscale(): Promise<string> {
    this.tailscaleError = undefined;
    const info = await this.tailscaleInfo();
    if (!info.running || !info.dnsName) {
      this.tailscaleError = 'Tailscale is not running on this computer. Open Tailscale and sign in first.';
      throw new Error(this.tailscaleError);
    }
    const res = await new Promise<{ code: number; stdout: string; stderr: string; enableUrl?: string }>((resolve) => {
      const child = spawn('tailscale', ['serve', '--bg', `http://127.0.0.1:${this.apiPort}`], { windowsHide: true });
      let stdout = '';
      let stderr = '';
      let settled = false;
      const finish = (code: number, enableUrl?: string) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve({ code, stdout, stderr, enableUrl });
      };
      const inspect = () => {
        const combined = `${stdout}\n${stderr}`;
        const urlMatch = combined.match(/https:\/\/login\.tailscale\.com\/\S+/);
        if (urlMatch && /not enabled|enable|visit/i.test(combined)) {
          child.kill();
          finish(1, urlMatch[0].replace(/[.,)]+$/, ''));
        }
      };
      child.stdout?.on('data', (d) => {
        stdout += String(d);
        inspect();
      });
      child.stderr?.on('data', (d) => {
        stderr += String(d);
        inspect();
      });
      child.on('error', (e) => finish(1, undefined));
      child.on('close', (code) => finish(code ?? 1));
      const timer = setTimeout(() => {
        child.kill();
        finish(1);
      }, 15_000);
    });
    if (res.code !== 0) {
      const raw = (res.stderr || res.stdout).trim().slice(0, 300) || 'tailscale serve failed';
      this.tailscaleError = res.enableUrl
        ? 'Tailscale Serve is not enabled on your tailnet yet. Enable it once in Tailscale, or use direct Tailscale HTTP below.'
        : raw;
      throw Object.assign(new Error(this.tailscaleError), res.enableUrl ? { enableServeUrl: res.enableUrl } : {});
    }
    this.tailscaleUrl = `https://${info.dnsName}`;
    return this.tailscaleUrl;
  }

  async stopTailscale(): Promise<void> {
    if (!this.tailscaleUrl) return;
    await run('tailscale', ['serve', '--https=443', 'off'], { timeoutMs: 15_000 });
    this.tailscaleUrl = undefined;
  }

  async startCloudflare(): Promise<void> {
    if (this.tunnel) return;
    this.tunnelError = undefined;
    this.tunnelStarting = true;
    const child = spawn('cloudflared', ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${this.apiPort}`], { windowsHide: true });
    this.tunnel = child;
    const url = await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Cloudflare did not return a link within 45 seconds')), 45_000);
      const scan = (buf: Buffer) => {
        const m = String(buf).match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
        if (m) {
          clearTimeout(timer);
          resolve(m[0]);
        }
      };
      child.stdout?.on('data', scan);
      child.stderr?.on('data', scan);
      child.once('error', (e) => {
        clearTimeout(timer);
        reject(new Error((e as NodeJS.ErrnoException).code === 'ENOENT' ? 'cloudflared is not installed' : e.message));
      });
      child.once('exit', (code) => {
        clearTimeout(timer);
        reject(new Error(`cloudflared stopped (exit ${code})`));
      });
    }).catch((e: Error) => {
      this.tunnelError = e.message;
      child.kill();
      this.tunnel = null;
      throw e;
    }).finally(() => {
      this.tunnelStarting = false;
    });
    this.tunnelUrl = url;
    child.once('exit', () => {
      if (this.tunnel === child) {
        this.tunnel = null;
        this.tunnelUrl = undefined;
      }
    });
  }

  stopCloudflare(): void {
    this.tunnel?.kill();
    this.tunnel = null;
    this.tunnelUrl = undefined;
  }

  async stopAll(): Promise<void> {
    this.stopLan();
    this.stopCloudflare();
    await this.stopTailscale().catch(() => undefined);
  }

  private async has(cmd: string, args: string[]): Promise<boolean> {
    const res = await run(cmd, args, { timeoutMs: 8_000 });
    return res.code === 0 || (!!res.stdout && !/ENOENT|not recognized|not found/i.test(res.stderr));
  }

  async status(): Promise<ShareStatus> {
    const [ts, cf] = await Promise.all([this.tailscaleInfo().catch(() => ({ installed: false, running: false })), this.has('cloudflared', ['--version']).catch(() => false)]);
    return {
      serverDeployment: this.serverDeployment,
      publicUrl: this.config.publicUrl,
      web: this.webState(),
      lan: {
        active: !!this.lanServer,
        port: this.lanPort,
        urls: lanAddresses().map((ip) => `http://${ip}:${this.lanPort}`),
        error: this.lanError,
      },
      tailscale: { installed: ts.installed, running: ts.running, active: !!this.tailscaleUrl, url: this.tailscaleUrl, error: this.tailscaleError },
      cloudflare: { installed: cf, active: !!this.tunnelUrl, starting: this.tunnelStarting, url: this.tunnelUrl, error: this.tunnelError },
    };
  }
}

export const shareInstallHints = {
  tailscale: isWin ? 'winget install tailscale.tailscale' : process.platform === 'darwin' ? 'brew install --cask tailscale' : 'curl -fsSL https://tailscale.com/install.sh | sh',
  cloudflare: isWin ? 'winget install Cloudflare.cloudflared' : process.platform === 'darwin' ? 'brew install cloudflared' : 'See developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads',
};
