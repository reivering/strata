// Generates the Strata launch film (HyperFrames) from shared parts so every scene uses the same
// tokens, icons, logo and layout as the real app in ../../src. Run: node build.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const ICONS = JSON.parse(fs.readFileSync(path.join(here, 'icons.json'), 'utf8'));

// Real tokens from src/index.css (.dark)
const T = {
  canvas: '#0a0a0b', sidebar: '#0e0e10', surface: '#141416', elevated: '#1b1b1e', subtle: '#212126',
  hair: 'rgba(255,255,255,0.07)', strong: 'rgba(255,255,255,0.14)', selected: 'rgba(255,255,255,0.07)',
  ink: '#ededef', ink2: '#9898a2', ink3: '#777781', accent: '#7c66dc', dot: 'rgba(255,255,255,0.08)',
};

// Scene slots (seconds). The film is 38.5 s so the 38 s audit frame lands on the held end card.
const SCENES = [
  { id: 's1', start: 0, dur: 5 },
  { id: 's2', start: 5, dur: 6 },
  { id: 's3', start: 11, dur: 8 },
  { id: 's4', start: 19, dur: 6 },
  { id: 's5', start: 25, dur: 8 },
  { id: 's6', start: 33, dur: 5.5 },
];
const TOTAL = 38.5;
const offset = Object.fromEntries(SCENES.map((s) => [s.id, s.start]));

// Sound cues, collected while building scenes (global seconds).
const cues = [];
const cue = (scene, t, kind) => cues.push({ t: +(offset[scene] + t).toFixed(3), kind });

const icon = (n, size = 20, sw = 1.5, color = 'currentColor') =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" style="flex:none">${ICONS[n]}</svg>`;

const logoPaths = (prefix = '') => `
  <path ${prefix ? `id="${prefix}-l1"` : ''} d="M2 4.5L8 2L14 4.5L8 7L2 4.5Z" fill="white"/>
  <path ${prefix ? `id="${prefix}-l2"` : ''} d="M2 8L8 10.5L14 8" stroke="white" stroke-opacity="0.8" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
  <path ${prefix ? `id="${prefix}-l3"` : ''} d="M2 11.2L8 13.7L14 11.2" stroke="white" stroke-opacity="0.55" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`;

const mark = (size, id = '', prefix = '') =>
  `<div ${id ? `id="${id}"` : ''} class="mark" style="width:${size}px;height:${size}px;border-radius:${Math.round(size * 0.25)}px"><svg width="${Math.round(size * 0.58)}" height="${Math.round(size * 0.58)}" viewBox="0 0 16 16" fill="none">${logoPaths(prefix)}</svg></div>`;

const cursorSvg = (w = 44) =>
  `<svg width="${w}" height="${Math.round(w * 1.27)}" viewBox="0 0 22 28"><path d="M2 2 L2 22 L7.5 17 L11 25.5 L14.5 24 L11 15.8 L18.5 15.8 Z" fill="${T.ink}" stroke="${T.canvas}" stroke-width="1.4" stroke-linejoin="round"/></svg>`;

const BASE_CSS = `
  #root { position:absolute; inset:0; overflow:hidden; background:${T.canvas}; color:${T.ink}; font-family:'Inter',sans-serif; -webkit-font-smoothing:antialiased; }
  #root * { box-sizing:border-box; }
  .abs { position:absolute; }
  .mono { font-family:'JetBrains Mono',monospace; }
  .tab { font-variant-numeric: tabular-nums; }
  .mark { position:absolute; background:${T.accent}; display:flex; align-items:center; justify-content:center; }
  .cursor { position:absolute; left:0; top:0; z-index:60; }
  .ring { position:absolute; left:0; top:0; width:64px; height:64px; margin:-32px 0 0 -32px; border:2px solid rgba(237,237,239,0.5); border-radius:50%; opacity:0; z-index:59; }
  .kt { position:absolute; font-weight:600; letter-spacing:-0.025em; line-height:1.12; color:${T.ink}; white-space:nowrap; }
  .kt .dim { color:${T.ink2}; }
  .btn { display:flex; align-items:center; justify-content:center; gap:8px; border-radius:12px; font-weight:500; white-space:nowrap; }
  .btn-p { background:${T.ink}; color:${T.canvas}; }
  .btn-s { background:${T.surface}; color:${T.ink}; border:1px solid ${T.hair}; }
  .hair { border:1px solid ${T.hair}; }
  .dots { background-image: radial-gradient(${T.dot} 1.6px, transparent 1.7px); background-size: 26px 26px; }
`;

/** A cursor plus one click ring per click. Returns html and a function that writes its tweens. */
function makeCursor(scene, id, { w = 44 } = {}) {
  const clicks = [];
  const path = [];
  return {
    move(t, x, y, d = 0.35, ease = 'power2.inOut') {
      path.push({ t, x, y, d, ease });
      return this;
    },
    click(t, x, y, sound = 'click') {
      clicks.push({ t, x, y });
      cue(scene, t, sound);
      return this;
    },
    html() {
      return `<div id="${id}" class="cursor" data-layout-ignore>${cursorSvg(w)}</div>` +
        clicks.map((c, i) => `<div id="${id}-r${i}" class="ring" data-layout-ignore></div>`).join('');
    },
    js(start) {
      const tip = w * 0.09;
      let s = `tl.set('#${id}', { x: ${start.x - tip}, y: ${start.y - tip}, opacity: ${start.opacity ?? 1} }, 0);\n`;
      for (const p of path) s += `tl.to('#${id}', { x: ${p.x - tip}, y: ${p.y - tip}, duration: ${p.d}, ease: '${p.ease}' }, ${p.t});\n`;
      clicks.forEach((c, i) => {
        s += `tl.to('#${id}', { scale: 0.84, duration: 0.07, ease: 'power2.out', transformOrigin: '10% 8%' }, ${c.t});\n`;
        s += `tl.to('#${id}', { scale: 1, duration: 0.14, ease: 'power2.out' }, ${c.t + 0.07});\n`;
        s += `tl.set('#${id}-r${i}', { x: ${c.x}, y: ${c.y} }, 0);\n`;
        s += `tl.fromTo('#${id}-r${i}', { scale: 0.35, opacity: 0.7 }, { scale: 1.25, opacity: 0, duration: 0.42, ease: 'power2.out', immediateRender: false }, ${c.t});\n`;
      });
      return s;
    },
  };
}

/** Teammate presence cursor with a name pill. */
const peerHtml = (id, name) =>
  `<div id="${id}" class="abs" style="left:0;top:0;z-index:40" data-layout-ignore>${cursorSvg(30)}<div style="position:absolute;left:24px;top:30px;padding:4px 10px;border-radius:7px;background:${T.elevated};border:1px solid ${T.strong};font-size:16px;font-weight:500;color:${T.ink};white-space:nowrap">${name}</div></div>`;

// ---------- Shared app chrome (sizes are the real app's at 1.3x) ----------
const NAV = [
  ['canvas', 'Canvas', 'workflow'],
  ['agents', 'Agents', 'message-square'],
  ['context', 'Context', 'file-text'],
  ['blueprints', 'Blueprints', 'layers'],
  ['tasks', 'Tasks', 'kanban'],
  ['files', 'Files', 'folder'],
  ['feedback', 'Feedback', 'inbox'],
];

function sidebar(project, active, counts = {}) {
  const items = NAV.map(([key, label, ic], i) => {
    const on = key === active;
    return `<div class="abs" style="left:14px;top:${196 + i * 48}px;width:272px;height:44px;border-radius:10px;display:flex;align-items:center;gap:14px;padding:0 14px;${on ? `background:${T.selected};color:${T.ink}` : `color:${T.ink2}`};font-size:18px;font-weight:${on ? 500 : 400}">${icon(ic, 21)}<span>${label}</span>${counts[key] ? `<span class="tab mono" style="margin-left:auto;font-size:15px;color:${T.ink3}">${counts[key]}</span>` : ''}</div>`;
  }).join('');
  return `<div class="abs" style="left:0;top:0;width:300px;height:1080px;background:${T.sidebar};border-right:1px solid ${T.hair}">
    ${mark(32).replace('class="mark"', 'class="mark" ').replace('style="', 'style="left:22px;top:20px;')}
    <div class="abs" style="left:66px;top:22px;font-size:21px;font-weight:600;line-height:28px">Strata</div>
    <div class="abs hair" style="left:16px;top:76px;width:268px;height:54px;border-radius:12px;background:${T.surface};display:flex;align-items:center;justify-content:space-between;padding:0 16px;font-size:18px;font-weight:500">${project}${icon('chevron-down', 18)}</div>
    <div class="abs" style="left:28px;top:160px;font-size:15px;color:${T.ink3}">Workspace</div>
    ${items}
    <div class="abs" style="left:28px;top:930px;font-size:17px;color:${T.ink2};display:flex;gap:12px;align-items:center">${icon('workflow', 19)}Setup guide</div>
    <div class="abs" style="left:28px;top:972px;font-size:17px;color:${T.ink2};display:flex;gap:12px;align-items:center;width:250px">${icon('link-2', 19)}Connectors<span class="tab mono" style="margin-left:auto;font-size:15px;color:${T.ink3}">3</span></div>
    <div class="abs" style="left:22px;top:1018px;display:flex;gap:12px;align-items:center;font-size:17px;width:256px"><div style="width:34px;height:34px;border-radius:50%;background:${T.subtle};border:1px solid ${T.hair};display:flex;align-items:center;justify-content:center;font-size:13px;color:${T.ink2}">JM</div>Jaime<span style="margin-left:auto;color:${T.ink3};font-size:15px">Product</span></div>
  </div>`;
}

const topbar = (crumb, right = '') =>
  `<div class="abs" style="left:300px;top:0;width:1620px;height:64px;border-bottom:1px solid ${T.hair};display:flex;align-items:center;padding:0 32px;gap:12px;font-size:19px">
    <span style="color:${T.ink2}">${crumb[0]}</span><span style="color:${T.ink3}">/</span><span style="font-weight:500">${crumb[1]}</span>
    <div style="margin-left:auto;display:flex;gap:10px">${right}</div>
  </div>`;

const tbtn = (ic, label) =>
  `<div class="btn btn-s" style="height:40px;padding:0 14px;font-size:16px;border-radius:10px;color:${T.ink2}">${icon(ic, 17)}${label}</div>`;

// ---------- Canvas cards ----------
function canvasCard({ id, x, y, w, author, kind, title, body, preview = '', footer = true, style = '' }) {
  return `<div id="${id}" class="abs" style="left:${x}px;top:${y}px;width:${w}px;border-radius:16px;background:${T.surface};border:1px solid ${T.hair};padding:18px;${style}">
    <div style="display:flex;justify-content:space-between;font-size:15px;color:${T.ink2}"><span>${author}</span><span>${kind}</span></div>
    <div style="margin-top:10px;font-size:19px;font-weight:500;line-height:1.3">${title}</div>
    ${preview}
    <div style="margin-top:12px;font-size:16px;color:${T.ink2};line-height:1.5">${body}</div>
    ${footer ? `<div style="margin-top:14px;padding-top:12px;border-top:1px solid ${T.hair};display:flex;align-items:center;gap:18px;font-size:15px;color:${T.ink2}"><span style="display:flex;gap:6px;align-items:center" class="tab">${icon('thumbs-up', 17)}3</span><span style="display:flex;gap:6px;align-items:center" class="tab">${icon('message-square', 17)}1</span><span style="margin-left:auto;display:flex;gap:6px;align-items:center">${icon('link-2', 17)}Link</span></div>` : ''}
  </div>`;
}

