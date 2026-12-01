// Module 9: geo farming. Picks farm ZIP codes from lead scores, distress density, list stacking,
// deal history and the Redfin metro ranking; plans the monthly mail drop and door hangers; and
// builds a driving-for-dollars route through each farm. ZIP-level targeting runs through MAIL,
// never Meta ads (housing special-ad rules forbid ZIP targeting).

import { addSpend, getSettings } from './ctx';
import { addressLine, taxRoll, ZIP_CENTROIDS } from './connectors/florida';
import { PILOT_COUNTIES } from './geo';
import { rankMarkets, type MarketSnapshot } from './markets';
import type { Store } from './store';
import type { Deal, Lead } from './types';

export const MAIL_COST = 0.68;
export const HANGER_COST = 0.35;

const miles = (a: [number, number], b: [number, number]) => {
  const R = 3958.8, r = Math.PI / 180;
  const dLat = (b[0] - a[0]) * r, dLng = (b[1] - a[1]) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};

/** Nearest-neighbour route starting from the ZIP centroid (good enough for a 6-10 stop drive). */
export function route(start: [number, number], stops: { lat: number; lng: number }[]) {
  const left = [...stops];
  const out: typeof stops = [];
  let cur = start;
  let dist = 0;
  while (left.length) {
    let bi = 0, bd = Infinity;
    left.forEach((p, i) => { const d = miles(cur, [p.lat, p.lng]); if (d < bd) { bd = d; bi = i; } });
    const [p] = left.splice(bi, 1);
    dist += bd;
    cur = [p.lat, p.lng];
    out.push(p);
  }
  return { order: out, miles: Math.round(dist * 10) / 10 };
}

export interface FarmPlanDoc { id: string; zip: string; month: string; pieces: number; hangers: number; cost: number; status: 'scheduled' | 'mailed'; at: string }

export async function farmPlan(s: Store) {
  const [leads, deals, snaps, settings, plans] = await Promise.all([s.all<Lead>('leads'), s.all<Deal>('deals'), s.all<MarketSnapshot>('markets'), getSettings(s), s.all<FarmPlanDoc>('farm')]);
  const roll = taxRoll().filter((p) => p.propertyType === 'SFR');
  const latest = snaps.filter((x) => x.status === 'ok').sort((a, b) => a.releasedAt.localeCompare(b.releasedAt)).pop();
  const flRank = latest ? rankMarkets(latest.rows, { states: ['FL'], topN: 10 }).byState.FL ?? [] : [];
  const metroRank = (market: string) => flRank.find((m) => m.region.startsWith(market))?.rank;
  const optedOut = new Set(leads.filter((l) => l.status === 'do_not_contact').map((l) => l.parcelId));
  const n = settings.farmZipCount ?? 5;
  const nextMonth = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() + 1, 1)).toISOString().slice(0, 7);

  const zips = PILOT_COUNTIES.flatMap((c) => c.zips.map((zip) => ({ zip, county: c.county, market: c.market })));
  const rows = zips.map(({ zip, county, market }) => {
    const parcels = roll.filter((p) => p.zip === zip);
    const zl = leads.filter((l) => l.zip === zip && l.enriched);
    const stacked = zl.filter((l) => new Set(l.signals.map((x) => x.listType)).size > 1).length;
    const avg = zl.length ? zl.reduce((a, l) => a + (l.score?.total ?? 0), 0) / zl.length : 0;
    const dealCount = deals.filter((d) => leads.find((l) => l.id === d.leadId)?.zip === zip).length;
    const rank = metroRank(market);
    const density = parcels.length ? zl.length / parcels.length : 0;
    const score = Math.round(
      Math.min(40, density * 160) + (avg / 100) * 30 + Math.min(15, stacked * 3) + (rank ? Math.max(0, 12 - rank * 2) : 0) + Math.min(6, dealCount * 3)
    );
    const pieces = parcels.filter((p) => !optedOut.has(p.parcelId)).length;
    const hangers = zl.filter((l) => l.signals.some((x) => x.listType === 'code_violation' || x.listType === 'vacant')).length;
    const stopsRaw = [
      ...zl.filter((l) => l.lat != null && l.signals.some((x) => ['code_violation', 'vacant', 'tax_delinquent'].includes(x.listType))).map((l) => ({ id: l.id, address: l.address, lat: l.lat!, lng: l.lng!, kind: 'lead', score: l.score?.total ?? 0 })),
      ...parcels.filter((p) => p.distressProne && !zl.some((l) => l.parcelId === p.parcelId)).slice(0, 4).map((p) => ({ id: p.parcelId, address: addressLine(p), lat: p.lat, lng: p.lng, kind: 'look', score: 0 })),
    ].sort((a, b) => b.score - a.score).slice(0, 8);
    const r = route(ZIP_CENTROIDS[zip], stopsRaw);
    return {
      zip, county, market, score, parcels: parcels.length, leads: zl.length, stacked, avgScore: Math.round(avg), deals: dealCount, metroRank: rank ?? null,
      pieces, hangers, mailCost: Math.round(pieces * MAIL_COST * 100) / 100, hangerCost: Math.round(hangers * HANGER_COST * 100) / 100,
      center: ZIP_CENTROIDS[zip], route: r.order, routeMiles: r.miles,
      points: zl.filter((l) => l.lat != null).map((l) => ({ id: l.id, lat: l.lat!, lng: l.lng!, score: l.score?.total ?? 0, stacked: new Set(l.signals.map((x) => x.listType)).size > 1 })),
      scheduled: plans.some((p) => p.zip === zip && p.month === nextMonth),
    };
  }).sort((a, b) => b.score - a.score);
  rows.forEach((r, i) => Object.assign(r, { farm: i < n }));
  return { month: nextMonth, farmCount: n, rows: rows as (typeof rows[number] & { farm: boolean })[], plans: plans.sort((a, b) => b.at.localeCompare(a.at)) };
}

export async function scheduleMailDrop(s: Store, zip: string) {
  const plan = await farmPlan(s);
  const row = plan.rows.find((r) => r.zip === zip);
  if (!row) throw new Error('Unknown ZIP');
  const id = `${plan.month}:${zip}`;
  if (await s.get('farm', id)) return { ok: false as const, error: `Already scheduled for ${plan.month}` };
  const doc: FarmPlanDoc = { id, zip, month: plan.month, pieces: row.pieces, hangers: row.hangers, cost: Math.round((row.mailCost + row.hangerCost) * 100) / 100, status: 'scheduled', at: new Date().toISOString() };
  await s.put('farm', doc);
  await addSpend(s, 'm9', doc.cost, `Farm mail ${zip}`);
  return { ok: true as const, doc };
}
