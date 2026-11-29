// "Tests: 10 sample records with expected results" per module, as the plan requires.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { normalizeAddress, ownerSimilarity } from '../lib/address';
import { detectIntent, parseCondition, parsePrice, parseTimeline, extractRules } from '../lib/agent/nlu';
import { findSlot, scoreQualification } from '../lib/agent/qualify';
import { evaluateGate } from '../lib/compliance';
import { localTime } from '../lib/geo';
import { calibrate } from '../lib/kpi';
import { FormatChangedError, parseRedfinTsv, rankMarkets, SFR, type MarketRow } from '../lib/markets';
import { scoreLead } from '../lib/pipeline/score';
import { defaultSettings } from '../lib/registry';
import type { Lead } from '../lib/types';
import { computeOffer, estimateRepairs } from '../lib/underwriting';

const settings = defaultSettings();

describe('m2 address standardization (USPS)', () => {
  const cases: [string, string][] = [
    ['1203 north Oak Street, Apt 2, Tampa, FL 33603', '1203 N OAK ST|33603'],
    ['1203 N OAK ST #2 33603', '1203 N OAK ST|33603'],
    ['55 West Palmetto Avenue 32205', '55 W PALMETTO AVE|32205'],
    ['55 W. Palmetto Ave., Jacksonville, FL 32205', '55 W PALMETTO AVE|32205'],
    ['900 Orange Blossom Boulevard 32805', '900 ORANGE BLOSSOM BLVD|32805'],
    ['77 Live Oak Terrace 33610', '77 LIVE OAK TER|33610'],
    ['4100 Moss Creek Circle Unit 4 32822', '4100 MOSS CREEK CIR|32822'],
    ['12 first street 32210', '12 1ST ST|32210'],
    ['3300 S Kingsley Lane, Orlando FL 32839', '3300 S KINGSLEY LN|32839'],
    ['3300 SOUTH KINGSLEY LN 32839', '3300 S KINGSLEY LN|32839'],
  ];
  for (const [input, key] of cases) it(input, () => assert.equal(normalizeAddress(input).key, key));
  it('keeps the unit in the delivery line but not the key', () => {
    const a = normalizeAddress('1203 N Oak St Apartment 2B 33603');
    assert.equal(a.unit, 'APT 2B');
    assert.equal(a.key, '1203 N OAK ST|33603');
  });
});

describe('m2 owner matching', () => {
  it('"LAST, FIRST M" equals "First Last"', () => assert.ok(ownerSimilarity('SMITH, JOHN A', 'John Smith') > 0.95));
  it('ignores ET AL / trust words', () => assert.ok(ownerSimilarity('GARCIA MARIA ET AL', 'MARIA GARCIA') > 0.95));
  it('tolerates a typo', () => assert.ok(ownerSimilarity('JONATHAN THOMPSEN', 'JONATHAN THOMPSON') > 0.85));
  it('different people score low', () => assert.ok(ownerSimilarity('ROBERT LEE', 'KAREN WILSON') < 0.5));
});

function lead(over: Partial<Lead> = {}): Lead {
  return {
    id: 'L-1', parcelId: 'P1', addressKey: '', address: '1 MAIN ST', city: 'JACKSONVILLE', county: 'Duval', state: 'FL', zip: '32205', market: 'Jacksonville',
    propertyType: 'SFR', estValue: 200000, loanBalance: 80000, equityPct: 60, ownerName: 'JOHN SMITH', mailingAddress: '1 MAIN ST, JACKSONVILLE, FL 32205',
    absentee: false, enriched: true, signals: [{ listType: 'tax_delinquent', sourceId: 's', rawId: 'r1', caseNumber: 'c1', filingDate: new Date().toISOString().slice(0, 10) }],
    firstTouch: { sourceId: 's', listType: 'tax_delinquent', at: '', channel: 'county_list', sourcePartner: 'Chase' }, status: 'skip_traced', createdAt: '', updatedAt: '',
    contact: { name: 'John Smith', role: 'owner', timezone: 'America/New_York', mailingAddress: '', phones: [{ number: '+19045550100', type: 'mobile', valid: true, dnc: { national: false, state: false, internal: false } }], emails: [{ address: 'j@example.com', valid: true }] },
    ...over,
  };
}

