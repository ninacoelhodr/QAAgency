import { join } from 'path';
import { homedir } from 'os';
import { randomUUID } from 'crypto';
import { WorkingMemoryStore } from './working.js';
import { SessionMemoryStore } from './session.js';
import { KnowledgeBase } from './knowledge.js';
import { MemorySummarizer } from './summarizer.js';
import type { ActionRecord, PageSummary, DiscoveredFlow, Issue } from './types.js';
import type { APIEndpoint } from '../types/site-context.js';
import type { LLMProvider } from '../llm/provider.js';

const SUMMARIZE_EVERY = 10;

export class MemoryManager {
  readonly working: WorkingMemoryStore;
  readonly session: SessionMemoryStore;
  readonly knowledge: KnowledgeBase;
  private summarizer: MemorySummarizer;
  private actionsSinceLastSummary = 0;

  constructor(siteUrl: string, llm: LLMProvider, memoryDir?: string) {
    const dir = memoryDir ?? join(homedir(), '.qa-agency', 'memory');
    this.working = new WorkingMemoryStore();
    this.session = new SessionMemoryStore(siteUrl, dir);
    this.knowledge = new KnowledgeBase(siteUrl, dir);
    this.summarizer = new MemorySummarizer(llm);
  }

  async recordAction(params: Omit<ActionRecord, 'id' | 'timestamp'>): Promise<void> {
    const action: ActionRecord = {
      id: randomUUID(),
      timestamp: Date.now(),
      ...params,
    };

    this.working.addAction(action);
    this.session.addAction(action);
    this.actionsSinceLastSummary++;

    if (this.actionsSinceLastSummary >= SUMMARIZE_EVERY) {
      await this.runSummarization();
    }
  }

  async runSummarization(): Promise<void> {
    const recentActions = this.session.getRecentActions(SUMMARIZE_EVERY);
    if (recentActions.length === 0) return;

    const result = await this.summarizer.summarize(recentActions, this.session.getState());

    result.newLearnings.forEach(l => {
      this.session.addLearning(l);
      this.knowledge.addLearning(l);
    });

    result.updatedFlows.forEach(flow => {
      this.session.upsertFlow(flow);
      this.knowledge.upsertBusinessFlow({
        name: flow.name,
        description: flow.description,
        steps: flow.steps,
        verified: flow.status === 'working',
        lastVerified: flow.status === 'working' ? new Date().toISOString() : undefined,
      });
    });

    if (result.sitePatternUpdates && Object.keys(result.sitePatternUpdates).length > 0) {
      this.knowledge.updatePatterns(
        result.sitePatternUpdates as Parameters<KnowledgeBase['updatePatterns']>[0]
      );
    }

    this.actionsSinceLastSummary = 0;
    this.working.clear();
  }

  buildContext(task: string): string {
    const parts: string[] = [];

    parts.push(this.working.format());

    const sessionSummary = this.session.formatSummary();
    if (sessionSummary) parts.push(sessionSummary);

    const knowledgeContext = this.knowledge.getRelevant(task);
    if (knowledgeContext) parts.push(knowledgeContext);

    const selectors = this.knowledge.getSelectorsFor(task);
    if (selectors.length > 0) {
      parts.push(`Known selectors for "${task}":\n${selectors.map(s => `  - ${s}`).join('\n')}`);
    }

    return parts.join('\n\n---\n\n');
  }

  upsertPage(page: PageSummary): void {
    this.session.upsertPage(page);
    this.knowledge.upsertPage({
      path: page.path,
      type: page.type,
      selectorLibrary: page.confirmedSelectors,
      knownFlows: [],
    });
  }

  upsertFlow(flow: DiscoveredFlow): void {
    this.session.upsertFlow(flow);
  }

  addIssue(issue: Issue): void {
    this.session.addIssue(issue);
  }

  recordApiEndpoint(endpoint: APIEndpoint): void {
    this.session.upsertApiEndpoint(endpoint);
  }

  addSelector(elementType: string, selector: string): void {
    this.knowledge.addSelector(elementType, selector);
  }

  setAuthenticated(value: boolean): void {
    this.session.setAuthenticated(value);
    this.knowledge.updatePatterns({});
  }

  setSiteType(type: string, purpose: string): void {
    this.session.setSiteType(type);
    this.knowledge.updatePatterns({ siteType: type, sitePurpose: purpose });
  }
}
