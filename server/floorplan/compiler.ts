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
  log: string[];
  error?: string;
}

const node = (root: string, script: string, args: string[], cwd?: string) =>
  run(process.execPath, [path.join(root, FLOORPLAN_SKILL, 'scripts', script), ...args], {
    cwd,
    timeoutMs: 5 * 60_000,
    env: { ...process.env, FLOORPLAN_UNATTENDED: '1' },
  });

async function exportHtml(workDir: string, outDir: string, slug: string, log: string[]): Promise<CompileResult> {
  const serve = path.join(workDir, 'floorplan', 'serve.mjs');
  if (!fs.existsSync(serve)) return { ok: false, slug, log, error: 'Floorplan build did not produce serve.mjs' };
  const dest = path.join(outDir, slug);
  fs.mkdirSync(dest, { recursive: true });
  const htmlPath = path.join(dest, 'index.html');
  const res = await run(process.execPath, [serve, '--export', htmlPath, '--include', 'flows,notes,recent,health'], {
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
}

/** Scan an existing repository with scan.mjs and return the file list it found. */
export async function scanRepo(root: string, repoPath: string, log: string[]): Promise<ScanSummary> {
  const res = await node(root, 'scan.mjs', [repoPath, '--json', '--unattended'], repoPath);
  log.push(`scan: exit ${res.code}`);
  if (res.code !== 0) throw new Error(`Floorplan scan failed: ${(res.stderr || res.stdout).trim().slice(0, 300)}`);
  const scanFile = path.join(repoPath, 'floorplan', '.cache', 'scan.json');
  const scan = JSON.parse(fs.readFileSync(scanFile, 'utf8')) as { files?: { path: string }[]; repos?: unknown[] };
  return { files: (scan.files ?? []).map((f) => f.path), repos: scan.repos?.length ?? 1 };
}

const KIND_HINTS: [RegExp, ArchNode['kind'], string][] = [
  [/^(web|app|client|frontend|ui|src|pages|components)$/i, 'ui', 'User interface code.'],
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

/**
 * Without a model in the loop, group files by top-level folder into a first architecture.json.
 * Teams can refine labels later; every file is claimed so the build passes.
 */
export function heuristicArchitecture(name: string, summary: string, files: string[]): Architecture {
  const counts = new Map<string, number>();
  const rootFiles: string[] = [];
  for (const f of files) {
    const parts = f.split('/');
    if (parts.length === 1) rootFiles.push(f);
    else counts.set(parts[0], (counts.get(parts[0]) ?? 0) + 1);
  }
  const nodes: ArchNode[] = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 14)
    .map(([dir]) => {
      const hint = KIND_HINTS.find(([re]) => re.test(dir));
      const label = dir.replace(/^[._]+/, '').replace(/[-_]+/g, ' ');
      return {
        id: slugify(dir, 30) || `dir-${dir.length}`,
        label: label.charAt(0).toUpperCase() + label.slice(1),
        kind: hint?.[1] ?? 'feature',
        summary: hint?.[2] ?? `Code under ${dir}/.`,
        paths: [`${dir}/**`],
      };
    });
  const claimed = new Set(nodes.map((n) => n.paths![0].split('/')[0]));
  const leftovers = [...counts.keys()].filter((d) => !claimed.has(d));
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
    if (!fs.existsSync(archFile)) {
      fs.writeFileSync(archFile, JSON.stringify(heuristicArchitecture(opts.name, opts.summary, scan.files), null, 2));
    }
    const build = await node(opts.root, 'build.mjs', [opts.repoPath, '--unattended'], opts.repoPath);
    log.push(`build: exit ${build.code}`);
    if (build.code !== 0) return { ok: false, slug, log, error: (build.stderr || build.stdout).trim().slice(0, 400), files: scan.files };
    const res = await exportHtml(opts.repoPath, path.join(opts.dataDir, 'floorplans'), slug, log);
    return { ...res, files: scan.files };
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
