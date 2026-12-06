/*
 * The address teammates open Strata at. Strata only records and checks it: it never opens ports,
 * sets up HTTPS or installs Tailscale. STRATA_PUBLIC_URL (or RENDER_EXTERNAL_URL) wins when set.
 */
import { randomBytes } from 'node:crypto';
import type { Config } from '../config';
import type { Store } from '../db/store';
import { run } from '../util';

export type Reach = 'local' | 'tailscale' | 'server';

export interface AddressInfo {
  url: string;
  /** Set from the environment, so Settings shows it read only. */
  locked: boolean;
  reach: Reach;
  /** localhost or 127.0.0.1: nobody else can open it. */
  isLocal: boolean;
  /** Plain http on a non-local address: browsers block the microphone there. */
  insecure: boolean;
}

export interface TailscaleInfo {
  found: boolean;
  running: boolean;
  dnsName?: string;
  ip?: string;
  /** HTTPS address via `tailscale serve` (preferred: works with voice input and needs no open port). */
  httpsUrl?: string;
  /** Direct HTTP address on the host/forwarder port (fallback when Tailscale Serve is disabled on the tailnet). */
  directUrl?: string;
  suggested?: string;
}

const LOCAL_HOSTS = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|0\.0\.0\.0)$/i;

export function isLocalUrl(url: string): boolean {
  try {
    return LOCAL_HOSTS.test(new URL(url).hostname);
  } catch {
    return true;
  }
}

export function normalizeUrl(raw: string): string {
  let s = raw.trim();
  if (!/^https?:\/\//i.test(s)) s = `http://${s}`;
  const u = new URL(s);
  if (u.username || u.password) throw new Error('Leave the user name and password out of the address');
  return `${u.protocol}//${u.host}${u.pathname.replace(/\/+$/, '')}`;
}

export class AddressService {
  /** Default address from the config (localhost in development). */
  private readonly fallback: string;
  private readonly envUrl: string | undefined;
  instanceId = '';

  constructor(
    private store: Store,
    private config: Config,
    private fetchFn: typeof fetch,
    private tailscaleStatus: () => Promise<TailscaleInfo> = defaultTailscale(config)
  ) {
    this.envUrl = (config.env.STRATA_PUBLIC_URL || config.env.RENDER_EXTERNAL_URL || '').replace(/\/$/, '') || undefined;
    this.fallback = config.publicUrl;
  }

  /** Load the saved address into the config, so the write guard, invites and OAuth callbacks all agree. */
  async init(): Promise<void> {
    this.instanceId = (await this.store.getSetting<string>('instanceId')) ?? '';
    if (!this.instanceId) {
      this.instanceId = randomBytes(12).toString('base64url');
      await this.store.setSetting('instanceId', this.instanceId);
    }
    this.config.publicUrl = await this.url();
  }

  async url(): Promise<string> {
    return this.envUrl ?? (await this.store.getSetting<string>('publicUrl')) ?? this.fallback;
  }

  async info(): Promise<AddressInfo> {
    const url = await this.url();
    const reach = this.envUrl ? 'server' : ((await this.store.getSetting<Reach>('reach')) ?? 'local');
    const local = isLocalUrl(url);
    return { url, locked: !!this.envUrl, reach, isLocal: local, insecure: !local && url.startsWith('http://') };
  }

  async tailscale(): Promise<TailscaleInfo> {
    return this.tailscaleStatus();
  }

  /** Does this address reach this very instance? Fetches /api/health there and compares instance ids. */
  async reaches(url: string): Promise<{ ok: boolean; error?: string }> {
    try {
      const res = await this.fetchFn(`${url}/api/health`, { signal: AbortSignal.timeout(6000), headers: { accept: 'application/json' } });
      if (!res.ok) return { ok: false, error: `That address answered with ${res.status}. Check it points at this Strata.` };
      const body = (await res.json().catch(() => ({}))) as { instance?: string };
      if (!body.instance) return { ok: false, error: 'Something answered at that address, but it is not Strata.' };
      if (body.instance !== this.instanceId) return { ok: false, error: 'That address opens a different Strata, not this one.' };
      return { ok: true };
    } catch (e) {
      return { ok: false, error: `Could not reach ${url} from this server (${(e as Error).message}). Check the address, and that the server or tunnel is running.` };
    }
  }

  /** Save where the team opens Strata. Tailscale and server addresses must reach this instance first. */
  async set(reach: Reach, rawUrl?: string): Promise<AddressInfo> {
    if (this.envUrl) throw Object.assign(new Error('The address is set by STRATA_PUBLIC_URL on the server'), { status: 409 });
    if (reach === 'local') {
      await this.store.setSetting('publicUrl', null);
      await this.store.setSetting('reach', 'local');
    } else {
      if (!rawUrl) throw Object.assign(new Error('Enter the address your team will open'), { status: 400 });
      let url: string;
      try {
        url = normalizeUrl(rawUrl);
      } catch (e) {
        throw Object.assign(new Error((e as Error).message || 'That does not look like an address'), { status: 400 });
      }
      if (isLocalUrl(url)) throw Object.assign(new Error('That address only works on this computer. Use the address your teammates can open.'), { status: 400 });
      const check = await this.reaches(url);
      if (!check.ok) throw Object.assign(new Error(check.error), { status: 422 });
      await this.store.setSetting('publicUrl', url);
      await this.store.setSetting('reach', reach);
    }
    this.config.publicUrl = await this.url();
    return this.info();
  }
}

function defaultTailscale(config: Config): () => Promise<TailscaleInfo> {
  return async () => {
    const res = await run('tailscale', ['status', '--json'], { timeoutMs: 6000 }).catch(() => ({ code: 1, stdout: '', stderr: 'ENOENT' }));
    if (res.code !== 0 && !res.stdout) return { found: false, running: false };
    try {
      const j = JSON.parse(res.stdout) as { BackendState?: string; Self?: { DNSName?: string; TailscaleIPs?: string[] } };
      const dnsName = j.Self?.DNSName?.replace(/\.$/, '');
      const ip = j.Self?.TailscaleIPs?.find((x) => x.startsWith('100.'));
      const host = dnsName || ip;
      const boundAll = config.env.HOST === '0.0.0.0' || config.env.HOST === '::';
      const directPort = boundAll ? String(config.port) : String(Number(config.env.STRATA_SHARE_PORT ?? 8790));
      const httpsUrl = dnsName ? `https://${dnsName}` : undefined;
      const directUrl = host ? `http://${host}:${directPort}` : undefined;
      return {
        found: true,
        running: j.BackendState === 'Running',
        dnsName,
        ip,
        httpsUrl,
        directUrl,
        suggested: httpsUrl ?? directUrl,
      };
    } catch {
      return { found: true, running: false };
    }
  };
}