const factionMap = (id) => `<div id="${id}" style="margin-top:12px;border-radius:10px;background:${T.canvas};border:1px solid ${T.hair};padding:12px;height:178px;position:relative">
  <div class="mono" style="display:flex;justify-content:space-between;font-size:13px;color:${T.ink2}"><span>map / ashen-reach</span><span class="tab">3 factions</span></div>
  <div style="position:absolute;left:12px;top:40px;width:210px;height:124px;border-radius:8px;background:${T.surface};border:1px solid ${T.hair}">
    <svg viewBox="0 0 180 106" width="210" height="124">
      <path class="draw" pathLength="1" d="M 22 74 Q 70 22 118 50 T 164 30" fill="none" stroke="${T.strong}" stroke-width="1.4" stroke-dasharray="1" stroke-dashoffset="0"/>
      <circle cx="24" cy="74" r="6" fill="${T.accent}"/><circle cx="98" cy="40" r="5" fill="${T.ink2}"/><circle cx="156" cy="32" r="5" fill="${T.ink3}"/>
      <text x="10" y="96" fill="${T.ink2}" font-size="9" font-family="JetBrains Mono">Salt Guild</text>
      <text x="80" y="24" fill="${T.ink2}" font-size="9" font-family="JetBrains Mono">Iron Ward</text>
    </svg>
  </div>
  <div style="position:absolute;right:12px;top:40px;width:104px;height:124px;border-radius:8px;background:${T.surface};border:1px solid ${T.hair};padding:10px">
    <div style="height:7px;width:52px;border-radius:3px;background:${T.subtle}"></div>
    ${[100, 80, 90, 70, 100].map((p) => `<div style="height:6px;width:${p}%;border-radius:3px;background:${T.subtle};opacity:.7;margin-top:9px"></div>`).join('')}
  </div>
</div>`;

const skeleton = (id, label) => `<div id="${id}" style="position:absolute;left:18px;right:18px;top:94px;height:178px;border-radius:10px;background:${T.canvas};border:1px solid ${T.hair};padding:14px">
  <div class="mono" style="font-size:13px;color:${T.ink2}">${label}</div>
  ${[75, 100, 66, 90].map((p) => `<div class="sk" style="height:8px;width:${p}%;border-radius:4px;background:${T.subtle};margin-top:14px"></div>`).join('')}
</div>`;

// ---------- Scene file wrapper ----------
function sceneFile(id, css, html, js) {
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
</template>
`;
}

const typeChars = (sel, start, step, ir = true) =>
  `(function(){ const el = document.querySelector('${sel}'); const text = el.getAttribute('data-text'); el.innerHTML = text.split('').map((c) => '<span class="ch" style="opacity:0">' + (c === ' ' ? ' ' : c.replace('<','&lt;')) + '</span>').join(''); tl.to(el.querySelectorAll('.ch'), { opacity: 1, duration: 0.01, stagger: ${step}, ease: 'none' }, ${start}); })();\n`;

// =====================================================================
// Scene 1: fragmented chaos -> quiet reset
// =====================================================================
function scene1() {
  const wins = [
    { id: 'w1', x: 140, y: 100, w: 560, h: 300, r: -5, t: 'NOW.md (stale)', body: `<div class="mono" style="font-size:21px;line-height:1.75"><div>## Now</div><div style="color:${T.ink2}">- [x] tick clock</div><div style="color:${T.ink2}">- [ ] snapshots, see chat thread</div><div style="color:${T.ink2}">- [ ] ask Nuha about the 0 HP rule</div><div style="color:${T.ink3}">last edited 9 days ago</div></div>` },
    { id: 'w2', x: 1170, y: 84, w: 600, h: 320, r: 4, t: 'Trello', body: `<div style="display:flex;gap:14px">${['To do', 'Doing', 'Done'].map((c, i) => `<div style="flex:1;border-radius:10px;background:${T.surface};padding:12px"><div style="font-size:18px;color:${T.ink2};margin-bottom:10px">${c}</div>${[0, 1, 2].slice(0, 3 - i).map(() => `<div style="height:44px;border-radius:8px;background:${T.subtle};margin-top:8px"></div>`).join('')}</div>`).join('')}</div>` },
    { id: 'w3', x: 690, y: 380, w: 540, h: 350, r: -2, t: 'Google Doc', body: `<div style="font-size:25px;font-weight:600">Combat spec v7 FINAL (2)</div>${[96, 88, 92, 70].map((p) => `<div style="height:10px;width:${p}%;border-radius:5px;background:${T.subtle};margin-top:16px"></div>`).join('')}<div style="margin-top:20px;display:inline-block;padding:8px 12px;border-radius:9px;background:${T.surface};border:1px solid ${T.strong};font-size:18px;color:${T.ink2}">Is this still current?</div>` },
    { id: 'w4', x: 160, y: 590, w: 580, h: 300, r: 3, t: 'Downloads/handoff.md', body: `<div class="mono" style="font-size:20px;line-height:1.8;color:${T.ink2}"><div style="color:${T.ink}">Paste this into Codex:</div><div>Context: NOW.md, Trello, the doc</div><div>Branch: wp6/world-persistence</div><div>Tests: 14/16, ask Claude why</div></div>` },
    { id: 'w5', x: 1220, y: 560, w: 600, h: 330, r: -3, t: 'Terminal', body: `<div class="mono" style="font-size:20px;line-height:1.8"><div>$ claude -p "summarize handoff.md"</div><div style="color:${T.ink2}">Reading 4 files</div><div>$ codex exec "continue from summary"</div><div style="color:${T.ink2}">error: missing context for T-41</div></div>` },
  ];
  const winHtml = wins.map((w) => `<div id="s1-${w.id}" class="abs" style="left:${w.x}px;top:${w.y}px;width:${w.w}px;height:${w.h}px;border-radius:16px;background:${T.elevated};border:1px solid ${T.strong};overflow:hidden" data-layout-allow-overlap>
      <div style="height:46px;border-bottom:1px solid ${T.hair};display:flex;align-items:center;gap:8px;padding:0 16px;background:${T.surface}"><i style="width:11px;height:11px;border-radius:50%;background:${T.subtle}"></i><i style="width:11px;height:11px;border-radius:50%;background:${T.subtle}"></i><i style="width:11px;height:11px;border-radius:50%;background:${T.subtle}"></i><span class="mono" style="margin-left:10px;font-size:18px;color:${T.ink2}">${w.t}</span></div>
      <div style="padding:18px 22px">${w.body}</div></div>`).join('\n');

  const cur = makeCursor('s1', 's1-cur')
    .move(0.05, 430, 300, 0.3)
    .click(0.38, 430, 300, 'tick')
    .move(0.5, 1430, 700, 0.42)
    .click(0.95, 1430, 700, 'tick')
    .move(1.08, 1420, 230, 0.32)
    .click(1.42, 1420, 230, 'tick');

  const html = `${winHtml}
    <div id="s1-p1" class="abs" style="left:470px;top:330px;padding:10px 16px;border-radius:10px;background:${T.subtle};border:1px solid ${T.strong};font-size:19px;opacity:0" data-layout-allow-overlap>Copied 2,431 characters</div>
    <div id="s1-p2" class="abs" style="left:1470px;top:730px;padding:10px 16px;border-radius:10px;background:${T.subtle};border:1px solid ${T.strong};font-size:19px;opacity:0" data-layout-allow-overlap>Pasted into Codex</div>
    <div id="s1-p3" class="abs" style="left:1460px;top:260px;padding:10px 16px;border-radius:10px;background:${T.subtle};border:1px solid ${T.strong};font-size:19px;opacity:0" data-layout-allow-overlap>Moved card to Doing</div>
    ${cur.html()}
    <div id="s1-markwrap" class="abs" style="left:894px;top:300px;width:132px;height:132px">${mark(132)}</div>
    <div id="s1-head" class="kt" style="left:0;width:1920px;top:520px;text-align:center;font-size:76px;white-space:normal">
      <div class="line1" data-text="Stop being the message bus"></div>
      <div class="line2" data-text="for your AI agents."><span></span></div>
    </div>
    <div id="s1-caret" class="abs" style="left:1352px;top:622px;width:5px;height:74px;background:${T.ink};opacity:0"></div>`;

  let js = '';
  // Windows: three on screen at frame 0, two pop in, then everything drifts.
  wins.forEach((w, i) => {
    const pop = [0, 0, 0, 0.12, 0.24][i];
    js += `tl.fromTo('#s1-${w.id}', { rotation: ${w.r}, scale: ${pop ? 0.9 : 1}, opacity: ${pop ? 0 : 1} }, { rotation: ${w.r}, scale: 1, opacity: 1, duration: ${pop ? 0.22 : 0.01}, ease: 'back.out(1.6)' }, ${pop});\n`;
    js += `tl.to('#s1-${w.id}', { y: ${i % 2 ? 10 : -10}, duration: 1.5, ease: 'sine.inOut' }, 0.05);\n`;
    if (pop) cue('s1', pop, 'pop');
  });
  js += `tl.fromTo('#s1-p1', { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: 0.16 }, 0.42);\n`;
  js += `tl.to('#s1-p1', { opacity: 0, duration: 0.2 }, 0.9);\n`;
  js += `tl.fromTo('#s1-p2', { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: 0.16 }, 0.99);\n`;
  js += `tl.to('#s1-p2', { opacity: 0, duration: 0.2 }, 1.42);\n`;
  js += `tl.fromTo('#s1-p3', { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: 0.16 }, 1.46);\n`;
  js += `tl.to('#s1-p3', { opacity: 0, duration: 0.15 }, 1.62);\n`;
  js += cur.js({ x: 760, y: 260 });
  js += `tl.to('#s1-cur', { opacity: 0, duration: 0.15 }, 1.6);\n`;
  // Implode into the mark.
  wins.forEach((w, i) => {
    const dx = 960 - (w.x + w.w / 2);
    const dy = 366 - (w.y + w.h / 2);
    js += `tl.to('#s1-${w.id}', { x: ${dx}, y: ${dy}, scale: 0.06, rotation: 0, duration: 0.5, ease: 'power3.in' }, ${1.66 + i * 0.035});\n`;
    js += `tl.to('#s1-${w.id}', { opacity: 0, duration: 0.12, ease: 'none' }, ${2.06 + i * 0.035});\n`;
  });
  cue('s1', 1.66, 'whoosh-in');
  js += `tl.fromTo('#s1-markwrap', { scale: 0.25, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.5, ease: 'back.out(1.8)' }, 2.1);\n`;
  cue('s1', 2.12, 'reveal');
  js += typeChars('#s1-head .line1', 2.5, 0.026);
  js += typeChars('#s1-head .line2', 2.5 + 26 * 0.026 + 0.08, 0.026, false);
  const typed = 2.5 + 26 * 0.026 + 0.08 + 19 * 0.026;
  js += `tl.set('#s1-caret', { opacity: 1 }, ${typed.toFixed(2)});\n`;
  for (let k = 0; k < 3; k++) {
    js += `tl.set('#s1-caret', { opacity: 0 }, ${(typed + 0.3 + k * 0.5).toFixed(2)});\n`;
    js += `tl.set('#s1-caret', { opacity: 1 }, ${(typed + 0.55 + k * 0.5).toFixed(2)});\n`;
  }
  js += `tl.to(['#s1-head', '#s1-caret', '#s1-markwrap'], { opacity: 0, y: -24, duration: 0.35, ease: 'power2.in' }, 4.6);\n`;
  return sceneFile('s1', '', html, js);
}

