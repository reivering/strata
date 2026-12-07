/*
 * Wraps the vendored MIT Floorplan compiler (vendor/floorplan, Hayden Smith):
 *   plan.mjs   turns a planned plan.json into a scan (greenfield projects from Canvas)
 *   scan.mjs   scans an existing repository (Import existing project)
 *   build.mjs  draws the map from scan + architecture.json
 *   serve.mjs --export  writes one self-contained embeddable index.html
 */
import fs from 'node:fs';
import path from 'node:path';
import { run, slugify } from '../util';

export const FLOORPLAN_SKILL = 'vendor/floorplan/skills/floorplan';

export interface PlanFile {
  path: string;
  name: string;
  description: string;
  screen?: string;
  uses?: string[];
  calls?: string[];
  services?: string[];
  data?: string[];
}

export interface ArchNode {
  id: string;
  label: string;
  kind: 'ui' | 'service' | 'worker' | 'library' | 'feature' | 'data' | 'config' | 'test' | 'script' | 'infra' | 'external';
  summary?: string;
  paths?: string[];
  parent?: string;
}

export interface Architecture {
  $schema: 'floorplan/architecture@1';
  project: { name: string; summary: string };
  nodes: ArchNode[];
  edges: unknown[];
  flows?: { id: string; title: string; steps: { node: string; note: string }[] }[];
  tour?: { node: string; title: string; note: string }[];
}

export interface CompileResult {
  ok: boolean;
  slug: string;
  htmlPath?: string;
  url?: string;
  note?: string;
  log: string[];
  error?: string;
}

const node = (root: string, script: string, args: string[], cwd?: string) =>
  run(process.execPath, [path.join(root, FLOORPLAN_SKILL, 'scripts', script), ...args], {
    cwd,
    timeoutMs: 5 * 60_000,
    env: { ...process.env, FLOORPLAN_UNATTENDED: '1' },
  });

async function exportHtml(
  workDir: string,
  outDir: string,
  slug: string,
  log: string[],
  includeHealth = true
): Promise<CompileResult> {
  const serve = path.join(workDir, 'floorplan', 'serve.mjs');
  if (!fs.existsSync(serve)) return { ok: false, slug, log, error: 'Floorplan build did not produce serve.mjs' };
  const dest = path.join(outDir, slug);
  fs.mkdirSync(dest, { recursive: true });
  const htmlPath = path.join(dest, 'index.html');
  const includes = includeHealth ? 'flows,notes,recent,health' : 'flows,notes,recent';
  const res = await run(process.execPath, [serve, '--export', htmlPath, '--include', includes], {
    cwd: workDir,
    timeoutMs: 5 * 60_000,
  });
  log.push(`export: exit ${res.code}`);
  if (res.code !== 0 || !fs.existsSync(htmlPath)) return { ok: false, slug, log, error: res.stderr.trim().slice(0, 400) || 'export failed' };
  return { ok: true, slug, htmlPath, url: `/floorplans/${slug}/index.html`, log };
}

/** Compile a planned (greenfield) Floorplan from plan.json + architecture.json. */
export async function compilePlan(opts: {
  root: string;
  dataDir: string;
  slug: string;
  plan: Record<string, unknown>;
  architecture: Architecture;
}): Promise<CompileResult> {
  const slug = slugify(opts.slug, 60);
  const workDir = path.join(opts.dataDir, 'floorplan-work', slug);
  const fpDir = path.join(workDir, 'floorplan');
  fs.rmSync(workDir, { recursive: true, force: true });
  fs.mkdirSync(fpDir, { recursive: true });
  fs.writeFileSync(path.join(fpDir, 'plan.json'), JSON.stringify(opts.plan, null, 2));
  fs.writeFileSync(path.join(fpDir, 'architecture.json'), JSON.stringify(opts.architecture, null, 2));
  const log: string[] = [];
  const plan = await node(opts.root, 'plan.mjs', [workDir], workDir);
  log.push(`plan: exit ${plan.code}`);
  if (plan.code !== 0) return { ok: false, slug, log, error: (plan.stderr || plan.stdout).trim().slice(0, 400) };
  const build = await node(opts.root, 'build.mjs', [workDir, '--unattended'], workDir);
  log.push(`build: exit ${build.code}`);
  if (build.code !== 0) return { ok: false, slug, log, error: (build.stderr || build.stdout).trim().slice(0, 400) };
  return exportHtml(workDir, path.join(opts.dataDir, 'floorplans'), slug, log);
}

