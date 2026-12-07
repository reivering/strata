// Strata Launch Film v3 — High-energy 126 BPM kinetic 3D launch ad inspired by
// Google's "Introducing Canvas in Gemini": obsidian void, luminous violet-indigo
// rim lighting, dramatic 3D perspective UI macro shots, kinetic word choreography,
// giant glowing pills, beat-cut 5-card montage, and morphing pill finale.
// Run: node build.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const ICONS = JSON.parse(fs.readFileSync(path.join(here, 'icons.json'), 'utf8'));

// Exact 126 BPM timing grid (1 beat = 0.47619s, 1 bar = 1.90476s)
const BPM = 126;
const BEAT = 60 / BPM;
const BAR = BEAT * 4;
const r3 = (x) => +x.toFixed(3);

const SCENES = [
  { id: 's1', start: 0,           dur: r3(BAR * 2) },      // 0.000 - 3.810 (Bars 1-2)
  { id: 's2', start: r3(BAR * 2), dur: r3(BAR * 3) },      // 3.810 - 9.524 (Bars 3-5)
  { id: 's3', start: r3(BAR * 5), dur: r3(BAR * 3) },      // 9.524 - 15.238 (Bars 6-8)
  { id: 's4', start: r3(BAR * 8), dur: r3(BAR * 4) },      // 15.238 - 22.857 (Bars 9-12)
  { id: 's5', start: r3(BAR * 12), dur: r3(BAR * 3) },     // 22.857 - 28.571 (Bars 13-15)
  { id: 's6', start: r3(BAR * 15), dur: r3(BAR * 2) },     // 28.571 - 32.381 (Bars 16-17)
  { id: 's7', start: r3(BAR * 17), dur: r3(BAR * 5) },     // 32.381 - 41.905 (Bars 18-22)
  { id: 's8', start: r3(BAR * 22), dur: r3(BAR * 4 + 0.476) }, // 41.905 - 50.000 (Bars 23-26 + hold)
];
const TOTAL = r3(SCENES[SCENES.length - 1].start + SCENES[SCENES.length - 1].dur);
const offset = Object.fromEntries(SCENES.map((s) => [s.id, s.start]));

const cues = [];
const cue = (scene, t, kind) => cues.push({ t: r3(offset[scene] + t), kind });

// Brand tokens (Obsidian + Strata Violet/Indigo Luminous Palette)
const T = {
  void: '#000000',
  bg: '#0a0a0d',
  surface: '#131318',
  elevated: '#1b1b24',
  ink: '#f5f5f7',
  ink2: '#a0a0b0',
  ink3: '#6f6f80',
  hair: 'rgba(255,255,255,0.10)',
  strong: 'rgba(255,255,255,0.20)',
  accent: '#7c66dc',
  blue: '#5d8bff',
  violet: '#9c7aff',
  grad: 'linear-gradient(95deg, #5d8bff 0%, #7c66dc 48%, #b18cff 100%)',
  gradVert: 'linear-gradient(160deg, #5d8bff 0%, #7c66dc 55%, #b18cff 100%)',
};

const icon = (n, size = 24, sw = 1.75, color = 'currentColor') =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" style="flex:none">${ICONS[n]}</svg>`;

const logoSvg = (size = 64, id = '') =>
  `<svg ${id ? `id="${id}"` : ''} width="${size}" height="${size}" viewBox="0 0 16 16" fill="none" style="flex:none">
    <defs><linearGradient id="sg-${size}" x1="0" y1="0" x2="16" y2="16" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="#6992ff"/><stop offset="55%" stop-color="#7c66dc"/><stop offset="100%" stop-color="#b894ff"/></linearGradient></defs>
    <path d="M1.5 4.6L8 1.8L14.5 4.6L8 7.4L1.5 4.6Z" fill="url(#sg-${size})"/>
    <path d="M1.8 8.2L8 10.9L14.2 8.2" stroke="url(#sg-${size})" stroke-opacity="0.9" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M1.8 11.5L8 14.2L14.2 11.5" stroke="url(#sg-${size})" stroke-opacity="0.6" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`;

const markBox = (size = 80, id = '') =>
  `<div ${id ? `id="${id}"` : ''} style="width:${size}px;height:${size}px;border-radius:${Math.round(size * 0.26)}px;background:${T.gradVert};display:flex;align-items:center;justify-content:center;box-shadow:0 0 ${Math.round(size * 0.7)}px rgba(124,102,220,0.55),inset 0 1px 1px rgba(255,255,255,0.35);flex:none">
    <svg width="${Math.round(size * 0.58)}" height="${Math.round(size * 0.58)}" viewBox="0 0 16 16" fill="none">
      <path d="M2 4.5L8 2L14 4.5L8 7L2 4.5Z" fill="white"/>
      <path d="M2 8L8 10.5L14 8" stroke="white" stroke-opacity="0.85" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M2 11.2L8 13.7L14 11.2" stroke="white" stroke-opacity="0.6" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>
  </div>`;

const cursorSvg = (w = 52) =>
  `<svg width="${w}" height="${Math.round(w * 1.24)}" viewBox="0 0 24 30" style="filter:drop-shadow(0 8px 18px rgba(0,0,0,0.75))">
    <path d="M2.5 2 L2.5 23 L8.2 17.6 L12.2 26.8 L15.8 25.2 L11.8 16.2 L19.8 16.2 Z" fill="#ffffff" stroke="#08080c" stroke-width="1.8" stroke-linejoin="round"/>
  </svg>`;

const BASE_CSS = `
  #root { position:absolute; inset:0; overflow:hidden; background:#000000; color:${T.ink}; font-family:'Inter',-apple-system,sans-serif; -webkit-font-smoothing:antialiased; }
  #root * { box-sizing:border-box; }
  .abs { position:absolute; }
  .center { position:absolute; inset:0; display:flex; align-items:center; justify-content:center; }
  .mono { font-family:'JetBrains Mono',monospace; }
  .grad-text { background:${T.grad}; -webkit-background-clip:text; background-clip:text; color:transparent; }
  .kt-big { font-size:82px; font-weight:600; letter-spacing:-0.035em; line-height:1.12; text-align:center; white-space:nowrap; }
  .kt-med { font-size:66px; font-weight:600; letter-spacing:-0.03em; line-height:1.15; text-align:center; white-space:nowrap; }
  .glow-frame {
    background: linear-gradient(180deg, #16161d 0%, #0e0e13 100%);
    border: 2px solid rgba(132, 126, 255, 0.55);
    box-shadow:
      0 0 0 1px rgba(255,255,255,0.08) inset,
      0 0 42px rgba(93, 139, 255, 0.34),
      0 0 95px rgba(124, 102, 220, 0.28),
      0 38px 90px rgba(0,0,0,0.85);
  }
  .glow-pill {
    background: linear-gradient(180deg, #191a24 0%, #111118 100%);
    border: 2.5px solid rgba(130, 146, 255, 0.78);
    box-shadow:
      0 0 0 1px rgba(255,255,255,0.14) inset,
      0 0 38px rgba(93, 139, 255, 0.55),
      0 0 95px rgba(124, 102, 220, 0.42),
      0 26px 64px rgba(0,0,0,0.88);
  }
  .stage3d { position:absolute; inset:0; perspective:1500px; transform-style:preserve-3d; display:flex; align-items:center; justify-content:center; }
  .ambient-bottom {
    position:absolute; left:-10%; right:-10%; bottom:-260px; height:520px;
    background: radial-gradient(ellipse at 50% 60%, rgba(112, 102, 240, 0.36) 0%, rgba(77, 124, 255, 0.16) 42%, transparent 72%);
    pointer-events:none;
  }
  .ambient-corner {
    position:absolute; width:900px; height:900px; border-radius:50%;
    background: radial-gradient(circle, rgba(124,102,220,0.28) 0%, rgba(93,139,255,0.12) 40%, transparent 70%);
    pointer-events:none;
  }
  .dots { background-image: radial-gradient(rgba(255,255,255,0.09) 1.5px, transparent 1.6px); background-size: 28px 28px; }
  .cursor { position:absolute; left:0; top:0; z-index:90; pointer-events:none; }
  .pulse-ring {
    position:absolute; left:50%; top:50%; width:260px; height:260px; margin:-130px 0 0 -130px;
    border-radius:50%; border:3px solid rgba(132, 148, 255, 0.75);
    box-shadow: 0 0 40px rgba(124,102,220,0.65); opacity:0; pointer-events:none;
  }
`;

function wrap(id, dur, css, html, js) {
  return `<template>
  <style>${BASE_CSS}${css}</style>
  <div id="root" data-composition-id="${id}" data-width="1920" data-height="1080">
    ${html}
  </div>
  <script>
    (function () {
      const tl = gsap.timeline({ paused: true });
      ${js}
      window.__timelines["${id}"] = tl;
    })();
  </script>
</template>\n`;
}

