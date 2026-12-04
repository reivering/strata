<div align="center">

<img src="docs/logo.svg" width="64" height="64" alt="Strata logo" />

# Strata

**Design software with your team and your AI on one live canvas, then let coding agents build it.**

Self-hosted. MIT licensed. Runs on the Claude, Codex and Gemini accounts you already pay for.

[![License: MIT](https://img.shields.io/badge/license-MIT-3f3f46?style=flat-square)](./LICENSE)
[![Node 22+](https://img.shields.io/badge/node-22%2B-3f3f46?style=flat-square)](https://nodejs.org)
[![Self-hosted](https://img.shields.io/badge/self--hosted-yes-3f3f46?style=flat-square)](#quickstart)
[![Docker](https://img.shields.io/badge/docker-ready-3f3f46?style=flat-square)](#run-with-docker)

[Quickstart](#quickstart) · [How to use it](#how-to-use-it) · [Modules](#whats-inside) · [Configuration](#configuration) · [FAQ](#faq)

<br />

<img src="docs/demo.gif" alt="Strata demo: live Canvas, Tasks board with agent handoff, end card" width="880" />

<sub>[Watch the full 38 second launch film](launch-video/out/strata-launch-1080p.mp4)</sub>

</div>

---

## Why Strata

Building with AI today means juggling a whiteboard, a chat window, a doc, a Kanban board, a cloud drive and three different coding agents, none of which know about each other.

Strata puts all of it in one workspace that shares a single source of truth:

- **Sketch together.** Teammates and models drop notes, wireframes and files on a live Canvas with presence cursors.
- **Finalize once.** One click turns the Canvas into product docs, an architecture map and a milestone task board.
- **Build with agents.** Dispatch any task to Claude, Codex or Gemini. Each runs in its own git worktree, asks you questions inline and opens a pull request you can merge from the board.
- **Keep files where they live.** Two-way mirror to Google Drive or SharePoint / OneDrive.

No new subscriptions. Strata detects the CLIs you are already signed in to and uses your existing plans.

## Quickstart

You need [Node 22+](https://nodejs.org) and git.

```bash
git clone https://github.com/vapourdeus/strata.git
cd strata
npm install
npm run dev
```

Open **http://localhost:5173**. The first person to open a fresh Strata becomes its owner: enter your name and you are in. Strata starts empty, with no premade projects. Setup then helps you connect your AI accounts and create your first project.

> **Windows:** if PowerShell says "running scripts is disabled on this system", type `npm.cmd` instead of `npm` (for example `npm.cmd install` and `npm.cmd run dev`). It is the same command without the blocked script wrapper.

> **No AI account yet?** Run `STRATA_RUNNERS=local npm run dev` (PowerShell: `$env:STRATA_RUNNERS="local"; npm run dev`). Strata uses a built-in local runner and makes no external calls, which is handy for a first look.

### Run with Docker

```bash
cp .env.example .env   # optional
docker compose up --build
```

Open **http://localhost:8787**. One container serves the API, live sync and the web app. Data lives in the `strata-data` volume.

CLIs on your host are not visible inside the container, so with Docker add API keys to `.env` (see [Configuration](#configuration)).

## How to use it

A first session takes about ten minutes. The app shows the same four steps as a quick guide along the top.

### 1. Connect your AI accounts

<img src="docs/screenshots/setup.png" alt="Setup dialog detecting signed-in Claude and Codex CLIs" width="720" />

On first launch Strata looks for the `claude`, `codex`, `gemini` and `gh` CLIs on your machine. Click **Use CLI session** for each one you are signed in to. No CLI? Paste an API key instead, or skip and use the local runner.

### Invite your team

Open your name at the bottom left, then **People and invites**. Create a link anyone can use until you revoke it, or enter an email address for a single-use invite. The owner can remove people. An email invite opens a ready-to-send draft in your own mail app.

### 2. Shape the idea on Canvas

<img src="docs/screenshots/canvas.png" alt="Canvas with notes, a wireframe and room chat" width="720" />

- Click **Add note** to drop an idea, or type in the prompt bar at the bottom and pick **Note**, **Wireframe**, **Visual** or **File** to have a model draft it for you.
- Drag files (PDF, TXT, MD, CSV, HTML) straight onto the board.
- Open **Room chat** to talk with your team. Type `@ai` to pull a model into the conversation.
- Everyone who opens the same Strata server sees each other's cursors and edits live (see [Can my team use it together?](#faq)).

When the board feels right, click **Finalize design**. A frontier model asks you a few clarifying questions, writes a brief, then generates:

- product docs in **Context**
- an architecture map in **Blueprints**
- milestone tasks in **Tasks**

### 3. Review the architecture

<img src="docs/screenshots/blueprints.png" alt="Blueprints showing a Floorplan system map" width="720" />

**Blueprints** shows an interactive system map built with [Floorplan](https://github.com/haydenschmitty/floorplan). Double-click any box to zoom in, or ask a question in the bar at the bottom (or right-click a box). Answers come from the project agent, which has the full project context.

**Context** holds the written docs. Agents suggest edits as tracked changes you accept or reject, and you can export everything as Markdown.

<img src="docs/screenshots/context.png" alt="Context document with a tracked suggestion" width="720" />

### 4. Dispatch agents from the board

<img src="docs/screenshots/tasks.png" alt="Tasks Kanban board with agent progress on each card" width="720" />

**Tasks** opens on a Kanban board (Table and Roadmap views are one click away). Open a task and assign it to Claude, Codex or Gemini. The agent:

1. gets its own git worktree and branch, so agents never step on each other
2. works through the task and streams progress onto the card
3. opens a pull request, with CI status shown right on the card

When checks pass, merge from the card.

### 5. Chat and switch models

<img src="docs/screenshots/agents.png" alt="Agents thread where Codex asks an inline question" width="720" />

**Agents** is where each task's conversation lives. When an agent hits a decision it asks inline with clickable options, and your answer is written back into Context so every other agent sees it.

If a model is close to its usage limit, Strata warns you and offers **Continue with** another model. The thread, branch and context carry over.

### 6. Files and feedback

<img src="docs/screenshots/files.png" alt="Files explorer mirrored to Google Drive" width="720" />

- **Files** is a drag-and-drop explorer. Click **Link Drive or SharePoint**, paste a folder link and the folder stays in sync both ways.
- **Feedback** collects reports from your users through a simple API (below). Strata groups them into themes and turns any report into a task in one click.

<img src="docs/screenshots/feedback.png" alt="Feedback inbox with reports and a create task button" width="720" />

### Already have a codebase?

Click **Import project** in the top bar and point it at a local folder or a GitHub repository. Strata scans it, builds a Blueprint of the existing system and lets you add features through a new Canvas.

## What's inside

| Module | What it does |
| --- | --- |
| **Canvas** | Live creative space with presence cursors, room chat, notes, and model-generated wireframes, visuals and files. **Finalize design** turns it into a plan. |
| **Agents** | Chat with Claude, Codex, Gemini and Fable. Streaming replies, task dispatch into isolated worktrees, inline questions, one-click model handoff. |
| **Context** | Product overview and feature docs with tracked suggestions, comments and Markdown export. |
| **Blueprints** | Interactive system maps by Floorplan, with the Ask bar wired to the project agent, plus Mermaid diagrams. |
| **Tasks** | Kanban board by default, plus Table and Roadmap. Milestone filters, agent dispatch, pull request status and direct merges. |
| **Files** | Real uploads, previews and two-way mirroring to Google Drive or SharePoint / OneDrive. |
| **Feedback** | Inbox with an authenticated ingest endpoint, themes and one-click task creation. |

## Configuration

Everything is optional. Copy `.env.example` to `.env` and fill in only what you need.

| Variable | What it is for |
| --- | --- |
| `STRATA_RUNNERS` | `auto` (CLI, then API key, then local) or `local` for no external calls |
| `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY` | Used when the matching CLI is not signed in |
| `GITHUB_TOKEN` or `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | Pull requests, CI checks, merges, private repo import. A signed-in `gh` CLI also works. |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Google Drive mirror |
| `MICROSOFT_CLIENT_ID` / `MICROSOFT_CLIENT_SECRET` / `MICROSOFT_TENANT_ID` | SharePoint / OneDrive mirror |
| `COMPOSIO_API_KEY` | Optional Composio bridge for other SaaS tools |
| `STRATA_PUBLIC_URL` | The URL people open Strata at. Used for OAuth callbacks. |
| `DATABASE_URL`, `STRATA_DATA_DIR`, `PORT`, `HOST` | Storage and network. Set `HOST=0.0.0.0` to accept connections from other machines. |

OAuth callback URLs are `<STRATA_PUBLIC_URL>/api/auth/<github|google|microsoft>/callback`.

## Feedback API

Each project has a reporting key under **Feedback**, **Connect**. Send reports from your own app or support tool:

```bash
curl -X POST http://localhost:8787/v2/reporting-api/feedback \
  -H "Authorization: Bearer <reporting key>" \
  -H "Content-Type: application/json" \
  -d '{"reporter": "customer@example.com", "content": "Feedback text in Markdown"}'
```

## FAQ

**Does my code or data leave my machine?**
Only when you ask a model to do something. Prompts go to whichever provider runs that agent (through your own CLI or API key). The database, files and worktrees stay in `./data`. With `STRATA_RUNNERS=local`, nothing leaves at all.

**Do I need to pay for anything?**
No. Strata is free and open source. It uses AI subscriptions or API keys you already have.

**Can my team use it together?**
Yes. Run it on one machine or server with Docker (or `npm run build` then `npm start`), set `HOST=0.0.0.0` and set `STRATA_PUBLIC_URL` to the address your team will open, for example `http://192.168.1.20:8787`. Strata only accepts edits from that address, so it must match. Everyone then sees the same Canvas, cursors and board in real time.

**Something looks broken. How do I start fresh?**
`npm run seed -- --reset` wipes the database. The next visit sets up a new owner.

**I cleared my cookies and lost access.**
There are no passwords, so your browser session is your sign-in. Run `npm run seed -- --invite` on the server to print a one-time invite link.

## Architecture

```
src/       React 19 + Tailwind 4 web app
server/    Hono API on Node, WebSockets for live sync, Drizzle ORM on SQLite / libSQL
  runners/       Claude, Codex and Gemini bridges (CLI first, API fallback) and git worktrees
  canvas/        artifact generation and the finalize flow
  floorplan/     Blueprint compile and repository scans
  integrations/  Drive, SharePoint, GitHub, MCP and Composio
vendor/floorplan   Floorplan by Hayden Smith, used as-is
launch-video/      the launch film, built with HyperFrames
```

In development Vite serves the app on 5173 and proxies `/api`, `/ws` and `/floorplans` to the API on 8787. In production one Node process serves everything on 8787.

## Contributing

Issues and pull requests are welcome.

```bash
npm run typecheck
npm test            # vitest, runs fully offline
npm run build
```

Please keep the interface rules in [CLAUDE.md](./CLAUDE.md): one graphite palette, sentence case, no gradients and no emoji.

## Credits

- Architecture maps by [Floorplan](https://github.com/haydenschmitty/floorplan), Hayden Smith (MIT).
- Interface direction follows [unslop](https://github.com/heydamir/unslop) by Damir Sokolovsky (CC BY 4.0).
- Icons by [Lucide](https://lucide.dev) (ISC).

## License

[MIT](./LICENSE)
