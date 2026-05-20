import { z } from 'zod';
import { BaseAgent, type AgentContext } from './base-agent.js';
import type { SiteContext, SiteType, PageType, APIEndpoint, DocumentedTestCase, DocumentedApi } from '../types/site-context.js';
import type { PageSummary } from '../memory/types.js';

/** Common paths that might contain test case / API documentation */
const DOC_PATH_PATTERNS = [
  '/test_cases', '/test-cases', '/testcases',
  '/api_list', '/api-list', '/api', '/api/docs', '/api/v1', '/api/v2',
  '/swagger', '/swagger-ui', '/swagger-ui.html',
  '/docs', '/documentation', '/readme',
];

const DocumentedTestsSchema = z.object({
  testCases: z.array(z.object({
    id: z.string().optional(),
    name: z.string(),
    description: z.string().optional().default(''),
    steps: z.array(z.string()).optional().default([]),
    category: z.string().optional().default(''),
  })).default([]),
  apis: z.array(z.object({
    name: z.string(),
    method: z.string().default('GET'),
    endpoint: z.string(),
    description: z.string().optional().default(''),
    expectedStatus: z.number().optional().default(200),
  })).default([]),
});

// Coerces free-text site type to our enum values
const SiteTypeEnum = z
  .string()
  .transform(val => {
    const v = val.toLowerCase();
    if (v.includes('ecommerce') || v.includes('e-commerce') || v.includes('shop') || v.includes('store') || v.includes('catalog')) return 'ecommerce';
    if (v.includes('saas') || v.includes('software') || v.includes('platform') || v.includes('app')) return 'saas';
    if (v.includes('blog') || v.includes('news') || v.includes('article') || v.includes('magazine')) return 'blog';
    if (v.includes('landing') || v.includes('marketing') || v.includes('promo')) return 'landing';
    if (v.includes('webapp') || v.includes('web app') || v.includes('tool') || v.includes('dashboard')) return 'webapp';
    // Try to match the exact enum values
    const exact = ['ecommerce', 'saas', 'blog', 'webapp', 'landing', 'other'];
    return exact.includes(v) ? v : 'other';
  })
  .pipe(z.enum(['ecommerce', 'saas', 'blog', 'webapp', 'landing', 'other']));

// Accept both object and string formats for flows
const PossibleFlowSchema = z.union([
  z.object({
    name: z.string(),
    description: z.string().optional().default(''),
    steps: z.array(z.string()).optional().default([]),
    priority: z.enum(['critical', 'important', 'nice-to-have']).optional().default('important'),
  }),
  // LLM sometimes returns strings like "add_to_cart" — coerce to object
  z.string().transform(s => ({
    name: s,
    description: s.replace(/_/g, ' '),
    steps: [],
    priority: 'important' as const,
  })),
]);

const SiteAnalysisSchema = z.object({
  siteType: SiteTypeEnum,
  purpose: z.string().default('Unknown purpose'),
  features: z.array(z.string()).default([]),
  usesAjax: z.boolean().default(false),
  hasInfiniteScroll: z.boolean().optional().default(false),
  apiBaseUrl: z.string().optional().default(''),
  requiresAuth: z.boolean().default(false),
  loginPageHint: z.string().optional(),
  mainElements: z.array(
    z.object({
      name: z.string().optional().default('element'),
      selector: z.string().optional().default(''),
      label: z.string().optional(),         // LLM sometimes uses "label" instead of "name"
      locator: z.string().optional(),       // LLM sometimes uses "locator" instead of "selector"
      fallbackSelectors: z.array(z.string()).optional().default([]),
      type: z.enum(['button', 'link', 'input', 'form', 'list', 'other']).optional().default('other'),
      purpose: z.string().optional().default(''),
    })
  ).default([]).transform(els =>
    // Normalize: use label→name and locator→selector fallbacks
    els.map(el => ({
      ...el,
      name: el.name || el.label || 'element',
      selector: el.selector || el.locator || '',
    }))
  ),
  possibleFlows: z.array(PossibleFlowSchema).default([]),
});

const PageActionSchema = z.object({
  action: z.union([
    z.enum(['click', 'fill', 'navigate', 'select', 'hover', 'scroll', 'done']),
    z.string().transform(() => 'done' as const),
  ]),
  selector: z.string().optional(),
  value: z.string().optional(),
  url: z.string().optional(),
  reason: z.string().default(''),
});

export class ExplorerAgent extends BaseAgent {
  private visitedUrls = new Set<string>();
  private baseUrl = '';

  constructor(ctx: AgentContext) {
    super(ctx);
  }

