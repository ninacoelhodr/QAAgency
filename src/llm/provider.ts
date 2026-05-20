import { createOpenAI } from '@ai-sdk/openai';
import { createAnthropic } from '@ai-sdk/anthropic';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { generateText as aiGenerateText, generateObject as aiGenerateObject } from 'ai';
import { z } from 'zod';
import type { LLMConfig } from '../types/config.js';

export interface GenerateOptions {
  maxTokens?: number;
  temperature?: number;
  system?: string;
}

export interface LLMProvider {
  generateText(prompt: string, options?: GenerateOptions): Promise<string>;
  generateObject<T>(
    prompt: string,
    schema: z.ZodSchema<T>,
    options?: GenerateOptions
  ): Promise<T>;
}

function resolveApiKey(raw: string): string {
  if (raw.startsWith('env:')) {
    return process.env[raw.slice(4)] ?? '';
  }
  return raw;
}

/**
 * Extracts the first valid JSON object or array from a string.
 * Handles markdown code blocks and raw JSON.
 */
function extractJSON(text: string): unknown {
  // Strip markdown code fences
  const stripped = text
    .replace(/```json\s*/gi, '')
    .replace(/```\s*/g, '')
    .trim();

  // Try the whole string first
  try {
    return JSON.parse(stripped);
  } catch {
    // Find the first { or [ and try to parse from there
    const start = Math.min(
      stripped.indexOf('{') === -1 ? Infinity : stripped.indexOf('{'),
      stripped.indexOf('[') === -1 ? Infinity : stripped.indexOf('[')
    );
    if (start === Infinity) throw new Error('No JSON found in response');

    const slice = stripped.slice(start);

    // Try progressively shorter slices to find valid JSON
    // (handles trailing text after the JSON object)
    let end = slice.length;
    while (end > 0) {
      try {
        return JSON.parse(slice.slice(0, end));
      } catch {
        end--;
        // Jump to last } or ] to speed things up
        const lastClose = Math.max(slice.lastIndexOf('}', end), slice.lastIndexOf(']', end));
        if (lastClose > 0 && lastClose < end) {
          end = lastClose + 1;
        } else {
          end--;
        }
      }
    }
    throw new Error('Could not parse JSON from response');
  }
}

/**
 * Fallback generateObject using generateText + manual JSON parsing.
 * Used when the provider doesn't support native structured output.
 */
async function generateObjectFallback<T>(
  textFn: (prompt: string, opts: GenerateOptions) => Promise<string>,
  prompt: string,
  schema: z.ZodSchema<T>,
  options: GenerateOptions = {}
): Promise<T> {
  const jsonPrompt = `${prompt}

IMPORTANT: Respond with ONLY a valid JSON object that matches this schema. No markdown, no explanation, no code fences — raw JSON only.`;

  const text = await textFn(jsonPrompt, {
    ...options,
    maxTokens: options.maxTokens ?? 4096,
  });

  const raw = extractJSON(text);
  const result = schema.safeParse(raw);

  if (result.success) {
    return result.data;
  }

  // If strict parse fails, try a second pass asking the LLM to fix it
  const fixPrompt = `The JSON you returned had validation errors:
${result.error.issues.map(i => `- ${i.path.join('.')}: ${i.message}`).join('\n')}

Original response:
${text.slice(0, 500)}

Return a corrected JSON object only. No explanation.`;

  const fixed = await textFn(fixPrompt, { maxTokens: options.maxTokens ?? 4096 });
  const fixedRaw = extractJSON(fixed);
  return schema.parse(fixedRaw);
}

function makeProvider(
  generateTextFn: (prompt: string, opts: GenerateOptions) => Promise<string>,
  generateObjectNative: <T>(
    prompt: string,
    schema: z.ZodSchema<T>,
    opts: GenerateOptions
  ) => Promise<T>,
  supportsStructuredOutput: boolean
): LLMProvider {
  return {
    generateText: generateTextFn,
    async generateObject<T>(prompt: string, schema: z.ZodSchema<T>, options: GenerateOptions = {}) {
      if (supportsStructuredOutput) {
        try {
          return await generateObjectNative(prompt, schema, options);
        } catch {
          // Native structured output failed — fall back to text + parse
          return generateObjectFallback(generateTextFn, prompt, schema, options);
        }
      }
      return generateObjectFallback(generateTextFn, prompt, schema, options);
    },
  };
}

