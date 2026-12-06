import { randomBytes } from 'node:crypto';
import {
  INITIAL_BLUEPRINTS,
  INITIAL_CANVAS_BOARDS,
  INITIAL_CANVAS_EDGES,
  INITIAL_CANVAS_MESSAGES,
  INITIAL_CANVAS_NODES,
  INITIAL_CONNECTORS,
  INITIAL_CONTEXT_DOCS,
  INITIAL_DRIVE_FILES,
  INITIAL_FEEDBACK,
  INITIAL_PROJECTS,
  INITIAL_TASKS,
  INITIAL_THEMES,
  INITIAL_THREADS,
  MEMBERS,
} from '../../src/data/mockData';
import type { CollectionMap, CollectionName } from '../../src/types/strata';
import { members, apiKeys, projects } from './schema';
import { upsert, type Store } from './store';

const SEED: { [K in CollectionName]: CollectionMap[K][] } = {
  projects: INITIAL_PROJECTS,
  boards: INITIAL_CANVAS_BOARDS,
  nodes: INITIAL_CANVAS_NODES,
  edges: INITIAL_CANVAS_EDGES,
  roomMessages: INITIAL_CANVAS_MESSAGES,
  files: INITIAL_DRIVE_FILES,
  connectors: INITIAL_CONNECTORS.map((c) => ({ ...c, kind: c.category === 'MCP' ? 'mcp' : c.category === 'Bridge' ? 'composio' : 'native' })),
  threads: INITIAL_THREADS,
  channels: [],
  contextDocs: INITIAL_CONTEXT_DOCS,
  blueprints: INITIAL_BLUEPRINTS,
  tasks: INITIAL_TASKS,
  feedback: INITIAL_FEEDBACK,
  themes: INITIAL_THEMES,
  inbox: [],
};

/** Collections whose new items sort first; seed them in reverse so the original order holds. */
const PREPEND = new Set<CollectionName>(['files', 'threads', 'tasks', 'feedback']);

/** Older workspaces named the sample canvas like a real project. It is an example to explore. */
export async function upgradeSample(store: Store): Promise<void> {
  const sample = await store.get('projects', 'new-project');
  if (sample && sample.name === 'Untitled studio project') await store.apply([upsert('projects', { ...sample, name: 'Example canvas' })]);
}

export async function seedIfEmpty(store: Store): Promise<boolean> {
  const existing = await store.db.select({ id: projects.id }).from(projects).limit(1);
  if (existing.length) {
    await upgradeSample(store);
    return false;
  }
  await seed(store);
  return true;
}

export async function seed(store: Store): Promise<void> {
  for (const m of Object.values(MEMBERS)) {
    await store.db.insert(members).values(m).onConflictDoNothing();
  }
  for (const [name, items] of Object.entries(SEED) as [CollectionName, { id: string }[]][]) {
    const ordered = PREPEND.has(name) ? [...items].reverse() : items;
    for (const item of ordered) await store.save(name, item);
  }
  for (const p of INITIAL_PROJECTS) {
    await store.db
      .insert(apiKeys)
      .values({
        id: `key-${p.id}`,
        projectId: p.id,
        label: 'Default reporting key',
        key: `strata_${randomBytes(18).toString('hex')}`,
        createdAt: new Date().toISOString(),
      })
      .onConflictDoNothing();
  }
}
