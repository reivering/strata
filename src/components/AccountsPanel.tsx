import { useCallback, useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { api, ApiError, post } from '../lib/api';
import { CopyField, Section } from './ShareModal';
import { ACCOUNTS_EVENT } from './ModelMenu';

type Provider = 'claude' | 'codex' | 'gemini';
type Kind = 'api-key' | 'claude-token' | 'codex-home';

interface AccountView {
  id: string;
  provider: Provider;
  kind: Kind;
  label: string;
  hint?: string;
  memberId?: string;
  limitedUntil?: number;
  ready: boolean;
}

interface Login {
  state: 'idle' | 'waiting' | 'done' | 'failed';
  url?: string;
  code?: string;
  error?: string;
}

const PROVIDERS: { id: Provider; name: string }[] = [
  { id: 'claude', name: 'Claude' },
  { id: 'codex', name: 'ChatGPT' },
  { id: 'gemini', name: 'Gemini' },
];

const KINDS: Record<Provider, { id: Kind; label: string; help: string }[]> = {
  claude: [
    { id: 'claude-token', label: 'Claude subscription (browser sign-in)', help: 'Click Add and sign in to open Claude in your browser and connect your subscription automatically (or paste a token below).' },
    { id: 'api-key', label: 'API key', help: 'From console.anthropic.com, under API keys.' },
  ],
  codex: [
    { id: 'codex-home', label: 'ChatGPT sign-in (browser OAuth)', help: 'Sign in with your ChatGPT plan in your browser. Strata keeps this sign-in in its own folder.' },
    { id: 'api-key', label: 'API key', help: 'From platform.openai.com, under API keys.' },
  ],
  gemini: [{ id: 'api-key', label: 'API key', help: 'From aistudio.google.com, under Get API key.' }],
};

const errText = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Try again.');
const time = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/** Settings, AI accounts: several per provider, shared or your own, used in order with failover. */
export function AccountsPanel({
  isTeam,
  isOwner,
  memberNames,
  defaultName,
}: {
  isTeam: boolean;
  isOwner: boolean;
  memberNames: Record<string, string>;
  defaultName?: string;
}) {
  const [accounts, setAccounts] = useState<AccountView[]>([]);
  const [me, setMe] = useState('');
  const [provider, setProvider] = useState<Provider>('claude');
  const [kind, setKind] = useState<Kind>('claude-token');
  const [label, setLabel] = useState('');
  const [secret, setSecret] = useState('');
  const [personal, setPersonal] = useState(isTeam && !isOwner);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [logins, setLogins] = useState<Record<string, Login>>({});

  const load = useCallback(async () => {
    const r = await api<{ accounts: AccountView[]; me: string }>('/api/ai-accounts');
    setAccounts(r.accounts);
    setMe(r.me);
  }, []);

  useEffect(() => {
    void load().catch((e) => setError(errText(e)));
  }, [load]);

  // Poll browser OAuth sign-ins (ChatGPT & Claude) until they finish.
  useEffect(() => {
    const waiting = Object.entries(logins).filter(([, l]) => l.state === 'waiting');
    if (!waiting.length) return;
    const t = setInterval(async () => {
      for (const [id] of waiting) {
        const acct = accounts.find((a) => a.id === id);
        const endpoint = acct?.kind === 'claude-token' ? `/api/ai-accounts/${id}/claude-login` : `/api/ai-accounts/${id}/codex-login`;
        const l = await api<Login>(endpoint).catch(() => null);
        if (l && l.state !== 'waiting' && l.state !== 'idle') {
          setLogins((s) => ({ ...s, [id]: l }));
          void load();
          window.dispatchEvent(new Event(ACCOUNTS_EVENT));
        } else if (l?.url) {
          setLogins((s) => ({ ...s, [id]: { ...s[id], ...l } }));
        }
      }
    }, 2000);
    return () => clearInterval(t);
  }, [logins, accounts, load]);

  const pickProvider = (p: Provider) => {
    setProvider(p);
    setKind(KINDS[p][0].id);
    setSecret('');
  };

  const signIn = async (id: string, acctKind: Kind = 'codex-home') => {
    setLogins((s) => ({ ...s, [id]: { state: 'waiting' } }));
    try {
      const endpoint = acctKind === 'claude-token' ? `/api/ai-accounts/${id}/claude-login` : `/api/ai-accounts/${id}/codex-login`;
      const l = await post<Login>(endpoint);
      setLogins((s) => ({ ...s, [id]: l }));
    } catch (e) {
      setLogins((s) => ({ ...s, [id]: { state: 'failed', error: errText(e) } }));
    }
  };

  const add = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await post<{ account: AccountView }>('/api/ai-accounts', {
        provider,
        kind,
        label: label || undefined,
        secret: kind === 'codex-home' ? undefined : secret.trim() || undefined,
        personal,
      });
      setLabel('');
      setSecret('');
      await load();
      window.dispatchEvent(new Event(ACCOUNTS_EVENT));
      if (r.account.kind === 'codex-home') void signIn(r.account.id, 'codex-home');
      else if (r.account.kind === 'claude-token' && !r.account.ready) void signIn(r.account.id, 'claude-token');
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    setError(null);
    try {
      await api(`/api/ai-accounts/${id}`, { method: 'DELETE' });
      await load();
      window.dispatchEvent(new Event(ACCOUNTS_EVENT));
    } catch (e) {
      setError(errText(e));
    }
  };

  const help = KINDS[provider].find((k) => k.id === kind)?.help;

  return (
    <div className="space-y-7">
      {error && <p className="text-[12.5px] text-primary border-l-2 border-strong pl-2.5">{error}</p>}

      <Section
        title="How Strata picks an account"
        hint={`${isTeam ? 'Your own accounts first, then shared ones' : 'Accounts in the order you added them'}, then the sign-in on this computer from Setup guide. When one reaches its usage limit, the next takes over and the limited one is skipped until it resets.`}
      >
        {PROVIDERS.map((p) => {
          const list = accounts.filter((a) => a.provider === p.id);
          return (
            <div key={p.id} className="space-y-1.5">
              <div className="text-[12px] text-muted">{p.name}</div>
              {list.length === 0 ? (
                <div className="text-[12px] text-muted px-3 py-2 rounded-[8px] border border-dashed border-hairline">No extra accounts</div>
              ) : (
                <div className="rounded-[10px] border border-hairline divide-y divide-[var(--border-hairline)]">
                  {list.map((a) => {
                    const login = logins[a.id];
                    return (
                      <div key={a.id} className="px-3 py-2 space-y-2">
                        <div className="flex items-center justify-between gap-3 text-[12.5px]">
                          <span className="min-w-0">
                            <span className="text-primary">{a.label}</span>
                            <span className="text-muted ml-2">
                              {a.memberId ? (a.memberId === me ? 'Yours' : memberNames[a.memberId] ?? 'Personal') : 'Shared'}
                              {a.hint ? `, ${a.hint}` : ''}
                            </span>
                          </span>
                          <span className="flex items-center gap-3 shrink-0">
                            <span className="text-[12px] text-muted tabular-nums">
                              {!a.ready ? 'Not signed in' : a.limitedUntil ? `At its limit until ${time(a.limitedUntil)}` : 'Ready'}
                            </span>
                            {!a.ready && (a.kind === 'codex-home' || a.kind === 'claude-token') && login?.state !== 'waiting' && (
                              <button onClick={() => void signIn(a.id, a.kind)} className="text-[12px] text-secondary hover:text-primary cursor-pointer">
                                Sign in
                              </button>
                            )}
                            <button onClick={() => void remove(a.id)} className="text-muted hover:text-primary cursor-pointer" aria-label={`Remove ${a.label}`}>
                              <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                            </button>
                          </span>
                        </div>
                        {login?.state === 'waiting' && (
                          <div className="space-y-1.5 text-[12px] text-secondary">
                            {login.url ? (
                              <>
                                <div className="flex items-center gap-2 flex-wrap">
                                  <a
                                    href={login.url}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center h-7 px-2.5 rounded-[7px] btn-primary text-[12px] font-medium"
                                  >
                                    Open {a.provider === 'claude' ? 'Claude' : 'ChatGPT'} in browser
                                  </a>
                                  <span className="text-muted">This page updates automatically when you finish.</span>
                                </div>
                                {login.code && <CopyField value={login.code} />}
                              </>
                            ) : (
                              <div>Starting browser sign-in...</div>
                            )}
                          </div>
                        )}
                        {login?.state === 'failed' && <div className="text-[12px] text-primary">{login.error}</div>}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </Section>

      <Section title="Add an account">
        <div className="grid grid-cols-2 gap-2">
          <select aria-label="AI provider" value={provider} onChange={(e) => pickProvider(e.target.value as Provider)} className="h-8 px-2 rounded-[8px] bg-canvas border border-hairline text-[12.5px] text-primary outline-none cursor-pointer">
            {PROVIDERS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <select aria-label="Account authentication type" value={kind} onChange={(e) => setKind(e.target.value as Kind)} className="h-8 px-2 rounded-[8px] bg-canvas border border-hairline text-[12.5px] text-primary outline-none cursor-pointer">
            {KINDS[provider].map((k) => (
              <option key={k.id} value={k.id}>
                {k.label}
              </option>
            ))}
          </select>
        </div>
        {help && <p className="text-[12px] text-muted">{help}</p>}
        <input
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder={defaultName ? `Name, e.g. ${defaultName}'s ${PROVIDERS.find((p) => p.id === provider)?.name}` : `Name, e.g. Anan's Claude or Company Claude`}
          className="w-full h-8 px-3 rounded-[8px] bg-canvas border border-hairline text-[12.5px] text-primary placeholder:text-muted outline-none focus:border-strong"
        />
        {kind !== 'codex-home' && (
          <input
            type="password"
            autoComplete="off"
            value={secret}
            onChange={(e) => setSecret(e.target.value)}
            placeholder={kind === 'api-key' ? 'API key' : 'Optional: paste token manually (or leave blank to sign in via browser)'}
            className="w-full h-8 px-3 rounded-[8px] bg-canvas border border-hairline text-[12.5px] text-primary font-mono placeholder:text-muted outline-none focus:border-strong"
          />
        )}
        {isTeam && (
          <label className="flex items-center gap-2.5 cursor-pointer">
            <input type="checkbox" checked={personal || !isOwner} disabled={!isOwner} onChange={(e) => setPersonal(e.target.checked)} className="accent-[var(--accent)]" />
            <span className="text-[12.5px] text-primary">Only for my runs</span>
            {!isOwner && <span className="text-[12px] text-muted">The owner adds shared accounts</span>}
          </label>
        )}
        <button onClick={() => void add()} disabled={busy || (kind === 'api-key' && !secret.trim())} className="h-8 px-3 rounded-[8px] btn-primary text-[12px] font-medium cursor-pointer disabled:opacity-40">
          {kind === 'codex-home' || (kind === 'claude-token' && !secret.trim()) ? 'Sign in via browser' : 'Add account'}
        </button>
      </Section>
    </div>
  );
}
