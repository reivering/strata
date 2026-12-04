import type { Change, Member } from '../src/types/strata';

export interface Socket {
  send(data: string): void;
  readonly readyState: number;
}

export interface Presence {
  clientId: string;
  name: string;
  x: number;
  y: number;
  at: number;
}

interface Client {
  socket: Socket;
  clientId: string;
  projectId?: string;
  boardId?: string;
  name?: string;
}

export type ServerEvent =
  | { type: 'changes'; changes: Change[]; origin?: string }
  | { type: 'presence'; boardId: string; cursors: Presence[] }
  | { type: 'hello'; clientId: string }
  | { type: 'notice'; text: string }
  | { type: 'members'; members: Member[] };

/**
 * Broadcast hub. Every socket receives workspace changes; cursor presence only goes to
 * sockets on the same canvas board.
 */
export class Hub {
  private clients = new Set<Client>();
  private cursors = new Map<string, Map<string, Presence>>();
  /** Test hook: every broadcast is also recorded here. */
  readonly log: ServerEvent[] = [];

  join(socket: Socket, clientId: string, projectId?: string, boardId?: string): Client {
    const client: Client = { socket, clientId, projectId, boardId };
    this.clients.add(client);
    this.sendTo(client, { type: 'hello', clientId });
    if (boardId) this.sendTo(client, { type: 'presence', boardId, cursors: this.boardCursors(boardId) });
    return client;
  }

  leave(client: Client): void {
    this.clients.delete(client);
    if (client.boardId) {
      this.cursors.get(client.boardId)?.delete(client.clientId);
      this.broadcastPresence(client.boardId);
    }
  }

  get size(): number {
    return this.clients.size;
  }

  private sendTo(client: Client, event: ServerEvent) {
    if (client.socket.readyState !== 1) return;
    try {
      client.socket.send(JSON.stringify(event));
    } catch {
      /* socket closed mid-send */
    }
  }

  broadcast(changes: Change[], origin?: string): void {
    if (!changes.length) return;
    const event: ServerEvent = { type: 'changes', changes, origin };
    this.log.push(event);
    if (this.log.length > 200) this.log.shift();
    for (const c of this.clients) this.sendTo(c, event);
  }

  members(members: Member[]): void {
    for (const c of this.clients) this.sendTo(c, { type: 'members', members });
  }

  notice(text: string): void {
    const event: ServerEvent = { type: 'notice', text };
    this.log.push(event);
    for (const c of this.clients) this.sendTo(c, event);
  }

  private boardCursors(boardId: string): Presence[] {
    const now = Date.now();
    const map = this.cursors.get(boardId);
    if (!map) return [];
    for (const [id, p] of map) if (now - p.at > 30_000) map.delete(id);
    return [...map.values()];
  }

  updateCursor(client: Client, x: number, y: number, name: string): void {
    if (!client.boardId) return;
    const map = this.cursors.get(client.boardId) ?? new Map<string, Presence>();
    map.set(client.clientId, { clientId: client.clientId, name, x, y, at: Date.now() });
    this.cursors.set(client.boardId, map);
    this.broadcastPresence(client.boardId);
  }

  private broadcastPresence(boardId: string): void {
    const event: ServerEvent = { type: 'presence', boardId, cursors: this.boardCursors(boardId) };
    for (const c of this.clients) if (c.boardId === boardId) this.sendTo(c, event);
  }

  /** Handle a raw client message. */
  receive(client: Client, raw: string): void {
    let msg: { type?: string; x?: number; y?: number; name?: string };
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (msg.type === 'cursor' && typeof msg.x === 'number' && typeof msg.y === 'number') {
      this.updateCursor(client, msg.x, msg.y, String(msg.name ?? 'Guest').slice(0, 40));
    }
  }
}
