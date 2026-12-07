/*
 * Thin client for the Strata API. Every write carries this tab's client id so the server can
 * tag the broadcast, and the tab can skip echoes of its own changes.
 */
export const clientId: string =
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `c-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body: Record<string, unknown> = {}
  ) {
    super(message);
  }
}

type Init = { method?: string; json?: unknown; form?: FormData; signal?: AbortSignal };

export async function api<T = Record<string, unknown>>(path: string, init: Init = {}): Promise<T> {
  const headers: Record<string, string> = { 'x-strata-client': clientId };
  let body: BodyInit | undefined;
  if (init.form) body = init.form;
  else if (init.json !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(init.json);
  }
  let res: Response;
  try {
    res = await fetch(path, {
      method: init.method ?? (body ? 'POST' : 'GET'),
      headers,
      body,
      signal: init.signal,
      credentials: 'same-origin',
    });
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw e;
    throw new ApiError('Could not reach the Strata server. Check that it is running and try again.', 0);
  }
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { error: text.slice(0, 200) };
  }
  // The session ended (signed out elsewhere or removed): reload to show the sign-in page.
  if (res.status === 401 && data.code === 'signin' && !path.startsWith('/api/access/')) window.location.reload();
  if (!res.ok) throw new ApiError(String(data.error ?? `Request failed (${res.status})`), res.status, data);
  return data as T;
}

export const post = <T = Record<string, unknown>>(path: string, json: unknown = {}) => api<T>(path, { method: 'POST', json });

export function wsUrl(path: string): string {
  const { protocol, host } = window.location;
  return `${protocol === 'https:' ? 'wss:' : 'ws:'}//${host}${path}`;
}
