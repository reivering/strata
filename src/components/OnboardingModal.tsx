import React, { useState } from 'react';
import { Check, ArrowRight, X, Workflow, Download, Kanban } from 'lucide-react';

export interface ProviderAuthState {
  claude: boolean;
  codex: boolean;
  gemini: boolean;
  github: boolean;
  drive: boolean;
}

interface OnboardingModalProps {
  open: boolean;
  authState: ProviderAuthState;
  onToggleProvider: (provider: keyof ProviderAuthState) => void;
  onFinishPath: (path: 'canvas' | 'import' | 'sample', enableGuide: boolean) => void;
  onClose: () => void;
}

export const OnboardingModal: React.FC<OnboardingModalProps> = ({
  open,
  authState,
  onToggleProvider,
  onFinishPath,
  onClose,
}) => {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [driveUrl, setDriveUrl] = useState('');
  const [guideEnabled, setGuideEnabled] = useState(true);

  if (!open) return null;

  const connectedAgentsCount = [authState.claude, authState.codex, authState.gemini].filter(Boolean).length;

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
      <div className="w-full max-w-[600px] rounded-[16px] bg-elevated border border-strong overflow-hidden">
        {/* Top bar with Strata mark + step dots */}
        <div className="px-6 py-4 border-b border-hairline flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-6 h-6 rounded-[6px] bg-accent flex items-center justify-center">
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
                <path d="M2 4.5L8 2L14 4.5L8 7L2 4.5Z" fill="white" />
                <path
                  d="M2 8L8 10.5L14 8"
                  stroke="white"
                  strokeOpacity="0.8"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M2 11.2L8 13.7L14 11.2"
                  stroke="white"
                  strokeOpacity="0.55"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
            <span className="text-[14px] font-semibold text-primary">Strata setup</span>
            <span className="text-[12px] text-muted">· Step {step} of 3</span>
          </div>

          <button
            onClick={onClose}
            className="text-[12px] text-muted hover:text-primary flex items-center gap-1 cursor-pointer"
          >
            <span>Skip</span>
            <X className="w-3.5 h-3.5" strokeWidth={1.5} />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {/* STEP 1: One-click OAuth agent connections */}
          {step === 1 && (
            <div className="space-y-4">
              <div>
                <h2 className="text-[18px] font-semibold text-primary">Connect your AI accounts</h2>
                <p className="text-[13px] text-secondary mt-1 leading-relaxed">
                  Sign in with one click using OAuth so Strata can run Claude, Codex and Gemini directly inside your workspace on your existing plans.
                </p>
              </div>

              <div className="divide-y divide-hairline rounded-[12px] bg-surface border border-hairline overflow-hidden">
                {[
                  {
                    key: 'claude' as const,
                    name: 'Claude',
                    sub: 'Anthropic OAuth (Claude Pro / Max subscription or local CLI session)',
                  },
                  {
                    key: 'codex' as const,
                    name: 'ChatGPT / Codex',
                    sub: 'OpenAI OAuth (ChatGPT Plus / Pro subscription or local Codex session)',
                  },
                  {
                    key: 'gemini' as const,
                    name: 'Gemini',
                    sub: 'Google OAuth (Gemini Pro / AI Studio account)',
                  },
                ].map((item) => {
                  const connected = authState[item.key];
                  return (
                    <div key={item.key} className="p-4 flex items-center justify-between gap-4">
                      <div className="min-w-0">
                        <div className="text-[13.5px] font-medium text-primary">{item.name}</div>
                        <div className="text-[12px] text-muted mt-0.5">{item.sub}</div>
                      </div>
                      <button
                        onClick={() => onToggleProvider(item.key)}
                        className={`h-8 px-3.5 rounded-[8px] text-[12px] font-medium shrink-0 flex items-center gap-1.5 cursor-pointer transition-colors ${
                          connected
                            ? 'bg-subtle text-primary border border-hairline hover:border-strong'
                            : 'btn-primary'
                        }`}
                      >
                        {connected && <Check className="w-3.5 h-3.5" strokeWidth={1.5} />}
                        <span>{connected ? 'Connected' : 'Sign in with OAuth'}</span>
                      </button>
                    </div>
                  );
                })}
              </div>

              <div className="flex items-center justify-between pt-1">
                <span className="text-[12px] text-muted">
                  {connectedAgentsCount} of 3 providers signed in
                </span>
                <button
                  onClick={() => setStep(2)}
                  className="h-9 px-4 rounded-[8px] btn-primary text-[13px] font-medium flex items-center gap-1.5 cursor-pointer"
                >
                  <span>Continue</span>
                  <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.5} />
                </button>
              </div>
            </div>
          )}

          {/* STEP 2: Connect GitHub & Cloud Storage */}
          {step === 2 && (
            <div className="space-y-4">
              <div>
                <h2 className="text-[18px] font-semibold text-primary">Connect repos &amp; cloud files</h2>
                <p className="text-[13px] text-secondary mt-1 leading-relaxed">
                  Link GitHub for pull requests and direct merges, and mirror a Google Drive or SharePoint folder into your Files tab. You can change these anytime in Connectors.
                </p>
              </div>

              <div className="divide-y divide-hairline rounded-[12px] bg-surface border border-hairline overflow-hidden">
                <div className="p-4 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-[13.5px] font-medium text-primary">GitHub</div>
                    <div className="text-[12px] text-muted mt-0.5">
                      OAuth sign-in for repository scanning, branches, CI status and pull request merges
                    </div>
                  </div>
                  <button
                    onClick={() => onToggleProvider('github')}
                    className={`h-8 px-3.5 rounded-[8px] text-[12px] font-medium shrink-0 flex items-center gap-1.5 cursor-pointer ${
                      authState.github ? 'bg-subtle text-primary border border-hairline' : 'btn-primary'
                    }`}
                  >
                    {authState.github && <Check className="w-3.5 h-3.5" strokeWidth={1.5} />}
                    <span>{authState.github ? 'Connected' : 'Connect GitHub'}</span>
                  </button>
                </div>

                <div className="p-4 space-y-3">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <div className="text-[13.5px] font-medium text-primary">Google Drive or SharePoint</div>
                      <div className="text-[12px] text-muted mt-0.5">
                        Two-way mirror between Strata Files and your shared cloud folder
                      </div>
                    </div>
                    <button
                      onClick={() => onToggleProvider('drive')}
                      className={`h-8 px-3.5 rounded-[8px] text-[12px] font-medium shrink-0 flex items-center gap-1.5 cursor-pointer ${
                        authState.drive ? 'bg-subtle text-primary border border-hairline' : 'btn-primary'
                      }`}
                    >
                      {authState.drive && <Check className="w-3.5 h-3.5" strokeWidth={1.5} />}
                      <span>{authState.drive ? 'Connected' : 'Connect OAuth'}</span>
                    </button>
                  </div>

                  <input
                    value={driveUrl}
                    onChange={(e) => setDriveUrl(e.target.value)}
                    placeholder="Optional: paste a Google Drive or SharePoint folder URL"
                    className="w-full h-8 px-3 rounded-[8px] bg-canvas border border-hairline font-mono text-[12px] text-primary placeholder:text-muted outline-none focus:border-strong"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between pt-1">
                <button
                  onClick={() => setStep(1)}
                  className="h-9 px-3 rounded-[8px] text-[13px] text-secondary hover:text-primary cursor-pointer"
                >
                  Back
                </button>
                <button
                  onClick={() => setStep(3)}
                  className="h-9 px-4 rounded-[8px] btn-primary text-[13px] font-medium flex items-center gap-1.5 cursor-pointer"
                >
                  <span>Continue</span>
                  <ArrowRight className="w-3.5 h-3.5" strokeWidth={1.5} />
                </button>
              </div>
            </div>
          )}

          {/* STEP 3: Choose starting workflow + Interactive Walkthrough toggle */}
          {step === 3 && (
            <div className="space-y-4">
              <div>
                <h2 className="text-[18px] font-semibold text-primary">How do you want to start?</h2>
                <p className="text-[13px] text-secondary mt-1 leading-relaxed">
                  Pick a starting point. Strata walks you through each layer as you go.
                </p>
              </div>

              <div className="space-y-2.5">
                {[
                  {
                    id: 'canvas' as const,
                    title: 'Design a new project on Canvas',
                    desc: 'Open a shared spatial canvas with your team and AI to draft notes, wireframes and files, then finalize into milestones.',
                    icon: <Workflow className="w-4 h-4 text-secondary" strokeWidth={1.5} />,
                  },
                  {
                    id: 'import' as const,
                    title: 'Import an existing repo & Claude/Codex chat',
                    desc: 'Scan your codebase into an interactive Floorplan map and migrate your existing conversation context in one prompt.',
                    icon: <Download className="w-4 h-4 text-secondary" strokeWidth={1.5} />,
                  },
                  {
                    id: 'sample' as const,
                    title: 'Explore the Teenyverse sample workspace',
                    desc: 'Jump straight into a running project with a Tasks board, Floorplan Blueprints, synced Drive Files and active Agent threads.',
                    icon: <Kanban className="w-4 h-4 text-secondary" strokeWidth={1.5} />,
                  },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    onClick={() => onFinishPath(opt.id, guideEnabled)}
                    className="w-full text-left p-4 rounded-[12px] bg-surface border border-hairline hover:border-strong transition-colors flex items-start gap-3.5 cursor-pointer group"
                  >
                    <div className="w-8 h-8 rounded-[8px] bg-subtle border border-hairline flex items-center justify-center shrink-0 mt-0.5">
                      {opt.icon}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-[13.5px] font-medium text-primary flex items-center justify-between">
                        <span>{opt.title}</span>
                        <ArrowRight
                          className="w-4 h-4 text-muted group-hover:text-primary transition-colors"
                          strokeWidth={1.5}
                        />
                      </div>
                      <p className="text-[12.5px] text-secondary mt-1 leading-relaxed">{opt.desc}</p>
                    </div>
                  </button>
                ))}
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-hairline">
                <label className="flex items-center gap-2 text-[12.5px] text-secondary cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={guideEnabled}
                    onChange={(e) => setGuideEnabled(e.target.checked)}
                    className="accent-[var(--accent)]"
                  />
                  <span>Show step-by-step walkthrough tips while I explore</span>
                </label>

                <button
                  onClick={() => setStep(2)}
                  className="h-8 px-3 rounded-[8px] text-[12.5px] text-secondary hover:text-primary cursor-pointer"
                >
                  Back
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
