import type { TestCase, FlowStep, Assertion } from '../types/test-plan.js';
import type { LLMProvider } from '../llm/provider.js';

function formatStep(step: FlowStep): string {
  switch (step.action) {
    case 'navigate':
      return `  await page.goto('${step.to}');`;
    case 'click':
      if (step.selector) {
        return `  await page.locator('${step.selector}').click();`;
      }
      return `  // click: ${step.description}`;
    case 'fill':
      if (step.selector && step.value !== undefined) {
        return `  await page.locator('${step.selector}').fill('${step.value}');`;
      }
      return `  // fill: ${step.description}`;
    case 'verify':
      if (step.condition) {
        return `  // verify: ${step.condition}`;
      }
      return `  // verify: ${step.description}`;
    case 'wait':
      return `  await page.waitForLoadState('networkidle');`;
    case 'select':
      if (step.selector && step.value) {
        return `  await page.locator('${step.selector}').selectOption('${step.value}');`;
      }
      return `  // select: ${step.description}`;
    case 'hover':
      if (step.selector) {
        return `  await page.locator('${step.selector}').hover();`;
      }
      return `  // hover: ${step.description}`;
    default:
      return `  // ${step.description}`;
  }
}

function formatAssertion(assertion: Assertion): string {
  switch (assertion.type) {
    case 'visible':
      return `  await expect(page.locator('${assertion.target}')).toBeVisible();`;
    case 'text':
      return `  await expect(page.locator('${assertion.target}')).toContainText('${assertion.expected}');`;
    case 'url':
      return `  await expect(page).toHaveURL(${typeof assertion.expected === 'string' && assertion.expected.startsWith('/') ? `new RegExp('${assertion.expected}')` : `'${assertion.expected}'`});`;
    case 'count':
      return `  await expect(page.locator('${assertion.target}')).toHaveCount(${assertion.expected});`;
    case 'value':
      return `  await expect(page.locator('${assertion.target}')).toHaveValue('${assertion.expected}');`;
    case 'network':
      return `  // network assertion: ${assertion.description}`;
    default:
      return `  // assertion: ${assertion.description}`;
  }
}

export function generatePlaywrightTest(testCase: TestCase, baseUrl: string): string {
  const stepLines = testCase.steps.map(formatStep);
  const assertionLines = testCase.assertions.map(formatAssertion);

  const authSetup = testCase.requiresAuth
    ? `
  // This test requires authentication
  // Ensure you are logged in before running this test
  // Or use storageState in playwright.config.ts`
    : '';

  return `import { test, expect } from '@playwright/test';

test('${testCase.name}', async ({ page }) => {${authSetup}
  // ${testCase.description}

${stepLines.join('\n')}

  // Assertions
${assertionLines.join('\n')}
});
`;
}

export function generatePlaywrightTestWithLLM(
  testCase: TestCase,
  baseUrl: string,
  llm: LLMProvider
): Promise<string> {
  const tags = (testCase.tags ?? []).map(t => `@${t}`).join(' ');
  const testTitle = tags ? `${testCase.name} ${tags}` : testCase.name;

  const prompt = `Generate a complete Playwright test for this test case.

Base URL: ${baseUrl}
Test Name: ${testTitle}
Description: ${testCase.description}
Requires Auth: ${testCase.requiresAuth}
Tags: ${(testCase.tags ?? []).join(', ')}

Steps:
${testCase.steps.map(s => `- ${s.action}: ${s.description}${s.selector ? ` [${s.selector}]` : ''}${s.value ? ` = "${s.value}"` : ''}`).join('\n')}

Assertions:
${testCase.assertions.map(a => `- ${a.type}: ${a.description}`).join('\n')}

Rules:
1. Use Playwright best practices
2. Use getByRole(), getByText(), getByLabel() when possible
3. Add meaningful comments
4. Handle async/await properly
5. Include proper error handling expectations
6. Use page.waitForLoadState() after navigation-triggering actions
7. The test must be self-contained and runnable
8. The test title MUST include the tags as-is: test('${testTitle}', ...)
   Playwright uses --grep to filter by tags so keep them in the title

Generate ONLY the TypeScript test file content, no explanations.`;

  return llm.generateText(prompt, {
    system: 'You are a Playwright test engineer. Generate clean, complete, runnable test files.',
    maxTokens: 1500,
  });
}

export function generatePlaywrightConfig(baseUrl: string, outputDir: string): string {
  return `import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: '${outputDir}',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: [['html', { open: 'never' }], ['list']],
  use: {
    baseURL: '${baseUrl}',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
});
`;
}