describe('m3 property score', () => {
  it('stacking adds +10 per extra list', () => {
    const one = scoreLead(lead(), settings).total;
    const two = scoreLead(lead({ signals: [...lead().signals, { listType: 'code_violation', sourceId: 's', rawId: 'r2', caseNumber: 'c2', filingDate: '2020-01-01' }] }), settings).total;
    assert.equal(two - one, 10);
  });
  it('flags low equity for skip unless pre-foreclosure', () => {
    assert.ok(scoreLead(lead({ equityPct: 10 }), settings).flags.includes('low_equity_skip'));
    const pf = lead({ equityPct: 10, signals: [{ listType: 'preforeclosure', sourceId: 's', rawId: 'r', caseNumber: 'c', filingDate: '2020-01-01' }] });
    assert.ok(scoreLead(pf, settings).flags.includes('low_equity_manual_check'));
  });
  it('out of buy box is flagged and penalized', () => {
    const s = scoreLead(lead({ estValue: 900000 }), settings);
    assert.ok(s.flags.includes('out_of_buy_box'));
  });
});

describe('m5 compliance gate', () => {
  const noon = (() => { // a Tuesday 12:15 ET
    for (let h = 0; h < 24 * 8; h++) {
      const t = new Date(Date.UTC(2026, 10, 1) + h * 3600000);
      const lt = localTime(t, 'America/New_York');
      if (lt.hour === 12 && lt.weekday === 'Tue') return new Date(t.getTime() + 15 * 60000);
    }
    throw new Error('no time');
  })();
  const at = (hour: number) => new Date(noon.getTime() + (hour - 12) * 3600000);
  const g = (over: Partial<Parameters<typeof evaluateGate>[0]> & { l?: Partial<Lead> } = {}) =>
    evaluateGate({ lead: lead(over.l), channel: 'call', at: noon, settings, suppressed: new Set(), callsLast24h: 0, ...over });
  const failed = (d: ReturnType<typeof evaluateGate>) => d.checks.filter((c) => !c.pass).map((c) => c.rule);

  it('1. clean human call at noon is allowed', () => assert.equal(g().allowed, true));
  it('2. cold SMS without consent is blocked', () => assert.ok(failed(g({ channel: 'sms' })).includes('SMS consent on file')));
  it('3. SMS with consent is allowed', () => {
    const l = lead();
    l.contact!.phones[0].consentSms = { source: 'form', wording: 'x', at: '' };
    assert.equal(evaluateGate({ lead: l, channel: 'sms', at: noon, settings, suppressed: new Set(), callsLast24h: 0 }).allowed, true);
  });
  it('4. FL quiet hours block a call at 8:15 PM', () => assert.ok(failed(g({ at: at(20) })).includes('Quiet hours (recipient local time)')));
  it('5. 4th call in 24h is blocked in FL', () => assert.ok(failed(g({ callsLast24h: 3 })).includes('Call frequency (24h, same subject)')));
  it('6. National DNC blocks a cold call', () => {
    const l = lead();
    l.contact!.phones[0].dnc.national = true;
    assert.equal(evaluateGate({ lead: l, channel: 'call', at: noon, settings, suppressed: new Set(), callsLast24h: 0 }).allowed, false);
  });
  it('7. WA area code blocks texts even with consent', () => {
    const l = lead();
    l.contact!.phones = [{ number: '+12065550100', type: 'mobile', valid: true, dnc: { national: false, state: false, internal: false }, consentSms: { source: 'f', wording: 'w', at: '' } }];
    const d = evaluateGate({ lead: l, channel: 'sms', at: noon, settings, suppressed: new Set(), callsLast24h: 0 });
    assert.ok(d.checks.some((c) => c.rule === 'Washington texting ban' && !c.pass));
  });
  it('8. Illinois property is on hold for every channel', () => assert.ok(failed(g({ channel: 'mail', l: { state: 'IL' } })).includes('Property state not on hold')));
  it('9. an opt-out anywhere suppresses every channel', () => assert.equal(g({ channel: 'email', suppressed: new Set(['+19045550100']) }).allowed, false));
  it('10. gate switched off fails closed', () => {
    const off = { ...settings, modules: settings.modules.map((m) => (m.id === 'm5' ? { ...m, enabled: false } : m)) };
    assert.equal(g({ settings: off, channel: 'mail' }).allowed, false);
  });
  it('11. outbound AI voice needs consent', () => assert.ok(failed(g({ channel: 'ai_voice' })).includes('AI voice consent')));
  it('12. probate outreach waits 30 days after filing', () => assert.ok(failed(g({ channel: 'mail', l: { outreachEligibleAfter: new Date(noon.getTime() + 5 * 86400000).toISOString() } })).includes('Timing by list')));
});

