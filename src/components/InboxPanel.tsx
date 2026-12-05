import { useEffect, useMemo, useState } from 'react';
import { Check, Sparkles, X } from 'lucide-react';
import type { AgentThread, InboxItem, Member, Project, TaskItem } from '../types/strata';
import { ApiError } from '../lib/api';
import { inboxApi, outcomeText, type Author } from '../lib/inbox';

interface Props {
  open: boolean;
  items: InboxItem[];
  tasks: TaskItem[];
  threads: AgentThread[];
  projects: Project[];
  members: Record<string, Member>;
  author: Author;
  onClose: () => void;
  onOpenTask: (projectId: string, taskId: string) => void;
  onOpenThread: (projectId: string, threadId: string) => void;
  onUpdate: (ids: string[], patch: Partial<InboxItem>) => void;
  onNotice: (msg: string) => void;
}

const KIND_LABEL: Record<InboxItem['kind'], string> = { question: 'Agent question', held: 'Waiting to run', review: 'Review', note: 'Update' };

function ago(ms: number) {
  const m = Math.max(1, Math.round((Date.now() - ms) / 60_000));
  if (m < 60) return `${m}m`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h}h` : `${Math.round(h / 24)}d`;
}

const errText = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Try again.');
const btn = 'h-7 px-2.5 rounded-[6px] border border-hairline text-[12px] text-secondary hover:text-primary hover:border-strong cursor-pointer disabled:opacity-40';
const btnPrimary = 'h-7 px-2.5 rounded-[6px] btn-primary text-[12px] font-medium cursor-pointer disabled:opacity-40';

/** Everything waiting on you: agent questions, held runs, reviews and updates. */
export function InboxPanel({ open, items, tasks, threads, projects, members, author, onClose, onOpenTask, onOpenThread, onUpdate, onNotice }: Props) {
  const [showDone, setShowDone] = useState(false);
  const pending = useMemo(() => items.filter((i) => !i.doneAt).sort((a, b) => b.createdAt - a.createdAt), [items]);
  const done = useMemo(() => items.filter((i) => i.doneAt).sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0)).slice(0, 20), [items]);

  // Opening the Inbox marks what you can see as read.
  useEffect(() => {
    if (!open) return;
    const unread = pending.filter((i) => !i.readAt).map((i) => i.id);
    if (unread.length) onUpdate(unread, { readAt: Date.now() });
  }, [open, pending, onUpdate]);

  if (!open) return null;
  const projectName = (id: string) => projects.find((p) => p.id === id)?.name;

  return (
    <div className="fixed inset-0 z-40" onClick={onClose}>
      <aside
        onClick={(e) => e.stopPropagation()}
        className="absolute top-0 bottom-0 left-[240px] w-[400px] max-w-[calc(100vw-240px)] max-md:left-0 max-md:w-full max-md:max-w-full bg-elevated border-r border-strong flex flex-col"
        aria-label="Inbox"
      >
        <div className="h-12 px-4 border-b border-hairline flex items-center justify-between shrink-0">
          <span className="text-[13.5px] font-medium text-primary">
            Inbox <span className="text-muted font-normal tabular-nums">{pending.length}</span>
          </span>
          <button onClick={onClose} className="text-muted hover:text-primary cursor-pointer" aria-label="Close">
            <X className="w-4 h-4" strokeWidth={1.5} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          {pending.length === 0 && (
            <div className="px-3 py-10 text-center space-y-1">
              <div className="text-[13px] text-primary">Nothing waiting on you</div>
              <div className="text-[12px] text-muted">Agent questions, runs to approve and reviews land here.</div>
            </div>
          )}
          {pending.map((item) => (
            <Row
              key={item.id}
              item={item}
              task={tasks.find((t) => t.id === item.taskId)}
              thread={threads.find((t) => t.id === item.threadId)}
              projectName={projectName(item.projectId)}
              members={members}
              author={author}
              onOpenTask={onOpenTask}
              onOpenThread={onOpenThread}
              onDone={() => onUpdate([item.id], { doneAt: Date.now(), doneBy: author.memberId })}
              onNotice={onNotice}
            />
          ))}

          {done.length > 0 && (
            <div className="pt-2">
              <button onClick={() => setShowDone((v) => !v)} className="h-7 px-1 text-[12px] text-muted hover:text-primary cursor-pointer">
                {showDone ? 'Hide earlier' : `Earlier (${done.length})`}
              </button>
              {showDone && (
                <div className="space-y-1 mt-1">
                  {done.map((i) => (
                    <div key={i.id} className="px-3 py-2 rounded-[8px] text-[12px] text-muted flex items-center justify-between gap-2">
                      <span className="truncate">
                        {i.aiAnswer && <span className="text-secondary">AI answer. </span>}
                        {i.title}
                      </span>
                      <span className="tabular-nums shrink-0">{ago(i.doneAt ?? i.createdAt)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}

function Row({
  item,
  task,
  thread,
  projectName,
  members,
  author,
  onOpenTask,
  onOpenThread,
  onDone,
  onNotice,
}: {
  item: InboxItem;
  task?: TaskItem;
  thread?: AgentThread;
  projectName?: string;
  members: Record<string, Member>;
  author: Author;
  onOpenTask: Props['onOpenTask'];
  onOpenThread: Props['onOpenThread'];
  onDone: () => void;
  onNotice: (msg: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [editing, setEditing] = useState(false);
  const question = item.kind === 'question' ? thread?.messages.find((m) => m.id === item.messageId)?.question : undefined;

  const act = async (fn: () => Promise<{ resume?: Parameters<typeof outcomeText>[0]; agent?: Parameters<typeof outcomeText>[0] }>, done: string) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fn();
      onNotice(outcomeText(res.resume ?? res.agent) ? `${done}. ${outcomeText(res.resume ?? res.agent)}` : done);
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`p-3 rounded-[10px] border space-y-2.5 ${item.readAt ? 'bg-surface border-hairline' : 'bg-surface border-strong'}`}>
      <div className="flex items-center justify-between gap-2 text-[11.5px] text-muted">
        <span className="flex items-center gap-1.5 min-w-0">
          {!item.readAt && <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent)] shrink-0" />}
          <span className="truncate">
            {KIND_LABEL[item.kind]}
            {projectName ? `, ${projectName}` : ''}
          </span>
        </span>
        <span className="tabular-nums shrink-0">{ago(item.createdAt)}</span>
      </div>
      <div className="space-y-0.5">
        <div className="text-[13px] text-primary leading-snug">{item.title}</div>
        {item.body && <div className="text-[12px] text-secondary leading-relaxed">{item.kind === 'held' && task?.heldRun ? task.heldRun.reason : item.body}</div>}
      </div>

      {question && thread && (
        <div className="space-y-2">
          {question.options.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {question.options.map((o) => (
                <button
                  key={o.id}
                  title={o.summary}
                  disabled={busy}
                  onClick={() => void act(() => inboxApi.answer(thread.id, item.messageId!, { optionId: o.id }, author), `Answered: ${o.label}`)}
                  className={btn}
                >
                  {o.label}
                </button>
              ))}
            </div>
          )}
          {question.free && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (text.trim()) void act(() => inboxApi.answer(thread.id, item.messageId!, { text: text.trim() }, author), 'Answered');
              }}
              className="flex gap-1.5"
            >
              <input
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Answer in your own words"
                className="flex-1 h-7 px-2.5 rounded-[6px] bg-canvas border border-hairline text-[12px] text-primary placeholder:text-muted outline-none focus:border-strong"
              />
              <button type="submit" disabled={busy || !text.trim()} className={btnPrimary}>
                Send
              </button>
            </form>
          )}
        </div>
      )}

      {item.kind === 'held' && task?.heldRun && (
        <div className="space-y-2">
          {editing ? (
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={4}
              className="w-full px-2.5 py-2 rounded-[6px] bg-canvas border border-hairline text-[12px] text-primary outline-none focus:border-strong resize-y"
            />
          ) : (
            <div className="text-[12px] text-muted leading-relaxed line-clamp-3 whitespace-pre-wrap">{task.heldRun.prompt}</div>
          )}
          <div className="flex flex-wrap gap-1.5">
            <button disabled={busy} className={btnPrimary} onClick={() => void act(() => inboxApi.held(task.id, 'approve', author, editing ? text : undefined), 'Approved')}>
              {editing ? 'Run' : 'Approve and run'}
            </button>
            {!editing && (
              <button
                className={btn}
                onClick={() => {
                  setText(task.heldRun!.prompt);
                  setEditing(true);
                }}
              >
                Edit and run
              </button>
            )}
            <button disabled={busy} className={btn} onClick={() => void act(() => inboxApi.held(task.id, 'discard', author), 'Dropped the run')}>
              Drop
            </button>
          </div>
        </div>
      )}

      {error && <p className="text-[12px] text-primary border-l-2 border-strong pl-2">{error}</p>}

      <div className="flex items-center justify-between gap-2 pt-0.5">
        <div className="flex items-center gap-3 text-[12px]">
          {item.threadId && (
            <button className="text-secondary hover:text-primary cursor-pointer" onClick={() => onOpenThread(item.projectId, item.threadId!)}>
              Open thread
            </button>
          )}
          {item.taskId && (
            <button className="text-secondary hover:text-primary cursor-pointer" onClick={() => onOpenTask(item.projectId, item.taskId!)}>
              Open task
            </button>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          {question && (
            <button
              disabled={busy}
              className={`${btn} flex items-center gap-1`}
              title="Your AI picks an answer. It is shown as your AI's answer, not yours."
              onClick={() => void act(() => inboxApi.aiAnswer(item.id, author), 'Your AI answered')}
            >
              <Sparkles className="w-3 h-3" strokeWidth={1.5} />
              Let my AI answer
            </button>
          )}
          {(item.kind === 'note' || item.kind === 'review') && (
            <button className={`${btn} flex items-center gap-1`} onClick={onDone}>
              <Check className="w-3 h-3" strokeWidth={1.5} />
              Done
            </button>
          )}
        </div>
      </div>
      {question?.to && question.to !== author.memberId && (
        <div className="text-[11.5px] text-muted">Asked {members[question.to]?.name ?? 'someone else'}</div>
      )}
    </div>
  );
}
