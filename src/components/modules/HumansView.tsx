import React, { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, FileText, Hash, Kanban, Paperclip, Plus, Sparkles, Square, Users, X } from 'lucide-react';
import type { AgentModelId, AgentRunner, AgentRunnerStatus, ChatAttachment, HumanChannel, Member, ModuleId, Project } from '../../types/strata';
import { channelsApi, type Author } from '../../lib/inbox';
import { ApiError, post } from '../../lib/api';
import { ModelMenu } from '../ModelMenu';
import { formatExactTime, formatRelativeTime, useRelativeTimeTick } from '../../lib/time';
import { MentionInput } from '../MentionInput';
import { MessageAttachments, PendingAttachments, uploadChatFiles } from '../ChatAttachments';
import { RichText } from '../RichText';

interface HumansViewProps {
  project: Project;
  channels: HumanChannel[];
  members: Record<string, Member>;
  runners: Record<string, AgentRunner & Partial<AgentRunnerStatus>>;
  currentUser: Member;
  selectedId?: string;
  onApplyChanges: (changes?: import('../../types/strata').Change[]) => void;
  onNavigate: (mod: ModuleId, itemId?: string) => void;
  onNotice: (msg: string) => void;
}

/**
 * Topic-based dev team chats where colleagues coordinate without WhatsApp, summon AIs (`@claude`,
 * `@codex`, `@gemini`, `@ai`) for live opinions, share full visibility with all project agents,
 * and dispatch decisions directly into Tasks or Context.
 */
