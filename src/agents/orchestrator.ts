import { mkdirSync, writeFileSync, existsSync } from 'fs';
import { join } from 'path';
import { execSync } from 'child_process';
import chalk from 'chalk';
import type { QAAgencyConfig } from '../types/config.js';
import type { LLMProvider } from '../llm/provider.js';
import type { MemoryManager } from '../memory/manager.js';
import { BrowserController } from '../browser/controller.js';
import { ExplorerAgent } from './explorer.js';
import { AuthAgent, type Credentials } from './auth.js';
import { PlannerAgent } from './planner.js';
import {
  generatePlaywrightTestWithLLM,
  generatePlaywrightConfig,
} from '../generators/playwright.js';
import { generateApiTestWithLLM, generateApiTestSuite } from '../generators/api-test.js';
import { generateA11yTest } from '../generators/a11y-test.js';
import { generatePerfTest } from '../generators/perf-test.js';
import { confirmPlan } from '../cli/prompts.js';
import type { TestCase, APITestCase } from '../types/test-plan.js';
import type { SiteContext } from '../types/site-context.js';

export interface OrchestratorConfig {
  config: QAAgencyConfig;
  llm: LLMProvider;
  memory: MemoryManager;
}

export interface RunOptions {
  url: string;
  credentials?: { username: string; password?: string };
  dryRun?: boolean;
  onProgress?: (msg: string) => void;
  onPause?: () => void;
  onResume?: (msg: string) => void;
}

export class Orchestrator {
  private config: QAAgencyConfig;
  private llm: LLMProvider;
  private memory: MemoryManager;
  private browser: BrowserController;

  constructor({ config, llm, memory }: OrchestratorConfig) {
    this.config = config;
    this.llm = llm;
    this.memory = memory;
    this.browser = new BrowserController();
  }

  async run(options: RunOptions): Promise<void> {
    const { url, credentials, dryRun, onProgress, onPause, onResume } = options;
    const log = onProgress ?? ((m: string) => console.log(m));
    const pause = onPause ?? (() => {});
    const resume = onResume ?? ((m: string) => console.log(m));
    const agentCtx = {
      llm: this.llm,
      memory: this.memory,
      browser: this.browser,
      onProgress: log,
      onPause: pause,
      onResume: resume,
    };

    try {
      // Phase 1: Launch browser
      log('Launching browser...');
      await this.browser.launch(this.config.browser, log);

      // Phase 2: Auth detection
      const authAgent = new AuthAgent(agentCtx);
      await this.browser.navigate(url);
      const needsAuth = await authAgent.detectLoginPage();

      if (needsAuth) {
        log('Authentication required...');
        const creds: Credentials | undefined = credentials
          ? { username: credentials.username, password: credentials.password }
          : undefined;
        const ok = await authAgent.detectAndLogin(creds);
        if (!ok) {
          log(chalk.yellow('Proceeding without authentication.'));
        }
      }

      // Phase 3: Site exploration
      log('Exploring site...');
      const explorerAgent = new ExplorerAgent(agentCtx);
      const siteContext: SiteContext = await explorerAgent.explore(url);

      log(`\nSite type: ${chalk.bold(siteContext.siteAnalysis.type)}`);
      log(`Purpose: ${siteContext.siteAnalysis.purpose}`);
      log(`Pages found: ${siteContext.pages.length}`);
      log(`APIs found: ${siteContext.apis.length}`);

      // Phase 4: Generate test plan
      log('\nGenerating test plan...');
      const plannerAgent = new PlannerAgent(agentCtx);
      const testPlan = await plannerAgent.generatePlan(siteContext);

      const planDisplay = plannerAgent.formatPlanForDisplay(testPlan);

      // Always stop spinner before printing plan
      pause();
      // Small delay so spinner fully clears before we print
      await new Promise(r => setTimeout(r, 80));

      if (dryRun) {
        console.log(planDisplay);
        console.log(chalk.yellow('\nDry run mode: no files were generated.'));
        return;
      }

      // Phase 5: Confirm with user
      const confirmed = await confirmPlan(planDisplay);
      if (!confirmed) {
        console.log(chalk.yellow('Test generation cancelled.'));
        return;
      }

      // Phase 6: Generate test files
      resume('Generating test files...');
      log('\nGenerating test files...');
      const outputDir = this.config.output.directory;
      const baseUrl = new URL(url).origin;

      // Generate smoke tests (critical flows) + regression tests
      const allE2eTests = [
        ...testPlan.criticalFlows.map(t => ({ ...t, tags: [...(t.tags ?? []), 'smoke'] })),
        ...testPlan.regressionTests.map(t => ({ ...t, tags: [...(t.tags ?? []), 'regression'] })),
      ];
      await this.generateTestFiles(allE2eTests, testPlan.apiTests, siteContext, baseUrl, outputDir, log);

      // Phase 7: Optional tests
      if (this.config.features.accessibility) {
        log('Generating accessibility tests...');
        const a11yContent = generateA11yTest(siteContext);
        this.writeFile(join(outputDir, 'a11y', 'accessibility.spec.ts'), a11yContent);
        log(chalk.green('  ✓ a11y/accessibility.spec.ts'));
      }

      if (this.config.features.performance) {
        log('Generating performance tests...');
        const perfContent = generatePerfTest(siteContext);
        this.writeFile(join(outputDir, 'perf', 'performance.spec.ts'), perfContent);
        log(chalk.green('  ✓ perf/performance.spec.ts'));
      }

      // Phase 8: Write playwright config
      const configContent = generatePlaywrightConfig(baseUrl, outputDir);
      this.writeFile('playwright.config.ts', configContent);
      log(chalk.green('  ✓ playwright.config.ts'));

      // Phase 9: Write project package.json if it doesn't exist yet
      this.writeProjectPackageJson(outputDir, log);

      // Phase 10: Write report
      this.writeReport(testPlan, siteContext, outputDir);

      // Phase 11: Install dependencies
      log('  Installing test dependencies...');
      try {
        execSync('npm install', { cwd: process.cwd(), stdio: 'ignore' });
        execSync('npx playwright install chromium --with-deps', { cwd: process.cwd(), stdio: 'ignore' });
        log(chalk.green('  ✓ npm install complete'));
      } catch {
        log(chalk.yellow('  ⚠ npm install failed — run it manually'));
      }

      // Summary
      console.log(chalk.bold('\n─── Generation Complete ───'));
      console.log(chalk.green(`✓ Output directory: ${outputDir}`));
      console.log(`  ${testPlan.criticalFlows.length + testPlan.regressionTests.length} E2E test files`);
      console.log(`  ${testPlan.apiTests.length} API test files`);
      if (this.config.features.accessibility) console.log('  1 accessibility test file');
      if (this.config.features.performance) console.log('  1 performance test file');
      console.log('\nRun all tests:');
      console.log(chalk.bold('  npx playwright test'));
      console.log('\nRun only smoke tests:');
      console.log(chalk.bold('  npx playwright test --grep smoke'));
      console.log('\nRun only API tests:');
      console.log(chalk.bold('  npx playwright test tests/api/'));
    } finally {
      await this.browser.close();
    }
  }

