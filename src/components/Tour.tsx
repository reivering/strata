import React, { useEffect, useLayoutEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { ModuleId } from '../types/strata';

export interface TourStep {
  /** Matches a `data-tour` attribute in the UI. */
  target: string;
  title: string;
  body: string;
  /** Module to open before pointing at the target. */
  module?: ModuleId;
}

const CARD_W = 320;
const GAP = 12;

/**
 * Guided tour: dims the app, outlines one element at a time and explains it. If a target is
 * not on screen (for example the sidebar on a phone), the card is shown centred instead.
 */
export const Tour: React.FC<{ open: boolean; steps: TourStep[]; onStep: (step: TourStep) => void; onClose: () => void }> = ({ open, steps, onStep, onClose }) => {
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const step = steps[index];

  useEffect(() => {
    if (open) setIndex(0);
  }, [open]);

  useEffect(() => {
    if (open && step) onStep(step);
    // Only when the step changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, index]);

  // Measure after the module switch renders, and keep measuring on resize and scroll.
  useLayoutEffect(() => {
    if (!open || !step) return;
    let frame = 0;
    let last = '';
    const measure = () => {
      const el = document.querySelector<HTMLElement>(`[data-tour="${step.target}"]`);
      const r = el?.getBoundingClientRect();
      const visible = r && r.width > 0 && r.height > 0 && r.right > 0 && r.left < window.innerWidth && r.bottom > 0 && r.top < window.innerHeight;
      const key = visible ? `${r.left},${r.top},${r.width},${r.height},${window.innerWidth},${window.innerHeight}` : 'none';
      if (key === last) return;
      last = key;
      setRect(visible ? r : null);
    };
    const tick = () => {
      measure();
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [open, step]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight') setIndex((i) => Math.min(i + 1, steps.length - 1));
      else if (e.key === 'ArrowLeft') setIndex((i) => Math.max(i - 1, 0));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, steps.length, onClose]);

  if (!open || !step) return null;

  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const width = Math.min(CARD_W, vw - 2 * GAP);
  let style: React.CSSProperties = { width, left: (vw - width) / 2, top: vh / 2 - 90 };
  if (rect) {
    const below = rect.bottom + GAP + 180 < vh;
    const besideRight = rect.right + GAP + width < vw && rect.height > vh / 3;
    if (besideRight) style = { width, left: rect.right + GAP, top: Math.min(Math.max(GAP, rect.top), vh - 200) };
    else
      style = {
        width,
        left: Math.min(Math.max(GAP, rect.left), vw - width - GAP),
        ...(below ? { top: rect.bottom + GAP } : { bottom: vh - rect.top + GAP }),
      };
  }
  const last = index === steps.length - 1;

  return (
    <div className="fixed inset-0 z-[60]" aria-live="polite">
      {rect ? (
        <div
          className="fixed rounded-[10px] border-2 border-[var(--accent)] pointer-events-none transition-all duration-200"
          style={{ left: rect.left - 4, top: rect.top - 4, width: rect.width + 8, height: rect.height + 8, boxShadow: '0 0 0 9999px rgba(0,0,0,0.55)' }}
        />
      ) : (
        <div className="fixed inset-0 bg-black/55" />
      )}
      <div role="dialog" aria-label={`Tour step ${index + 1} of ${steps.length}: ${step.title}`} className="fixed rounded-[12px] bg-elevated border border-strong p-4 space-y-3" style={style}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-[11.5px] text-muted tabular-nums">
              {index + 1} of {steps.length}
            </div>
            <div className="text-[14px] font-semibold text-primary mt-0.5">{step.title}</div>
          </div>
          <button onClick={onClose} aria-label="End tour" className="text-muted hover:text-primary cursor-pointer">
            <X className="w-4 h-4" strokeWidth={1.5} />
          </button>
        </div>
        <p className="text-[12.5px] text-secondary leading-relaxed">{step.body}</p>
        <div className="flex items-center justify-between pt-1">
          <button onClick={onClose} className="text-[12px] text-muted hover:text-primary cursor-pointer">
            Skip tour
          </button>
          <div className="flex gap-2">
            {index > 0 && (
              <button onClick={() => setIndex(index - 1)} className="h-8 px-3 rounded-[8px] text-[12.5px] text-secondary hover:text-primary cursor-pointer">
                Back
              </button>
            )}
            <button autoFocus onClick={() => (last ? onClose() : setIndex(index + 1))} className="h-8 px-3.5 rounded-[8px] btn-primary text-[12.5px] font-medium cursor-pointer">
              {last ? 'Done' : 'Next'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