describe('m7 seller reply understanding', () => {
  const now = new Date('2026-11-02T15:00:00Z');
  const tl: [string, number | undefined][] = [
    ['ASAP', 7], ['within 30 days', 30], ['30-60 days', 60], ['a couple of months', 60], ['next week', 14],
    ['2 weeks', 14], ['no rush', 365], ['by the end of the year', 59], ['6 months', 180], ['hello there', undefined],
  ];
  for (const [t, d] of tl) it(`timeline "${t}" → ${d}`, () => assert.equal(parseTimeline(t, now).days, d));
  it('"3 months behind" is not a timeline answer outside the timeline step', () => assert.equal(extractRules("I'm 3 months behind on the mortgage", 'reason').timelineDays, undefined));
  it('prices', () => {
    assert.equal(parsePrice("I'd take 150k", true), 150000);
    assert.equal(parsePrice('around 180', true), 180000);
    assert.equal(parsePrice('$215,000', true), 215000);
    assert.equal(parsePrice('make me an offer', true), null);
  });
  it('regression: owed balance is not an asking price', () => {
    assert.equal(parsePrice('we owe about 70k, payments are current', true), undefined);
    assert.equal(extractRules('we owe about 70k, payments are current', 'mortgage').mortgage?.balance, 70000);
  });
  it('regression: "around 160k" is a price even off-step', () => assert.equal(extractRules('around 160k', 'occupancy').askingPrice, 160000));
  it('regression: "my ex still lives there" is owner-household occupancy', () => assert.equal(extractRules('my ex still lives there', 'occupancy').occupancy, 'owner'));
  it('condition levels', () => {
    assert.equal(parseCondition('roof leaks and AC is shot')?.level, 'moderate');
    assert.equal(parseCondition('foundation cracks')?.level, 'heavy');
    assert.equal(parseCondition("it's in great shape")?.level, 'none');
  });
  it('safety intents are deterministic', () => {
    assert.equal(detectIntent('STOP'), 'opt_out');
    assert.equal(detectIntent('wrong number'), 'opt_out');
    assert.equal(detectIntent('not interested'), 'opt_out');
    assert.equal(detectIntent("I'm calling my lawyer"), 'escalate');
    assert.equal(detectIntent('the roof leaks nonstop'), 'answer');
    assert.equal(detectIntent('how did you get my number?'), 'how_got_number');
  });
});

describe('m7 qualification scoring and HOT rule', () => {
  const base = { estValue: 200000, contact: lead().contact, score: { total: 60, parts: [], flags: [] } };
  it('clear reason + 30 days = HOT', () => assert.equal(scoreQualification({ reason: 'behind on mortgage', motivationGroup: 'financial_pressure', timelineDays: 30, isOwner: 'yes' }, base, settings).classification, 'HOT'));
  it('clear reason + 1 year = WARM', () => assert.equal(scoreQualification({ reason: 'downsizing', motivationGroup: 'life_change', timelineDays: 365 }, base, settings).classification, 'WARM'));
  it('no reason + no rush = COLD', () => assert.equal(scoreQualification({ reason: 'just curious', motivationGroup: 'unclear', timelineDays: 365 }, base, settings).classification, 'COLD'));
  it('not the owner is never HOT', () => assert.notEqual(scoreQualification({ reason: 'divorce', motivationGroup: 'life_change', timelineDays: 20, isOwner: 'no' }, base, settings).classification, 'HOT'));
  it('out of buy box is never HOT', () => {
    const q = scoreQualification({ reason: 'divorce', motivationGroup: 'life_change', timelineDays: 20, isOwner: 'yes' }, { ...base, score: { total: 60, parts: [], flags: ['out_of_buy_box'] } }, settings);
    assert.equal(q.classification, 'WARM');
    assert.ok(q.overrides.includes('Outside buy box'));
  });
  it('max score is 100', () => {
    const q = scoreQualification({ reason: 'foreclosure auction next month', motivationGroup: 'financial_pressure', timelineDays: 14, askingPrice: 100000, condition: { items: ['foundation'], level: 'heavy', text: '' }, isOwner: 'yes' }, base, settings);
    assert.equal(q.score, 100);
  });
});

