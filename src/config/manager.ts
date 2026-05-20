import { join } from 'path';
import { homedir } from 'os';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'fs';
import type { QAAgencyConfig } from '../types/config.js';
import type { LLMProvider } from '../types/config.js';
import { DEFAULT_CONFIG } from '../types/config.js';

const GLOBAL_CONFIG_DIR = join(homedir(), '.qa-agency');
const GLOBAL_CONFIG_FILE = join(GLOBAL_CONFIG_DIR, 'config.json');
const LOCAL_CONFIG_FILE = '.qa-agency.json';

function readGlobalRaw(): Record<string, unknown> {
  try {
    if (existsSync(GLOBAL_CONFIG_FILE)) {
      return JSON.parse(readFileSync(GLOBAL_CONFIG_FILE, 'utf-8')) as Record<string, unknown>;
    }
  } catch {
    // ignore
  }
  return {};
}

export function loadConfig(): QAAgencyConfig {
  let config: QAAgencyConfig = JSON.parse(JSON.stringify(DEFAULT_CONFIG)) as QAAgencyConfig;

  if (existsSync(GLOBAL_CONFIG_FILE)) {
    try {
      const global = JSON.parse(readFileSync(GLOBAL_CONFIG_FILE, 'utf-8')) as unknown;
      config = deepMerge(config, global as Partial<QAAgencyConfig>);
    } catch {
      // ignore bad global config
    }
  }

  if (existsSync(LOCAL_CONFIG_FILE)) {
    try {
      const local = JSON.parse(readFileSync(LOCAL_CONFIG_FILE, 'utf-8')) as unknown;
      config = deepMerge(config, local as Partial<QAAgencyConfig>);
    } catch {
      // ignore bad local config
    }
  }

  // Resolve apiKey from per-provider map (takes priority over flat apiKey)
  const perProviderKey = config.llm.apiKeys?.[config.llm.provider];
  if (perProviderKey) {
    config.llm.apiKey = perProviderKey;
  }

  // Override with env vars
  const envKeys: Partial<Record<LLMProvider, string | undefined>> = {
    openai:    process.env.OPENAI_API_KEY,
    anthropic: process.env.ANTHROPIC_API_KEY,
    deepseek:  process.env.DEEPSEEK_API_KEY,
    google:    process.env.GOOGLE_GENERATIVE_AI_API_KEY,
  };
  const envKey = envKeys[config.llm.provider];
  if (envKey) config.llm.apiKey = envKey;

  return config;
}

export function saveGlobalConfig(config: Partial<QAAgencyConfig>): void {
  mkdirSync(GLOBAL_CONFIG_DIR, { recursive: true });
  const current = existsSync(GLOBAL_CONFIG_FILE)
    ? (JSON.parse(readFileSync(GLOBAL_CONFIG_FILE, 'utf-8')) as QAAgencyConfig)
    : (JSON.parse(JSON.stringify(DEFAULT_CONFIG)) as QAAgencyConfig);
  const merged = deepMerge(current, config);
  writeFileSync(GLOBAL_CONFIG_FILE, JSON.stringify(merged, null, 2), 'utf-8');
}

export function saveLocalConfig(config: Partial<QAAgencyConfig>): void {
  const current = existsSync(LOCAL_CONFIG_FILE)
    ? (JSON.parse(readFileSync(LOCAL_CONFIG_FILE, 'utf-8')) as QAAgencyConfig)
    : (JSON.parse(JSON.stringify(DEFAULT_CONFIG)) as QAAgencyConfig);
  const merged = deepMerge(current, config);
  writeFileSync(LOCAL_CONFIG_FILE, JSON.stringify(merged, null, 2), 'utf-8');
}

export function setConfigKey(key: string, value: string): void {
  mkdirSync(GLOBAL_CONFIG_DIR, { recursive: true });
  const current = readGlobalRaw();

  const keys = key.split('.');
  let obj: Record<string, unknown> = current;
  for (let i = 0; i < keys.length - 1; i++) {
    const k = keys[i];
    if (typeof obj[k] !== 'object' || obj[k] === null) {
      obj[k] = {};
    }
    obj = obj[k] as Record<string, unknown>;
  }
  obj[keys[keys.length - 1]] = value;

  writeFileSync(GLOBAL_CONFIG_FILE, JSON.stringify(current, null, 2), 'utf-8');
}

/**
 * Save an API key for a specific provider into the per-provider map.
 * Also updates the flat apiKey field so existing code works.
 */
export function saveApiKeyForProvider(provider: LLMProvider, apiKey: string): void {
  mkdirSync(GLOBAL_CONFIG_DIR, { recursive: true });
  const current = readGlobalRaw();

  const llm = (current.llm ?? {}) as Record<string, unknown>;
  const apiKeys = (llm.apiKeys ?? {}) as Record<string, string>;

  apiKeys[provider] = apiKey;
  llm.apiKeys = apiKeys;
  llm.apiKey = apiKey; // keep flat field in sync for current provider
  current.llm = llm;

  writeFileSync(GLOBAL_CONFIG_FILE, JSON.stringify(current, null, 2), 'utf-8');
}

/**
 * Returns the stored API key for a specific provider from the per-provider map.
 * Never returns a key that belongs to a different provider.
 */
export function getStoredApiKey(provider: LLMProvider): string | null {
  const raw = readGlobalRaw();
  const llm = raw.llm as Record<string, unknown> | undefined;
  if (!llm) return null;

  // Only look in the per-provider map — never fall back to the flat key,
  // since that key belongs to whichever provider was last active.
  const apiKeys = llm.apiKeys as Record<string, string> | undefined;
  const key = apiKeys?.[provider];
  return key && key.length > 0 ? key : null;
}

export function getGlobalConfigDir(): string {
  return GLOBAL_CONFIG_DIR;
}

function deepMerge(base: QAAgencyConfig, override: Partial<QAAgencyConfig>): QAAgencyConfig {
  const result = JSON.parse(JSON.stringify(base)) as unknown as Record<string, unknown>;
  const overrideObj = override as unknown as Record<string, unknown>;
  const baseObj = base as unknown as Record<string, unknown>;

  for (const key of Object.keys(overrideObj)) {
    const ov = overrideObj[key];
    const bv = baseObj[key];
    if (ov !== undefined) {
      if (typeof ov === 'object' && ov !== null && !Array.isArray(ov) &&
          typeof bv === 'object' && bv !== null) {
        result[key] = { ...(bv as Record<string, unknown>), ...(ov as Record<string, unknown>) };
      } else {
        result[key] = ov;
      }
    }
  }
  return result as unknown as QAAgencyConfig;
}
