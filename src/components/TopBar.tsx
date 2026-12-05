import React from 'react';
import { Search, MessageSquare, Plus, Download, Menu } from 'lucide-react';
import { ModuleId, Project } from '../types/strata';

interface TopBarProps {
  project: Project;
  activeModule: ModuleId;
  agentDrawerOpen: boolean;
  onToggleAgentDrawer: () => void;
  onOpenCommand: () => void;
  onStartOnboardingDemo: () => void;
  onOpenImportProject: () => void;
  onSwitchToOngoing: () => void;
  /** Opens the sidebar on narrow screens. */
  onOpenNav?: () => void;
  onRename: (name: string) => void;
}

const TITLES: Record<ModuleId, string> = {
  canvas: 'Canvas',
  agents: 'Agents',
  context: 'Context',
  blueprints: 'Blueprints',
  tasks: 'Tasks',
  files: 'Files',
  feedback: 'Feedback',
};

export const TopBar: React.FC<TopBarProps> = ({
  project,
  activeModule,
  agentDrawerOpen,
  onToggleAgentDrawer,
  onOpenCommand,
  onStartOnboardingDemo,
  onOpenImportProject,
  onSwitchToOngoing,
  onOpenNav,
  onRename,
}) => {
  const save = (el: HTMLInputElement) => {
    const name = el.value.trim().slice(0, 80);
    if (name && name !== project.name) onRename(name);
    else el.value = project.name;
  };

  return (
    <header className="h-12 shrink-0 border-b border-hairline bg-canvas px-6 max-md:px-3 flex items-center justify-between gap-4">
      <div className="flex items-center gap-2 text-[13px] min-w-0">
        {onOpenNav && (
          <button onClick={onOpenNav} className="md:hidden -ml-1 w-8 h-8 rounded-[6px] hover-surface flex items-center justify-center text-secondary cursor-pointer" aria-label="Open menu">
            <Menu className="w-4 h-4" strokeWidth={1.5} />
          </button>
        )}
        <input
          key={project.id + project.name}
          defaultValue={project.name}
          aria-label="Rename project"
          title="Rename project"
          maxLength={80}
          onBlur={(e) => save(e.currentTarget)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
            if (e.key === 'Escape') {
              e.currentTarget.value = project.name;
              e.currentTarget.blur();
            }
          }}
          className="max-md:hidden min-w-0 w-[18ch] truncate bg-transparent text-muted hover:text-primary focus:text-primary rounded-[4px] px-1 -mx-1 outline-none focus:bg-subtle"
        />
        <span className="text-muted max-md:hidden">/</span>
        <span className="font-medium text-primary">{TITLES[activeModule]}</span>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <button
          onClick={onOpenImportProject}
          className="h-8 px-3 rounded-[8px] bg-surface border border-hairline hover:border-strong flex items-center gap-1.5 text-[12px] text-secondary hover:text-primary transition-colors cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" strokeWidth={1.5} />
          <span className="max-md:hidden">Import project</span>
        </button>

        {(
          <button
            onClick={onStartOnboardingDemo}
            className="h-8 px-3 rounded-[8px] bg-surface border border-hairline hover:border-strong flex items-center gap-1.5 text-[12px] text-secondary hover:text-primary transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
            <span className="max-md:hidden">New project</span>
          </button>
        )}

        <button
          onClick={onOpenCommand}
          className="h-8 px-2.5 rounded-[8px] bg-surface border border-hairline hover:border-strong flex items-center gap-2 text-[12px] text-muted hover:text-primary transition-colors cursor-pointer"
        >
          <Search className="w-3.5 h-3.5" strokeWidth={1.5} />
          <span className="max-md:hidden">Search</span>
          <kbd className="max-md:hidden text-[11px] font-mono px-1.5 py-0.5 rounded-[4px] bg-subtle text-muted leading-none">
            ⌘K
          </kbd>
        </button>

        {activeModule !== 'agents' && activeModule !== 'canvas' && (
          <button
            onClick={onToggleAgentDrawer}
            className={`h-8 px-3 rounded-[8px] border flex items-center gap-1.5 text-[12px] font-medium transition-colors cursor-pointer ${
              agentDrawerOpen
                ? 'bg-selected border-strong text-primary'
                : 'bg-surface border-hairline hover:border-strong text-secondary hover:text-primary'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" strokeWidth={1.5} />
            <span className="max-md:hidden">Ask agent</span>
          </button>
        )}
      </div>
    </header>
  );
};
