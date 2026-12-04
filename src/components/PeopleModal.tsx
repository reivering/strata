import React, { useCallback, useEffect, useState } from 'react';
import { Copy, Link2, Mail, X } from 'lucide-react';
import { api, post } from '../lib/api';
import type { Member } from '../types/strata';
import { inputClass, ProfileForm } from './Welcome';

interface Invite {
  id: string;
  email: string | null;
  createdAt: string;
}

/** Your profile, everyone in the workspace, and invites by link or email. */
export const PeopleModal: React.FC<{
  open: boolean;
  onClose: () => void;
  me: Member;
  members: Record<string, Member>;
  onSignOut: () => Promise<void>;
}> = ({ open, onClose, me, members, onSignOut }) => {
  const [invites, setInvites] = useState<Invite[]>([]);
  const [email, setEmail] = useState('');
  const [fresh, setFresh] = useState<{ url: string; email: string | null } | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);

  const loadInvites = useCallback(() => {
    api<{ invites: Invite[] }>('/api/invites')
      .then((r) => setInvites(r.invites))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!open) return;
    setFresh(null);
    setError(null);
    loadInvites();
  }, [open, loadInvites]);

  if (!open) return null;

  const run = async (fn: () => Promise<void>) => {
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const createInvite = (forEmail?: string) =>
    run(async () => {
      const res = await post<{ url: string; invite: Invite }>('/api/invites', forEmail ? { email: forEmail } : {});
      setFresh({ url: res.url, email: res.invite.email });
      setCopied(false);
      setEmail('');
      loadInvites();
    });

  const copy = async (text: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
  };

  // shortcut: email invites open a draft in your mail app; set up SMTP if invites should go out from the server.
  const mailto = (to: string, url: string) =>
    `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(`${me.name} invited you to Strata`)}&body=${encodeURIComponent(
      `${me.name} invited you to their Strata workspace.\n\nJoin here: ${url}\n\nThis link works once.`
    )}`;

  const people = Object.values(members);

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="People and invites"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[520px] max-h-[90vh] overflow-y-auto rounded-[16px] bg-elevated border border-strong"
      >
        <div className="px-5 py-4 border-b border-hairline flex items-center justify-between">
          <span className="text-[14px] font-semibold text-primary">People and invites</span>
          <button onClick={onClose} aria-label="Close" className="text-muted hover:text-primary cursor-pointer">
            <X className="w-4 h-4" strokeWidth={1.5} />
          </button>
        </div>

        <div className="p-5 space-y-6">
          <section className="space-y-3">
            <h3 className="text-[13px] font-medium text-primary">Invite people</h3>
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (email.trim()) void createInvite(email.trim());
              }}
            >
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@company.com" className={inputClass} />
              <button type="submit" disabled={!email.trim()} className="h-9 px-3 rounded-[8px] btn-primary text-[12.5px] font-medium flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-40">
                <Mail className="w-3.5 h-3.5" strokeWidth={1.5} />
                <span>Invite by email</span>
              </button>
            </form>
            <button onClick={() => void createInvite()} className="h-8 px-3 rounded-[8px] bg-surface border border-hairline hover:border-strong text-[12.5px] text-secondary hover:text-primary flex items-center gap-1.5 cursor-pointer">
              <Link2 className="w-3.5 h-3.5" strokeWidth={1.5} />
              <span>Create an invite link</span>
            </button>

            {fresh && (
              <div className="p-3 rounded-[10px] bg-surface border border-hairline space-y-2">
                <div className="text-[12px] text-secondary">
                  {fresh.email ? `Invite for ${fresh.email}. It works once.` : 'Anyone with this link can join until you revoke it.'}
                </div>
                <div className="flex gap-2">
                  <input readOnly value={fresh.url} onFocus={(e) => e.target.select()} className={`${inputClass} font-mono text-[11.5px]`} />
                  <button onClick={() => void copy(fresh.url)} className="h-9 px-3 rounded-[8px] bg-subtle border border-hairline hover:border-strong text-[12px] text-primary flex items-center gap-1.5 shrink-0 cursor-pointer">
                    <Copy className="w-3.5 h-3.5" strokeWidth={1.5} />
                    <span>{copied ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
                {fresh.email && (
                  <a href={mailto(fresh.email, fresh.url)} className="inline-flex h-8 px-3 rounded-[8px] btn-primary text-[12px] font-medium items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5" strokeWidth={1.5} />
                    <span>Open email draft</span>
                  </a>
                )}
              </div>
            )}

            {invites.length > 0 && (
              <div className="space-y-1">
                <div className="text-[12px] text-muted">Open invites</div>
                {invites.map((inv) => (
                  <div key={inv.id} className="h-9 px-3 rounded-[8px] bg-surface border border-hairline flex items-center justify-between gap-2 text-[12.5px]">
                    <span className="text-secondary truncate">{inv.email ?? 'Invite link'}</span>
                    <button
                      onClick={() =>
                        void run(async () => {
                          await api(`/api/invites/${encodeURIComponent(inv.id)}`, { method: 'DELETE' });
                          loadInvites();
                        })
                      }
                      className="text-[12px] text-muted hover:text-primary cursor-pointer shrink-0"
                    >
                      Revoke
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="space-y-2">
            <h3 className="text-[13px] font-medium text-primary">
              Members <span className="text-muted font-normal tabular-nums">{people.length}</span>
            </h3>
            {people.map((m) => (
              <div key={m.id} className="h-11 px-3 rounded-[8px] bg-surface border border-hairline flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-6 h-6 rounded-full bg-subtle border border-hairline flex items-center justify-center text-[10.5px] font-medium text-secondary shrink-0">
                    {m.initials}
                  </div>
                  <div className="min-w-0">
                    <div className="text-[13px] text-primary truncate">
                      {m.name}
                      {m.id === me.id && <span className="text-muted"> (you)</span>}
                    </div>
                    <div className="text-[11.5px] text-muted truncate">{[m.isOwner ? 'Owner' : '', m.role].filter(Boolean).join(', ') || m.handle}</div>
                  </div>
                </div>
                {me.isOwner && m.id !== me.id && (
                  <button
                    onClick={() => {
                      if (window.confirm(`Remove ${m.name} from this workspace?`)) void run(() => api(`/api/members/${encodeURIComponent(m.id)}`, { method: 'DELETE' }).then(() => undefined));
                    }}
                    className="text-[12px] text-muted hover:text-primary cursor-pointer shrink-0"
                  >
                    Remove
                  </button>
                )}
              </div>
            ))}
          </section>

          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-[13px] font-medium text-primary">Your profile</h3>
              <button onClick={() => setEditing((v) => !v)} className="text-[12px] text-muted hover:text-primary cursor-pointer">
                {editing ? 'Cancel' : 'Edit'}
              </button>
            </div>
            {editing && (
              <ProfileForm
                submitLabel="Save profile"
                initial={{ name: me.name, role: me.role }}
                onSubmit={async (name, role) => {
                  await api('/api/members/me', { method: 'PATCH', json: { name, role } });
                  setEditing(false);
                }}
              />
            )}
            <button onClick={() => void onSignOut()} className="text-[12.5px] text-secondary hover:text-primary cursor-pointer">
              Sign out of this browser
            </button>
          </section>

          {error && <div className="text-[12px] text-secondary">{error}</div>}
        </div>
      </div>
    </div>
  );
};