// Helper for reusable realistic dark Strata desktop shell (used in 3D swoops & blurred backdrops)
function strataDesktopHtml(greeting = 'Hello, team.', subtitle = 'What are we building today?', activeNav = 'Canvas') {
  const navs = ['Canvas', 'Agents', 'Context', 'Blueprints', 'Tasks', 'Files'];
  return `
  <div class="glow-frame" style="width:1340px;height:790px;border-radius:26px;overflow:hidden;position:relative;display:flex">
    <div style="width:236px;background:#0d0d12;border-right:1px solid rgba(255,255,255,0.08);padding:24px 16px;display:flex;flex-direction:column;gap:8px">
      <div style="display:flex;align-items:center;gap:12px;padding:4px 8px 18px">
        ${markBox(34)}
        <span style="font-size:22px;font-weight:600;letter-spacing:-0.02em">Strata</span>
      </div>
      ${navs.map((n) => `<div style="padding:11px 14px;border-radius:10px;font-size:17px;font-weight:${n === activeNav ? 600 : 400};background:${n === activeNav ? 'rgba(124,102,220,0.18)' : 'transparent'};color:${n === activeNav ? '#fff' : '#8b8b9c'};border:1px solid ${n === activeNav ? 'rgba(124,102,220,0.38)' : 'transparent'}">${n}</div>`).join('')}
      <div style="margin-top:auto;padding:12px 14px;border-radius:12px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.08);font-size:14px;color:#9c9cb0">
        Claude · Codex · Gemini<br><span style="color:#8f9eff">3 agents connected</span>
      </div>
    </div>
    <div class="dots" style="flex:1;position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:40px">
      <div style="position:absolute;top:24px;right:28px;display:flex;gap:10px">
        <div style="padding:8px 16px;border-radius:999px;background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.12);font-size:14px;color:#d6d6e2">Live sync · 3 online</div>
      </div>
      <div class="grad-text" style="font-size:88px;font-weight:600;letter-spacing:-0.04em;line-height:1.08">${greeting}</div>
      <div style="font-size:24px;color:#8e8ea2;margin-top:14px">${subtitle}</div>
      <div style="margin-top:46px;width:720px;padding:18px 22px;border-radius:20px;background:#15151e;border:1.5px solid rgba(130,146,255,0.38);box-shadow:0 0 36px rgba(124,102,220,0.22);display:flex;align-items:center;justify-content:space-between">
        <span style="font-size:20px;color:#7a7a8e">Ask Claude, Codex or sketch on Canvas...</span>
        <div style="display:flex;gap:10px;align-items:center">
          <span style="padding:7px 14px;border-radius:10px;background:rgba(124,102,220,0.2);border:1px solid rgba(124,102,220,0.45);font-size:15px;color:#d8cfff;font-weight:500">Canvas</span>
          <span style="padding:7px 14px;border-radius:10px;background:rgba(255,255,255,0.06);font-size:15px;color:#b8b8c8">Claude 4.6</span>
        </div>
      </div>
    </div>
  </div>`;
}

// ===========================================================================
// SCENE 1 (0.000 - 3.810s): Logo Snap + 3D Floating Hero Workspace Swoop
// Mirrors Google 0:00 - 0:04
// ===========================================================================
const s1 = (() => {
  cue('s1', 0.0, 'impact');
  cue('s1', BEAT, 'snap');
  cue('s1', BEAT * 3, 'whoosh-3d');

  const html = `
    <div id="s1-amb" class="ambient-bottom"></div>
    <div id="s1-logo-wrap" class="center">
      <div style="display:flex;align-items:center;gap:28px">
        <div id="s1-mark">${markBox(112)}</div>
        <div id="s1-word" style="font-size:112px;font-weight:600;letter-spacing:-0.045em;background:${T.grad};-webkit-background-clip:text;background-clip:text;color:transparent;overflow:hidden">Strata</div>
      </div>
    </div>
    <div id="s1-stage" class="stage3d" style="opacity:0">
      <div id="s1-deck" style="display:flex;align-items:center;gap:56px;transform-style:preserve-3d">
        <!-- Companion mobile/agent floating window -->
        <div id="s1-side" class="glow-frame" style="width:390px;height:720px;border-radius:30px;padding:28px;display:flex;flex-direction:column;background:linear-gradient(180deg,#15151e,#0d0d13)">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:28px">
            <div style="display:flex;align-items:center;gap:10px">${markBox(28)}<span style="font-size:18px;font-weight:600">Agents</span></div>
            <span style="font-size:13px;padding:5px 10px;border-radius:999px;background:rgba(124,102,220,0.22);color:#c9baff">Live</span>
          </div>
          <div class="grad-text" style="font-size:46px;font-weight:600;letter-spacing:-0.03em;margin-top:90px;text-align:center">Hello, team.</div>
          <div style="font-size:17px;color:#9292a6;text-align:center;margin-top:12px">Claude · Codex · Gemini</div>
          <div style="margin-top:auto;padding:16px;border-radius:16px;background:rgba(255,255,255,0.04);border:1px solid rgba(130,146,255,0.35);font-size:15px;color:#b8b8cc">
            Shared context synced across all 3 models
          </div>
        </div>
        <!-- Main Desktop Workspace -->
        <div id="s1-main">${strataDesktopHtml('Hello, team.', 'One workspace for humans and AI.')}</div>
      </div>
    </div>
  `;

  const js = `
    tl.set('#s1-mark', { scale: 0.4, opacity: 0, x: 140 }, 0);
    tl.set('#s1-word', { width: 0, opacity: 0 }, 0);
    tl.to('#s1-mark', { scale: 1.35, opacity: 1, duration: 0.36, ease: 'back.out(1.7)' }, 0.04);
    tl.to('#s1-mark', { scale: 1, x: 0, duration: 0.42, ease: 'expo.out' }, ${r3(BEAT)});
    tl.to('#s1-word', { width: 320, opacity: 1, duration: 0.44, ease: 'expo.out' }, ${r3(BEAT)});
    // Zoom mark past camera into 3D hero workspace
    tl.to('#s1-logo-wrap', { scale: 2.2, opacity: 0, duration: 0.32, ease: 'power3.in' }, ${r3(BEAT * 2.7)});
    tl.set('#s1-stage', { opacity: 1 }, ${r3(BEAT * 3)});
    tl.fromTo('#s1-deck',
      { x: 460, z: -260, rotateY: -34, rotateX: 9, scale: 0.96, opacity: 0 },
      { x: 40, z: 0, rotateY: -18, rotateX: 5, scale: 0.88, opacity: 1, duration: 0.72, ease: 'expo.out' },
      ${r3(BEAT * 3)}
    );
    // Smooth dramatic 3D camera glide across bars 1.75 -> 2.0
    tl.to('#s1-deck', { x: -75, rotateY: -11, rotateX: 2, scale: 0.92, duration: ${r3(BAR * 2 - BEAT * 3.72)}, ease: 'power1.inOut' }, ${r3(BEAT * 3.72)});
    tl.to('#s1-stage', { opacity: 0, scale: 1.06, duration: 0.22, ease: 'power2.in' }, ${r3(BAR * 2 - 0.22)});
  `;
  return wrap('s1', SCENES[0].dur, '', html, js);
})();

