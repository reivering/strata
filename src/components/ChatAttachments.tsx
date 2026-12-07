import React, { useEffect, useState } from 'react';
import { Check, FileText, Film, FolderInput, Music, Paperclip, X, Download } from 'lucide-react';
import type { Change, ChatAttachment, DriveFileItem } from '../types/strata';
import { api, post } from '../lib/api';

/** Upload dropped/pasted/selected media files into the project's Files store and return chat attachment records. */
export async function uploadChatFiles(
  projectId: string,
  files: File[],
  updatedBy: string
): Promise<{ attachments: ChatAttachment[]; changes: Change[] }> {
  const form = new FormData();
  for (const f of files) form.append('files', f);
  form.append('updatedBy', updatedBy);
  const res = await api<{ changes: Change[]; files: DriveFileItem[] }>(
    `/api/projects/${encodeURIComponent(projectId)}/files/upload`,
    { method: 'POST', form }
  );
  const attachments: ChatAttachment[] = (res.files ?? []).map((f) => ({
    id: f.id,
    name: f.name,
    mimeType: f.mimeType || (f.kind === 'image' ? 'image/png' : 'application/octet-stream'),
    sizeLabel: f.sizeLabel,
    url: `/api/files/${encodeURIComponent(f.id)}/content`,
  }));
  return { attachments, changes: res.changes ?? [] };
}

/** Pending attachment chips shown above a chat input before sending. */
export const PendingAttachments: React.FC<{
  items: ChatAttachment[];
  onRemove: (id: string) => void;
}> = ({ items, onRemove }) => {
  if (!items.length) return null;
  return (
    <div className="flex flex-wrap gap-1.5 pb-1">
      {items.map((a) => {
        const isImg = a.mimeType.startsWith('image/');
        return (
          <div
            key={a.id}
            className="flex items-center gap-1.5 pl-1.5 pr-1 py-1 rounded-[7px] bg-surface border border-hairline text-[11.5px] text-primary max-w-[200px]"
          >
            {isImg ? (
              <img src={a.url} alt={a.name} className="w-5 h-5 rounded object-cover shrink-0" />
            ) : (
              <Paperclip className="w-3.5 h-3.5 text-muted shrink-0" strokeWidth={1.5} />
            )}
            <span className="truncate">{a.name}</span>
            <button
              type="button"
              aria-label={`Remove ${a.name}`}
              onClick={() => onRemove(a.id)}
              className="w-4 h-4 rounded flex items-center justify-center text-muted hover:text-primary cursor-pointer shrink-0"
            >
              <X className="w-3 h-3" strokeWidth={1.75} />
            </button>
          </div>
        );
      })}
    </div>
  );
};

