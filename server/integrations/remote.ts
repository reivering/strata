/** Shared shape for the Google Drive and SharePoint / OneDrive mirror adapters. */
export interface RemoteItem {
  id: string;
  name: string;
  isFolder: boolean;
  modified: string;
  size?: number;
}

export interface MirrorAdapter {
  readonly provider: 'google-drive' | 'sharepoint';
  /** Resolve the pasted folder URL into a folder id (and drive id for SharePoint) plus its name. */
  resolve(url: string): Promise<{ folderId: string; driveId?: string; name: string }>;
  list(folderId: string): Promise<RemoteItem[]>;
  download(item: RemoteItem): Promise<{ data: Buffer; name: string }>;
  upload(parentId: string, name: string, data: Buffer, mime: string, existingId?: string): Promise<RemoteItem>;
  createFolder(parentId: string, name: string): Promise<RemoteItem>;
  trash(id: string): Promise<void>;
  /** Delta API: has anything changed since `token`? Returns the next token to store. */
  changes(token?: string): Promise<{ changed: boolean; token: string }>;
}

export class RemoteError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
  }
}

export async function ensureOk(res: Response, what: string): Promise<Response> {
  if (res.ok) return res;
  let detail = '';
  try {
    detail = (await res.text()).slice(0, 200);
  } catch {
    /* ignore */
  }
  throw new RemoteError(`${what} failed (${res.status})${detail ? `: ${detail}` : ''}`, res.status);
}
