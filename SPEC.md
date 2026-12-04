# Strata Product & Technical Specification

License: MIT

Strata is an open-source workspace where teams design software visually together with AI on a live synced canvas, manage mirrored cloud files, and run coding agents directly inside one shared interface.

---

## 1. Core Experience & Modules

### 1.0 First-Launch Guided Onboarding & One-Click OAuth
- First launch opens a calm 3-step setup wizard (`Setup guide` in the sidebar to revisit anytime):
  1. **Connect AI accounts**: Automatically detects signed-in local `claude` and `codex` CLI sessions (with API key fallback), and uses Google OAuth for **Gemini**.
  2. **Connect workspace tools (Optional)**: One-click **GitHub** OAuth and **Google Drive / SharePoint** folder mirror setup.
  3. **Start path + interactive walkthrough**: Choose **Design a new project on Canvas**, **Import an existing repo & Claude/Codex chat**, or **Explore sample workspace**, with a dismissible step-by-step guide strip across modules.

### 1.1 Canvas (Live Multiplayer Ideation, Multi-Media Drafts & Post-Build Feature Canvases)
- New projects open onto a live-synced infinite Obsidian-style dot-grid Canvas (click and drag the background to pan freely, scroll or use controls to zoom, drag and connect cards in space) shared across teammates in real time (WebSockets / Yjs or server broadcast).
- Teammates drop notes, drag to arrange, link related ideas, vote and leave feedback on each other's cards, and bounce ideas around in the side-by-side **Room chat** with teammates and AI together.
- **Any media the model can produce**: From the bottom bar (or `@ai` in Room chat), pick any model (`Claude Opus 4.6`, `Gemini 4`, `Codex`, `Fable`) to generate **Notes**, **HTML Wireframes**, **Concept Visuals / Images**, or **Files (`PDF`, `TXT`, `MD`, `CSV`, `HTML`, etc.)**. Generated files preview directly on the canvas and can be saved straight into the **Files** tab (and mirrored to cloud storage).
- **Designing new sections on an existing build**: Projects support multiple canvases (`Initial concept` plus `+ New feature canvas`). A new feature canvas reads the existing repo's `Context`, `Blueprints` and `Files` automatically; finalizing it appends a new `Feature Context` doc and new milestone `Tasks` without overwriting shipped work.
- **3-Step Frontier Model Finalize Flow**:
  1. **Clarifying questions**: Chosen frontier model reads every canvas card, generated file and Room chat message, then asks targeted clarifying questions.
  2. **Project brief & confirmation**: Synthesizes a clear plain-English brief (or feature delta brief) and asks for explicit confirmation.
  3. **Milestones for Tasks**: Generates `Context` documents, compiles an interactive `Floorplan` Blueprint (`vendor/floorplan`), and populates milestone-grouped `Tasks`.

### 1.2 Agents (Direct In-App Chat & Task Dispatcher)
- Users talk to and dispatch **Claude**, **Codex**, **Gemini** and **Fable** directly inside Strata (in the dedicated `Agents` module and via the `Ask agent` slide-over drawer). Every thread automatically reads live `Context`, `Blueprints`, `Files` and `Tasks`.
- Supports **Dispatch as task** (isolated git worktrees), inline blocking question buttons, and one-click **Quota handoff** (switching a thread and branch from Claude Opus to Codex or Gemini with full context preserved).

### 1.3 Context (Product & Feature Specs)
- Split into `Product Overview` and `Feature Context` with `Tree`, `A-Z` and `Recent` navigation, `Editing / Suggesting / Viewing` modes, tracked inline agent suggestions, passage comments and Markdown export.

