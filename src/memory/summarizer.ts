import type { ActionRecord, SessionMemory, DiscoveredFlow } from './types.js';
import type { LLMProvider as ILLMProvider } from '../llm/provider.js';

interface SummarizationResult {
  newLearnings: string[];
  updatedFlows: DiscoveredFlow[];
  sitePatternUpdates: Record<string, unknown>;
}

export class MemorySummarizer {
  constructor(private llm: ILLMProvider) {}

  async summarize(
    actions: ActionRecord[],
    session: SessionMemory
  ): Promise<SummarizationResult> {
    const actionsText = actions
      .map(
        a =>
          `[${a.result}] ${a.type}${a.selector ? ` on "${a.selector}"` : ''}${
            a.value ? ` with value "${a.value}"` : ''
          }${a.observation ? ` → ${a.observation}` : ''}`
      )
      .join('\n');

    const prompt = `You are analyzing a QA agent's recent actions on a website to extract learnings.

Site: ${session.site.url} (${session.site.type})
Current learnings: ${session.learnings.slice(-5).join('; ') || 'none yet'}

Recent actions:
${actionsText}

Based on these actions, respond in JSON with this exact structure:
{
  "newLearnings": ["string - concise facts about the site behavior, selectors, or patterns"],
  "flowUpdates": [
    {
      "name": "snake_case_flow_name",
      "description": "what this flow does",
      "status": "working|broken|untested",
      "steps": [{"action": "click|fill|navigate|verify", "selector": "...", "value": "...", "observation": "..."}],
      "assertions": ["what should be true after this flow"]
    }
  ],
  "sitePatternUpdates": {
    "usesAjax": true/false,
    "hasInfiniteScroll": true/false,
    "apiBaseUrl": "string or empty"
  }
}

Focus on:
- Selectors that worked (for reuse)
- Patterns you observed (AJAX updates, page reloads, redirects)
- Flows that completed successfully
- Keep learnings concise and factual`;

    try {
      const response = await this.llm.generateText(prompt, { maxTokens: 1000 });
      const json = this.extractJSON(response);

      const rawLearnings = json.newLearnings;
      const rawFlows = json.flowUpdates;
      const rawPatterns = json.sitePatternUpdates;

      const result: SummarizationResult = {
        newLearnings: Array.isArray(rawLearnings) ? (rawLearnings as string[]) : [],
        updatedFlows: Array.isArray(rawFlows)
          ? (rawFlows as Record<string, unknown>[]).map(f => ({
              name: String(f.name ?? ''),
              description: String(f.description ?? ''),
              status: (f.status as DiscoveredFlow['status']) ?? 'untested',
              steps: Array.isArray(f.steps) ? (f.steps as DiscoveredFlow['steps']) : [],
              assertions: Array.isArray(f.assertions) ? (f.assertions as string[]) : [],
              discoveredAt: new Date().toISOString(),
            }))
          : [],
        sitePatternUpdates: (rawPatterns && typeof rawPatterns === 'object')
          ? (rawPatterns as Record<string, unknown>)
          : {},
      };

      return result;
    } catch {
      return { newLearnings: [], updatedFlows: [], sitePatternUpdates: {} };
    }
  }

  private extractJSON(text: string): Record<string, unknown> {
    const match = text.match(/\{[\s\S]*\}/);
    if (!match) return {};
    try {
      return JSON.parse(match[0]) as Record<string, unknown>;
    } catch {
      return {};
    }
  }
}
