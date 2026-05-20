import { z } from 'zod';
import { BaseAgent, type AgentContext } from './base-agent.js';
import type { SiteContext } from '../types/site-context.js';
import type { TestPlan, TestCase, APITestCase } from '../types/test-plan.js';
import { randomUUID } from 'crypto';

const FlowStepSchema = z.object({
  action: z.enum(['navigate', 'click', 'fill', 'verify', 'wait', 'select', 'hover']).catch('click'),
  selector: z.string().optional(),
  value: z.string().optional(),
  to: z.string().optional(),
  condition: z.string().optional(),
  description: z.string().default(''),
});

const AssertionSchema = z.object({
  type: z.enum(['visible', 'text', 'url', 'count', 'value', 'network']).catch('visible'),
  target: z.string().optional(),
  expected: z.union([z.string(), z.number(), z.boolean()]).optional(),
  description: z.string().default(''),
});

const TestCaseSchema = z.object({
  name: z.string(),
  description: z.string().default(''),
  priority: z.enum(['critical', 'important', 'nice-to-have']).catch('important'),
  steps: z.array(FlowStepSchema).default([]),
  assertions: z.array(AssertionSchema).default([]),
  tags: z.array(z.string()).default([]),
  requiresAuth: z.boolean().default(false),
});

const APITestCaseSchema = z.object({
  name: z.string(),
  endpoint: z.string().default('/'),
  method: z.string().default('GET'),
  description: z.string().default(''),
  requestBody: z.record(z.unknown()).optional(),
  expectedStatus: z.number().default(200),
  tags: z.array(z.string()).default([]),
});

const TestPlanSchema = z.object({
  summary: z.string().default(''),
  estimatedCoverage: z.number().min(0).max(100).catch(50),
  criticalFlows: z.array(TestCaseSchema).default([]),
  regressionTests: z.array(TestCaseSchema).default([]),
  apiTests: z.array(APITestCaseSchema).default([]),
});

export class PlannerAgent extends BaseAgent {
  constructor(ctx: AgentContext) {
    super(ctx);
  }

  async generatePlan(siteContext: SiteContext): Promise<TestPlan> {
    this.log('Generating test plan...');

    const sessionState = this.memory.session.getState();
    const knowledgeState = this.memory.knowledge.getState();

    const hasDocumentedTests = (siteContext.documentedTestCases?.length ?? 0) > 0;
    const hasDocumentedApis = (siteContext.documentedApis?.length ?? 0) > 0;

    if (hasDocumentedTests || hasDocumentedApis) {
      this.log(`Using ${siteContext.documentedTestCases?.length ?? 0} documented test cases + ${siteContext.documentedApis?.length ?? 0} documented APIs`);
      return this.generatePlanFromDocumentation(siteContext);
    }

    // Fallback: infer from exploration data
    return this.generatePlanFromExploration(siteContext, sessionState, knowledgeState);
  }

