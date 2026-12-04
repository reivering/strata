# Strata

Open-source collaborative workspace for designing software together with AI on a live canvas, syncing mirrored cloud files, and building with coding agents in one place.

## Modules

- **Canvas**: Live-synced creative space with Room chat, freeform notes and model-selectable Wireframes, Visuals and File artifacts (PDF, TXT, MD, CSV, HTML). Supports both initial onboarding and post-build feature canvases, finalized via a frontier model's clarifying questions, confirmed brief and milestone breakdown.
- **Agents**: Direct in-app chat and task dispatcher for Claude, Codex, Gemini and Fable with live project context and one-click runner handoffs.
- **Context**: Product Overview and Feature Context documents with `Editing`, `Suggesting` and `Viewing` modes, tracked suggestions and comments.
- **Blueprints**: Interactive system maps powered by [Floorplan](https://github.com/haydenschmitty/floorplan) with a built-in Ask bar, plus Mermaid diagrams and structured container/component documents.
- **Tasks**: Kanban board by default (with Table and Roadmap views), milestone filtering, agent dispatch and direct pull request merging.
- **Files**: Drag-and-drop Drive-style file explorer with two-way mirroring to Google Drive and SharePoint/OneDrive.
- **Feedback**: Reporting inbox, quote-backed themes and ingest endpoint.

## Quickstart

```bash
npm install
node scripts/build-floorplans.mjs
npm run dev
```

Open `http://localhost:5173`.

## Credits & License

- Strata is released under the [MIT License](./LICENSE).
- Interactive architecture maps integrate [Floorplan](https://github.com/haydenschmitty/floorplan) by Hayden Smith (MIT License).
- Interface design direction follows [unslop](https://github.com/heydamir/unslop) by Damir Sokolovsky (`@heydamir`, CC BY 4.0).
