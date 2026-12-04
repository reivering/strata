/* Microsoft Graph DriveItem adapter for SharePoint document libraries and OneDrive folders. */
import { ensureOk, type MirrorAdapter, type RemoteItem } from './remote';

const GRAPH = 'https://graph.microsoft.com/v1.0';

/** Graph "shares" id for a sharing or browser URL: u! + unpadded base64url. */
export function shareIdFor(url: string): string {
  return `u!${Buffer.from(url.trim()).toString('base64').replace(/=+$/, '').replace(/\//g, '_').replace(/\+/g, '-')}`;
}

export const isSharePointUrl = (url: string) => /sharepoint\.com|onedrive\.live\.com|1drv\.ms|my\.sharepoint|onedrive\.com/i.test(url);

interface DriveItem {
  id: string;
  name: string;
  folder?: unknown;
  file?: unknown;
  lastModifiedDateTime: string;
  size?: number;
  parentReference?: { driveId?: string };
}

export class SharePointAdapter implements MirrorAdapter {
  readonly provider = 'sharepoint' as const;

  constructor(
    private token: string,
    private driveId: string | undefined,
    private fetchFn: typeof fetch = fetch
  ) {}

  private req(url: string, init: RequestInit = {}) {
    return this.fetchFn(url.startsWith('http') ? url : `${GRAPH}${url}`, {
      ...init,
      headers: { authorization: `Bearer ${this.token}`, ...(init.headers ?? {}) },
    });
  }

  private drive() {
    if (!this.driveId) throw new Error('SharePoint folder is not resolved yet');
    return `/drives/${this.driveId}`;
  }

  async resolve(url: string) {
    const res = await ensureOk(await this.req(`/shares/${shareIdFor(url)}/driveItem`), 'Resolving the SharePoint folder');
    const item = (await res.json()) as DriveItem;
    if (!item.folder) throw new Error('The SharePoint link points to a file, not a folder');
    this.driveId = item.parentReference?.driveId;
    if (!this.driveId) throw new Error('Could not find the document library for that folder');
    return { folderId: item.id, driveId: this.driveId, name: item.name };
  }

  async list(folderId: string): Promise<RemoteItem[]> {
    const out: RemoteItem[] = [];
    let next: string | undefined = `${this.drive()}/items/${folderId}/children?$select=id,name,folder,file,lastModifiedDateTime,size&$top=999`;
    while (next) {
      const res = await ensureOk(await this.req(next), 'Listing the SharePoint folder');
      const body = (await res.json()) as { value: DriveItem[]; '@odata.nextLink'?: string };
      for (const i of body.value) out.push({ id: i.id, name: i.name, isFolder: !!i.folder, modified: i.lastModifiedDateTime, size: i.size });
      next = body['@odata.nextLink'];
    }
    return out;
  }

  async download(item: RemoteItem) {
    const res = await ensureOk(await this.req(`${this.drive()}/items/${item.id}/content`), `Downloading ${item.name}`);
    return { data: Buffer.from(await res.arrayBuffer()), name: item.name };
  }

  async upload(parentId: string, name: string, data: Buffer, mime: string, existingId?: string): Promise<RemoteItem> {
    const url = existingId ? `${this.drive()}/items/${existingId}/content` : `${this.drive()}/items/${parentId}:/${encodeURIComponent(name)}:/content`;
    const res = await ensureOk(await this.req(url, { method: 'PUT', headers: { 'content-type': mime }, body: new Uint8Array(data) }), `Uploading ${name}`);
    const i = (await res.json()) as DriveItem;
    return { id: i.id, name: i.name, isFolder: false, modified: i.lastModifiedDateTime, size: i.size };
  }

  async createFolder(parentId: string, name: string): Promise<RemoteItem> {
    const res = await ensureOk(
      await this.req(`${this.drive()}/items/${parentId}/children`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name, folder: {}, '@microsoft.graph.conflictBehavior': 'rename' }),
      }),
      `Creating folder ${name}`
    );
    const i = (await res.json()) as DriveItem;
    return { id: i.id, name: i.name, isFolder: true, modified: i.lastModifiedDateTime };
  }

  async trash(id: string): Promise<void> {
    const res = await this.req(`${this.drive()}/items/${id}`, { method: 'DELETE' });
    if (res.status !== 404) await ensureOk(res, 'Deleting the SharePoint item');
  }

  /** Graph delta on the drive root (folder-level delta is not available on SharePoint). */
  async changes(token?: string) {
    let url = token ?? `${this.drive()}/root/delta?$select=id&token=latest`;
    let changed = !token;
    for (;;) {
      const res = await ensureOk(await this.req(url), 'Reading SharePoint changes');
      const body = (await res.json()) as { value: unknown[]; '@odata.nextLink'?: string; '@odata.deltaLink'?: string };
      if (token && body.value.length) changed = true;
      if (body['@odata.deltaLink']) return { changed, token: body['@odata.deltaLink'] };
      if (!body['@odata.nextLink']) return { changed, token: url };
      url = body['@odata.nextLink'];
    }
  }
}
