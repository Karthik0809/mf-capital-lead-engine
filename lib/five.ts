// Module 11: agent outreach, the "5-5-5" daily habit. Every day: 5 distressed MLS listings with a
// drafted offer (Reed approves), 5 local agents, 5 cash buyers, and 5 past or warm leads.
// MLS data is simulated here (it would come in under Chase's MLS access rules).

import { getSettings } from './ctx';
import { addressLine, taxRoll } from './connectors/florida';
import type { Store } from './store';
import type { Buyer, Lead } from './types';
import { computeOffer, selectComps } from './underwriting';
import { rng, weightedMedian } from './util';

export interface Activity { id: string; date: string; kind: 'mls_offer' | 'agent' | 'buyer' | 'lead'; ref: string; done: boolean; at: string; note?: string; approved?: boolean }

const AGENTS = ['Monica Reyes', 'Derek Holt', 'Alicia Brooks', 'Sam Patel', 'Grace Kim', 'Tyrone Banks', 'Laura Chen', 'Marco Silva', 'Erin Walsh', 'Jamal Wright', 'Paula Ortiz', 'Ben Carter', 'Nadia Hassan', 'Chris Doyle', 'Tina Nguyen'];
const BROKERS = ['Coastal Realty', 'First Coast Properties', 'Sunshine State Realty', 'Bayside Homes Group', 'Orange Grove Realty', 'River City Brokers'];
const REMARKS = ['Sold as-is. Investor special. Cash or hard money only.', 'Needs TLC. Bring all offers. Price reduced.', 'Estate sale, sold as-is. Seller motivated.', 'Roof and HVAC near end of life. Cash buyers preferred.', 'Tenant occupied, as-is. Great rental opportunity.'];

export const etDate = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(d);

export const SCRIPTS = {
  agent: "Hi [Name], this is Reed with BrightPath Home Buyers. We buy houses for cash in [City], including ones that need work or won't sell on the market. If you ever have a listing that's stuck or a seller who wants a quick as-is sale, I'd love to make an offer and you keep your commission.",
  buyer: "Hi [Name], Reed with BrightPath. We find off-market houses in [City]. What are you buying right now: area, price range, and how much rehab? I'll send you deals that fit.",
  lead: 'Hi [Name], Reed with BrightPath Home Buyers again. Just checking in on [Street Address]. Has anything changed on your end? Happy to make a no-pressure cash offer whenever the timing is right.',
};

