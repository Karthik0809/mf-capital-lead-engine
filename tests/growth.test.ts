// Tests for modules 9-14 additions: driving for dollars, geo farming, ads rules, 5-5-5,
// Market Scout, 90-day re-work, case re-check, speed to lead, A/B and the split statement.
import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import { checkAd } from '../lib/ads';
import { farmPlan, route, scheduleMailDrop } from '../lib/farming';
import { fiveFive, markActivity } from '../lib/five';
import { abReport, speedToLead, splitStatement } from '../lib/kpi';
import type { MarketSnapshot } from '../lib/markets';
import { d4dSuggestions, submitD4D } from '../lib/pipeline/d4d';
import { recheckCases, reworkOldLeads } from '../lib/pipeline/rework';
import { rolloutBoard, setSignoff } from '../lib/rollout';
import { marketScout, SCOUT_WEIGHTS } from '../lib/scout';
import { db, type Store } from '../lib/store';
import type { Lead, Message } from '../lib/types';

let s: Store;
before(async () => {
  delete process.env.SUPABASE_URL;
  delete process.env.STORE_SECRET;
  delete process.env.ANTHROPIC_API_KEY;
  s = await db();
});

const okAd = { platform: 'meta' as const, specialAdCategory: 'HOUSING' as const, geo: { type: 'radius' as const, miles: 20, center: 'Tampa, FL' }, ageMin: 18, ageMax: 65, genders: 'all' as const, audiences: [], headline: 'Sell your Tampa house as-is', primary: 'BrightPath Home Buyers makes a fair cash offer.' };
const blocks = (x: Parameters<typeof checkAd>[0]) => checkAd(x).filter((i) => i.severity === 'block').map((i) => i.rule);

describe('m10 housing-ad rules', () => {
  it('a compliant Meta housing ad passes', () => assert.deepEqual(blocks(okAd), []));
  it('Meta real-estate ads need the Housing special ad category', () => assert.ok(blocks({ ...okAd, specialAdCategory: null }).includes('Special Ad Category')));
  it('ZIP targeting is blocked', () => assert.ok(blocks({ ...okAd, geo: { type: 'zips', zips: ['33603'] } }).includes('No ZIP targeting')));
  it('radius under 15 miles is blocked', () => assert.ok(blocks({ ...okAd, geo: { type: 'radius', miles: 10, center: 'Tampa' } }).includes('Minimum radius')));
  it('age and gender targeting are blocked', () => {
    assert.ok(blocks({ ...okAd, ageMin: 35, ageMax: 55 }).includes('No age targeting'));
    assert.ok(blocks({ ...okAd, genders: 'female' }).includes('No gender targeting'));
  });
  it('lookalike audiences are blocked', () => assert.ok(blocks({ ...okAd, audiences: ['lookalike: past sellers'] }).includes('No lookalike audiences')));
  it('Fair Housing wording is blocked', () => assert.ok(blocks({ ...okAd, headline: 'Perfect for families!' }).includes('Fair Housing language')));
  it('"single-family" is not a Fair Housing problem', () => assert.deepEqual(blocks({ ...okAd, primary: 'BrightPath Home Buyers buys single-family homes for cash.' }), []));
});

describe('driving for dollars', () => {
  it('a spotted house is matched, scored, skip traced and routed', async () => {
    const [sug] = await d4dSuggestions(s, 'Hillsborough', 1);
    const r = await submitD4D(s, { address: sug.address, observations: ['Vacant / boarded'] });
    assert.equal(r.ok, true);
    const lead = (await s.get<Lead>('leads', r.leadId!))!;
    assert.ok(lead.signals.some((x) => x.listType === 'vacant'));
    assert.ok(r.steps.find((x) => x.step === 'Match to parcel')?.ok);
    assert.ok(['skip_traced', 'in_outreach', 'gated', 'scored'].includes(lead.status));
  });
  it('an unknown address goes to the VA review queue, not a duplicate lead', async () => {
    const before = (await s.all<Lead>('leads')).length;
    const r = await submitD4D(s, { address: '99999 Nowhere Blvd, Tampa, FL 33603' });
    assert.equal(r.ok, false);
    assert.equal((await s.all<Lead>('leads')).length, before);
  });
});

describe('m9 geo farming', () => {
  it('route visits every stop once', () => {
    const stops = [{ lat: 30.3, lng: -81.7 }, { lat: 30.31, lng: -81.71 }, { lat: 30.29, lng: -81.69 }];
    const r = route([30.3, -81.72], stops);
    assert.equal(r.order.length, 3);
    assert.ok(r.miles > 0);
  });
  it('picks the configured number of farm ZIPs and schedules a mail drop once', async () => {
    const p = await farmPlan(s);
    assert.equal(p.rows.filter((r) => r.farm).length, 5);
    const zip = p.rows[0].zip;
    assert.equal((await scheduleMailDrop(s, zip)).ok, true);
    assert.equal((await scheduleMailDrop(s, zip)).ok, false);
  });
});