// ===========================================================================
// SCENE 2 (3.810 - 9.524s): Kinetic Word Split + Explosive Drop
// Mirrors Google 0:05 - 0:13
// ===========================================================================
const s2 = (() => {
  cue('s2', 0.0, 'snap');
  cue('s2', r3(BEAT * 3), 'snap');
  cue('s2', r3(BEAT * 5.6), 'scatter');
  cue('s2', r3(BEAT * 7), 'drop-word');
  cue('s2', r3(BEAT * 8), 'drop-hit'); // BAR 5 EXPLOSIVE DROP!
  cue('s2', r3(BEAT * 10), 'snap');

  const splitSyllables = [
    ['Re', -310, -85, true],
    ['im', -180, 95, true],
    ['ag', 60, 125, true],
    ['in', -95, -145, true],
    ['ed', -35, 195, true],
    ['for', 25, 10, false],
    ['real', 210, -110, false],
    ['teams', 340, 25, false],
  ];

  const html = `
    <div id="s2-amb1" class="ambient-corner" style="right:-260px;bottom:-260px"></div>
    <div id="s2-amb2" class="ambient-corner" style="left:-340px;top:-340px;opacity:0.45"></div>

    <!-- Beat 1: All your AI tools in one room -->
    <div id="s2-k1" class="center kt-big" style="opacity:0">
      <span>All your&nbsp;</span><span class="grad-text">AI tools</span><span>&nbsp;in one room</span>
    </div>

    <!-- Beat 2: Reimagined for real teams -> splits & scatters! -->
    <div id="s2-k2" class="center kt-big" style="opacity:0">
      <div style="display:flex;align-items:baseline">
        ${splitSyllables.map(([txt, , , isGrad], i) => `<span id="s2-syl-${i}" class="${isGrad ? 'grad-text' : ''}" style="display:inline-block;${i === 5 || i === 6 || i === 7 ? 'margin-left:22px;' : ''}">${txt}</span>`).join('')}
      </div>
    </div>

    <!-- Beat 3 (stop-time snap): zero copy-paste -->
    <div id="s2-k3" class="center kt-big" style="opacity:0">
      <span id="s2-k3-a" class="grad-text" style="display:inline-block">zero&nbsp;</span>
      <span id="s2-k3-b" class="grad-text" style="display:inline-block">copy-paste</span>
    </div>

    <!-- Beat 4 (EXPLOSIVE DROP): Introducing -->
    <div id="s2-k4" class="center kt-big" style="opacity:0">Introducing</div>

    <!-- Beat 5: Strata Workspace -->
    <div id="s2-k5" class="center kt-big" style="opacity:0">
      <span class="grad-text">Strata</span><span>&nbsp;Workspace</span>
    </div>
  `;

  let scatterJs = '';
  splitSyllables.forEach(([, dx, dy], i) => {
    scatterJs += `tl.to('#s2-syl-${i}', { x: ${dx}, y: ${dy}, opacity: 0.85, duration: 0.36, ease: 'expo.out' }, ${r3(BEAT * 5.6)});\n`;
    scatterJs += `tl.to('#s2-syl-${i}', { x: 0, y: 0, scale: 0.4, opacity: 0, duration: 0.24, ease: 'power3.in' }, ${r3(BEAT * 6.55)});\n`;
  });

  const js = `
    // Line 1: All your AI tools in one room
    tl.fromTo('#s2-k1', { opacity: 0, y: 34, scale: 0.96 }, { opacity: 1, y: 0, scale: 1, duration: 0.36, ease: 'expo.out' }, 0.02);
    tl.to('#s2-k1', { opacity: 0, y: -26, duration: 0.20, ease: 'power2.in' }, ${r3(BEAT * 2.75)});

    // Line 2: Reimagined for real teams
    tl.fromTo('#s2-k2', { opacity: 0, scale: 0.92 }, { opacity: 1, scale: 1, duration: 0.32, ease: 'expo.out' }, ${r3(BEAT * 3)});
    ${scatterJs}

    // Line 3: zero copy-paste (snaps together on stop-time!)
    tl.set('#s2-k3', { opacity: 1 }, ${r3(BEAT * 6.85)});
    tl.fromTo('#s2-k3-a', { x: -160, opacity: 0, scale: 1.15 }, { x: 0, opacity: 1, scale: 1, duration: 0.34, ease: 'expo.out' }, ${r3(BEAT * 6.85)});
    tl.fromTo('#s2-k3-b', { x: 160, opacity: 0, scale: 1.15 }, { x: 0, opacity: 1, scale: 1, duration: 0.34, ease: 'expo.out' }, ${r3(BEAT * 6.85)});
    tl.to('#s2-k3', { scale: 1.12, opacity: 0, duration: 0.16, ease: 'power3.in' }, ${r3(BEAT * 7.82)});

    // Line 4 (DROP AT BEAT 8!): Introducing
    tl.fromTo('#s2-k4', { opacity: 0, scale: 0.72 }, { opacity: 1, scale: 1.02, duration: 0.32, ease: 'back.out(1.6)' }, ${r3(BEAT * 8)});
    tl.to('#s2-k4', { opacity: 0, scale: 1.18, duration: 0.18, ease: 'power2.in' }, ${r3(BEAT * 9.75)});

    // Line 5: Strata Workspace
    tl.fromTo('#s2-k5', { opacity: 0, y: 28, scale: 0.94 }, { opacity: 1, y: 0, scale: 1, duration: 0.34, ease: 'expo.out' }, ${r3(BEAT * 10)});
    tl.to('#s2-k5', { opacity: 0, scale: 0.94, duration: 0.16, ease: 'power2.in' }, ${r3(BAR * 3 - 0.16)});
  `;
  return wrap('s2', SCENES[1].dur, '', html, js);
})();

// ===========================================================================
// SCENE 3 (9.524 - 15.238s): Macro Glowing Connect Pill + 3D Prompt & PDF
// Mirrors Google 0:14 - 0:19
// ===========================================================================
const s3 = (() => {
  cue('s3', 0.0, 'pop');
  cue('s3', r3(BEAT * 2), 'click-glow');
  cue('s3', r3(BEAT * 4), 'snap');
  cue('s3', r3(BEAT * 6.5), 'pop');
  cue('s3', r3(BEAT * 9.5), 'whoosh-3d');

  const promptText = 'Wireframe our co-op world map + starter PDF';

  const html = `
    <div class="ambient-bottom" style="opacity:0.75"></div>

    <!-- Part A (0 - 1.905s): Giant Macro Glowing Pill over blurred app -->
    <div id="s3-partA" class="abs" style="inset:0">
      <div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;filter:blur(7px);opacity:0.26;transform:scale(1.12)">
        ${strataDesktopHtml('Connect your AI', 'Use the plans you already pay for.')}
      </div>
      <div class="center">
        <div id="s3-ring" class="pulse-ring"></div>
        <div id="s3-pill" class="glow-pill" style="height:152px;padding:0 54px;border-radius:76px;display:flex;align-items:center;gap:24px">
          ${markBox(62)}
          <span id="s3-pill-txt" style="font-size:56px;font-weight:600;letter-spacing:-0.03em">Connect AI</span>
        </div>
        <!-- 3 connected provider pills pop right below on beat! -->
        <div id="s3-badges" style="position:absolute;top:650px;display:flex;gap:18px;opacity:0">
          ${['Claude', 'ChatGPT / Codex', 'Gemini'].map((name, i) => `
            <div id="s3-b${i}" class="glow-frame" style="padding:14px 26px;border-radius:999px;display:flex;align-items:center;gap:12px;font-size:24px;font-weight:500">
              <span style="width:26px;height:26px;border-radius:50%;background:${T.grad};display:flex;align-items:center;justify-content:center;color:#fff">${icon('check', 16, 2.6, '#fff')}</span>
              <span>${name}</span>
            </div>
          `).join('')}
        </div>
      </div>
      <div id="s3-cur" class="cursor">${cursorSvg(56)}</div>
    </div>

    <!-- Part B (1.905 - 3.095s): From the first sketch -->
    <div id="s3-partB" class="center kt-big" style="opacity:0">
      <span>From the&nbsp;</span><span class="grad-text">first sketch</span>
    </div>

    <!-- Part C (3.095 - 5.714s): Giant Glowing Prompt Bar -> 3D Tilted PDF + Live Wireframe -->
    <div id="s3-partC" class="stage3d" style="opacity:0">
      <div id="s3-prompt-group" style="display:flex;flex-direction:column;align-items:flex-end;gap:26px;transform-style:preserve-3d">
        <div id="s3-pbar" style="width:1180px;height:112px;border-radius:56px;padding:0 42px;display:flex;align-items:center;justify-content:space-between;background:linear-gradient(95deg,rgba(79,117,255,0.88) 0%,rgba(124,102,220,0.88) 65%,rgba(154,116,255,0.88) 100%);box-shadow:0 0 65px rgba(114,104,255,0.65),inset 0 1px 2px rgba(255,255,255,0.35)">
          <span id="s3-ptxt" style="font-size:40px;font-weight:500;letter-spacing:-0.02em;color:#ffffff"></span>
          <span style="width:3px;height:44px;background:#fff;border-radius:2px;margin-left:6px"></span>
        </div>
        <div id="s3-pdf" class="glow-frame" style="width:460px;padding:24px 28px;border-radius:24px;display:flex;align-items:center;gap:20px;opacity:0">
          <div style="width:60px;height:60px;border-radius:14px;background:${T.gradVert};display:flex;align-items:center;justify-content:center;font-weight:700;font-size:19px">PDF</div>
          <div>
            <div style="font-size:26px;font-weight:600">world-charter.pdf</div>
            <div style="font-size:18px;color:#9a9ab0;margin-top:4px">Generated live · Synced to Drive</div>
          </div>
        </div>
      </div>

      <!-- 3D angled live Canvas doc swoops in right after -->
      <div id="s3-doc3d" class="glow-frame abs" style="width:1280px;height:780px;border-radius:26px;padding:54px 64px;opacity:0;background:linear-gradient(180deg,#15151e,#0c0c12)">
        <div style="font-size:20px;color:#939fff;font-weight:600;letter-spacing:0.04em;text-transform:uppercase">Canvas Spec · Live Draft</div>
        <div style="font-size:46px;font-weight:600;letter-spacing:-0.03em;margin-top:16px">OpenWorlds Co-op Territory Map</div>
        <div style="font-size:26px;line-height:1.6;color:#c8c8d8;margin-top:28px">
          Friends sketch regions, faction borders, and world rules together on one infinite Canvas.
          Every change streams live across your team while Claude and Codex draft wireframes, PDFs, and implementation tasks in the same room.
        </div>
        <div style="margin-top:38px;display:grid;grid-template-columns:1fr 1fr;gap:24px">
          <div style="padding:26px;border-radius:18px;background:rgba(124,102,220,0.14);border:1.5px solid rgba(124,102,220,0.45)">
            <div style="font-size:20px;color:#c4b5ff;font-weight:600">Faction Wireframe</div>
            <div style="height:140px;margin-top:16px;border-radius:12px;border:1.5px dashed rgba(156,122,255,0.5);display:flex;align-items:center;justify-content:space-around;padding:0 24px">
              <div style="width:110px;height:76px;border-radius:10px;background:rgba(93,139,255,0.28);border:1px solid #6b93ff"></div>
              <div style="width:90px;height:2px;background:#9c7aff"></div>
              <div style="width:110px;height:76px;border-radius:10px;background:rgba(156,122,255,0.28);border:1px solid #9c7aff"></div>
            </div>
          </div>
          <div style="padding:26px;border-radius:18px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.12)">
            <div style="font-size:20px;color:#e4e4f0;font-weight:600">Continuity Rules</div>
            <div style="font-size:20px;color:#a0a0b4;margin-top:14px;line-height:1.55">
              • Salt Guild controls coastal routes<br>
              • Iron Ward governs highland gates<br>
              • Checked before every build ships
            </div>
          </div>
        </div>
      </div>
    </div>
  `;

  const js = `
    // Part A: Giant Glowing Pill + Click + 3 Providers Pop
    tl.fromTo('#s3-pill', { scale: 0.72, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.42, ease: 'back.out(1.6)' }, 0.02);
    tl.set('#s3-cur', { x: 1260, y: 740, opacity: 0 }, 0);
    tl.to('#s3-cur', { x: 1050, y: 560, opacity: 1, duration: 0.65, ease: 'power3.out' }, 0.25);
    // Click on beat 2!
    tl.to('#s3-cur', { scale: 0.82, duration: 0.08 }, ${r3(BEAT * 2)});
    tl.to('#s3-cur', { scale: 1, duration: 0.14 }, ${r3(BEAT * 2 + 0.08)});
    tl.to('#s3-pill', { scale: 0.94, duration: 0.08 }, ${r3(BEAT * 2)});
    tl.to('#s3-pill', { scale: 1.04, duration: 0.26, ease: 'back.out(2)' }, ${r3(BEAT * 2 + 0.08)});
    tl.fromTo('#s3-ring', { scale: 0.6, opacity: 0.9 }, { scale: 2.3, opacity: 0, duration: 0.55, ease: 'power2.out' }, ${r3(BEAT * 2 + 0.04)});
    tl.set('#s3-badges', { opacity: 1 }, ${r3(BEAT * 2.15)});
    tl.fromTo(['#s3-b0', '#s3-b1', '#s3-b2'], { y: 34, opacity: 0, scale: 0.85 }, { y: 0, opacity: 1, scale: 1, stagger: 0.11, duration: 0.34, ease: 'back.out(1.7)' }, ${r3(BEAT * 2.15)});
    tl.to('#s3-partA', { opacity: 0, scale: 1.08, duration: 0.2, ease: 'power2.in' }, ${r3(BAR - 0.2)});

    // Part B: From the first sketch
    tl.fromTo('#s3-partB', { opacity: 0, y: 28 }, { opacity: 1, y: 0, duration: 0.32, ease: 'expo.out' }, ${r3(BAR)});
    tl.to('#s3-partB', { opacity: 0, scale: 0.94, duration: 0.18, ease: 'power2.in' }, ${r3(BEAT * 6.3)});

    // Part C: Glowing Prompt Bar typing fast -> PDF pops -> 3D tilted doc swoops!
    const fullP = ${JSON.stringify(promptText)};
    const pEl = document.getElementById('s3-ptxt');
    const prog = { n: 0 };
    tl.set('#s3-partC', { opacity: 1 }, ${r3(BEAT * 6.5)});
    tl.fromTo('#s3-pbar', { scale: 0.82, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.34, ease: 'expo.out' }, ${r3(BEAT * 6.5)});
    tl.to(prog, { n: fullP.length, duration: 0.88, ease: 'none', onUpdate: () => { pEl.textContent = fullP.slice(0, Math.round(prog.n)); } }, ${r3(BEAT * 6.65)});
    // Morph prompt bar to dark glowing glass + pop PDF card underneath
    tl.to('#s3-pbar', { background: 'linear-gradient(180deg,#191a24,#111118)', border: '2px solid rgba(130,146,255,0.75)', y: -24, scale: 0.88, duration: 0.36, ease: 'expo.out' }, ${r3(BEAT * 8.4)});
    tl.fromTo('#s3-pdf', { y: 50, opacity: 0, scale: 0.88 }, { y: -12, opacity: 1, scale: 1, duration: 0.36, ease: 'back.out(1.5)' }, ${r3(BEAT * 8.55)});
    // Transition into dramatic 3D tilted doc swoop
    tl.to('#s3-prompt-group', { x: -420, opacity: 0, duration: 0.32, ease: 'power3.in' }, ${r3(BEAT * 9.4)});
    tl.fromTo('#s3-doc3d',
      { opacity: 0, x: 260, rotateY: -22, rotateX: 9, scale: 0.92 },
      { opacity: 1, x: 0, rotateY: -12, rotateX: 5, scale: 1, duration: 0.65, ease: 'expo.out' },
      ${r3(BEAT * 9.55)}
    );
    tl.to('#s3-doc3d', { rotateY: -6, x: -35, duration: 0.65, ease: 'power1.inOut' }, ${r3(BEAT * 10.6)});
    tl.to('#s3-partC', { opacity: 0, duration: 0.18 }, ${r3(BAR * 3 - 0.18)});
  `;
  return wrap('s3', SCENES[2].dur, '', html, js);
})();