  private async generatePlanFromDocumentation(siteContext: SiteContext): Promise<TestPlan> {
    const docTestsText = (siteContext.documentedTestCases ?? [])
      .map((tc, i) => `${tc.id ?? i + 1}. ${tc.name}${tc.description ? ` — ${tc.description}` : ''}${tc.steps?.length ? `\n   Steps: ${tc.steps.join(' → ')}` : ''}`)
      .join('\n');

    const docApisText = (siteContext.documentedApis ?? [])
      .map((a, i) => `${i + 1}. [${a.method}] ${a.endpoint} — ${a.name}${a.description ? `: ${a.description}` : ''}`)
      .join('\n');

    const pagesText = siteContext.pages
      .map(p => `${p.path} [${p.type}]`)
      .join('\n');

    const knowledgeState = this.memory.knowledge.getState();
    const knownSelectorsText = Object.entries(knowledgeState.selectorLibrary)
      .slice(0, 15)
      .map(([k, v]) => `${k}: ${v[0] ?? ''}`)
      .join('\n');

    const prompt = `You are a senior QA engineer. Generate a COMPLETE test plan that covers every single documented test case and API listed below. Do NOT skip any.

Site: ${siteContext.url}
Type: ${siteContext.siteAnalysis.type}
Purpose: ${siteContext.siteAnalysis.purpose}
Base URL: ${new URL(siteContext.url).origin}

Pages discovered:
${pagesText || 'none'}

Known working selectors:
${knownSelectorsText || 'none'}

═══════════════════════════════════════
DOCUMENTED TEST CASES (generate ALL of these as either criticalFlows or regressionTests):
${docTestsText || 'none'}

DOCUMENTED API ENDPOINTS (generate ALL of these as apiTests):
${docApisText || 'none'}
═══════════════════════════════════════

Classification rules:
- criticalFlows: happy-path user journeys (register, login, browse, add to cart, checkout, search)
- regressionTests: edge cases, error paths, validation (login with wrong password, missing params, invalid data, scroll/UI tests)
- apiTests: one entry per documented API endpoint

For EACH documented API, create an apiTest with:
- The exact HTTP method and endpoint path shown
- expectedStatus: 200 for valid calls, 400/401/405 for invalid/unauthorized
- A requestBody if the method is POST/PUT
- tags: ["api"]

For EACH documented test case, create a testCase (in criticalFlows or regressionTests) with:
- At least 3 concrete steps using ARIA-first selectors
- At least 2 assertions
- requiresAuth: true if the test involves logged-in state

ARIA-first selector examples:
- role=button[name="Add to Cart"]
- role=textbox[name="Email Address *"]
- role=link[name="Signup / Login"]
- role=heading[name="Products"]
- text=Your order has been placed!

Generate ALL test cases. The total count must match the number of documented tests provided.`;

    const result = await this.llm.generateObject(prompt, TestPlanSchema, {
      system: 'You are a senior QA engineer. Generate a test for EVERY documented test case — do not skip or merge any. Use realistic Playwright selectors.',
      maxTokens: 8000,
    });

    const plan: TestPlan = {
      siteUrl: siteContext.url,
      siteType: siteContext.siteAnalysis.type,
      summary: result.summary || `${(siteContext.documentedTestCases?.length ?? 0)} E2E tests + ${(siteContext.documentedApis?.length ?? 0)} API tests based on site documentation`,
      generatedAt: new Date().toISOString(),
      estimatedCoverage: (result.estimatedCoverage as number | undefined) ?? 90,
      criticalFlows: (result.criticalFlows ?? []).map(tc => ({ id: randomUUID(), ...tc })) as TestCase[],
      regressionTests: (result.regressionTests ?? []).map(tc => ({ id: randomUUID(), ...tc })) as TestCase[],
      apiTests: (result.apiTests ?? []).map(tc => ({ id: randomUUID(), ...tc })) as APITestCase[],
    };

    this.log(`Test plan ready: ${plan.criticalFlows.length} smoke, ${plan.regressionTests.length} regression, ${plan.apiTests.length} API tests`);
    return plan;
  }

