import { Hono } from 'hono';
import { z } from 'zod';
import type { ConnectorItem, Project, TaskItem } from '../../src/types/strata';
import { commit, type AppContext } from '../context';
import { del, upsert } from '../db/store';
import { requireOwner } from '../access/routes';
import { COMPOSIO_APPS, ComposioBridge } from '../integrations/composio';
import { GitHubClient, parseRepo } from '../integrations/github';
import { McpClient } from '../integrations/mcpClient';
import { uid } from '../util';

const NATIVE: Record<string, { provider: 'github' | 'google' | 'microsoft'; detail: string }> = {
  'conn-github': { provider: 'github', detail: 'Syncs branches, pull requests, CI checks and direct merges (native adapter)' },
  'conn-gdrive': { provider: 'google', detail: 'Two-way folder mirror for Files via Drive API v3 delta sync' },
  'conn-sharepoint': { provider: 'microsoft', detail: 'Two-way document library mirror via Microsoft Graph delta' },
};

/** Keep native connector rows in step with real credentials (status is never just a toggle). */
/** A key in .env wins; otherwise the one the owner pasted in Connectors. */
async function composioKey(ctx: AppContext): Promise<{ key?: string; fromEnv: boolean }> {
  if (ctx.config.env.COMPOSIO_API_KEY) return { key: ctx.config.env.COMPOSIO_API_KEY, fromEnv: true };
  return { key: (await ctx.auth.credential('composio'))?.accessToken ?? undefined, fromEnv: false };
}

export async function refreshNativeConnectors(ctx: AppContext): Promise<void> {
  const status = await ctx.auth.status();
  const rows = await ctx.store.all('connectors');
  const changes = [];
  for (const row of rows) {
    let next: ConnectorItem | undefined;
    const native = NATIVE[row.id];
    if (native) {
      const s = status.find((p) => p.key === native.provider)!;
      // A Google Drive or OneDrive folder on this computer works without signing in.
      const ready = s.connected || !!s.syncFolder;
      next = { ...row, kind: 'native', status: ready ? 'connected' : 'available', detail: s.syncFolder && !s.connected ? s.detail : s.connected ? `${native.detail}. ${s.detail}.` : `${native.detail}. ${s.detail}` };
    } else if (row.id === 'conn-composio') {
      const { key, fromEnv } = await composioKey(ctx);
      next = {
        ...row,
        kind: 'composio',
        status: key ? 'connected' : 'available',
        detail: key ? `Composio bridge active${fromEnv ? ' via COMPOSIO_API_KEY' : ''}` : 'Optional: add a Composio API key for 1-click OAuth to 250+ SaaS apps',
      };
    }
    if (next && (next.status !== row.status || next.detail !== row.detail || next.kind !== row.kind)) changes.push(upsert('connectors', next));
  }
  if (changes.length) await commit(ctx, changes);
}

async function githubFor(ctx: AppContext, project: Project) {
  const repo = parseRepo(project.repoUrl);
  const token = await ctx.auth.accessToken('github');
  return { repo, client: token ? new GitHubClient(token, ctx.fetch) : undefined };
}