// =====================================================================
// Scene 2: one-click setup (real onboarding copy)
// =====================================================================
function scene2() {
  const C = { x: 900, y: 150, w: 880, h: 720 };
  const btnX = C.x + 36 + 808 - 24 - 105; // centre of a 210px button
  const rowY = (i) => C.y + 76 + 196 + 50 + i * 100;
  const contX = C.x + 36 + 808 - 80;
  const contY = C.y + 76 + 532 + 26;

  const row = (i, name, sub, btnId, label) => `<div class="abs" style="left:0;top:${i * 100}px;width:808px;height:100px;${i ? `border-top:1px solid ${T.hair};` : ''}">
      <div class="abs" style="left:24px;top:22px;font-size:20px;font-weight:500">${name}</div>
      <div class="abs" style="left:24px;top:54px;font-size:17px;color:${T.ink2};width:540px;white-space:nowrap">${sub}</div>
      <div id="${btnId}" class="btn abs" style="right:24px;top:26px;width:210px;height:48px;font-size:18px;background:${T.ink};color:${T.canvas};border:1px solid transparent">
        <span class="off" style="position:absolute">${label}</span>
        <span class="on" style="position:absolute;display:flex;align-items:center;gap:8px;opacity:0;color:${T.ink}">${icon('check', 19)}Connected</span>
      </div>
    </div>`;
  const pane = (id, title, para, rows, footLeft) => `<div id="${id}" class="abs" style="left:36px;top:76px;width:808px;height:620px">
      <div class="abs" style="top:36px;font-size:28px;font-weight:600">${title}</div>
      <div class="abs" style="top:84px;width:808px;font-size:19px;line-height:29px;color:${T.ink2}">${para}</div>
      <div class="abs" style="top:196px;width:808px;height:300px;border-radius:18px;background:${T.surface};border:1px solid ${T.hair};overflow:hidden">${rows}</div>
      <div class="abs" style="top:532px;width:808px;height:52px">${footLeft}</div>
    </div>`;
  const count = [0, 1, 2, 3].map((n) => `<span id="s2-c${n}" class="abs tab" style="left:0;top:14px;font-size:18px;color:${T.ink2};opacity:${n ? 0 : 1}">${n} of 3 providers signed in</span>`).join('');
  const p1 = pane('s2-p1', 'Connect your AI accounts',
    'Strata detects the Claude, Codex and Gemini CLIs you are already signed in to and runs them inside your workspace on your existing plans. API keys work as a fallback.',
    row(0, 'Claude', 'Signed-in Claude Code CLI session, or an Anthropic API key', 's2-b1', 'Use CLI session') +
      row(1, 'ChatGPT / Codex', 'Signed-in Codex CLI session, or an OpenAI API key', 's2-b2', 'Use CLI session') +
      row(2, 'Gemini', 'Signed-in Gemini CLI session, or a Gemini API key', 's2-b3', 'Use CLI session'),
    `${count}<div id="s2-cont" class="btn btn-p abs" style="right:0;top:0;width:160px;height:52px;font-size:19px">Continue</div>`);
  const p2 = pane('s2-p2', 'Connect repos and cloud files',
    'Link GitHub for pull requests and direct merges, and mirror a Google Drive or SharePoint folder into your Files tab. You can change these anytime in Connectors.',
    row(0, 'GitHub', 'Repository scanning, branches, CI status and pull request merges', 's2-b4', 'Use CLI session') +
      row(1, 'Google Drive', 'Two-way mirror between Strata Files and a Google Drive folder', 's2-b5', 'Sign in') +
      row(2, 'SharePoint / OneDrive', 'Two-way mirror for a SharePoint or OneDrive library', 's2-b6', 'Sign in'),
    `<span class="abs" style="left:0;top:14px;font-size:18px;color:${T.ink2}">Back</span><div class="btn btn-p abs" style="right:0;top:0;width:160px;height:52px;font-size:19px">Continue</div>`);

  const cur = makeCursor('s2', 's2-cur')
    .move(0.7, btnX, rowY(0), 0.4, 'power3.out')
    .click(1.15, btnX, rowY(0))
    .move(1.32, btnX, rowY(1), 0.3)
    .click(1.68, btnX, rowY(1))
    .move(1.85, btnX, rowY(2), 0.3)
    .click(2.2, btnX, rowY(2))
    .move(2.38, contX, contY, 0.32)
    .click(2.76, contX, contY)
    .move(3.2, btnX, rowY(0), 0.32)
    .click(3.6, btnX, rowY(0))
    .move(3.78, btnX, rowY(1), 0.3)
    .click(4.15, btnX, rowY(1))
    .move(4.45, 1380, 1000, 0.6, 'power2.in');

  const html = `
    <div id="s2-grid" class="abs dots" style="inset:0;opacity:0"></div>
    <div id="s2-kt1" class="kt" style="left:120px;top:430px;font-size:54px">Connect your agents once.</div>
    <div id="s2-kt2" class="kt" style="left:120px;top:496px;font-size:54px;color:${T.ink2}">Keep your plans.</div>
    <div id="s2-card" class="abs" style="left:${C.x}px;top:${C.y}px;width:${C.w}px;height:${C.h}px;border-radius:24px;background:${T.elevated};border:1px solid ${T.strong};overflow:hidden">
      <div class="abs" style="left:0;top:0;width:${C.w}px;height:76px;border-bottom:1px solid ${T.hair}">
        ${mark(36).replace('style="', 'style="left:36px;top:20px;')}
        <div class="abs" style="left:86px;top:24px;font-size:21px;font-weight:600">Strata setup</div>
        <div class="abs tab" style="left:236px;top:25px;font-size:19px;color:${T.ink2}">· Step <span id="s2-st1">1</span><span id="s2-st2" style="opacity:0;margin-left:-11px">2</span> of 3</div>
        <div class="abs" style="right:36px;top:25px;font-size:18px;color:${T.ink2};display:flex;gap:6px;align-items:center">Skip</div>
      </div>
      ${p1}
      ${p2}
    </div>
    ${cur.html()}`;

  let js = `tl.fromTo('#s2-card', { rotationX: 20, rotationY: -16, y: 110, scale: 0.92, opacity: 0, transformPerspective: 1800 }, { rotationX: 0, rotationY: 0, y: 0, scale: 1, opacity: 1, transformPerspective: 1800, duration: 0.95, ease: 'power3.out' }, 0);\n`;
  cue('s2', 0.05, 'whoosh-soft');
  js += `tl.fromTo('#s2-kt1', { clipPath: 'inset(0% 100% 0% 0%)', x: -20 }, { clipPath: 'inset(0% 0% 0% 0%)', x: 0, duration: 0.6, ease: 'power3.out' }, 0.35);\n`;
  js += `tl.fromTo('#s2-kt2', { clipPath: 'inset(0% 100% 0% 0%)', x: -20 }, { clipPath: 'inset(0% 0% 0% 0%)', x: 0, duration: 0.6, ease: 'power3.out' }, 0.7);\n`;
  js += `tl.fromTo('#s2-p2', { opacity: 0, x: 60 }, { opacity: 0, x: 60, duration: 0.01 }, 0);\n`;
  const connect = (btn, t) => {
    let s = `tl.to('#${btn}', { backgroundColor: '${T.subtle}', borderColor: '${T.hair}', duration: 0.18, ease: 'power2.out' }, ${t + 0.04});\n`;
    s += `tl.to('#${btn} .off', { opacity: 0, duration: 0.1 }, ${t + 0.04});\n`;
    s += `tl.fromTo('#${btn} .on', { opacity: 0, scale: 0.85 }, { opacity: 1, scale: 1, duration: 0.24, ease: 'back.out(2)', immediateRender: false }, ${t + 0.1});\n`;
    cue('s2', t + 0.12, 'confirm');
    return s;
  };
  js += connect('s2-b1', 1.15) + connect('s2-b2', 1.68) + connect('s2-b3', 2.2);
  [1.19, 1.72, 2.24].forEach((t, i) => {
    js += `tl.set('#s2-c${i}', { opacity: 0 }, ${t});\n`;
    js += `tl.set('#s2-c${i + 1}', { opacity: 1 }, ${t});\n`;
  });
  js += `tl.to('#s2-p1', { opacity: 0, x: -60, duration: 0.32, ease: 'power2.in' }, 2.84);\n`;
  js += `tl.to('#s2-p2', { opacity: 1, x: 0, duration: 0.38, ease: 'power3.out' }, 3.0);\n`;
  js += `tl.set('#s2-st1', { opacity: 0 }, 2.95);\n`;
  js += `tl.set('#s2-st2', { opacity: 1 }, 2.95);\n`;
  cue('s2', 2.86, 'swipe');
  js += connect('s2-b4', 3.6) + connect('s2-b5', 4.15);
  js += cur.js({ x: 1960, y: 1140 });
  // Push-through into the canvas.
  js += `tl.to('#s2-card', { scale: 2.4, opacity: 0, duration: 0.7, ease: 'power2.in' }, 5.2);\n`;
  js += `tl.to(['#s2-kt1', '#s2-kt2'], { x: -80, opacity: 0, duration: 0.45, ease: 'power2.in' }, 5.15);\n`;
  js += `tl.fromTo('#s2-grid', { opacity: 0, scale: 1.6 }, { opacity: 1, scale: 1.25, duration: 0.75, ease: 'power2.out', immediateRender: false }, 5.25);\n`;
  cue('s2', 5.2, 'whoosh-in');
  return sceneFile('s2', '', html, js);
}

// =====================================================================
// Workspace on the Canvas (used by scenes 3 and 4)
// =====================================================================
const CANVAS = {
  note: { x: 380, y: 330, w: 330 },
  wire: { x: 790, y: 286, w: 380 },
  pdf: { x: 1250, y: 450, w: 380 },
};

