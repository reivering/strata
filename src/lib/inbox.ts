import type { Change, InboxPrefs } from '../types/strata';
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
  comment: (taskId: string, text: string, target: 'agent' | 'assignee' | 'none', author: Author) =>
    post<WithChanges & { agent?: AgentOutcome }>(`/api/tasks/${enc(taskId)}/comments`, { text, target, author }),
  requestChanges: (taskId: string, note: string, author: Author) =>
    post<WithChanges & { agent?: AgentOutcome }>(`/api/tasks/${enc(taskId)}/review`, { action: 'request-changes', note, author }),
  held: (taskId: string, action: 'approve' | 'discard', author: Author, prompt?: string) =>
    post<WithChanges & { agent?: AgentOutcome }>(`/api/tasks/${enc(taskId)}/held`, { action, prompt, author }),
  prefs: () => api<{ prefs: InboxPrefs; team: { askBeforeResume: boolean }; isOwner: boolean }>('/api/inbox/prefs'),
  setPrefs: (patch: Partial<InboxPrefs>) => api<{ prefs: InboxPrefs }>('/api/inbox/prefs', { method: 'PUT', json: patch }),
  setTeam: (askBeforeResume: boolean) => api('/api/inbox/team', { method: 'PUT', json: { askBeforeResume } }),
  aiLog: () => api<{ items: import('../types/strata').InboxItem[] }>('/api/inbox/ai-log'),
};

/** What the agent did after an action, in plain words. */
export function outcomeText(o: AgentOutcome | undefined): string | null {
  if (o === 'started') return 'The agent picked it up';
  if (o === 'held') return 'The agent run is waiting for the assignee to approve it';
  return null;
}