interface ScanSummary {
  files: string[];
  repos: number;
  routesCount: number;
}

/** Scan an existing repository with scan.mjs and return the file list and detected route count. */
export async function scanRepo(root: string, repoPath: string, log: string[]): Promise<ScanSummary> {
  const res = await node(root, 'scan.mjs', [repoPath, '--json', '--unattended'], repoPath);
  log.push(`scan: exit ${res.code}`);
  if (res.code !== 0) throw new Error(`Floorplan scan failed: ${(res.stderr || res.stdout).trim().slice(0, 300)}`);
  const scanFile = path.join(repoPath, 'floorplan', '.cache', 'scan.json');
  const scan = JSON.parse(fs.readFileSync(scanFile, 'utf8')) as { files?: { path: string }[]; repos?: unknown[]; routes?: unknown[] };
  return {
    files: (scan.files ?? []).map((f) => f.path),
    repos: scan.repos?.length ?? 1,
    routesCount: Array.isArray(scan.routes) ? scan.routes.length : 0,
  };
}

const KIND_HINTS: [RegExp, ArchNode['kind'], string][] = [
  [/^(web|client|frontend|ui|pages|components|views)$/i, 'ui', 'User interface code.'],
  [/^(public|static|www)$/i, 'ui', 'Browser UI and static web assets.'],
  [/^(server|api|backend|services?)$/i, 'service', 'Server routes and business logic.'],
  [/^(workers?|jobs|queue)$/i, 'worker', 'Background work.'],
  [/^(lib|libs|packages|shared|common|utils?)$/i, 'library', 'Shared code used across the project.'],
  [/^(db|data|migrations|prisma|schema)$/i, 'data', 'Database schema and data access.'],
  [/^(tests?|__tests__|spec|e2e)$/i, 'test', 'Automated tests.'],
  [/^(scripts?|bin|tools)$/i, 'script', 'Developer scripts and tooling.'],
  [/^(infra|deploy|docker|\.github|ops|terraform)$/i, 'infra', 'Build, deploy and CI configuration.'],
  [/^(config|configs|settings)$/i, 'config', 'Configuration.'],
  [/^(docs?|documentation)$/i, 'config', 'Project documentation.'],
];

