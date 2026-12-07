import { useEffect, useState, type ReactNode } from 'react';
import { Check, Laptop, Network, Server } from 'lucide-react';
import { accessApi, type AddressStatus, type Reach } from '../../lib/access';
import { ApiError } from '../../lib/api';

const TAILSCALE_SHARING = 'https://tailscale.com/kb/1084/sharing';
const DEPLOY_GUIDE = 'https://github.com/vapourdeus/strata/blob/main/docs/deploy.md';

const OPTIONS: { id: Reach; title: string; desc: string; icon: ReactNode }[] = [
  { id: 'local', title: 'Only this computer', desc: 'For now. Invites cannot reach anyone else until you change this in Settings.', icon: <Laptop className="w-4 h-4" strokeWidth={1.5} /> },
  { id: 'tailscale', title: 'Over Tailscale', desc: 'Teammates on your tailnet open Strata at this computer’s Tailscale name.', icon: <Network className="w-4 h-4" strokeWidth={1.5} /> },
  { id: 'server', title: 'On a server or domain', desc: 'Strata runs somewhere your team can reach, such as a VPS, Render or behind a reverse proxy.', icon: <Server className="w-4 h-4" strokeWidth={1.5} /> },
];

/**
 * "Where will your team open Strata?" Strata records the address and checks it reaches this
 * instance. It never opens ports, sets up HTTPS or installs Tailscale: that is the host's part.
 */
