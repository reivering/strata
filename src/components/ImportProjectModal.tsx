import React, { useState } from 'react';
import { X, Copy, Check, GitBranch, MessageSquare } from 'lucide-react';

interface ImportProjectModalProps {
  open: boolean;
  onClose: () => void;
  onCompleteImport: (repoUrl: string, migratedSummary: string) => void;
}

const MIGRATION_PROMPT = `Export a Strata Migration Bundle in JSON for our current project so we can move into Strata without losing any context. Include:
1. project_name & short product summary
2. confirmed_decisions (list of binding rulings & rationale)
3. open_questions (any unresolved questions and who owns them)
4. active_tasks (in-progress branches, WIP status, blockers)
5. conventions (coding rules, test commands, pitfalls to avoid)`;

export const ImportProjectModal: React.FC<ImportProjectModalProps> = ({
  open,
  onClose,
  onCompleteImport,
}) => {
  const [step, setStep] = useState<'repo' | 'chat'>('repo');
  const [repoInput, setRepoInput] = useState('https://github.com/team/teenyverse');
  const [driveInput, setDriveInput] = useState(
    'https://drive.google.com/drive/folders/1lzF62nKUa9Z5FPz9ggaFFPeQpkr3nEC_'
  );
  const [bundleInput, setBundleInput] = useState('');
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const handleCopyPrompt = () => {
    navigator.clipboard?.writeText(MIGRATION_PROMPT).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[600px] max-h-[86vh] overflow-y-auto rounded-[14px] bg-elevated border border-strong p-6 space-y-5"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-[12px] text-muted">
              Step {step === 'repo' ? '1' : '2'} of 2
            </div>
            <h2 className="text-[18px] font-semibold text-primary mt-0.5">Import existing project</h2>
          </div>
          <button onClick={onClose} className="text-muted hover:text-primary cursor-pointer">
            <X className="w-4 h-4" strokeWidth={1.5} />
          </button>
        </div>

        {step === 'repo' ? (
          <div className="space-y-4">
            <p className="text-[13px] text-secondary leading-relaxed">
              Point Strata at your existing repository and optional cloud folder. Floorplan scans the codebase to draw your Blueprint map and draft initial Context docs automatically.
            </p>

            <div className="space-y-1.5">
              <label className="text-[12px] text-secondary flex items-center gap-1.5">
                <GitBranch className="w-3.5 h-3.5" strokeWidth={1.5} />
                <span>GitHub repository or local folder path</span>
              </label>
              <input
                value={repoInput}
                onChange={(e) => setRepoInput(e.target.value)}
                className="w-full h-9 px-3 rounded-[8px] bg-canvas border border-hairline font-mono text-[12px] text-primary outline-none focus:border-strong"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-[12px] text-secondary">Google Drive or SharePoint folder to mirror (optional)</label>
              <input
                value={driveInput}
                onChange={(e) => setDriveInput(e.target.value)}
                className="w-full h-9 px-3 rounded-[8px] bg-canvas border border-hairline font-mono text-[12px] text-primary outline-none focus:border-strong"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={onClose}
                className="h-9 px-3.5 rounded-[8px] text-[13px] text-secondary hover:text-primary cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={() => setStep('chat')}
                className="h-9 px-4 rounded-[8px] btn-primary text-[13px] font-medium cursor-pointer"
              >
                Next: migrate chat context
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-[13px] text-secondary leading-relaxed">
              Copy this prompt into your current Claude, Codex or ChatGPT session so it exports all active decisions, open questions and in-progress work into Strata.
            </p>

            <div className="rounded-[10px] bg-canvas border border-hairline overflow-hidden">
              <div className="px-3.5 py-2 border-b border-hairline flex items-center justify-between bg-surface/50">
                <span className="text-[11.5px] font-mono text-muted">Migration prompt</span>
                <button
                  onClick={handleCopyPrompt}
                  className="h-7 px-2.5 rounded-[6px] bg-surface border border-hairline flex items-center gap-1.5 text-[11.5px] text-primary cursor-pointer"
                >
                  {copied ? <Check className="w-3.5 h-3.5" strokeWidth={1.5} /> : <Copy className="w-3.5 h-3.5" strokeWidth={1.5} />}
                  <span>{copied ? 'Copied' : 'Copy prompt'}</span>
                </button>
              </div>
              <pre className="p-3.5 font-mono text-[11.5px] text-secondary whitespace-pre-wrap leading-relaxed">
                {MIGRATION_PROMPT}
              </pre>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-[12px] text-secondary flex items-center gap-1.5">
                  <MessageSquare className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span>Paste exported context bundle here</span>
                </label>
                <button
                  type="button"
                  onClick={() =>
                    setBundleInput(
                      'Migrated Teenyverse rulings: deterministic tick loop, isolated worktree Postgres tests, Dec 11 model deprecation migration (PR #74), and open 0 HP strike lethality call.'
                    )
                  }
                  className="text-[11.5px] text-secondary hover:text-primary underline underline-offset-2 cursor-pointer"
                >
                  Use sample bundle
                </button>
              </div>
              <textarea
                value={bundleInput}
                onChange={(e) => setBundleInput(e.target.value)}
                rows={4}
                placeholder="Paste the JSON or Markdown output from your existing Claude or Codex chat..."
                className="w-full p-3 rounded-[8px] bg-canvas border border-hairline text-[12.5px] text-primary outline-none focus:border-strong resize-none"
              />
            </div>

            <div className="flex justify-between items-center pt-1">
              <button
                onClick={() => setStep('repo')}
                className="h-9 px-3.5 rounded-[8px] text-[13px] text-secondary hover:text-primary cursor-pointer"
              >
                Back
              </button>
              <button
                onClick={() => {
                  onCompleteImport(
                    repoInput.trim(),
                    bundleInput.trim() || 'Scanned repository structure and imported active project context.'
                  );
                  onClose();
                }}
                className="h-9 px-4 rounded-[8px] btn-primary text-[13px] font-medium cursor-pointer"
              >
                Import into Strata
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