// ===========================================================================
// SCENE 4 (15.238 - 22.857s): Live Multiplayer Canvas + Corner Arcs + Finalize
// Mirrors Google 0:20 - 0:28
// ===========================================================================
const s4 = (() => {
  cue('s4', 0.0, 'snap');
  cue('s4', r3(BEAT * 3), 'whoosh-3d');
  cue('s4', r3(BEAT * 5.5), 'pop');
  cue('s4', r3(BEAT * 9), 'snap');
  cue('s4', r3(BEAT * 12), 'click-glow');

  const html = `
    <div class="ambient-corner" style="right:-280px;top:-220px;opacity:0.6"></div>

    <!-- Part A: To every shared idea in between -->
    <div id="s4-k1" class="center kt-big" style="opacity:0">
      <span>To every&nbsp;</span><span class="grad-text">shared idea</span><span>&nbsp;in between</span>
    </div>

    <!-- Part B: 3D Tilted Multiplayer Canvas + Glowing Floating Vertical Pill (Google 0:22 homage!) -->
    <div id="s4-canvas3d" class="stage3d" style="opacity:0">
      <div id="s4-board" class="glow-frame dots" style="width:1420px;height:820px;border-radius:28px;position:relative;overflow:hidden;background-color:#0e0e14">
        <!-- SVG connector curves -->
        <svg class="abs" style="inset:0;width:100%;height:100%" viewBox="0 0 1420 820" fill="none">
          <path id="s4-edge1" d="M 410 310 C 480 310, 480 310, 545 310" stroke="#7c66dc" stroke-width="3" stroke-dasharray="140" stroke-dashoffset="140"/>
          <path id="s4-edge2" d="M 945 310 C 1005 310, 1005 420, 1060 420" stroke="#5d8bff" stroke-width="3" stroke-dasharray="220" stroke-dashoffset="220"/>
        </svg>

        <!-- Card 1: Note -->
        <div id="s4-c1" class="abs glow-frame" style="left:70px;top:170px;width:340px;padding:26px;border-radius:20px">
          <div style="font-size:15px;color:#939fff;font-weight:600">Jaime · Note</div>
          <div style="font-size:24px;font-weight:600;margin-top:8px">Co-op world builder</div>
          <div style="font-size:17px;color:#a8a8bc;margin-top:10px;line-height:1.5">Sketch regions & rules together while AI drafts playable scenes.</div>
        </div>

        <!-- Card 2: Wireframe -->
        <div id="s4-c2" class="abs glow-frame" style="left:545px;top:150px;width:400px;padding:26px;border-radius:20px">
          <div style="font-size:15px;color:#b894ff;font-weight:600">Claude Opus 4.6 · Wireframe</div>
          <div style="font-size:24px;font-weight:600;margin-top:8px">Faction territory map</div>
          <div style="height:150px;margin-top:14px;border-radius:14px;background:rgba(93,139,255,0.12);border:1.5px solid rgba(124,102,220,0.45);display:flex;align-items:center;justify-content:center;gap:24px">
            <div style="padding:12px 18px;border-radius:10px;background:rgba(93,139,255,0.28);font-size:16px;font-weight:600">Salt Guild</div>
            <div style="padding:12px 18px;border-radius:10px;background:rgba(156,122,255,0.28);font-size:16px;font-weight:600">Iron Ward</div>
          </div>
        </div>

        <!-- Card 3: PDF -->
        <div id="s4-c3" class="abs glow-frame" style="left:1040px;top:310px;width:310px;padding:24px;border-radius:20px">
          <div style="font-size:15px;color:#939fff;font-weight:600">Fable · PDF</div>
          <div style="font-size:22px;font-weight:600;margin-top:8px">world-charter.pdf</div>
          <div style="font-size:16px;color:#a0a0b4;margin-top:8px">Auto-synced to Drive</div>
        </div>

        <!-- Live Teammate Cursors -->
        <div id="s4-p1" class="abs" style="left:280px;top:490px">${cursorSvg(32)}<span style="margin-left:8px;padding:5px 12px;border-radius:8px;background:#5d8bff;font-size:16px;font-weight:600">Jaime</span></div>
        <div id="s4-p2" class="abs" style="left:760px;top:540px">${cursorSvg(32)}<span style="margin-left:8px;padding:5px 12px;border-radius:8px;background:#7c66dc;font-size:16px;font-weight:600">Nuha</span></div>
        <div id="s4-p3" class="abs" style="left:1120px;top:170px">${cursorSvg(32)}<span style="margin-left:8px;padding:5px 12px;border-radius:8px;background:#9c7aff;font-size:16px;font-weight:600">Anan</span></div>
      </div>

      <!-- Floating Glowing Vertical Toolbar (Homage to Google 0:22!) -->
      <div id="s4-vbar" class="glow-pill abs" style="right:155px;width:96px;padding:18px 0;border-radius:48px;display:flex;flex-direction:column;align-items:center;gap:26px;opacity:0">
        <div style="width:62px;height:62px;border-radius:50%;background:${T.grad};display:flex;align-items:center;justify-content:center;color:#fff">${icon('layout-template', 28, 2, '#fff')}</div>
        <div style="color:#c8c8dc">${icon('file-text', 28, 1.8)}</div>
        <div style="color:#c8c8dc">${icon('message-square', 28, 1.8)}</div>
      </div>
      <div id="s4-tip" class="abs" style="right:276px;top:405px;padding:12px 22px;border-radius:14px;background:#ffffff;color:#0a0a0f;font-size:24px;font-weight:600;box-shadow:0 12px 35px rgba(0,0,0,0.65);opacity:0">Draft wireframe live</div>
    </div>

    <!-- Part C (Homage to Google 0:25 glowing corner arcs!): Ask Strata to fill in what's missing -->
    <div id="s4-partC" class="abs" style="inset:0;opacity:0">
      <svg class="abs" style="inset:0;width:100%;height:100%" viewBox="0 0 1920 1080" fill="none">
        <path id="s4-arc1" d="M 180 0 Q 340 240 620 280" stroke="url(#aG)" stroke-width="4" stroke-linecap="round"/>
        <path id="s4-arc2" d="M 1740 0 Q 1580 240 1300 280" stroke="url(#aG)" stroke-width="4" stroke-linecap="round"/>
        <path id="s4-arc3" d="M 180 1080 Q 340 840 620 800" stroke="url(#aG)" stroke-width="4" stroke-linecap="round"/>
        <path id="s4-arc4" d="M 1740 1080 Q 1580 840 1300 800" stroke="url(#aG)" stroke-width="4" stroke-linecap="round"/>
        <defs><linearGradient id="aG" x1="0" y1="0" x2="1920" y2="1080" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="#5d8bff"/><stop offset="50%" stop-color="#9c7aff"/><stop offset="100%" stop-color="#5d8bff"/></linearGradient></defs>
      </svg>
      <div class="center kt-med">
        <span>Ask&nbsp;</span><span class="grad-text">Strata</span><span>&nbsp;to clarify gaps &amp; plan milestones</span>
      </div>
    </div>

    <!-- Part D: Macro Finalize Card Pop -->
    <div id="s4-partD" class="stage3d" style="opacity:0">
      <div id="s4-fcard" class="glow-frame" style="width:920px;padding:44px 48px;border-radius:30px;background:linear-gradient(180deg,#181924,#101018)">
        <div style="display:flex;align-items:center;gap:16px">
          ${markBox(44)}
          <span style="font-size:26px;font-weight:600;color:#b8b8ff">Design Finalized · 4 Milestones Created</span>
        </div>
        <div style="margin-top:28px;display:flex;flex-direction:column;gap:16px">
          ${[
            'Milestone 1 · Live multiplayer Canvas sync',
            'Milestone 2 · Faction territory map + rules',
            'Milestone 3 · Two-way Google Drive mirror',
          ].map((m, i) => `
            <div id="s4-m${i}" style="padding:18px 24px;border-radius:16px;background:rgba(255,255,255,0.045);border:1px solid rgba(130,146,255,0.28);display:flex;align-items:center;gap:16px;font-size:26px;font-weight:500">
              <span style="width:30px;height:30px;border-radius:50%;background:${T.grad};display:flex;align-items:center;justify-content:center">${icon('check', 18, 2.5, '#fff')}</span>
              <span>${m}</span>
            </div>
          `).join('')}
        </div>
      </div>
    </div>
  `;

  const js = `
    // Part A: To every shared idea in between
    tl.fromTo('#s4-k1', { opacity: 0, y: 26 }, { opacity: 1, y: 0, duration: 0.34, ease: 'expo.out' }, 0.02);
    tl.to('#s4-k1', { opacity: 0, scale: 0.94, duration: 0.18 }, ${r3(BEAT * 2.8)});

    // Part B: 3D Canvas + Live Cursors + Floating Vertical Pill
    tl.set('#s4-canvas3d', { opacity: 1 }, ${r3(BEAT * 3)});
    tl.fromTo('#s4-board',
      { rotateY: 22, rotateX: 8, scale: 0.86, x: -90, opacity: 0 },
      { rotateY: 11, rotateX: 4, scale: 0.94, x: -45, opacity: 1, duration: 0.58, ease: 'expo.out' },
      ${r3(BEAT * 3)}
    );
    tl.to('#s4-edge1', { strokeDashoffset: 0, duration: 0.45, ease: 'power2.out' }, ${r3(BEAT * 3.8)});
    tl.to('#s4-edge2', { strokeDashoffset: 0, duration: 0.45, ease: 'power2.out' }, ${r3(BEAT * 4.4)});
    tl.to('#s4-p1', { x: 180, y: -120, duration: 1.8, ease: 'power1.inOut' }, ${r3(BEAT * 3.4)});
    tl.to('#s4-p2', { x: -130, y: -150, duration: 1.8, ease: 'power1.inOut' }, ${r3(BEAT * 3.4)});
    tl.to('#s4-p3', { x: -120, y: 110, duration: 1.8, ease: 'power1.inOut' }, ${r3(BEAT * 3.4)});
    // Floating glowing toolbar pops on beat 5.5
    tl.fromTo('#s4-vbar', { scale: 0.65, x: 40, opacity: 0 }, { scale: 1, x: 0, opacity: 1, duration: 0.38, ease: 'back.out(1.7)' }, ${r3(BEAT * 5.5)});
    tl.fromTo('#s4-tip', { x: 24, opacity: 0 }, { x: 0, opacity: 1, duration: 0.28, ease: 'expo.out' }, ${r3(BEAT * 5.9)});
    tl.to('#s4-canvas3d', { opacity: 0, scale: 1.06, duration: 0.22 }, ${r3(BEAT * 8.75)});

    // Part C: Corner Arcs + Ask Strata
    tl.fromTo('#s4-partC', { opacity: 0, scale: 0.94 }, { opacity: 1, scale: 1, duration: 0.32, ease: 'expo.out' }, ${r3(BEAT * 9)});
    tl.to('#s4-partC', { opacity: 0, scale: 1.08, duration: 0.2 }, ${r3(BEAT * 11.75)});

    // Part D: Macro Finalize 3D card
    tl.set('#s4-partD', { opacity: 1 }, ${r3(BEAT * 12)});
    tl.fromTo('#s4-fcard',
      { rotateY: -18, rotateX: 8, scale: 0.78, opacity: 0 },
      { rotateY: -6, rotateX: 2, scale: 1, opacity: 1, duration: 0.48, ease: 'back.out(1.4)' },
      ${r3(BEAT * 12)}
    );
    tl.fromTo(['#s4-m0', '#s4-m1', '#s4-m2'], { x: -30, opacity: 0 }, { x: 0, opacity: 1, stagger: 0.14, duration: 0.3, ease: 'expo.out' }, ${r3(BEAT * 12.6)});
    tl.to('#s4-partD', { opacity: 0, scale: 0.95, duration: 0.18 }, ${r3(BAR * 4 - 0.18)});
  `;
  return wrap('s4', SCENES[3].dur, '', html, js);
})();