export function connectorRoutes(ctx: AppContext) {
  const app = new Hono();

  /** Add an open-source MCP server by URL: handshake, list its tools, save it. */
  app.post('/connectors/mcp', async (c) => {
    const body = z.object({ url: z.string().url().max(500), name: z.string().max(60).optional(), token: z.string().max(500).optional() }).safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'Enter a valid MCP server URL' }, 400);
    const headers: Record<string, string> = body.data.token ? { authorization: `Bearer ${body.data.token}` } : {};
    let connector: ConnectorItem;
    try {
      const client = new McpClient(body.data.url, ctx.fetch, headers);
      const info = await client.connect();
      const tools = await client.listTools();
      connector = {
        id: uid('mcp'),
        name: (body.data.name || info.name).slice(0, 40),
        category: 'MCP',
        status: 'connected',
        kind: 'mcp',
        url: body.data.url,
        tools: tools.map((t) => t.name).slice(0, 100),
        detail: `${tools.length} tool${tools.length === 1 ? '' : 's'} available at ${new URL(body.data.url).host}`,
      };
    } catch (e) {
      connector = {
        id: uid('mcp'),
        name: (body.data.name || new URL(body.data.url).host).slice(0, 40),
        category: 'MCP',
        status: 'available',
        kind: 'mcp',
        url: body.data.url,
        tools: [],
        detail: `Could not connect: ${(e as Error).message.slice(0, 120)}`,
      };
    }
    const changes = await commit(ctx, [upsert('connectors', connector)], c.req.header('x-strata-client'));
    return c.json({ connector, changes });
  });

  app.post('/connectors/:id/refresh', async (c) => {
    const row = (await ctx.store.get('connectors', c.req.param('id'))) as ConnectorItem | undefined;
    if (!row) return c.json({ error: 'Connector not found' }, 404);
    if (row.kind !== 'mcp' || !row.url) {
      await refreshNativeConnectors(ctx);
      return c.json({ connector: await ctx.store.get('connectors', row.id) });
    }
    let next: ConnectorItem;
    try {
      const client = new McpClient(row.url, ctx.fetch);
      await client.connect();
      const tools = await client.listTools();
      next = { ...row, status: 'connected', tools: tools.map((t) => t.name), detail: `${tools.length} tools available at ${new URL(row.url).host}` };
    } catch (e) {
      next = { ...row, status: 'available', detail: `Could not connect: ${(e as Error).message.slice(0, 120)}` };
    }
    const changes = await commit(ctx, [upsert('connectors', next)], c.req.header('x-strata-client'));
    return c.json({ connector: next, changes });
  });

  app.delete('/connectors/:id', async (c) => {
    const row = (await ctx.store.get('connectors', c.req.param('id'))) as ConnectorItem | undefined;
    if (!row || row.kind !== 'mcp') return c.json({ error: 'Only custom MCP connectors can be removed' }, 400);
    return c.json({ changes: await commit(ctx, [del('connectors', row.id)], c.req.header('x-strata-client')) });
  });

  /** Paste a Composio API key. It is checked against Composio before it is saved. */
  app.post('/connectors/composio/key', async (c) => {
    if (!requireOwner(c)) return c.json({ error: 'Only the workspace owner can add the Composio key' }, 403);
    if ((await composioKey(ctx)).fromEnv) return c.json({ error: 'COMPOSIO_API_KEY is set in .env. Change it there.' }, 409);
    const body = z.object({ apiKey: z.string().trim().min(8).max(500) }).safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: 'Paste your Composio API key' }, 400);
    try {
      await new ComposioBridge(body.data.apiKey, ctx.fetch).toolkits(1);
    } catch (e) {
      return c.json({ error: `Composio did not accept that key: ${(e as Error).message}` }, 400);
    }
    await ctx.auth.saveCredential('composio', { method: 'api-key', accessToken: body.data.apiKey, refreshToken: null, expiresAt: null, account: null });
    await refreshNativeConnectors(ctx);
    return c.json({ ok: true });
  });

  app.delete('/connectors/composio/key', async (c) => {
    if (!requireOwner(c)) return c.json({ error: 'Only the workspace owner can remove the Composio key' }, 403);
    await ctx.auth.disconnect('composio');
    await refreshNativeConnectors(ctx);
    return c.json({ ok: true });
  });

  /** GitHub, GitLab, Slack, Google Drive and more, connected through Composio's sign-in pages. */
  app.get('/connectors/composio/apps', async (c) => {
    const bridge = new ComposioBridge((await composioKey(ctx)).key, ctx.fetch);
    if (!bridge.enabled) return c.json({ enabled: false, apps: [] });
    try {
      const conns = await bridge.connections();
      const apps = COMPOSIO_APPS.map((a) => {
        const mine = conns.filter((x) => x.slug === a.slug);
        const status = mine.some((x) => x.status === 'ACTIVE') ? 'connected' : mine.some((x) => x.status === 'INITIATED' || x.status === 'INITIALIZING') ? 'pending' : 'available';
        return { ...a, status };
      });
      return c.json({ enabled: true, apps });
    } catch (e) {
      return c.json({ enabled: true, apps: [], error: (e as Error).message }, 502);
    }
  });

  app.post('/connectors/composio/apps/:slug/connect', async (c) => {
    if (!requireOwner(c)) return c.json({ error: 'Only the workspace owner can connect apps' }, 403);
    const slug = c.req.param('slug');
    if (!COMPOSIO_APPS.some((a) => a.slug === slug)) return c.json({ error: 'Unknown app' }, 404);
    try {
      const bridge = new ComposioBridge((await composioKey(ctx)).key, ctx.fetch);
      const link = await bridge.connectLink(slug, `${ctx.config.publicUrl}/?connected=${encodeURIComponent(slug)}`);
      return c.json({ url: link.url });
    } catch (e) {
      return c.json({ error: (e as Error).message }, 502);
    }
  });

  app.delete('/connectors/composio/apps/:slug', async (c) => {
    if (!requireOwner(c)) return c.json({ error: 'Only the workspace owner can disconnect apps' }, 403);
    try {
      const bridge = new ComposioBridge((await composioKey(ctx)).key, ctx.fetch);
      for (const conn of await bridge.connections()) if (conn.slug === c.req.param('slug')) await bridge.disconnect(conn.id);
      return c.json({ ok: true });
    } catch (e) {
      return c.json({ error: (e as Error).message }, 502);
    }
  });

  app.get('/connectors/composio/toolkits', async (c) => {
    const bridge = new ComposioBridge((await composioKey(ctx)).key, ctx.fetch);
    if (!bridge.enabled) return c.json({ enabled: false, toolkits: [] });
    try {
      return c.json({ enabled: true, toolkits: await bridge.toolkits() });
    } catch (e) {
      return c.json({ enabled: true, toolkits: [], error: (e as Error).message }, 502);
    }
  });

  /** Match open pull requests to tasks by branch and refresh CI and approval state. */
  app.post('/projects/:projectId/github/sync', async (c) => {
    const project = (await ctx.store.get('projects', c.req.param('projectId'))) as Project | undefined;
    if (!project) return c.json({ error: 'Project not found' }, 404);
    const { repo, client } = await githubFor(ctx, project);
    if (!repo) return c.json({ error: 'Link a GitHub repository to this project first' }, 400);
    if (!client) return c.json({ error: 'Connect GitHub in Connectors first', mode: 'local' }, 409);
    const pulls = await client.pulls(repo.owner, repo.repo, 'all');
    const tasks = (await ctx.store.all('tasks')).filter((t) => t.projectId === project.id && t.branch);
    const changes = [];
    for (const t of tasks) {
      const pr = pulls.find((p) => p.head === t.branch);
      if (!pr) continue;
      const checks = await client.checksPassing(repo.owner, repo.repo, pr.sha).catch(() => false);
      changes.push(
        upsert('tasks', {
          ...t,
          status: pr.merged ? 'Done' : t.status === 'Done' ? t.status : 'In review',
          pr: { number: pr.number, title: pr.title, checksPassing: checks, approvedBy: t.pr?.approvedBy ?? [], merged: pr.merged },
        })
      );
    }
    return c.json({ matched: changes.length, changes: await commit(ctx, changes, c.req.header('x-strata-client')) });
  });

  /** Direct merge from the Tasks board. Without a GitHub link it records the merge locally. */
  app.post('/tasks/:taskId/merge', async (c) => {
    const task = (await ctx.store.get('tasks', c.req.param('taskId'))) as TaskItem | undefined;
    if (!task?.pr) return c.json({ error: 'This task has no pull request' }, 400);
    if (task.pr.merged) return c.json({ error: 'Already merged' }, 409);
    const project = (await ctx.store.get('projects', task.projectId)) as Project;
    const { repo, client } = await githubFor(ctx, project);
    let note = 'Merged in Strata. Link a GitHub repository and connect GitHub to merge on GitHub.';
    if (repo && client) {
      const res = await client.merge(repo.owner, repo.repo, task.pr.number);
      if (!res.merged) return c.json({ error: res.message }, 409);
      note = `Merged ${repo.owner}/${repo.repo}#${task.pr.number} on GitHub.`;
    }
    const changes = await commit(ctx, [upsert('tasks', { ...task, status: 'Done', pr: { ...task.pr, merged: true } })], c.req.header('x-strata-client'));
    return c.json({ changes, note, remote: !!(repo && client) });
  });

  return app;
}