function canvasWorkspace(prefix, endState) {
  const right = `<div id="${prefix}-tr" style="display:flex;gap:10px;align-items:center">
      <div class="btn" style="height:44px;padding:0 16px;font-size:17px;border-radius:11px;background:${endState ? T.selected : T.surface};border:1px solid ${endState ? T.strong : T.hair};color:${T.ink}">${icon('panel-right', 19)}Room chat<span class="tab mono" style="color:${T.ink2}">${endState ? 5 : 3}</span></div>
      <div id="${prefix}-fin" class="btn btn-p" style="height:44px;padding:0 20px;font-size:18px;border-radius:11px">Finalize design</div>
    </div>`;
  const note = canvasCard({ id: `${prefix}-note`, ...CANVAS.note, author: 'Jaime', kind: 'Note', title: 'Shared co-op world builder', body: 'Friends sketch regions, factions and rules together while agents turn them into playable scenes.' });
  const wire = canvasCard({ id: `${prefix}-wire`, ...CANVAS.wire, author: 'Claude Opus 4.6', kind: 'Wireframe', title: 'Faction territory map wireframe', preview: `<div style="position:relative">${factionMap(`${prefix}-map`)}${endState ? '' : skeleton(`${prefix}-skel`, 'Drafting wireframe').replace('top:94px', 'top:12px').replace('left:18px;right:18px', 'left:0;right:0')}</div>`, body: 'Draft layout showing live faction borders, trade lines and active regional events.' });
  const pdf = canvasCard({ id: `${prefix}-pdf`, ...CANVAS.pdf, author: 'Fable', kind: 'PDF', title: 'Lore bible starter (PDF)', footer: false, preview: `<div style="margin-top:12px;border-radius:10px;background:${T.canvas};border:1px solid ${T.hair};padding:14px"><div class="mono" style="display:flex;justify-content:space-between;font-size:14px"><span>ashen-reach-charter.pdf</span><span class="tab" style="color:${T.ink2}">PDF · 142 KB</span></div><div style="margin-top:10px;font-size:15px;color:${T.ink2};line-height:1.5">Salt Guild controls coastal routes; Iron Ward governs highland gates.</div><div class="btn btn-s" style="margin-top:12px;height:38px;font-size:15px;color:${T.ink2};border-radius:9px">${icon('folder-input', 16)}Save to Files &amp; Drive</div></div>`, body: 'Every scene checks the charter first.' });
  const edgePath = (a, b) => {
    const x1 = a.x + a.w, y1 = a.y + 110, x2 = b.x, y2 = b.y + 110, mx = (x1 + x2) / 2;
    return `M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`;
  };
  return `
    ${sidebar('Untitled studio project', 'canvas', { canvas: endState ? 4 : 3, files: 1 })}
    ${topbar(['Untitled studio project', 'Canvas'], tbtn('download', 'Import project') + tbtn('search', 'Search'))}
    <div class="abs dots" style="left:300px;top:64px;width:1620px;height:1016px"></div>
    <div id="${prefix}-world" class="abs" style="left:0;top:0;width:1920px;height:1080px">
      <svg class="abs" style="left:0;top:0" width="1920" height="1080">
        <path id="${prefix}-e1" pathLength="1" d="${edgePath(CANVAS.note, CANVAS.wire)}" fill="none" stroke="${T.strong}" stroke-width="2" stroke-dasharray="1" stroke-dashoffset="${endState ? 0 : 1}"/>
        <path id="${prefix}-e2" pathLength="1" d="${edgePath(CANVAS.wire, CANVAS.pdf)}" fill="none" stroke="${T.strong}" stroke-width="2" stroke-dasharray="1" stroke-dashoffset="${endState ? 0 : 1}"/>
      </svg>
      ${note}${wire}${pdf}
    </div>
    <div class="abs" style="left:332px;top:88px;display:flex;gap:10px;align-items:center">
      <div class="btn btn-s" style="height:44px;padding:0 16px;font-size:17px;border-radius:11px">Initial concept${icon('chevron-down', 17)}</div>
      <div class="btn btn-s" style="height:44px;padding:0 14px;font-size:17px;border-radius:11px;gap:10px"><span style="display:flex">${['AN', 'JM', 'NH'].map((n, i) => `<i style="font-style:normal;width:28px;height:28px;border-radius:50%;background:${T.subtle};border:1px solid ${T.hair};display:flex;align-items:center;justify-content:center;font-size:11px;color:${T.ink2};margin-left:${i ? -8 : 0}px">${n}</i>`).join('')}</span><i style="width:7px;height:7px;border-radius:50%;background:${T.accent}"></i>Live sync</div>
      <div class="btn btn-s" style="height:44px;padding:0 16px;font-size:17px;border-radius:11px">${icon('plus', 18)}Add note</div>
    </div>
    <div id="${prefix}-trw" class="abs" style="right:32px;top:88px">${right}</div>
    <div id="${prefix}-comp" class="abs" style="left:640px;top:890px;width:900px;height:142px;border-radius:20px;background:${T.elevated};border:1px solid ${T.strong};padding:14px 16px">
      <div style="display:flex;align-items:center;gap:14px;height:52px">
        <span style="color:${T.ink2};display:flex">${icon('mic', 21)}</span>
        <div id="${prefix}-prompt" style="flex:1;font-size:20px;white-space:nowrap;overflow:hidden">${endState ? `<span style="color:${T.ink3}">Ask Claude Opus 4.6 to draft a wireframe on the canvas</span>` : ''}</div>
        <div id="${prefix}-send" class="btn btn-p" style="width:44px;height:44px;border-radius:11px">${icon('arrow-up', 21)}</div>
      </div>
      <div style="margin-top:8px;padding-top:12px;border-top:1px solid ${T.hair};display:flex;align-items:center;gap:6px;font-size:16px;color:${T.ink2}">
        <span style="display:flex;gap:7px;align-items:center;padding:6px 12px">${icon('sticky-note', 17)}Note</span>
        <span style="display:flex;gap:7px;align-items:center;padding:6px 12px;border-radius:8px;background:${T.selected};color:${T.ink};font-weight:500">${icon('layout-template', 17)}Wireframe</span>
        <span style="display:flex;gap:7px;align-items:center;padding:6px 12px">${icon('image', 17)}Visual</span>
        <span style="display:flex;gap:7px;align-items:center;padding:6px 12px">${icon('file-text', 17)}File</span>
        <span style="margin-left:auto;display:flex;gap:8px;align-items:center;padding:6px 12px;border-radius:8px;background:${T.subtle};border:1px solid ${T.hair};color:${T.ink}">Claude Opus 4.6${icon('chevron-down', 16)}</span>
      </div>
    </div>
    <div id="${prefix}-room" class="abs" style="left:1480px;top:64px;width:440px;height:1016px;background:${T.sidebar};border-left:1px solid ${T.hair}">
      <div style="height:64px;border-bottom:1px solid ${T.hair};display:flex;align-items:center;justify-content:space-between;padding:0 22px"><span style="font-size:19px;font-weight:500">Room chat</span><span style="font-size:15px;color:${T.ink2}">Team + Claude Opus 4.6</span></div>
      ${[
        ['Jaime', '', 'I dropped the core co-op world builder note on the left. Can we see a wireframe of the faction map and a starter PDF lore charter?', false],
        ['Claude Opus 4.6', 'AI', 'Generated a wireframe card for "Wireframe the faction territory map" and linked it onto the canvas.', true],
        ['Fable', 'AI', 'Generated ashen-reach-charter.pdf and placed it on the canvas. Click Save to Files to mirror it to cloud storage.', true],
        ['Nuha', '', 'Looks clean. Once we add any last ideas we can hit Finalize design so Opus asks clarifying questions.', false],
      ].map(([who, tag, text, ai], i) => `<div id="${prefix}-m${i}" style="margin:18px 22px 0"><div style="display:flex;justify-content:space-between;font-size:15px"><span style="font-weight:500">${who}${tag ? `<span style="color:${T.ink3};font-weight:400;margin-left:8px">${tag}</span>` : ''}</span><span style="color:${T.ink3}">Just now</span></div><div style="margin-top:8px;padding:12px 14px;border-radius:11px;background:${ai ? T.canvas : T.surface};border:1px solid ${T.hair};font-size:16px;line-height:1.5;color:${ai ? T.ink2 : T.ink}">${text}</div></div>`).join('')}
    </div>`;
}

