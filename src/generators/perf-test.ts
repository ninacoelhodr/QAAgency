import type { SiteContext } from '../types/site-context.js';

export function generatePerfTest(siteContext: SiteContext): string {
  const pages = siteContext.pages
    .slice(0, 4)
    .map(p => `  { path: '${p.path}', name: '${p.type}' }`)
    .join(',\n');

  return `import { test, expect } from '@playwright/test';

// Web Vitals thresholds (Google's "Good" thresholds)
const THRESHOLDS = {
  LCP: 2500,  // Largest Contentful Paint (ms)
  FID: 100,   // First Input Delay (ms)
  CLS: 0.1,   // Cumulative Layout Shift
  FCP: 1800,  // First Contentful Paint (ms)
  TTFB: 800,  // Time to First Byte (ms)
};

const PAGES = [
${pages || `  { path: '/', name: 'home' }`}
];

for (const { path, name } of PAGES) {
  test(\`Performance - \${name} (\${path})\`, async ({ page }) => {
    await page.goto(path, { waitUntil: 'networkidle' });

    const metrics = await page.evaluate(() => {
      return new Promise<Record<string, number>>((resolve) => {
        const result: Record<string, number> = {};

        // Navigation Timing
        const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming;
        if (nav) {
          result.TTFB = nav.responseStart - nav.requestStart;
          result.domInteractive = nav.domInteractive;
          result.loadComplete = nav.loadEventEnd - nav.fetchStart;
        }

        // Paint Timing
        const paints = performance.getEntriesByType('paint');
        paints.forEach(p => {
          if (p.name === 'first-contentful-paint') result.FCP = p.startTime;
        });

        // LCP via PerformanceObserver
        new PerformanceObserver((list) => {
          const entries = list.getEntries();
          const lastEntry = entries[entries.length - 1];
          result.LCP = lastEntry.startTime;
          resolve(result);
        }).observe({ entryTypes: ['largest-contentful-paint'] });

        // Fallback timeout
        setTimeout(() => resolve(result), 3000);
      });
    });

    console.log(\`Performance metrics for \${path}:\`, metrics);

    if (metrics.TTFB !== undefined) {
      expect(metrics.TTFB).toBeLessThan(THRESHOLDS.TTFB);
    }
    if (metrics.FCP !== undefined) {
      expect(metrics.FCP).toBeLessThan(THRESHOLDS.FCP);
    }
    if (metrics.LCP !== undefined) {
      expect(metrics.LCP).toBeLessThan(THRESHOLDS.LCP);
    }
  });
}

test('No layout shifts on homepage', async ({ page }) => {
  await page.goto('/');

  const cls = await page.evaluate(() => {
    return new Promise<number>((resolve) => {
      let clsValue = 0;
      new PerformanceObserver((list) => {
        list.getEntries().forEach((entry) => {
          if (!(entry as PerformanceEntry & { hadRecentInput: boolean }).hadRecentInput) {
            clsValue += (entry as PerformanceEntry & { value: number }).value;
          }
        });
      }).observe({ entryTypes: ['layout-shift'] });

      setTimeout(() => resolve(clsValue), 3000);
    });
  });

  console.log(\`CLS: \${cls}\`);
  expect(cls).toBeLessThan(${(0.1).toFixed(1)});
});
`;
}
