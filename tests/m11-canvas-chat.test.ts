import { describe, expect, it } from 'vitest';
import { makeApp } from './helpers';
import { cardKind, inferIntent } from '../server/canvas/intent';
import { Hub, type Socket } from '../server/events';

const ROOM = '/api/projects/new-project/canvas/room';
const BOARD = 'brd-onb-main';

describe('the canvas works out what you want from your words', () => {
  it('answers questions and makes the right kind of card', () => {
    expect(inferIntent('What tech stack should we use?')).toEqual({ action: 'answer' });
    expect(inferIntent('should we use python or just api calls')).toEqual({ action: 'answer' });
    expect(inferIntent('Sketch the login screen')).toEqual({ action: 'card', kind: 'wireframe' });
    expect(inferIntent('Can you make a PDF of the rules?')).toEqual({ action: 'card', kind: 'file', fileFormat: 'pdf' });
    expect(cardKind('a logo for the app')).toEqual({ kind: 'visual' });
    expect(cardKind('a habit tracker for students')).toEqual({ kind: 'note' });
    expect(cardKind('export the pricing as a spreadsheet')).toEqual({ kind: 'file', fileFormat: 'csv' });
    // S-2: explicit wireframe/visual deliverables beat incidental format words in the subject
    expect(
      inferIntent('Generate a wireframe card titled Relay CSV import review, where a rep uploads a contacts CSV and maps email columns')
    ).toEqual({ action: 'card', kind: 'wireframe' });
    expect(inferIntent('Sketch a PDF viewer screen with sidebar thumbnails')).toEqual({ action: 'card', kind: 'wireframe' });
    expect(inferIntent('Create a diagram of the CSV import pipeline')).toEqual({ action: 'card', kind: 'visual' });
    expect(inferIntent('Generate a wireframe and export it as a PDF')).toEqual({ action: 'card', kind: 'file', fileFormat: 'pdf' });
  });

  it('a question in the prompt bar gets an answer in Room chat and no card', async () => {
    const t = await makeApp();
    const before = (await t.get('/api/workspace')).data;
    const res = await t.post('/api/projects/new-project/canvas/generate', { boardId: BOARD, prompt: 'What tech stack should we use?', authorName: 'Ana' });
    expect(res.status).toBe(200);
    expect(res.data.answered).toBe(true);
    await t.settle();
    const after = (await t.get('/api/workspace')).data;
    expect(after.nodes.length).toBe(before.nodes.length);
    expect(after.roomMessages.length).toBe(before.roomMessages.length + 2);
  });

  it('a request with no type picked makes the kind the words ask for', async () => {
    const t = await makeApp();
    const res = await t.post('/api/projects/new-project/canvas/generate', { boardId: BOARD, prompt: 'Sketch the login screen' });
    expect(res.status).toBe(200);
    expect(res.data.node.kind).toBe('wireframe');
  });
});

describe('Room chat', () => {
  it('a message to the team does not wake the AI', async () => {
    const t = await makeApp();
    const before = (await t.get('/api/workspace')).data.roomMessages.length;
    await t.post(ROOM, { boardId: BOARD, text: 'I like the second sketch', senderName: 'Ana' });
    await t.settle();
    expect((await t.get('/api/workspace')).data.roomMessages.length).toBe(before + 1);
  });

  it('shows a thinking message straight away, then the answer in its place', async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => (release = r));
    const fakeFetch = (async (url: string) => {
      if (String(url).includes('/v1/models')) return new Response(JSON.stringify({ data: [] }));
      await gate;
      const body = JSON.stringify({ reply: 'Use Postgres for this.', card: { kind: 'note', title: 'Database choice', note: 'Postgres, because it handles the relational data well.' } });
      return new Response(`data: ${JSON.stringify({ type: 'content_block_delta', delta: { type: 'text_delta', text: body } })}\n\n`, { headers: { 'content-type': 'text/event-stream' } });
    }) as unknown as typeof fetch;
    const t = await makeApp({ fetch: fakeFetch, config: { runnerMode: 'auto', env: { ANTHROPIC_API_KEY: 'sk-test' } } });
    const nodesBefore = (await t.get('/api/workspace')).data.nodes.length;
    const res = await t.post(ROOM, { boardId: BOARD, text: 'Which database?', senderName: 'Ana', askAi: true, modelId: 'claude-opus' });
    const pending = res.data.changes.map((c: { item?: { status?: string } }) => c.item).find((m: { status?: string } | undefined) => m?.status === 'thinking');
    expect(pending).toBeTruthy();
    release();
    await t.settle();
    const snap = (await t.get('/api/workspace')).data;
    const reply = snap.roomMessages.find((m: { id: string }) => m.id === pending.id);
    expect(reply.status).toBeUndefined();
    expect(reply.text).toBe('Use Postgres for this.');
    expect(reply.suggestedCard).toMatchObject({ title: 'Database choice' });
    expect(snap.nodes.length).toBe(nodesBefore);

    const added = await t.post(`/api/canvas/room/${reply.id}/add-card`, {});
    expect(added.status).toBe(200);
    await t.settle();
    const after = (await t.get('/api/workspace')).data;
    expect(after.nodes.length).toBe(nodesBefore + 1);
    expect(after.roomMessages.find((m: { id: string }) => m.id === reply.id)).toMatchObject({ createdNodeId: added.data.node.id });
  });
});

describe('who is here and who is typing', () => {
  const sock = () => {
    const sent: Record<string, unknown>[] = [];
    const s: Socket & { sent: typeof sent } = { readyState: 1, send: (d: string) => void sent.push(JSON.parse(d)), sent };
    return s;
  };

  it('tells others on the same canvas, and only them', () => {
    const hub = new Hub();
    const a = sock();
    const b = sock();
    const c = sock();
    const ca = hub.join(a, 'a', 'p', 'board-1');
    const cb = hub.join(b, 'b', 'p', 'board-1');
    hub.join(c, 'c', 'p', 'board-2');
    hub.receive(ca, JSON.stringify({ type: 'here', name: 'Ana' }));
    hub.receive(cb, JSON.stringify({ type: 'here', name: 'Nuha' }));
    const presence = b.sent.filter((m) => m.type === 'presence').at(-1) as { here: { name: string }[] };
    expect(presence.here.map((h) => h.name).sort()).toEqual(['Ana', 'Nuha']);

    hub.receive(ca, JSON.stringify({ type: 'typing', name: 'Ana' }));
    expect(b.sent.at(-1)).toMatchObject({ type: 'typing', name: 'Ana' });
    expect(a.sent.some((m) => m.type === 'typing')).toBe(false);
    expect(c.sent.some((m) => m.type === 'typing')).toBe(false);
  });
});
