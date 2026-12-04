/* Google Drive API v3 adapter: folder listing, uploads and Changes-based delta detection. */
import { ensureOk, type MirrorAdapter, type RemoteItem } from './remote';

const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const FOLDER = 'application/vnd.google-apps.folder';

/** Native Google files are exported to a portable format when mirrored down. */
const EXPORTS: Record<string, { mime: string; ext: string }> = {
  'application/vnd.google-apps.document': { mime: 'application/pdf', ext: 'pdf' },
  'application/vnd.google-apps.spreadsheet': { mime: 'text/csv', ext: 'csv' },
  'application/vnd.google-apps.presentation': { mime: 'application/pdf', ext: 'pdf' },
};

export function parseDriveFolderId(url: string): string | null {
  const m = url.match(/\/folders\/([A-Za-z0-9_-]{10,})/) ?? url.match(/[?&]id=([A-Za-z0-9_-]{10,})/);
  if (m) return m[1];
  return /^[A-Za-z0-9_-]{20,}$/.test(url.trim()) ? url.trim() : null;
}

interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime: string;
  size?: string;
}

export class GoogleDriveAdapter implements MirrorAdapter {
  readonly provider = 'google-drive' as const;
  private mimes = new Map<string, string>();

  constructor(
    private token: string,
    private fetchFn: typeof fetch = fetch
  ) {}

  private req(url: string, init: RequestInit = {}) {
    return this.fetchFn(url, { ...init, headers: { authorization: `Bearer ${this.token}`, ...(init.headers ?? {}) } });
  }

  async resolve(url: string) {
    const folderId = parseDriveFolderId(url);
    if (!folderId) throw new Error('That does not look like a Google Drive folder link');
    const res = await ensureOk(await this.req(`${API}/files/${folderId}?fields=id,name,mimeType&supportsAllDrives=true`), 'Reading the Drive folder');
    const f = (await res.json()) as DriveFile;
    if (f.mimeType !== FOLDER) throw new Error('The Drive link points to a file, not a folder');
    return { folderId, name: f.name };
  }

  async list(folderId: string): Promise<RemoteItem[]> {
    const out: RemoteItem[] = [];
    let pageToken = '';
    do {
      const q = encodeURIComponent(`'${folderId}' in parents and trashed = false`);
      const res = await ensureOk(
        await this.req(
          `${API}/files?q=${q}&fields=nextPageToken,files(id,name,mimeType,modifiedTime,size)&pageSize=1000&supportsAllDrives=true&includeItemsFromAllDrives=true${pageToken ? `&pageToken=${pageToken}` : ''}`
        ),
        'Listing the Drive folder'
      );
      const body = (await res.json()) as { files: DriveFile[]; nextPageToken?: string };
      for (const f of body.files) {
        this.mimes.set(f.id, f.mimeType);
        if (f.mimeType.startsWith('application/vnd.google-apps.') && f.mimeType !== FOLDER && !EXPORTS[f.mimeType]) continue;
        out.push({ id: f.id, name: f.name, isFolder: f.mimeType === FOLDER, modified: f.modifiedTime, size: f.size ? Number(f.size) : undefined });
      }
      pageToken = body.nextPageToken ?? '';
    } while (pageToken);
    return out;
  }

  async download(item: RemoteItem) {
    const mime = this.mimes.get(item.id) ?? '';
    const exp = EXPORTS[mime];
    const url = exp ? `${API}/files/${item.id}/export?mimeType=${encodeURIComponent(exp.mime)}` : `${API}/files/${item.id}?alt=media&supportsAllDrives=true`;
    const res = await ensureOk(await this.req(url), `Downloading ${item.name}`);
    const name = exp && !item.name.toLowerCase().endsWith(`.${exp.ext}`) ? `${item.name}.${exp.ext}` : item.name;
    return { data: Buffer.from(await res.arrayBuffer()), name };
  }

  async upload(parentId: string, name: string, data: Buffer, mime: string, existingId?: string): Promise<RemoteItem> {
    let res: Response;
    if (existingId) {
      res = await this.req(`${UPLOAD}/files/${existingId}?uploadType=media&fields=id,name,mimeType,modifiedTime,size&supportsAllDrives=true`, {
        method: 'PATCH',
        headers: { 'content-type': mime },
        body: new Uint8Array(data),
      });
    } else {
      const boundary = `strata${Date.now().toString(36)}`;
      const meta = JSON.stringify({ name, parents: [parentId] });
      const body = Buffer.concat([
        Buffer.from(`--${boundary}\r\ncontent-type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\ncontent-type: ${mime}\r\n\r\n`),
        data,
        Buffer.from(`\r\n--${boundary}--`),
      ]);
      res = await this.req(`${UPLOAD}/files?uploadType=multipart&fields=id,name,mimeType,modifiedTime,size&supportsAllDrives=true`, {
        method: 'POST',
        headers: { 'content-type': `multipart/related; boundary=${boundary}` },
        body: new Uint8Array(body),
      });
    }
    const f = (await (await ensureOk(res, `Uploading ${name}`)).json()) as DriveFile;
    return { id: f.id, name: f.name, isFolder: false, modified: f.modifiedTime, size: f.size ? Number(f.size) : data.length };
  }

  async createFolder(parentId: string, name: string): Promise<RemoteItem> {
    const res = await ensureOk(
      await this.req(`${API}/files?fields=id,name,modifiedTime&supportsAllDrives=true`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name, mimeType: FOLDER, parents: [parentId] }),
      }),
      `Creating folder ${name}`
    );
    const f = (await res.json()) as DriveFile;
    return { id: f.id, name: f.name, isFolder: true, modified: f.modifiedTime };
  }

  async trash(id: string): Promise<void> {
    await ensureOk(
      await this.req(`${API}/files/${id}?supportsAllDrives=true`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ trashed: true }) }),
      'Moving the Drive file to trash'
    );
  }

  async changes(token?: string) {
    if (!token) {
      const res = await ensureOk(await this.req(`${API}/changes/startPageToken?supportsAllDrives=true`), 'Starting Drive change tracking');
      return { changed: true, token: ((await res.json()) as { startPageToken: string }).startPageToken };
    }
    let pageToken = token;
    let changed = false;
    for (;;) {
      const res = await ensureOk(
        await this.req(`${API}/changes?pageToken=${encodeURIComponent(pageToken)}&fields=nextPageToken,newStartPageToken,changes(fileId)&supportsAllDrives=true&includeItemsFromAllDrives=true`),
        'Reading Drive changes'
      );
      const body = (await res.json()) as { changes: unknown[]; nextPageToken?: string; newStartPageToken?: string };
      if (body.changes.length) changed = true;
      if (body.newStartPageToken) return { changed, token: body.newStartPageToken };
      if (!body.nextPageToken) return { changed, token: pageToken };
      pageToken = body.nextPageToken;
    }
  }
}
