import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  /** Optional runner statuses so unconfigured AIs are hidden from `@` suggestions. */
  runners?: Record<string, { available?: boolean }>;
  currentUserId?: string;
  includeAi?: boolean;
  multiline?: boolean;
  onSubmit?: () => void;
  onPasteFiles?: (files: File[]) => void;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
  ariaLabel?: string;
}

/** Input / auto-growing textarea with `@teammate` (and optional `@ai`/`@claude`/`@codex`/`@gemini`) autocomplete popup. */
export const MentionInput: React.FC<MentionInputProps> = ({
  value,
  onChange,
  members,
  runners,
  currentUserId,
  includeAi = false,
  multiline = false,
  onSubmit,
  onPasteFiles,
  placeholder,
  className,
  disabled,
  ariaLabel,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [activeIdx, setActiveIdx] = useState(0);
  const [closedAt, setClosedAt] = useState<string | null>(null);

  // Dynamically grow textarea height up to 180px so multi-line paragraphs stay readable while typing.
  useEffect(() => {
    if (!multiline || !textareaRef.current) return;
    const el = textareaRef.current;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [value, multiline]);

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
    const aiChoices = includeAi
      ? AI_OPTIONS.filter((opt) => {
          if (!runners) return true;
          const claudeOk = runners['claude-opus']?.available;
          const codexOk = runners['codex']?.available;
          const geminiOk = runners['gemini']?.available;
          const anyConfigured = Boolean(claudeOk || codexOk || geminiOk);
          if (opt.id === 'ai') return anyConfigured || Object.keys(runners).length > 0;
          if (opt.id === 'claude') return Boolean(claudeOk);
          if (opt.id === 'codex') return Boolean(codexOk);
          if (opt.id === 'gemini') return Boolean(geminiOk);
          return true;
        })
      : [];
    const all = [...people, ...aiChoices];
    if (!trigger.query) return all.slice(0, 7);
    return all
      .filter(
        (o) =>
          o.handle.toLowerCase().includes(trigger.query) ||
          o.label.toLowerCase().includes(trigger.query)
      )
      .slice(0, 7);
  }, [trigger, members, runners, currentUserId, includeAi]);

  const open = !!trigger && options.length > 0 && closedAt !== value;

  const focusField = () => {
    requestAnimationFrame(() => {
      if (multiline) textareaRef.current?.focus();
      else inputRef.current?.focus();
    });
  };

  const insert = (opt: MentionOption) => {
    if (!trigger) return;
    const next = `${value.slice(0, trigger.start)}${opt.handle} `;
    onChange(next);
    setActiveIdx(0);
    setClosedAt(null);
    focusField();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (open) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIdx((i) => (i + 1) % options.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIdx((i) => (i - 1 + options.length) % options.length);
        return;
      }
      if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
        e.preventDefault();
        insert(options[activeIdx % options.length]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setClosedAt(value);
        return;
      }
    }
    if (multiline && e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      onSubmit?.();
    }
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    if (!onPasteFiles) return;
    const files = Array.from(e.clipboardData?.files ?? []);
    if (files.length) {
      e.preventDefault();
      onPasteFiles(files);
    }
  };

  return (
    <div className="relative flex-1 min-w-0">
      {multiline ? (
        <textarea
          ref={textareaRef}
          rows={1}
          value={value}
          disabled={disabled}
          aria-label={ariaLabel}
          onChange={(e) => {
            setClosedAt(null);
            setActiveIdx(0);
            onChange(e.target.value);
          }}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
          placeholder={placeholder}
          className={`${className ?? ''} resize-none overflow-y-auto leading-relaxed`}
        />
      ) : (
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
          onPaste={handlePaste}
          placeholder={placeholder}
          className={className}
        />
      )}
      {open && (
        <div
          role="listbox"
          aria-label="Mention suggestions"
          className="absolute left-0 right-0 bottom-full mb-1.5 z-40 rounded-[10px] bg-elevated border border-strong p-1 shadow-xl space-y-0.5 max-h-[220px] overflow-y-auto"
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
              className={`w-full px-2.5 py-1.5 rounded-[7px] text-left flex items-center justify-between gap-2 text-[12px] cursor-pointer ${
                idx === activeIdx % options.length ? 'bg-selected text-primary' : 'text-secondary hover-surface hover:text-primary'
              }`}
            >
              <span className="truncate">
                <span className="font-medium text-primary">{opt.label}</span>{' '}
                <span className="font-mono text-[11px] text-muted">{opt.handle}</span>
              </span>
              <span className="text-[11px] text-muted shrink-0">{opt.isAi ? 'AI' : opt.sub}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