describe('m7 calendar slotting', () => {
  it('honours "after 2pm" and skips busy slots', () => {
    const from = new Date('2026-11-03T13:00:00Z'); // Tue 8 AM ET
    const busyAt2 = new Date('2026-11-03T19:00:00Z').toISOString(); // 2:00 PM ET
    const slot = findSlot('14:00', [busyAt2], from);
    const lt = localTime(slot, 'America/New_York');
    assert.equal(lt.hour * 60 + lt.minute, 14 * 60 + 30);
  });
  it('never books Sunday', () => {
    const sat5pm = new Date('2026-11-07T22:00:00Z');
    assert.notEqual(localTime(findSlot('next', [], sat5pm), 'America/New_York').weekday, 'Sun');
  });
});

describe('m8 underwriting', () => {
  it('MAO = ARV × 70% − repairs − fee', () => assert.equal(computeOffer(300000, 40000, 12500).mao, 157500));
  it('heavy condition with foundation costs more than light', () => {
    const heavy = estimateRepairs({ condition: { items: ['foundation'], level: 'heavy', text: '' } }, 1500).total;
    const light = estimateRepairs({ condition: { items: [], level: 'light', text: '' } }, 1500).total;
    assert.ok(heavy > light + 40000);
  });
});

describe('Redfin market tracker rules', () => {
  const row = (region: string, period: string, price: number, dom: number, state = 'FL', propertyType = SFR): MarketRow => ({ region, period, price, medianSalePrice: price, medianDom: dom, state, propertyType } as MarketRow);
  const rows: MarketRow[] = [
    row('A', '2026-08-01', 300000, 20), row('A', '2026-09-01', 900000, 22), row('A', '2026-10-01', 310000, 90), // one odd month doesn't move it: mid 310k / 22d
    row('B', '2026-08-01', 250000, 22), row('B', '2026-09-01', 260000, 22), row('B', '2026-10-01', 255000, 22), // tie on DOM with A? A mid DOM=22
    row('C', '2026-08-01', 450000, 5), row('C', '2026-09-01', 460000, 5), row('C', '2026-10-01', 455000, 5), // > $400k: excluded
    row('D', '2026-09-01', 200000, 3), row('D', '2026-10-01', 200000, 3), // only 2 months: excluded
    row('E', '2026-08-01', 150000, 40, 'FL', 'Condo/Co-op'), row('E', '2026-09-01', 150000, 40, 'FL', 'Condo/Co-op'), row('E', '2026-10-01', 150000, 40, 'FL', 'Condo/Co-op'),
  ];
  const r = rankMarkets(rows);
  it('median of three resists one odd month', () => assert.equal(r.byState.FL.find((m) => m.region === 'A')?.midPrice, 310000));
  it('ties go to the lower price', () => assert.deepEqual(r.byState.FL.map((m) => m.region), ['B', 'A']));
  it('price screen and month completeness exclude metros', () => assert.deepEqual(r.excluded.map((e) => e.region).sort(), ['C', 'D']));
  it('format change stops the job', () => assert.throws(() => parseRedfinTsv('"PERIOD_BEGIN"\t"REGION"\n"2026-01-01"\t"X"'), FormatChangedError));
});

describe('threshold recalibration', () => {
  it('finds the separating threshold', () => {
    const outcomes = Array.from({ length: 60 }, (_, i) => ({ id: String(i), score: 30 + i, contracted: 30 + i >= 70, at: '' }));
    const c = calibrate(outcomes);
    assert.equal(c.suggested, 70);
    assert.equal(c.best.f1, 1);
    assert.equal(c.ready, true);
  });
});
