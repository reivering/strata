import type { AgentModelId, AgentRunner } from '../types/strata';

/** The models Strata can run. */
export const RUNNERS: Record<AgentModelId, AgentRunner> = {
  'claude-opus': { id: 'claude-opus', name: 'Claude Opus 4.6', provider: 'Anthropic', quotaRemaining: 4 },
  codex: { id: 'codex', name: 'Codex', provider: 'OpenAI', quotaRemaining: 86 },
  gemini: { id: 'gemini', name: 'Gemini 4', provider: 'Google', quotaRemaining: 92 },
  fable: { id: 'fable', name: 'Fable', provider: 'Anthropic', quotaRemaining: 74 },
};