// =====================================================================
// Scene 3: the canvas
// =====================================================================
function scene3() {
  const send = { x: 640 + 900 - 16 - 22, y: 890 + 14 + 26 };
  // Finalize button sits left of the room panel once it opens.
  const fin = { x: 1480 - 32 - 90, y: 88 + 22 };
  const cur = makeCursor('s3', 's3-cur')
    .move(2.15, send.x, send.y, 0.5, 'power3.out')
    .click(2.78, send.x, send.y, 'send')
    .move(6.4, fin.x, fin.y, 0.8, 'power3.inOut');

  const cam = (s, fx, fy) => ({ scale: s, x: +(960 - fx * s).toFixed(1), y: +(540 - fy * s).toFixed(1) });
  const wC = { x: CANVAS.wire.x + CANVAS.wire.w / 2, y: CANVAS.wire.y + 210 };
  const p1 = cam(1.25, 960, 540), p2 = cam(1, 960, 540), p3 = cam(1.42, wC.x, wC.y);

  const html = `
    <div id="s3-cam" class="abs" style="left:0;top:0;width:1920px;height:1080px">
      ${canvasWorkspace('s3', false)}
      ${peerHtml('s3-pj', 'Jaime')}${peerHtml('s3-pn', 'Nuha')}${peerHtml('s3-pa', 'Anan')}
      ${cur.html()}
    </div>
    <div id="s3-kt" class="kt" style="left:380px;top:150px;font-size:58px">
      <div id="s3-kt1">${'Think visually together.'.split(' ').map((w) => `<span class="w" style="display:inline-block;margin-right:16px">${w}</span>`).join('')}</div>
      <div id="s3-kt2" style="color:${T.ink2}">${'Shape the spec with AI.'.split(' ').map((w) => `<span class="w" style="display:inline-block;margin-right:16px">${w}</span>`).join('')}</div>
    </div>`;

  let js = `tl.fromTo('#s3-cam', { transformOrigin: '0 0', scale: ${p1.scale}, x: ${p1.x}, y: ${p1.y} }, { transformOrigin: '0 0', scale: 1, x: 0, y: 0, duration: 1.1, ease: 'power2.inOut' }, 0);\n`;
  js += `tl.fromTo('#s3-kt1 .w', { opacity: 0, filter: 'blur(10px)', y: 12 }, { opacity: 1, filter: 'blur(0px)', y: 0, duration: 0.45, stagger: 0.09, ease: 'power3.out' }, 0.55);\n`;
  js += `tl.fromTo('#s3-kt2 .w', { opacity: 0, filter: 'blur(10px)', y: 12 }, { opacity: 1, filter: 'blur(0px)', y: 0, duration: 0.45, stagger: 0.09, ease: 'power3.out' }, 0.95);\n`;
  // Hidden until generated.
  js += `tl.fromTo('#s3-wire', { opacity: 0, scale: 0.9 }, { opacity: 0, scale: 0.9, duration: 0.01 }, 0);\n`;
  js += `tl.fromTo('#s3-pdf', { opacity: 0, scale: 0.9 }, { opacity: 0, scale: 0.9, duration: 0.01 }, 0);\n`;
  js += `tl.fromTo('#s3-map', { opacity: 0 }, { opacity: 0, duration: 0.01 }, 0);\n`;
  js += `tl.fromTo('#s3-room', { x: 460 }, { x: 460, duration: 0.01 }, 0);\n`;
  js += `tl.fromTo('#s3-m0, #s3-m1, #s3-m2, #s3-m3', { opacity: 0, y: 14 }, { opacity: 0, y: 14, duration: 0.01 }, 0);\n`;
  // Typing in the composer.
  js += `document.querySelector('#s3-prompt').setAttribute('data-text', 'Wireframe the faction territory map');\n`;
  js += typeChars('#s3-prompt', 1.25, 0.034);
  for (let k = 0; k < 6; k++) cue('s3', 1.25 + k * 0.2, 'key');
  // Generation.
  js += `tl.to('#s3-prompt', { opacity: 0, duration: 0.15 }, 2.85);\n`;
  js += `tl.to('#s3-wire', { opacity: 1, scale: 1, duration: 0.4, ease: 'back.out(1.5)' }, 2.9);\n`;
  cue('s3', 2.92, 'pop');
  js += `tl.to('#s3-e1', { strokeDashoffset: 0, duration: 0.5, ease: 'power2.out' }, 3.0);\n`;
  js += `tl.to('#s3-kt', { opacity: 0, duration: 0.2, ease: 'power1.in' }, 3.0);\n`;
  js += `tl.to('#s3-kt', { opacity: 1, duration: 0.3, ease: 'power1.out' }, 4.8);\n`;
  js += `tl.to('#s3-cam', { scale: ${p3.scale}, x: ${p3.x}, y: ${p3.y}, duration: 0.55, ease: 'power3.inOut' }, 3.15);\n`;
  cue('s3', 3.15, 'whoosh-soft');
  js += `tl.fromTo('#s3-skel .sk', { opacity: 0.35 }, { opacity: 1, duration: 0.3, repeat: 2, yoyo: true, ease: 'sine.inOut', stagger: 0.06 }, 3.0);\n`;
  js += `tl.to('#s3-skel', { opacity: 0, duration: 0.2 }, 3.95);\n`;
  js += `tl.to('#s3-map', { opacity: 1, duration: 0.3 }, 4.0);\n`;
  js += `tl.fromTo('#s3-map .draw', { strokeDashoffset: 1 }, { strokeDashoffset: 0, duration: 0.6, ease: 'power2.out', immediateRender: false }, 4.05);\n`;
  cue('s3', 4.0, 'reveal');
  js += `tl.to('#s3-cam', { scale: 1, x: 0, y: 0, duration: 0.6, ease: 'power3.inOut' }, 4.55);\n`;
  js += `tl.to('#s3-pdf', { opacity: 1, scale: 1, duration: 0.4, ease: 'back.out(1.5)' }, 4.75);\n`;
  cue('s3', 4.77, 'pop');
  js += `tl.to('#s3-e2', { strokeDashoffset: 0, duration: 0.5, ease: 'power2.out' }, 4.85);\n`;
  // Room chat opens; the board pans so nothing hides under it.
  js += `tl.to('#s3-room', { x: 0, duration: 0.55, ease: 'power3.out' }, 5.25);\n`;
  js += `tl.to('#s3-world', { transformOrigin: '0 0', scale: 0.86, x: 20, y: 40, duration: 0.55, ease: 'power3.out' }, 5.25);\n`;
  js += `tl.to('#s3-trw', { x: -440, duration: 0.55, ease: 'power3.out' }, 5.25);\n`;
  js += `tl.to('#s3-comp', { x: -150, duration: 0.55, ease: 'power3.out' }, 5.25);\n`;
  cue('s3', 5.25, 'swipe');
  js += `tl.to('#s3-m0, #s3-m1, #s3-m2, #s3-m3', { opacity: 1, y: 0, duration: 0.3, stagger: 0.22, ease: 'power2.out' }, 5.6);\n`;
  [5.6, 5.82, 6.04, 6.26].forEach((t) => cue('s3', t, 'tick'));
  js += `tl.to('#s3-kt', { opacity: 0, y: -16, duration: 0.4, ease: 'power2.in' }, 6.6);\n`;
  // Teammates drift around the board.
  const peers = {
    'pj': [[560, 640], [640, 560, 1.6, 0], [910, 610, 1.7, 1.8], [700, 760, 1.6, 3.7], [520, 690, 1.6, 5.4]],
    'pn': [[1180, 300], [1060, 420, 1.6, 0.2], [1120, 640, 1.8, 2.0], [960, 720, 1.5, 4.0], [1010, 600, 1.6, 5.8]],
    'pa': [[1360, 800], [1240, 700, 1.5, 0.3], [1330, 560, 1.7, 2.0], [1180, 520, 1.6, 4.1], [1080, 470, 1.4, 6.0]],
  };
  for (const [k, pts] of Object.entries(peers)) {
    js += `tl.set('#s3-${k}', { x: ${pts[0][0]}, y: ${pts[0][1]} }, 0);\n`;
    for (const [x, y, d, t] of pts.slice(1)) js += `tl.to('#s3-${k}', { x: ${x}, y: ${y}, duration: ${d}, ease: 'sine.inOut' }, ${t});\n`;
  }
  js += cur.js({ x: 1300, y: 1140 });
  js += `tl.to('#s3-fin', { scale: 1.04, duration: 0.2, ease: 'power2.out' }, 7.2);\n`;
  return sceneFile('s3', '', html, js);
}

