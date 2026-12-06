import { ModelMenu, selectedModelFor } from '../ModelMenu';
import { modelLabel } from '../../lib/models';
import { MessageAttachments } from '../ChatAttachments';
import { DiffDrawer } from '../DiffDrawer';
import { PreviewPanel } from '../PreviewPanel';
import { post } from '../../lib/api';
import React, { useEffect, useRef, useState } from 'react';
import {
  Plus,
  ArrowUp,
  ChevronDown,
  GitBranch,
  FileCode,
  Kanban,
  Check,
  RefreshCw,
  Square,
} from 'lucide-react';
import {
  AgentModelId,
  AgentRunner,
  AgentThread,
  ChatMessage,
  Member,
  ModuleId,
} from '../../types/strata';
import { RichText } from '../RichText';

interface AgentChatPaneProps {
  thread: AgentThread;
  runners: Record<string, AgentRunner>;
  currentUser: Member;
  /** Names who an agent question was sent to. */
  members?: Record<string, Member>;
  compact?: boolean;
  onSendMessage: (threadId: string, text: string, runnerId: AgentModelId, dispatchTask: boolean) => void;
  onChangeThreadRunner: (threadId: string, runnerId: AgentModelId) => void;
  onHandoffThread?: (threadId: string, runnerId: AgentModelId) => void;
  onCancelMessage?: (threadId: string, messageId: string) => Promise<void>;
  onAnswerQuestion: (threadId: string, messageId: string, answer: { optionId?: string; text?: string }) => void;
  onNavigate: (mod: ModuleId, itemId?: string) => void;
}

