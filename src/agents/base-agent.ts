import type { LLMProvider } from '../llm/provider.js';
import type { MemoryManager } from '../memory/manager.js';
import type { BrowserController } from '../browser/controller.js';

export interface AgentContext {
  llm: LLMProvider;
  memory: MemoryManager;
  browser: BrowserController;
  onProgress?: (msg: string) => void;
  onPause?: () => void;
  onResume?: (msg: string) => void;
}

export abstract class BaseAgent {
  protected llm: LLMProvider;
  protected memory: MemoryManager;
  protected browser: BrowserController;
  protected onProgress: (msg: string) => void;
  protected pauseSpinner: () => void;
  protected resumeSpinner: (msg: string) => void;

  constructor(ctx: AgentContext) {
    this.llm = ctx.llm;
    this.memory = ctx.memory;
    this.browser = ctx.browser;
    this.onProgress = ctx.onProgress ?? ((m: string) => console.log(m));
    this.pauseSpinner = ctx.onPause ?? (() => {});
    this.resumeSpinner = ctx.onResume ?? ((m: string) => console.log(m));
  }

  protected log(msg: string): void {
    this.onProgress(msg);
  }

  protected async withPrompt<T>(label: string, fn: () => Promise<T>): Promise<T> {
    this.pauseSpinner();
    try {
      return await fn();
    } finally {
      this.resumeSpinner(label);
    }
  }

  protected async recordAction(
    type: string,
    params: {
      selector?: string;
      value?: string;
      result: 'success' | 'failure' | 'unknown';
      observation?: string;
    }
  ): Promise<void> {
    await this.memory.recordAction({ type, ...params });
  }

  protected async safeClick(selector: string, description: string): Promise<boolean> {
    try {
      await this.browser.click(selector);
      await this.recordAction('click', {
        selector,
        result: 'success',
        observation: `Clicked: ${description}`,
      });
      return true;
    } catch (err) {
      await this.recordAction('click', {
        selector,
        result: 'failure',
        observation: `Failed to click ${description}: ${err instanceof Error ? err.message : String(err)}`,
      });
      return false;
    }
  }

  protected async safeFill(selector: string, value: string, description: string): Promise<boolean> {
    try {
      await this.browser.fill(selector, value);
      await this.recordAction('fill', {
        selector,
        value: description.toLowerCase().includes('password') ? '***' : value,
        result: 'success',
        observation: `Filled ${description}`,
      });
      return true;
    } catch (err) {
      await this.recordAction('fill', {
        selector,
        result: 'failure',
        observation: `Failed to fill ${description}: ${err instanceof Error ? err.message : String(err)}`,
      });
      return false;
    }
  }

  protected async safeNavigate(url: string): Promise<boolean> {
    try {
      await this.browser.navigate(url);
      await this.recordAction('navigate', {
        value: url,
        result: 'success',
        observation: `Navigated to ${url}`,
      });
      return true;
    } catch (err) {
      await this.recordAction('navigate', {
        value: url,
        result: 'failure',
        observation: `Failed to navigate to ${url}: ${err instanceof Error ? err.message : String(err)}`,
      });
      return false;
    }
  }

  protected buildContext(task: string): string {
    return this.memory.buildContext(task);
  }
}
