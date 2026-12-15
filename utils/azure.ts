import { env } from './env';

/**
 * Minimal read-only Azure DevOps REST client.
 * The PAT is used only to build the Authorization header in memory. It is never logged,
 * and error messages contain only the method, URL path and status.
 */

const API_VERSION = '7.1';
const BATCH_LIMIT = 200; // documented maximum ids per workitemsbatch request
const MAX_RETRIES = 3;

export class AzureDevOpsError extends Error {}

/** Accepts "workpulse", "https://dev.azure.com/workpulse" or "https://workpulse.visualstudio.com". */
function orgName(value: string): string {
  const v = value.trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(v)) return v;
  const url = new URL(v);
  if (url.hostname.toLowerCase() === 'dev.azure.com') {
    const first = url.pathname.split('/').filter(Boolean)[0];
    if (first) return decodeURIComponent(first);
  }
  const vs = /^([^.]+)\.visualstudio\.com$/i.exec(url.hostname);
  if (vs) return vs[1];
  throw new AzureDevOpsError('AZURE_DEVOPS_ORG must be the organization name (e.g. "workpulse") or its dev.azure.com URL');
}

export interface SuiteTestCase {
  id: number;
  name: string;
  suiteName?: string;
}

export type WorkItemFields = Record<string, unknown>;

export interface WorkItem {
  id: number;
  fields: WorkItemFields;
}

export class AzureDevOpsClient {
  readonly org: string;
  readonly project: string;
  private readonly baseUrl: string;
  private readonly authHeader: string;

  constructor() {
    this.org = orgName(env.AZURE_DEVOPS_ORG);
    this.project = env.AZURE_DEVOPS_PROJECT;
    this.baseUrl = `https://dev.azure.com/${encodeURIComponent(this.org)}/${encodeURIComponent(this.project)}`;
    this.authHeader = 'Basic ' + Buffer.from(':' + env.AZURE_DEVOPS_PAT).toString('base64');
  }

  /** Browser link to a work item. */
  workItemUrl(id: number): string {
    return `${this.baseUrl}/_workitems/edit/${id}`;
  }

  private async request(method: 'GET' | 'POST', path: string, query: Record<string, string>, body?: unknown) {
    const url = new URL(`${this.baseUrl}/_apis/${path}`);
    for (const [k, v] of Object.entries({ ...query, 'api-version': API_VERSION })) url.searchParams.set(k, v);
    const label = `${method} ${url.pathname}`; // no query string, no headers

    for (let attempt = 1; ; attempt++) {
      let res: Response;
      try {
        res = await fetch(url, {
          method,
          redirect: 'manual',
          headers: {
            Authorization: this.authHeader,
            Accept: 'application/json',
            ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          },
          body: body !== undefined ? JSON.stringify(body) : undefined,
        });
      } catch (e) {
        throw new AzureDevOpsError(`${label} failed: network error (${(e as Error).message})`);
      }

      if ((res.status === 429 || res.status >= 500) && attempt < MAX_RETRIES) {
        const wait = Number(res.headers.get('retry-after')) || attempt * 2;
        console.warn(`${label} returned ${res.status}; retrying in ${wait}s (attempt ${attempt + 1}/${MAX_RETRIES})`);
        await new Promise((r) => setTimeout(r, wait * 1000));
        continue;
      }

      // An invalid PAT often yields 401/403, but Azure DevOps can also answer 203 or a redirect to its sign-in page.
      const contentType = res.headers.get('content-type') ?? '';
      if (
        res.status === 401 ||
        res.status === 403 ||
        res.status === 203 ||
        (res.status >= 300 && res.status < 400) ||
        (res.ok && !contentType.includes('application/json'))
      ) {
        throw new AzureDevOpsError(
          `${label} was refused (HTTP ${res.status}). Check that AZURE_DEVOPS_PAT in .env is valid, not expired, ` +
            `and has Test Management (Read) and Work Items (Read) scopes for org "${this.org}".`,
        );
      }
      if (res.status === 404) {
        throw new AzureDevOpsError(`${label} returned 404. Check the org, project, plan and suite IDs.`);
      }
      if (!res.ok) {
        const text = (await res.text()).slice(0, 300);
        throw new AzureDevOpsError(`${label} returned HTTP ${res.status}: ${text}`);
      }
      return { json: (await res.json()) as unknown, headers: res.headers };
    }
  }

  /** All test cases in a suite, following x-ms-continuationtoken pagination. */
  async listSuiteTestCases(planId: number, suiteId: number): Promise<SuiteTestCase[]> {
    const cases: SuiteTestCase[] = [];
    let token: string | null = null;
    let pages = 0;
    do {
      const query: Record<string, string> = token ? { continuationToken: token } : {};
      const { json, headers } = await this.request('GET', `testplan/Plans/${planId}/Suites/${suiteId}/TestCase`, query);
      // The docs show TestCase[]; the service commonly wraps lists as { count, value }. Accept both.
      const list = (Array.isArray(json) ? json : (json as { value?: unknown[] }).value) ?? [];
      for (const item of list as { workItem?: { id?: number; name?: string }; testSuite?: { name?: string } }[]) {
        if (typeof item.workItem?.id !== 'number') throw new AzureDevOpsError('Unexpected test case list shape: missing workItem.id');
        cases.push({ id: item.workItem.id, name: item.workItem.name ?? '', suiteName: item.testSuite?.name });
      }
      token = headers.get('x-ms-continuationtoken');
      if (++pages > 1000) throw new AzureDevOpsError('Pagination did not finish after 1000 pages');
    } while (token);
    return cases;
  }

  /** Work items with the given fields, in batches of 200. Missing or unreadable ids are returned in `missing`. */
  async getWorkItems(ids: number[], fields: string[]): Promise<{ items: WorkItem[]; missing: number[] }> {
    const items: WorkItem[] = [];
    for (let i = 0; i < ids.length; i += BATCH_LIMIT) {
      const chunk = ids.slice(i, i + BATCH_LIMIT);
      const { json } = await this.request('POST', 'wit/workitemsbatch', {}, { ids: chunk, fields, errorPolicy: 'omit' });
      const value = ((json as { value?: (WorkItem | null)[] }).value ?? []).filter((w): w is WorkItem => !!w);
      items.push(...value);
    }
    const found = new Set(items.map((w) => w.id));
    return { items, missing: ids.filter((id) => !found.has(id)) };
  }
}
