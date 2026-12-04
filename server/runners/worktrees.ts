import fs from 'node:fs';
import path from 'node:path';
import { run } from '../util';

export interface Worktree {
  path: string;
  branch: string;
  /** `git` when created from the project's repository, `scratch` for a fresh isolated repo. */
  source: 'git' | 'scratch';
}

const git = (args: string[], cwd?: string) => run('git', args, { cwd, timeoutMs: 120_000 });

export const branchFor = (taskId: string) => `agent/${taskId.toLowerCase().replace(/[^a-z0-9-]+/g, '-')}`;

async function isRepo(dir: string): Promise<boolean> {
  if (!dir || !fs.existsSync(dir)) return false;
  const res = await git(['rev-parse', '--is-inside-work-tree'], dir);
  return res.code === 0 && res.stdout.trim() === 'true';
}

/**
 * Create (or reuse) an isolated git worktree for a dispatched task so parallel agents never
 * edit the same checkout. Without a linked repository, a scratch repo is created instead.
 */
export async function ensureWorktree(opts: { dataDir: string; projectId: string; taskId: string; repoPath?: string; branch?: string }): Promise<Worktree> {
  const branch = opts.branch || branchFor(opts.taskId);
  const dir = path.join(opts.dataDir, 'worktrees', opts.projectId, opts.taskId.toLowerCase());
  if (fs.existsSync(path.join(dir, '.git'))) {
    return { path: dir, branch, source: opts.repoPath ? 'git' : 'scratch' };
  }
  fs.mkdirSync(path.dirname(dir), { recursive: true });

  if (opts.repoPath && (await isRepo(opts.repoPath))) {
    const exists = (await git(['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`], opts.repoPath)).code === 0;
    const args = exists ? ['worktree', 'add', dir, branch] : ['worktree', 'add', '-b', branch, dir];
    const res = await git(args, opts.repoPath);
    if (res.code !== 0) throw new Error(`git worktree add failed: ${res.stderr.trim().slice(0, 300)}`);
    return { path: dir, branch, source: 'git' };
  }

  fs.mkdirSync(dir, { recursive: true });
  await git(['init', '-q', '-b', branch], dir);
  fs.writeFileSync(path.join(dir, 'README.md'), `# ${opts.taskId}\n\nScratch workspace for a dispatched Strata task.\n`);
  await git(['add', '-A'], dir);
  await git(['-c', 'user.name=Strata', '-c', 'user.email=strata@localhost', 'commit', '-q', '-m', 'Start task workspace'], dir);
  return { path: dir, branch, source: 'scratch' };
}

/** Files the agent changed in the worktree (staged, unstaged and untracked). */
export async function changedFiles(dir: string): Promise<string[]> {
  const res = await git(['status', '--porcelain'], dir);
  if (res.code !== 0) return [];
  return res.stdout
    .split(/\r?\n/)
    .filter(Boolean)
    .map((l) => l.slice(3).trim().replace(/^"|"$/g, ''));
}

export async function removeWorktree(repoPath: string | undefined, dir: string): Promise<void> {
  if (repoPath && (await isRepo(repoPath))) await git(['worktree', 'remove', '--force', dir], repoPath);
  else fs.rmSync(dir, { recursive: true, force: true });
}
