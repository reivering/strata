import React, { useEffect, useState } from 'react';
import { api, post } from '../lib/api';
import type { Member } from '../types/strata';

export const StrataMark: React.FC = () => (
  <div className="w-6 h-6 rounded-[6px] bg-accent flex items-center justify-center shrink-0">
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M2 4.5L8 2L14 4.5L8 7L2 4.5Z" fill="white" />
      <path d="M2 8L8 10.5L14 8" stroke="white" strokeOpacity="0.8" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M2 11.2L8 13.7L14 11.2" stroke="white" strokeOpacity="0.55" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  </div>
);

export const inputClass =
  'w-full h-9 px-3 rounded-[8px] bg-canvas border border-hairline text-[13px] text-primary placeholder:text-muted outline-none focus:border-strong';

/** Name and role, used for first-run setup, joining by invite and editing your profile. */
export const ProfileForm: React.FC<{
  submitLabel: string;
  initial?: { name: string; role: string };
  onSubmit: (name: string, role: string) => Promise<void>;
}> = ({ submitLabel, initial, onSubmit }) => {
  const [name, setName] = useState(initial?.name ?? '');
  const [role, setRole] = useState(initial?.role ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!name.trim()) return;
        setBusy(true);
        setError(null);
        try {
          await onSubmit(name.trim(), role.trim());
        } catch (err) {
          setError((err as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <label className="block space-y-1.5">
        <span className="text-[12px] text-secondary">Your name</span>
        <input autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={60} className={inputClass} placeholder="Alex Rivera" />
      </label>
      <label className="block space-y-1.5">
        <span className="text-[12px] text-secondary">Role (optional)</span>
        <input value={role} onChange={(e) => setRole(e.target.value)} maxLength={60} className={inputClass} placeholder="Product designer" />
      </label>
      {error && <div className="text-[12px] text-secondary">{error}</div>}
      <button type="submit" disabled={busy || !name.trim()} className="w-full h-9 rounded-[8px] btn-primary text-[13px] font-medium cursor-pointer disabled:opacity-40">
        {busy ? 'Saving' : submitLabel}
      </button>
    </form>
  );
};

const Card: React.FC<{ title: string; body: React.ReactNode; children?: React.ReactNode }> = ({ title, body, children }) => (
  <div className="min-h-screen w-full bg-canvas text-primary flex items-center justify-center p-4">
    <div className="w-full max-w-[400px] rounded-[16px] bg-elevated border border-strong p-6 space-y-5">
      <div className="flex items-center gap-2.5">
        <StrataMark />
        <span className="text-[14px] font-semibold">Strata</span>
      </div>
      <div>
        <h1 className="text-[18px] font-semibold">{title}</h1>
        <div className="text-[13px] text-secondary mt-1 leading-relaxed">{body}</div>
      </div>
      {children}
    </div>
  </div>
);

type MeState = { kind: 'loading' } | { kind: 'offline' } | { kind: 'ready'; member: Member | null; hasOwner: boolean };

/** Decides who is using this browser before the workspace loads. */
export const Welcome: React.FC<{ children: (me: Member, signOut: () => Promise<void>) => React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<MeState>({ kind: 'loading' });
  const [invite, setInvite] = useState(() => new URLSearchParams(window.location.search).get('invite'));
  const [inviteCheck, setInviteCheck] = useState<'checking' | 'invalid' | { email: string | null }>('checking');

  const load = async () => {
    try {
      const me = await api<{ member: Member | null; hasOwner: boolean }>('/api/me');
      setState({ kind: 'ready', ...me });
    } catch {
      setState({ kind: 'offline' });
    }
  };

  useEffect(() => {
    void load();
  }, []);

  useEffect(() => {
    if (!invite) return;
    api<{ email: string | null }>(`/api/join/${encodeURIComponent(invite)}`)
      .then((r) => setInviteCheck({ email: r.email }))
      .catch(() => setInviteCheck('invalid'));
  }, [invite]);

  // Already signed in here: the invite link has nothing left to do.
  useEffect(() => {
    if (state.kind === 'ready' && state.member && invite) clearInvite();
  }, [state, invite]);

  function clearInvite() {
    window.history.replaceState(null, '', window.location.pathname);
    setInvite(null);
  }

  const signOut = async () => {
    if (!window.confirm('Sign out of this browser? There are no passwords, so you will need a new invite link to get back in.')) return;
    await post('/api/sign-out');
    await load();
  };

  if (state.kind === 'loading') return <div className="h-screen w-screen bg-canvas text-muted flex items-center justify-center text-[13px]">Loading</div>;

  if (state.kind === 'offline') {
    return (
      <Card title="Strata server is not running" body="Start it with npm run dev, then try again.">
        <button onClick={() => void load()} className="w-full h-9 rounded-[8px] btn-primary text-[13px] font-medium cursor-pointer">
          Try again
        </button>
      </Card>
    );
  }

  if (state.member) return <>{children(state.member, signOut)}</>;

  if (invite) {
    if (inviteCheck === 'checking') return <Card title="Checking your invite" body="One moment." />;
    if (inviteCheck === 'invalid') return <Card title="This invite link is no longer valid" body="It was used already or revoked. Ask your team for a new one." />;
    return (
      <Card
        title="Join this workspace"
        body={inviteCheck.email ? `You were invited as ${inviteCheck.email}. Tell your team who you are.` : 'Tell your team who you are. Your name shows on cards, comments and chat.'}
      >
        <ProfileForm
          submitLabel="Join workspace"
          onSubmit={async (name, role) => {
            await post(`/api/join/${encodeURIComponent(invite)}`, { name, role });
            clearInvite();
            await load();
          }}
        />
      </Card>
    );
  }

  if (!state.hasOwner) {
    return (
      <Card title="Set up your workspace" body="You are the first person here, so you will own this workspace and can invite your team next.">
        <ProfileForm
          submitLabel="Create workspace"
          onSubmit={async (name, role) => {
            await post('/api/setup', { name, role });
            await load();
          }}
        />
      </Card>
    );
  }

  return (
    <Card
      title="You need an invite"
      body={
        <>
          Ask someone in this workspace for an invite link. If this is your own server and you lost access, run{' '}
          <code className="font-mono text-[12px] text-primary">npm run seed -- --invite</code> to print a new one.
        </>
      }
    />
  );
};
