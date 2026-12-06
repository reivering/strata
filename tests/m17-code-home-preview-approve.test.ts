import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { makeApp } from './helpers';
import type { GitHubClient, PullSummary } from '../server/integrations/github';
import { upsert } from '../server/db/store';
import { commit } from '../server/context';

type TestApp = Awaited<ReturnType<typeof makeApp>>;

const cleanup: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanup.length) {
    try {
      await cleanup.pop()!();
    } catch {
      /* best effort */
    }
  }
});

async function freshApp(): Promise<TestApp> {
  const t = await makeApp();
  cleanup.push(async () => {
    await t.ctx.previews?.stopAll();
  });
  return t;
}

describe('Spec: where code lives, Preview and Approve', () => {
  it('gives a blank project a real repo; approving T-1 makes T-2 see T-1 files, and env files stay uncommitted', async () => {
    const t = await freshApp();
    const created = await t.post('/api/projects', { name: 'Gameday' });
    expect(created.status).toBe(200);
    const project = created.data.project;
    expect(project.repoPath).toBeTruthy();
    expect(project.repoManaged).toBe(true);
    expect(fs.existsSync(path.join(project.repoPath, '.git'))).toBe(true);

    // Save a project .env file
    const envSave = await t.put(`/api/projects/${project.id}/env-files`, { name: '.env', content: 'SECRET_KEY=super-secret\n' });
    expect(envSave.status).toBe(200);

    // Create two tasks on the project
    const t1 = {
      id: 'T-501',
      projectId: project.id,
      title: 'Build TV lobby',
      milestone: 'M1',
      status: 'Ready' as const,
      assigneeId: 'anan',
      description: 'Create lobby.txt',
      checklist: [],
      comments: [],
      startWeek: 1,
      durationWeeks: 1,
    };
    const t2 = {
      ...t1,
      id: 'T-502',
      title: 'Build kart mode',
      description: 'Read lobby.txt and build kart.txt',
    };
    await commit(t.ctx, [upsert('tasks', t1), upsert('tasks', t2)]);

    // Mock runner for T-501: writes lobby.txt inside worktree and checks .env exists!
    let sawEnvInWorktree = false;
    t.ctx.runners.run = (async (req: { cwd?: string }) => {
      if (req.cwd) {
        sawEnvInWorktree = fs.existsSync(path.join(req.cwd, '.env'));
        fs.writeFileSync(path.join(req.cwd, 'lobby.txt'), 'TV lobby v1\n', 'utf8');
      }
      return { text: 'Implemented lobby.txt.\nStart command: node server.js', backend: 'claude-cli' };
    }) as never;

    const d1 = await t.post(`/api/tasks/${t1.id}/dispatch`, { runnerId: 'codex' });
    expect(d1.status).toBe(200);
    await t.settle();
    expect(sawEnvInWorktree).toBe(true);

    // Agent Start command: should be saved to project.previewCommand
    const wsMid = (await t.get('/api/workspace')).data;
    const projMid = wsMid.projects.find((p: { id: string }) => p.id === project.id);
    expect(projMid.previewCommand).toBe('node server.js');

    // View changes diff returns lobby.txt and MUST NOT contain .env
    const diff = await t.get(`/api/tasks/${t1.id}/diff`);
    expect(diff.status).toBe(200);
    expect(diff.data.files.some((f: { path: string }) => f.path === 'lobby.txt')).toBe(true);
    expect(diff.data.files.some((f: { path: string }) => f.path === '.env')).toBe(false);
    expect(diff.data.diff).toContain('TV lobby v1');

    // Approve T-501 -> merges into project's main repo
    const ap1 = await t.post(`/api/tasks/${t1.id}/review`, { action: 'approve', author: { name: 'Anan', memberId: 'anan' } });
    expect(ap1.status).toBe(200);
    expect(fs.existsSync(path.join(project.repoPath, 'lobby.txt'))).toBe(true);
    expect(fs.existsSync(path.join(project.repoPath, '.env'))).toBe(false);

    // Dispatch T-502 -> its worktree MUST already contain T-501's lobby.txt!
    let t2SawT1File = false;
    t.ctx.runners.run = (async (req: { cwd?: string }) => {
      if (req.cwd) {
        t2SawT1File = fs.existsSync(path.join(req.cwd, 'lobby.txt'));
        fs.writeFileSync(path.join(req.cwd, 'kart.txt'), 'Sabah kart racer\n', 'utf8');
      }
      return { text: 'Built kart.txt on top of lobby.txt.', backend: 'codex-cli' };
    }) as never;

    const d2 = await t.post(`/api/tasks/${t2.id}/dispatch`, { runnerId: 'codex' });
    expect(d2.status).toBe(200);
    await t.settle();
    expect(t2SawT1File).toBe(true);
  });

  it('aborts cleanly on local merge conflict, leaves base untouched, and resumes the agent', async () => {
    const t = await freshApp();
    const created = await t.post('/api/projects', { name: 'ConflictTest' });
    const project = created.data.project;

    fs.writeFileSync(path.join(project.repoPath, 'shared.txt'), 'line 1\n', 'utf8');
    execSync('git add -A && git -c user.name=Test -c user.email=t@t commit -q -m "add shared"', { cwd: project.repoPath });

    const task = {
      id: 'T-601',
      projectId: project.id,
      title: 'Edit shared file',
      milestone: 'M1',
      status: 'Ready' as const,
      assigneeId: 'anan',
      description: 'Modify shared.txt',
      checklist: [],
      comments: [],
      startWeek: 1,
      durationWeeks: 1,
    };
    await commit(t.ctx, [upsert('tasks', task)]);

    let resumePrompt = '';
    let runCount = 0;
    t.ctx.runners.run = (async (req: { cwd?: string; prompt: string }) => {
      runCount++;
      if (runCount === 1 && req.cwd) {
        fs.writeFileSync(path.join(req.cwd, 'shared.txt'), 'agent branch change\n', 'utf8');
        return { text: 'Updated shared.txt on branch.', backend: 'codex-cli' };
      }
      resumePrompt = req.prompt;
      return { text: 'Resolved conflict.', backend: 'codex-cli' };
    }) as never;

    await t.post(`/api/tasks/${task.id}/dispatch`, { runnerId: 'codex' });
    await t.settle();

    // Advance base branch with a conflicting edit to shared.txt
    fs.writeFileSync(path.join(project.repoPath, 'shared.txt'), 'base branch conflicting change\n', 'utf8');
    execSync('git add -A && git -c user.name=Test -c user.email=t@t commit -q -m "conflicting base"', { cwd: project.repoPath });

    const ap = await t.post(`/api/tasks/${task.id}/review`, { action: 'approve', author: { name: 'Anan', memberId: 'anan' } });
    expect(ap.status).toBe(409);
    expect(ap.data.conflict).toBe(true);
    await t.settle();

    // Base branch untouched and clean (merge aborted!)
    expect(fs.readFileSync(path.join(project.repoPath, 'shared.txt'), 'utf8').trim()).toBe('base branch conflicting change');
    expect(execSync('git status --porcelain', { cwd: project.repoPath }).toString().trim()).toBe('');

    // Agent was resumed with the conflict-resolution prompt
    expect(resumePrompt).toContain('The base branch moved. Merge it into your branch, fix the conflicts and run the tests.');
  });

  it('refuses Approve when the user own imported folder has uncommitted changes', async () => {
    const t = await freshApp();
    const userRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'strata-imported-dirty-'));
    cleanup.push(() => fs.rmSync(userRepo, { recursive: true, force: true }));
    execSync('git init -q -b main && echo hello > README.md && git add -A && git -c user.name=U -c user.email=u@u commit -q -m init', { cwd: userRepo });

    const created = await t.post('/api/projects', { name: 'Imported' });
    const project = { ...created.data.project, repoPath: userRepo, repoManaged: false };
    const task = {
      id: 'T-701',
      projectId: project.id,
      title: 'Add feature',
      milestone: 'M1',
      status: 'Ready' as const,
      assigneeId: 'anan',
      description: 'Add a.txt',
      checklist: [],
      comments: [],
      startWeek: 1,
      durationWeeks: 1,
    };
    await commit(t.ctx, [upsert('projects', project), upsert('tasks', task)]);

    t.ctx.runners.run = (async (req: { cwd?: string }) => {
      if (req.cwd) fs.writeFileSync(path.join(req.cwd, 'a.txt'), 'ok\n');
      return { text: 'Added a.txt.', backend: 'codex-cli' };
    }) as never;

    await t.post(`/api/tasks/${task.id}/dispatch`, { runnerId: 'codex' });
    await t.settle();

    // Leave uncommitted changes in the user's imported folder
    fs.writeFileSync(path.join(userRepo, 'README.md'), 'unsaved local edit\n');

    const ap = await t.post(`/api/tasks/${task.id}/review`, { action: 'approve', author: { name: 'Anan', memberId: 'anan' } });
    expect(ap.status).toBe(409);
    expect(ap.data.error).toBe('Your project folder has unsaved changes. Commit or stash them, then approve.');
  });

  it('works end to end on a repo whose default branch is master', async () => {
    const t = await freshApp();
    const masterRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'strata-master-repo-'));
    cleanup.push(() => fs.rmSync(masterRepo, { recursive: true, force: true }));
    execSync('git init -q -b master && echo base > base.txt && git add -A && git -c user.name=U -c user.email=u@u commit -q -m init', { cwd: masterRepo });

    const created = await t.post('/api/projects', { name: 'MasterProj' });
    const project = { ...created.data.project, repoPath: masterRepo, repoManaged: true };
    const task = {
      id: 'T-801',
      projectId: project.id,
      title: 'Master feature',
      milestone: 'M1',
      status: 'Ready' as const,
      assigneeId: 'anan',
      description: 'Add master-feature.txt',
      checklist: [],
      comments: [],
      startWeek: 1,
      durationWeeks: 1,
    };
    await commit(t.ctx, [upsert('projects', project), upsert('tasks', task)]);

    t.ctx.runners.run = (async (req: { cwd?: string }) => {
      if (req.cwd) fs.writeFileSync(path.join(req.cwd, 'master-feature.txt'), 'works on master\n');
      return { text: 'Done on master.', backend: 'codex-cli' };
    }) as never;

    await t.post(`/api/tasks/${task.id}/dispatch`, { runnerId: 'codex' });
    await t.settle();

    const diff = await t.get(`/api/tasks/${task.id}/diff`);
    expect(diff.status).toBe(200);
    expect(diff.data.base).toBe('master');
    expect(diff.data.files.some((f: { path: string }) => f.path === 'master-feature.txt')).toBe(true);

    const ap = await t.post(`/api/tasks/${task.id}/review`, { action: 'approve', author: { name: 'Anan', memberId: 'anan' } });
    expect(ap.status).toBe(200);
    expect(fs.existsSync(path.join(masterRepo, 'master-feature.txt'))).toBe(true);
    expect(execSync('git symbolic-ref --short HEAD', { cwd: masterRepo }).toString().trim()).toBe('master');
  });

  it('with mocked GitHubClient: pushes & opens 1 PR, reuses PR on 2nd run, shows merge refusal, and syncs review comment exactly once', async () => {
    const t = await freshApp();
    // Create a local bare repo as `origin` so real git push works cleanly in tests!
    const bareRemote = fs.mkdtempSync(path.join(os.tmpdir(), 'strata-bare-origin-'));
    const workRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'strata-gh-work-'));
    cleanup.push(() => {
      fs.rmSync(bareRemote, { recursive: true, force: true });
      fs.rmSync(workRepo, { recursive: true, force: true });
    });
    execSync('git init --bare -q -b main', { cwd: bareRemote });
    execSync(`git clone -q "${bareRemote}" .`, { cwd: workRepo });
    fs.writeFileSync(path.join(workRepo, 'README.md'), '# GH Repo\n');
    execSync('git add -A && git -c user.name=U -c user.email=u@u commit -q -m init && git push -q -u origin main', { cwd: workRepo });

    await t.ctx.auth.saveCredential('github', { method: 'oauth', accessToken: 'fake-gh-token', refreshToken: null, expiresAt: null, account: 'tester' });

    let createPullCalls = 0;
    const pullsList: PullSummary[] = [];
    let allowMerge = false;
    const mockGh = {
      getRepo: async () => ({ owner: 'acme', repo: 'gameday', defaultBranch: 'main', htmlUrl: 'https://github.com/acme/gameday', cloneUrl: bareRemote, private: true }),
      createPull: async (_o: string, _r: string, head: string, base: string, title: string) => {
        createPullCalls++;
        const pr: PullSummary = {
          number: 42,
          title,
          head,
          base,
          sha: 'abc123',
          merged: false,
          state: 'open',
          url: 'https://github.com/acme/gameday/pull/42',
          mergeableState: 'blocked',
        };
        pullsList.push(pr);
        return pr;
      },
      pulls: async () => pullsList,
      pullDetail: async () => pullsList[0],
      checksStatus: async () => 'passing' as const,
      checksPassing: async () => true,
      reviews: async () => [],
      reviewComments: async () => [
        { id: 'rc-999', body: 'Please rename this variable.', path: 'feature.txt', line: 1, user: 'jaime-gh', createdAt: '2026-12-06T00:00:00Z' },
      ],
      approvals: async () => [],
      merge: async () =>
        allowMerge
          ? { merged: true, sha: 'merge-sha', message: 'Pull Request successfully merged' }
          : { merged: false, message: 'Waiting for 1 review required by branch protection' },
    } as unknown as GitHubClient;
    t.ctx.githubClient = () => mockGh;

    const created = await t.post('/api/projects', { name: 'GHProj' });
    const project = { ...created.data.project, repoPath: workRepo, repoUrl: 'https://github.com/acme/gameday', repoManaged: true };
    const task = {
      id: 'T-901',
      projectId: project.id,
      title: 'Ship GH feature',
      milestone: 'M1',
      status: 'Ready' as const,
      assigneeId: 'anan',
      description: 'Add feature.txt',
      checklist: [],
      comments: [],
      startWeek: 1,
      durationWeeks: 1,
    };
    await commit(t.ctx, [upsert('projects', project), upsert('tasks', task)]);

    let runNo = 0;
    t.ctx.runners.run = (async (req: { cwd?: string }) => {
      runNo++;
      if (req.cwd) fs.writeFileSync(path.join(req.cwd, 'feature.txt'), `version ${runNo}\n`);
      return { text: `Wrote feature v${runNo}.`, backend: 'codex-cli' };
    }) as never;

    // Run 1: pushes branch & calls createPull ONCE
    await t.post(`/api/tasks/${task.id}/dispatch`, { runnerId: 'codex' });
    await t.settle();
    expect(createPullCalls).toBe(1);
    const remoteBranches = execSync('git branch', { cwd: bareRemote }).toString();
    expect(remoteBranches).toContain('agent/t-901');

    // Run 2 (request changes -> agent runs again): pushes to same branch, does NOT open a 2nd PR!
    await t.post(`/api/tasks/${task.id}/review`, { action: 'request-changes', note: 'Update to v2', author: { name: 'Anan', memberId: 'anan' } });
    await t.settle();
    expect(createPullCalls).toBe(1);

    // Approve while GitHub refuses merge -> shows GitHub's message & keeps task In review
    const blocked = await t.post(`/api/tasks/${task.id}/review`, { action: 'approve', author: { name: 'Anan', memberId: 'anan' } });
    expect(blocked.status).toBe(409);
    expect(blocked.data.blocked).toBe(true);
    expect(blocked.data.error).toMatch(/review/i);
    const wsBlocked = (await t.get('/api/workspace')).data;
    const tBlocked = wsBlocked.tasks.find((x: { id: string }) => x.id === task.id);
    expect(tBlocked.status).toBe('In review');
    expect(tBlocked.pr.blockedReason).toBeTruthy();

    // Sync GitHub twice -> review comment syncs into thread + Inbox EXACTLY ONCE!
    await t.post(`/api/projects/${project.id}/github/sync`, {});
    await t.post(`/api/projects/${project.id}/github/sync`, {});
    const wsSynced = (await t.get('/api/workspace')).data;
    const th = wsSynced.threads.find((x: { linkedTaskId?: string }) => x.linkedTaskId === task.id);
    const ghCommentMsgs = th.messages.filter((m: { text: string }) => m.text.includes('Please rename this variable.'));
    expect(ghCommentMsgs.length).toBe(1);
    expect(ghCommentMsgs[0].senderName).toBe('jaime-gh');

    // Now allow merge -> Approve merges via GitHub API and marks Done
    allowMerge = true;
    const okMerge = await t.post(`/api/tasks/${task.id}/review`, { action: 'approve', author: { name: 'Anan', memberId: 'anan' } });
    expect(okMerge.status).toBe(200);
    const wsDone = (await t.get('/api/workspace')).data;
    const tDone = wsDone.tasks.find((x: { id: string }) => x.id === task.id);
    expect(tDone.status).toBe('Done');
    expect(tDone.pr.merged).toBe(true);
  });

  it('Preview: fixture app with dev script reaches Running with URL & Stop kills it; no-URL command shows output and exit code', async () => {
    const t = await freshApp();
    const created = await t.post('/api/projects', { name: 'PreviewFixture' });
    const project = created.data.project;

    // 1. Fixture app whose dev script binds PORT and prints http://localhost:<port>
    fs.writeFileSync(
      path.join(project.repoPath, 'package.json'),
      JSON.stringify({ name: 'fixture-web', version: '1.0.0', scripts: { dev: 'node server.cjs' } }, null, 2)
    );
    fs.writeFileSync(
      path.join(project.repoPath, 'server.cjs'),
      `const http = require('node:http');
const port = Number(process.env.PORT) || 4123;
const s = http.createServer((_, res) => { res.writeHead(200); res.end('HELLO_PREVIEW'); });
s.listen(port, '127.0.0.1', () => { console.log('Ready at http://localhost:' + port); });
`
    );

    const started = await t.post('/api/previews/start', { projectId: project.id });
    expect(started.status).toBe(200);
    expect(started.data.preview).toBeTruthy();

    // Poll until Running with URL
    let snap = started.data.preview;
    for (let i = 0; i < 40 && snap.state !== 'running'; i++) {
      await new Promise((r) => setTimeout(r, 150));
      snap = (await t.get(`/api/previews/${encodeURIComponent(`main:${project.id}`)}`)).data.preview;
    }
    expect(snap.state).toBe('running');
    expect(snap.url).toMatch(/^http:\/\/localhost:\d+/);

    // Fetch the live preview URL to prove the server is really alive!
    const liveRes = await fetch(snap.url);
    expect(await liveRes.text()).toBe('HELLO_PREVIEW');

    // Stop kills the process tree
    const stopped = await t.post(`/api/previews/${encodeURIComponent(`main:${project.id}`)}/stop`, {});
    expect(stopped.status).toBe(200);
    expect(stopped.data.preview.state).toBe('stopped');

    // Verify port is no longer reachable
    let stillAlive = false;
    try {
      await fetch(snap.url);
      stillAlive = true;
    } catch {
      stillAlive = false;
    }
    expect(stillAlive).toBe(false);

    // 2. Command that prints NO URL -> shows its output and exit code
    const cliRun = await t.post('/api/previews/start', { projectId: project.id, command: 'node -e "console.log(\'CLI_OUTPUT_OK\')"' });
    expect(cliRun.status).toBe(200);
    let cliSnap = cliRun.data.preview;
    for (let i = 0; i < 30 && (cliSnap.state === 'starting' || cliSnap.state === 'running'); i++) {
      await new Promise((r) => setTimeout(r, 120));
      cliSnap = (await t.get(`/api/previews/${encodeURIComponent(`main:${project.id}`)}`)).data.preview;
    }
    expect(cliSnap.state).toBe('exited');
    expect(cliSnap.exitCode).toBe(0);
    expect(cliSnap.logs.join('\n')).toContain('CLI_OUTPUT_OK');
  });
});
