// Boot seed: settings, source registry, cash-buyer list, Redfin releases, deal history,
// then a 7-day backfill of the real morning pipeline and a handful of seller conversations
// driven through the real qualification agent (nothing below is hand-written lead state).

import { createMetaLead, handleInbound } from './agent/qualify';
import { seedCampaigns } from './ads';
import { approveOffer } from './dispositions';
import { seedActivity } from './five';
import { localTime } from './geo';
import { synthRelease, parseRedfinTsv, type MarketSnapshot } from './markets';
import { runMorning } from './pipeline/run';
import { defaultRegistry, defaultSettings } from './registry';
import type { Store } from './store';
import type { Buyer, Deal, Lead, Message, Task, Underwriting } from './types';
import { daysAgo, rng } from './util';
import type { Outcome } from './kpi';

function buyers(): Buyer[] {
  const r = rng('buyers');
  const first = ['Marcus', 'Elena', 'Darnell', 'Priya', 'Victor', 'Shana', 'Tom', 'Gabriela', 'Andre', 'Kim', 'Luis', 'Rachel', 'Omar', 'Tasha', 'Wes', 'Nina'];
  const cos = ['Coastal Flip Co', 'Sunshine Rentals LLC', 'First Coast Capital', 'Bay Area Homes', 'Orange Grove Investments', 'Duval Doors', 'Gulf Gate Holdings', 'Lakeside Equity', 'Riverbend Properties', 'Palm Street Partners'];
  const counties = ['Duval', 'Hillsborough', 'Orange'];
  return Array.from({ length: 36 }, (_, i) => {
    const min = r.int(4, 14) * 10000;
    const strategy = r.pick(['flip', 'rental', 'both'] as const);
    const cs = counties.filter(() => r.chance(0.5));
    return {
      id: `buyer_${i + 1}`,
      name: `${r.pick(first)} ${String.fromCharCode(65 + r.int(0, 25))}.`,
      company: r.pick(cos),
      email: `buyer${i + 1}@example.com`,
      counties: cs.length ? cs : [r.pick(counties)],
      state: 'FL',
      minPrice: min,
      maxPrice: min + r.int(10, 26) * 10000,
      maxRehab: r.int(2, 9) * 10000,
      propertyTypes: ['SFR'],
      strategy,
      optedIn: r.chance(0.92),
      lastActive: daysAgo(r.int(0, 80)),
      dealsClosed: r.int(0, 9),
    };
  });
}

function history(): { deals: Deal[]; outcomes: Outcome[] } {
  const r = rng('history');
  const deals: Deal[] = [];
  const channels = ['county_list', 'meta_ads', 'county_list', 'agent_555', 'meta_ads', 'county_list', 'direct_mail'];
  for (let i = 0; i < 9; i++) {
    const closedDays = r.int(8, 175);
    const fee = r.int(18, 34) * 500;
    const ch = channels[i % channels.length];
    deals.push({
      id: `hist_${i + 1}`, leadId: `hist_${i + 1}`, address: `${r.int(100, 9999)} ${r.pick(['OAK', 'PINE', 'CEDAR', 'HERON', 'CORAL'])} ${r.pick(['ST', 'AVE', 'DR'])}`,
      county: r.pick(['Duval', 'Hillsborough', 'Orange']), state: 'FL', contractPrice: r.int(9, 22) * 10000, assignmentPrice: 0, fee,
      status: 'closed', channel: ch, sourcePartner: ch === 'meta_ads' ? 'Reed' : 'Chase', contractedAt: daysAgo(closedDays + r.int(18, 40)),
      closedAt: daysAgo(closedDays), marketingCost: r.int(9, 32) * 100,
    });
  }
  for (const d of deals) d.assignmentPrice = d.contractPrice + d.fee;
  const outcomes: Outcome[] = Array.from({ length: 62 }, (_, i) => {
    const score = r.int(28, 98);
    const p = 1 / (1 + Math.exp(-(score - 76) / 6));
    return { id: `oc_${i}`, score, contracted: r.next() < p, at: daysAgo(r.int(5, 120)) };
  });
  return { deals, outcomes };
}

/** Latest moment <= now that is inside 10:00-19:00 ET on a weekday (so seeded conversations look like business hours). */
function businessMoment(): Date {
  let t = new Date(Date.now() - 20 * 60000);
  for (let i = 0; i < 96; i++) {
    const lt = localTime(t, 'America/New_York');
    if (lt.hour >= 12 && lt.hour < 18 && lt.weekday !== 'Sun') return t;
    t = new Date(t.getTime() - 30 * 60000);
  }
  return t;
}