export async function fiveFive(s: Store, date = etDate()) {
  const [acts, buyers, leads, settings] = await Promise.all([s.all<Activity>('activity'), s.all<Buyer>('buyers'), s.all<Lead>('leads'), getSettings(s)]);
  const r = rng(`555:${date}`);
  const today = acts.filter((a) => a.date === date);
  const doneIds = new Map(today.map((a) => [a.id, a]));
  const counties = ['Duval', 'Hillsborough', 'Orange'];

  // 5 distressed MLS listings with a drafted offer.
  const pool = taxRoll().filter((p) => p.propertyType === 'SFR' && p.justValue >= 90000 && p.justValue <= 360000);
  const mls = Array.from({ length: 5 }, (_, i) => {
    const p = pool[r.int(0, pool.length - 1)];
    const list = Math.round((p.justValue * (0.95 + r.next() * 0.2)) / 1000) * 1000;
    const dom = r.int(75, 190);
    const cuts = r.int(1, 3);
    const remarks = r.pick(REMARKS);
    const comps = selectComps({ county: p.county, zip: p.zip, sqft: p.sqft, beds: p.beds, parcelId: p.parcelId });
    const arv = comps.length >= 3 ? Math.round((weightedMedian(comps.map((c) => c.ppsf), comps.map((c) => c.weight)) * p.sqft) / 1000) * 1000 : Math.round((p.justValue * 1.15) / 1000) * 1000;
    const repairs = Math.round((p.sqft * (/roof|hvac|tlc/i.test(remarks) ? 26 : 16)) / 500) * 500;
    const { mao } = computeOffer(arv, repairs, settings.assignmentFee, settings.maoPct);
    const offer = Math.max(0, Math.min(mao, Math.round((list * 0.82) / 1000) * 1000));
    const id = `${date}:mls_offer:${p.parcelId}`;
    return {
      id, kind: 'mls_offer' as const, address: `${addressLine(p)}, ${p.city}`, county: p.county, beds: p.beds, baths: p.baths, sqft: p.sqft,
      list, dom, cuts, remarks, arv, repairs, mao, offer, pctOfList: list ? offer / list : 0, agent: `${AGENTS[(i * 3 + r.int(0, 14)) % AGENTS.length]} · ${r.pick(BROKERS)}`,
      done: !!doneIds.get(id)?.done, approved: !!doneIds.get(id)?.approved,
    };
  });

  const agents = Array.from({ length: 5 }, (_, i) => {
    const name = AGENTS[(r.int(0, 99) + i * 2) % AGENTS.length];
    const county = counties[i % 3];
    const followUp = i >= 3; // 3 new agents + 2 follow-ups with agents met last week
    const id = `${date}:agent:${name}`;
    return { id, kind: 'agent' as const, name, brokerage: r.pick(BROKERS), county, followUp, phone: `(${county === 'Duval' ? 904 : county === 'Hillsborough' ? 813 : 407}) 555-01${String(r.int(10, 99))}`, done: !!doneIds.get(id)?.done };
  });

  const lastTouch = (kind: string, ref: string) => acts.filter((a) => a.kind === kind && a.ref === ref && a.done).map((a) => a.date).sort().pop() ?? '';
  const buyerRows = buyers
    .filter((b) => b.optedIn)
    .sort((a, b) => lastTouch('buyer', a.id).localeCompare(lastTouch('buyer', b.id)) || a.lastActive.localeCompare(b.lastActive))
    .slice(0, 5)
    .map((b) => ({ id: `${date}:buyer:${b.id}`, kind: 'buyer' as const, ref: b.id, name: b.name, company: b.company, counties: b.counties, range: [b.minPrice, b.maxPrice], done: !!doneIds.get(`${date}:buyer:${b.id}`)?.done, lastTouched: lastTouch('buyer', b.id) || 'never' }));

  // Warm leads first, then past leads that have been in the cadence the longest.
  const warm = [
    ...leads.filter((l) => ['warm', 'cold', 'conversing'].includes(l.status) && l.contact).sort((a, b) => (b.qualification?.score ?? b.score?.total ?? 0) - (a.qualification?.score ?? a.score?.total ?? 0)),
    ...leads.filter((l) => l.status === 'in_outreach' && l.contact).sort((a, b) => a.firstTouch.at.localeCompare(b.firstTouch.at)),
  ]
    .slice(0, 5)
    .map((l) => ({ id: `${date}:lead:${l.id}`, kind: 'lead' as const, ref: l.id, name: l.contact?.name ?? l.ownerName, address: l.address, city: l.city, status: l.status, qual: l.qualification?.classification, done: !!doneIds.get(`${date}:lead:${l.id}`)?.done }));

  const total = mls.length + agents.length + buyerRows.length + warm.length;
  const done = [...mls, ...agents, ...buyerRows, ...warm].filter((x) => x.done).length;
  // Streak: consecutive previous days with at least 15 of the 20 done.
  const byDate = new Map<string, number>();
  for (const a of acts) if (a.done) byDate.set(a.date, (byDate.get(a.date) ?? 0) + 1);
  let streak = 0;
  for (let k = 1; k < 60; k++) {
    const d = etDate(new Date(Date.now() - k * 86400000));
    if ((byDate.get(d) ?? 0) >= 15) streak++;
    else break;
  }
  const history = Array.from({ length: 14 }, (_, k) => { const d = etDate(new Date(Date.now() - (13 - k) * 86400000)); return { date: d, done: byDate.get(d) ?? 0 }; });
  return { date, mls, agents, buyers: buyerRows, leads: warm, total, done, streak, history, scripts: SCRIPTS };
}

export async function markActivity(s: Store, id: string, opts: { approved?: boolean; note?: string } = {}) {
  const [date, kind, ...rest] = id.split(':');
  const ref = rest.join(':');
  const prev = await s.get<Activity>('activity', id);
  const a: Activity = { id, date, kind: kind as Activity['kind'], ref, done: true, at: new Date().toISOString(), note: opts.note ?? prev?.note, approved: opts.approved ?? prev?.approved };
  await s.put('activity', a);
  return a;
}

/** Seed two weeks of 5-5-5 history so the streak and chart are meaningful. */
export function seedActivity(): Activity[] {
  const out: Activity[] = [];
  for (let k = 1; k <= 13; k++) {
    const date = etDate(new Date(Date.now() - k * 86400000));
    const r = rng(`555hist:${date}`);
    const n = k > 9 ? r.int(8, 14) : r.int(15, 20);
    for (let i = 0; i < n; i++) out.push({ id: `${date}:agent:h${i}`, date, kind: 'agent', ref: `h${i}`, done: true, at: new Date(Date.now() - k * 86400000).toISOString() });
  }
  return out;
}
