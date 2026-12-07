import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PLAN_SCRIPT = path.join(ROOT, 'vendor/floorplan/skills/floorplan/scripts/plan.mjs');
const BUILD_SCRIPT = path.join(ROOT, 'vendor/floorplan/skills/floorplan/scripts/build.mjs');

function compileFloorplan(slug, planData, archData) {
  const workDir = path.join(ROOT, '.floorplan-build', slug);
  const fpDir = path.join(workDir, 'floorplan');
  fs.mkdirSync(fpDir, { recursive: true });
  fs.writeFileSync(path.join(fpDir, 'plan.json'), JSON.stringify(planData, null, 2));
  fs.writeFileSync(path.join(fpDir, 'architecture.json'), JSON.stringify(archData, null, 2));

  execFileSync(process.execPath, [PLAN_SCRIPT, workDir], { stdio: 'inherit' });
  execFileSync(process.execPath, [BUILD_SCRIPT, workDir, '--unattended'], { stdio: 'inherit' });

  const destDir = path.join(ROOT, 'public/floorplan', slug);
  fs.mkdirSync(destDir, { recursive: true });
  const destFile = path.join(destDir, 'index.html');
  execFileSync(
    process.execPath,
    [path.join(fpDir, 'serve.mjs'), '--export', destFile, '--include', 'flows,notes,recent,health'],
    { stdio: 'inherit' }
  );
  console.log(`Built embeddable public/floorplan/${slug}/index.html`);
}

// 1. Teenyverse interactive Floorplan
compileFloorplan(
  'teenyverse',
  {
    $schema: 'floorplan/plan@1',
    source: 'Requirements / Teenyverse',
    stack: ['React spectator web client', 'Python FastAPI simulation server', 'Async NPC worker pool', 'Postgres state store'],
    assumptions: [
      'Each git worktree runs against an isolated test schema so parallel agents never collide.',
      'All model calls route through semantic tier aliases in config/models.ts.'
    ],
    questions: [
      {
        question: 'Should basic strikes stop at 1 HP and stun, or eliminate characters at 0 HP?',
        about: ['engine/combat/resolver.py', 'POST /api/ticks/action']
      }
    ],
    files: [
      {
        path: 'web/src/WorldCanvas.tsx',
        name: 'Live world view',
        description: 'Draws the map, characters and live speech bubbles every tick.',
        screen: '/',
        uses: ['web/src/EventFeed.tsx', 'web/src/lib/socket.ts'],
        calls: ['GET /api/world/state']
      },
      {
        path: 'web/src/EventFeed.tsx',
        name: 'Story feed',
        description: 'Streams readable character events and lets spectators filter by character.',
        uses: ['web/src/lib/socket.ts']
      },
      {
        path: 'web/src/lib/socket.ts',
        name: 'Live stream client',
        description: 'Subscribes to tick delta frames from the server.'
      },
      {
        path: 'engine/api/routes.py',
        name: 'Simulation endpoints',
        description: 'Serves world state, accepts turn actions and triggers snapshots.',
        uses: ['engine/tick_loop.py', 'engine/combat/resolver.py', 'engine/db/snapshots.py']
      },
      {
        path: 'engine/tick_loop.py',
        name: 'Tick engine',
        description: 'Advances the world clock deterministically and broadcasts state deltas.',
        uses: ['workers/npc_pool.py', 'engine/combat/resolver.py', 'engine/db/snapshots.py']
      },
      {
        path: 'engine/combat/resolver.py',
        name: 'Combat resolver',
        description: 'Calculates strike damage, status timers and turn outcomes.',
        data: ['postgres']
      },
      {
        path: 'workers/npc_pool.py',
        name: 'NPC decision workers',
        description: 'Generates character intentions asynchronously before each tick closes.',
        uses: ['config/models.ts'],
        services: ['llm_gateway']
      },
      {
        path: 'config/models.ts',
        name: 'Model tier aliases',
        description: 'Maps fast-tier and reasoning-tier aliases to active model providers.'
      },
      {
        path: 'engine/db/snapshots.py',
        name: 'Snapshot storage',
        description: 'Writes verified 10-tick world checkpoints and restores cold starts.',
        data: ['postgres']
      }
    ],
    endpoints: [
      {
        method: 'GET',
        path: '/api/world/state',
        file: 'engine/api/routes.py',
        name: 'Read world state',
        description: 'Returns latest verified snapshot and active characters.',
        access: 'public'
      },
      {
        method: 'POST',
        path: '/api/ticks/action',
        file: 'engine/api/routes.py',
        name: 'Submit turn action',
        description: 'Validates and queues a character strike, trade or dialogue action.',
        access: 'signed-in'
      },
      {
        method: 'POST',
        path: '/api/snapshots/checkpoint',
        file: 'engine/api/routes.py',
        name: 'Write world snapshot',
        description: 'Persists an atomic 10-tick checkpoint with checksum.',
        access: 'signed-in'
      }
    ]
  },
  {
    $schema: 'floorplan/architecture@1',
    project: {
      name: 'Teenyverse',
      summary: 'Persistent multi-agent micro-world with deterministic ticks, NPC workers and live spectator view.'
    },
    nodes: [
      { id: 'client', label: 'Spectator client', kind: 'ui', summary: 'Live map and character event feed in the browser.', paths: ['web/**'] },
      { id: 'sim', label: 'Simulation server', kind: 'service', summary: 'Runs the deterministic tick clock, combat rules and web requests.', paths: ['engine/**'] },
      { id: 'sim.api', parent: 'sim', label: 'Web & stream routes', kind: 'feature', summary: 'Serves world state and accepts queued turn intents.', paths: ['engine/api/**'] },
      { id: 'sim.core', parent: 'sim', label: 'Tick & combat core', kind: 'feature', summary: 'Deterministic clock and strike resolver.', paths: ['engine/tick_loop.py', 'engine/combat/**'] },
      { id: 'sim.store', parent: 'sim', label: 'Snapshot persistence', kind: 'data', summary: 'Atomic 10-tick world checkpoints.', paths: ['engine/db/**'] },
      { id: 'workers', label: 'NPC worker pool', kind: 'worker', summary: 'Async character reasoning using semantic model aliases.', paths: ['workers/**', 'config/**'] },
      { id: 'postgres', label: 'Postgres', kind: 'external', summary: 'Stores world snapshots and isolated per-worktree test databases.' },
      { id: 'llm_gateway', label: 'Model gateway', kind: 'external', summary: 'Routes fast-tier and reasoning-tier requests to Claude, GPT and Gemini.' }
    ],
    edges: [],
    flows: [
      {
        id: 'combat-tick',
        title: 'Resolving a combat tick',
        steps: [
          { node: 'workers/npc_pool.py', note: 'NPC worker proposes a strike action' },
          { node: 'engine/api/routes.py', note: 'Action enters the current tick queue' },
          { node: 'engine/combat/resolver.py', note: 'Combat resolver computes damage and stun state' },
          { node: 'engine/db/snapshots.py', note: 'Every 10th tick writes an atomic snapshot to Postgres' },
          { node: 'web/src/WorldCanvas.tsx', note: 'Spectator client renders the updated world frame' }
        ]
      }
    ],
    tour: [
      { node: 'client', title: 'Spectator client', note: 'Watches the world live and filters stories by character.' },
      { node: 'sim', title: 'Simulation server', note: 'Runs the deterministic tick loop, combat rules and snapshots.' },
      { node: 'workers', title: 'NPC worker pool', note: 'Calls models through clean aliases so provider deprecations never break code.' }
    ]
  }
);

