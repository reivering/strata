import { useEffect, useState } from 'react';
import type { AgentModelId, AutoApproveCategory, EscalateCategory, InboxItem, InboxPrefs, ReasoningEffort } from '../types/strata';
import { ApiError } from '../lib/api';
import { inboxApi } from '../lib/inbox';
import { REASONING_LEVELS } from '../lib/models';
import { Section } from './ShareModal';

const errText = (e: unknown) => (e instanceof ApiError ? e.message : 'Could not save. Try again.');

const AUTO_APPROVE_ITEMS: { id: AutoApproveCategory; label: string }[] = [
  { id: 'naming', label: 'Naming & code style' },
  { id: 'tests', label: 'Tests & fixtures' },
  { id: 'ui-polish', label: 'Minor UI polish' },
  { id: 'docs', label: 'Docs & comments' },
  { id: 'tooling', label: 'Scripts & dev tooling' },
];

const ESCALATE_ITEMS: { id: EscalateCategory; label: string }[] = [
  { id: 'schema', label: 'DB schema & migrations' },
  { id: 'auth-security', label: 'Auth & security' },
  { id: 'api-breaking', label: 'Breaking API changes' },
  { id: 'billing', label: 'Billing & external cost' },
  { id: 'scope', label: 'Product scope changes' },
];

const DELEGATE_MODELS: { id: AgentModelId; label: string }[] = [
  { id: 'claude-opus', label: 'Anthropic (Claude)' },
  { id: 'codex', label: 'OpenAI (Codex / GPT)' },
  { id: 'gemini', label: 'Google (Gemini)' },
];

