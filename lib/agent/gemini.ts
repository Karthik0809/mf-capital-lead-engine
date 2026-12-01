// Optional Gemini extraction (free tier from Google AI Studio). Used when GEMINI_API_KEY is set and no
// Anthropic key is. Same contract as the Claude path: the model only EXTRACTS facts into JSON; replies
// to sellers come from the approved script, and opt-out / escalation are detected by deterministic
// rules before any model runs. Any failure trips a 5-minute breaker and the agent falls back to rules.

import type { QualAnswers } from '../types';
import { SYSTEM, toAnswers } from './claude';

const API = 'https://generativelanguage.googleapis.com/v1beta';
const g = globalThis as unknown as { __geminiDownUntil?: number; __geminiModel?: string; __geminiLast?: { at: string; model: string; ok: boolean; error?: string } };

/** Health check for /api/llm/check: clears the breaker, runs one sample extraction, reports model and error (never the key). */
export async function geminiCheck() {
  g.__geminiDownUntil = 0;
  const r = await extractGemini({ question: 'Do you have a number in mind?', message: "We'd take 150k. We owe about 80k and we're behind.", address: '1 MAIN ST', history: '' });
  return { configured: !!process.env.GEMINI_API_KEY, model: g.__geminiModel ?? process.env.GEMINI_MODEL ?? null, ok: !!r, sample: r, last: g.__geminiLast ?? null };
}

export function geminiEnabled() {
  return !!process.env.GEMINI_API_KEY && !(g.__geminiDownUntil && g.__geminiDownUntil > Date.now());
}

const FIELDS = `Return ONLY a JSON object with exactly these keys (use null when not clearly stated):
isOwner: "yes" | "no" | "partial" | null
reason: string | null (the seller's reason, in their words)
motivationGroup: "condition_burden" | "financial_pressure" | "life_change" | "sale_circumstances" | "unclear" | null
timelineDays: integer | null (days until they want to close)
conditionItems: string[] (e.g. "roof", "hvac", "foundation")
conditionLevel: "none" | "light" | "moderate" | "heavy" | null
occupancy: "owner" | "tenant" | "vacant" | null
askingPrice: integer | null (what they want; NOT what they owe)
askingPriceDeclined: boolean (true if they say "make me an offer" or similar)
hasMortgage: boolean | null
mortgageBehind: boolean | null
mortgageBalance: integer | null
callbackTime: string | null ("HH:MM" 24h, optionally followed by " tomorrow")`;

/** Pick the newest Flash model this key can call (model names change over time), unless GEMINI_MODEL is set. */
async function model(key: string): Promise<string> {
  if (process.env.GEMINI_MODEL) return process.env.GEMINI_MODEL;
  if (g.__geminiModel) return g.__geminiModel;
  try {
    const r = await fetch(`${API}/models?pageSize=200`, { headers: { 'x-goog-api-key': key }, signal: AbortSignal.timeout(8000) });
    const j = (await r.json()) as { models?: { name: string; supportedGenerationMethods?: string[] }[] };
    const ver = (n: string) => Number(n.match(/gemini-(\d+(?:\.\d+)?)/)?.[1] ?? 0);
    const flash = (j.models ?? [])
      .filter((m) => m.supportedGenerationMethods?.includes('generateContent') && /gemini-[\d.]+-flash/.test(m.name) && !/lite|image|tts|live|audio|exp|preview|thinking/.test(m.name))
      .sort((a, b) => ver(b.name) - ver(a.name));
    g.__geminiModel = flash[0]?.name.replace(/^models\//, '') ?? 'gemini-2.5-flash';
  } catch {
    g.__geminiModel = 'gemini-2.5-flash';
  }
  return g.__geminiModel;
}

export async function extractGemini(args: { question: string; message: string; address: string; history: string }): Promise<Partial<QualAnswers> | null> {
  const key = process.env.GEMINI_API_KEY;
  if (!key || !geminiEnabled()) return null;
  try {
    const m = await model(key);
    const res = await fetch(`${API}/models/${m}:generateContent`, {
      method: 'POST',
      headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(15000),
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: `${SYSTEM}\n\n${FIELDS}` }] },
        contents: [{ role: 'user', parts: [{ text: `Property: ${args.address}\nConversation so far:\n${args.history}\n\nQuestion just asked: "${args.question}"\nSeller replied: "${args.message}"` }] }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0 },
      }),
    });
    if (!res.ok) throw new Error(`Gemini ${res.status} (${m}): ${(await res.text()).slice(0, 200)}`);
    const j = (await res.json()) as { candidates?: { finishReason?: string; content?: { parts?: { text?: string; thought?: boolean }[] } }[]; promptFeedback?: { blockReason?: string } };
    // Skip "thought" parts some models return before the answer.
    const text = j.candidates?.[0]?.content?.parts?.filter((p) => !p.thought).map((p) => p.text ?? '').join('') ?? '';
    if (!text) throw new Error(`Gemini returned no text (${m}, finishReason=${j.candidates?.[0]?.finishReason ?? 'none'}, block=${j.promptFeedback?.blockReason ?? 'none'})`);
    const json = text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1);
    const out = toAnswers(JSON.parse(json), args.message);
    g.__geminiLast = { at: new Date().toISOString(), model: m, ok: true };
    return out;
  } catch (e) {
    g.__geminiDownUntil = Date.now() + 5 * 60000;
    g.__geminiLast = { at: new Date().toISOString(), model: g.__geminiModel ?? process.env.GEMINI_MODEL ?? '?', ok: false, error: (e as Error).message.slice(0, 300) };
    console.error('Gemini extraction failed, falling back to rules for 5 min:', (e as Error).message);
    return null;
  }
}
