// The optional model path: Gemini extraction is used when a key is set, its answers are mapped onto
// the agent's fields, and any failure falls back to the deterministic rules (circuit breaker).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { extractLLM, llmProvider } from '../lib/agent/llm';

const args = { question: 'Do you have a number in mind?', message: "We'd take 150k, we owe about 80k", address: '1 MAIN ST', history: '' };

describe('model extraction (optional)', () => {
  it('with no key, the provider is the rules', () => {
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.GEMINI_API_KEY;
    assert.equal(llmProvider(), 'rules');
  });

  it('with a Gemini key, Gemini answers are mapped onto the agent fields', async () => {
    process.env.GEMINI_API_KEY = 'test-key';
    process.env.GEMINI_MODEL = 'gemini-test-flash';
    const realFetch = globalThis.fetch;
    let called = '';
    globalThis.fetch = (async (url: string) => {
      called = String(url);
      const body = { isOwner: null, reason: null, motivationGroup: null, timelineDays: null, conditionItems: [], conditionLevel: null, occupancy: null, askingPrice: 150000, askingPriceDeclined: false, hasMortgage: true, mortgageBehind: false, mortgageBalance: 80000, callbackTime: null };
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(body) }] } }] }), { status: 200 });
    }) as typeof fetch;
    try {
      assert.equal(llmProvider(), 'gemini');
      const r = await extractLLM(args);
      assert.equal(r?.by, 'gemini');
      assert.equal(r?.answers.askingPrice, 150000);
      assert.equal(r?.answers.mortgage?.balance, 80000);
      assert.match(called, /gemini-test-flash:generateContent/);
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it('an overloaded Gemini model (503) falls through to the next model', async () => {
    const realFetch = globalThis.fetch;
    const tried: string[] = [];
    globalThis.fetch = (async (url: string) => {
      tried.push(String(url));
      if (tried.length === 1) return new Response('{"error":{"code":503}}', { status: 503 });
      const body = { askingPrice: 120000, conditionItems: [] };
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(body) }] } }] }), { status: 200 });
    }) as typeof fetch;
    try {
      const r = await extractLLM(args);
      assert.equal(r?.by, 'gemini');
      assert.equal(r?.answers.askingPrice, 120000);
      assert.match(tried[0], /gemini-test-flash/);
      assert.equal(tried.length, 2);
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it('a Gemini failure falls back to rules and pauses further calls', async () => {
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async () => new Response('quota exceeded', { status: 429 })) as typeof fetch;
    try {
      const r = await extractLLM(args);
      assert.equal(r, null);
      assert.equal(llmProvider(), 'rules', 'breaker should pause Gemini after a failure');
    } finally {
      globalThis.fetch = realFetch;
      delete process.env.GEMINI_API_KEY;
      delete process.env.GEMINI_MODEL;
    }
  });
});