// ===========================================================================
// SCENE 5 (22.857 - 28.571s): Turn your concepts -> into code} -> 3D Blueprints
// Mirrors Google 0:29 - 0:36
// ===========================================================================
const s5 = (() => {
  cue('s5', 0.0, 'snap');
  cue('s5', r3(BEAT * 3), 'pop');
  cue('s5', r3(BEAT * 6), 'drop-hit'); // into code}
  cue('s5', r3(BEAT * 8), 'whoosh-3d');

  const html = `
    <div class="ambient-bottom"></div>

    <!-- Part A: Turn your concepts -->
    <div id="s5-k1" class="center kt-big" style="opacity:0">
      <span>Turn your&nbsp;</span><span class="grad-text">concepts</span>
    </div>

    <!-- Part B: 3D tilted glowing prompt bar -->
    <div id="s5-p3d" class="stage3d" style="opacity:0">
      <div id="s5-pbox" class="glow-pill" style="width:1180px;height:142px;border-radius:36px;padding:0 44px;display:flex;align-items:center;justify-content:space-between">
        <span id="s5-ptype" style="font-size:38px;font-weight:500"></span>
        <span style="padding:12px 24px;border-radius:999px;background:rgba(124,102,220,0.28);border:1.5px solid rgba(156,122,255,0.65);font-size:22px;font-weight:600;color:#dfd4ff">Blueprints</span>
      </div>
    </div>

    <!-- Part C (Homage to Google 0:34!): into code} -->
    <div id="s5-k2" class="center kt-big" style="opacity:0">
      <span>into&nbsp;</span><span class="grad-text mono">code}</span>
    </div>

    <!-- Part D: 3D Tilted Interactive Blueprints Floorplan + Floating Ask Pill -->
    <div id="s5-bp3d" class="stage3d" style="opacity:0">
      <div id="s5-bp" class="glow-frame dots" style="width:1380px;height:780px;border-radius:28px;position:relative;overflow:hidden;background-color:#0d0d13;padding:42px">
        <div style="font-size:18px;color:#939fff;font-weight:600;letter-spacing:0.04em;text-transform:uppercase">Interactive Blueprint · Live Repo Graph</div>
        <svg class="abs" style="inset:0;width:100%;height:100%" viewBox="0 0 1380 780" fill="none">
          <path d="M 380 280 L 530 280" stroke="#6c8eff" stroke-width="3.5"/>
          <path d="M 850 280 L 1000 280" stroke="#9c7aff" stroke-width="3.5"/>
          <path d="M 690 380 L 690 480" stroke="#7c66dc" stroke-width="3.5"/>
        </svg>
        <div class="abs glow-frame" style="left:80px;top:190px;width:300px;padding:26px;border-radius:20px">
          <div style="font-size:24px;font-weight:600">Web App</div>
          <div style="font-size:16px;color:#9898ac;margin-top:6px">14 files · Canvas UI</div>
        </div>
        <div id="s5-node-main" class="abs glow-pill" style="left:530px;top:180px;width:320px;padding:28px;border-radius:22px">
          <div style="font-size:26px;font-weight:600;color:#ffffff">Main Server</div>
          <div style="font-size:16px;color:#c9bfff;margin-top:6px">9 files · Continuity checks</div>
        </div>
        <div class="abs glow-frame" style="left:1000px;top:190px;width:300px;padding:26px;border-radius:20px">
          <div style="font-size:24px;font-weight:600">Database</div>
          <div style="font-size:16px;color:#9898ac;margin-top:6px">SQLite + Snapshots</div>
        </div>
        <div class="abs glow-frame" style="left:530px;top:480px;width:320px;padding:26px;border-radius:20px">
          <div style="font-size:24px;font-weight:600">Scene Engine</div>
          <div style="font-size:16px;color:#9898ac;margin-top:6px">3 files · Rule runner</div>
        </div>

        <!-- Floating Ask Strata Pill (Homage to Google 0:36 Ask Gemini!) -->
        <div id="s5-ask" class="glow-pill abs" style="left:565px;top:375px;padding:18px 34px;border-radius:999px;display:flex;align-items:center;gap:14px;font-size:26px;font-weight:600">
          ${markBox(32)}
          <span>Ask Strata</span>
        </div>
      </div>
    </div>
  `;

  const txt = 'Map our architecture and spin up tasks';
  const js = `
    // Turn your concepts
    tl.fromTo('#s5-k1', { opacity: 0, y: 26 }, { opacity: 1, y: 0, duration: 0.34, ease: 'expo.out' }, 0.02);
    tl.to('#s5-k1', { opacity: 0, scale: 0.94, duration: 0.16 }, ${r3(BEAT * 2.8)});

    // 3D tilted prompt bar typing
    const str = ${JSON.stringify(txt)};
    const el = document.getElementById('s5-ptype');
    const st = { n: 0 };
    tl.set('#s5-p3d', { opacity: 1 }, ${r3(BEAT * 3)});
    tl.fromTo('#s5-pbox',
      { rotateY: -20, rotateX: 8, scale: 0.86, opacity: 0 },
      { rotateY: -9, rotateX: 4, scale: 1, opacity: 1, duration: 0.44, ease: 'expo.out' },
      ${r3(BEAT * 3)}
    );
    tl.to(st, { n: str.length, duration: 0.95, ease: 'none', onUpdate: () => { el.textContent = str.slice(0, Math.round(st.n)); } }, ${r3(BEAT * 3.2)});
    tl.to('#s5-p3d', { opacity: 0, scale: 1.08, duration: 0.18 }, ${r3(BEAT * 5.8)});

    // into code}
    tl.fromTo('#s5-k2', { opacity: 0, scale: 0.78 }, { opacity: 1, scale: 1, duration: 0.32, ease: 'back.out(1.7)' }, ${r3(BEAT * 6)});
    tl.to('#s5-k2', { opacity: 0, scale: 1.12, duration: 0.16 }, ${r3(BEAT * 7.8)});

    // 3D Blueprints Floorplan
    tl.set('#s5-bp3d', { opacity: 1 }, ${r3(BEAT * 8)});
    tl.fromTo('#s5-bp',
      { rotateY: 22, rotateX: 8, scale: 0.88, opacity: 0 },
      { rotateY: 10, rotateX: 4, scale: 0.96, opacity: 1, duration: 0.56, ease: 'expo.out' },
      ${r3(BEAT * 8)}
    );
    tl.fromTo('#s5-ask', { scale: 0.7, y: 24, opacity: 0 }, { scale: 1, y: 0, opacity: 1, duration: 0.34, ease: 'back.out(1.7)' }, ${r3(BEAT * 9.2)});
    tl.to('#s5-bp', { rotateY: 5, scale: 1.01, duration: 0.85, ease: 'power1.inOut' }, ${r3(BEAT * 9.5)});
    tl.to('#s5-bp3d', { opacity: 0, duration: 0.16 }, ${r3(BAR * 3 - 0.16)});
  `;
  return wrap('s5', SCENES[4].dur, '', html, js);
})();

