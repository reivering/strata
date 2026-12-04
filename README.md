# Strata

Open-source workspace for designing software together with AI on a live canvas, mirroring cloud files, and building with coding agents in one place. Self-hosted, MIT licensed, runs on your machine with the AI accounts you already have.

## Modules

- **Canvas**: Live-synced creative space with presence cursors, Room chat, notes and model-generated wireframes, visuals and files (PDF, TXT, MD, CSV, HTML). Finalize design asks a frontier model for clarifying questions, drafts a brief, then writes Context docs, a Floorplan Blueprint and milestone Tasks. Feature canvases extend a running project the same way.
- **Agents**: In-app chat with Claude, Codex, Gemini and Fable. Replies stream in, tasks dispatch into isolated git worktrees, inline questions update Context when answered, and quota warnings hand a thread to another runner in one click.
- **Context**: Product Overview and Feature Context documents with tracked suggestions, comments and Markdown export.
- **Blueprints**: Interactive system maps compiled by [Floorplan](https://github.com/haydenschmitty/floorplan), with the Ask bar and right-click questions wired to the project agent, plus Mermaid diagrams and container documents.
- **Tasks**: Kanban board by default, with Table and Roadmap views, milestone filtering, agent dispatch, GitHub pull request status and direct merges.
- **Files**: Drag-and-drop file explorer with real uploads, previews and two-way mirroring to Google Drive or SharePoint / OneDrive.
- **Feedback**: Reporting inbox with an authenticated ingest endpoint, themes and one-click task creation.

## Quickstart

Requires Node 22 or newer and git.

```bash
npm install
npm run dev
```

Open `http://localhost:5173`. The web app runs on Vite (5173) and the API on 8787; Vite proxies `/api`, `/ws` and `/floorplans` to the API. The first run creates `data/strata.db` and seeds a sample workspace.

The setup guide detects the `claude`, `codex`, `gemini` and `gh` CLIs you are already signed in to. API keys and OAuth apps are optional fallbacks, see `.env.example`.

### Docker

```bash
cp .env.example .env   # optional
docker compose up --build
```

Open `http://localhost:8787`. One container serves the API, WebSockets and the built web app. Data lives in the `strata-data` volume. CLIs on your host are not visible inside the container, so agents there use API keys from `.env` or the local fallback runner.

### Production without Docker

```bash
npm run build
NODE_ENV=production npm start
```

## Configuration

Copy `.env.example` to `.env`. Everything is optional:

| Variable | Purpose |
| --- | --- |
| `STRATA_RUNNERS` | `auto` (CLI, then API key, then local) or `local` for no external calls |
| `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY` | Fallbacks when a CLI is not signed in |
| `GITHUB_TOKEN` or `GITHUB_CLIENT_ID/SECRET` | Pull requests, CI checks, merges and private repo import |
| `GOOGLE_CLIENT_ID/SECRET` | Google Drive two-way mirror |
| `MICROSOFT_CLIENT_ID/SECRET`, `MICROSOFT_TENANT_ID` | SharePoint / OneDrive two-way mirror |
| `COMPOSIO_API_KEY` | Optional Composio bridge |
| `STRATA_PUBLIC_URL` | Browser origin used for OAuth callbacks and the cross-site write guard |
| `DATABASE_URL`, `STRATA_DATA_DIR`, `PORT`, `HOST` | Storage and network |

OAuth callbacks are `<STRATA_PUBLIC_URL>/api/auth/<github|google|microsoft>/callback`.

## Feedback API

Each project has a reporting key (Feedback, Connect tab):

```bash
curl -X POST http://localhost:8787/v2/reporting-api/feedback \
  -H "Authorization: Bearer <reporting key>" \
  -H "Content-Type: application/json" \
  -d '{"reporter": "customer@example.com", "content": "Feedback text in Markdown"}'
```

## Architecture

- `src/`: React 19 + Tailwind 4 web app. `src/lib/useWorkspace.ts` loads the workspace snapshot, applies live changes from the WebSocket and persists edits.
- `server/`: Hono API on Node with `ws` for live sync and presence, Drizzle ORM on libSQL / SQLite.
  - `server/runners`: Claude, Codex and Gemini bridges (CLI first, API fallback) and git worktrees per dispatched task.
  - `server/canvas`: artifact generation and the clarify, brief and forge finalize flow.
  - `server/floorplan`: Floorplan compile for new projects and scans of imported repositories.
  - `server/integrations`: Drive and Graph mirror adapters, GitHub, MCP (Streamable HTTP) and Composio.
- `vendor/floorplan`: Floorplan by Hayden Smith, used as-is.

## Development

```bash
npm run typecheck
npm test          # vitest, runs with STRATA_RUNNERS=local
npm run build
npm run seed -- --reset   # restore the sample workspace
```

## Credits and license

- Strata is released under the [MIT License](./LICENSE).
- Interactive architecture maps use [Floorplan](https://github.com/haydenschmitty/floorplan) by Hayden Smith (MIT License).
- Interface design direction follows [unslop](https://github.com/heydamir/unslop) by Damir Sokolovsky (`@heydamir`, CC BY 4.0).