const UI_FILE_RE = /\.(tsx|jsx|vue|svelte|html|htm|css|scss|less)$/i;
const UI_SUBDIR_RE = /(^|\/)(components|pages|views|styles|layouts)\//i;
const SERVER_FILE_RE = /(^|\/)(server|api|routes?|router|db|database|auth|middleware|controllers?|handlers?)\.[cm]?[jt]s$/i;
const SERVER_CODE_RE = /\b(createServer|node:http|node:https|from\s+['"](?:express|hono|fastify|koa|http|https)['"]|require\(['"](?:express|fastify|koa|http|https)['"]\)|Bun\.serve|Deno\.serve)\b/;

function sampleFileHasServerCode(repoPath: string | undefined, relFiles: string[]): boolean {
  if (!repoPath) return false;
  const codeFiles = relFiles.filter((f) => /\.[cm]?[jt]s$/i.test(f)).slice(0, 12);
  for (const rel of codeFiles) {
    try {
      const full = path.join(repoPath, rel);
      const raw = fs.readFileSync(full, 'utf8').slice(0, 8192);
      if (SERVER_CODE_RE.test(raw)) return true;
    } catch {
      /* ignore unreadable files */
    }
  }
  return false;
}

function classifyFolder(dir: string, dirFiles: string[], repoPath?: string): { kind: ArchNode['kind']; summary: string } {
  const lower = dir.toLowerCase();
  if (lower === 'src' || lower === 'app') {
    const hasUiFiles = dirFiles.some((f) => UI_FILE_RE.test(f) || UI_SUBDIR_RE.test(f));
    const hasServerFiles = dirFiles.some((f) => SERVER_FILE_RE.test(f)) || sampleFileHasServerCode(repoPath, dirFiles);
    if (hasServerFiles && !hasUiFiles) {
      return { kind: 'service', summary: 'Server application and data access.' };
    }
    if (hasUiFiles && !hasServerFiles) {
      return { kind: 'ui', summary: 'User interface code.' };
    }
    return { kind: 'feature', summary: `Application source code under ${dir}/.` };
  }
  if (/^(public|static|www)$/i.test(lower)) {
    const hasWebAssets = dirFiles.some((f) => /\.(html|htm|css|js|mjs|ts|tsx)$/i.test(f));
    if (hasWebAssets) return { kind: 'ui', summary: 'Browser UI and static web assets.' };
  }
  const hint = KIND_HINTS.find(([re]) => re.test(dir));
  if (hint) return { kind: hint[1], summary: hint[2] };
  return { kind: 'feature', summary: `Code under ${dir}/.` };
}

/**
 * Without a model in the loop, group files by top-level folder into a first architecture.json.
 * Inspects actual files in folders like src/ and public/ so backend code is not mislabeled as UI.
 */
export function heuristicArchitecture(name: string, summary: string, files: string[], repoPath?: string): Architecture {
  const byDir = new Map<string, string[]>();
  const rootFiles: string[] = [];
  for (const f of files) {
    const parts = f.split('/');
    if (parts.length === 1) rootFiles.push(f);
    else {
      const list = byDir.get(parts[0]) ?? [];
      list.push(f);
      byDir.set(parts[0], list);
    }
  }
  const nodes: ArchNode[] = [...byDir.entries()]
    .sort((a, b) => b[1].length - a[1].length)
    .slice(0, 14)
    .map(([dir, dirFiles]) => {
      const { kind, summary: folderSummary } = classifyFolder(dir, dirFiles, repoPath);
      const label = dir.replace(/^[._]+/, '').replace(/[-_]+/g, ' ');
      return {
        id: slugify(dir, 30) || `dir-${dir.length}`,
        label: label.charAt(0).toUpperCase() + label.slice(1),
        kind,
        summary: folderSummary,
        paths: [`${dir}/**`],
      };
    });
  const claimed = new Set(nodes.map((n) => n.paths![0].split('/')[0]));
  const leftovers = [...byDir.keys()].filter((d) => !claimed.has(d));
  nodes.push({
    id: 'project-root',
    label: 'Project setup',
    kind: 'config',
    summary: 'Root configuration, manifests and smaller folders.',
    paths: ['*', ...leftovers.map((d) => `${d}/**`)],
  });
  return { $schema: 'floorplan/architecture@1', project: { name, summary: summary || `${name} codebase map.` }, nodes, edges: [] };
}

/** Compile a Floorplan for an existing repository without leaving generated files behind in the user's repo. */
export async function compileRepo(opts: { root: string; dataDir: string; slug: string; repoPath: string; name: string; summary: string }): Promise<CompileResult & { files: string[] }> {
  const log: string[] = [];
  const slug = slugify(opts.slug, 60);
  const fpDir = path.join(opts.repoPath, 'floorplan');
  const hadFloorplanDir = fs.existsSync(fpDir);
  try {
    const scan = await scanRepo(opts.root, opts.repoPath, log);
    const archFile = path.join(fpDir, 'architecture.json');
    const arch = heuristicArchitecture(opts.name, opts.summary, scan.files, opts.repoPath);
    if (!fs.existsSync(archFile)) {
      fs.writeFileSync(archFile, JSON.stringify(arch, null, 2));
    }
    const build = await node(opts.root, 'build.mjs', [opts.repoPath, '--unattended'], opts.repoPath);
    log.push(`build: exit ${build.code}`);
    if (build.code !== 0) return { ok: false, slug, log, error: (build.stderr || build.stdout).trim().slice(0, 400), files: scan.files };

    const hasServerCode = arch.nodes.some((n) => n.kind === 'service') || sampleFileHasServerCode(opts.repoPath, scan.files);
    const undetectedRoutes = scan.routesCount === 0 && hasServerCode;
    const res = await exportHtml(opts.repoPath, path.join(opts.dataDir, 'floorplans'), slug, log, !undetectedRoutes);
    const note = undetectedRoutes
      ? 'Route scanner did not detect framework routes (for example, raw node:http handlers). Module structure is mapped from repository files.'
      : undefined;
    return { ...res, ...(note ? { note } : {}), files: scan.files };
  } catch (e) {
    return { ok: false, slug, log, error: (e as Error).message, files: [] };
  } finally {
    // Keep the user's local repository completely clean when Strata created the temporary floorplan/ directory.
    if (!hadFloorplanDir) {
      try {
        fs.rmSync(fpDir, { recursive: true, force: true });
      } catch {
        /* ignore cleanup errors */
      }
    }
  }
}