/** Settings, Agents: agent resume guardrails, AI Delegate model + boundary tuning, and Briefing log. */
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
    const prev = prefs;
    if (prev) {
      setPrefs({
        ...prev,
        ...(patch.askBeforeResume ? { askBeforeResume: patch.askBeforeResume } : {}),
        ...(patch.autoAnswer ? { autoAnswer: { ...prev.autoAnswer, ...patch.autoAnswer } } : {}),
      });
    }
    try {
      const r = await inboxApi.setPrefs(patch);
      setPrefs(r.prefs);
      setSaved(true);
    } catch (e) {
      if (prev) setPrefs(prev);
      setError(errText(e));
    }
  };

  if (!prefs) return error ? <p className="text-[12.5px] text-primary">{error}</p> : <p className="text-[12.5px] text-muted">Loading</p>;

  const auto = prefs.autoAnswer;
  const autoApprove = auto.autoApprove ?? [];
  const escalate = auto.escalate ?? ['schema', 'auth-security', 'api-breaking', 'billing', 'scope'];

  const updateAuto = (patch: Partial<InboxPrefs['autoAnswer']>) =>
    void save({ autoAnswer: { ...auto, rules, ...patch } });

  const toggleAutoCat = (id: AutoApproveCategory) => {
    const next = autoApprove.includes(id) ? autoApprove.filter((x) => x !== id) : [...autoApprove, id];
    updateAuto({ autoApprove: next });
  };

  const toggleEscalateCat = (id: EscalateCategory) => {
    const next = escalate.includes(id) ? escalate.filter((x) => x !== id) : [...escalate, id];
    updateAuto({ escalate: next });
  };

  const radio = (value: InboxPrefs['askBeforeResume'], label: string, hint: string) => (
    <label key={value} className="flex items-start gap-2.5 py-1.5 cursor-pointer">
      <input type="radio" name="askBeforeResume" checked={prefs.askBeforeResume === value} onChange={() => void save({ askBeforeResume: value })} className="mt-0.5 accent-[var(--accent)]" />
      <span>
        <span className="block text-[12.5px] text-primary">{label}</span>
        <span className="block text-[12px] text-muted">{hint}</span>
      </span>
    </label>
  );

  const missingPolicy = auto.enabled && !rules.trim() && autoApprove.length === 0;

  return (
    <div className="space-y-7">
      {error && (
        <p role="alert" className="text-[12.5px] font-medium text-red-400 bg-red-500/10 border border-red-500/40 rounded-[8px] px-3 py-2">
          {error}
        </p>
      )}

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

      <Section
        title="My AI delegate & auto-approval boundaries"
        hint="Let your chosen AI model handle routine clarifications from agents or teammates within your boundaries, and brief you later in Inbox → AI Briefing. Major decisions always escalate to you."
      >
        <label className="flex items-center gap-2.5 cursor-pointer">
          <input
            type="checkbox"
            checked={auto.enabled}
            onChange={(e) => updateAuto({ enabled: e.target.checked })}
            className="accent-[var(--accent)]"
          />
          <span className="text-[12.5px] text-primary font-medium">Enable my AI delegate for routine clarifications</span>
        </label>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <label className="space-y-1 block">
            <span className="text-[11.5px] text-muted">Delegate AI provider</span>
            <select
              aria-label="Delegate AI provider"
              value={auto.delegateRunnerId ?? 'claude-opus'}
              onChange={(e) => updateAuto({ delegateRunnerId: e.target.value as AgentModelId })}
              className="w-full h-8 px-2.5 rounded-[7px] bg-canvas border border-hairline text-[12.5px] text-primary outline-none"
            >
              {DELEGATE_MODELS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1 block">
            <span className="text-[11.5px] text-muted">Delegate reasoning level</span>
            <select
              aria-label="Delegate reasoning level"
              value={auto.delegateReasoning ?? 'medium'}
              onChange={(e) => updateAuto({ delegateReasoning: e.target.value as ReasoningEffort })}
              className="w-full h-8 px-2.5 rounded-[7px] bg-canvas border border-hairline text-[12.5px] text-primary outline-none"
            >
              {REASONING_LEVELS.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label} — {r.hint}
                </option>
              ))}
            </select>
          </label>
        </div>

        <label className="flex items-center gap-2.5 cursor-pointer">
          <input
            type="checkbox"
            checked={auto.handleTeammateQuestions !== false}
            onChange={(e) => updateAuto({ handleTeammateQuestions: e.target.checked })}
            className="accent-[var(--accent)]"
          />
          <span className="text-[12px] text-secondary">Also answer routine @mentions from human teammates in Humans, Canvas, and Tasks</span>
        </label>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <div className="p-3 rounded-[9px] bg-surface border border-hairline space-y-1.5">
            <div className="text-[12px] font-medium text-primary">Auto-approve & brief me later</div>
            {AUTO_APPROVE_ITEMS.map((item) => (
              <label key={item.id} className="flex items-center gap-2 text-[12px] text-secondary cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoApprove.includes(item.id)}
                  onChange={() => toggleAutoCat(item.id)}
                  className="accent-[var(--accent)]"
                />
                <span>{item.label}</span>
              </label>
            ))}
          </div>

          <div className="p-3 rounded-[9px] bg-surface border border-hairline space-y-1.5">
            <div className="text-[12px] font-medium text-primary">Always escalate to me manually</div>
            {ESCALATE_ITEMS.map((item) => (
              <label key={item.id} className="flex items-center gap-2 text-[12px] text-secondary cursor-pointer">
                <input
                  type="checkbox"
                  checked={escalate.includes(item.id)}
                  onChange={() => toggleEscalateCat(item.id)}
                  className="accent-[var(--accent)]"
                />
                <span>{item.label}</span>
              </label>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="text-[11.5px] text-muted block" htmlFor="delegate-rules">
            Custom rules & boundaries
          </label>
          <textarea
            id="delegate-rules"
            value={rules}
            onChange={(e) => {
              setRules(e.target.value);
              setSaved(false);
            }}
            rows={4}
            placeholder={'For example: for storage always choose SQLite.\nFollow existing Tailwind tokens for UI.\nAlways escalate anything touching auth or billing.'}
            className="w-full px-3 py-2 rounded-[8px] bg-canvas border border-hairline text-[12.5px] text-primary placeholder:text-muted outline-none focus:border-strong resize-y"
          />
        </div>

        {missingPolicy && (
          <p className="text-[12px] text-primary border-l-2 border-strong pl-2.5">
            Pick at least one Auto-approve category or write a custom rule so your AI delegate knows what it may answer.
          </p>
        )}

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={rules === auto.rules}
            onClick={() => updateAuto({ rules })}
            className="h-8 px-3 rounded-[8px] border border-hairline text-[12px] text-secondary hover:text-primary cursor-pointer disabled:opacity-40"
          >
            Save rules
          </button>
          {saved && <span className="text-[12px] text-muted">Saved</span>}
        </div>
      </Section>

      <Section title="AI Briefing log" hint={log.length ? 'Open Inbox → AI Briefing to jump to items or override any ruling.' : 'None yet.'}>
        {log.length > 0 && (
          <div className="rounded-[10px] border border-hairline divide-y divide-[var(--border-hairline)]">
            {log.slice(0, 30).map((i) => (
              <div key={i.id} className="px-3 py-2 text-[12px] space-y-0.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-primary font-medium truncate">{i.title.replace(/^Your AI answered: /, '')}</span>
                  {i.aiMeta?.overridden && <span className="text-[10.5px] px-1.5 py-0.5 rounded bg-subtle text-primary shrink-0">Overridden</span>}
                </div>
                <div className="text-muted">{i.body}</div>
                {i.aiMeta?.matchedRule && <div className="text-[11px] text-muted">Boundary: {i.aiMeta.matchedRule}</div>}
              </div>
            ))}
          </div>
        )}
      </Section>
    </div>
  );
}
