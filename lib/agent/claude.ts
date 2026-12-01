// Optional Claude-powered extraction (used when ANTHROPIC_API_KEY is set).
// Claude only extracts structured answers; it never decides compliance outcomes
// (opt-out/escalation are detected deterministically before this runs) and never
// writes free-form replies to sellers: replies come from the approved script.

import Anthropic from '@anthropic-ai/sdk';
import type { QualAnswers } from '../types';

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    isOwner: { type: ['string', 'null'], enum: ['yes', 'no', 'partial', null] },
    reason: { type: ['string', 'null'], description: "Seller's reason for selling, in their words" },
    motivationGroup: { type: ['string', 'null'], enum: ['condition_burden', 'financial_pressure', 'life_change', 'sale_circumstances', 'unclear', null] },
    timelineDays: { type: ['integer', 'null'], description: 'Days until the seller wants to close' },
    conditionItems: { type: 'array', items: { type: 'string' } },
    conditionLevel: { type: ['string', 'null'], enum: ['none', 'light', 'moderate', 'heavy', null] },
    occupancy: { type: ['string', 'null'], enum: ['owner', 'tenant', 'vacant', null] },
    askingPrice: { type: ['integer', 'null'] },
    askingPriceDeclined: { type: 'boolean' },
    hasMortgage: { type: ['boolean', 'null'] },
    mortgageBehind: { type: ['boolean', 'null'] },
    mortgageBalance: { type: ['integer', 'null'] },
    callbackTime: { type: ['string', 'null'], description: 'HH:MM 24h local, optionally followed by " tomorrow"' },
  },
  required: ['isOwner', 'reason', 'motivationGroup', 'timelineDays', 'conditionItems', 'conditionLevel', 'occupancy', 'askingPrice', 'askingPriceDeclined', 'hasMortgage', 'mortgageBehind', 'mortgageBalance', 'callbackTime'],
} as const;

export const SYSTEM = `You extract facts from a home seller's text message for a real estate acquisitions team.
Only fill a field when the message (or the question it answers) clearly supports it; otherwise null.
Motivation groups: condition_burden (repairs, vacant, problem tenants, inherited house they don't want),
financial_pressure (behind on mortgage, back taxes, liens, can't afford upkeep), life_change (divorce, death, job move, health, downsizing),
sale_circumstances (listing didn't sell, needs cash fast, wants no repairs/showings). Use "unclear" if a reason is given but fits none.`;

const breaker = globalThis as unknown as { __claudeDownUntil?: number };

export function claudeEnabled() {
  return !!process.env.ANTHROPIC_API_KEY && !(breaker.__claudeDownUntil && breaker.__claudeDownUntil > Date.now());
}

export async function extractClaude(args: { question: string; message: string; address: string; history: string }): Promise<Partial<QualAnswers> | null> {
  if (!claudeEnabled()) return null;
  try {
    const client = new Anthropic({ timeout: 15000, maxRetries: 0 });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res: any = await (client.beta.messages.create as any)({
      model: 'claude-opus-5-5',
      max_tokens: 2000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: SYSTEM,
      output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
      messages: [
        {
          role: 'user',
          content: `Property: ${args.address}\nConversation so far:\n${args.history}\n\nQuestion just asked: "${args.question}"\nSeller replied: "${args.message}"\n\nReturn the extracted fields.`,
        },
      ],
    });
    if (res.stop_reason === 'refusal') return null;
    const text = res.content?.find((b: { type: string }) => b.type === 'text')?.text;
    if (!text) return null;
    return toAnswers(JSON.parse(text), args.message);
  } catch (e) {
    // Circuit breaker: one failure pauses Claude calls for 5 minutes so the agent never stalls.
    breaker.__claudeDownUntil = Date.now() + 5 * 60000;
    console.error('Claude extraction failed, falling back to rules for 5 min:', (e as Error).message);
    return null;
  }
}

/** Shared by every model provider: map the extracted JSON onto the agent's answer shape. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function toAnswers(j: any, message: string): Partial<QualAnswers> {
  const out: Partial<QualAnswers> = {};
  if (j.isOwner) out.isOwner = j.isOwner;
  if (j.reason) {
    out.reason = j.reason;
    out.motivationGroup = j.motivationGroup ?? 'unclear';
  }
  if (j.timelineDays != null) {
    out.timelineDays = j.timelineDays;
    out.timelineText = message;
  }
  if (j.conditionLevel) out.condition = { items: j.conditionItems ?? [], level: j.conditionLevel, text: message };
  if (j.occupancy) out.occupancy = j.occupancy;
  if (j.askingPrice != null) out.askingPrice = j.askingPrice;
  else if (j.askingPriceDeclined) out.askingPrice = null;
  if (j.hasMortgage != null) out.mortgage = { hasMortgage: j.hasMortgage, behind: j.mortgageBehind ?? undefined, balance: j.mortgageBalance ?? undefined, text: message };
  if (j.callbackTime) out.callbackTime = j.callbackTime;
  return out;
}