  private async generatePlanFromExploration(
    siteContext: SiteContext,
    sessionState: ReturnType<typeof this.memory.session.getState>,
    knowledgeState: ReturnType<typeof this.memory.knowledge.getState>
  ): Promise<TestPlan> {
    const discoveredFlowsText = sessionState.workingFlows
      .map(
        f => `Flow: ${f.name} (${f.status})
Steps: ${f.steps.map(s => `${s.action} ${s.selector ?? s.to ?? ''}`).join(' → ')}`
      )
      .join('\n\n');

    const knownSelectorsText = Object.entries(knowledgeState.selectorLibrary)
      .slice(0, 15)
      .map(([k, v]) => `${k}: ${v[0] ?? ''}`)
      .join('\n');

    const pagesText = siteContext.pages
      .map(p => `${p.path} [${p.type}] - elements: ${p.keyElements.join(', ')}`)
      .join('\n');

    const apisText = siteContext.apis
      .slice(0, 20)
      .map(a => `${a.method} ${a.endpoint}`)
      .join('\n');

    const hasApis = siteContext.apis.length > 0;
    const inferredApiHint = !hasApis
      ? `This is a ${siteContext.siteAnalysis.type} site. Infer likely REST endpoints from its features (e.g. /api/products, /api/users, /api/cart, /api/login for ecommerce).`
      : '';

    const prompt = `You are a senior QA engineer creating a comprehensive test plan.

Site: ${siteContext.url}
Type: ${siteContext.siteAnalysis.type}
Purpose: ${siteContext.siteAnalysis.purpose}
Features: ${siteContext.siteAnalysis.features.join(', ')}
Authenticated: ${siteContext.authentication.authenticated}

Pages discovered:
${pagesText || 'none'}

API endpoints intercepted:
${apisText || 'none (infer from site type)'}
${inferredApiHint}

Flows validated during exploration:
${discoveredFlowsText || 'none'}

Known working selectors:
${knownSelectorsText || 'none'}

Create a COMPREHENSIVE test plan:

1. criticalFlows (6-10): All important happy-path user journeys.
2. regressionTests (5-10): Edge cases, error handling, validation, boundary conditions.
   These must be DIFFERENT from criticalFlows — cover failure paths, not happy paths.
3. apiTests (4-8): ALWAYS include API tests. Infer endpoints if none intercepted.
   Include happy path AND error cases (401, 400, 404) for key endpoints.

Use ARIA-first selectors. Each test case needs ≥ 3 steps and ≥ 2 assertions.`;

    const result = await this.llm.generateObject(prompt, TestPlanSchema, {
      system: 'You are a QA engineer. Generate realistic, specific test cases using ARIA-first selectors.',
      maxTokens: 6000,
    });

    const plan: TestPlan = {
      siteUrl: siteContext.url,
      siteType: siteContext.siteAnalysis.type,
      summary: result.summary ?? '',
      generatedAt: new Date().toISOString(),
      estimatedCoverage: (result.estimatedCoverage as number | undefined) ?? 60,
      criticalFlows: (result.criticalFlows ?? []).map(tc => ({ id: randomUUID(), ...tc })) as TestCase[],
      regressionTests: (result.regressionTests ?? []).map(tc => ({ id: randomUUID(), ...tc })) as TestCase[],
      apiTests: (result.apiTests ?? []).map(tc => ({ id: randomUUID(), ...tc })) as APITestCase[],
    };

    this.log(`Test plan ready: ${plan.criticalFlows.length} smoke, ${plan.regressionTests.length} regression, ${plan.apiTests.length} API tests`);
    return plan;
  }

  formatPlanForDisplay(plan: TestPlan): string {
    const lines: string[] = [
      `\n─────────────────────────────────────────`,
      `  Test Plan — ${plan.siteUrl}`,
      `─────────────────────────────────────────`,
      `  Type     : ${plan.siteType}`,
      `  Coverage : ~${plan.estimatedCoverage}%`,
      ``,
      `  ${plan.summary}`,
      ``,
      `  SMOKE TESTS — happy paths, run on every deploy (${plan.criticalFlows.length})`,
      ...plan.criticalFlows.map(t => `    ✦ ${t.name}`),
      ``,
      `  REGRESSION TESTS — edge cases & error handling (${plan.regressionTests.length})`,
      ...plan.regressionTests.map(t => `    ◦ ${t.name}`),
      ``,
      `  API TESTS — endpoint contracts (${plan.apiTests.length})`,
      ...plan.apiTests.map(t => `    ⚡ ${t.method} ${t.endpoint} → ${t.expectedStatus}`),
      `─────────────────────────────────────────`,
    ];

    return lines.join('\n');
  }
}
