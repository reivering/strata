import React, { useMemo, useRef, useState } from 'react';
import type { Member } from '../types/strata';

interface MentionOption {
  id: string;
  handle: string;
  label: string;
  sub: string;
  isAi?: boolean;
}

const AI_OPTIONS: MentionOption[] = [
  { id: 'ai', handle: '@ai', label: 'AI', sub: 'Summon active model', isAi: true },
  { id: 'claude', handle: '@claude', label: 'Claude', sub: 'Summon Anthropic model', isAi: true },
  { id: 'codex', handle: '@codex', label: 'Codex', sub: 'Summon OpenAI model', isAi: true },
  { id: 'gemini', handle: '@gemini', label: 'Gemini', sub: 'Summon Google model', isAi: true },
];

export interface MentionInputProps {
  value: string;
  onChange: (value: string) => void;
  members: Record<string, Member>;
  currentUserId?: string;
  includeAi?: boolean;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
  ariaLabel?: string;
}

/** Input with `@teammate` (and optional `@ai`/`@claude`/`@codex`/`@gemini`) autocomplete popup. */
export const MentionInput: React.FC<MentionInputProps> = ({
  value,
  onChange,
  members,
  currentUserId,
  includeAi = false,
  placeholder,
  className,
  disabled,
  ariaLabel,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [activeIdx, setActiveIdx] = useState(0);
  const [closedAt, setClosedAt] = useState<string | null>(null);

  const trigger = useMemo(() => {
    const m = value.match(/(?:^|\s)@([a-z0-9_-]*)$/i);
    if (!m) return null;
    return { query: m[1].toLowerCase(), start: value.length - m[1].length - 1 };
  }, [value]);

  const options = useMemo<MentionOption[]>(() => {
    if (!trigger) return [];
    const people: MentionOption[] = Object.values(members)
      .sort((a, b) => (a.id === currentUserId ? 1 : 0) - (b.id === currentUserId ? 1 : 0))
      .map((m) => ({
        id: m.id,
        handle: m.handle.startsWith('@') ? m.handle : `@${m.handle}`,
        label: m.name,
        sub: m.id === currentUserId ? `${m.role} · You` : m.role,
      }));
    const all = includeAi ? [...people, ...AI_OPTIONS] : people;
    if (!trigger.query) return all.slice(0, 7);
    return all
      .filter(
        (o) =>
          o.handle.toLowerCase().includes(trigger.query) ||
          o.label.toLowerCase().includes(trigger.query)
      )
      .slice(0, 7);
  }, [trigger, members, currentUserId, includeAi]);

  const open = !!trigger && options.length > 0 && closedAt !== value;

  const insert = (opt: MentionOption) => {
    if (!trigger) return;
    const next = `${value.slice(0, trigger.start)}${opt.handle} `;
    onChange(next);
    setActiveIdx(0);
    setClosedAt(null);
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIdx((i) => (i + 1) % options.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx((i) => (i - 1 + options.length) % options.length);
    } else if (e.key === 'Tab' || e.key === 'Enter') {
      e.preventDefault();
      insert(options[activeIdx % options.length]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setClosedAt(value);
    }
  };

  return (
    <div className="relative flex-1 min-w-0">
      <input
        ref={inputRef}
        value={value}
        disabled={disabled}
        aria-label={ariaLabel}
        onChange={(e) => {
          setClosedAt(null);
          setActiveIdx(0);
          onChange(e.target.value);
        }}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        className={className}
      />
      {open && (
        <div
          role="listbox"
          aria-label="Mention suggestions"
          className="absolute bottom-full left-0 mb-1.5 w-[240px] max-w-[calc(100vw-32px)] rounded-[10px] bg-elevated border border-strong p-1 z-50 shadow-lg"
        >
          {options.map((opt, idx) => (
            <button
              key={opt.id}
              type="button"
              role="option"
              aria-selected={idx === activeIdx % options.length}
              onMouseDown={(e) => {
                e.preventDefault();
                insert(opt);
              }}
              className={`w-full px-2.5 py-1.5 rounded-[6px] flex items-center justify-between gap-2 text-left text-[12px] cursor-pointer ${
                idx === activeIdx % options.length ? 'bg-selected text-primary' : 'text-secondary hover-surface hover:text-primary'
              }`}
            >
              <span className="truncate font-medium">
                {opt.label} <span className="font-mono text-[11px] text-muted">{opt.handle}</span>
              </span>
              <span className="text-[11px] text-muted shrink-0">{opt.isAi ? 'AI' : opt.sub}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
