import type { Page, Request, Response } from 'playwright';
import type { APIEndpoint } from '../types/site-context.js';

export interface CapturedRequest {
  url: string;
  method: string;
  postData?: string;
  headers: Record<string, string>;
  timestamp: number;
  resourceType: string;
}

export interface CapturedResponse {
  url: string;
  method: string;
  status: number;
  headers: Record<string, string>;
  body?: unknown;
  timestamp: number;
}

function inferSchema(obj: unknown, depth = 0): Record<string, unknown> {
  if (depth > 3) return {};
  if (Array.isArray(obj)) {
    return { type: 'array', items: obj.length > 0 ? inferSchema(obj[0], depth + 1) : {} };
  }
  if (obj !== null && typeof obj === 'object') {
    const schema: Record<string, unknown> = { type: 'object', properties: {} };
    const props = schema.properties as Record<string, unknown>;
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      props[k] = inferSchema(v, depth + 1);
    }
    return schema;
  }
  return { type: typeof obj };
}

function isApiRequest(url: string, resourceType: string): boolean {
  if (resourceType !== 'fetch' && resourceType !== 'xhr') return false;
  try {
    const u = new URL(url);
    const path = u.pathname.toLowerCase();
    return (
      path.includes('/api/') ||
      path.includes('/graphql') ||
      path.endsWith('.json') ||
      u.searchParams.has('format') ||
      resourceType === 'fetch'
    );
  } catch {
    return false;
  }
}

export class NetworkInterceptor {
  private requests: CapturedRequest[] = [];
  private responses: CapturedResponse[] = [];
  private discoveredEndpoints = new Map<string, APIEndpoint>();

  attach(page: Page): void {
    page.on('request', (req: Request) => {
      if (!isApiRequest(req.url(), req.resourceType())) return;
      this.requests.push({
        url: req.url(),
        method: req.method(),
        postData: req.postData() ?? undefined,
        headers: req.headers(),
        timestamp: Date.now(),
        resourceType: req.resourceType(),
      });
    });

    page.on('response', async (res: Response) => {
      const req = res.request();
      if (!isApiRequest(res.url(), req.resourceType())) return;

      let body: unknown = undefined;
      try {
        const contentType = res.headers()['content-type'] ?? '';
        if (contentType.includes('application/json')) {
          body = await res.json();
        }
      } catch {
        // ignore non-JSON
      }

      this.responses.push({
        url: res.url(),
        method: req.method(),
        status: res.status(),
        headers: res.headers(),
        body,
        timestamp: Date.now(),
      });

      // Build endpoint knowledge
      try {
        const pathname = new URL(res.url()).pathname;
        const key = `${req.method()}:${pathname}`;
        const existing = this.discoveredEndpoints.get(key);

        this.discoveredEndpoints.set(key, {
          endpoint: pathname,
          method: req.method(),
          statusCode: res.status(),
          responseSchema: body ? inferSchema(body) : existing?.responseSchema,
          requestSchema: req.postData()
            ? (() => {
                try {
                  return inferSchema(JSON.parse(req.postData()!));
                } catch {
                  return undefined;
                }
              })()
            : existing?.requestSchema,
          usedIn: existing?.usedIn ?? [],
        });
      } catch {
        // ignore malformed URLs
      }
    });
  }

  getDiscoveredEndpoints(): APIEndpoint[] {
    return Array.from(this.discoveredEndpoints.values());
  }

  getRequests(): CapturedRequest[] {
    return this.requests;
  }

  getResponses(): CapturedResponse[] {
    return this.responses;
  }

  clear(): void {
    this.requests = [];
    this.responses = [];
  }

  formatForLLM(): string {
    const endpoints = this.getDiscoveredEndpoints();
    if (endpoints.length === 0) return 'No API endpoints detected.';
    return endpoints
      .map(e => `${e.method} ${e.endpoint} → ${e.statusCode ?? '?'}`)
      .join('\n');
  }
}