// =====================================================================
// Scene 4: finalize -> brief -> milestones -> Floorplan
// =====================================================================
function scene4() {
  const fin = { x: 1480 - 32 - 90, y: 88 + 22 };
  const M = { x: 440, y: 150, w: 1040, h: 780 };
  const btnRow = M.y + M.h - 40 - 26; // centre line of the modal's action buttons
  const primary = (label, w) => ({ x: M.x + M.w - 44 - w / 2, y: btnRow, w, label });
  const gb = primary('Generate brief', 210), cb = primary('Confirm and break into milestones', 390), ct = primary('Create tasks and open board', 340);
  const ask = { x: 300 + 860, y: 1000 };

  const cur = makeCursor('s4', 's4-cur')
    .click(0.12, fin.x, fin.y)
    .move(0.5, gb.x, gb.y, 0.5, 'power3.inOut')
    .click(1.15, gb.x, gb.y)
    .move(1.95, cb.x, cb.y, 0.45, 'power3.inOut')
    .click(2.5, cb.x, cb.y)
    .move(2.68, ct.x, ct.y, 0.3)
    .click(3.12, ct.x, ct.y)
    .move(3.4, 1700, 1180, 0.5, 'power2.in');

  const header = (step, sub, title) => `<div style="font-size:17px;color:${T.ink2}" class="tab">Step ${step} of 3 · ${sub}</div><div style="margin-top:8px;font-size:30px;font-weight:600">${title}</div>`;
  const actions = (left, p) => `<div class="abs" style="left:44px;right:44px;bottom:40px;height:52px;display:flex;align-items:center;justify-content:space-between"><span style="font-size:19px;color:${T.ink2}">${left}</span><div class="btn btn-p" style="height:52px;width:${p.w}px;font-size:19px">${p.label}</div></div>`;
  const opt = (label, on) => `<div style="margin-top:10px;padding:12px 16px;border-radius:11px;border:1px solid ${on ? T.strong : T.hair};background:${on ? T.selected : T.canvas};font-size:18px;${on ? 'font-weight:500' : `color:${T.ink2}`}">${label}</div>`;
  const step1 = `<div id="s4-st1" class="abs" style="inset:0;padding:40px 44px">
      ${header(1, 'Synthesizing 4 canvas cards and 5 messages', 'Clarify open details')}
      <div style="margin-top:22px;font-size:18px;color:${T.ink2}">Project name</div>
      <div style="margin-top:8px;height:50px;border-radius:11px;background:${T.canvas};border:1px solid ${T.hair};display:flex;align-items:center;padding:0 16px;font-size:19px">OpenWorlds Studio</div>
      <div style="margin-top:20px;padding:18px 20px;border-radius:14px;background:${T.surface};border:1px solid ${T.hair}">
        <div style="font-size:19px;font-weight:500">1. What should a playable scene be in the first release?</div>
        ${opt('Text-based narrative scenes', true)}${opt('Interactive map scenes with events', false)}${opt('Both, starting with text', false)}
      </div>
      ${actions('Back to canvas', gb)}
    </div>`;
  const scope = [
    ['Live co-op sessions', 'Friends edit regions, factions and rules together in real time.'],
    ['Treaty validation gate', 'Every new scene is checked against active treaties and blocked until a conflict is fixed.'],
    ['Faction territory map', 'A map view shows live faction borders, trade lines and regional events.'],
  ];
  const step2 = `<div id="s4-st2" class="abs" style="inset:0;padding:40px 44px">
      ${header(2, 'Brief drafted by Claude Opus 4.6', 'Review project brief')}
      <div style="margin-top:22px;padding:22px 24px;border-radius:14px;background:${T.surface};border:1px solid ${T.hair}">
        <div style="font-size:25px;font-weight:500">OpenWorlds Studio</div>
        <div style="margin-top:10px;font-size:18px;line-height:1.55;color:${T.ink2}">A shared co-op world builder where friends sketch regions, factions and rules together while agents turn them into playable text-based narrative scenes.</div>
        <div style="margin-top:16px;padding-top:14px;border-top:1px solid ${T.hair};font-size:16px;color:${T.ink3}">Confirmed scope</div>
        ${scope.map(([a, b]) => `<div style="margin-top:10px;display:flex;gap:10px;font-size:17px;line-height:1.45;color:${T.ink2}"><span style="color:${T.ink2};margin-top:2px">${icon('check', 18)}</span><span><span style="color:${T.ink};font-weight:500">${a}:</span> ${b}</span></div>`).join('')}
      </div>
      ${actions('Edit answers', cb)}
    </div>`;
  const ms = [['Milestone 1: Foundation', ['Seed the Ashen Reach charter']], ['Milestone 2: Core workflow', ['Build live co-op session infrastructure', 'Faction territory map wireframe', 'Treaty validation gate']], ['Milestone 3: Polish', []]];
  const step3 = `<div id="s4-st3" class="abs" style="inset:0;padding:40px 44px">
      ${header(3, 'Claude Opus 4.6', 'Milestones for Tasks')}
      <div style="margin-top:14px;font-size:18px;color:${T.ink2}">Populates Context documents, compiles an interactive Floorplan Blueprint and adds these tasks to your board.</div>
      ${ms.map(([m, items]) => `<div style="margin-top:14px;padding:16px 20px;border-radius:14px;background:${T.surface};border:1px solid ${T.hair}"><div style="display:flex;justify-content:space-between;font-size:19px"><span style="font-weight:500">${m}</span><span class="mono tab" style="font-size:16px;color:${T.ink2}">${items.length} ${items.length === 1 ? 'task' : 'tasks'}</span></div>${items.length ? items.map((it) => `<div style="margin-top:8px;display:flex;gap:10px;font-size:17px;color:${T.ink2}">${icon('check', 18)}${it}</div>`).join('') : `<div style="margin-top:8px;font-size:17px;color:${T.ink3}">Open for future tasks</div>`}</div>`).join('')}
      ${actions('Back to brief', ct)}
    </div>`;

  // Floorplan blueprint view.
  const sys = [
    { id: 'web', x: 420, y: 330, t: 'Web app', s: 'Screens drafted on the Canvas', n: '14 files' },
    { id: 'api', x: 820, y: 330, t: 'API server', s: 'Rooms, rules and the scene pipeline', n: '9 files' },
    { id: 'eng', x: 820, y: 600, t: 'Scene engine', s: 'Agents turn rules into scenes', n: '3 files' },
    { id: 'db', x: 1220, y: 330, t: 'Database', s: 'Regions, factions and lore memory', n: '2 files' },
  ];
  const sysCard = (c) => `<div id="s4-${c.id}" class="abs" style="left:${c.x}px;top:${c.y}px;width:300px;height:128px;border-radius:14px;background:${T.surface};border:1px solid ${T.strong};padding:16px 18px">
      <div style="display:flex;justify-content:space-between;align-items:center"><span style="font-size:20px;font-weight:600">${c.t}</span><span class="mono tab" style="font-size:14px;color:${T.ink2}">${c.n}</span></div>
      <div style="margin-top:8px;font-size:16px;line-height:1.45;color:${T.ink2}">${c.s}</div></div>`;
  const link = (a, b, vertical = false) => {
    const A = sys.find((s) => s.id === a), B = sys.find((s) => s.id === b);
    return vertical
      ? `M ${A.x + 150} ${A.y + 128} L ${B.x + 150} ${B.y}`
      : `M ${A.x + 300} ${A.y + 64} L ${B.x} ${B.y + 64}`;
  };
  const bp = `<div id="s4-bp" class="abs" style="inset:0;background:${T.canvas}">
      ${sidebar('OpenWorlds Studio', 'blueprints', { tasks: 13, canvas: 4 })}
      ${topbar(['OpenWorlds Studio', 'Blueprints'], tbtn('download', 'Import project') + tbtn('message-square', 'Ask agent'))}
      <div class="abs" style="left:332px;top:86px;display:flex;gap:4px;padding:4px;border-radius:11px;background:${T.surface};border:1px solid ${T.hair};font-size:17px">
        <span style="padding:7px 14px;border-radius:8px;background:${T.selected};font-weight:500">Floorplan</span><span style="padding:7px 14px;color:${T.ink2}">Mermaid</span><span style="padding:7px 14px;color:${T.ink2}">Documents</span>
      </div>
      <div id="s4-mapcam" class="abs" style="left:0;top:0;width:1920px;height:1080px">
        <div class="abs dots" style="left:332px;top:150px;width:1556px;height:780px;border-radius:16px;border:1px solid ${T.hair}"></div>
        <svg class="abs" style="left:0;top:0" width="1920" height="1080">
          ${[link('web', 'api'), link('api', 'db'), link('api', 'eng', true)].map((d, i) => `<path id="s4-l${i}" pathLength="1" d="${d}" fill="none" stroke="${T.strong}" stroke-width="2" stroke-dasharray="1" stroke-dashoffset="1"/>`).join('')}
        </svg>
        ${sys.map(sysCard).join('')}
        <div id="s4-sel" class="abs" style="left:812px;top:322px;width:316px;height:144px;border-radius:18px;border:2px solid ${T.accent};opacity:0"></div>
      </div>
      <div id="s4-ans" class="abs" style="left:1180px;top:560px;width:620px;padding:18px 20px;border-radius:14px;background:${T.elevated};border:1px solid ${T.strong};font-size:18px;line-height:1.5">
        <div style="font-size:15px;color:${T.ink2}">Claude Opus 4.6</div>
        <div style="margin-top:6px">Put the treaty validation gate in the <span style="font-weight:600">API server</span>, as its own module inside the scene pipeline.</div>
      </div>
      <div id="s4-ask" class="abs" style="left:${300 + 330}px;top:960px;width:900px;height:66px;border-radius:16px;background:${T.elevated};border:1px solid ${T.strong};display:flex;align-items:center;padding:0 12px 0 22px;gap:12px">
        <div style="flex:1;position:relative;height:30px;font-size:20px">
          <span id="s4-ph" class="abs" style="left:0;top:2px;color:${T.ink3};white-space:nowrap">Ask anything about OpenWorlds Studio's architecture</span>
          <span id="s4-q" class="abs" style="left:0;top:2px;white-space:nowrap"></span>
        </div>
        <div class="btn btn-p" style="width:46px;height:46px;border-radius:11px">${icon('arrow-up', 21)}</div>
      </div>
      <div id="s4-kt" class="kt" style="left:900px;top:84px;font-size:50px;white-space:nowrap">From open canvas to <span class="dim">living architecture.</span></div>
    </div>`;

  const html = `
    <div id="s4-ws" class="abs" style="inset:0">${canvasWorkspace('s4', true)}</div>
    <div id="s4-dim" class="abs" style="inset:0;background:rgba(0,0,0,0.6);opacity:0"></div>
    <div id="s4-modal" class="abs" data-layout-allow-overlap style="left:${M.x}px;top:${M.y}px;width:${M.w}px;height:${M.h}px;border-radius:24px;background:${T.elevated};border:1px solid ${T.strong};overflow:hidden">
      ${step1}${step2}${step3}
      <div id="s4-busy" class="abs" style="left:44px;right:44px;bottom:112px;height:50px;border-radius:11px;background:${T.surface};border:1px solid ${T.hair};display:flex;align-items:center;padding:0 16px;font-size:17px;color:${T.ink2};opacity:0">Claude Opus 4.6 is drafting the brief</div>
    </div>
    ${bp}
    ${cur.html()}`;

  let js = '';
  // The room panel is open at the end of scene 3: match that state.
  js += `tl.set('#s4-world', { transformOrigin: '0 0', scale: 0.86, x: 20, y: 40 }, 0); tl.set('#s4-trw', { x: -440 }, 0); tl.set('#s4-comp', { x: -150 }, 0);\n`;
  js += `tl.fromTo('#s4-bp', { opacity: 0 }, { opacity: 0, duration: 0.01 }, 0);\n`;
  js += `tl.fromTo('#s4-st2, #s4-st3', { opacity: 0, x: 50 }, { opacity: 0, x: 50, duration: 0.01 }, 0);\n`;
  js += `tl.fromTo('#s4-ans', { opacity: 0, y: 16 }, { opacity: 0, y: 16, duration: 0.01 }, 0);\n`;
  js += `tl.set('#s4-fin', { scale: 1.04 }, 0); tl.to('#s4-fin', { scale: 1, duration: 0.12 }, 0.12);\n`;
  // The button becomes the modal.
  js += `tl.fromTo('#s4-modal', { opacity: 0, scale: 0.25, x: ${fin.x - (M.x + M.w / 2)}, y: ${fin.y - (M.y + M.h / 2)} }, { opacity: 1, scale: 1, x: 0, y: 0, duration: 0.45, ease: 'power3.out' }, 0.16);\n`;
  js += `tl.to('#s4-dim', { opacity: 1, duration: 0.3 }, 0.16);\n`;
  cue('s4', 0.16, 'whoosh-soft');
  js += `tl.to('#s4-busy', { opacity: 1, duration: 0.15 }, 1.22);\n`;
  js += `tl.to('#s4-busy', { opacity: 0, duration: 0.15 }, 1.62);\n`;
  js += `tl.to('#s4-st1', { opacity: 0, x: -50, duration: 0.25, ease: 'power2.in' }, 1.58);\n`;
  js += `tl.to('#s4-st2', { opacity: 1, x: 0, duration: 0.32, ease: 'power3.out' }, 1.72);\n`;
  cue('s4', 1.7, 'swipe');
  js += `tl.to('#s4-st2', { opacity: 0, x: -50, duration: 0.22, ease: 'power2.in' }, 2.56);\n`;
  js += `tl.to('#s4-st3', { opacity: 1, x: 0, duration: 0.3, ease: 'power3.out' }, 2.68);\n`;
  cue('s4', 2.6, 'swipe');
  // Modal expands into the Blueprint.
  js += `tl.to('#s4-modal', { scale: 1.5, duration: 0.3, ease: 'power2.in' }, 3.22); tl.to('#s4-modal', { opacity: 0, duration: 0.22, ease: 'power1.in' }, 3.28);\n`;
  js += `tl.to('#s4-bp', { opacity: 1, duration: 0.3, ease: 'power2.out' }, 3.46);\n`;
  js += `tl.set(['#s4-ws', '#s4-dim'], { opacity: 0 }, 3.84);\n`;
  cue('s4', 3.22, 'whoosh-in');
  js += `tl.fromTo('#s4-web, #s4-api, #s4-db, #s4-eng', { opacity: 0, y: 18 }, { opacity: 1, y: 0, duration: 0.35, stagger: 0.08, ease: 'power3.out', immediateRender: false }, 3.5);\n`;
  js += `tl.to('#s4-l0, #s4-l1, #s4-l2', { strokeDashoffset: 0, duration: 0.45, stagger: 0.1, ease: 'power2.out' }, 3.75);\n`;
  js += `tl.fromTo('#s4-kt', { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: 0.45, ease: 'power3.out', immediateRender: false }, 3.7);\n`;
  // Punch into the connected systems while the question is asked.
  js += `tl.fromTo('#s4-mapcam', { transformOrigin: '0 0', scale: 1, x: 0, y: 0 }, { transformOrigin: '0 0', scale: 1.22, x: ${(960 - 975 * 1.22).toFixed(0)}, y: ${(540 - 470 * 1.22).toFixed(0)}, duration: 0.6, ease: 'power3.inOut', immediateRender: false }, 4.0);\n`;
  js += `document.querySelector('#s4-q').setAttribute('data-text', 'Which system owns the treaty validation gate?');\n`;
  js += `tl.to('#s4-ph', { opacity: 0, duration: 0.05 }, 4.15);\n`;
  js += typeChars('#s4-q', 4.18, 0.018);
  for (let k = 0; k < 4; k++) cue('s4', 4.18 + k * 0.2, 'key');
  cue('s4', 5.0, 'send');
  js += `tl.to('#s4-sel', { opacity: 1, duration: 0.2 }, 5.1);\n`;
  js += `tl.to('#s4-ans', { opacity: 1, y: 0, duration: 0.35, ease: 'power3.out' }, 5.15);\n`;
  cue('s4', 5.15, 'confirm');
  js += cur.js({ x: fin.x, y: fin.y });
  return sceneFile('s4', '', html, js);
}