// ===========================================================================
// SCENE 6 (28.571 - 32.381s): Hit Limit? Giant Glowing Toggle + 3D Floating PR Cards
// Direct Homage to Google 0:38 - 0:43 (Code|Preview toggle + Mercury 3D cards!)
// ===========================================================================
const s6 = (() => {
  cue('s6', 0.0, 'snap');
  cue('s6', r3(BEAT * 2), 'pop');
  cue('s6', r3(BEAT * 3.2), 'click-glow');
  cue('s6', r3(BEAT * 5), 'whoosh-3d');

  const html = `
    <div class="ambient-bottom"></div>

    <!-- Part A: Hit your limit? Switch models -->
    <div id="s6-k1" class="center kt-big" style="opacity:0">
      <span>Hit your limit?&nbsp;</span><span class="grad-text">Switch models</span>
    </div>

    <!-- Part B (Google 0:39 Homage!): Giant Glowing Segmented Toggle -->
    <div id="s6-toggle-wrap" class="center" style="opacity:0">
      <div id="s6-ring" class="pulse-ring"></div>
      <div id="s6-toggle" class="glow-pill" style="height:156px;padding:14px;border-radius:78px;display:flex;align-items:center;gap:14px;position:relative">
        <div id="s6-tab-claude" style="height:124px;padding:0 48px;border-radius:62px;display:flex;align-items:center;gap:14px;font-size:44px;font-weight:600;color:#9090a6;background:rgba(255,255,255,0.05)">
          <span>Claude · 4%</span>
        </div>
        <div id="s6-tab-codex" style="height:124px;padding:0 54px;border-radius:62px;display:flex;align-items:center;gap:16px;font-size:46px;font-weight:600;color:#ffffff;background:rgba(255,255,255,0.04)">
          <span id="s6-chk" style="opacity:0">${icon('check', 40, 2.8, '#fff')}</span>
          <span>Codex</span>
        </div>
      </div>
      <div id="s6-cur" class="cursor">${cursorSvg(62)}</div>
    </div>

    <!-- Part C (Google 0:42 Homage!): Floating 3D Luminous Task & PR Cards -->
    <div id="s6-cards3d" class="stage3d" style="opacity:0">
      <div id="s6-pair" style="display:flex;align-items:center;gap:48px;transform-style:preserve-3d">
        <!-- Left hero badge card (like Google's Hg Mercury tile!) -->
        <div class="glow-frame" style="width:450px;height:450px;border-radius:36px;padding:40px;display:flex;flex-direction:column;justify-content:space-between;background:linear-gradient(160deg,#181928,#0d0d14)">
          <div style="display:flex;justify-content:space-between;font-size:24px;color:#939fff;font-weight:600">
            <span>PR #81</span><span>Codex</span>
          </div>
          <div class="grad-text" style="font-size:132px;font-weight:700;letter-spacing:-0.05em;line-height:1">16/16</div>
          <div style="font-size:28px;font-weight:600;color:#f0f0f5">Checks passing · Merged</div>
        </div>
        <!-- Right details card -->
        <div class="glow-frame" style="width:680px;height:450px;border-radius:36px;padding:42px;display:flex;flex-direction:column;justify-content:space-between;background:linear-gradient(160deg,#171825,#0e0e15)">
          <div style="display:flex;align-items:center;gap:16px">
            <span style="width:44px;height:44px;border-radius:50%;background:${T.grad};display:flex;align-items:center;justify-content:center">${icon('git-merge', 24, 2.4, '#fff')}</span>
            <div>
              <div style="font-size:32px;font-weight:600">World state snapshots</div>
              <div style="font-size:19px;color:#9c9cb4">Handed off from Claude · Zero context lost</div>
            </div>
          </div>
          <div style="font-size:23px;line-height:1.55;color:#cfd0e2">
            Codex picked up the exact git worktree, read the shared Canvas spec, fixed the final 2 isolated tests, and merged pull request #81 automatically.
          </div>
          <div style="display:flex;gap:14px">
            <span style="padding:10px 18px;border-radius:999px;background:rgba(124,102,220,0.25);border:1px solid rgba(156,122,255,0.55);font-size:18px;font-weight:600">Same branch</span>
            <span style="padding:10px 18px;border-radius:999px;background:rgba(93,139,255,0.22);border:1px solid rgba(93,139,255,0.5);font-size:18px;font-weight:600">Zero copy-paste</span>
          </div>
        </div>
      </div>
    </div>
  `;

  const js = `
    // Part A: Hit your limit? Switch models
    tl.fromTo('#s6-k1', { opacity: 0, y: 24 }, { opacity: 1, y: 0, duration: 0.3, ease: 'expo.out' }, 0.02);
    tl.to('#s6-k1', { opacity: 0, scale: 0.94, duration: 0.16 }, ${r3(BEAT * 1.8)});

    // Part B: Giant Glowing Toggle + Click on Beat 3.2!
    tl.set('#s6-toggle-wrap', { opacity: 1 }, ${r3(BEAT * 2)});
    tl.fromTo('#s6-toggle', { scale: 0.72, opacity: 0 }, { scale: 1.06, opacity: 1, duration: 0.38, ease: 'back.out(1.7)' }, ${r3(BEAT * 2)});
    tl.set('#s6-cur', { x: 1320, y: 740, opacity: 0 }, ${r3(BEAT * 2)});
    tl.to('#s6-cur', { x: 1120, y: 548, opacity: 1, duration: 0.44, ease: 'power3.out' }, ${r3(BEAT * 2.15)});
    // Click Codex!
    tl.to('#s6-cur', { scale: 0.8, duration: 0.07 }, ${r3(BEAT * 3.2)});
    tl.to('#s6-cur', { scale: 1, duration: 0.14 }, ${r3(BEAT * 3.2 + 0.07)});
    tl.to('#s6-tab-codex', { background: '${T.grad}', boxShadow: '0 0 48px rgba(114,104,255,0.85)', duration: 0.24, ease: 'expo.out' }, ${r3(BEAT * 3.24)});
    tl.to('#s6-chk', { opacity: 1, duration: 0.2 }, ${r3(BEAT * 3.24)});
    tl.to('#s6-tab-claude', { opacity: 0.45, duration: 0.24 }, ${r3(BEAT * 3.24)});
    tl.fromTo('#s6-ring', { scale: 0.7, opacity: 0.95 }, { scale: 2.6, opacity: 0, duration: 0.56, ease: 'power2.out' }, ${r3(BEAT * 3.24)});
    tl.to('#s6-toggle-wrap', { opacity: 0, scale: 1.22, duration: 0.2 }, ${r3(BEAT * 4.8)});

    // Part C: Floating 3D Cards
    tl.set('#s6-cards3d', { opacity: 1 }, ${r3(BEAT * 5)});
    tl.fromTo('#s6-pair',
      { rotateY: -22, rotateX: 10, scale: 0.82, y: 60, opacity: 0 },
      { rotateY: -9, rotateX: 4, scale: 1, y: 0, opacity: 1, duration: 0.52, ease: 'expo.out' },
      ${r3(BEAT * 5)}
    );
    tl.to('#s6-pair', { rotateY: 4, scale: 1.05, duration: 0.8, ease: 'power1.inOut' }, ${r3(BEAT * 6.2)});
    tl.to('#s6-cards3d', { opacity: 0, duration: 0.14 }, ${r3(BAR * 2 - 0.14)});
  `;
  return wrap('s6', SCENES[5].dur, '', html, js);
})();

