import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check, X } from 'lucide-react';
import type { ModuleId } from '../../types/strata';

/** Counts the guide watches to notice when you have done what a step asks. */
export interface GuideSignals {
  module: ModuleId;
  nodes: number;
  room: number;
  tasks: number;
  agentMessages: number;
}

type Q = (name: string) => boolean;

interface Step {
  /** data-guide names to point at, first visible one wins. */
  target: string[];
  title: string;
  body: string;
  doThis?: string;
  /** True once the person has done the step. Compared against the counts when the step started. */
  done?: (now: GuideSignals, start: GuideSignals, q: Q) => boolean;
  /** Show a Next button for steps that cannot be detected or are optional. */
  manual?: boolean;
}

interface Tour {
  id: string;
  title: string;
  summary: string;
  module: ModuleId;
  steps: Step[];
}

export const TOURS: Tour[] = [
  {
    id: 'canvas',
    title: 'Build your first canvas',
    summary: 'Go from an idea to Context, Blueprints and Tasks with your AI.',
    module: 'canvas',
    steps: [
      {
        target: ['prompt'],
        title: 'Tell the AI your idea',
        body: 'This bar is how you talk to the AI on the canvas. Describe what you want in plain words, for example a habit tracker for students.',
        doThis: 'Type your idea and press Enter. A card appears on the canvas.',
        done: (s, b) => s.nodes > b.nodes,
      },
      {
        target: ['kinds'],
        title: 'Ask for any card or drop media',
        body: 'There is nothing to pick. Ask for a note, wireframe, visual, diagram or PDF in plain words, or drag and paste files onto the board. A question gets an answer in Room chat instead of a card.',
        doThis: 'Ask for a wireframe of the main screen, or drop an image onto the canvas.',
        done: (s, b) => s.nodes > b.nodes,
        manual: true,
      },
      {
        target: ['model'],
        title: 'Choose your model and account',
        body: 'Pick a provider, model, reasoning effort and AI account. Your choice stays personal and does not override teammates.',
        doThis: 'Open this menu and look through the available models.',
        done: (_s, _b, q) => q('model-open'),
        manual: true,
      },
      {
        target: ['card', 'prompt'],
        title: 'Arrange, link and edit',
        body: 'Drag cards to group related ideas. Click a card to comment on it, link cards to show flow, or click any connecting line to delete a link.',
        doThis: 'Drag a card to a new spot, then click it.',
        manual: true,
      },
      {
        target: ['room-input', 'room'],
        title: 'Discuss in Room chat',
        body: 'Room chat is shared with everyone on this project. Drag or paste media, reply to specific messages, or tag @ai, @claude, @codex or @gemini. Generated visuals render inline until you click Save to Files.',
        doThis: 'Send a message in Room chat. Try "@ai what is missing from this plan".',
        done: (s, b) => s.room > b.room,
        manual: true,
      },
      {
        target: ['finalize'],
        title: 'Turn ideas into a plan',
        body: 'Finalize design reads every card and chat message and turns them into Context docs, a Blueprint map and milestone Tasks. Re-finalizing later only adds net-new work and protects started tasks.',
        doThis: 'Click Finalize design.',
        done: (_s, _b, q) => q('finalize-modal'),
        manual: true,
      },
      {
        target: ['finalize-modal'],
        title: 'Clarify, refine and approve',
        body: 'Answer open questions with quick choices or your own words, chat with the AI on Step 2 to refine the brief, then approve the milestones. Nothing is created until you approve.',
        doThis: 'Work through the three steps. Your tasks land on the Tasks board.',
        done: (s, b) => s.tasks > b.tasks || s.module === 'tasks',
        manual: true,
      },
    ],
  },
  {
    id: 'tasks',
    title: 'Build, preview and approve tasks',
    summary: 'Spawn coding agents in git worktrees, preview live builds and merge.',
    module: 'tasks',
    steps: [
      {
        target: ['nav-tasks'],
        title: 'Open Tasks',
        body: 'Tasks holds your plan as a Kanban board, Table or Roadmap. Every project automatically runs in a real local git repository.',
        doThis: 'Click Tasks in the sidebar.',
        done: (s) => s.module === 'tasks',
      },
      {
        target: ['task-board'],
        title: 'Pick a task from the board',
        body: 'Each column tracks a stage from Backlog to Done. Cards come from Finalize design, Humans channels, Feedback or manual entry.',
        doThis: 'Click any task card to open its drawer.',
        done: (_s, _b, q) => q('task-dispatch'),
      },
      {
        target: ['task-dispatch'],
        title: 'Spawn an agent in its own worktree',
        body: 'Pick a provider and model, then spawn the agent. It works in an isolated git worktree on its own branch, runs tests and commits changes without touching main.',
        doThis: 'Choose a model and start the task, or move to the next step.',
        manual: true,
      },
      {
        target: ['task-review', 'task-dispatch', 'task-board'],
        title: 'View changes, preview and approve',
        body: 'When an agent finishes, use View changes to inspect the diff, click Preview to run the branch with live logs and a shareable team link, Request changes, or click Approve to merge locally or via GitHub PR and auto-rescan Blueprints.',
        doThis: 'Use View changes, Preview or Approve on any task in review. Connect GitHub any time under Settings, Project.',
        manual: true,
      },
    ],
  },
  {
    id: 'agents',
    title: 'Chat with an agent',
    summary: 'Ask full-context questions, share media and dispatch tasks.',
    module: 'agents',
    steps: [
      {
        target: ['nav-agents'],
        title: 'Open Agents',
        body: 'Agents are AI threads that already know your Canvas, Context, Blueprints, Files and Tasks. A pulsing green indicator shows whenever an agent is running.',
        doThis: 'Click Agents in the sidebar.',
        done: (s) => s.module === 'agents',
      },
      {
        target: ['agent-input'],
        title: 'Ask or share media both ways',
        body: 'Ask a question, drop or paste images and files, or request a visual draft. Generated visuals render inline with Save to Files, and active runs show a Stop button.',
        doThis: 'Type a message or drop an image and press Enter.',
        done: (s, b) => s.agentMessages > b.agentMessages,
        manual: true,
      },
      {
        target: ['agent-dispatch'],
        title: 'Dispatch straight to a task',
        body: 'Turn on Dispatch as task to spin up an isolated git worktree and task card directly from your chat message.',
        doThis: 'Click Dispatch as task when you want the agent to write and test code.',
        manual: true,
      },
      {
        target: ['model'],
        title: 'Switch models and AI accounts',
        body: 'Pick any provider, model, reasoning effort or personal/shared AI account. Switching models never auto-sends or changes what teammates picked.',
        doThis: 'Open the menu to see your models and connected accounts.',
        done: (_s, _b, q) => q('model-open'),
        manual: true,
      },
    ],
  },
  {
    id: 'humans',
    title: 'Discuss in Humans and ship',
    summary: 'Coordinate with teammates in topic channels that AIs can act on.',
    module: 'humans',
    steps: [
      {
        target: ['nav-humans'],
        title: 'Open Humans',
        body: 'Humans gives your team topic channels like #general or #auth. Every channel is visible to project AIs so decisions never get lost outside Strata.',
        doThis: 'Click Humans in the sidebar.',
        done: (s) => s.module === 'humans',
      },
      {
        target: ['humans-input'],
        title: 'Tag teammates or summon an AI',
        body: 'Tag a teammate with @name to ping their Inbox, or tag @ai, @claude, @codex or @gemini to bring an AI right into the thread. Drag, drop or paste files both ways.',
        doThis: 'Write a message or tag @ai in the active topic.',
        manual: true,
      },
      {
        target: ['humans-actions'],
        title: 'Turn discussions into docs or code',
        body: 'Click Update Context to propose a tracked doc edit from the thread, or click Send AI to build to dispatch the agreed decision into a task worktree.',
        doThis: 'Try Update Context or Send AI to build once your team agrees on a decision.',
        manual: true,
      },
    ],
  },
  {
    id: 'blueprints',
    title: 'Explore live Blueprints',
    summary: 'Navigate your auto-updating Floorplan map and ask architecture questions.',
    module: 'blueprints',
    steps: [
      {
        target: ['nav-blueprints'],
        title: 'Open Blueprints',
        body: 'Blueprints holds your interactive Floorplan map, Mermaid diagrams and architecture documents.',
        doThis: 'Click Blueprints in the sidebar.',
        done: (s) => s.module === 'blueprints',
      },
      {
        target: ['blueprints-map'],
        title: 'Zoom a live system map',
        body: 'Double-click any module box to zoom inside. Every time you approve and merge a task into main, Strata automatically rescans your repo in the background to keep this map current.',
        doThis: 'Double-click a box on the map, or switch to Mermaid or Documents above.',
        manual: true,
      },
      {
        target: ['blueprints-ask', 'blueprints-map'],
        title: 'Ask about the architecture',
        body: 'Type a question in the top Ask bar, or right-click any box on the map to focus it. Your project agent answers with full codebase and Context awareness.',
        doThis: 'Ask a question about how two modules connect.',
        manual: true,
      },
    ],
  },
  {
    id: 'files',
    title: 'Mirror files to Drive or OneDrive',
    summary: 'Keep this project in sync with a cloud folder.',
    module: 'files',
    steps: [
      {
        target: ['nav-files'],
        title: 'Open Files',
        body: 'Files holds everything for this project: uploads, visuals you saved from chat, and generated documents.',
        doThis: 'Click Files in the sidebar.',
        done: (s) => s.module === 'files',
      },
      {
        target: ['mirror'],
        title: 'Link a cloud folder',
        body: 'Strata keeps these files in sync with a folder in Google Drive or OneDrive on this computer. If the desktop app is installed there is nothing to sign in to.',
        doThis: 'Click the mirror button.',
        done: (_s, _b, q) => q('mirror-modal'),
      },
      {
        target: ['mirror-modal'],
        title: 'Pick the folder',
        body: 'Choose Google Drive or OneDrive, then create a folder for this project or open one you already have.',
        doThis: 'Pick a folder to mirror.',
        manual: true,
      },
    ],
  },
  {
    id: 'team',
    title: 'Settings, AI accounts and Astro',
    summary: 'Connect AI plans, link GitHub, invite teammates and use Astro.',
    module: 'canvas',
    steps: [
      {
        target: ['share'],
        title: 'Open Settings',
        body: 'Settings brings together Workspace mode, Project (Connect GitHub, Preview command and .env), Team and invites over Tailscale, AI accounts and Agents delegate rules.',
        doThis: 'Click Settings in the sidebar.',
        done: (_s, _b, q) => q('share-modal'),
      },
      {
        target: ['share-modal'],
        title: 'Configure accounts, GitHub and team',
        body: 'Connect Claude, ChatGPT or Gemini accounts under AI accounts (personal or shared with automatic failover), link a GitHub repo under Project, or copy a one-time invite link under Team and invites.',
        doThis: 'Look through the tabs on the left, then close Settings when ready.',
        manual: true,
      },
      {
        target: ['astro'],
        title: 'Ask Astro any time',
        body: 'Astro stays available at the bottom left across every tab. Ask how anything in Strata works, drop screenshots, or ask Astro to create tasks, organize Canvas cards or draft visuals for you.',
        doThis: 'Click Astro to open your workspace assistant.',
        manual: true,
      },
    ],
  },
];

