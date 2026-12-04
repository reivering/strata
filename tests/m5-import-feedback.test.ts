import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { parseBundle } from '../server/import/bundle';
import { makeApp } from './helpers';

function sampleRepo(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'strata-import-'));
  const write = (rel: string, body: string) => {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), body);
  };
  write('README.md', '# Arena\n\nA tiny arena game with a web client and an API server.\n');
  write('package.json', JSON.stringify({ name: 'arena', dependencies: { express: '^4' } }));
  write('web/src/App.tsx', "import { api } from './api';\nexport const App = () => api('/api/score');\n");
  write('web/src/api.ts', 'export const api = (p: string) => fetch(p);\n');
  write('server/index.ts', "import express from 'express';\nconst app = express();\napp.get('/api/score', (_q, r) => r.json({ ok: true }));\n");
  write('tests/score.test.ts', 'test("x", () => {});\n');
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: dir });
  execFileSync('git', ['add', '-A'], { cwd: dir });
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'init'], { cwd: dir });
  return dir;
}

describe('migration bundle parsing', () => {
  it('parses the JSON bundle the migration prompt asks for', () => {
    const b = parseBundle(
      'Here you go:\n```json\n' +
        JSON.stringify({
          project_name: 'Teenyverse',
          summary: 'Persistent micro-world.',
          confirmed_decisions: [{ title: 'Deterministic tick loop', rationale: 'Replays must match' }],
          open_questions: [{ question: 'Is 0 HP lethal?', owner: 'Nuha' }],
          active_tasks: [{ title: 'Snapshot rollback tests', branch: 'wp6/world-persistence', status: 'in progress' }],
          conventions: ['Run pytest -q before pushing'],
        }) +
        '\n```'
    );
    expect(b).toMatchObject({ projectName: 'Teenyverse', decisions: [{ title: 'Deterministic tick loop' }], openQuestions: [{ owner: 'Nuha' }], activeTasks: [{ branch: 'wp6/world-persistence' }], conventions: ['Run pytest -q before pushing'] });
  });

  it('parses Markdown sections and keeps plain prose as one block', () => {
    const md = parseBundle('## Confirmed decisions\n- Use SQLite because it is zero setup\n## Open questions\n- Pricing tiers (owner: Jaime)\n## Active tasks\n- Billing page `feat/billing`\n## Conventions\n- No em dashes in copy');
    expect(md.decisions[0]).toEqual({ title: 'Use SQLite', rationale: 'it is zero setup' });
    expect(md.openQuestions[0]).toEqual({ question: 'Pricing tiers', owner: 'Jaime' });
    expect(md.activeTasks[0]).toMatchObject({ title: 'Billing page', branch: 'feat/billing' });
    const prose = parseBundle('Migrated rulings: deterministic tick loop and isolated tests.');
    expect(prose.raw).toContain('deterministic tick loop');
  });
});

describe('existing project import', () => {
  it('scans a local repo with Floorplan and migrates chat context into Context, Tasks and Agents', async () => {
    const repo = sampleRepo();
    const t = await makeApp();
    const res = await t.post('/api/projects/import', {
      source: repo,
      bundle: JSON.stringify({ confirmed_decisions: ['Keep the API stateless'], open_questions: ['Which leaderboard window?'], active_tasks: [{ title: 'Score caching', branch: 'feat/cache' }], conventions: ['npm test before push'] }),
      author: 'Anan',
    });
    expect(res.status).toBe(200);
    expect(res.data.parsed).toEqual({ decisions: 1, openQuestions: 1, activeTasks: 1, conventions: 1 });
    const id = res.data.project.id;
    expect(res.data.project.summary).toContain('tiny arena game');
    await t.settle();
    const snap = (await t.get('/api/workspace')).data;
    const project = snap.projects.find((p: { id: string }) => p.id === id);
    expect(project.floorplanUrl).toBe(`/floorplans/${id}/index.html`);
    expect((await t.app.request(project.floorplanUrl)).status).toBe(200);
    const docs = snap.contextDocs.filter((d: { projectId: string }) => d.projectId === id);
    expect(docs.map((d: { title: string }) => d.title)).toEqual(expect.arrayContaining(['Migrated chat context', `${project.name} codebase overview`]));
    const overview = docs.find((d: { title: string }) => d.title.endsWith('codebase overview'));
    expect(overview.blocks.map((b: { heading: string }) => b.heading)).toEqual(expect.arrayContaining(['web', 'server']));
    expect(snap.tasks.find((x: { projectId: string; branch?: string }) => x.projectId === id && x.branch === 'feat/cache')).toBeTruthy();
    const thread = snap.threads.find((x: { projectId: string }) => x.projectId === id);
    expect(thread.messages[0].text).toContain('Which leaderboard window?');
    expect(snap.blueprints.find((b: { projectId: string }) => b.projectId === id).summary).toContain('Scanned with Floorplan');
  });

  it('rejects folders that do not exist', async () => {
    const t = await makeApp();
    const res = await t.post('/api/projects/import', { source: path.join(os.tmpdir(), 'definitely-missing-strata') });
    expect(res.status).toBe(400);
    expect((await t.get('/api/import/prompt')).data.prompt).toContain('confirmed_decisions');
  });
});

describe('feedback', () => {
  it('ingests reports through the reporting API and turns them into tasks', async () => {
    const t = await makeApp();
    const { key, endpoint } = (await t.get('/api/projects/teenyverse/reporting-key')).data;
    expect(endpoint).toBe('/v2/reporting-api/feedback');
    const denied = await t.app.request(endpoint, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer nope' }, body: '{"content":"x"}' });
    expect(denied.status).toBe(401);
    const res = await t.app.request(endpoint, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` }, body: JSON.stringify({ content: 'Map lags on mobile', reporter: 'beta@studio' }) });
    expect(res.status).toBe(201);
    const { id } = await res.json();
    expect(id).toMatch(/^FB-\d+$/);
    const made = await t.post(`/api/feedback/${id}/create-task`);
    const snap = (await t.get('/api/workspace')).data;
    expect(snap.feedback.find((f: { id: string }) => f.id === id)).toMatchObject({ status: 'Processed', linkedTaskId: made.data.taskId, projectId: 'teenyverse' });
    expect(snap.tasks[0].id).toBe(made.data.taskId);
  });

  it('exports Context docs as Markdown', async () => {
    const t = await makeApp();
    const res = await t.app.request('/api/context/CTX-02/export');
    const md = await res.text();
    expect(res.headers.get('content-type')).toContain('text/markdown');
    expect(md.startsWith('# ')).toBe(true);
  });
});