// ===========================================================================
// SCENE 7 (32.381 - 41.905s): RAPID-FIRE 5-BAR BEAT-CUT SHOWCASE MONTAGE!
// Direct Homage to Google 0:44 - 0:51 (docs / timelines / data / games / apps)
// ===========================================================================
const s7 = (() => {
  for (let i = 0; i < 5; i++) cue('s7', r3(BAR * i), 'montage-cut');

  const slides = [
    {
      label: 'canvas',
      bg: `
        <div class="dots" style="position:absolute;inset:0;background-color:#0d0d14">
          <div class="abs glow-frame" style="left:160px;top:170px;width:420px;height:260px;border-radius:22px;padding:28px"><div style="font-size:20px;color:#939fff">Note</div><div style="font-size:30px;font-weight:600;margin-top:10px">Multiplayer co-op ideas</div></div>
          <div class="abs glow-frame" style="right:170px;top:210px;width:460px;height:300px;border-radius:22px;padding:28px"><div style="font-size:20px;color:#b894ff">Wireframe</div><div style="height:170px;margin-top:16px;border-radius:14px;border:1.5px dashed rgba(156,122,255,0.5)"></div></div>
          <div class="abs glow-frame" style="left:460px;bottom:140px;width:440px;height:210px;border-radius:22px;padding:28px"><div style="font-size:20px;color:#939fff">Generated PDF</div><div style="font-size:26px;font-weight:600;margin-top:10px">world-charter.pdf</div></div>
        </div>`,
    },
    {
      label: 'agents',
      bg: `
        <div style="position:absolute;inset:0;background:#0c0c12;padding:110px 220px;display:flex;flex-direction:column;gap:28px">
          <div class="glow-frame" style="padding:30px 36px;border-radius:22px;width:820px"><div style="color:#939fff;font-size:18px;font-weight:600">Claude Opus 4.6</div><div style="font-size:26px;margin-top:8px">Drafted API schema and updated shared Context docs.</div></div>
          <div class="glow-frame" style="padding:30px 36px;border-radius:22px;width:820px;align-self:flex-end"><div style="color:#b894ff;font-size:18px;font-weight:600">Codex</div><div style="font-size:26px;margin-top:8px">Ran isolated test suite: 16/16 checks passing.</div></div>
          <div class="glow-frame" style="padding:30px 36px;border-radius:22px;width:760px"><div style="color:#6992ff;font-size:18px;font-weight:600">Gemini</div><div style="font-size:26px;margin-top:8px">Generated visual map assets and synced to Files.</div></div>
        </div>`,
    },
    {
      label: 'blueprints',
      bg: `
        <div class="dots" style="position:absolute;inset:0;background-color:#0b0c12">
          <svg class="abs" style="inset:0;width:100%;height:100%" viewBox="0 0 1920 1080" fill="none">
            <path d="M 480 420 L 780 420 M 1140 420 L 1440 420 M 960 540 L 960 720" stroke="#7c66dc" stroke-width="5"/>
          </svg>
          <div class="abs glow-frame" style="left:180px;top:320px;width:300px;height:200px;border-radius:22px;padding:28px;font-size:28px;font-weight:600">Web App</div>
          <div class="abs glow-pill" style="left:780px;top:300px;width:360px;height:240px;border-radius:24px;padding:30px;font-size:30px;font-weight:600">Main Server</div>
          <div class="abs glow-frame" style="left:1440px;top:320px;width:300px;height:200px;border-radius:22px;padding:28px;font-size:28px;font-weight:600">Database</div>
          <div class="abs glow-frame" style="left:780px;top:720px;width:360px;height:180px;border-radius:22px;padding:28px;font-size:28px;font-weight:600">Rule Engine</div>
        </div>`,
    },
    {
      label: 'tasks',
      bg: `
        <div style="position:absolute;inset:0;background:#0c0c12;padding:110px 130px;display:grid;grid-template-columns:repeat(4,1fr);gap:26px">
          ${['Backlog', 'In Progress', 'In Review', 'Done'].map((col, ci) => `
            <div style="background:#13131b;border:1px solid rgba(255,255,255,0.09);border-radius:20px;padding:24px;display:flex;flex-direction:column;gap:18px">
              <div style="font-size:22px;font-weight:600;color:${ci === 3 ? '#939fff' : '#b8b8cc'}">${col}</div>
              <div class="${ci >= 2 ? 'glow-frame' : ''}" style="padding:20px;border-radius:16px;background:#1a1a24;border:1px solid rgba(255,255,255,0.1);font-size:20px">T-4${ci + 1} · Isolated builds</div>
              <div style="padding:20px;border-radius:16px;background:#181822;border:1px solid rgba(255,255,255,0.08);font-size:20px;color:#9e9eb4">Assigned · Due Dec ${12 + ci}</div>
            </div>
          `).join('')}
        </div>`,
    },
    {
      label: 'drive sync',
      bg: `
        <div style="position:absolute;inset:0;background:#0c0c12;padding:130px 260px;display:flex;flex-direction:column;gap:20px">
          <div class="glow-pill" style="padding:22px 32px;border-radius:20px;font-size:26px;font-weight:600;display:flex;justify-content:space-between">
            <span>Google Drive · Two-way mirror</span><span style="color:#939fff">Synced just now</span>
          </div>
          ${['world-charter.pdf', 'Specs & Rulings/', 'Playtest Assets/', 'launch-checklist.md', 'combat-balance.csv'].map((f) => `
            <div class="glow-frame" style="padding:24px 32px;border-radius:18px;display:flex;justify-content:space-between;font-size:24px">
              <span>${f}</span><span style="color:#a496ff">✓ Synced</span>
            </div>
          `).join('')}
        </div>`,
    },
  ];

  const html = slides.map((sl, i) => `
    <div id="s7-sl-${i}" class="abs" style="inset:0;opacity:0;overflow:hidden">
      <div id="s7-bg-${i}" class="abs" style="inset:0;opacity:0.46;filter:blur(1.5px)">${sl.bg}</div>
      <div class="abs" style="inset:0;background:radial-gradient(circle at 50% 50%, rgba(0,0,0,0.42) 0%, rgba(0,0,0,0.78) 100%)"></div>
      <div id="s7-lbl-${i}" class="center">
        <span class="grad-text" style="font-size:112px;font-weight:700;letter-spacing:-0.04em;filter:drop-shadow(0 12px 40px rgba(0,0,0,0.9))">${sl.label}</span>
      </div>
    </div>
  `).join('');

  let js = '';
  slides.forEach((_, i) => {
    const t0 = r3(BAR * i);
    const tEnd = r3(BAR * (i + 1));
    js += `
      tl.set('#s7-sl-${i}', { opacity: 1 }, ${t0});
      tl.fromTo('#s7-bg-${i}', { scale: 1.02 }, { scale: 1.11, duration: ${r3(BAR)}, ease: 'none' }, ${t0});
      tl.fromTo('#s7-lbl-${i}', { scale: 0.84, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.24, ease: 'back.out(1.6)' }, ${t0});
      tl.set('#s7-sl-${i}', { opacity: 0 }, ${tEnd});
    `;
  });
  return wrap('s7', SCENES[6].dur, '', html, js);
})();

