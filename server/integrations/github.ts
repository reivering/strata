/* Native GitHub adapter: pull request sync, CI checks and direct merges through the REST API. */
const API = 'https://api.github.com';

export function parseRepo(url?: string): { owner: string; repo: string } | null {
  if (!url) return null;
  const m = url.trim().match(/github\.com[/:]([^/\s]+)\/([^/\s#?]+?)(?:\.git)?(?:[/#?].*)?$/i) ?? url.trim().match(/^([\w.-]+)\/([\w.-]+)$/);
  return m ? { owner: m[1], repo: m[2] } : null;
}

export interface PullSummary {
  number: number;
  title: string;
  head: string;
  sha: string;
  merged: boolean;
  state: string;
  url: string;
}

export class GitHubClient {
  constructor(
    private token: string,
    private fetchFn: typeof fetch = fetch
  ) {}

  private async call<T>(path: string, init: RequestInit = {}): Promise<T> {
    const res = await this.fetchFn(`${API}${path}`, {
      ...init,
      headers: {
        authorization: `Bearer ${this.token}`,
        accept: 'application/vnd.github+json',
        'x-github-api-version': '2022-11-28',
        'user-agent': 'strata',
        ...(init.body ? { 'content-type': 'application/json' } : {}),
        ...(init.headers ?? {}),
      },
    });
    const body = await res.text();
    if (!res.ok) {
      let msg = body.slice(0, 200);
      try {
        msg = (JSON.parse(body) as { message?: string }).message ?? msg;
      } catch {
        /* keep raw */
      }
      throw Object.assign(new Error(`GitHub ${res.status}: ${msg}`), { status: res.status });
    }
    return (body ? JSON.parse(body) : {}) as T;
  }

  async pulls(owner: string, repo: string, state: 'open' | 'all' = 'open'): Promise<PullSummary[]> {
    const list = await this.call<{ number: number; title: string; head: { ref: string; sha: string }; merged_at: string | null; state: string; html_url: string }[]>(
      `/repos/${owner}/${repo}/pulls?state=${state}&per_page=100`
    );
    return list.map((p) => ({ number: p.number, title: p.title, head: p.head.ref, sha: p.head.sha, merged: !!p.merged_at, state: p.state, url: p.html_url }));
  }

  /** True when every check run and commit status on the head commit has passed. */
  async checksPassing(owner: string, repo: string, sha: string): Promise<boolean> {
    const [runs, status] = await Promise.all([
      this.call<{ check_runs: { status: string; conclusion: string | null }[] }>(`/repos/${owner}/${repo}/commits/${sha}/check-runs?per_page=100`),
      this.call<{ state: string; total_count: number }>(`/repos/${owner}/${repo}/commits/${sha}/status`),
    ]);
    const runsOk = runs.check_runs.every((r) => r.status === 'completed' && ['success', 'neutral', 'skipped'].includes(r.conclusion ?? ''));
    const statusOk = status.total_count === 0 || status.state === 'success';
    return runsOk && statusOk;
  }

  async approvals(owner: string, repo: string, number: number): Promise<string[]> {
    const reviews = await this.call<{ state: string; user: { login: string } }[]>(`/repos/${owner}/${repo}/pulls/${number}/reviews`);
    return [...new Set(reviews.filter((r) => r.state === 'APPROVED').map((r) => r.user.login))];
  }

  async merge(owner: string, repo: string, number: number, method: 'merge' | 'squash' | 'rebase' = 'squash'): Promise<{ merged: boolean; sha?: string; message: string }> {
    return this.call(`/repos/${owner}/${repo}/pulls/${number}/merge`, { method: 'PUT', body: JSON.stringify({ merge_method: method }) });
  }

  async createPull(owner: string, repo: string, head: string, base: string, title: string, body: string): Promise<PullSummary> {
    const p = await this.call<{ number: number; title: string; head: { ref: string; sha: string }; state: string; html_url: string }>(`/repos/${owner}/${repo}/pulls`, {
      method: 'POST',
      body: JSON.stringify({ head, base, title, body }),
    });
    return { number: p.number, title: p.title, head: p.head.ref, sha: p.head.sha, merged: false, state: p.state, url: p.html_url };
  }
}
