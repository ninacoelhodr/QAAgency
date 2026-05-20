import type { APITestCase } from '../types/test-plan.js';
import type { LLMProvider } from '../llm/provider.js';

export function generateApiTest(testCase: APITestCase, baseUrl: string): string {
  const bodyStr = testCase.requestBody
    ? JSON.stringify(testCase.requestBody, null, 4)
        .split('\n')
        .map(l => '      ' + l)
        .join('\n')
    : '';

  const schemaAssertions = testCase.expectedSchema
    ? Object.keys(testCase.expectedSchema).map(
        key => `    expect(json).toHaveProperty('${key}');`
      )
    : [];

  return `import { test, expect } from '@playwright/test';

test('${testCase.name}', async ({ request }) => {
  // ${testCase.description}
  const response = await request.${testCase.method.toLowerCase()}(\`\${process.env.BASE_URL ?? '${baseUrl}'}${testCase.endpoint}\`${
    bodyStr
      ? `, {
    data: ${bodyStr}
  }`
      : ''
  });

  expect(response.status()).toBe(${testCase.expectedStatus});
${
  schemaAssertions.length > 0
    ? `
  const json = await response.json();
${schemaAssertions.join('\n')}`
    : ''
}
});
`;
}

export function generateApiTestWithLLM(
  testCase: APITestCase,
  baseUrl: string,
  llm: LLMProvider
): Promise<string> {
  const prompt = `Generate a complete Playwright API test for this endpoint.

Base URL: ${baseUrl}
Test: ${testCase.name}
Endpoint: ${testCase.method} ${testCase.endpoint}
Description: ${testCase.description}
Expected Status: ${testCase.expectedStatus}
${testCase.requestBody ? `Request Body: ${JSON.stringify(testCase.requestBody, null, 2)}` : ''}
${testCase.expectedSchema ? `Expected Response Schema: ${JSON.stringify(testCase.expectedSchema, null, 2)}` : ''}
Tags: ${testCase.tags.join(', ')}

Rules:
1. Use Playwright's APIRequestContext (request fixture)
2. Assert response status code
3. Assert response body structure if schema provided
4. Add a test for error case (e.g. missing required fields) when appropriate
5. Use process.env.BASE_URL with fallback to the base URL
6. Generate ONLY the TypeScript test file, no explanations

Generate ONLY the TypeScript test file content.`;

  return llm.generateText(prompt, {
    system: 'You are a QA engineer generating API tests with Playwright. Keep tests clean and runnable.',
    maxTokens: 1200,
  });
}

export function generateApiTestSuite(
  testCases: APITestCase[],
  baseUrl: string
): string {
  const tests = testCases.map(tc => {
    const bodyStr = tc.requestBody
      ? `, { data: ${JSON.stringify(tc.requestBody)} }`
      : '';

    return `  test('${tc.name}', async ({ request }) => {
    // ${tc.description}
    const response = await request.${tc.method.toLowerCase()}(\`\${BASE_URL}${tc.endpoint}\`${bodyStr});
    expect(response.status()).toBe(${tc.expectedStatus});
  });`;
  });

  return `import { test, expect } from '@playwright/test';

const BASE_URL = process.env.BASE_URL ?? '${baseUrl}';

test.describe('API Tests', () => {
${tests.join('\n\n')}
});
`;
}
