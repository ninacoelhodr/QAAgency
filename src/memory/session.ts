import { randomUUID } from 'crypto';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import type {
  SessionMemory,
  ActionRecord,
  PageSummary,
  DiscoveredFlow,
  Issue,
} from './types.js';
import type { APIEndpoint } from '../types/site-context.js';

export class SessionMemoryStore {
  private state: SessionMemory;
  private filePath: string;

  constructor(siteUrl: string, memoryDir: string) {
    const hostname = new URL(siteUrl).hostname.replace(/\./g, '-');
    const date = new Date().toISOString().split('T')[0];
    this.filePath = join(memoryDir, 'sessions', `${date}_${hostname}.json`);

    const existing = this.tryLoad();
    if (existing) {
      this.state = existing;
    } else {
      this.state = {
        sessionId: randomUUID(),
        startedAt: new Date().toISOString(),
        site: { url: siteUrl, type: 'unknown', authenticated: false },
        pages: [],
        actionLog: [],
        workingFlows: [],
        issues: [],
        learnings: [],
        apiCalls: [],
      };
    }
  }

  private tryLoad(): SessionMemory | null {
    try {
      if (existsSync(this.filePath)) {
        return JSON.parse(readFileSync(this.filePath, 'utf-8')) as SessionMemory;
      }
    } catch {
      // ignore corrupted file
    }
    return null;
  }

  save(): void {
    mkdirSync(dirname(this.filePath), { recursive: true });
    writeFileSync(this.filePath, JSON.stringify(this.state, null, 2), 'utf-8');
  }

  setSiteType(type: string): void {
    this.state.site.type = type;
  }

  setAuthenticated(value: boolean): void {
    this.state.site.authenticated = value;
  }

  addAction(action: ActionRecord): void {
    this.state.actionLog.push(action);
    this.save();
  }

  upsertPage(page: PageSummary): void {
    const idx = this.state.pages.findIndex(p => p.path === page.path);
    if (idx >= 0) {
      this.state.pages[idx] = { ...this.state.pages[idx], ...page };
    } else {
      this.state.pages.push(page);
    }
    this.save();
  }

  upsertFlow(flow: DiscoveredFlow): void {
    const idx = this.state.workingFlows.findIndex(f => f.name === flow.name);
    if (idx >= 0) {
      this.state.workingFlows[idx] = flow;
    } else {
      this.state.workingFlows.push(flow);
    }
    this.save();
  }

  addLearning(learning: string): void {
    if (!this.state.learnings.includes(learning)) {
      this.state.learnings.push(learning);
      this.save();
    }
  }

  addIssue(issue: Issue): void {
    this.state.issues.push(issue);
    this.save();
  }

  upsertApiEndpoint(endpoint: APIEndpoint): void {
    const key = `${endpoint.method}:${endpoint.endpoint}`;
    const idx = this.state.apiCalls.findIndex(
      a => `${a.method}:${a.endpoint}` === key
    );
    if (idx >= 0) {
      this.state.apiCalls[idx] = { ...this.state.apiCalls[idx], ...endpoint };
    } else {
      this.state.apiCalls.push(endpoint);
    }
    this.save();
  }

  findFlow(name: string): DiscoveredFlow | undefined {
    return this.state.workingFlows.find(
      f => f.name.toLowerCase().includes(name.toLowerCase())
    );
  }

  getRecentActions(count = 10): ActionRecord[] {
    return this.state.actionLog.slice(-count);
  }

  getState(): SessionMemory {
    return this.state;
  }

  formatSummary(): string {
    const { site, pages, workingFlows, learnings, apiCalls } = this.state;
    const lines: string[] = ['=== SESSION SUMMARY ==='];

    lines.push(`Site: ${site.url} (${site.type})`);
    lines.push(`Authenticated: ${site.authenticated}`);
    lines.push(`Pages discovered: ${pages.length}`);

    if (pages.length > 0) {
      pages.forEach(p => lines.push(`  - ${p.path} [${p.type}]`));
    }

    if (workingFlows.length > 0) {
      lines.push(`\nFlows discovered (${workingFlows.length}):`);
      workingFlows.forEach(f => lines.push(`  - ${f.name} [${f.status}]: ${f.description}`));
    }

    if (apiCalls.length > 0) {
      lines.push(`\nAPI Endpoints (${apiCalls.length}):`);
      apiCalls.slice(0, 10).forEach(a => lines.push(`  - ${a.method} ${a.endpoint}`));
    }

    if (learnings.length > 0) {
      lines.push(`\nLearnings:`);
      learnings.slice(0, 8).forEach(l => lines.push(`  • ${l}`));
    }

    return lines.join('\n');
  }
}