// =====================================================================
// Scene 5: Tasks board, agents and the quota handoff
// =====================================================================
function scene5() {
  const cols = ['Backlog', 'Ready', 'In progress', 'In review', 'Done'];
  const colX = (i) => 332 + i * 318;
  const card = (id, i, top, t) => `<div id="${id}" class="abs" style="left:${colX(i) + 12}px;top:${top}px;width:282px;border-radius:14px;background:${T.surface};border:1px solid ${T.hair};padding:14px 16px">
      <div style="display:flex;justify-content:space-between;font-size:14px;color:${T.ink2}" class="mono tab"><span>${t.id}</span><span>${t.due}</span></div>
      <div style="margin-top:8px;font-size:17px;font-weight:500;line-height:1.35">${t.title}</div>
      ${t.extra ?? ''}
      <div style="margin-top:12px;display:flex;align-items:center;justify-content:space-between;font-size:14px;color:${T.ink2}"><span>${t.who}</span><span style="width:28px;height:28px;border-radius:50%;background:${T.subtle};display:flex;align-items:center;justify-content:center;font-size:11px">${t.init}</span></div>
    </div>`;
  const progress = `<div style="margin-top:12px;display:flex;align-items:center;gap:10px"><div style="flex:1;height:5px;border-radius:3px;background:${T.subtle};overflow:hidden"><div id="s5-bar" style="height:100%;width:66.6%;background:${T.ink2}"></div></div><span class="mono tab" style="font-size:14px;color:${T.ink2};position:relative;width:28px;height:18px"><span id="s5-ck2" class="abs" style="left:0;top:0">2/3</span><span id="s5-ck3" class="abs" style="left:0;top:0;opacity:0">3/3</span></span></div>`;
  const pr = (num, label) => `<div style="margin-top:10px;display:flex;align-items:center;gap:8px;font-size:14px;color:${T.ink2}">${icon('git-merge', 15)}<span class="mono">#${num}</span><span>${label}</span></div>`;
  const counts = [1, 1, 1, 1, 1];
  const board = `
    ${sidebar('Teenyverse', 'tasks', { tasks: 4, files: 6 })}
    ${topbar(['Teenyverse', 'Tasks'], tbtn('plus', 'New task'))}
    <div class="abs" style="left:332px;top:84px;display:flex;gap:4px;padding:4px;border-radius:11px;background:${T.surface};border:1px solid ${T.hair};font-size:17px"><span style="padding:7px 14px;border-radius:8px;background:${T.selected};font-weight:500">Board</span><span style="padding:7px 14px;color:${T.ink2}">Table</span><span style="padding:7px 14px;color:${T.ink2}">Roadmap</span></div>
    <div class="abs btn btn-s" style="left:690px;top:88px;height:42px;padding:0 14px;font-size:16px;color:${T.ink2}">All milestones${icon('chevron-down', 16)}</div>
    ${cols.map((c, i) => `<div class="abs" style="left:${colX(i)}px;top:150px;width:306px;height:900px;border-radius:16px;background:rgba(255,255,255,0.015);border:1px solid ${T.hair}"><div style="height:52px;display:flex;align-items:center;justify-content:space-between;padding:0 16px;font-size:17px;font-weight:500">${c}<span class="mono tab" style="font-size:15px;color:${T.ink2};position:relative;width:14px;height:20px">${i === 2 ? `<span id="s5-n2a" class="abs" style="left:0">1</span><span id="s5-n2b" class="abs" style="left:0;opacity:0">0</span>` : i === 3 ? `<span id="s5-n3a" class="abs" style="left:0">1</span><span id="s5-n3b" class="abs" style="left:0;opacity:0">2</span>` : i === 4 ? `<span id="s5-n4a" class="abs" style="left:0">1</span><span id="s5-n4b" class="abs" style="left:0;opacity:0">2</span>` : counts[i]}</span></div></div>`).join('')}
    ${card('s5-t44', 0, 210, { id: 'T-44', due: 'Dec 18', title: 'Single-character story filter in spectator feed', who: 'Anan', init: 'AN' })}
    ${card('s5-t42', 1, 210, { id: 'T-42', due: 'Dec 12', title: 'Deterministic strike lethality & combat acceptance tests', who: 'Nuha', init: 'NH' })}
    ${card('s5-t43', 3, 210, { id: 'T-43', due: 'Dec 11', title: 'Migrate dated model strings to semantic config aliases', who: 'Jaime', init: 'JM', extra: pr(74, 'Checks passing') })}
    ${card('s5-t40', 4, 210, { id: 'T-40', due: 'Dec 2', title: 'Deterministic tick clock & seedable RNG core', who: 'Jaime', init: 'JM' })}
    ${card('s5-t41', 2, 210, { id: 'T-41', due: 'Dec 9', title: 'Atomic 10-tick world snapshots & isolated worktree tests', who: 'Anan', init: 'AN', extra: progress + `<div id="s5-t41pr" style="height:0;overflow:hidden">${pr(81, '<span id="s5-merged">Merged</span>')}</div>` })}`;

  const pane = `<div id="s5-pane" class="abs" data-layout-allow-overlap style="left:980px;top:64px;width:940px;height:1016px;background:${T.canvas};border-left:1px solid ${T.strong}">
      <div style="height:72px;border-bottom:1px solid ${T.hair};display:flex;align-items:center;gap:14px;padding:0 28px">
        <span style="font-size:19px;font-weight:500">World snapshot persistence (T-41)</span>
        <span class="mono" style="font-size:15px;color:${T.ink2};display:flex;gap:6px;align-items:center">${icon('git-branch', 16)}wp6/world-persistence</span>
        <span style="margin-left:auto;position:relative;width:190px;height:36px">
          <span id="s5-rc" class="abs btn" style="right:0;top:0;height:36px;padding:0 12px;font-size:15px;border-radius:9px;background:${T.subtle};border:1px solid ${T.hair}">Claude Opus 4.6</span>
          <span id="s5-rx" class="abs btn" style="right:0;top:0;height:36px;padding:0 12px;font-size:15px;border-radius:9px;background:${T.subtle};border:1px solid ${T.hair};opacity:0">Codex</span>
        </span>
      </div>
      <div style="padding:24px 28px">
        <div style="font-size:15px;color:${T.ink2}"><span style="color:${T.ink};font-weight:500">Anan</span> @anan</div>
        <div style="margin-top:8px;padding:14px 16px;border-radius:12px;background:${T.surface};border:1px solid ${T.hair};font-size:17px;line-height:1.5">Build atomic 10-tick snapshots and isolate the Postgres test harness per git worktree.</div>
        <div style="margin-top:22px;font-size:15px;color:${T.ink};font-weight:500">Claude Opus 4.6</div>
        <div style="margin-top:8px;font-size:17px;line-height:1.55;color:${T.ink2}">Snapshot serializer and isolated per-worktree Postgres fixtures are committed on wp6/world-persistence (14 of 16 tests passing). My Claude plan is down to 4% remaining before reset.</div>
        <div style="margin-top:16px;padding:16px 18px;border-radius:14px;background:${T.surface};border:1px solid ${T.strong};display:flex;align-items:center;justify-content:space-between">
          <div><div style="font-size:17px;font-weight:500">4% usage remaining on Claude Opus</div><div style="margin-top:4px;font-size:15px;color:${T.ink2}">14/16 tests passing on <span class="mono">wp6/world-persistence</span></div></div>
          <div style="position:relative;width:230px;height:44px">
            <div id="s5-cwc" class="abs btn btn-p" style="right:0;top:0;width:230px;height:44px;font-size:16px">${icon('refresh-cw', 17)}Continue with Codex</div>
            <div id="s5-cwd" class="abs" style="right:0;top:10px;font-size:16px;color:${T.ink2};display:flex;gap:6px;align-items:center;opacity:0">${icon('check', 18)}Continued with Codex</div>
          </div>
        </div>
        <div id="s5-cx" style="margin-top:22px">
          <div style="font-size:15px;color:${T.ink};font-weight:500">Codex</div>
          <div id="s5-cxt" style="margin-top:8px;font-size:17px;line-height:1.55;color:${T.ink2};min-height:54px" data-text="Picked up wp6/world-persistence with full context. Fixed the last 2 rollback tests: 16/16 passing. Opened pull request #81."></div>
          <div id="s5-prc" style="margin-top:14px;padding:16px 18px;border-radius:14px;background:${T.surface};border:1px solid ${T.hair};display:flex;align-items:center;justify-content:space-between">
            <div style="display:flex;gap:12px;align-items:center">${icon('git-merge', 20)}<div><div style="font-size:17px;font-weight:500">Pull request #81</div><div style="margin-top:2px;font-size:15px;color:${T.ink2}">Checks passing · 1 approval</div></div></div>
            <div style="position:relative;width:220px;height:44px">
              <div id="s5-mb" class="abs btn btn-p" style="right:0;top:0;width:220px;height:44px;font-size:16px">${icon('git-merge', 17)}Merge pull request</div>
              <div id="s5-md" class="abs" style="right:0;top:10px;font-size:16px;color:${T.ink2};display:flex;gap:6px;align-items:center;opacity:0">${icon('check', 18)}Merged</div>
            </div>
          </div>
        </div>
      </div>
    </div>`;

  const t41 = { x: colX(2) + 12 + 141, y: 230 };
  const cwc = { x: 980 + 28 + 884 - 18 - 115, y: 64 + 0 };
  // Absolute positions inside the pane are easier to read off its layout:
  const contBtn = { x: 1777, y: 556 };
  const mergeBtn = { x: 1782, y: 830 };
  const cur = makeCursor('s5', 's5-cur')
    .move(0.5, t41.x, t41.y + 20, 0.45, 'power3.out')
    .click(0.95, t41.x, t41.y + 20, 'grab')
    .move(1.02, t41.x + 318, t41.y + 190, 0.8, 'power2.inOut')
    .click(1.9, t41.x + 318, t41.y + 190, 'drop')
    .move(3.0, contBtn.x, contBtn.y, 0.6, 'power3.inOut')
    .click(3.75, contBtn.x, contBtn.y)
    .move(5.3, mergeBtn.x, mergeBtn.y, 0.5, 'power3.inOut')
    .click(6.0, mergeBtn.x, mergeBtn.y)
    .move(6.3, 1500, 1180, 0.6, 'power2.in');
  void cwc;

  const html = `
    <div id="s5-board" class="abs" style="inset:0">${board}</div>
    ${pane}
    <div id="s5-kt" class="kt" style="left:332px;top:700px;font-size:54px;line-height:1.2">
      <div id="s5-k1">Dispatch agents.</div>
      <div id="s5-k2">Switch models mid-run.</div>
      <div id="s5-k3">Ship together.</div>
    </div>
    ${cur.html()}`;

  let js = '';
  js += `tl.fromTo('#s5-board', { x: 140, opacity: 0 }, { x: 0, opacity: 1, duration: 0.6, ease: 'power3.out' }, 0);\n`;
  cue('s5', 0.0, 'swipe');
  js += `tl.fromTo('#s5-pane', { x: 960 }, { x: 960, duration: 0.01 }, 0);\n`;
  js += `tl.fromTo('#s5-k1, #s5-k2, #s5-k3', { opacity: 0, y: 20 }, { opacity: 0, y: 20, duration: 0.01 }, 0);\n`;
  js += `tl.fromTo('#s5-cx', { opacity: 0 }, { opacity: 0, duration: 0.01 }, 0);\n`;
  js += `tl.fromTo('#s5-prc', { opacity: 0, y: 10 }, { opacity: 0, y: 10, duration: 0.01 }, 0);\n`;
  // Kinetic type: beat cuts that dim the previous phrase.
  js += `tl.to('#s5-k1', { opacity: 1, y: 0, duration: 0.3, ease: 'power3.out' }, 0.55);\n`;
  js += `tl.to('#s5-k1', { color: '${T.ink2}', duration: 0.3 }, 3.3);\n`;
  js += `tl.to('#s5-k2', { opacity: 1, y: 0, duration: 0.3, ease: 'power3.out' }, 3.3);\n`;
  js += `tl.to('#s5-k2', { color: '${T.ink2}', duration: 0.3 }, 6.15);\n`;
  js += `tl.to('#s5-k3', { opacity: 1, y: 0, duration: 0.3, ease: 'power3.out' }, 6.15);\n`;
  // Drag T-41 from In progress to In review.
  js += `tl.to('#s5-t41', { scale: 1.04, rotation: 2, duration: 0.15, ease: 'power2.out' }, 0.95);\n`;
  js += `tl.to('#s5-t41', { x: 318, y: 190, duration: 0.8, ease: 'power2.inOut' }, 1.02);\n`;
  js += `tl.to('#s5-t41', { scale: 1, rotation: 0, duration: 0.18, ease: 'power2.out' }, 1.86);\n`;
  js += `tl.set('#s5-n2a', { opacity: 0 }, 1.9); tl.set('#s5-n2b', { opacity: 1 }, 1.9); tl.set('#s5-n3a', { opacity: 0 }, 1.9); tl.set('#s5-n3b', { opacity: 1 }, 1.9);\n`;
  // Checklist ticks to 3/3.
  js += `tl.to('#s5-bar', { width: '100%', duration: 0.35, ease: 'power2.out' }, 2.2);\n`;
  js += `tl.set('#s5-ck2', { opacity: 0 }, 2.3); tl.set('#s5-ck3', { opacity: 1 }, 2.3);\n`;
  cue('s5', 2.3, 'confirm');
  // Split reveal into the Agents thread.
  js += `tl.to('#s5-pane', { x: 0, duration: 0.6, ease: 'power3.inOut' }, 2.45);\n`;
  cue('s5', 2.45, 'whoosh-soft');
  // Handoff.
  js += `tl.to('#s5-cwc', { opacity: 0, scale: 0.95, duration: 0.15 }, 3.8);\n`;
  js += `tl.to('#s5-cwd', { opacity: 1, duration: 0.2 }, 3.88);\n`;
  js += `tl.to('#s5-rc', { opacity: 0, duration: 0.15 }, 3.85); tl.to('#s5-rx', { opacity: 1, duration: 0.2 }, 3.9);\n`;
  cue('s5', 3.85, 'confirm');
  js += `tl.to('#s5-cx', { opacity: 1, duration: 0.2 }, 4.0);\n`;
  js += typeChars('#s5-cxt', 4.05, 0.009);
  js += `tl.to('#s5-prc', { opacity: 1, y: 0, duration: 0.3, ease: 'power3.out' }, 5.15);\n`;
  // Merge.
  js += `tl.to('#s5-mb', { opacity: 0, scale: 0.95, duration: 0.15 }, 6.05);\n`;
  js += `tl.to('#s5-md', { opacity: 1, duration: 0.2 }, 6.12);\n`;
  cue('s5', 6.1, 'success');
  // Back to the board: T-41 is Done.
  js += `tl.to('#s5-pane', { x: 960, duration: 0.55, ease: 'power3.inOut' }, 6.5);\n`;
  cue('s5', 6.5, 'swipe');
  js += `tl.to('#s5-t41', { x: 636, y: 160, duration: 0.5, ease: 'power3.inOut' }, 6.95);\n`;
  js += `tl.to('#s5-t41pr', { height: 28, duration: 0.3, ease: 'power2.out' }, 7.1);\n`;
  js += `tl.set('#s5-n3b', { opacity: 0 }, 7.3); tl.set('#s5-n3a', { opacity: 1 }, 7.3); tl.set('#s5-n4a', { opacity: 0 }, 7.3); tl.set('#s5-n4b', { opacity: 1 }, 7.3);\n`;
  js += `tl.to('#s5-kt', { opacity: 0, duration: 0.3 }, 7.6);\n`;
  js += cur.js({ x: 1400, y: 1160 });
  return sceneFile('s5', '', html, js);
}

