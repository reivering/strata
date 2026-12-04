import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Folder, HardDrive } from 'lucide-react';
import { api, post } from '../lib/api';

type Root = { source: 'google-drive' | 'onedrive' | 'sharepoint'; label: string; path: string };
type Listing = { path: string; name: string; parent: string | null; folders: { name: string; path: string }[] };

/**
 * Pick a folder that Google Drive for desktop or OneDrive already syncs on this computer.
 * No OAuth app or sign-in: the desktop app keeps the folder in sync with the cloud.
 */
export function SyncFolderPicker({ onPick, busy, suggestedName }: { onPick: (path: string) => void; busy?: boolean; suggestedName: string }) {
  const [roots, setRoots] = useState<Root[] | null>(null);
  const [listing, setListing] = useState<Listing | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<{ roots: Root[] }>('/api/sync-folders').then(
      (r) => setRoots(r.roots),
      () => setRoots([])
    );
  }, []);

  const open = async (path: string) => {
    setError(null);
    try {
      setListing(await api<Listing>(`/api/sync-folders/browse?path=${encodeURIComponent(path)}`));
    } catch (e) {
      setError((e as Error).message);
    }
  };

  if (!roots) return <div className="h-24" />;

  if (!roots.length) {
    return (
      <div className="rounded-[10px] border border-hairline p-4 space-y-2">
        <p className="text-[12.5px] text-secondary leading-relaxed">
          No Google Drive or OneDrive folder found on this computer. Install one and sign in, and Strata mirrors through it with no other setup.
        </p>
        <div className="flex gap-3 text-[12px]">
          <a className="text-primary underline underline-offset-2" href="https://www.google.com/drive/download/" target="_blank" rel="noreferrer">
            Google Drive for desktop
          </a>
          <a className="text-primary underline underline-offset-2" href="https://www.microsoft.com/microsoft-365/onedrive/download" target="_blank" rel="noreferrer">
            OneDrive
          </a>
        </div>
      </div>
    );
  }

  if (!listing) {
    return (
      <div className="divide-y divide-hairline rounded-[10px] border border-hairline overflow-hidden">
        {roots.map((r) => (
          <button key={r.path} type="button" onClick={() => void open(r.path)} className="w-full px-3.5 h-11 flex items-center justify-between hover-surface cursor-pointer text-left">
            <span className="flex items-center gap-2.5 min-w-0">
              <HardDrive className="w-4 h-4 text-muted shrink-0" strokeWidth={1.5} />
              <span className="text-[13px] text-primary">{r.label}</span>
              <span className="font-mono text-[11.5px] text-muted truncate">{r.path}</span>
            </span>
            <ChevronRight className="w-4 h-4 text-muted shrink-0" strokeWidth={1.5} />
          </button>
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => (listing.parent ? void open(listing.parent) : setListing(null))}
          className="h-7 px-2 rounded-[6px] text-[12px] text-secondary hover:text-primary flex items-center gap-1 cursor-pointer"
        >
          <ChevronLeft className="w-3.5 h-3.5" strokeWidth={1.5} />
          <span>Back</span>
        </button>
        <span className="font-mono text-[11.5px] text-muted truncate">{listing.path}</span>
      </div>
      <div className="max-h-[220px] overflow-y-auto divide-y divide-hairline rounded-[10px] border border-hairline">
        {listing.folders.length ? (
          listing.folders.map((f) => (
            <button key={f.path} type="button" onClick={() => void open(f.path)} className="w-full px-3.5 h-10 flex items-center justify-between hover-surface cursor-pointer text-left">
              <span className="flex items-center gap-2.5 text-[13px] text-primary">
                <Folder className="w-4 h-4 text-muted" strokeWidth={1.5} />
                {f.name}
              </span>
              <ChevronRight className="w-4 h-4 text-muted" strokeWidth={1.5} />
            </button>
          ))
        ) : (
          <p className="px-3.5 py-3 text-[12px] text-muted">No folders inside. You can still use this one.</p>
        )}
      </div>
      {error && <p className="text-[12px] text-secondary">{error}</p>}
      {listing.parent === null ? (
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            void post<Listing>('/api/sync-folders/create', { parent: listing.path, name: suggestedName }).then(
              (l) => onPick(l.path),
              (e) => setError((e as Error).message)
            )
          }
          className="w-full h-9 rounded-[8px] btn-primary text-[12.5px] font-medium cursor-pointer disabled:opacity-40"
        >
          Create "{suggestedName}" here and mirror it
        </button>
      ) : (
        <button type="button" disabled={busy} onClick={() => onPick(listing.path)} className="w-full h-9 rounded-[8px] btn-primary text-[12.5px] font-medium cursor-pointer disabled:opacity-40">
          Mirror {listing.name}
        </button>
      )}
      {listing.parent === null && <p className="text-[12px] text-muted">Or open a folder above to mirror one you already have.</p>}
    </div>
  );
}