export async function seedAll(s: Store) {
  const settings = defaultSettings();
  await s.put('meta', settings);
  await s.putMany('registry', defaultRegistry());
  await s.putMany('buyers', buyers());
  const h = history();
  await s.putMany('deals', h.deals);
  await s.putMany('outcomes', h.outcomes);
  await s.putMany('ads', seedCampaigns());
  await s.putMany('activity', seedActivity());

  // Reed's calendar: a few existing commitments the booking logic must route around.
  const base = businessMoment();
  const busy = [1, 2, 26].map((hrs, i) => ({ at: new Date(Math.round((base.getTime() + hrs * 3600000) / 1800000) * 1800000).toISOString(), label: ['Title company walkthrough', 'Partner sync (Chase)', 'Buyer showing'][i] }));
  await s.put('meta', { id: 'calendar', busy });

  // Two Redfin releases: last month's, and this month's (new month + revisions to older months).
  const now = new Date();
  const lastComplete = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  const prevMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 2, 1));
  const relA: MarketSnapshot = { id: `redfin-${prevMonth.toISOString().slice(0, 7)}`, releasedAt: daysAgo(33), source: 'redfin_metro_market_tracker.tsv000.gz', rows: parseRedfinTsv(synthRelease(prevMonth, 0)), checkedAt: daysAgo(33), status: 'ok' };
  const relB: MarketSnapshot = { id: `redfin-${lastComplete.toISOString().slice(0, 7)}`, releasedAt: daysAgo(3), source: 'redfin_metro_market_tracker.tsv000.gz', rows: parseRedfinTsv(synthRelease(lastComplete, 1)), checkedAt: new Date().toISOString(), status: 'ok' };
  await s.putMany('markets', [relA, relB]);

  // 7-day backfill of the real pipeline.
  // Leads first found ~100 days ago: they reach the 90-day re-work today.
  await runMorning(s, { day: new Date(Date.now() - 100 * 86400000).toISOString().slice(0, 10), trigger: 'backfill (100 days ago)' });
  for (let d = 6; d >= 1; d--) {
    const day = new Date(Date.now() - d * 86400000).toISOString().slice(0, 10);
    await runMorning(s, { day, trigger: `backfill ${day}` });
  }
  // Today's scheduled run, including the live Chicago open-data pull (a failure is logged, never fatal).
  await runMorning(s, { includeLive: true, trigger: 'schedule 6:00 AM + live Chicago' });

  // Seller conversations through the real agent.
  const t0 = base.getTime() - 100 * 60000;
  let tick = 0;
  const at = () => new Date(t0 + tick++ * 2 * 60000);
  const say = async (leadId: string, lines: string[], channel: 'sms' | 'email' = 'sms') => {
    for (const l of lines) await handleInbound(s, leadId, l, { now: at(), channel });
  };

  // Some owners reply to the county outreach (email): a real mix of interest, questions and opt-outs.
  // Reply odds differ by subject line, so the A/B report has something to measure.
  const msgs0 = await s.all<Message>('messages');
  const firstEmail = new Map<string, Message>();
  for (const m of msgs0.filter((x) => x.channel === 'email' && x.variant && x.status === 'sent')) if (!firstEmail.has(m.leadId)) firstEmail.set(m.leadId, m);
  const replies = [
    "Yes, I'd consider an offer. What would you pay?",
    'Who is this and how did you get my email?',
    'remove',
    'Not interested, please take me off your list.',
    "Maybe. The house needs a lot of work and I'm behind on taxes.",
  ];
  for (const [leadId, m] of firstEmail) {
    const lead = await s.get<Lead>('leads', leadId);
    if (!lead || lead.status !== 'in_outreach') continue;
    const r = rng(`reply:${leadId}`);
    if (r.next() > (m.variant === 'S1' ? 0.3 : 0.12)) continue;
    await handleInbound(s, leadId, r.pick(replies), { now: at(), channel: 'email' });
  }

  // Driving for dollars: two houses spotted on yesterday's route.
  const { d4dSuggestions, submitD4D } = await import('./pipeline/d4d');
  for (const [i, sug] of (await d4dSuggestions(s, 'Duval', 2)).entries()) {
    await submitD4D(s, { address: sug.address, observations: i ? ['Overgrown yard', 'Mail piling up'] : ['Vacant / boarded', 'Roof damage'], spotter: 'Chase', notes: 'Spotted on the Westside route' });
  }

  const hot1 = await createMetaLead(s, at(), 'DENISE M CARTER');
  await say(hot1.lead.id, [
    "Yes that's me",
    "I'm 3 months behind on the mortgage and the bank sent a foreclosure letter",
    'Within 30 days if possible',
    'Roof leaks and the AC is shot, kitchen is original',
    "It's vacant, I moved in with my sister",
    "I'd take 150k",
    'Yes about 98k left on it and I am behind',
    'Tomorrow morning works',
  ]);
  const hot2 = await createMetaLead(s, at(), 'GEORGE T WRIGHT');
  await say(hot2.lead.id, [
    'yes I own it with my wife',
    'We inherited it from my father and we live out of state, it needs a lot of work',
    '30-60 days',
    'foundation issues and old plumbing, needs everything honestly',
    'nobody lives there',
    'make me an offer',
    'no mortgage, it was paid off',
    'any time after 2pm',
  ]);
  const warm = await createMetaLead(s, at(), 'PATRICIA L NGUYEN');
  await say(warm.lead.id, ['Yes', 'Thinking about downsizing eventually, kids moved out', 'Maybe next spring, no rush', "It's in good shape, updated kitchen", 'We live there', 'Probably 340k', 'Small mortgage, payments are current']);
  const mid = await createMetaLead(s, at(), 'HAROLD J BROWN');
  await say(mid.lead.id, ['how did you get my number?', 'yes I am the owner']);
  const opt = await createMetaLead(s, at(), 'KAREN S DAVIS');
  await say(opt.lead.id, ['STOP']);
  const esc = await createMetaLead(s, at(), 'RONALD P KING');
  await say(esc.lead.id, ["This is harassment, I'm calling my lawyer"]);

  // Reed approved the first hot lead's offer: it moves to dispositions.
  const l1 = await s.get<Lead>('leads', hot1.lead.id);
  if (l1?.underwritingId) {
    const uw = await s.get<Underwriting>('underwriting', l1.underwritingId);
    if (uw) await approveOffer(s, uw.id);
  }

  // Seeded conversations happened earlier today: their speed-to-lead calls were made.
  for (const t of await s.all<Task>('tasks')) if (t.type === 'human_call_5min') await s.put('tasks', { ...t, done: true });

  await s.put('meta', { id: 'seed', seededAt: new Date().toISOString() });
}
