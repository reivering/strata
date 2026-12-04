/* Minimal Model Context Protocol client over Streamable HTTP: initialize, list tools, call a tool. */

const PROTOCOL = '2025-06-18';

export interface McpTool {
  name: string;
  description?: string;
}

interface RpcResponse<T> {
  jsonrpc: '2.0';
  id?: number;
  result?: T;
  error?: { code: number; message: string };
}

export class McpClient {
  private session?: string;
  private nextId = 1;

  constructor(
    private url: string,
    private fetchFn: typeof fetch = fetch,
    private headers: Record<string, string> = {}
  ) {
    const u = new URL(url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('MCP servers must use an http or https URL');
  }

  private async post<T>(method: string, params?: unknown, notify = false): Promise<T | undefined> {
    const body = notify ? { jsonrpc: '2.0', method, params } : { jsonrpc: '2.0', id: this.nextId++, method, params };
    const res = await this.fetchFn(this.url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        'mcp-protocol-version': PROTOCOL,
        ...(this.session ? { 'mcp-session-id': this.session } : {}),
        ...this.headers,
      },
      body: JSON.stringify(body),
    });
    const sid = res.headers.get('mcp-session-id');
    if (sid) this.session = sid;
    if (notify) return undefined;
    if (!res.ok) throw new Error(`MCP ${method} failed (${res.status})`);
    const type = res.headers.get('content-type') ?? '';
    let msg: RpcResponse<T> | undefined;
    const text = await res.text();
    if (type.includes('text/event-stream')) {
      for (const line of text.split(/\r?\n/)) {
        if (!line.startsWith('data:')) continue;
        try {
          const parsed = JSON.parse(line.slice(5).trim()) as RpcResponse<T>;
          if (parsed.id !== undefined) {
            msg = parsed;
            break;
          }
        } catch {
          /* skip */
        }
      }
    } else {
      msg = JSON.parse(text) as RpcResponse<T>;
    }
    if (!msg) throw new Error(`MCP ${method} returned no response`);
    if (msg.error) throw new Error(`MCP ${method}: ${msg.error.message}`);
    return msg.result;
  }

  async connect(): Promise<{ name: string; version?: string }> {
    const res = await this.post<{ serverInfo?: { name: string; version?: string } }>('initialize', {
      protocolVersion: PROTOCOL,
      capabilities: {},
      clientInfo: { name: 'strata', version: '0.1.0' },
    });
    await this.post('notifications/initialized', undefined, true);
    return res?.serverInfo ?? { name: new URL(this.url).host };
  }

  async listTools(): Promise<McpTool[]> {
    const out: McpTool[] = [];
    let cursor: string | undefined;
    do {
      const res = await this.post<{ tools: McpTool[]; nextCursor?: string }>('tools/list', cursor ? { cursor } : {});
      out.push(...(res?.tools ?? []).map((t) => ({ name: t.name, description: t.description })));
      cursor = res?.nextCursor;
    } while (cursor);
    return out;
  }

  async callTool(name: string, args: Record<string, unknown>): Promise<unknown> {
    return this.post('tools/call', { name, arguments: args });
  }
}