export const GUIDE_TOGGLE = 'strata:guide-toggle';
const STORE_KEY = 'strata.guide';
type Saved = { completed: string[] };
const loadSaved = (): Saved => {
  try {
    return { completed: [], ...JSON.parse(localStorage.getItem(STORE_KEY) || '{}') };
  } catch {
    return { completed: [] };
  }
};

const find = (names: string[]): HTMLElement | null => {
  for (const n of names) {
    for (const el of Array.from(document.querySelectorAll<HTMLElement>(`[data-guide="${n}"]`))) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) return el;
    }
  }
  return null;
};
const q: Q = (name) => !!find([name]);

/**
 * Hand-holding walkthroughs. The question mark at the bottom of the sidebar opens them; each step
 * points at the real control, says what to do, and moves on by itself once you have done it.
 */
export function Guide({
  signals,
  onGoTo,
  autoStart,
  onAutoStarted,
}: {
  signals: GuideSignals;
  onGoTo: (module: ModuleId) => void;
  autoStart?: string | null;
  onAutoStarted?: () => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [tourId, setTourId] = useState<string | null>(null);
  const [stepIx, setStepIx] = useState(0);
  const [finished, setFinished] = useState(false);
  const [rect, setRect] = useState<DOMRect | null>(null);
  // A menu the person opened (such as the model picker) should not sit under the guide card.
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [saved, setSaved] = useState<Saved>(loadSaved);
  const startCounts = useRef<GuideSignals>(signals);
  const signalsRef = useRef(signals);
  signalsRef.current = signals;
  const cardRef = useRef<HTMLDivElement>(null);
  const [cardSize, setCardSize] = useState({ w: 320, h: 180 });

  const tourIdRef = useRef(tourId);
  tourIdRef.current = tourId;
  const tour = TOURS.find((t) => t.id === tourId) ?? null;
  const step = tour && !finished ? tour.steps[stepIx] : null;

  const goStep = useCallback((ix: number) => {
    startCounts.current = signalsRef.current;
    setStepIx(ix);
  }, []);

  const start = useCallback(
    (id: string) => {
      const t = TOURS.find((x) => x.id === id);
      if (!t) return;
      setMenuOpen(false);
      setFinished(false);
      setTourId(id);
      // Tours that do not begin by opening their module jump straight to it.
      if (!t.steps[0].target[0].startsWith('nav-') && signalsRef.current.module !== t.module) onGoTo(t.module);
      startCounts.current = signalsRef.current;
      setStepIx(0);
    },
    [onGoTo]
  );

  const stop = () => {
    setTourId(null);
    setFinished(false);
    setRect(null);
  };

  const complete = useCallback(() => {
    setFinished(true);
    setRect(null);
    setSaved((prev) => {
      const next = { ...prev, completed: Array.from(new Set([...prev.completed, tourId!])) };
      localStorage.setItem(STORE_KEY, JSON.stringify(next));
      return next;
    });
  }, [tourId]);

  const advance = useCallback(() => {
    if (!tour) return;
    if (stepIx + 1 >= tour.steps.length) complete();
    else goStep(stepIx + 1);
  }, [tour, stepIx, complete, goStep]);

  useEffect(() => {
    if (autoStart) {
      start(autoStart);
      onAutoStarted?.();
    }
  }, [autoStart, start, onAutoStarted]);

  // Follow the target as the page moves, and move on once the step is done.
  useEffect(() => {
    if (!step) return;
    const tick = () => {
      const el = find(step.target);
      setRect(el ? el.getBoundingClientRect() : null);
      setPopoverOpen(q('model-open'));
      if (step.done?.(signalsRef.current, startCounts.current, q)) advance();
    };
    tick();
    const id = window.setInterval(tick, 250);
    window.addEventListener('resize', tick);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('resize', tick);
    };
  }, [step, advance]);

  useLayoutEffect(() => {
    if (cardRef.current) {
      const r = cardRef.current.getBoundingClientRect();
      if (Math.abs(r.width - cardSize.w) > 1 || Math.abs(r.height - cardSize.h) > 1) setCardSize({ w: r.width, h: r.height });
    }
  });

  // The question mark in the sidebar toggles the walkthroughs.
  useEffect(() => {
    const toggle = () => {
      if (tourIdRef.current) {
        setTourId(null);
        setFinished(false);
        setRect(null);
      } else setMenuOpen((v) => !v);
    };
    window.addEventListener(GUIDE_TOGGLE, toggle);
    return () => window.removeEventListener(GUIDE_TOGGLE, toggle);
  }, []);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && menuOpen) setMenuOpen(false);
    };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [menuOpen]);

  // During a walkthrough: right arrow for next, left for back, Esc to leave. Typing is left alone.
  useEffect(() => {
    if (!tour) return;
    const keys = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        setTourId(null);
        setFinished(false);
        setRect(null);
      } else if (e.key === 'ArrowRight' && !finished) {
        e.preventDefault();
        advance();
      } else if (e.key === 'ArrowLeft' && !finished && stepIx > 0) {
        e.preventDefault();
        goStep(stepIx - 1);
      }
    };
    window.addEventListener('keydown', keys);
    return () => window.removeEventListener('keydown', keys);
  }, [tour, finished, stepIx, advance, goStep]);

  // Place the card beside the target, inside the window.
  const PAD = 6;
  const GAP = 12;
  let cardPos: { left: number; top: number } = { left: 252, top: window.innerHeight - cardSize.h - 16 };
  if (rect) {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const below = rect.bottom + PAD + GAP;
    const above = rect.top - PAD - GAP - cardSize.h;
    const big = rect.height > vh * 0.6;
    let top: number;
    let left: number;
    if (big) {
      // Large targets such as a modal: sit beside it, or inside its corner.
      left = rect.right + GAP + cardSize.w < vw ? rect.right + GAP : rect.left - GAP - cardSize.w;
      if (left < 8) left = vw - cardSize.w - 16;
      top = Math.min(Math.max(rect.top, 16), vh - cardSize.h - 16);
    } else {
      top = below + cardSize.h < vh - 8 ? below : above > 8 ? above : Math.max(8, vh - cardSize.h - 8);
      left = rect.left + rect.width / 2 - cardSize.w / 2;
      // A target near the side of the page: put the card next to it instead.
      if (top === Math.max(8, vh - cardSize.h - 8) && below + cardSize.h >= vh - 8 && above <= 8) {
        left = rect.right + GAP + cardSize.w < vw ? rect.right + GAP : rect.left - GAP - cardSize.w;
      }
    }
    cardPos = { left: Math.min(Math.max(left, 8), vw - cardSize.w - 8), top };
  }

  const missing = step && !rect;
  const targetModule = tour && missing ? tour.module : null;

  return (
    <>
      {step && rect && (
        <>
          <div
            className="fixed z-[65] pointer-events-none rounded-[10px] transition-all duration-200"
            style={{
              left: Math.max(2, rect.left - PAD),
              top: Math.max(2, rect.top - PAD),
              width: Math.min(window.innerWidth - 2, rect.right + PAD) - Math.max(2, rect.left - PAD),
              height: Math.min(window.innerHeight - 2, rect.bottom + PAD) - Math.max(2, rect.top - PAD),
              boxShadow: '0 0 0 9999px rgba(0,0,0,0.42)',
              outline: '1.5px solid var(--text-primary)',
            }}
          />
          <span className="fixed z-[66] pointer-events-none w-2.5 h-2.5" style={{ left: Math.min(rect.right - 2, window.innerWidth - 14), top: Math.max(rect.top - 7, 4) }}>
            <span className="absolute inset-0 rounded-full bg-[var(--accent)] animate-ping opacity-60" />
            <span className="absolute inset-0 rounded-full bg-[var(--accent)]" />
          </span>
        </>
      )}

      {tour && (step || finished) && (
        <div
          ref={cardRef}
          role="dialog"
          aria-label={finished ? 'Walkthrough finished' : step!.title}
          className="fixed z-[70] w-[320px] rounded-[12px] bg-elevated border border-strong p-4 space-y-3 transition-[left,top] duration-200"
          style={finished ? { left: 252, bottom: 16 } : { ...cardPos, opacity: popoverOpen ? 0 : 1, pointerEvents: popoverOpen ? 'none' : undefined }}
        >
          {finished ? (
            <>
              <div className="flex items-start justify-between gap-3">
                <div className="text-[14px] font-medium text-primary">{tour.title}: done</div>
                <button onClick={stop} className="text-muted hover:text-primary cursor-pointer" aria-label="Close">
                  <X className="w-4 h-4" strokeWidth={1.5} />
                </button>
              </div>
              <p className="text-[12.5px] text-secondary leading-relaxed">
                That is the whole loop. Pick another walkthrough from the question mark at the bottom of the sidebar whenever you want a hand.
              </p>
              <div className="flex justify-end gap-2">
                <button
                  onClick={() => {
                    stop();
                    setMenuOpen(true);
                  }}
                  className="h-8 px-3 rounded-[8px] text-[12.5px] text-secondary hover:text-primary cursor-pointer"
                >
                  More walkthroughs
                </button>
                <button onClick={stop} className="h-8 px-3.5 rounded-[8px] btn-primary text-[12.5px] font-medium cursor-pointer">
                  Close
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-[11.5px] text-muted tabular-nums">
                    {tour.title} · Step {stepIx + 1} of {tour.steps.length}
                  </div>
                  <div className="text-[14px] font-medium text-primary mt-0.5">{step!.title}</div>
                </div>
                <button onClick={stop} className="text-muted hover:text-primary cursor-pointer shrink-0" aria-label="Stop walkthrough">
                  <X className="w-4 h-4" strokeWidth={1.5} />
                </button>
              </div>
              <p className="text-[12.5px] text-secondary leading-relaxed">{step!.body}</p>
              {step!.doThis && (
                <div className="rounded-[8px] bg-subtle border border-hairline px-3 py-2 text-[12.5px] text-primary leading-relaxed flex gap-2">
                  <span className="mt-[5px] w-1.5 h-1.5 rounded-full bg-[var(--accent)] shrink-0" />
                  <span>{step!.doThis}</span>
                </div>
              )}
              {missing && (
                <p className="text-[12px] text-muted leading-relaxed">
                  {targetModule && signals.module !== targetModule
                    ? 'This part lives in another view.'
                    : 'Waiting for this to appear on screen. Finish the step before, or skip ahead.'}
                </p>
              )}
              <div className="flex items-center justify-between pt-0.5">
                <div className="flex gap-1" title="Arrow keys move between steps. Esc leaves the walkthrough.">
                  {tour.steps.map((_, i) => (
                    <span key={i} className={`h-1 w-4 rounded-full ${i <= stepIx ? 'bg-[var(--text-primary)]' : 'bg-subtle border border-hairline'}`} />
                  ))}
                </div>
                <div className="flex items-center gap-1.5">
                  {stepIx > 0 && (
                    <button onClick={() => goStep(stepIx - 1)} className="h-7 px-2.5 rounded-[6px] text-[12px] text-secondary hover:text-primary cursor-pointer">
                      Back
                    </button>
                  )}
                  {targetModule && signals.module !== targetModule ? (
                    <button onClick={() => onGoTo(targetModule)} className="h-7 px-3 rounded-[6px] btn-primary text-[12px] font-medium cursor-pointer">
                      Take me there
                    </button>
                  ) : step!.manual || missing ? (
                    <button onClick={advance} className="h-7 px-3 rounded-[6px] btn-primary text-[12px] font-medium cursor-pointer">
                      {stepIx + 1 === tour.steps.length ? 'Finish' : 'Next'}
                    </button>
                  ) : (
                    <button onClick={advance} className="h-7 px-2.5 rounded-[6px] text-[12px] text-muted hover:text-primary cursor-pointer">
                      Skip
                    </button>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {menuOpen && !tour && (
        <div className="fixed z-[70] left-[252px] bottom-4 w-[356px] max-h-[85vh] flex flex-col rounded-[12px] bg-elevated border border-strong overflow-hidden">
          <div className="px-4 pt-3.5 pb-2.5 border-b border-hairline flex items-start justify-between gap-3 shrink-0">
            <div>
              <div className="text-[14px] font-medium text-primary">Guided walkthroughs</div>
              <p className="text-[12px] text-secondary mt-0.5 leading-relaxed">
                Pick one and Strata points at each thing to click. It moves on when you do it, and you can stop any time.
              </p>
            </div>
            <button onClick={() => setMenuOpen(false)} className="text-muted hover:text-primary cursor-pointer shrink-0" aria-label="Close">
              <X className="w-4 h-4" strokeWidth={1.5} />
            </button>
          </div>
          <div className="p-1.5 space-y-0.5 overflow-y-auto">
            {TOURS.map((t) => {
              const done = saved.completed.includes(t.id);
              return (
                <button
                  key={t.id}
                  onClick={() => start(t.id)}
                  className="w-full px-3 py-2 rounded-[8px] hover-surface flex items-start justify-between gap-3 text-left cursor-pointer"
                >
                  <span className="min-w-0">
                    <span className="block text-[13px] text-primary">{t.title}</span>
                    <span className="block text-[12px] text-muted mt-0.5">{t.summary}</span>
                  </span>
                  <span className="text-[11.5px] text-muted shrink-0 mt-0.5 flex items-center gap-1 tabular-nums">
                    {done ? (
                      <>
                        <Check className="w-3.5 h-3.5" strokeWidth={1.5} /> Done
                      </>
                    ) : (
                      `${t.steps.length} steps`
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

    </>
  );
}
