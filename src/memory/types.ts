import type { PageType, APIEndpoint } from '../types/site-context.js';

export interface CurrentPage {
  url: string;
  title: string;
  ariaSnapshot: string;
}

export interface ActionRecord {
  id: string;
  timestamp: number;
  type: string;
  target?: string;
  value?: string;
  result: 'success' | 'failure' | 'unknown';
  observation?: string;
  selector?: string;
}

export interface WorkingMemory {
  currentPage: CurrentPage | null;
  currentAction: {
    type: string;
    target: string;
    status: 'pending' | 'executing' | 'done';
  } | null;
  recentActions: ActionRecord[];
  pendingGoal: string;
}

export interface PageSummary {
  path: string;
  url: string;
  type: PageType;
  keyElements: string[];
  confirmedSelectors: Record<string, string[]>;
  apiCalls: string[];
  visitedAt: string;
}

export interface FlowStep {
  action: string;
  selector?: string;
  value?: string;
  to?: string;
  result?: string;
  observation?: string;
}

export interface DiscoveredFlow {
  name: string;
  description: string;
  steps: FlowStep[];
  assertions: string[];
  status: 'tested' | 'working' | 'broken' | 'untested';
  discoveredAt: string;
}

export interface Issue {
  type: 'error' | 'broken_selector' | 'auth_required' | 'timeout' | 'other';
  message: string;
  context?: string;
  timestamp: string;
}

export interface SessionMemory {
  sessionId: string;
  startedAt: string;
  site: {
    url: string;
    type: string;
    authenticated: boolean;
  };
  pages: PageSummary[];
  actionLog: ActionRecord[];
  workingFlows: DiscoveredFlow[];
  issues: Issue[];
  learnings: string[];
  apiCalls: APIEndpoint[];
}

export interface NavigationPattern {
  from: string;
  to: string;
  via: string;
}

export interface PageKnowledge {
  path: string;
  type: PageType;
  selectorLibrary: Record<string, string[]>;
  knownFlows: string[];
}

export interface BusinessFlow {
  name: string;
  description: string;
  steps: FlowStep[];
  verified: boolean;
  lastVerified?: string;
}

export interface SiteKnowledge {
  url: string;
  hostname: string;
  lastUpdated: string;
  siteMap: {
    pages: PageKnowledge[];
    navigation: NavigationPattern[];
  };
  businessFlows: BusinessFlow[];
  selectorLibrary: Record<string, string[]>;
  patterns: {
    usesAjax: boolean;
    hasInfiniteScroll: boolean;
    requiresAuth: string[];
    apiBaseUrl: string;
    siteType: string;
    sitePurpose: string;
  };
  learnings: string[];
}
