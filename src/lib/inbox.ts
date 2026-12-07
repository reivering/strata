import type { AgentModelId, Change, ChatAttachment, HumanChannel, InboxItem, InboxPrefs, ReasoningEffort } from '../types/strata';
import { api, post } from './api';

type WithChanges = { changes?: Change[] };
export type AgentOutcome = 'started' | 'held' | 'no-agent' | 'discarded';

export interface Author {
  name: string;
  handle?: string;
  memberId: string;
}

const enc = encodeURIComponent;

export const inboxApi = {
  answer: (threadId: string, messageId: string, answer: { optionId?: string; text?: string }, author: Author) =>
    post<WithChanges & { resume?: AgentOutcome }>(`/api/threads/${enc(threadId)}/answer`, { messageId, ...answer, author }),
  aiAnswer: (itemId: string, author: Author) => post<WithChanges & { resume?: AgentOutcome }>(`/api/inbox/${enc(itemId)}/ai-answer`, { author }),
  reply: (itemId: string, text: string, author: Author) => post<WithChanges>(`/api/inbox/${enc(itemId)}/reply`, { text, author }),
  override: (itemId: string, text: string, author: Author) => post<WithChanges & { resume?: AgentOutcome }>(`/api/inbox/${enc(itemId)}/override`, { text, author }),
  comment: (taskId: string, text: string, target: 'agent' | 'assignee' | 'none', author: Author) =>
    post<WithChanges & { agent?: AgentOutcome }>(`/api/tasks/${enc(taskId)}/comments`, { text, target, author }),
  requestChanges: (taskId: string, note: string, author: Author) =>
    post<WithChanges & { agent?: AgentOutcome }>(`/api/tasks/${enc(taskId)}/review`, { action: 'request-changes', note, author }),
  approveTask: (taskId: string, author: Author, note?: string) =>
    post<WithChanges & { note?: string; remote?: boolean }>(`/api/tasks/${enc(taskId)}/review`, { action: 'approve', note, author }),
  held: (taskId: string, action: 'approve' | 'discard', author: Author, prompt?: string) =>
    post<WithChanges & { agent?: AgentOutcome }>(`/api/tasks/${enc(taskId)}/held`, { action, prompt, author }),
  prefs: () => api<{ prefs: InboxPrefs; team: { askBeforeResume: boolean }; isOwner: boolean }>('/api/inbox/prefs'),
  setPrefs: (patch: Partial<InboxPrefs>) => api<{ prefs: InboxPrefs }>('/api/inbox/prefs', { method: 'PUT', json: patch }),
  setTeam: (askBeforeResume: boolean) => api('/api/inbox/team', { method: 'PUT', json: { askBeforeResume } }),
  aiLog: () => api<{ items: InboxItem[] }>('/api/inbox/ai-log'),
};

export const channelsApi = {
  create: (projectId: string, name: string, topic?: string) =>
    post<WithChanges & { channel: HumanChannel }>(`/api/projects/${enc(projectId)}/channels`, { name, topic }),
  send: (
    channelId: string,
    text: string,
    author: Author,
    opts?: { summonRunner?: AgentModelId; defaultRunner?: AgentModelId; reasoning?: ReasoningEffort; attachments?: ChatAttachment[] }
  ) => post<WithChanges>(`/api/channels/${enc(channelId)}/messages`, { text, author, ...opts }),
  act: (
    channelId: string,
    action: 'task' | 'context',
    instruction: string,
    author: Author,
    opts?: { runnerId?: AgentModelId; reasoning?: ReasoningEffort }
  ) => post<WithChanges & { taskId?: string; threadId?: string; contextId?: string }>(`/api/channels/${enc(channelId)}/act`, { action, instruction, author, ...opts }),
};

/** What the agent did after an action, in plain words. */
export function outcomeText(o: AgentOutcome | undefined): string | null {
  if (o === 'started') return 'The agent picked it up';
  if (o === 'held') return 'The agent run is waiting for the assignee to approve it';
  return null;
}