describe('m11 5-5-5', () => {
  it('lists 20 items and records progress and offer approval', async () => {
    const f = await fiveFive(s);
    assert.equal(f.total, 20);
    await markActivity(s, f.mls[0].id, { approved: true });
    const g = await fiveFive(s);
    assert.equal(g.done, f.done + 1);
    assert.equal(g.mls[0].approved, true);
    assert.ok(f.mls.every((m) => m.offer <= m.mao));
  });
});

describe('m13 Market Scout', () => {
  it('weights add up to 100 and scores stay within range', async () => {
    assert.equal(SCOUT_WEIGHTS.reduce((a, w) => a + w.max, 0), 100);
    const snaps = (await s.all<MarketSnapshot>('markets')).sort((a, b) => a.releasedAt.localeCompare(b.releasedAt));
    const sc = marketScout(snaps[snaps.length - 1].rows, snaps[snaps.length - 2].rows, await s.all<Lead>('leads'));
    assert.ok(sc.top20.length === 20 || sc.top20.length === sc.considered);
    assert.ok(sc.top20.every((m) => m.score >= 0 && m.score <= 100 && m.status !== 'excluded'));
    assert.ok(sc.top20[0].score >= sc.top20[sc.top20.length - 1].score);
  });
});

describe('keeping leads current', () => {
  it('the 90-day re-work re-routes old leads and is idempotent within 90 days', async () => {
    const reworked = (await s.all<Lead>('leads')).filter((l) => l.reworkCount);
    assert.ok(reworked.length > 0, 'seeded 100-day-old leads should have been re-worked');
    const again = await reworkOldLeads(s, new Date());
    assert.equal(again.inCount, 0);
  });
  it('a dismissed foreclosure stops outreach when nothing else is open', async () => {
    const lead = (await s.all<Lead>('leads')).find((l) => l.status === 'in_outreach' && l.signals.length === 1 && l.signals[0].listType === 'preforeclosure')!;
    lead.signals[0].filingDate = '2026-01-05';
    lead.signals[0].caseNumber = 'FORCE-DISMISS';
    delete lead.signals[0].checkedAt;
    await s.put('leads', lead);
    // Find a week where this case number re-checks as dismissed, then run the re-check at that time.
    let when = new Date();
    for (let w = 0; w < 400; w++) {
      const t = new Date(Date.now() + w * 7 * 86400000);
      const { frac } = await import('../lib/util');
      const age = (t.getTime() - new Date('2026-01-05').getTime()) / 86400000;
      if (frac(`recheck:FORCE-DISMISS:${Math.floor(age / 7)}`) < 0.12) { when = t; break; }
    }
    await recheckCases(s, when);
    const after = (await s.get<Lead>('leads', lead.id))!;
    assert.ok(after.signals[0].closedReason);
    assert.equal(after.status, 'cold');
    assert.ok(!(await s.all<Message>('messages')).some((m) => m.leadId === lead.id && m.status === 'scheduled'));
  });
});

describe('m14 reporting', () => {
  it('speed to lead meets the Phase 1 checkpoint on seeded Meta leads', async () => {
    const sp = await speedToLead(s);
    assert.ok(sp.metaLeads >= 6);
    assert.equal(sp.checkpointMet, true);
  });
  it('A/B report covers both subject lines', async () => {
    const ab = await abReport(s);
    assert.deepEqual(ab.email.arms.map((a) => a.id), ['S1', 'S2']);
  });
  it('split statement nets costs from fees and picks a tier from trailing revenue', async () => {
    const prev = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() - 1, 1)).toISOString().slice(0, 7);
    const st = await splitStatement(s, prev);
    assert.equal(st.net, Math.round((st.gross - st.dealMarketing - st.tools) * 100) / 100);
    assert.ok(st.tier >= 1 && st.tier <= 3);
  });
  it('a state goes live only with all three rollout checks', async () => {
    let b = await rolloutBoard(s);
    const fl = b.waves[0].states.find((x) => x.code === 'FL')!;
    assert.notEqual(fl.status, 'live');
    await setSignoff(s, 'FL', true);
    b = await rolloutBoard(s);
    assert.equal(b.waves[0].states.find((x) => x.code === 'FL')!.checks[2].ok, true);
  });
});