  async explore(url: string): Promise<SiteContext> {
    this.baseUrl = new URL(url).origin;
    this.log('Opening browser...');
    await this.safeNavigate(url);

    const snapshot = await this.browser.snapshot();
    this.memory.working.setCurrentPage({
      url: snapshot.url,
      title: snapshot.title,
      ariaSnapshot: snapshot.ariaSnapshot,
    });

    this.log('Analyzing site structure...');
    const analysis = await this.analyzeSite(snapshot);

    this.memory.setSiteType(analysis.siteType, analysis.purpose ?? '');
    this.memory.knowledge.updatePatterns({
      usesAjax: analysis.usesAjax ?? false,
      hasInfiniteScroll: analysis.hasInfiniteScroll ?? false,
      apiBaseUrl: analysis.apiBaseUrl ?? '',
      siteType: analysis.siteType,
      sitePurpose: analysis.purpose ?? '',
    });

    // Save initial page to memory
    await this.saveCurrentPage(snapshot.url, snapshot.title);

    // Explore the site by following important links and executing flows
    this.log(`Exploring pages (site type: ${analysis.siteType})...`);
    await this.explorePages(analysis as z.infer<typeof SiteAnalysisSchema> & { usesAjax: boolean; requiresAuth: boolean });

    // Run summarization at the end
    await this.memory.runSummarization();

    const networkEndpoints = this.browser.network.getDiscoveredEndpoints();
    networkEndpoints.forEach(ep => this.memory.recordApiEndpoint(ep));

    // Scrape any documentation pages (test_cases, api_list, etc.)
    const docs = await this.scrapeDocumentationPages(snapshot.links ?? []);

    return this.buildSiteContext(url, analysis as z.infer<typeof SiteAnalysisSchema> & { usesAjax: boolean; requiresAuth: boolean }, networkEndpoints, docs);
  }

  private async analyzeSite(snapshot: Awaited<ReturnType<typeof this.browser.snapshot>>) {
    const networkSummary = this.browser.network.formatForLLM();

    const prompt = `You are a QA expert analyzing a website to understand its purpose and structure.

Analyze this website and respond with a structured JSON analysis.

Page URL: ${snapshot.url}
Page Title: ${snapshot.title}

ARIA Structure (semantic accessibility tree):
${snapshot.ariaSnapshot || '(not available)'}

Visible Text (first 1000 chars):
${snapshot.text?.slice(0, 1000) || '(not available)'}

Links found:
${snapshot.links?.slice(0, 20).map(l => `  ${l.text} → ${l.href}`).join('\n') || 'none'}

API calls detected:
${networkSummary}

Determine:
1. What type of site is this?
2. What is its main purpose?
3. What are the main interactive elements and their ARIA selectors?
4. What user flows are possible?
5. Does it require authentication?`;

    return this.llm.generateObject(prompt, SiteAnalysisSchema, {
      system: 'You are a QA engineer analyzing websites. Always use ARIA-first selectors like: getByRole(\'button\', { name: \'Add to cart\' }) or role=button[name=\'Add to cart\']. Respond with valid JSON.',
    });
  }

  private async explorePages(analysis: z.infer<typeof SiteAnalysisSchema>): Promise<void> {
    const snapshot = await this.browser.snapshot();
    const linksToVisit = snapshot.links
      ?.filter(l => {
        try {
          const u = new URL(l.href);
          return u.origin === this.baseUrl && !this.visitedUrls.has(l.href);
        } catch {
          return false;
        }
      })
      .slice(0, 8) ?? [];

    for (const link of linksToVisit) {
      if (this.visitedUrls.has(link.href)) continue;
      this.visitedUrls.add(link.href);

      this.log(`Visiting: ${link.text || link.href}`);
      const ok = await this.safeNavigate(link.href);
      if (!ok) continue;

      const pageSnap = await this.browser.snapshot();
      await this.saveCurrentPage(pageSnap.url, pageSnap.title);
      this.memory.working.setCurrentPage({
        url: pageSnap.url,
        title: pageSnap.title,
        ariaSnapshot: pageSnap.ariaSnapshot,
      });
    }

    // Go back to base URL and execute flows
    await this.safeNavigate(this.baseUrl + '/');
    await this.executeFlows(analysis.possibleFlows.filter(f => f.priority === 'critical'));
  }

  private async executeFlows(flows: z.infer<typeof SiteAnalysisSchema>['possibleFlows']): Promise<void> {
    for (const flow of flows.slice(0, 3)) {
      this.log(`Testing flow: ${flow.name}`);
      await this.executeFlow(flow);

      // Return to base after each flow
      await this.safeNavigate(this.baseUrl + '/').catch(() => {});
    }
  }

