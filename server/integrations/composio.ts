/* Optional Composio bridge: active when a key is set in .env (COMPOSIO_API_KEY) or added in Connectors. */

const API = 'https://backend.composio.dev/api/v3';

export interface ComposioToolkit {
  slug: string;
  name: string;
}

export class ComposioBridge {
  constructor(
    private apiKey: string | undefined,
    private fetchFn: typeof fetch = fetch
  ) {}

  get enabled(): boolean {
    return !!this.apiKey;
  }

  async toolkits(limit = 50): Promise<ComposioToolkit[]> {
    if (!this.apiKey) throw new Error('Add a Composio API key in Connectors to enable the Composio bridge');
    const res = await this.fetchFn(`${API}/toolkits?limit=${limit}`, { headers: { 'x-api-key': this.apiKey, accept: 'application/json' } });
    if (!res.ok) throw new Error(`Composio ${res.status}: ${(await res.text()).slice(0, 160)}`);
    const body = (await res.json()) as { items?: { slug: string; name: string }[] };
    return (body.items ?? []).map((i) => ({ slug: i.slug, name: i.name }));
  }
}