### 1.4 Blueprints (Embedded Floorplan + Fast Ask Bar + Mermaid + Documents)
- **Floorplan (Default)**: Integrates [`haydenschmitty/floorplan`](https://github.com/haydenschmitty/floorplan) (MIT, vendored in `vendor/floorplan`). Includes an anchored bottom **Ask bar** right inside Floorplan (wired to Strata's Agent drawer) plus `#ask=host` right-click focus on any node or connection, and dark/light theme sync.
- **Mermaid**: Clean architecture flowchart with toggleable Mermaid source.
- **Documents**: `Containers`, `Components` and `Feature Blueprints` linked to codebase file paths.

### 1.5 Tasks (Trello Board Default + Table + Roadmap)
- Defaults to a Trello-style Kanban **Board** (`Backlog`, `Ready`, `In progress`, `In review`, `Done`) with drag-and-drop and Milestone filtering, plus **Table** and **Roadmap** views.
- Every task supports **due dates**, **assignee selection**, **interactive progress checklists** (with card progress bar), **threaded comments**, agent dispatch, quota runner switching, linked `Context`/`Blueprints` and direct GitHub PR approval & merging.

### 1.6 Files (Google Drive-Style Explorer + Two-Way Cloud Mirror)
- Full drag-and-drop folder/file workspace supporting List and Grid views, desktop drag-and-drop upload, drag-into-folder organization, file preview and **Ask agent about this file**.
- **Two-way Cloud Mirror**: Paste any **Google Drive** folder link (via Drive API v3 + Changes delta sync) or **SharePoint / OneDrive** folder URL (via Microsoft Graph delta API) so files added in Strata update in Drive/SharePoint and vice versa.

### 1.7 Feedback
- Inbox (`FB-N`), quote-backed Themes (`THM-N`), one-click **Create task**, and `POST /v2/reporting-api/feedback` ingest API.

---

## 2. Connectors & Existing Project Migration

### 2.1 Hybrid FOSS Connector Architecture
1. **Built-in Native Adapters (Zero Lock-in)**: First-class local OAuth/token adapters for **GitHub**, **Google Drive**, and **SharePoint / OneDrive**.
2. **Open MCP Connectors (Standard FOSS)**: Add any open-source MCP server (Slack, Discord, Figma, Notion, Postgres, etc.) directly in Connectors settings.
3. **Optional Composio Bridge**: Optional `COMPOSIO_API_KEY` adapter for teams who want 1-click OAuth to 250+ third-party SaaS apps without configuring individual OAuth clients.

### 2.2 Import Existing Project (Repo + Current Chat Context)
- **Step 1 (Codebase)**: Point at a GitHub URL or local folder path; Strata runs `vendor/floorplan/scripts/scan.mjs` + `build.mjs` to map the existing codebase and draft `Context` docs, and links an optional Drive/SharePoint mirror.
- **Step 2 (Chat Context Migration)**: Provides a one-click copyable **Migration Prompt** to paste into an existing Claude, Codex or ChatGPT session. Pasting the returned bundle imports confirmed rulings, open questions, active branches and conventions directly into `Context`, `Tasks` and `Agents`.

---

## 3. Backend & Runtime Architecture

```
strata/
├── src/                      # Minimal React UI (dark default + light mode toggle)
├── vendor/floorplan/         # Vendored MIT haydenschmitty/floorplan compiler & viewer
├── scripts/
│   └── build-floorplans.mjs  # Compiles embeddable Floorplan HTML bundles into public/floorplan/
├── server/
│   ├── index.ts              # Hono HTTP + WebSocket server
│   ├── db/
│   │   ├── schema.ts         # Drizzle ORM (SQLite via @libsql/client writing ./data/strata.db; Postgres optional)
│   │   ├── client.ts         # Auto-migrations on startup (./data/strata.db)
│   │   └── seed.ts           # Sample workspace seed
│   ├── runners/
│   │   ├── orchestrator.ts   # Streams Claude, Codex, Gemini & Fable; handles multi-media artifact generation
│   │   └── worktrees.ts      # Isolated git worktrees per dispatched Task
│   ├── floorplan/
│   │   └── compiler.ts       # Wraps vendor/floorplan plan.mjs / scan.mjs + build.mjs + serve.mjs --export
│   ├── integrations/
│   │   ├── github.ts         # PR sync, CI checks & direct merge
│   │   ├── gdrive.ts         # Google Drive API v3 two-way delta mirror
│   │   ├── sharepoint.ts     # Microsoft Graph DriveItem two-way mirror
│   │   ├── mcpClient.ts      # Connects external open-source MCP servers
│   │   └── composio.ts       # Optional Composio API bridge
│   └── routes/
│       ├── projects.ts       # Projects, Import/Migrate bundle & 3-step Canvas Finalize
│       ├── canvas.ts         # Multi-board live WebSocket sync, media generation & Room chat
│       ├── threads.ts        # In-app Agent chat, streaming, runner handoff & inline questions
│       ├── context.ts        # Context docs, tracked suggestions, comments & export
│       ├── blueprints.ts     # Blueprints, Mermaid & Floorplan compilation
│       ├── tasks.ts          # Tasks CRUD, board ordering, dispatch & PR merge
│       ├── files.ts          # Drag-and-drop file storage, folders & cloud mirror sync triggers
│       └── feedback.ts       # Inbox, Themes & reporting API
├── Dockerfile
├── docker-compose.yml
└── .env.example
```

---

## 4. UI & Design Guardrails (Unslop Standards)

Follow [`heydamir/unslop`](https://github.com/heydamir/unslop) (CC BY 4.0, Damir Sokolovsky):
- Quiet neutral graphite ramp (`#0a0a0b` canvas, `#0e0e10` sidebar, `#141416` surface, `#1b1b1e` elevated), solid `#7c66dc` purple only on the Strata logo mark and small selection indicators, crisp off-white primary buttons in dark mode.
- Zero rainbow pills, zero glows, zero hue gradients, zero emoji, zero em dashes, zero exclamation marks, zero meta commentary.
