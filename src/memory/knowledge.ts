import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import type { SiteKnowledge, BusinessFlow, PageKnowledge } from './types.js';

export class KnowledgeBase {
  private state: SiteKnowledge;
  private filePath: string;

  constructor(siteUrl: string, memoryDir: string) {
    const hostname = new URL(siteUrl).hostname;
    const safeName = hostname.replace(/\./g, '-');
    this.filePath = join(memoryDir, 'knowledge', `${safeName}.json`);

    const existing = this.tryLoad();
    if (existing) {
      this.state = existing;
    } else {
      this.state = {
        url: siteUrl,
        hostname,
        lastUpdated: new Date().toISOString(),
        siteMap: { pages: [], navigation: [] },
        businessFlows: [],
        selectorLibrary: {},
        patterns: {
          usesAjax: false,
          hasInfiniteScroll: false,
          requiresAuth: [],
          apiBaseUrl: '',
          siteType: 'unknown',
          sitePurpose: '',
        },
        learnings: [],
      };
    }
  }

  private tryLoad(): SiteKnowledge | null {
    try {
      if (existsSync(this.filePath)) {
        return JSON.parse(readFileSync(this.filePath, 'utf-8')) as SiteKnowledge;
      }
    } catch {
      // ignore corrupted file
    }
    return null;
  }

  save(): void {
    mkdirSync(dirname(this.filePath), { recursive: true });
    this.state.lastUpdated = new Date().toISOString();
    writeFileSync(this.filePath, JSON.stringify(this.state, null, 2), 'utf-8');
  }

  updatePatterns(patterns: Partial<SiteKnowledge['patterns']>): void {
    this.state.patterns = { ...this.state.patterns, ...patterns };
    this.save();
  }

  addSelector(elementType: string, selector: string): void {
    if (!this.state.selectorLibrary[elementType]) {
      this.state.selectorLibrary[elementType] = [];
    }
    if (!this.state.selectorLibrary[elementType].includes(selector)) {
      this.state.selectorLibrary[elementType].push(selector);
      this.save();
    }
  }

  upsertPage(page: PageKnowledge): void {
    const idx = this.state.siteMap.pages.findIndex(p => p.path === page.path);
    if (idx >= 0) {
      this.state.siteMap.pages[idx] = { ...this.state.siteMap.pages[idx], ...page };
    } else {
      this.state.siteMap.pages.push(page);
    }
    this.save();
  }

  upsertBusinessFlow(flow: BusinessFlow): void {
    const idx = this.state.businessFlows.findIndex(f => f.name === flow.name);
    if (idx >= 0) {
      this.state.businessFlows[idx] = flow;
    } else {
      this.state.businessFlows.push(flow);
    }
    this.save();
  }

  addLearning(learning: string): void {
    if (!this.state.learnings.includes(learning)) {
      this.state.learnings.push(learning);
      this.save();
    }
  }

  getSelectorsFor(elementType: string): string[] {
    return this.state.selectorLibrary[elementType] ?? [];
  }

  getRelevant(task: string): string {
    const taskLower = task.toLowerCase();
    const lines: string[] = [];

    const relevantFlows = this.state.businessFlows.filter(
      f =>
        f.name.toLowerCase().includes(taskLower) ||
        f.description.toLowerCase().includes(taskLower)
    );
    if (relevantFlows.length > 0) {
      lines.push('Known flows:');
      relevantFlows.forEach(f => {
        lines.push(`  ${f.name}: ${f.description}`);
      });
    }

    const relevantLearnings = this.state.learnings.filter(l =>
      l.toLowerCase().includes(taskLower)
    );
    if (relevantLearnings.length > 0) {
      lines.push('Relevant learnings:');
      relevantLearnings.slice(0, 5).forEach(l => lines.push(`  • ${l}`));
    }

    return lines.join('\n');
  }

  getLearnings(task: string, limit = 5): string[] {
    const taskLower = task.toLowerCase();
    const relevant = this.state.learnings.filter(l =>
      l.toLowerCase().includes(taskLower)
    );
    return relevant.slice(0, limit);
  }

  getState(): SiteKnowledge {
    return this.state;
  }

  formatForContext(): string {
    const { patterns, businessFlows, learnings } = this.state;
    const lines: string[] = ['=== SITE KNOWLEDGE ==='];

    lines.push(`Type: ${patterns.siteType}`);
    lines.push(`Purpose: ${patterns.sitePurpose}`);
    lines.push(`Uses AJAX: ${patterns.usesAjax}`);
    if (patterns.apiBaseUrl) lines.push(`API Base: ${patterns.apiBaseUrl}`);
    if (patterns.requiresAuth.length > 0) {
      lines.push(`Auth required on: ${patterns.requiresAuth.join(', ')}`);
    }

    if (businessFlows.length > 0) {
      lines.push(`\nKnown business flows:`);
      businessFlows.forEach(f => lines.push(`  - ${f.name}: ${f.description}`));
    }

    if (learnings.length > 0) {
      lines.push(`\nLearnings:`);
      learnings.slice(0, 10).forEach(l => lines.push(`  • ${l}`));
    }

    return lines.join('\n');
  }
}
