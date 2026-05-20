export type SiteType = 'ecommerce' | 'saas' | 'blog' | 'webapp' | 'landing' | 'other';

export type PageType =
  | 'home'
  | 'listing'
  | 'detail'
  | 'form'
  | 'cart'
  | 'checkout'
  | 'account'
  | 'login'
  | 'register'
  | 'dashboard'
  | 'other';

export type ElementType = 'button' | 'link' | 'input' | 'form' | 'list' | 'other';

export interface TestedAction {
  action: string;
  result: 'success' | 'failure' | 'unknown';
  observation?: string;
}

export interface DiscoveredElement {
  selector: string;
  fallbackSelectors: string[];
  type: ElementType;
  purpose: string;
  testedActions: TestedAction[];
}

export interface DiscoveredPage {
  url: string;
  path: string;
  type: PageType;
  title: string;
  keyElements: string[];
  confirmedSelectors: string[];
  apiCalls: string[];
}

export interface APIEndpoint {
  endpoint: string;
  method: string;
  requestSchema?: Record<string, unknown>;
  responseSchema?: Record<string, unknown>;
  statusCode?: number;
  usedIn: string[];
}

export interface SuggestedFlow {
  name: string;
  description: string;
  steps: string[];
  priority: 'critical' | 'important' | 'nice-to-have';
}

export interface DocumentedTestCase {
  id?: string;
  name: string;
  description?: string;
  steps?: string[];
  category?: string; // e.g. 'auth', 'cart', 'checkout'
}

export interface DocumentedApi {
  name: string;
  method: string;
  endpoint: string;
  description?: string;
  parameters?: Record<string, string>;
  expectedStatus?: number;
}

export interface SiteContext {
  url: string;
  siteAnalysis: {
    type: SiteType;
    purpose: string;
    features: string[];
  };
  pages: DiscoveredPage[];
  elements: DiscoveredElement[];
  apis: APIEndpoint[];
  suggestedFlows: SuggestedFlow[];
  authentication: {
    required: boolean;
    loginUrl?: string;
    authenticated: boolean;
  };
  /** Test cases documented on the site itself (e.g. /test_cases page) */
  documentedTestCases?: DocumentedTestCase[];
  /** API contracts documented on the site itself (e.g. /api_list page) */
  documentedApis?: DocumentedApi[];
}