  private async executeFlow(flow: z.infer<typeof SiteAnalysisSchema>['possibleFlows'][0]): Promise<void> {
    this.memory.working.setPendingGoal(`Execute flow: ${flow.name} - ${flow.description}`);

    let stepsDone = 0;
    const MAX_STEPS = 12;

    while (stepsDone < MAX_STEPS) {
      const snapshot = await this.browser.snapshot();
      const context = this.buildContext(flow.name);

      const prompt = `You are a QA agent executing a test flow on a website.

Flow: ${flow.name}
Description: ${flow.description}
Steps to achieve: ${flow.steps.join(' → ')}
Steps completed so far: ${stepsDone}

Current context:
${context}

Current page: ${snapshot.url}
Current page title: ${snapshot.title}
Current ARIA structure:
${snapshot.ariaSnapshot?.slice(0, 1500) || '(not available)'}

Decide the NEXT single action to take to advance this flow.
Use ARIA-first selectors. If the flow is complete or impossible, use action "done".

IMPORTANT: Use Playwright locator syntax for selectors, e.g.:
- role=button[name="Add to cart"]
- role=link[name="Products"]  
- role=textbox[name="Email"]
- [data-testid="submit-btn"]
- button:has-text("Submit")`;

      let nextAction: z.infer<typeof PageActionSchema>;
      try {
        const raw = await this.llm.generateObject(prompt, PageActionSchema, {
          system: 'You are a QA agent. Respond with the next browser action to take. Use ARIA-first selectors.',
          maxTokens: 300,
        });
        nextAction = raw as z.infer<typeof PageActionSchema>;
      } catch {
        break;
      }

      if (nextAction.action === 'done') break;

      const success = await this.executeAction(nextAction);
      stepsDone++;

      if (!success) {
        this.memory.addIssue({
          type: 'broken_selector',
          message: `Could not execute ${nextAction.action} on ${nextAction.selector ?? nextAction.url}`,
          context: flow.name,
          timestamp: new Date().toISOString(),
        });
        break;
      }
    }

    const finalSnap = await this.browser.snapshot();
    await this.saveCurrentPage(finalSnap.url, finalSnap.title);
  }

  private async executeAction(action: z.infer<typeof PageActionSchema>): Promise<boolean> {
    try {
      switch (action.action) {
        case 'navigate':
          if (action.url) {
            return this.safeNavigate(action.url);
          }
          return false;

        case 'click':
          if (action.selector) {
            return this.safeClick(action.selector, action.reason);
          }
          return false;

        case 'fill':
          if (action.selector && action.value) {
            return this.safeFill(action.selector, action.value, action.reason);
          }
          return false;

        case 'select':
          if (action.selector && action.value) {
            await this.browser.selectOption(action.selector, action.value);
            await this.recordAction('select', {
              selector: action.selector,
              value: action.value,
              result: 'success',
              observation: action.reason,
            });
            return true;
          }
          return false;

        case 'scroll':
          await this.browser.evaluate(() => { window.scrollBy(0, 500); });
          return true;

        default:
          return false;
      }
    } catch {
      return false;
    }
  }

  private async saveCurrentPage(url: string, title: string): Promise<void> {
    const path = (() => {
      try {
        return new URL(url).pathname;
      } catch {
        return url;
      }
    })();

    if (this.visitedUrls.has(url) && path !== '/') return;
    this.visitedUrls.add(url);

    const snap = await this.browser.snapshot();
    const pageType = await this.inferPageType(url, title, snap.ariaSnapshot);

    const pageSummary: PageSummary = {
      path,
      url,
      type: pageType,
      keyElements: snap.interactiveElements?.slice(0, 8).map(e => e.name) ?? [],
      confirmedSelectors: {},
      apiCalls: this.browser.network.getDiscoveredEndpoints().map(e => `${e.method} ${e.endpoint}`),
      visitedAt: new Date().toISOString(),
    };

    this.memory.upsertPage(pageSummary);
  }

  private async inferPageType(url: string, title: string, aria: string): Promise<PageType> {
    const combined = (url + title + aria).toLowerCase();
    if (combined.includes('login') || combined.includes('sign in') || combined.includes('signin')) return 'login';
    if (combined.includes('register') || combined.includes('sign up') || combined.includes('signup')) return 'register';
    if (combined.includes('cart') || combined.includes('basket')) return 'cart';
    if (combined.includes('checkout') || combined.includes('payment')) return 'checkout';
    if (combined.includes('account') || combined.includes('profile') || combined.includes('dashboard')) return 'account';
    const path = new URL(url).pathname;
    if (path === '/' || path === '') return 'home';
    if (combined.includes('product') || combined.includes('item') || combined.includes('shop')) return 'listing';
    return 'other';
  }

