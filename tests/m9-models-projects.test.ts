import { describe, expect, it } from 'vitest';
import { makeApp } from './helpers';

describe('provider then model picking', () => {
  it('lists every provider with its models and the picked one', async () => {
    const t = await makeApp();
    const res = await t.get('/api/models');
    expect(res.status).toBe(200);
    const providers = res.data.providers.map((p: { provider: string }) => p.provider);
    expect(providers).toEqual(['Anthropic', 'OpenAI', 'Google']);
    const anthropic = res.data.providers[0];
    expect(anthropic.models.map((m: { id: string }) => m.id)).toEqual(
      expect.arrayContaining(['claude-fable-5-2', 'claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'])
    );
    expect(anthropic.selected).toBe('claude-opus-5-5');
  });

  it('remembers a picked model, renames the runner and sends that model to the provider', async () => {
    let sent: Record<string, unknown> = {};
    const fakeFetch = (async (url: string, init: RequestInit) => {
      if (String(url).includes('/v1/models')) return new Response(JSON.stringify({ data: [{ id: 'claude-sonnet-5-5' }, { id: 'claude-next-preview' }] }));
      sent = JSON.parse(String(init.body));
      return new Response('data: {}\n\n', { headers: { 'content-type': 'text/event-stream' } });
    }) as unknown as typeof fetch;
    const t = await makeApp({ fetch: fakeFetch, config: { runnerMode: 'auto', env: { ANTHROPIC_API_KEY: 'sk-test' } } });

    const picked = await t.put('/api/models', { runnerId: 'claude-opus', model: 'claude-sonnet-5-5' });
    expect(picked.status).toBe(200);
    expect(picked.data.runners.find((r: { id: string }) => r.id === 'claude-opus')).toMatchObject({ name: 'Claude Sonnet 5.5', model: 'claude-sonnet-5-5' });

    // Models the account can use but the curated list does not know show up too.
    const catalog = await t.get('/api/models');
    expect(catalog.data.providers[0].live).toBe(true);
    expect(catalog.data.providers[0].models.map((m: { id: string }) => m.id)).toContain('claude-next-preview');

    await t.ctx.runners.run({ runnerId: 'claude-opus', prompt: 'hi' });
    expect(sent.model).toBe('claude-sonnet-5-5');
  });

  it('accepts a typed model id and rejects junk', async () => {
    const t = await makeApp();
    expect((await t.put('/api/models', { runnerId: 'gemini', model: 'gemini-9-ultra' })).status).toBe(200);
    expect((await t.get('/api/models')).data.providers[2].selected).toBe('gemini-9-ultra');
    expect((await t.put('/api/models', { runnerId: 'gemini', model: 'bad id; rm -rf' })).status).toBe(400);
    expect((await t.put('/api/models', { runnerId: 'nobody', model: 'x' })).status).toBe(400);
  });
});

describe('new projects start empty', () => {
  it('creates a project with one empty canvas and one empty chat', async () => {
    const t = await makeApp();
    const res = await t.post('/api/projects', {});
    expect(res.status).toBe(200);
    const id = res.data.project.id;
    expect(res.data.project).toMatchObject({ name: 'Untitled project', milestones: [] });
    const ws = (await t.get('/api/workspace')).data;
    expect(ws.boards.filter((b: { projectId: string }) => b.projectId === id)).toHaveLength(1);
    expect(ws.nodes.filter((n: { projectId: string }) => n.projectId === id)).toHaveLength(0);
    expect(ws.roomMessages.filter((m: { projectId: string }) => m.projectId === id)).toHaveLength(0);
    expect(ws.tasks.filter((m: { projectId: string }) => m.projectId === id)).toHaveLength(0);
    expect(ws.threads.filter((m: { projectId: string }) => m.projectId === id)).toHaveLength(1);
  });

  it('labels the seeded sample canvas as an example', async () => {
    const t = await makeApp();
    const ws = (await t.get('/api/workspace')).data;
    expect(ws.projects.find((p: { id: string }) => p.id === 'new-project').name).toBe('Example canvas');
  });
});

describe('a blank project works end to end', () => {
  it('accepts generated cards before it has any milestones', async () => {
    const t = await makeApp();
    const { project, board } = (await t.post('/api/projects', {})).data;
    const res = await t.post(`/api/projects/${project.id}/canvas/generate`, { boardId: board.id, prompt: 'a habit tracker for students', kind: 'note', modelId: 'claude-opus' });
    expect(res.status).toBe(200);
    await t.settle();
    const nodes = (await t.get('/api/workspace')).data.nodes.filter((n: { projectId: string }) => n.projectId === project.id);
    expect(nodes).toHaveLength(1);
  });
});