/** Renders inline images (clickable lightbox), video, audio, or downloadable file cards inside a chat message. */
export const MessageAttachments: React.FC<{
  items?: ChatAttachment[];
  projectId?: string;
  onSavedToFiles?: (changes: Change[]) => void;
}> = ({ items, projectId, onSavedToFiles }) => {
  const [lightbox, setLightbox] = useState<ChatAttachment | null>(null);
  const [savedIds, setSavedIds] = useState<Record<string, boolean>>({});
  const [savingId, setSavingId] = useState<string | null>(null);

  useEffect(() => {
    if (!lightbox) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightbox(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightbox]);

  const saveToFiles = async (a: ChatAttachment) => {
    const pid = projectId ?? a.url.match(/^\/api\/assets\/([^/]+)\//)?.[1];
    if (!pid) return;
    setSavingId(a.id);
    try {
      const res = await post<{ changes?: Change[] }>(`/api/projects/${encodeURIComponent(decodeURIComponent(pid))}/files/from-asset`, {
        url: a.url,
        name: a.name,
      });
      setSavedIds((prev) => ({ ...prev, [a.id]: true }));
      if (res.changes?.length) onSavedToFiles?.(res.changes);
    } finally {
      setSavingId(null);
    }
  };

  if (!items?.length) return null;
  return (
    <div className="mt-1.5 space-y-1.5">
      {items.map((a) => {
        const isImg = a.mimeType.startsWith('image/') || /\.(svg|png|jpe?g|gif|webp)$/i.test(a.name);
        const isVideo = a.mimeType.startsWith('video/');
        const isAudio = a.mimeType.startsWith('audio/');
        const isDraft = Boolean(a.ephemeral || a.url.startsWith('/api/assets/'));
        const saveBar = isDraft ? (
          <div className="flex items-center justify-between gap-2 pt-1 text-[11px] text-muted">
            <span className="truncate">{a.name}</span>
            {savedIds[a.id] ? (
              <span className="inline-flex items-center gap-1 text-emerald-400 shrink-0">
                <Check className="w-3 h-3" strokeWidth={2} />
                Saved to Files
              </span>
            ) : (
              <button
                type="button"
                disabled={savingId === a.id}
                onClick={() => void saveToFiles(a)}
                className="inline-flex items-center gap-1 text-secondary hover:text-primary cursor-pointer shrink-0 disabled:opacity-40"
              >
                <FolderInput className="w-3 h-3" strokeWidth={1.5} />
                <span>{savingId === a.id ? 'Saving...' : 'Save to Files'}</span>
              </button>
            )}
          </div>
        ) : null;

        if (isImg) {
          const isSvg = a.mimeType === 'image/svg+xml' || /\.svg$/i.test(a.name);
          return (
            <div key={a.id} className="space-y-0.5 max-w-full">
              <button
                type="button"
                onClick={() => setLightbox(a)}
                className={`block rounded-[8px] overflow-hidden border border-hairline hover:border-strong transition-colors cursor-pointer bg-canvas ${
                  isSvg ? 'w-full max-w-[460px]' : 'max-w-full'
                }`}
                title={`Expand ${a.name}`}
              >
                <img
                  src={a.url}
                  alt={a.name}
                  className={isSvg ? 'w-full h-auto max-h-[280px] object-contain block' : 'max-h-[240px] max-w-full object-contain block'}
                />
              </button>
              {saveBar}
            </div>
          );
        }
        if (isVideo) {
          return (
            <video
              key={a.id}
              src={a.url}
              controls
              className="max-h-[220px] max-w-full rounded-[8px] border border-hairline bg-black"
            />
          );
        }
        if (isAudio) {
          return (
            <div key={a.id} className="p-2 rounded-[8px] bg-surface border border-hairline space-y-1">
              <div className="flex items-center gap-1.5 text-[11.5px] text-secondary">
                <Music className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                <span className="truncate">{a.name}</span>
              </div>
              <audio src={a.url} controls className="w-full h-8" />
            </div>
          );
        }
        return (
          <div key={a.id} className="space-y-0.5">
            <a
              href={`${a.url}?download=1`}
              target="_blank"
              rel="noreferrer"
              className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-[8px] bg-surface border border-hairline hover:border-strong text-[12px] text-primary transition-colors"
            >
              <span className="flex items-center gap-2 min-w-0">
                {a.mimeType.includes('video') ? (
                  <Film className="w-3.5 h-3.5 text-muted shrink-0" strokeWidth={1.5} />
                ) : (
                  <FileText className="w-3.5 h-3.5 text-muted shrink-0" strokeWidth={1.5} />
                )}
                <span className="truncate">{a.name}</span>
              </span>
              <span className="flex items-center gap-1.5 text-[11px] text-muted shrink-0">
                <span>{a.sizeLabel}</span>
                <Download className="w-3.5 h-3.5" strokeWidth={1.5} />
              </span>
            </a>
            {saveBar}
          </div>
        );
      })}

      {lightbox && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={lightbox.name}
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          onClick={() => setLightbox(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-w-[92vw] max-h-[90vh] rounded-[12px] bg-elevated border border-strong overflow-hidden flex flex-col"
          >
            <div className="h-11 px-4 border-b border-hairline flex items-center justify-between gap-3 shrink-0">
              <span className="text-[13px] font-medium text-primary truncate">{lightbox.name}</span>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={`${lightbox.url}?download=1`}
                  className="text-[12px] text-secondary hover:text-primary flex items-center gap-1"
                >
                  <Download className="w-3.5 h-3.5" strokeWidth={1.5} />
                  Download
                </a>
                <button
                  type="button"
                  aria-label="Close image preview"
                  onClick={() => setLightbox(null)}
                  className="text-muted hover:text-primary cursor-pointer"
                >
                  <X className="w-4 h-4" strokeWidth={1.5} />
                </button>
              </div>
            </div>
            <div className="p-4 flex items-center justify-center overflow-auto bg-canvas">
              <img
                src={lightbox.url}
                alt={lightbox.name}
                className={
                  lightbox.mimeType === 'image/svg+xml' || /\.svg$/i.test(lightbox.name)
                    ? 'w-[min(85vw,820px)] h-auto max-h-[78vh] object-contain'
                    : 'max-w-full max-h-[78vh] object-contain'
                }
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