  private async generateTestFiles(
    e2eTests: TestCase[],
    apiTests: APITestCase[],
    siteContext: SiteContext,
    baseUrl: string,
    outputDir: string,
    log: (m: string) => void
  ): Promise<void> {
    // E2E tests
    const allE2e = e2eTests;

    for (const testCase of allE2e) {
      log(`  Generating: ${testCase.name}...`);
      const content = await generatePlaywrightTestWithLLM(testCase, baseUrl, this.llm);
      const fileName = testCase.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
      this.writeFile(join(outputDir, 'e2e', `${fileName}.spec.ts`), content);
      log(chalk.green(`  ✓ e2e/${fileName}.spec.ts`));
    }

    // API tests (batch into one file, or individual files for LLM-generated)
    if (apiTests.length > 0) {
      if (apiTests.length <= 3) {
        for (const tc of apiTests) {
          const content = await generateApiTestWithLLM(tc, baseUrl, this.llm);
          const fileName = tc.endpoint.replace(/\//g, '-').replace(/^-/, '');
          this.writeFile(join(outputDir, 'api', `${fileName}.api.spec.ts`), content);
          log(chalk.green(`  ✓ api/${fileName}.api.spec.ts`));
        }
      } else {
        const content = generateApiTestSuite(apiTests, baseUrl);
        this.writeFile(join(outputDir, 'api', 'api.spec.ts'), content);
        log(chalk.green('  ✓ api/api.spec.ts'));
      }
    }
  }

  private writeFile(filePath: string, content: string): void {
    mkdirSync(join(filePath, '..'), { recursive: true });
    writeFileSync(filePath, content, 'utf-8');
  }

  private writeProjectPackageJson(outputDir: string, log: (m: string) => void): void {
    const pkgPath = join(process.cwd(), 'package.json');
    if (existsSync(pkgPath)) return; // don't overwrite existing package.json

    const pkg = {
      name: 'qa-tests',
      version: '1.0.0',
      description: 'Generated QA test suite',
      scripts: {
        test: 'playwright test',
        'test:smoke': 'playwright test --grep smoke',
        'test:regression': 'playwright test --grep regression',
        'test:api': `playwright test ${outputDir}/api/`,
        'test:a11y': `playwright test ${outputDir}/a11y/`,
        'test:report': 'playwright show-report',
      },
      devDependencies: {
        '@playwright/test': '^1.52.0',
        '@axe-core/playwright': '^4.10.1',
        typescript: '^5.0.0',
      },
    };

    writeFileSync(pkgPath, JSON.stringify(pkg, null, 2), 'utf-8');
    log(chalk.green('  ✓ package.json'));
  }

  private writeReport(
    testPlan: import('../types/test-plan.js').TestPlan,
    siteContext: SiteContext,
    outputDir: string
  ): void {
    const plan = testPlan;
    const lines = [
      `# QA Report — ${siteContext.url}`,
      `Generated: ${new Date().toLocaleString()}`,
      '',
      `## Site Analysis`,
      `- Type: ${siteContext.siteAnalysis.type}`,
      `- Purpose: ${siteContext.siteAnalysis.purpose}`,
      `- Features: ${siteContext.siteAnalysis.features.join(', ')}`,
      `- Authentication: ${siteContext.authentication.authenticated ? 'Tested with auth' : 'No auth tested'}`,
      '',
      `## Test Coverage`,
      `- Estimated coverage: ${plan.estimatedCoverage}%`,
      `- Critical flows: ${plan.criticalFlows.length}`,
      `- Regression tests: ${plan.regressionTests.length}`,
      `- API tests: ${plan.apiTests.length}`,
      '',
      `## Pages Explored`,
      ...siteContext.pages.map(p => `- ${p.path} [${p.type}]`),
      '',
      `## API Endpoints Discovered`,
      ...siteContext.apis.map(a => `- ${a.method} ${a.endpoint}`),
      '',
      `## Test Plan Summary`,
      plan.summary,
    ];
    this.writeFile(join(outputDir, 'test-report.md'), lines.join('\n'));
  }
}