export function createLLMProvider(config: LLMConfig): LLMProvider {
  const apiKey = resolveApiKey(config.apiKey);

  if (config.provider === 'openai') {
    const openai = createOpenAI({ apiKey });
    const model = openai(config.model);

    const generateTextFn = async (prompt: string, options: GenerateOptions = {}) => {
      const { text } = await aiGenerateText({
        model,
        prompt,
        system: options.system,
        maxTokens: options.maxTokens ?? 4096,
        temperature: options.temperature ?? 0.2,
      });
      return text;
    };

    const generateObjectNative = async <T>(prompt: string, schema: z.ZodSchema<T>, options: GenerateOptions = {}) => {
      const { object } = await aiGenerateObject({
        model,
        prompt,
        system: options.system,
        schema,
        maxTokens: options.maxTokens ?? 4096,
        temperature: options.temperature ?? 0.2,
      });
      return object;
    };

    return makeProvider(generateTextFn, generateObjectNative, true);
  }

  if (config.provider === 'anthropic') {
    const anthropic = createAnthropic({ apiKey });
    const model = anthropic(config.model);

    const generateTextFn = async (prompt: string, options: GenerateOptions = {}) => {
      const { text } = await aiGenerateText({
        model,
        prompt,
        system: options.system,
        maxTokens: options.maxTokens ?? 4096,
        temperature: options.temperature ?? 0.2,
      });
      return text;
    };

    const generateObjectNative = async <T>(prompt: string, schema: z.ZodSchema<T>, options: GenerateOptions = {}) => {
      const { object } = await aiGenerateObject({
        model,
        prompt,
        system: options.system,
        schema,
        maxTokens: options.maxTokens ?? 4096,
        temperature: options.temperature ?? 0.2,
      });
      return object;
    };

    return makeProvider(generateTextFn, generateObjectNative, true);
  }

  if (config.provider === 'google') {
    // Use OpenAI-compatible endpoint for Gemini to avoid SDK version conflicts
    const googleCompat = createOpenAI({
      apiKey,
      baseURL: `https://generativelanguage.googleapis.com/v1beta/openai`,
    });
    const model = googleCompat(config.model);

    const generateTextFn = async (prompt: string, options: GenerateOptions = {}) => {
      const { text } = await aiGenerateText({
        model,
        prompt,
        system: options.system,
        maxTokens: options.maxTokens ?? 4096,
        temperature: options.temperature ?? 0.2,
      });
      return text;
    };

    const generateObjectNative = async <T>(prompt: string, schema: z.ZodSchema<T>, options: GenerateOptions = {}) => {
      const { object } = await aiGenerateObject({
        model,
        prompt,
        system: options.system,
        schema,
        maxTokens: options.maxTokens ?? 4096,
        temperature: options.temperature ?? 0.2,
      });
      return object;
    };

    return makeProvider(generateTextFn, generateObjectNative, true);
  }

  if (config.provider === 'deepseek') {
    // DeepSeek is OpenAI-compatible but structured output support is unreliable
    // — always use the text+parse fallback
    const deepseek = createOpenAI({
      apiKey,
      baseURL: 'https://api.deepseek.com/v1',
    });
    const model = deepseek(config.model);

    const generateTextFn = async (prompt: string, options: GenerateOptions = {}) => {
      const { text } = await aiGenerateText({
        model,
        prompt,
        system: options.system,
        maxTokens: options.maxTokens ?? 4096,
        temperature: options.temperature ?? 0.2,
      });
      return text;
    };

    // DeepSeek: skip native generateObject entirely
    return makeProvider(generateTextFn, generateTextFn as never, false);
  }

  throw new Error(`Unsupported LLM provider: ${config.provider}`);
}
