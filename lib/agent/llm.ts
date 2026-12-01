// Which model (if any) extracts seller answers: Claude when ANTHROPIC_API_KEY is set, otherwise the
// free Gemini tier when GEMINI_API_KEY is set, otherwise the deterministic rules alone.
import type { QualAnswers } from '../types';
import { claudeEnabled, extractClaude } from './claude';
import { extractGemini, geminiEnabled } from './gemini';

export type Extractor = 'claude' | 'gemini' | 'rules';

export function llmProvider(): Extractor {
  return claudeEnabled() ? 'claude' : geminiEnabled() ? 'gemini' : 'rules';
}

export async function extractLLM(args: { question: string; message: string; address: string; history: string }): Promise<{ answers: Partial<QualAnswers>; by: Extractor } | null> {
  if (claudeEnabled()) {
    const a = await extractClaude(args);
    if (a) return { answers: a, by: 'claude' };
  }
  if (geminiEnabled()) {
    const a = await extractGemini(args);
    if (a) return { answers: a, by: 'gemini' };
  }
  return null;
}