// 2. Forged New Project Floorplan (used when completing the Onboarding Canvas demo)
compileFloorplan(
  'canvas-forge',
  {
    $schema: 'floorplan/plan@1',
    source: 'Collaborative Canvas',
    stack: ['React collaborative web app', 'Local-first sync server', 'Background agent runner', 'SQLite database'],
    assumptions: ['Designed together on the Strata Canvas and forged into milestones.'],
    questions: [],
    files: [
      {
        path: 'app/src/Board.tsx',
        name: 'Shared workspace',
        description: 'Main interactive surface forged from the team canvas.',
        screen: '/',
        calls: ['GET /api/items', 'POST /api/items']
      },
      {
        path: 'server/routes/items.ts',
        name: 'Workspace API',
        description: 'Reads and updates shared items and broadcasts live updates.',
        uses: ['server/db/store.ts', 'server/runner/dispatch.ts']
      },
      {
        path: 'server/runner/dispatch.ts',
        name: 'Agent task runner',
        description: 'Executes background agent work orders and streams progress.',
        services: ['models']
      },
      {
        path: 'server/db/store.ts',
        name: 'Local SQLite store',
        description: 'Persists items, milestones and conversation history.',
        data: ['sqlite']
      }
    ],
    endpoints: [
      { method: 'GET', path: '/api/items', file: 'server/routes/items.ts', name: 'List items', description: 'Loads workspace state.', access: 'signed-in' },
      { method: 'POST', path: '/api/items', file: 'server/routes/items.ts', name: 'Create item', description: 'Saves a new item and notifies teammates.', access: 'signed-in' }
    ]
  },
  {
    $schema: 'floorplan/architecture@1',
    project: {
      name: 'Forged Blueprint',
      summary: 'System architecture generated automatically from your collaborative Canvas.'
    },
    nodes: [
      { id: 'ui', label: 'Web app', kind: 'ui', summary: 'Interactive interface for teammates.', paths: ['app/**'] },
      { id: 'api', label: 'Sync server', kind: 'service', summary: 'Web routes, live sync and agent dispatcher.', paths: ['server/**'] },
      { id: 'sqlite', label: 'SQLite', kind: 'external', summary: 'Zero-setup local database.' },
      { id: 'models', label: 'Model providers', kind: 'external', summary: 'Claude, Codex and Gemini.' }
    ],
    edges: [],
    flows: [
      {
        id: 'main-flow',
        title: 'Creating and running a task',
        steps: [
          { node: 'app/src/Board.tsx', note: 'Teammate creates or updates an item' },
          { node: 'server/routes/items.ts', note: 'Server validates and persists state' },
          { node: 'server/runner/dispatch.ts', note: 'Background runner dispatches the assigned agent' }
        ]
      }
    ],
    tour: [
      { node: 'ui', title: 'Web app', note: 'Built from the UI ideas on your canvas.' },
      { node: 'api', title: 'Sync server', note: 'Coordinates live state and agent runs.' }
    ]
  }
);
