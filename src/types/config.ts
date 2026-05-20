export type LLMProvider = 'openai' | 'anthropic' | 'deepseek' | 'google';

export interface LLMConfig {
  provider: LLMProvider;
  model: string;
  apiKey: string;
  // Per-provider stored keys (apiKey is resolved from this map at load time)
  apiKeys?: Partial<Record<LLMProvider, string>>;
}

export interface BrowserConfig {
  headless: boolean;
  timeout: number;
  viewport?: { width: number; height: number };
}

export interface OutputConfig {
  directory: string;
  format: 'playwright';
}

export interface FeaturesConfig {
  accessibility: boolean;
  performance: boolean;
}

export interface QAAgencyConfig {
  llm: LLMConfig;
  browser: BrowserConfig;
  output: OutputConfig;
  features: FeaturesConfig;
}

export const DEFAULT_CONFIG: QAAgencyConfig = {
  llm: {
    provider: 'openai',
    model: 'gpt-4o',
    apiKey: '',
  },
  browser: {
    headless: true,
    timeout: 30000,
    viewport: { width: 1280, height: 720 },
  },
  output: {
    directory: './tests',
    format: 'playwright',
  },
  features: {
    accessibility: false,
    performance: false,
  },
};
