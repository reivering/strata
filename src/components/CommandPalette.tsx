import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search, CornerDownLeft } from 'lucide-react';
import { BlueprintDoc, ContextDoc, ModuleId, TaskItem } from '../types/strata';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  tasks: TaskItem[];
  contextDocs: ContextDoc[];
  blueprints: BlueprintDoc[];
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onStartOnboarding: () => void;
  onNavigate: (mod: ModuleId, itemId?: string) => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onClose,
  tasks,
  contextDocs,
  blueprints,
  theme,
  onToggleTheme,
  onStartOnboarding,
  onNavigate,
}) => {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const items = useMemo(() => {
    const all = [
      {
        id: 'act-onb',
        group: 'Workspace',
        title: 'Start new project onboarding canvas',
        onSelect: onStartOnboarding,
      },
      {
        id: 'act-agents',
        group: 'Workspace',
        title: 'Open Agents chat',
        onSelect: () => onNavigate('agents'),
      },
      ...tasks.map((t) => ({
        id: t.id,
        group: 'Tasks',
        title: `${t.id}  ${t.title}`,
        onSelect: () => onNavigate('tasks', t.id),
      })),
      ...contextDocs.map((doc) => ({
        id: doc.id,
        group: 'Context',
        title: `${doc.id}  ${doc.title}`,
        onSelect: () => onNavigate('context', doc.id),
      })),
      ...blueprints.map((bp) => ({
        id: bp.id,
        group: 'Blueprints',
        title: `${bp.id}  ${bp.title}`,
        onSelect: () => onNavigate('blueprints', bp.id),
      })),
      {
        id: 'act-theme',
        group: 'Appearance',
        title: theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode',
        onSelect: onToggleTheme,
      },
    ];

    if (!query.trim()) return all.slice(0, 9);
    const q = query.toLowerCase();
    return all.filter((i) => i.title.toLowerCase().includes(q) || i.group.toLowerCase().includes(q));
  }, [query, tasks, contextDocs, blueprints, theme, onNavigate, onToggleTheme, onStartOnboarding]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/55 flex items-start justify-center pt-[15vh] px-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[540px] bg-elevated border border-strong rounded-[12px] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="h-12 px-4 border-b border-hairline flex items-center gap-3">
          <Search className="w-4 h-4 text-muted" strokeWidth={1.5} />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search"
            className="flex-1 bg-transparent text-[13px] text-primary placeholder:text-muted outline-none"
          />
          <kbd className="text-[11px] font-mono px-1.5 py-0.5 rounded-[4px] bg-subtle text-muted">Esc</kbd>
        </div>

        <div className="max-h-[340px] overflow-y-auto p-1.5">
          {items.length === 0 ? (
            <div className="py-8 text-center text-[13px] text-muted">No matches</div>
          ) : (
            items.map((item) => (
              <button
                key={item.id}
                onClick={() => {
                  item.onSelect();
                  onClose();
                }}
                className="w-full h-9 px-3 rounded-[8px] hover-surface flex items-center justify-between text-left cursor-pointer group"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="text-[12px] text-muted w-24 shrink-0">{item.group}</span>
                  <span className="text-[13px] text-primary truncate">{item.title}</span>
                </div>
                <CornerDownLeft className="w-3.5 h-3.5 text-muted opacity-0 group-hover:opacity-100 shrink-0" strokeWidth={1.5} />
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
