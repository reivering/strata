import { useEffect, useState } from 'react';

const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/;

/** Parse an ISO timestamp string into epoch ms, or null for legacy relative labels like "4m ago". */
export function parseIsoTimestamp(value?: string | null): number | null {
  if (!value || !ISO_RE.test(value)) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

/** Recover real creation epoch ms from a Strata uid (`th-mxb...`, `m-mxb...`, `hm-mxb...`, `cm-mxb...`, `rm-mxb...`). */
export function parseUidTimestamp(id?: string | null): number | null {
  const m = id?.match(/^[a-z]+-([0-9a-z]{8})[0-9a-f]{6}$/);
  if (!m) return null;
  const ms = parseInt(m[1], 36);
  return ms >= 1704067200000 && ms <= 2208988800000 ? ms : null;
}

function resolveMs(value?: string | null, fallbackId?: string | null): number | null {
  const iso = parseIsoTimestamp(value);
  if (iso !== null) return iso;
  // Legacy records written before ISO timestamps stored the literal string "Just now" — recover their real time from uid.
  if (value && /^just now$/i.test(value.trim()) && fallbackId) {
    return parseUidTimestamp(fallbackId);
  }
  return null;
}

/**
 * Turn an ISO timestamp (or legacy "Just now" + Strata uid) into a live relative label ("Just now", "3m ago", "2h ago", "Dec 6").
 */
export function formatRelativeTime(value?: string | null, nowMs = Date.now(), fallbackId?: string | null): string {
  if (!value) return '';
  const ms = resolveMs(value, fallbackId);
  if (ms === null) return value;
  const diffSec = Math.max(0, Math.floor((nowMs - ms) / 1000));
  if (diffSec < 45) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay === 1) return 'Yesterday';
  if (diffDay < 7) return `${diffDay}d ago`;
  const d = new Date(ms);
  const sameYear = d.getFullYear() === new Date(nowMs).getFullYear();
  return d.toLocaleDateString([], sameYear ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' });
}

/** Human-readable local date & time for hover tooltips on ISO timestamps or recovered legacy uids. */
export function formatExactTime(value?: string | null, fallbackId?: string | null): string | undefined {
  const ms = resolveMs(value, fallbackId);
  if (ms === null) return undefined;
  return new Date(ms).toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

/** Re-renders subscribing components once every 30s so relative timestamps tick forward live. */
export function useRelativeTimeTick(intervalMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}