export const AgentChatPane: React.FC<AgentChatPaneProps> = ({
  thread,
  runners,
  currentUser,
  members,
  compact = false,
  onSendMessage,
  onChangeThreadRunner,
  onHandoffThread,
  onCancelMessage,
  onAnswerQuestion,
  onNavigate,
}) => {
  const [input, setInput] = useState('');
  const [dispatchMode, setDispatchMode] = useState(false);
  const [diffOpen, setDiffOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [stoppingIds, setStoppingIds] = useState<Record<string, boolean>>({});
  const bottomRef = useRef<HTMLDivElement>(null);

  const handleStopMessage = async (messageId: string) => {
    if (stoppingIds[messageId]) return;
    setStoppingIds((prev) => ({ ...prev, [messageId]: true }));
    try {
      if (onCancelMessage) {
        await onCancelMessage(thread.id, messageId);
      } else {
        await post(`/api/threads/${encodeURIComponent(thread.id)}/cancel`, { messageId });
      }
    } finally {
      setStoppingIds((prev) => {
        const next = { ...prev };
        delete next[messageId];
        return next;
      });
    }
  };

  const currentRunner = runners[thread.runnerId] || runners['claude-opus'];
  const currentModelId = selectedModelFor(thread.runnerId);
  const currentModelName = currentModelId ? modelLabel(currentModelId) : currentRunner.name;

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [thread.id, thread.messages.length]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim()) return;
    onSendMessage(thread.id, input.trim(), thread.runnerId, dispatchMode);
    setInput('');
    setDispatchMode(false);
  };

  return (
    <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden bg-canvas">
      {/* Thread context header */}
      <div className="h-11 px-5 border-b border-hairline flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="text-[13px] font-medium text-primary truncate">{thread.title}</span>
          {thread.branch && (
            <span className="hidden sm:inline-flex items-center gap-1 text-[12px] font-mono text-muted">
              <GitBranch className="w-3.5 h-3.5" strokeWidth={1.5} />
              {thread.branch}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {thread.linkedTaskId && thread.branch && (
            <>
              <button
                type="button"
                onClick={() => setDiffOpen(true)}
                className="h-7 px-2.5 rounded-[6px] bg-surface border border-hairline hover:border-strong flex items-center gap-1 text-[12px] text-secondary hover:text-primary cursor-pointer"
              >
                <FileCode className="w-3.5 h-3.5" strokeWidth={1.5} />
                <span>View changes</span>
              </button>
              <button
                type="button"
                onClick={() => setPreviewOpen((v) => !v)}
                className="h-7 px-2.5 rounded-[6px] bg-surface border border-hairline hover:border-strong text-[12px] text-secondary hover:text-primary cursor-pointer"
              >
                Preview
              </button>
            </>
          )}
          {thread.linkedTaskId && (
            <button
              onClick={() => onNavigate('tasks', thread.linkedTaskId)}
              className="h-7 px-2.5 rounded-[6px] bg-surface border border-hairline hover:border-strong flex items-center gap-1.5 text-[12px] font-mono text-secondary hover:text-primary cursor-pointer"
            >
              <Kanban className="w-3.5 h-3.5" strokeWidth={1.5} />
              <span>{thread.linkedTaskId}</span>
            </button>
          )}
        </div>
      </div>

      {previewOpen && thread.linkedTaskId && (
        <div className="px-5 py-3 border-b border-hairline bg-surface/60">
          <PreviewPanel projectId={thread.projectId} taskId={thread.linkedTaskId} label="Start preview" />
        </div>
      )}

      {diffOpen && thread.linkedTaskId && (
        <DiffDrawer taskId={thread.linkedTaskId} taskTitle={thread.title} onClose={() => setDiffOpen(false)} />
      )}

      {/* Messages stream */}
      <div className="flex-1 overflow-y-auto px-5 py-6">
        <div className={`${compact ? 'max-w-full' : 'max-w-[700px]'} mx-auto space-y-6`}>
          {thread.messages.map((msg) => {
            const isHuman = msg.role === 'human';
            return (
              <div key={msg.id} className="space-y-2">
                <div className="flex items-center justify-between text-[12px]">
                  <span className="font-medium text-primary flex items-center gap-1.5">
                    <span>{msg.senderName}</span>
                    {msg.senderHandle && <span className="text-muted font-normal">{msg.senderHandle}</span>}
                    {msg.simulated && <span className="text-[10.5px] px-1.5 py-0.5 rounded bg-subtle text-muted font-normal">Simulated (local)</span>}
                  </span>
                  <span className="text-muted">{msg.timestamp}</span>
                </div>

                <div
                  className={`text-[14px] leading-relaxed break-words ${
                    isHuman
                      ? 'p-3.5 rounded-[12px] bg-surface border border-hairline text-primary whitespace-pre-wrap'
                      : 'text-secondary'
                  }`}
                >
                  {msg.text ? isHuman ? msg.text : <RichText text={msg.text} /> : msg.streaming ? <span className="text-muted animate-pulse">Working...</span> : null}
                  {msg.streaming && msg.text && <span className="inline-block w-1.5 h-3.5 ml-0.5 align-middle bg-[var(--text-muted)] animate-pulse" />}
                  <MessageAttachments items={msg.attachments} />
                  {msg.streaming && (
                    <div className="mt-2">
                      <button
                        type="button"
                        disabled={!!stoppingIds[msg.id]}
                        onClick={() => void handleStopMessage(msg.id)}
                        className="h-6 px-2.5 rounded-[6px] border border-red-500/50 bg-red-500/10 text-red-400 hover:bg-red-500/20 text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      >
                        <Square className="w-2.5 h-2.5 fill-current" />
                        <span>{stoppingIds[msg.id] ? 'Stopping...' : 'Stop'}</span>
                      </button>
                    </div>
                  )}
                </div>

                {/* Files touched */}
                {msg.filesTouched && msg.filesTouched.length > 0 && (
                  <div className="flex items-center gap-1.5 flex-wrap pt-1">
                    {msg.filesTouched.map((file) => (
                      <span
                        key={file}
                        className="inline-flex items-center gap-1.5 px-2 py-1 rounded-[6px] bg-surface border border-hairline font-mono text-[11.5px] text-muted"
                      >
                        <FileCode className="w-3.5 h-3.5" strokeWidth={1.5} />
                        {file}
                      </span>
                    ))}
                  </div>
                )}

                {/* Inline agent question card */}
                {msg.question && (
                  <div className="mt-3 p-4 rounded-[12px] bg-surface border border-strong space-y-3">
                    <div className="text-[13px] font-medium text-primary">{msg.question.prompt}</div>

                    <QuestionCard
                      question={msg.question}
                      askedName={msg.question.to ? members?.[msg.question.to]?.name : undefined}
                      onAnswer={(a) => onAnswerQuestion(thread.id, msg.id, a)}
                    />
                  </div>
                )}

                {/* Seamless quota runner switch */}
                {msg.quotaWarning && (
                  <div className="mt-3 p-3.5 rounded-[12px] bg-surface border border-hairline flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <div className="text-[13px] text-primary font-medium">
                        Usage limit reached on {(msg.runnerId && runners[msg.runnerId]?.name) || 'this model'}
                      </div>
                      <div className="text-[12px] text-muted">
                        {msg.quotaWarning.testsStatus} on <span className="font-mono">{msg.quotaWarning.branch}</span>
                      </div>
                    </div>

                    {msg.quotaWarning.handedOffTo ? (
                      <span className="text-[12px] text-secondary flex items-center gap-1.5 shrink-0">
                        <Check className="w-4 h-4" strokeWidth={1.5} />
                        Continued with {runners[msg.quotaWarning.handedOffTo]?.name}
                      </span>
                    ) : (
                      <button
                        onClick={() => (onHandoffThread ?? onChangeThreadRunner)(thread.id, 'codex')}
                        className="h-8 px-3 rounded-[8px] btn-primary text-[12px] font-medium flex items-center gap-1.5 shrink-0 cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" strokeWidth={1.5} />
                        <span>Continue with Codex</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
          <div ref={bottomRef} />
        </div>
      </div>

      {/* Unified composer */}
      <div className="p-4 pt-2 bg-canvas shrink-0">
        <form
          onSubmit={handleSubmit}
          className={`${compact ? 'max-w-full' : 'max-w-[700px]'} mx-auto rounded-[14px] bg-surface border border-strong p-3 space-y-2.5`}
        >
          <textarea
            data-guide="agent-input"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSubmit(e);
              }
            }}
            rows={2}
            placeholder={`Message ${currentModelName} with full project context...`}
            className="w-full bg-transparent text-[13.5px] text-primary placeholder:text-muted outline-none resize-none leading-relaxed"
          />

          <div className="flex items-center justify-between gap-2 relative">
            <div className="flex items-center gap-2">
              <ModelMenu
                value={thread.runnerId}
                align="left"
                showStatus
                runners={runners}
                onChange={(m) => m !== thread.runnerId && onChangeThreadRunner(thread.id, m)}
              />

              <button
                type="button"
                onClick={() => setDispatchMode((v) => !v)}
                className={`h-7 px-2.5 rounded-[6px] border text-[12px] transition-colors cursor-pointer ${
                  dispatchMode
                    ? 'bg-accent-soft border-[var(--accent)] text-primary'
                    : 'bg-transparent border-hairline text-muted hover:text-primary'
                }`}
              >
                Dispatch as task
              </button>
            </div>

            <div className="flex items-center gap-2">
              <span className="hidden sm:inline text-[11px] text-muted">Sending as {currentUser.name}</span>
              <button
                type="submit"
                aria-label="Send message to agent"
                disabled={!input.trim()}
                className="w-8 h-8 rounded-[8px] btn-primary flex items-center justify-center transition-colors cursor-pointer disabled:opacity-35"
              >
                <ArrowUp className="w-4 h-4" strokeWidth={1.5} />
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};

interface AgentsViewProps {
  threads: AgentThread[];
  activeThreadId: string;
  onSelectThread: (id: string) => void;
  onCreateThread: () => void;
  runners: Record<string, AgentRunner>;
  currentUser: Member;
  members?: Record<string, Member>;
  onSendMessage: (threadId: string, text: string, runnerId: AgentModelId, dispatchTask: boolean) => void;
  onChangeThreadRunner: (threadId: string, runnerId: AgentModelId) => void;
  onHandoffThread?: (threadId: string, runnerId: AgentModelId) => void;
  onCancelMessage?: (threadId: string, messageId: string) => Promise<void>;
  onAnswerQuestion: (threadId: string, messageId: string, answer: { optionId?: string; text?: string }) => void;
  onNavigate: (mod: ModuleId, itemId?: string) => void;
}

export const AgentsView: React.FC<AgentsViewProps> = ({
  threads,
  activeThreadId,
  onSelectThread,
  onCreateThread,
  runners,
  currentUser,
  members,
  onSendMessage,
  onChangeThreadRunner,
  onHandoffThread,
  onCancelMessage,
  onAnswerQuestion,
  onNavigate,
}) => {
  const activeThread = threads.find((t) => t.id === activeThreadId) || threads[0];

  return (
    <div className="h-full flex overflow-hidden">
      {/* Left thread list */}
      <div className="w-[260px] shrink-0 border-r border-hairline bg-surface/40 flex flex-col">
        <div className="h-11 px-3 border-b border-hairline flex items-center justify-between">
          <span className="text-[13px] font-medium text-primary">Threads</span>
          <button
            onClick={onCreateThread}
            className="h-7 px-2 rounded-[6px] hover-surface flex items-center gap-1 text-[12px] text-secondary hover:text-primary cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
            <span>New</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
          {threads.map((th) => {
            const selected = activeThread?.id === th.id;
            const runner = runners[th.runnerId];
            return (
              <button
                key={th.id}
                onClick={() => onSelectThread(th.id)}
                className={`w-full text-left px-3 py-2.5 rounded-[8px] transition-colors cursor-pointer ${
                  selected ? 'bg-selected text-primary' : 'hover-surface text-secondary hover:text-primary'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-medium truncate">{th.title}</span>
                  {th.status === 'waiting-input' && (
                    <span className="w-1.5 h-1.5 rounded-full bg-accent shrink-0" />
                  )}
                </div>
                <div className="flex items-center justify-between mt-1 text-[11.5px] text-muted">
                  <span>{runner?.name}</span>
                  <span>{th.updatedAt}</span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main chat canvas */}
      {activeThread && (
        <AgentChatPane
          thread={activeThread}
          runners={runners}
          currentUser={currentUser}
          members={members}
          onSendMessage={onSendMessage}
          onChangeThreadRunner={onChangeThreadRunner}
          onHandoffThread={onHandoffThread}
          onCancelMessage={onCancelMessage}
          onAnswerQuestion={onAnswerQuestion}
          onNavigate={onNavigate}
        />
      )}
    </div>
  );
};

/** An agent question: pick an option, or answer in your own words when the agent allows it. */
function QuestionCard({
  question,
  askedName,
  onAnswer,
}: {
  question: NonNullable<ChatMessage['question']>;
  askedName?: string;
  onAnswer: (a: { optionId?: string; text?: string }) => void;
}) {
  const [text, setText] = React.useState('');
  const answered = question.resolvedOptionId || question.answerText;
  if (answered) {
    const label = question.answerText ?? question.options.find((o) => o.id === question.resolvedOptionId)?.label;
    return (
      <div className="flex items-center justify-between gap-3 text-[13px] text-secondary bg-subtle/60 px-3 py-2 rounded-[8px]">
        <span className="flex items-center gap-2 min-w-0">
          <Check className="w-4 h-4 text-primary shrink-0" strokeWidth={1.5} />
          <span className="truncate">{label}</span>
        </span>
        <span className="text-[12px] text-muted shrink-0">{question.answeredByAi ? `AI answer for ${question.resolvedBy?.replace(/'s AI$/, '')}` : `Answered by ${question.resolvedBy}`}</span>
      </div>
    );
  }
  return (
    <div className="space-y-2">
      {askedName && <div className="text-[12px] text-muted">Asked {askedName}</div>}
      {question.options.map((opt) => (
        <button
          key={opt.id}
          onClick={() => onAnswer({ optionId: opt.id })}
          className="w-full text-left p-3 rounded-[8px] bg-canvas border border-hairline hover:border-strong transition-colors cursor-pointer"
        >
          <div className="text-[13px] font-medium text-primary">{opt.label}</div>
          <div className="text-[12px] text-muted mt-0.5">{opt.summary}</div>
        </button>
      ))}
      {question.free && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim()) onAnswer({ text: text.trim() });
          }}
          className="flex gap-1.5"
        >
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Answer in your own words"
            className="flex-1 h-8 px-2.5 rounded-[7px] bg-canvas border border-hairline text-[12.5px] text-primary placeholder:text-muted outline-none focus:border-strong"
          />
          <button type="submit" disabled={!text.trim()} className="h-8 px-3 rounded-[7px] btn-primary text-[12px] font-medium cursor-pointer disabled:opacity-40">
            Answer
          </button>
        </form>
      )}
    </div>
  );
}
