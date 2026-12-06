import React, { useEffect, useRef, useState } from 'react';
import { ArrowUp, Sparkles, Square, Trash2, X } from 'lucide-react';
import type { AgentModelId, AgentRunner, AgentRunnerStatus, Change, ChatAttachment, ModuleId } from '../types/strata';
import { ApiError, post } from '../lib/api';
import { ModelMenu, selectedAccountFor } from './ModelMenu';
import { MessageAttachments } from './ChatAttachments';

interface AstroMsg {
  id: string;
  role: 'user' | 'astro';
  text: string;
  attachments?: ChatAttachment[];
}

interface AstroAssistantProps {
  projectId: string;
  boardId?: string;
  activeModule: ModuleId;
  runners: Record<string, AgentRunner & Partial<AgentRunnerStatus>>;
  onApplyChanges: (changes: Change[]) => void;
}

const STARTERS = [
  'How do Preview and Approve work?',
  'Create a task on the board',
  'Organize the cards on my Canvas',
];

export const AstroAssistant: React.FC<AstroAssistantProps> = ({
  projectId,
  boardId,
  activeModule,
  runners,
  onApplyChanges,
}) => {
  const [open, setOpen] = useState(false);
  const [modelId, setModelId] = useState<AgentModelId>(() => {
    if (runners['claude-opus']?.available) return 'claude-opus';
    if (runners['codex']?.available) return 'codex';
    if (runners['gemini']?.available) return 'gemini';
    return 'claude-opus';
  });
  const [messages, setMessages] = useState<AstroMsg[]>([
    {
      id: 'astro-welcome',
      role: 'astro',
      text: 'Hi, I am Astro. Ask me how anything in Strata works, or tell me to create tasks, organize your Canvas, draft visuals, or update Context.',
    },
  ]);
  const [input, setInput] = useState('');
  const [busyRunId, setBusyRunId] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [open, messages.length, busyRunId]);

  const send = async (rawText?: string) => {
    const text = (rawText ?? input).trim();
    if (!text || busyRunId) return;
    if (!rawText) setInput('');

    const runId = `astro-${Date.now().toString(36)}`;
    const userMsg: AstroMsg = { id: `u-${Date.now()}`, role: 'user', text };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setBusyRunId(runId);

    try {
      const res = await post<{ reply: string; changes?: Change[]; attachments?: ChatAttachment[] }>('/api/astro/chat', {
        runId,
        projectId,
        boardId,
        activeModule,
        modelId,
        accountId: selectedAccountFor(modelId),
        message: text,
        history: nextHistory.slice(-14).map((m) => ({ role: m.role, text: m.text })),
      });
      if (res.changes?.length) onApplyChanges(res.changes);
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'astro',
          text: res.reply,
          ...(res.attachments?.length ? { attachments: res.attachments } : {}),
        },
      ]);
    } catch (e) {
      const err = e instanceof ApiError ? e.message : (e as Error).message;
      setMessages((prev) => [...prev, { id: `e-${Date.now()}`, role: 'astro', text: `Could not complete that: ${err}` }]);
    } finally {
      setBusyRunId(null);
    }
  };

  const stop = async () => {
    if (!busyRunId) return;
    const id = busyRunId;
    await post('/api/astro/cancel', { runId: id }).catch(() => undefined);
    setBusyRunId(null);
  };

  return (
    <>
      {/* Non-invasive persistent floating launcher pill (bottom-left of workspace, clear of composers & toasts) */}
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Open Astro assistant"
          className="fixed bottom-4 left-[252px] max-md:left-3 z-30 h-9 px-3 rounded-full bg-elevated border border-strong hover:border-[var(--accent)] text-[12.5px] font-medium text-primary flex items-center gap-1.5 shadow-lg cursor-pointer transition-colors"
        >
          <Sparkles className="w-3.5 h-3.5 text-[var(--accent)]" strokeWidth={1.8} />
          <span>Astro</span>
        </button>
      )}

      {open && (
        <aside
          role="dialog"
          aria-label="Astro workspace assistant"
          className="fixed bottom-4 left-[252px] max-md:left-3 max-md:right-3 z-40 w-[372px] max-md:w-auto h-[500px] max-h-[75vh] rounded-[14px] bg-elevated border border-strong shadow-2xl flex flex-col overflow-hidden"
        >
          <div className="h-11 px-3.5 border-b border-hairline flex items-center justify-between gap-2 shrink-0 bg-surface/60">
            <div className="flex items-center gap-2 min-w-0">
              <Sparkles className="w-4 h-4 text-[var(--accent)] shrink-0" strokeWidth={1.8} />
              <span className="text-[13px] font-semibold text-primary">Astro</span>
              <span className="text-[11px] text-muted truncate">Assistant</span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {messages.length > 1 && (
                <button
                  type="button"
                  title="Clear Astro chat"
                  aria-label="Clear Astro chat"
                  onClick={() => setMessages([messages[0]])}
                  className="w-7 h-7 rounded-[6px] hover-surface flex items-center justify-center text-muted hover:text-primary cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                </button>
              )}
              <button
                type="button"
                aria-label="Minimize Astro"
                onClick={() => setOpen(false)}
                className="w-7 h-7 rounded-[6px] hover-surface flex items-center justify-center text-muted hover:text-primary cursor-pointer"
              >
                <X className="w-4 h-4" strokeWidth={1.5} />
              </button>
            </div>
          </div>

          <div ref={scrollRef} className="flex-1 overflow-y-auto p-3.5 space-y-3">
            {messages.map((m) => (
              <div key={m.id} className={m.role === 'user' ? 'flex justify-end' : 'space-y-1'}>
                <div
                  className={`max-w-[92%] px-3 py-2 rounded-[10px] text-[12.5px] leading-relaxed whitespace-pre-wrap break-words ${
                    m.role === 'user'
                      ? 'bg-selected border border-strong text-primary'
                      : 'bg-surface border border-hairline text-secondary'
                  }`}
                >
                  {m.text}
                  <MessageAttachments items={m.attachments} projectId={projectId} onSavedToFiles={onApplyChanges} />
                </div>
              </div>
            ))}

            {messages.length === 1 && !busyRunId && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {STARTERS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => void send(s)}
                    className="px-2.5 py-1 rounded-[7px] bg-surface border border-hairline hover:border-strong text-[11.5px] text-secondary hover:text-primary cursor-pointer"
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}

            {busyRunId && (
              <div className="px-3 py-2 rounded-[10px] bg-surface border border-hairline text-[12px] text-muted flex items-center justify-between gap-2">
                <span>Astro is working...</span>
                <button
                  type="button"
                  onClick={() => void stop()}
                  className="h-6 px-2 rounded-[6px] border border-red-500/50 bg-red-500/10 text-red-400 hover:bg-red-500/20 text-[11px] font-medium flex items-center gap-1 cursor-pointer"
                >
                  <Square className="w-2.5 h-2.5 fill-current" />
                  <span>Stop</span>
                </button>
              </div>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
            className="p-2.5 border-t border-hairline bg-surface/40 space-y-2 shrink-0"
          >
            <div className="flex items-end gap-1.5">
              <textarea
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void send();
                  }
                }}
                placeholder="Ask Astro or tell it what to do..."
                className="flex-1 min-h-8 max-h-[110px] px-2.5 py-1.5 rounded-[8px] bg-canvas border border-hairline text-[12.5px] text-primary placeholder:text-muted outline-none focus:border-strong resize-none"
              />
              <button
                type="submit"
                disabled={!input.trim() || !!busyRunId}
                aria-label="Send to Astro"
                className="w-8 h-8 rounded-[8px] btn-primary flex items-center justify-center cursor-pointer disabled:opacity-40 shrink-0"
              >
                <ArrowUp className="w-4 h-4" strokeWidth={1.6} />
              </button>
            </div>
            <div className="flex items-center justify-between gap-2">
              <ModelMenu value={modelId} onChange={setModelId} runners={runners} placement="up" />
              <span className="text-[11px] text-muted">Shift+Enter for new line</span>
            </div>
          </form>
        </aside>
      )}
    </>
  );
};
