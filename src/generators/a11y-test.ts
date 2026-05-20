import type { SiteContext } from '../types/site-context.js';

export function generateA11yTest(siteContext: SiteContext): string {
  const pages = siteContext.pages
    .slice(0, 6)
    .map(p => `    { path: '${p.path}', name: '${p.type}' }`)
    .join(',\n');

  return `import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const PAGES_TO_TEST = [
${pages || `    { path: '/', name: 'home' }`}
];

for (const { path, name } of PAGES_TO_TEST) {
  test(\`Accessibility - \${name} page (\${path})\`, async ({ page }) => {
    await page.goto(path);
    await page.waitForLoadState('networkidle');

    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();

    // Log violations for debugging
    if (results.violations.length > 0) {
      console.log(\`Violations on \${path}:\`);
      results.violations.forEach(v => {
        console.log(\`  [\${v.impact}] \${v.id}: \${v.description}\`);
        v.nodes.forEach(n => console.log(\`    Node: \${n.target.join(', ')}\`));
      });
    }

    expect(results.violations).toHaveLength(0);
  });
}

test('No critical accessibility violations on homepage', async ({ page }) => {
  await page.goto('/');

  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a'])
    .exclude('.cookie-banner') // Exclude common false positives
    .analyze();

  const critical = results.violations.filter(v => v.impact === 'critical');
  expect(critical).toHaveLength(0);
});
`;
}