// ===========================================================================
// SCENE 8 (41.905 - 50.000s): Morphing Pill -> 3D Hero Swoop -> Light-Line CTA!
// Direct Homage to Google 0:52 - 0:59
// ===========================================================================
const s8 = (() => {
  cue('s8', 0.0, 'pop');
  cue('s8', r3(BEAT * 3.5), 'snap');
  cue('s8', r3(BEAT * 6), 'whoosh-3d');
  cue('s8', r3(BEAT * 10), 'line-wipe');
  cue('s8', r3(BEAT * 15), 'finale-hit');

  const html = `
    <div id="s8-amb" class="ambient-bottom" style="opacity:0.65"></div>

    <!-- Part A (Google 0:52 Homage!): Morphing Hero Pill "All in one space" -> "Strata" -->
    <div id="s8-pill-wrap" class="center">
      <div id="s8-pill" class="glow-pill" style="height:148px;padding:0 56px;border-radius:74px;display:flex;align-items:center;gap:24px">
        ${markBox(62)}
        <span id="s8-ptxt" style="font-size:58px;font-weight:600;letter-spacing:-0.03em;white-space:nowrap">All in one space</span>
      </div>
    </div>

    <!-- Part B (Google 0:55 Homage!): Fast 3D Workspace Swoop -->
    <div id="s8-hero3d" class="stage3d" style="opacity:0">
      <div id="s8-desk">${strataDesktopHtml('Hello, team.', 'Free & open source · Self-host or Cloud')}</div>
    </div>

    <!-- Part C (Google 0:57 Homage!): Razor-Thin Horizontal Light Line -> Final CTA -->
    <div id="s8-line" class="abs" style="left:0;right:0;top:540px;height:2px;background:linear-gradient(90deg,transparent 0%,rgba(130,146,255,0.85) 30%,rgba(177,140,255,0.95) 50%,rgba(130,146,255,0.85) 70%,transparent 100%);transform:scaleX(0);opacity:0"></div>

    <div id="s8-cta" class="center" style="flex-direction:column;gap:22px;opacity:0">
      <div class="kt-big" style="font-size:84px">
        <span>Try&nbsp;</span><span class="grad-text">Strata</span><span>&nbsp;today.</span>
      </div>
      <div style="font-size:38px;font-weight:500;letter-spacing:-0.015em;color:#b8b8cc">
        Free &amp; open source · Self-host or Cloud
      </div>
    </div>
  `;

  const js = `
    // Part A: Morphing Pill ("All in one space" -> erase -> "Strata")
    const pEl = document.getElementById('s8-ptxt');
    const sA = 'All in one space';
    const sB = 'Strata';
    const m1 = { n: sA.length };
    const m2 = { n: 0 };
    tl.fromTo('#s8-pill', { scale: 0.72, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.36, ease: 'back.out(1.6)' }, 0.02);
    // Erase "All in one space" rapidly
    tl.to(m1, { n: 0, duration: 0.42, ease: 'power2.in', onUpdate: () => { pEl.textContent = sA.slice(0, Math.round(m1.n)); } }, ${r3(BEAT * 2.5)});
    // Type "Strata" on the beat!
    tl.to(m2, { n: sB.length, duration: 0.32, ease: 'power2.out', onUpdate: () => { pEl.textContent = sB.slice(0, Math.round(m2.n)); } }, ${r3(BEAT * 3.5)});
    tl.to('#s8-pill', { scale: 1.08, duration: 0.24, ease: 'back.out(1.8)' }, ${r3(BEAT * 3.8)});
    tl.to('#s8-pill-wrap', { scale: 0.65, opacity: 0, duration: 0.22, ease: 'power3.in' }, ${r3(BEAT * 5.7)});

    // Part B: Dramatic 3D Workspace Swoop -> Snap Shut into Horizontal Line
    tl.set('#s8-hero3d', { opacity: 1 }, ${r3(BEAT * 6)});
    tl.fromTo('#s8-desk',
      { rotateY: 20, rotateX: 6, scale: 0.88, opacity: 0 },
      { rotateY: 0, rotateX: 0, scale: 0.94, opacity: 1, duration: 0.68, ease: 'expo.out' },
      ${r3(BEAT * 6)}
    );
    // Collapse vertically to razor thin line!
    tl.to('#s8-desk', { scaleY: 0.005, scaleX: 1.15, opacity: 0, duration: 0.34, ease: 'expo.in' }, ${r3(BEAT * 9.25)});
    tl.set('#s8-line', { opacity: 1 }, ${r3(BEAT * 9.85)});
    tl.fromTo('#s8-line', { scaleX: 0.15, opacity: 1 }, { scaleX: 1, opacity: 0.85, duration: 0.26, ease: 'expo.out' }, ${r3(BEAT * 9.85)});
    tl.to('#s8-line', { opacity: 0, duration: 0.45 }, ${r3(BEAT * 10.6)});

    // Part C: Final CTA reveals crisply from the light line
    tl.fromTo('#s8-cta', { opacity: 0, scale: 0.92, y: 12 }, { opacity: 1, scale: 1, y: 0, duration: 0.44, ease: 'expo.out' }, ${r3(BEAT * 10.15)});
  `;
  return wrap('s8', SCENES[7].dur, '', html, js);
})();

const compDir = path.join(here, 'compositions');
fs.mkdirSync(compDir, { recursive: true });
for (const [name, content] of [
  ['s1', s1], ['s2', s2], ['s3', s3], ['s4', s4],
  ['s5', s5], ['s6', s6], ['s7', s7], ['s8', s8],
]) {
  fs.writeFileSync(path.join(compDir, `${name}.html`), content);
}

const index = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=1920, height=1080" />
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@500;600&display=swap" rel="stylesheet" />
    <script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>
    <style>
      * { margin: 0; padding: 0; box-sizing: border-box; }
      html, body { margin: 0; width: 1920px; height: 1080px; overflow: hidden; background: #000000; }
      #root { width: 1920px; height: 1080px; background: #000000; font-family: 'Inter', sans-serif; }
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="${TOTAL}" data-width="1920" data-height="1080">
      ${SCENES.map((s) => `<div id="${s.id}" data-composition-id="${s.id}" data-composition-src="compositions/${s.id}.html" data-start="${s.start}" data-duration="${s.dur}" data-track-index="1" data-track-kind="graphics" data-width="1920" data-height="1080"></div>`).join('\n      ')}
      <audio id="bed" class="clip" src="assets/audio/strata-bed.wav" data-start="0" data-duration="${TOTAL}" data-track-index="2" data-volume="1"></audio>
    </div>
    <script>
      const tl = gsap.timeline({ paused: true });
      window.__timelines["main"] = tl;
    </script>
  </body>
</html>
`;
fs.writeFileSync(path.join(here, 'index.html'), index);
fs.writeFileSync(path.join(here, 'events.json'), JSON.stringify({ bpm: BPM, beat: BEAT, bar: BAR, total: TOTAL, scenes: SCENES, cues }, null, 2));
console.log(`built v3: ${SCENES.length} scenes (${TOTAL}s @ ${BPM} BPM), ${cues.length} cues`);
