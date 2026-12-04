# TASKS.md - Autonomous Overnight Plan for Strata

STRICT EXECUTION ORDER:
1. **Phase 0 (Pre-Flight Check):** Run BEFORE unattended overnight execution. Audit the local machine and report every manual prerequisite upfront. Wait for user confirmation before starting Phase 1.
2. **Phase 1 (Milestones 1 to 6):** Build, test and verify the Strata OSS application to 100% completion. Do NOT scaffold, install or write any launch video code until Phase 1 passes `npm run typecheck`, `npm test` and `npm run build`.
3. **Phase 2 (Milestone 7):** Build and render the Strata launch ad video per `LAUNCH_VIDEO.md`, using the finished app's real CSS tokens, logo SVG and UI copy, with a mandatory key-frame visual QA loop.

---

## Phase 0 - Pre-Flight Environment Audit (Run First & Report to User)
- [ ] Check installed versions & PATH availability: `node`, `npm`/`npm.cmd`, `git`, `python`, `ffmpeg`, `ffprobe`, Chromium/Playwright or Chrome binary, `claude` CLI, `codex` CLI.
- [ ] Check Windows PowerShell execution policy & tool permissions needed for unattended runs.
- [ ] Check optional prerequisites: `launch-video/assets/music.mp3` (royalty-free track if desired), OAuth client IDs or `.env` keys if testing live connectors.
- [ ] Present one crisp Pre-Flight Checklist to the user listing anything missing or requiring approval, and wait for their go-ahead before entering Phase 1.

---

## Phase 1 - Core Strata Application

## Milestone 1 - Database, OAuth Onboarding & Server Bootstrap
- [ ] Install backend packages: `hono`, `@hono/node-server`, `ws`, `drizzle-orm`, `@libsql/client`, `zod`, `tsx`, `vitest`, `concurrently`.
- [ ] Implement `server/auth/oauth.ts` supporting local CLI session detection (`claude`, `codex`) + API key fallback, and OAuth for Gemini/Google, GitHub and Microsoft/SharePoint (persisting onboarding completion state).
- [ ] Implement `server/db/schema.ts` and `server/db/client.ts` (SQLite via `@libsql/client` at `file:./data/strata.db`) for `projects` (with `cloudMirror` config), `members`, `canvas_boards`, `canvas_nodes` (supporting `note`, `wireframe`, `visual`, `file` + generated asset paths), `canvas_edges`, `canvas_comments`, `canvas_room_messages`, `drive_files`, `connectors`, `agent_threads`, `chat_messages`, `context_docs`, `blueprints`, `doc_suggestions`, `doc_comments`, `tasks` (with `dueDate`, `assigneeId`, `checklist` items and `comments`), `feedback_items`, `feedback_themes` and `api_keys`.
- [ ] Implement `server/db/seed.ts` and wire `npm run dev` (Vite + Hono concurrently with `/api`, `/ws` and `/v2` proxy).

## Milestone 2 - Live Synced Canvas, Multi-Media Drafts & 3-Step Finalize
- [ ] Implement `server/routes/canvas.ts` + WebSocket room broadcast (`/ws/canvas/:projectId/:boardId`) supporting multiple boards per project (initial concept + post-build feature canvases).
- [ ] Implement `POST /api/projects/:id/canvas/generate` supporting `note`, `wireframe` (HTML), `visual` (SVG/image), and `file` (`pdf`, `txt`, `md`, `csv`, `html`) artifacts saved to disk with preview metadata and one-click promotion into `Files`.
- [ ] Implement 3-step Frontier Model Finalize endpoints (`/clarify`, `/brief`, `/forge`), handling both greenfield projects and post-build feature expansions (appending `Feature Context` and milestone `Tasks` without overwriting existing work).
- [ ] Write Vitest tests for live canvas generation and both initial + feature-expansion finalize flows.

## Milestone 3 - In-App Agent Runner Bridge, Floorplan Ask & Quota Handoff
- [ ] Implement `server/runners/worktrees.ts` and `server/runners/orchestrator.ts` streaming Claude, Codex, Gemini and Fable directly inside Strata (with graceful local fallback when CLI/keys are absent).
- [ ] Implement `server/routes/threads.ts` (chat streaming, Task dispatch, inline question resolution -> Context suggestion + unblock Task, and one-click quota runner handoff).
- [ ] Wire `Blueprints` Floorplan fast Ask bar and `#ask=host` selection events into live project Agent threads.

## Milestone 4 - Files Tab, Two-Way Google Drive / SharePoint Mirror & Connectors
- [ ] Implement `server/routes/files.ts` with local file/folder storage (`./data/files/:projectId`), multipart drag-and-drop uploads, folder moves and file previews.
- [ ] Implement `server/integrations/gdrive.ts` (Google Drive API v3 two-way delta sync using folder ID extracted from pasted URL) and `server/integrations/sharepoint.ts` (Microsoft Graph DriveItem delta sync), with safe local-only fallback when OAuth credentials are not yet configured.
- [ ] Implement `server/integrations/github.ts` (PR sync + direct merge), `server/integrations/mcpClient.ts` (custom open MCP servers), and optional `server/integrations/composio.ts` bridge.

## Milestone 5 - Existing Project Import & Frontend Live Sync
- [ ] Implement `POST /api/projects/import` combining `vendor/floorplan/scripts/scan.mjs` + `build.mjs` + `serve.mjs --export` with structured parsing of migrated Claude/Codex chat context bundles into `Context`, `Tasks` and `Agents`.
- [ ] Connect all `src/` views (`Canvas`, `Agents`, `Context`, `Blueprints`, `Tasks`, `Files`, `Feedback`, `Connectors`, `ImportProjectModal`) to the live backend API and WebSocket sync while keeping the exact minimal dark/light graphite UI intact.

## Milestone 6 - Docker, FOSS Docs & Phase 1 Gate
- [ ] Add `.env.example` (documenting optional `GITHUB_TOKEN`, `GOOGLE_CLIENT_ID/SECRET`, `MICROSOFT_CLIENT_ID/SECRET`, `COMPOSIO_API_KEY`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`), `Dockerfile` and `docker-compose.yml`.
- [ ] Run `npm run typecheck`, `npm test` and `npm run build` and verify zero errors. Commit completed Phase 1 app before starting Phase 2.

---

## Phase 2 - Launch Ad Video (Start ONLY After Phase 1 Gate Passes)

## Milestone 7 - Programmatic UI Launch Film (`LAUNCH_VIDEO.md`)
- [ ] Install HyperFrames (`heygen-com/hyperframes`) and clone `tugrawork-creator/saas-motion-kit` into `launch-video/`.
- [ ] Extract Strata's real CSS tokens from `src/index.css`, the Strata layered purple SVG logo mark, and real UI copy from the finished app into crisp HTML/CSS/GSAP motion scenes following `LAUNCH_VIDEO.md`.
- [ ] Render at 4K (`3840x2160`) and downscale to 1080p (`1920x1080`, H.264, `yuv420p`) into `launch-video/out/strata-launch-1080p.mp4`.
- [ ] Run mandatory frame-audit QA loop: extract key frames with FFmpeg into `launch-video/out/audit-frames/`, visually inspect every frame for alignment, legibility, clipping and pacing, fix any flaws, and re-render until clean.
