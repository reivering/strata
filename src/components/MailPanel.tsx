import { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import { accessApi, type MailView } from '../lib/access';
import { ApiError } from '../lib/api';
import { Section } from './ShareModal';

type Preset = MailView['preset'];
const PRESET_NAMES: Record<Preset, string> = { gmail: 'Gmail', outlook: 'Outlook', resend: 'Resend', custom: 'Other server' };
const errText = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Try again.');
const input = 'w-full h-8 px-3 rounded-[8px] bg-canvas border border-hairline text-[12.5px] text-primary placeholder:text-muted outline-none focus:border-strong disabled:opacity-60';
const ghost = 'h-8 px-3 whitespace-nowrap shrink-0 rounded-[8px] border border-hairline text-[12px] text-secondary hover:text-primary cursor-pointer disabled:opacity-40';

/** Settings, Email: the server that sends invites. Owner only. */
export function MailPanel({ isOwner, ownerEmail }: { isOwner: boolean; ownerEmail?: string }) {
  const [mail, setMail] = useState<MailView | null>(null);
  const [help, setHelp] = useState<Record<string, string>>({});
  const [form, setForm] = useState<Partial<MailView> & { pass?: string }>({});
  const [testTo, setTestTo] = useState(ownerEmail ?? '');
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isOwner) return;
    accessApi
      .mail()
      .then((r) => {
        setMail(r.mail);
        setForm({ ...r.mail, pass: '' });
        setHelp(Object.fromEntries(Object.entries(r.presets).map(([k, v]) => [k, v.help])));
      })
      .catch((e) => setNote({ ok: false, text: errText(e) }));
  }, [isOwner]);

  if (!isOwner) return <p className="text-[12.5px] text-secondary">The workspace owner sets up email.</p>;
  if (!mail) return note ? <p className="text-[12.5px] text-primary">{note.text}</p> : <p className="text-[12.5px] text-muted">Loading</p>;

  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const locked = mail.locked;
  const preset = form.preset ?? 'gmail';

  const act = async (fn: () => Promise<{ ok: boolean; error?: string } | void>, okText: string) => {
    setBusy(true);
    setNote(null);
    try {
      const r = await fn();
      setNote(r && !r.ok ? { ok: false, text: r.error ?? 'It did not work' } : { ok: true, text: okText });
    } catch (e) {
      setNote({ ok: false, text: errText(e) });
    } finally {
      setBusy(false);
    }
  };

  const save = () =>
    act(async () => {
      const r = await accessApi.saveMail({ preset, host: form.host, port: Number(form.port), secure: form.secure, user: form.user, from: form.from, pass: form.pass || undefined });
      setMail(r.mail);
      setForm({ ...r.mail, pass: '' });
    }, 'Saved');

  return (
    <div className="space-y-7">
      <Section
        title="Send invites by email"
        hint={locked ? 'Set by SMTP_HOST and the other SMTP settings on the server, so they are changed there.' : 'Optional. Without it, copy invite links and send them yourself.'}
      >
        {!locked && (
          <div className="flex flex-wrap gap-1.5">
            {(Object.keys(PRESET_NAMES) as Preset[]).map((p) => (
              <button
                key={p}
                onClick={() => set({ preset: p })}
                className={`h-8 px-3 rounded-[8px] border text-[12px] cursor-pointer ${preset === p ? 'bg-selected border-strong text-primary' : 'border-hairline text-secondary hover:text-primary'}`}
              >
                {PRESET_NAMES[p]}
              </button>
            ))}
          </div>
        )}
        {!locked && help[preset] && <p className="text-[12px] text-muted">{help[preset]}</p>}

        <div className="grid grid-cols-2 gap-2">
          {(preset === 'custom' || locked) && (
            <>
              <input className={input} disabled={locked} value={form.host ?? ''} onChange={(e) => set({ host: e.target.value })} placeholder="smtp.example.com" aria-label="Server" />
              <div className="flex gap-2">
                <input className={input} disabled={locked} value={form.port ?? ''} onChange={(e) => set({ port: Number(e.target.value) || undefined })} placeholder="587" aria-label="Port" inputMode="numeric" />
                <label className="flex items-center gap-1.5 text-[12px] text-secondary shrink-0">
                  <input type="checkbox" disabled={locked} checked={!!form.secure} onChange={(e) => set({ secure: e.target.checked })} className="accent-[var(--accent)]" />
                  TLS
                </label>
              </div>
            </>
          )}
          {preset !== 'resend' && <input className={input} disabled={locked} value={form.user ?? ''} onChange={(e) => set({ user: e.target.value })} placeholder="Sign-in, usually your email" aria-label="User" />}
          {!locked && (
            <input
              className={input}
              type="password"
              autoComplete="new-password"
              value={form.pass ?? ''}
              onChange={(e) => set({ pass: e.target.value })}
              placeholder={mail.hasPassword ? 'Saved. Type to replace it.' : preset === 'resend' ? 'Resend API key' : preset === 'gmail' ? 'App password' : 'Password'}
              aria-label="Password"
            />
          )}
          <input className={`${input} col-span-2`} disabled={locked} value={form.from ?? ''} onChange={(e) => set({ from: e.target.value })} placeholder="From, for example Studio <you@studio.dev>" aria-label="From" />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!locked && (
            <button disabled={busy} onClick={() => void save()} className="h-8 px-3 rounded-[8px] btn-primary text-[12px] font-medium cursor-pointer disabled:opacity-40">
              Save
            </button>
          )}
          <button disabled={busy} onClick={() => void act(() => accessApi.verifyMail(), 'The server accepted the sign-in')} className={ghost}>
            Check connection
          </button>
        </div>
      </Section>

      <Section title="Send a test email">
        <div className="flex gap-2">
          <input className={input} type="email" value={testTo} onChange={(e) => setTestTo(e.target.value)} placeholder="you@example.com" />
          <button disabled={busy || !testTo.trim()} onClick={() => void act(() => accessApi.testMail(testTo.trim()), `Sent to ${testTo.trim()}`)} className={ghost}>
            Send test
          </button>
        </div>
      </Section>

      {note && (
        <p className={`text-[12.5px] flex items-center gap-1.5 ${note.ok ? 'text-secondary' : 'text-primary border-l-2 border-strong pl-2.5'}`}>
          {note.ok && <Check className="w-3.5 h-3.5" strokeWidth={1.5} />}
          {note.text}
        </p>
      )}
    </div>
  );
}