export const HumansView: React.FC<HumansViewProps> = ({
  project,
  channels,
  members,
  runners,
  currentUser,
  selectedId,
  onApplyChanges,
  onNavigate,
  onNotice,
}) => {
  const [activeId, setActiveId] = useState(selectedId || channels[0]?.id || '');
  const [input, setInput] = useState('');
  const now = useRelativeTimeTick();
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [model, setModel] = useState<AgentModelId>('claude-opus');
  const [sending, setSending] = useState(false);

  const [newOpen, setNewOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newTopic, setNewTopic] = useState('');

  const [actOpen, setActOpen] = useState<'task' | 'context' | null>(null);
  const [actInstruction, setActInstruction] = useState('');
  const [acting, setActing] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const atBottomRef = useRef(true);
  const prevLenRef = useRef(0);
  const [scrolledUp, setScrolledUp] = useState(false);
  const [unreadBelow, setUnreadBelow] = useState(0);

  const scrollToBottom = (smooth = false) => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? 'smooth' : 'auto' });
    atBottomRef.current = true;
    setScrolledUp(false);
    setUnreadBelow(0);
  };

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 64;
    atBottomRef.current = nearBottom;
    setScrolledUp(!nearBottom);
    if (nearBottom) setUnreadBelow(0);
  };

  useEffect(() => {
    if (selectedId && channels.some((c) => c.id === selectedId)) setActiveId(selectedId);
    else if (!channels.some((c) => c.id === activeId)) setActiveId(channels[0]?.id || '');
  }, [selectedId, channels, activeId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (actOpen) setActOpen(null);
        else if (newOpen) setNewOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [actOpen, newOpen]);

  const active = channels.find((c) => c.id === activeId) || channels[0];

  useEffect(() => {
    prevLenRef.current = active?.messages.length ?? 0;
    requestAnimationFrame(() => scrollToBottom(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active?.id]);

  useEffect(() => {
    const len = active?.messages.length ?? 0;
    const added = len - prevLenRef.current;
    prevLenRef.current = len;
    if (atBottomRef.current) {
      requestAnimationFrame(() => {
        const el = scrollRef.current;
        if (el) el.scrollTop = el.scrollHeight;
      });
    } else if (added > 0) {
      setUnreadBelow((u) => u + added);
    }
  }, [active?.messages.length]);

  const author: Author = { name: currentUser.name, handle: currentUser.handle, memberId: currentUser.id };

  const handleCreateChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    try {
      const res = await channelsApi.create(project.id, newName.trim(), newTopic.trim() || undefined);
      onApplyChanges(res.changes);
      setActiveId(res.channel.id);
      setNewName('');
      setNewTopic('');
      setNewOpen(false);
      onNotice(`Created #${res.channel.name}`);
    } catch (err) {
      onNotice(err instanceof ApiError ? err.message : 'Could not create topic channel');
    }
  };

  const handleFiles = async (files: File[]) => {
    if (!files.length) return;
    setUploading(true);
    try {
      const { attachments: uploaded, changes } = await uploadChatFiles(project.id, files, currentUser.name);
      onApplyChanges(changes);
      if (uploaded.length) setAttachments((prev) => [...prev, ...uploaded]);
    } catch (err) {
      onNotice(err instanceof ApiError ? err.message : 'Could not upload attachment');
    } finally {
      setUploading(false);
    }
  };

  const sendChannelMessage = async (summonRunner?: AgentModelId) => {
    if (!active || (!input.trim() && !attachments.length) || sending || uploading) return;
    const text = input.trim();
    const sentAttachments = attachments;
    setInput('');
    setAttachments([]);
    setSending(true);
    try {
      const res = await channelsApi.send(active.id, text, author, {
        summonRunner,
        defaultRunner: model,
        reasoning: runners[model]?.reasoning,
        ...(sentAttachments.length ? { attachments: sentAttachments } : {}),
      });
      onApplyChanges(res.changes);
      atBottomRef.current = true;
      setScrolledUp(false);
      setUnreadBelow(0);
      requestAnimationFrame(() => scrollToBottom(true));
    } catch (err) {
      setInput(text);
      setAttachments(sentAttachments);
      onNotice(err instanceof ApiError ? err.message : 'Could not send message');
    } finally {
      setSending(false);
    }
  };

  const handleSend = async (e: React.FormEvent, summonRunner?: AgentModelId) => {
    e.preventDefault();
    await sendChannelMessage(summonRunner);
  };

  const handleAct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!active || !actOpen || !actInstruction.trim() || acting) return;
    setActing(true);
    try {
      const res = await channelsApi.act(active.id, actOpen, actInstruction.trim(), author, {
        runnerId: model,
        reasoning: runners[model]?.reasoning,
      });
      onApplyChanges(res.changes);
      setActInstruction('');
      const mode = actOpen;
      setActOpen(null);
      if (mode === 'task' && res.taskId) {
        onNotice(`Dispatched ${res.taskId} from #${active.name}`);
      } else if (mode === 'context') {
        onNotice(`Proposed Context update from #${active.name}`);
      }
    } catch (err) {
      onNotice(err instanceof ApiError ? err.message : 'Could not dispatch action');
    } finally {
      setActing(false);
    }
  };

  const openActWithSummary = (mode: 'task' | 'context') => {
    const lastHuman = [...(active?.messages ?? [])].reverse().find((m) => m.role === 'human');
    setActInstruction(lastHuman ? lastHuman.text.slice(0, 300) : '');
    setActOpen(mode);
  };

  return (
    <div className="h-full flex max-md:flex-col overflow-hidden">
      {/* Left topic channel list */}
      <div className="w-[240px] max-md:w-full max-md:border-r-0 max-md:border-b shrink-0 border-r border-hairline bg-surface/40 flex flex-col">
        <div className="h-11 px-3.5 border-b border-hairline flex items-center justify-between gap-2 shrink-0">
          <span className="text-[12px] text-muted flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5" strokeWidth={1.5} />
            <span>Dev topics</span>
          </span>
          <button
            type="button"
            onClick={() => setNewOpen(true)}
            className="h-7 px-2 rounded-[6px] bg-surface border border-hairline hover:border-strong text-[12px] text-secondary hover:text-primary flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
            <span>New topic</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-0.5 max-md:flex max-md:gap-1 max-md:space-y-0 max-md:overflow-x-auto max-md:flex-none">
          {channels.length === 0 ? (
            <div className="p-3 text-[12px] text-muted">Create a topic channel to discuss work with your team and summon AIs.</div>
          ) : (
            channels.map((ch) => (
              <button
                key={ch.id}
                type="button"
                onClick={() => setActiveId(ch.id)}
                className={`w-full max-md:w-auto max-md:shrink-0 text-left px-2.5 py-2 rounded-[8px] flex items-center justify-between gap-2 text-[13px] transition-colors cursor-pointer ${
                  active?.id === ch.id ? 'bg-selected text-primary font-medium' : 'text-secondary hover:text-primary hover-surface'
                }`}
              >
                <span className="flex items-center gap-1.5 truncate">
                  <Hash className="w-3.5 h-3.5 text-muted shrink-0" strokeWidth={1.5} />
                  <span className="truncate">{ch.name}</span>
                </span>
                {ch.messages.length > 0 && (
                  <span className="text-[11px] font-mono tabular-nums text-muted shrink-0">{ch.messages.length}</span>
                )}
              </button>
            ))
          )}
        </div>
      </div>

      {/* Main topic chat */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden bg-canvas">
        {!active ? (
          <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-3">
            <Users className="w-6 h-6 text-muted" strokeWidth={1.5} />
            <div className="text-[14px] font-medium text-primary">Start a team discussion</div>
            <p className="text-[12.5px] text-muted max-w-[380px]">
              Chat with colleagues by topic. Project AIs see every decision here, can be tagged with @claude, @codex, or @gemini, and can be dispatched straight to Tasks or Context.
            </p>
            <button
              type="button"
              onClick={() => setNewOpen(true)}
              className="h-8 px-3.5 rounded-[8px] btn-primary text-[12.5px] font-medium cursor-pointer"
            >
              Create first topic
            </button>
          </div>
        ) : (
          <>
            <div className="min-h-11 px-5 py-1.5 border-b border-hairline flex items-center justify-between gap-3 flex-wrap shrink-0">
              <div className="min-w-0">
                <div className="text-[13.5px] font-medium text-primary flex items-center gap-1.5">
                  <Hash className="w-3.5 h-3.5 text-muted shrink-0" strokeWidth={1.5} />
                  <span className="truncate">{active.name}</span>
                  <span className="text-[11px] px-1.5 py-0.5 rounded bg-subtle text-muted font-normal shrink-0">Visible to project AIs</span>
                </div>
                {active.topic && <div className="text-[11.5px] text-muted truncate">{active.topic}</div>}
              </div>

              <div data-guide="humans-actions" className="flex items-center gap-1.5 shrink-0 flex-wrap">
                <button
                  type="button"
                  onClick={() => openActWithSummary('context')}
                  className="h-7 px-2.5 rounded-[6px] bg-surface border border-hairline hover:border-strong text-[12px] text-secondary hover:text-primary flex items-center gap-1.5 cursor-pointer"
                  title="Send this decision to Context as a tracked update"
                >
                  <FileText className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span>Update Context</span>
                </button>
                <button
                  type="button"
                  onClick={() => openActWithSummary('task')}
                  className="h-7 px-2.5 rounded-[6px] btn-primary text-[12px] font-medium flex items-center gap-1.5 cursor-pointer"
                  title="Dispatch an AI agent to implement this decision in a task worktree"
                >
                  <Sparkles className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span>Send AI to build</span>
                </button>
              </div>
            </div>

            <div className="relative flex-1 min-h-0 flex flex-col">
              <div ref={scrollRef} onScroll={handleScroll} className="flex-1 overflow-y-auto px-5 py-6">
                <div className="max-w-[720px] mx-auto space-y-4">
                {active.messages.length === 0 ? (
                  <div className="py-10 text-center space-y-2">
                    <div className="text-[13.5px] font-medium text-primary">#{active.name}</div>
                    <p className="text-[12.5px] text-muted max-w-[420px] mx-auto leading-relaxed">
                      Talk through implementation details with your team. Tag colleagues with <span className="font-mono text-secondary">@name</span> to ping their Inbox, or summon an AI with <span className="font-mono text-secondary">@claude</span>, <span className="font-mono text-secondary">@codex</span>, <span className="font-mono text-secondary">@gemini</span>, or <span className="font-mono text-secondary">@ai</span>.
                    </p>
                  </div>
                ) : (
                  active.messages.map((msg) => {
                    const isAgent = msg.role === 'agent';
                    return (
                      <div key={msg.id} className="space-y-1.5">
                        <div className="flex items-center justify-between text-[12px]">
                          <span className="font-medium text-primary flex items-center gap-1.5">
                            <span>{msg.senderName}</span>
                            {msg.senderHandle && <span className="text-muted font-normal">{msg.senderHandle}</span>}
                            {isAgent && (
                              <span className="text-[10.5px] px-1.5 py-0.5 rounded bg-subtle text-muted font-normal">
                                {msg.byDelegateFor ? `AI delegate for ${msg.byDelegateFor}` : 'AI'}
                              </span>
                            )}
                          </span>
                          <span className="text-muted shrink-0" title={formatExactTime(msg.timestamp, msg.id)}>
                            {formatRelativeTime(msg.timestamp, now, msg.id)}
                          </span>
                        </div>

                        <div
                          className={`p-3.5 rounded-[12px] text-[13.5px] leading-relaxed break-words ${
                            isAgent
                              ? 'bg-canvas border border-strong text-secondary'
                              : 'bg-surface border border-hairline text-primary whitespace-pre-wrap'
                          }`}
                        >
                          {msg.text ? (isAgent ? <RichText text={msg.text} /> : msg.text) : msg.streaming ? <span className="text-muted animate-pulse">Thinking...</span> : null}
                          <MessageAttachments items={msg.attachments} projectId={project.id} />
                          {msg.streaming && (
                            <div className="mt-2 flex items-center justify-end">
                              <button
                                type="button"
                                onClick={() =>
                                  void post<{ changes?: import('../../types/strata').Change[] }>('/api/channels/cancel', {
                                    channelId: active.id,
                                    messageId: msg.id,
                                  })
                                    .then((r) => onApplyChanges(r.changes))
                                    .catch(() => undefined)
                                }
                                className="h-6 px-2.5 rounded-[6px] border border-red-500/50 bg-red-500/10 text-red-400 hover:bg-red-500/20 text-[11px] font-medium flex items-center gap-1 cursor-pointer"
                              >
                                <Square className="w-2.5 h-2.5 fill-current" />
                                <span>Stop</span>
                              </button>
                            </div>
                          )}
                        </div>

                        {(msg.linkedTaskId || msg.linkedContextId) && (
                          <div className="flex items-center gap-2 pt-0.5">
                            {msg.linkedTaskId && (
                              <button
                                type="button"
                                onClick={() => onNavigate('tasks', msg.linkedTaskId)}
                                className="h-7 px-2.5 rounded-[6px] bg-surface border border-hairline hover:border-strong text-[12px] font-mono text-secondary hover:text-primary flex items-center gap-1.5 cursor-pointer"
                              >
                                <Kanban className="w-3.5 h-3.5" strokeWidth={1.5} />
                                <span>Open {msg.linkedTaskId}</span>
                              </button>
                            )}
                            {msg.linkedContextId && (
                              <button
                                type="button"
                                onClick={() => onNavigate('context', msg.linkedContextId)}
                                className="h-7 px-2.5 rounded-[6px] bg-surface border border-hairline hover:border-strong text-[12px] text-secondary hover:text-primary flex items-center gap-1.5 cursor-pointer"
                              >
                                <FileText className="w-3.5 h-3.5" strokeWidth={1.5} />
                                <span>Open Context suggestion</span>
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
                <div ref={bottomRef} />
                </div>
              </div>

              {(scrolledUp || unreadBelow > 0) && (
                <button
                  type="button"
                  onClick={() => scrollToBottom(true)}
                  aria-label="Scroll to latest messages"
                  title="Jump to latest messages"
                  className="absolute right-6 bottom-4 z-20 h-9 px-3 rounded-full bg-elevated border border-strong shadow-lg text-primary hover:bg-selected flex items-center gap-1.5 text-[12px] font-medium cursor-pointer transition-all"
                >
                  {unreadBelow > 0 && (
                    <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[var(--accent)] text-white text-[11px] font-semibold flex items-center justify-center tabular-nums">
                      {unreadBelow}
                    </span>
                  )}
                  <ArrowDown className="w-4 h-4" strokeWidth={1.75} />
                </button>
              )}
            </div>

            {/* Composer (drag-and-drop media + Shift+Enter newlines) */}
            <div
              onDragOver={(e) => {
                if (e.dataTransfer?.types.includes('Files')) {
                  e.preventDefault();
                  setDragging(true);
                }
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
              }}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                const dropped = Array.from(e.dataTransfer?.files ?? []);
                if (dropped.length) void handleFiles(dropped);
              }}
              className="px-5 pb-4 pt-2 border-t border-hairline shrink-0 relative"
            >
              {dragging && (
                <div className="absolute inset-2 z-20 rounded-[12px] border-2 border-dashed border-[var(--accent)] bg-elevated/90 flex items-center justify-center pointer-events-none">
                  <div className="text-[13px] font-medium text-primary">Drop images or files to send in #{active.name}</div>
                </div>
              )}
              <form
                data-guide="humans-input"
                onSubmit={(e) => void handleSend(e)}
                className="max-w-[720px] mx-auto rounded-[12px] bg-surface border border-hairline focus-within:border-strong p-2.5 space-y-2"
              >
                <PendingAttachments
                  items={attachments}
                  onRemove={(id) => setAttachments((prev) => prev.filter((a) => a.id !== id))}
                />
                <input
                  ref={fileRef}
                  type="file"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    const picked = Array.from(e.target.files ?? []);
                    e.target.value = '';
                    if (picked.length) void handleFiles(picked);
                  }}
                />
                <div className="flex items-end gap-2">
                  <button
                    type="button"
                    disabled={uploading}
                    aria-label="Attach media or file"
                    title="Attach image or file (or drag & drop)"
                    onClick={() => fileRef.current?.click()}
                    className="w-8 h-8 rounded-[8px] border border-hairline text-muted hover:text-primary hover:border-strong flex items-center justify-center cursor-pointer shrink-0 disabled:opacity-40"
                  >
                    <Paperclip className="w-4 h-4" strokeWidth={1.5} />
                  </button>
                  <MentionInput
                    multiline
                    value={input}
                    onChange={setInput}
                    onSubmit={() => void sendChannelMessage()}
                    onPasteFiles={(files) => void handleFiles(files)}
                    members={members}
                    runners={runners}
                    currentUserId={currentUser.id}
                    includeAi
                    disabled={sending}
                    ariaLabel={`Message #${active.name}`}
                    placeholder={`Message #${active.name}: @ to tag, Shift+Enter for new line, or drop files`}
                    className="w-full min-h-8 max-h-[180px] py-1 bg-transparent text-[13px] text-primary placeholder:text-muted outline-none"
                  />
                  <button
                    type="submit"
                    disabled={sending || uploading || (!input.trim() && !attachments.length)}
                    aria-label="Send message"
                    className="w-8 h-8 rounded-[8px] btn-primary flex items-center justify-center cursor-pointer disabled:opacity-35 shrink-0"
                  >
                    <ArrowUp className="w-4 h-4" strokeWidth={1.5} />
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2 pt-1 border-t border-hairline flex-wrap">
                  <span className="text-[11.5px] text-muted">
                    {uploading
                      ? 'Uploading attachment...'
                      : 'Tag @ai, @claude, @codex, or @gemini to bring an AI in · Shift+Enter for new line.'}
                  </span>
                  <ModelMenu value={model} onChange={setModel} runners={runners} />
                </div>
              </form>
            </div>
          </>
        )}
      </div>

      {/* New Topic Modal */}
      {newOpen && (
        <div role="dialog" aria-modal="true" aria-label="New topic channel" className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4" onClick={() => setNewOpen(false)}>
          <form onSubmit={(e) => void handleCreateChannel(e)} onClick={(e) => e.stopPropagation()} className="w-full max-w-[420px] rounded-[12px] bg-elevated border border-strong p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-[15px] font-medium text-primary">New dev topic</h2>
              <button type="button" onClick={() => setNewOpen(false)} aria-label="Close" className="text-muted hover:text-primary cursor-pointer">
                <X className="w-4 h-4" strokeWidth={1.5} />
              </button>
            </div>
            <div className="space-y-2.5">
              <label className="block space-y-1">
                <span className="text-[12px] text-secondary">Topic name</span>
                <input
                  autoFocus
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g. auth-migration or lead-scoring"
                  className="w-full h-9 px-3 rounded-[8px] bg-canvas border border-hairline text-[13px] text-primary outline-none focus:border-strong"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[12px] text-secondary">What are we deciding? (optional)</span>
                <input
                  value={newTopic}
                  onChange={(e) => setNewTopic(e.target.value)}
                  placeholder="Short context for teammates and AIs"
                  className="w-full h-9 px-3 rounded-[8px] bg-canvas border border-hairline text-[13px] text-primary outline-none focus:border-strong"
                />
              </label>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setNewOpen(false)} className="h-8 px-3 rounded-[8px] text-[12px] text-secondary hover:text-primary cursor-pointer">
                Cancel
              </button>
              <button type="submit" disabled={!newName.trim()} className="h-8 px-3.5 rounded-[8px] btn-primary text-[12px] font-medium cursor-pointer disabled:opacity-40">
                Create topic
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Send AI to Act Modal */}
      {actOpen && active && (
        <div role="dialog" aria-modal="true" aria-label="Send AI to act on decision" className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4" onClick={() => setActOpen(null)}>
          <form onSubmit={(e) => void handleAct(e)} onClick={(e) => e.stopPropagation()} className="w-full max-w-[480px] rounded-[12px] bg-elevated border border-strong p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-[15px] font-medium text-primary">
                {actOpen === 'task' ? 'Send AI to build this decision' : 'Record decision in Context'}
              </h2>
              <button type="button" onClick={() => setActOpen(null)} aria-label="Close" className="text-muted hover:text-primary cursor-pointer">
                <X className="w-4 h-4" strokeWidth={1.5} />
              </button>
            </div>
            <p className="text-[12.5px] text-secondary leading-relaxed">
              {actOpen === 'task'
                ? `Creates a linked task in a git worktree and sends the full #${active.name} transcript to the selected AI.`
                : `Proposes a tracked suggestion on your project Context doc from #${active.name} so every agent sees it.`}
            </p>
            <textarea
              autoFocus
              rows={4}
              value={actInstruction}
              onChange={(e) => setActInstruction(e.target.value)}
              placeholder={actOpen === 'task' ? 'What should the AI modify in tasks/code?' : 'Summarize the agreed decision to add to Context'}
              className="w-full p-3 rounded-[8px] bg-canvas border border-hairline text-[13px] text-primary outline-none focus:border-strong resize-y"
            />
            {actOpen === 'task' && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] text-muted">Agent & reasoning</span>
                <ModelMenu value={model} onChange={setModel} runners={runners} />
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setActOpen(null)} className="h-8 px-3 rounded-[8px] text-[12px] text-secondary hover:text-primary cursor-pointer">
                Cancel
              </button>
              <button type="submit" disabled={acting || !actInstruction.trim()} className="h-8 px-3.5 rounded-[8px] btn-primary text-[12px] font-medium cursor-pointer disabled:opacity-40">
                {acting ? 'Sending...' : actOpen === 'task' ? 'Dispatch AI' : 'Propose Context update'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
