# Strata Launch Ad Video Specification (Phase 2 Only)

IMPORTANT: Do NOT touch, scaffold, install, or write any video code until **Phase 1 (the Strata OSS application)** is 100% built, tested, and verified.

---

## 1. Visual Direction & Reference Rhythm

- **Style:** Programmatic UI Motion Graphics (Google-style product launch film, adapted to Strata's obsidian graphite + solid `#7c66dc` purple mark aesthetic).
- **Reference 1 (`4Leardp_AGc` - Introducing Canvas in Gemini):**
  - Clean breathing room, stark opening beat with a blinking cursor and kinetic typed prompt.
  - Fluid UI morphing where a single surface splits smoothly into a collaborative workspace.
  - Crisp cursor hovers, contextual pill pops, live wireframe/asset materialization, and tight zoom punches into real UI details.
- **Reference 2 (`8sABhCMxU3c` - New in Search | Personal Intelligence in AI Mode):**
  - Effortless context unification: external sources (GitHub, Google Drive, Claude, Codex, Gemini) pull smoothly into one unified canvas/chat without manual relay.
  - Tight 3-4 second scene pacing, rhythmic kinetic typography, smooth perspective tilts (subtle 3D card tilts on dark obsidian), and high-contrast legibility.

## 2. Strict Aesthetic & Quality Rules

- **No blurry screen recordings:** Rebuild key Strata screens as crisp vector/HTML/CSS/GSAP UI scenes using the **actual design tokens extracted from `src/index.css`** (`#0a0a0b` canvas, `#141416` surface, `#1b1b1e` elevated, `#ededef` off-white ink, `#7c66dc` Strata purple logo mark, `Inter` + `JetBrains Mono`) and real UI copy from the finished app.
- **No AI slop:** Keep Strata's clean graphite restraint. No rainbow neon glows, no em dashes, no cheesy stock video clips.
- **Resolution & QA:**
  - Render master frames at **4K (`3840x2160`) at 30fps or 60fps** and downscale cleanly via FFmpeg to **1080p (`1920x1080`, H.264, `yuv420p`)** for razor-sharp text edges (minimum `1920x1080 @ 30fps` if hardware constrained).
  - **Mandatory visual frame-audit loop:** Extract key frames at every scene transition (`0s, 4s, 9s, 15s, 21s, 27s, 33s, 38s`) using FFmpeg, visually inspect every single frame for text clipping, overlap, alignment, and contrast, fix issues, and re-render until spotless.

## 3. Tech Stack (HyperFrames + `saas-motion-kit`)

- **Engine:** `heygen-com/hyperframes` (Apache-2.0, HTML/CSS/GSAP-to-MP4 via headless Chrome + FFmpeg)
- **Motion Kit:** `tugrawork-creator/saas-motion-kit` (transition atlas, rhythm borrowing, crisp HTML UI motion patterns)
- **Workspace location:** Place all video source files inside `launch-video/` (kept cleanly separated from `src/` and `server/`) and output final deliverables to:
  - `launch-video/out/strata-launch-1080p.mp4`
  - `launch-video/out/strata-launch-4k.mp4` (if 4K render enabled)
  - `launch-video/out/audit-frames/` (key frame PNGs verified in the QA pass)

---

## 4. Beat-by-Beat Storyboard (~38 Seconds, 16:9)

### Scene 1 (0:00 - 0:05) | The Fragmented Chaos -> Quiet Reset
- **Visual:** Rapid kinetic flash of messy disconnected tabs collapsing cleanly into darkness: `NOW.md (stale)`, `Trello`, `Google Doc`, `Downloads/handoff.md`, `Terminal`. They snap inward into the crisp purple **Strata** layered SVG mark on `#0a0a0b`.
- **On-screen kinetic type:** `"Stop being the message bus for your AI agents."`

### Scene 2 (0:05 - 0:11) | One-Click OAuth Setup
- **Visual:** Subtle 3D-tilted Strata setup card glides into frame. Crisp animated cursor clicks **Sign in with OAuth** on **Claude**, **ChatGPT / Codex**, and **Gemini**, then **GitHub** and **Google Drive**. Clean checkmarks lock in on beat.
- **On-screen kinetic type:** `"Connect your agents once. Keep your plans."`

### Scene 3 (0:11 - 0:19) | Collaborative Obsidian-Style Canvas + Multi-Media Drafts
- **Visual:** Camera zooms out into Strata's dot-grid **Canvas**. Live teammate cursors (`Jaime`, `Nuha`, `Anan`) glide smoothly while a prompt types in the bottom bar (`"Wireframe the faction territory map"` with model pill `Claude Opus 4.6`). A crisp HTML wireframe card and a PDF spec card materialize and link with Bezier curves while **Room chat** slides open on the right.
- **On-screen kinetic type:** `"Think visually together. Shape the spec with AI."`

### Scene 4 (0:19 - 0:25) | Frontier Model Finalize -> Milestones & Interactive Floorplan
- **Visual:** Cursor clicks **Finalize design** -> rapid clean beat showing **Clarifying questions** -> **Project brief** -> **Confirm & break into milestones**. Screen morphs smoothly into the interactive **Floorplan Blueprint** map (zoom punch into connected system cards) with the bottom **Ask bar** answering a question live.
- **On-screen kinetic type:** `"From open canvas to living architecture."`

### Scene 5 (0:25 - 0:33) | Trello-Style Tasks, In-App Agents & Quota Handoff
- **Visual:** Smooth slide into the 5-column **Tasks** Kanban board (`Backlog` -> `In progress` -> `In review` -> `Done`). A card drags cleanly; checklist ticks from `2/3` to `3/3`. Split reveal into **Agents** chat: `Claude Opus 4.6 (4% remaining)` -> cursor clicks **Continue with Codex** -> branch & context hand off without missing a beat -> **Merge pull request** clicks cleanly.
- **On-screen kinetic type:** `"Dispatch agents. Switch models mid-run. Ship together."`

### Scene 6 (0:33 - 0:38) | Clean Outro
- **Visual:** Pull back to full Strata workspace with **Files** two-way mirrored to Google Drive, fading smoothly to `#0a0a0b` with the solid `#7c66dc` **Strata** layered logo mark.
- **On-screen type:**
  - `Strata`
  - `Open-source workspace for multi-agent teams.`
  - `MIT Licensed · Self-hosted`

---

## 5. Audio Handling

- During **Phase 0 (Pre-Flight Check)**, ask the user if they want to drop a royalty-free `.mp3` / `.wav` track into `launch-video/assets/music.mp3`.
- If no external track is provided, synthesize a subtle, modern minimal electronic/ambient pulse + crisp UI click/whoosh SFX bed procedurally with FFmpeg / WebAudio (or render cleanly with subtle synthesized UI SFX and provide a one-command FFmpeg mux command so the user can swap in any track later).