  private async scrapeDocumentationPages(
    links: { href: string; text: string }[]
  ): Promise<{ testCases: DocumentedTestCase[]; apis: DocumentedApi[] }> {
    const result: { testCases: DocumentedTestCase[]; apis: DocumentedApi[] } = {
      testCases: [],
      apis: [],
    };

    // Collect candidate URLs: from links + guessed paths on baseUrl
    const candidates = new Set<string>();
    for (const l of links) {
      try {
        const u = new URL(l.href);
        if (u.origin === this.baseUrl) {
          const p = u.pathname.toLowerCase();
          if (DOC_PATH_PATTERNS.some(pat => p === pat || p.startsWith(pat + '/'))) {
            candidates.add(l.href);
          }
        }
      } catch { /* skip */ }
    }
    // Also try common paths directly
    for (const pat of DOC_PATH_PATTERNS) {
      candidates.add(this.baseUrl + pat);
    }

    for (const candidate of candidates) {
      if (result.testCases.length > 0 && result.apis.length > 0) break; // already found enough

      try {
        const ok = await this.safeNavigate(candidate);
        if (!ok) continue;

        const snap = await this.browser.snapshot();
        // Skip if it's a 404-like page or redirected away from base
        if (!snap.url.startsWith(this.baseUrl)) continue;
        const textLower = (snap.text ?? '').toLowerCase();
        if (
          textLower.includes('page not found') ||
          textLower.includes('404') ||
          snap.text?.trim().length === 0
        ) continue;

        const hasTestContent =
          textLower.includes('test case') ||
          textLower.includes('test scenario') ||
          textLower.includes('api ') && (textLower.includes('endpoint') || textLower.includes('method'));

        if (!hasTestContent) continue;

        this.log(`Found documentation page: ${snap.url}`);

        const prompt = `Extract all test cases and API endpoints from this documentation page.

URL: ${snap.url}
Title: ${snap.title}

Page text:
${snap.text?.slice(0, 4000) ?? ''}

Extract:
- testCases: all test case IDs, names, and brief descriptions found on the page
- apis: all API endpoints with HTTP method, path, and description

If no test cases are found, return empty arrays.`;

        const extracted = await this.llm.generateObject(prompt, DocumentedTestsSchema, {
          system: 'You are a QA engineer extracting test documentation. Return every test case and API endpoint you can find. Do not skip any.',
          maxTokens: 3000,
        });

        const testCases = extracted.testCases ?? [];
        const apis = extracted.apis ?? [];

        if (testCases.length > 0) {
          this.log(`  → Extracted ${testCases.length} documented test cases`);
          result.testCases.push(...testCases.map(tc => ({
            id: tc.id,
            name: tc.name,
            description: tc.description ?? '',
            steps: tc.steps ?? [],
            category: tc.category ?? '',
          })));
        }
        if (apis.length > 0) {
          this.log(`  → Extracted ${apis.length} documented APIs`);
          result.apis.push(...apis.map(a => ({
            name: a.name,
            method: a.method ?? 'GET',
            endpoint: a.endpoint,
            description: a.description ?? '',
            expectedStatus: a.expectedStatus ?? 200,
          })));
        }
      } catch {
        // Page not accessible, skip
      }
    }

    // Return to base URL after scanning
    await this.safeNavigate(this.baseUrl + '/').catch(() => {});
    return result;
  }

  private buildSiteContext(
    url: string,
    analysis: z.infer<typeof SiteAnalysisSchema>,
    networkEndpoints: APIEndpoint[],
    docs: { testCases: DocumentedTestCase[]; apis: DocumentedApi[] }
  ): SiteContext {
    const session = this.memory.session.getState();

    return {
      url,
      siteAnalysis: {
        type: analysis.siteType as SiteType,
        purpose: analysis.purpose,
        features: analysis.features,
      },
      pages: session.pages.map(p => ({
        url: p.url,
        path: p.path,
        type: p.type,
        title: '',
        keyElements: p.keyElements,
        confirmedSelectors: Object.keys(p.confirmedSelectors),
        apiCalls: p.apiCalls,
      })),
      elements: analysis.mainElements.map(e => ({
        selector: e.selector,
        fallbackSelectors: e.fallbackSelectors ?? [],
        type: e.type,
        purpose: e.purpose,
        testedActions: [],
      })),
      apis: networkEndpoints,
      suggestedFlows: analysis.possibleFlows,
      authentication: {
        required: analysis.requiresAuth,
        loginUrl: analysis.loginPageHint,
        authenticated: session.site.authenticated,
      },
      documentedTestCases: docs.testCases.length > 0 ? docs.testCases : undefined,
      documentedApis: docs.apis.length > 0 ? docs.apis : undefined,
    };
  }
}
