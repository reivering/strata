import type { Change } from '../src/types/strata';
import type { AccessService } from './access/service';
import type { ShareService } from './access/share';
import type { AuthService } from './auth/oauth';
import type { Config } from './config';
import type { Store } from './db/store';
import type { Hub } from './events';
import type { Orchestrator } from './runners/orchestrator';

export interface AppContext {
  config: Config;
  store: Store;
  hub: Hub;
  auth: AuthService;
  access: AccessService;
  share: ShareService;
  runners: Orchestrator;
  fetch: typeof fetch;
  /** Background jobs (generation, agent runs, syncs) so tests can await them. */
  jobs: Set<Promise<unknown>>;
}

/** Persist changes and broadcast them to every connected browser. */
export async function commit(ctx: AppContext, changes: Change[], origin?: string): Promise<Change[]> {
  const out = await ctx.store.apply(changes);
  ctx.hub.broadcast(out, origin);
  return out;
}

/** Track a background job; errors are logged instead of crashing the server. */
export function background(ctx: AppContext, label: string, fn: () => Promise<unknown>): Promise<unknown> {
  const p = fn().catch((e) => {
    console.error(`[strata] ${label} failed:`, e);
    ctx.hub.notice(`${label} failed: ${(e as Error).message}`.slice(0, 200));
  });
  ctx.jobs.add(p);
  void p.finally(() => ctx.jobs.delete(p));
  return p;
}

export async function settle(ctx: AppContext): Promise<void> {
  while (ctx.jobs.size) await Promise.all([...ctx.jobs]);
}
