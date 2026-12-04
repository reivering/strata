import React, { useState } from 'react';
import { X } from 'lucide-react';

const inputClass =
  'w-full h-9 px-3 rounded-[8px] bg-canvas border border-hairline text-[13px] text-primary placeholder:text-muted outline-none focus:border-strong';

export const NewProjectModal: React.FC<{ open: boolean; onClose: () => void; onCreate: (name: string) => Promise<void> }> = ({ open, onClose, onCreate }) => {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4" onClick={onClose}>
      <form
        role="dialog"
        aria-modal="true"
        aria-label="New project"
        onClick={(e) => e.stopPropagation()}
        onSubmit={async (e) => {
          e.preventDefault();
          if (!name.trim()) return;
          setBusy(true);
          setError(null);
          try {
            await onCreate(name.trim());
            setName('');
            onClose();
          } catch (err) {
            setError((err as Error).message);
          } finally {
            setBusy(false);
          }
        }}
        className="w-full max-w-[400px] rounded-[16px] bg-elevated border border-strong p-5 space-y-4"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-[15px] font-semibold text-primary">New project</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="text-muted hover:text-primary cursor-pointer">
            <X className="w-4 h-4" strokeWidth={1.5} />
          </button>
        </div>
        <p className="text-[12.5px] text-secondary leading-relaxed">You get a blank canvas to sketch on. Finalize design later turns it into docs, a blueprint and tasks.</p>
        <input autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Project name" aria-label="Project name" className={inputClass} />
        {error && <div className="text-[12px] text-secondary">{error}</div>}
        <button type="submit" disabled={busy || !name.trim()} className="w-full h-9 rounded-[8px] btn-primary text-[13px] font-medium cursor-pointer disabled:opacity-40">
          {busy ? 'Creating' : 'Create project'}
        </button>
      </form>
    </div>
  );
};
