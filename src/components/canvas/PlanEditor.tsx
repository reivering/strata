import { useMemo, useState } from 'react';
import { ArrowUp, ChevronDown, ChevronRight, GripVertical, Lock, Plus, Trash2 } from 'lucide-react';
import type { FinalizePlan, PlanIssue, PlanTask, Project, TaskItem } from '../../types/strata';
import { impactLine, planImpact } from '../../lib/plan';

let seq = 0;
const key = () => `n${Date.now().toString(36)}${(seq++).toString(36)}`;

const CREATE_LABEL = { setup: 'Create tasks', add: 'Add to project', update: 'Update this feature' } as const;

/**
 * The plan step of Finalize: the model's real milestones and tasks, editable by hand or by chat,
 * checked by the model before anything is written.
 */
export function PlanEditor({
  plan,
  onChange,
  project,
  projectTasks,
  boardId,
  boardIds,
  busy,
  modelName,
  onRevise,
  onCheck,
  onCreate,
  onBack,
}: {
  plan: FinalizePlan;
  onChange: (plan: FinalizePlan) => void;
  project: Project;
  projectTasks: TaskItem[];
  boardId: string;
  boardIds: string[];
  busy: boolean;
  modelName: string;
  onRevise: (instruction: string) => Promise<string>;
  onCheck: () => Promise<PlanIssue[]>;
  onCreate: () => Promise<void>;
  onBack: () => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [chat, setChat] = useState('');
  const [replies, setReplies] = useState<{ ask: string; reply: string }[]>([]);
  const [issues, setIssues] = useState<PlanIssue[] | null>(null);
  const [dragKey, setDragKey] = useState<string | null>(null);
  const [dropOn, setDropOn] = useState<string | null>(null);

  const impact = useMemo(() => planImpact(plan, project, projectTasks, boardId, boardIds), [plan, project, projectTasks, boardId, boardIds]);

  const edit = (next: Partial<FinalizePlan>) => {
    setIssues(null);
    onChange({ ...plan, ...next });
  };
  const setTask = (k: string, patch: Partial<PlanTask>) => edit({ tasks: plan.tasks.map((t) => (t.key === k ? { ...t, ...patch } : t)) });
  const removeTask = (k: string) => edit({ tasks: plan.tasks.filter((t) => t.key !== k) });
  const addTask = (milestone: string) => {
    const t: PlanTask = { key: key(), title: '', description: '', checklist: [], milestone };
    edit({ tasks: [...plan.tasks, t] });
    setOpen(t.key);
  };
  const renameMilestone = (from: string, to: string) =>
    edit({ milestones: plan.milestones.map((m) => (m === from ? to : m)), tasks: plan.tasks.map((t) => (t.milestone === from && !t.locked ? { ...t, milestone: to } : t)) });
  const removeMilestone = (m: string) => {
    const rest = plan.milestones.filter((x) => x !== m);
    const fallback = rest[0];
    edit({ milestones: rest, tasks: plan.tasks.filter((t) => t.milestone !== m || t.locked || fallback).map((t) => (t.milestone === m && !t.locked && fallback ? { ...t, milestone: fallback } : t)) });
  };
  const addMilestone = () => {
    let name = 'New milestone';
    for (let i = 2; plan.milestones.includes(name); i++) name = `New milestone ${i}`;
    edit({ milestones: [...plan.milestones, name] });
  };
  const moveTo = (k: string, milestone: string) => setTask(k, { milestone });

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    const ask = chat.trim();
    if (!ask || busy) return;
    setChat('');
    setIssues(null);
    const reply = await onRevise(ask);
    setReplies((r) => [...r.slice(-2), { ask, reply }]);
  };

  const runOptionalCheck = async () => {
    const found = await onCheck();
    setIssues(found);
  };

  const groups = [...plan.milestones, ...plan.tasks.map((t) => t.milestone).filter((m) => !plan.milestones.includes(m))].filter((m, i, a) => a.indexOf(m) === i);
  const flaggedKeys = new Set((issues ?? []).map((i) => i.taskKey).filter(Boolean));
  const existing = new Set(project.milestones);

  return (
    <div className="space-y-4">
      <p className="text-[13px] text-secondary leading-relaxed">
        {plan.mode === 'setup' && `${modelName} drafted the first plan for ${project.name}. Edit anything, drag tasks between milestones, or ask for changes below.`}
        {plan.mode === 'add' && `These tasks are added to ${project.name}. Nothing another canvas made is changed.`}
        {plan.mode === 'update' && 'This canvas changed since it was finalized. Only tasks it made are updated; anything already started stays as it is.'}
      </p>

      <div className="space-y-3 max-h-[42vh] overflow-y-auto pr-1">
        {groups.map((m, mIdx) => {
          const items = plan.tasks.filter((t) => t.milestone === m);
          const isNew = plan.mode !== 'setup' && !existing.has(m);
          return (
            <div
              key={`ms-${mIdx}`}
              onDragOver={(e) => {
                if (!dragKey) return;
                e.preventDefault();
                setDropOn(m);
              }}
              onDragLeave={() => setDropOn((d) => (d === m ? null : d))}
              onDrop={(e) => {
                e.preventDefault();
                if (dragKey) moveTo(dragKey, m);
                setDragKey(null);
                setDropOn(null);
              }}
              className={`rounded-[10px] bg-surface border p-2 space-y-1 transition-colors ${dropOn === m ? 'border-strong' : 'border-hairline'}`}
            >
              <div className="flex items-center gap-2 px-1.5 h-8">
                <input
                  value={m}
                  disabled={plan.mode !== 'setup' && existing.has(m)}
                  onChange={(e) => renameMilestone(m, e.target.value)}
                  className="flex-1 min-w-0 bg-transparent text-[13px] font-medium text-primary outline-none disabled:text-secondary"
                  aria-label="Milestone name"
                />
                {isNew && <span className="text-[11px] text-muted">New</span>}
                <span className="text-[12px] text-muted tabular-nums">{items.length}</span>
                {(plan.mode === 'setup' || isNew) && items.every((t) => !t.locked) && (
                  <button type="button" onClick={() => removeMilestone(m)} className="text-muted hover:text-primary cursor-pointer" title="Remove milestone">
                    <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                  </button>
                )}
              </div>

              {items.map((t) => {
                const expanded = open === t.key;
                return (
                  <div
                    key={t.key}
                    draggable={!t.locked}
                    onDragStart={() => setDragKey(t.key)}
                    onDragEnd={() => {
                      setDragKey(null);
                      setDropOn(null);
                    }}
                    className={`rounded-[8px] bg-canvas border ${flaggedKeys.has(t.key) ? 'border-strong' : 'border-hairline'}`}
                  >
                    <div className="flex items-center gap-1.5 px-1.5 min-h-9">
                      {t.locked ? (
                        <Lock className="w-3.5 h-3.5 text-muted shrink-0 mx-0.5" strokeWidth={1.5} />
                      ) : (
                        <GripVertical className="w-3.5 h-3.5 text-muted shrink-0 cursor-grab" strokeWidth={1.5} />
                      )}
                      <button type="button" onClick={() => setOpen(expanded ? null : t.key)} className="text-muted hover:text-primary cursor-pointer" aria-label="Details">
                        {expanded ? <ChevronDown className="w-3.5 h-3.5" strokeWidth={1.5} /> : <ChevronRight className="w-3.5 h-3.5" strokeWidth={1.5} />}
                      </button>
                      <input
                        value={t.title}
                        disabled={t.locked}
                        placeholder="Task title"
                        onChange={(e) => setTask(t.key, { title: e.target.value })}
                        className="flex-1 min-w-0 bg-transparent text-[12.5px] text-primary placeholder:text-muted outline-none disabled:text-secondary"
                      />
                      {t.locked ? (
                        <span className="text-[11px] text-muted shrink-0">Kept: {t.lockReason}</span>
                      ) : (
                        <>
                          {t.existingId && <span className="text-[11px] text-muted font-mono shrink-0">{t.existingId}</span>}
                          <button type="button" onClick={() => removeTask(t.key)} className="text-muted hover:text-primary cursor-pointer shrink-0" title="Remove task">
                            <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                          </button>
                        </>
                      )}
                    </div>
                    {expanded && (
                      <div className="px-3 pb-3 pt-1 space-y-2 border-t border-hairline">
                        <textarea
                          value={t.description}
                          disabled={t.locked}
                          rows={2}
                          placeholder="What should the agent build, and why"
                          onChange={(e) => setTask(t.key, { description: e.target.value })}
                          className="w-full px-2.5 py-1.5 rounded-[6px] bg-surface border border-hairline text-[12px] text-primary placeholder:text-muted outline-none focus:border-strong resize-none"
                        />
                        <textarea
                          value={t.checklist.join('\n')}
                          disabled={t.locked}
                          rows={Math.max(2, t.checklist.length)}
                          placeholder="Checklist, one step per line"
                          onChange={(e) => setTask(t.key, { checklist: e.target.value.split('\n').map((x) => x.trimStart()).filter((x, i, a) => x || i === a.length - 1) })}
                          className="w-full px-2.5 py-1.5 rounded-[6px] bg-surface border border-hairline text-[12px] text-primary placeholder:text-muted outline-none focus:border-strong resize-none"
                        />
                        {!t.locked && (
                          <label className="flex items-center gap-2 text-[12px] text-secondary">
                            <span>Milestone</span>
                            <select
                              value={t.milestone}
                              onChange={(e) => moveTo(t.key, e.target.value)}
                              className="h-7 px-2 rounded-[6px] bg-surface border border-hairline text-[12px] text-primary outline-none"
                            >
                              {groups.map((g) => (
                                <option key={g} value={g}>
                                  {g}
                                </option>
                              ))}
                            </select>
                          </label>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}

              <button type="button" onClick={() => addTask(m)} className="h-7 px-2 rounded-[6px] text-[12px] text-muted hover:text-primary flex items-center gap-1.5 cursor-pointer">
                <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
                Add task
              </button>
            </div>
          );
        })}
        <button type="button" onClick={addMilestone} className="h-8 px-2 rounded-[6px] text-[12px] text-secondary hover:text-primary flex items-center gap-1.5 cursor-pointer">
          <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
          Add milestone
        </button>
      </div>

      {replies.length > 0 && (
        <div className="space-y-1.5">
          {replies.map((r, i) => (
            <div key={i} className="text-[12px] leading-relaxed">
              <span className="text-muted">You: </span>
              <span className="text-secondary">{r.ask}</span>
              <div className="text-primary">{r.reply}</div>
            </div>
          ))}
        </div>
      )}

      <form onSubmit={send} className="flex items-center gap-2 h-10 pl-3 pr-1.5 rounded-[10px] bg-canvas border border-hairline focus-within:border-strong">
        <input
          value={chat}
          onChange={(e) => setChat(e.target.value)}
          disabled={busy}
          placeholder="Ask for changes, for example: put login in its own milestone"
          className="flex-1 min-w-0 bg-transparent text-[12.5px] text-primary placeholder:text-muted outline-none"
        />
        <button type="submit" disabled={busy || !chat.trim()} className="w-7 h-7 rounded-[6px] btn-primary flex items-center justify-center cursor-pointer disabled:opacity-40" aria-label="Send">
          <ArrowUp className="w-3.5 h-3.5" strokeWidth={2} />
        </button>
      </form>

      {issues && (
        <div className="p-3.5 rounded-[10px] bg-surface border border-strong space-y-2" data-guide="plan-issues">
          <div className="text-[13px] font-medium text-primary">
            {issues.length === 0 ? `${modelName} checked the plan and found no issues.` : `${modelName} suggested ${issues.length === 1 ? 'one thing' : `${issues.length} things`} to consider`}
          </div>
          {issues.length > 0 && (
            <ul className="space-y-1.5">
              {issues.map((i, n) => (
                <li key={n} className="text-[12.5px] text-secondary leading-relaxed flex gap-2">
                  <span className="text-muted tabular-nums">{n + 1}.</span>
                  <span className="flex-1">{i.text}</span>
                  {i.taskKey && (
                    <button type="button" onClick={() => setOpen(i.taskKey!)} className="text-[12px] text-primary underline underline-offset-2 cursor-pointer shrink-0">
                      Open task
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="text-[12px] text-muted tabular-nums" data-guide="plan-impact">
        {impactLine(impact)}
      </div>

      <div className="flex justify-between items-center gap-2 pt-1 flex-wrap sticky bottom-0 bg-elevated">
        <button type="button" onClick={onBack} className="h-9 px-3.5 rounded-[8px] text-[13px] text-secondary hover:text-primary cursor-pointer">
          Back to brief
        </button>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={busy || !plan.tasks.some((t) => !t.locked && t.title.trim())}
            onClick={() => void runOptionalCheck()}
            className="h-9 px-3 rounded-[8px] border border-hairline hover:border-strong text-[12.5px] text-secondary hover:text-primary cursor-pointer disabled:opacity-40"
          >
            Review with AI
          </button>
          <button
            type="button"
            disabled={busy || !plan.tasks.some((t) => !t.locked && t.title.trim())}
            onClick={() => void onCreate()}
            className="h-9 px-4 rounded-[8px] btn-primary text-[13px] font-medium cursor-pointer disabled:opacity-40"
          >
            {CREATE_LABEL[plan.mode]}
          </button>
        </div>
      </div>
    </div>
  );
}