// =====================================================================
// Scene 6: Files mirror, pull back, end card
// =====================================================================
function scene6() {
  const rows = [
    ['folder', 'Specs & Rulings', '4 items', 'Synced'],
    ['folder', 'Playtest Assets', '7 items', 'Synced'],
    ['file-text', 'launch-cut-checklist.md', '6 KB', 'Synced'],
    ['file-text', 'combat-balance-table.csv', '18 KB', 'Synced'],
    ['file', 'arena-weather-mechanics.pdf', '1.2 MB', 'Synced'],
  ];
  const row = (r, i, id = '') => `<div ${id ? `id="${id}"` : ''} style="height:62px;display:flex;align-items:center;gap:16px;padding:0 22px;${i ? `border-top:1px solid ${T.hair};` : ''}font-size:18px">
      <span style="color:${T.ink2};display:flex">${icon(r[0], 21)}</span><span style="font-weight:${r[0] === 'folder' ? 500 : 400}">${r[1]}</span>
      <span class="mono tab" style="margin-left:auto;width:120px;font-size:15px;color:${T.ink2}">${r[2]}</span>
      <span style="width:120px;font-size:15px;color:${T.ink2};display:flex;gap:6px;align-items:center">${icon('cloud', 16)}${r[3]}</span></div>`;
  const ws = `
    ${sidebar('Teenyverse', 'files', { tasks: 3, files: 7 })}
    ${topbar(['Teenyverse', 'Files'], tbtn('plus', 'New folder') + `<div class="btn btn-p" style="height:40px;padding:0 16px;font-size:16px;border-radius:10px">Upload</div>`)}
    <div class="abs" style="left:332px;top:92px;width:1556px;height:58px;border-radius:13px;background:${T.surface};border:1px solid ${T.hair};display:flex;align-items:center;gap:12px;padding:0 20px;font-size:17px">
      <span id="s6-sync" style="display:flex;color:${T.ink2}">${icon('refresh-cw', 19)}</span><span style="font-weight:500">Google Drive</span><span style="color:${T.ink2}">· Teenyverse, two-way synced just now</span>
      <span class="btn btn-s" style="margin-left:auto;height:38px;padding:0 14px;font-size:15px;border-radius:9px">Sync now</span>
    </div>
    <div class="abs" style="left:332px;top:176px;width:1556px;border-radius:16px;background:${T.surface};border:1px solid ${T.hair};overflow:hidden">
      <div style="height:48px;display:flex;align-items:center;padding:0 22px;font-size:15px;color:${T.ink3};border-bottom:1px solid ${T.hair}">Name<span style="margin-left:auto;width:120px">Size</span><span style="width:120px">Mirror</span></div>
      <div id="s6-new" style="height:0;overflow:hidden">${row(['file', 'ashen-reach-charter.pdf', '142 KB', 'Synced'], 0)}</div>
      ${rows.map((r, i) => row(r, 1)).join('')}
    </div>`;

  const html = `
    <div id="s6-ws" class="abs" style="inset:0;border-radius:0;overflow:hidden;border:1px solid transparent">${ws}</div>
    <div id="s6-end" class="abs" style="inset:0">
      <div id="s6-lock" class="abs" style="left:0;top:0;width:1920px;height:1080px">
        <div id="s6-m" class="abs" style="left:730px;top:398px;width:128px;height:128px">
          <div id="s6-sq" class="mark" style="width:128px;height:128px;border-radius:32px"><svg width="74" height="74" viewBox="0 0 16 16" fill="none">${logoPaths('s6')}</svg></div>
        </div>
        <div id="s6-word" class="abs" style="left:888px;top:398px;height:128px;display:flex;align-items:center;font-size:108px;font-weight:600;letter-spacing:-0.035em">Strata</div>
      </div>
      <div id="s6-tag" class="abs" style="left:0;width:1920px;top:580px;text-align:center;font-size:36px;color:${T.ink2}">Open-source workspace for multi-agent teams.</div>
      <div id="s6-lic" class="abs" style="left:0;width:1920px;top:646px;text-align:center;font-size:24px;color:${T.ink2}">MIT Licensed · Self-hosted</div>
    </div>`;

  let js = '';
  js += `tl.fromTo('#s6-end', { opacity: 0 }, { opacity: 0, duration: 0.01 }, 0);\n`;
  js += `tl.fromTo('#s6-ws', { opacity: 1, scale: 1.03 }, { opacity: 1, scale: 1, duration: 0.45, ease: 'power3.out' }, 0);\n`;
  js += `tl.fromTo('#s6-sync svg', { rotation: 0 }, { rotation: 360, duration: 0.9, ease: 'power2.inOut', transformOrigin: '50% 50%' }, 0.3);\n`;
  cue('s6', 0.3, 'whoosh-soft');
  js += `tl.to('#s6-new', { height: 62, duration: 0.4, ease: 'power3.out' }, 0.7);\n`;
  cue('s6', 0.75, 'confirm');
  // Pull back to the window on its ground.
  js += `tl.to('#s6-ws', { scale: 0.58, borderRadius: 26, borderColor: '${T.strong}', duration: 0.9, ease: 'power3.inOut', transformOrigin: '50% 50%' }, 1.25);\n`;
  js += `tl.to('#s6-ws', { opacity: 0, y: 30, duration: 0.45, ease: 'power2.in' }, 2.0);\n`;
  cue('s6', 1.25, 'whoosh-out');
  // End card: the mark builds layer by layer, then the wordmark wipes in.
  js += `tl.to('#s6-end', { opacity: 1, duration: 0.01 }, 2.3);\n`;
  js += `tl.fromTo('#s6-m', { scale: 0.5, opacity: 0, x: 168 }, { scale: 1, opacity: 1, x: 168, duration: 0.5, ease: 'back.out(1.7)', immediateRender: false }, 2.35);\n`;
  js += `tl.fromTo('#s6-l1', { opacity: 0, y: -3 }, { opacity: 1, y: 0, duration: 0.25, ease: 'power3.out', immediateRender: false }, 2.5);\n`;
  js += `tl.fromTo('#s6-l2', { opacity: 0, y: -3 }, { opacity: 1, y: 0, duration: 0.25, ease: 'power3.out', immediateRender: false }, 2.64);\n`;
  js += `tl.fromTo('#s6-l3', { opacity: 0, y: -3 }, { opacity: 1, y: 0, duration: 0.25, ease: 'power3.out', immediateRender: false }, 2.78);\n`;
  js += `tl.set('#s6-l1, #s6-l2, #s6-l3', { opacity: 0 }, 0);\n`;
  cue('s6', 2.4, 'logo');
  js += `tl.to('#s6-m', { x: 0, duration: 0.5, ease: 'power3.inOut' }, 3.05);\n`;
  js += `tl.fromTo('#s6-word', { clipPath: 'inset(0% 100% 0% 0%)', x: -24 }, { clipPath: 'inset(0% 0% 0% 0%)', x: 0, duration: 0.55, ease: 'power3.out', immediateRender: false }, 3.2);\n`;
  js += `tl.set('#s6-word', { clipPath: 'inset(0% 100% 0% 0%)' }, 0);\n`;
  js += `tl.fromTo('#s6-tag', { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: 0.45, ease: 'power3.out', immediateRender: false }, 3.6);\n`;
  js += `tl.fromTo('#s6-lic', { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.45, ease: 'power3.out', immediateRender: false }, 3.85);\n`;
  js += `tl.set('#s6-tag, #s6-lic', { opacity: 0 }, 0);\n`;
  return sceneFile('s6', '', html, js);
}

// ---------- Root ----------
const scenes = { s1: scene1(), s2: scene2(), s3: scene3(), s4: scene4(), s5: scene5(), s6: scene6() };
fs.mkdirSync(path.join(here, 'compositions'), { recursive: true });
for (const [id, src] of Object.entries(scenes)) fs.writeFileSync(path.join(here, 'compositions', `${id}.html`), src);

const index = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=1920, height=1080" />
    <script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>
    <style>
      * { margin: 0; padding: 0; box-sizing: border-box; }
      html, body { margin: 0; width: 1920px; height: 1080px; overflow: hidden; background: ${T.canvas}; }
      #root { width: 100%; height: 100%; background: ${T.canvas}; font-family: 'Inter', sans-serif; }
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="${TOTAL}" data-width="1920" data-height="1080">
${SCENES.map((s) => `      <div id="${s.id}" data-composition-id="${s.id}" data-composition-src="compositions/${s.id}.html" data-start="${s.start}" data-duration="${s.dur}" data-track-index="1" data-track-kind="graphics" data-width="1920" data-height="1080"></div>`).join('\n')}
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
fs.writeFileSync(path.join(here, 'events.json'), JSON.stringify({ total: TOTAL, scenes: SCENES, cues: cues.sort((a, b) => a.t - b.t) }, null, 1));
console.log(`built ${Object.keys(scenes).length} scenes, ${cues.length} sound cues`);