export function AddressPicker({ onSaved, compact }: { onSaved?: (a: AddressStatus) => void; compact?: boolean }) {
  const [status, setStatus] = useState<AddressStatus | null>(null);
  const [reach, setReach] = useState<Reach>('local');
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [enableServeUrl, setEnableServeUrl] = useState<string | null>(null);
  const [fallbackDirectUrl, setFallbackDirectUrl] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    accessApi
      .address()
      .then((a) => {
        setStatus(a);
        setReach(a.reach);
        if (!a.isLocal) setUrl(a.url);
        else if (a.tailscale?.suggested) setUrl(a.tailscale.suggested);
      })
      .catch(() => setStatus(null));
  }, []);

  const pick = (r: Reach) => {
    setReach(r);
    setError(null);
    setEnableServeUrl(null);
    setFallbackDirectUrl(null);
    setSaved(false);
    if (r === 'tailscale' && status?.tailscale?.suggested && (!url || status.isLocal)) setUrl(status.tailscale.suggested);
    if (r === 'server' && (url === status?.tailscale?.suggested || url === status?.tailscale?.httpsUrl || url === status?.tailscale?.directUrl)) setUrl('');
  };

  const save = async (override?: { url?: string; tailscaleMode?: 'https' | 'direct' }) => {
    setBusy(true);
    setError(null);
    setEnableServeUrl(null);
    setFallbackDirectUrl(null);
    try {
      const targetUrl = override?.url ?? url;
      const autoEnable = reach === 'tailscale' && Boolean(status?.tailscale?.running);
      const next = await accessApi.setAddress(
        reach,
        reach === 'local' ? undefined : targetUrl,
        autoEnable ? { autoEnable: true, ...(override?.tailscaleMode ? { tailscaleMode: override.tailscaleMode } : {}) } : undefined
      );
      setStatus((s) => ({ ...next, tailscale: s?.tailscale }));
      if (!next.isLocal) setUrl(next.url);
      setSaved(true);
      onSaved?.(next);
    } catch (e) {
      if (e instanceof ApiError) {
        setError(e.message);
        if (typeof e.body.enableServeUrl === 'string') setEnableServeUrl(e.body.enableServeUrl);
        if (e.body.canFallbackDirect && typeof e.body.directUrl === 'string') setFallbackDirectUrl(e.body.directUrl);
      } else {
        setError('Could not save the address');
      }
    } finally {
      setBusy(false);
    }
  };

  if (status?.locked) {
    return (
      <div className="p-3.5 rounded-[10px] bg-surface border border-hairline space-y-1">
        <div className="text-[13px] text-primary font-mono">{status.url}</div>
        <p className="text-[12px] text-muted">Set by STRATA_PUBLIC_URL on the server, so it is changed there.</p>
      </div>
    );
  }

  const ts = status?.tailscale;
  const usingAutoHttps = reach === 'tailscale' && Boolean(ts?.running && ts.httpsUrl && (!url.trim() || url.trim() === ts.httpsUrl));
  return (
    <div className="space-y-2.5">
      <div className="space-y-2" role="radiogroup" aria-label="Where will your team open Strata">
        {OPTIONS.map((o) => (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={reach === o.id}
            onClick={() => pick(o.id)}
            className={`w-full text-left ${compact ? 'p-3' : 'p-3.5'} rounded-[10px] border flex items-start gap-3 cursor-pointer transition-colors ${
              reach === o.id ? 'bg-selected border-strong' : 'bg-surface border-hairline hover:border-strong'
            }`}
          >
            <span className="w-7 h-7 rounded-[7px] bg-subtle border border-hairline flex items-center justify-center text-secondary shrink-0">{o.icon}</span>
            <span className="flex-1 min-w-0">
              <span className="block text-[13px] font-medium text-primary">{o.title}</span>
              <span className="block text-[12px] text-secondary mt-0.5 leading-relaxed">{o.desc}</span>
            </span>
            {reach === o.id && <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent)] mt-2 shrink-0" />}
          </button>
        ))}
      </div>

      {reach === 'tailscale' && (
        <p className="text-[12px] text-secondary leading-relaxed">
          {ts?.found && ts.running
            ? `Found Tailscale on this computer${ts.dnsName ? ` as ${ts.dnsName}` : ''}. Strata will turn on Tailscale HTTPS for you automatically when you save. `
            : ts?.found
              ? 'Tailscale is installed but not signed in. Open Tailscale and sign in, or type the address below. '
              : 'Tailscale was not found on this computer. Install it, or type the address below. '}
          Teammates must be on the same tailnet.{' '}
          <a href={TAILSCALE_SHARING} target="_blank" rel="noreferrer" className="text-primary underline underline-offset-2">
            How Tailscale sharing works
          </a>
        </p>
      )}

      {reach !== 'local' && (
        <input
          value={url}
          onChange={(e) => {
            setUrl(e.target.value);
            setSaved(false);
          }}
          placeholder={reach === 'tailscale' ? 'https://my-pc.tail1234.ts.net' : 'https://strata.yourteam.com'}
          className="w-full h-9 px-3 rounded-[8px] bg-canvas border border-hairline text-[13px] text-primary font-mono placeholder:text-muted outline-none focus:border-strong"
          aria-label="Address"
        />
      )}

      {reach !== 'local' && url.startsWith('http://') && (
        <p className="text-[12px] text-muted leading-relaxed">
          Plain http works, but browsers turn off voice input for teammates on it. Use Tailscale’s https address or a reverse proxy for https.{' '}
          <a href={DEPLOY_GUIDE} target="_blank" rel="noreferrer" className="text-secondary underline underline-offset-2">
            Deploy guide
          </a>
        </p>
      )}

      {error && (
        <div role="alert" className="text-[12.5px] text-primary border-l-2 border-strong pl-2.5 space-y-2">
          <p>{error}</p>
          <div className="flex flex-wrap items-center gap-2">
            {enableServeUrl && (
              <a
                href={enableServeUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center h-7 px-2.5 rounded-[7px] bg-subtle border border-strong text-[12px] text-primary hover:bg-selected"
              >
                Enable Tailscale Serve in browser
              </a>
            )}
            {fallbackDirectUrl && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void save({ url: fallbackDirectUrl, tailscaleMode: 'direct' })}
                className="h-7 px-2.5 rounded-[7px] bg-subtle border border-hairline hover:border-strong text-[12px] text-primary cursor-pointer disabled:opacity-40"
              >
                Use direct Tailscale HTTP ({fallbackDirectUrl})
              </button>
            )}
          </div>
        </div>
      )}

      <div className="flex items-center gap-2 flex-wrap">
        <button
          type="button"
          disabled={busy || (reach !== 'local' && !url.trim())}
          onClick={() => void save()}
          className="h-8 px-3.5 rounded-[8px] btn-primary text-[12.5px] font-medium cursor-pointer disabled:opacity-40"
        >
          {busy
            ? reach === 'local'
              ? 'Saving'
              : usingAutoHttps
                ? 'Enabling Tailscale HTTPS...'
                : 'Checking the address'
            : reach === 'local'
              ? 'Use this computer only'
              : usingAutoHttps
                ? 'Enable Tailscale HTTPS & save'
                : 'Check and save'}
        </button>
        {saved && (
          <span className="text-[12px] text-secondary flex items-center gap-1">
            <Check className="w-3.5 h-3.5" strokeWidth={1.5} />
            {reach === 'local' ? 'Saved' : 'Reaches this Strata. Saved.'}
          </span>
        )}
      </div>
    </div>
  );
}
