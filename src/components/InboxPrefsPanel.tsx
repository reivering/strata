import { useEffect, useState } from 'react';
import type { InboxItem, InboxPrefs } from '../types/strata';
import { ApiError } from '../lib/api';
import { inboxApi } from '../lib/inbox';
import { Section } from './ShareModal';

const errText = (e: unknown) => (e instanceof ApiError ? e.message : 'Could not save. Try again.');

/** Settings, Agents: when agents may resume on their own, and when your AI may answer for you. */
export function InboxPrefsPanel({ isTeam }: { isTeam: boolean }) {
  const [prefs, setPrefs] = useState<InboxPrefs | null>(null);
  const [team, setTeam] = useState(false);
  const [isOwner, setIsOwner] = useState(false);
  const [rules, setRules] = useState('');
  const [log, setLog] = useState<InboxItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    inboxApi
      .prefs()
      .then((r) => {
        setPrefs(r.prefs);
        setRules(r.prefs.autoAnswer.rules);
        setTeam(r.team.askBeforeResume);
        setIsOwner(r.isOwner);
      })
      .catch((e) => setError(errText(e)));
    inboxApi
      .aiLog()
      .then((r) => setLog(r.items))
      .catch(() => setLog([]));
  }, []);

  const save = async (patch: Partial<InboxPrefs>) => {
    setError(null);
    setSaved(false);
    try {
      const r = await inboxApi.setPrefs(patch);
      setPrefs(r.prefs);
      setSaved(true);
    } catch (e) {
      setError(errText(e));
    }
  };

  if (!prefs) return error ? <p className="text-[12.5px] text-primary">{error}</p> : <p className="text-[12.5px] text-muted">Loading</p>;

  const radio = (value: InboxPrefs['askBeforeResume'], label: string, hint: string) => (
    <label key={value} className="flex items-start gap-2.5 py-1.5 cursor-pointer">
      <input type="radio" name="askBeforeResume" checked={prefs.askBeforeResume === value} onChange={() => void save({ askBeforeResume: value })} className="mt-0.5 accent-[var(--accent)]" />
      <span>
        <span className="block text-[12.5px] text-primary">{label}</span>
        <span className="block text-[12px] text-muted">{hint}</span>
      </span>
    </label>
  );

  return (
    <div className="space-y-7">
      {error && <p className="text-[12.5px] text-primary border-l-2 border-strong pl-2.5">{error}</p>}

      <Section
        title="When someone answers your agent"
        hint={isTeam ? 'After a reviewer answers a question or asks for changes, your agent resumes on its own. You can ask to approve each run first. A single task can override this.' : 'Agents resume as soon as you answer. You can ask to approve each run first. A single task can override this.'}
      >
        <div>
          {radio('team', `Use the team default (${team ? 'ask me first' : 'resume on its own'})`, 'Set by the workspace owner.')}
          {radio('always', 'Ask me before resuming', 'The run waits in your Inbox until you approve or edit it.')}
          {radio('never', 'Resume on its own', `Stops after 5 automatic runs in a row so it never loops.`)}
        </div>
      </Section>

      {isOwner && isTeam && (
        <Section title="Team default">
          <label className="flex items-center gap-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={team}
              onChange={async (e) => {
                const v = e.target.checked;
                try {
                  await inboxApi.setTeam(v);
                  setTeam(v);
                } catch (err) {
                  setError(errText(err));
                }
              }}
              className="accent-[var(--accent)]"
            />
            <span className="text-[12.5px] text-primary">Ask the assignee before an agent resumes</span>
          </label>
        </Section>
      )}

      <Section title="Let my AI answer some questions" hint="Off by default. Write rules in plain words. Your AI answers only questions the rules cover, and every answer is labelled as your AI's and listed below.">
        <label className="flex items-center gap-2.5 cursor-pointer">
          <input type="checkbox" checked={prefs.autoAnswer.enabled} onChange={(e) => void save({ autoAnswer: { enabled: e.target.checked, rules } })} className="accent-[var(--accent)]" />
          <span className="text-[12.5px] text-primary">Answer questions that match my rules</span>
        </label>
        <textarea
          value={rules}
          onChange={(e) => {
            setRules(e.target.value);
            setSaved(false);
          }}
          rows={4}
          placeholder={'For example: for storage always choose SQLite.\nNaming questions: follow the existing code.'}
          className="w-full px-3 py-2 rounded-[8px] bg-canvas border border-hairline text-[12.5px] text-primary placeholder:text-muted outline-none focus:border-strong resize-y"
        />
        <div className="flex items-center gap-2">
          <button
            disabled={rules === prefs.autoAnswer.rules}
            onClick={() => void save({ autoAnswer: { enabled: prefs.autoAnswer.enabled, rules } })}
            className="h-8 px-3 rounded-[8px] border border-hairline text-[12px] text-secondary hover:text-primary cursor-pointer disabled:opacity-40"
          >
            Save rules
          </button>
          {saved && <span className="text-[12px] text-muted">Saved</span>}
        </div>
      </Section>

      <Section title="Answers your AI gave" hint={log.length ? undefined : 'None yet.'}>
        {log.length > 0 && (
          <div className="rounded-[10px] border border-hairline divide-y divide-[var(--border-hairline)]">
            {log.slice(0, 30).map((i) => (
              <div key={i.id} className="px-3 py-2 text-[12px]">
                <div className="text-primary">{i.title.replace(/^Your AI answered: /, '')}</div>
                <div className="text-muted">{i.body}</div>
              </div>
            ))}
          </div>
        )}
      </Section>
    </div>
  );
}
