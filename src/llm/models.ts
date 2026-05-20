import type { LLMProvider } from '../types/config.js';

export interface ModelOption {
  name: string;
  value: string;
  provider: LLMProvider;
  description: string;
}

export const MODELS: ModelOption[] = [
  // OpenAI — https://platform.openai.com/docs/models
  { provider: 'openai', value: 'gpt-5.5',              name: 'GPT-5.5',              description: 'Flagship — best reasoning & coding ($5/1M in)' },
  { provider: 'openai', value: 'gpt-5.4',              name: 'GPT-5.4',              description: 'Affordable flagship ($2.50/1M in)' },
  { provider: 'openai', value: 'gpt-5.4-mini',         name: 'GPT-5.4 Mini',         description: 'Best cost-benefit for agents ($0.75/1M in) ★ recommended' },
  // Anthropic — https://docs.anthropic.com/en/docs/about-claude/models/all-models
  { provider: 'anthropic', value: 'claude-opus-4-7',            name: 'Claude Opus 4.7',      description: 'Most capable — complex reasoning, 1M ctx' },
  { provider: 'anthropic', value: 'claude-sonnet-4-6',          name: 'Claude Sonnet 4.6',    description: 'Best speed + intelligence balance ★ recommended' },
  { provider: 'anthropic', value: 'claude-haiku-4-5',           name: 'Claude Haiku 4.5',     description: 'Fastest, near-frontier intelligence' },
  { provider: 'anthropic', value: 'claude-3-5-sonnet-20241022', name: 'Claude 3.5 Sonnet',    description: 'Previous gen Sonnet, very reliable' },
  { provider: 'anthropic', value: 'claude-3-5-haiku-20241022',  name: 'Claude 3.5 Haiku',     description: 'Previous gen Haiku, fastest' },
  // Google — https://ai.google.dev/gemini-api/docs/models
  { provider: 'google', value: 'gemini-2.5-pro',        name: 'Gemini 2.5 Pro',       description: 'Most capable Gemini, best reasoning' },
  { provider: 'google', value: 'gemini-2.5-flash',      name: 'Gemini 2.5 Flash',     description: 'Fast + smart, great value ★ recommended' },
  { provider: 'google', value: 'gemini-2.0-flash',      name: 'Gemini 2.0 Flash',     description: 'Previous gen Flash, very reliable' },
  { provider: 'google', value: 'gemini-1.5-pro',        name: 'Gemini 1.5 Pro',       description: 'Long context (2M tokens)' },
  // DeepSeek
  { provider: 'deepseek', value: 'deepseek-chat',       name: 'DeepSeek Chat (V3)',    description: 'Powerful and very affordable' },
  { provider: 'deepseek', value: 'deepseek-reasoner',   name: 'DeepSeek Reasoner (R1)', description: 'Reasoning model, great for complex tasks' },
];

export const PROVIDER_LABELS: Record<LLMProvider, string> = {
  openai:    'OpenAI',
  anthropic: 'Anthropic',
  deepseek:  'DeepSeek',
  google:    'Google (Gemini)',
};

export function getDefaultModel(provider: LLMProvider): string {
  const defaults: Record<LLMProvider, string> = {
    openai:    'gpt-5.4-mini',
    anthropic: 'claude-sonnet-4-6',
    deepseek:  'deepseek-chat',
    google:    'gemini-2.5-flash',
  };
  return defaults[provider];
}

export function modelsForProvider(provider: LLMProvider): ModelOption[] {
  return MODELS.filter(m => m.provider === provider);
}
