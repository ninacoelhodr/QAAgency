import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import { execSync } from 'child_process';
import { existsSync } from 'fs';
import type { BrowserConfig } from '../types/config.js';
import { NetworkInterceptor } from './network.js';
import { captureSnapshot, type PageSnapshot } from './snapshot.js';

function ensureChromiumInstalled(onProgress?: (msg: string) => void): void {
  // Playwright exposes the expected executable path via chromium.executablePath()
  // but that requires a launch — easier to catch the error and install on first failure.
  // We use a known env var Playwright sets after install as a fast pre-check.
  try {
    const execPath = chromium.executablePath();
    if (!existsSync(execPath)) {
      throw new Error('not found');
    }
  } catch {
    const log = onProgress ?? console.log;
    log('Chromium not found. Installing Playwright browsers (one-time setup)...');
    try {
      execSync('npx playwright install chromium --with-deps', { stdio: 'inherit' });
      log('Chromium installed successfully.');
    } catch {
      throw new Error(
        'Failed to install Chromium automatically.\nPlease run: npx playwright install chromium'
      );
    }
  }
}

export class BrowserController {
  private browser: Browser | null = null;
  private context: BrowserContext | null = null;
  private page: Page | null = null;
  readonly network = new NetworkInterceptor();

  async launch(config: BrowserConfig, onProgress?: (msg: string) => void): Promise<void> {
    ensureChromiumInstalled(onProgress);

    this.browser = await chromium.launch({
      headless: config.headless,
      args: ['--no-sandbox', '--disable-setuid-sandbox'],
    });

    this.context = await this.browser.newContext({
      viewport: config.viewport ?? { width: 1280, height: 720 },
      userAgent:
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    });

    this.page = await this.context.newPage();
    this.network.attach(this.page);
  }

  getPage(): Page {
    if (!this.page) throw new Error('Browser not launched. Call launch() first.');
    return this.page;
  }

  async navigate(url: string, timeout?: number): Promise<void> {
    const page = this.getPage();
    await page.goto(url, {
      waitUntil: 'networkidle',
      timeout: timeout ?? 30000,
    });
  }

  async snapshot(): Promise<PageSnapshot> {
    return captureSnapshot(this.getPage());
  }

  async click(selector: string, options?: { timeout?: number }): Promise<void> {
    const page = this.getPage();
    await page.waitForSelector(selector, { timeout: options?.timeout ?? 10000 });
    await page.click(selector);
    await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
  }

  async fill(selector: string, value: string): Promise<void> {
    const page = this.getPage();
    await page.waitForSelector(selector, { timeout: 10000 });
    await page.fill(selector, value);
  }

  async selectOption(selector: string, value: string): Promise<void> {
    const page = this.getPage();
    await page.selectOption(selector, value);
  }

  async pressKey(key: string): Promise<void> {
    await this.getPage().keyboard.press(key);
    await this.getPage().waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
  }

  async waitForNavigation(timeout = 10000): Promise<void> {
    await this.getPage()
      .waitForLoadState('networkidle', { timeout })
      .catch(() => {});
  }

  async getText(selector: string): Promise<string | null> {
    const page = this.getPage();
    const el = await page.$(selector);
    if (!el) return null;
    return el.textContent();
  }

  async isVisible(selector: string): Promise<boolean> {
    const page = this.getPage();
    const el = await page.$(selector);
    if (!el) return false;
    return el.isVisible();
  }

  async evaluate<T>(fn: () => T): Promise<T> {
    return this.getPage().evaluate(fn);
  }

  async close(): Promise<void> {
    await this.context?.close();
    await this.browser?.close();
    this.page = null;
    this.context = null;
    this.browser = null;
  }

  async trySelector(selector: string): Promise<boolean> {
    try {
      const page = this.getPage();
      const el = await page.$(selector);
      return el !== null && (await el.isVisible());
    } catch {
      return false;
    }
  }

  url(): string {
    return this.getPage().url();
  }
}
