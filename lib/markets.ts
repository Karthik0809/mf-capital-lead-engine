// Redfin market tracker (Market Scout input).
// Rules: metros in the 20 target states, single-family only, latest 3 complete months,
// "middle value" = median of the 3 monthly numbers, middle price must be ≤ $400k,
// rank by middle days-on-market (lowest first), ties -> lower price, top 5 per state.
// Each monthly release is stored as its own snapshot so revisions can be diffed, and a
// changed file format stops the job instead of guessing.

import { STATES } from './geo';
import { median, rng } from './util';

export const REQUIRED_COLUMNS = ['PERIOD_BEGIN', 'REGION', 'STATE_CODE', 'PROPERTY_TYPE', 'MEDIAN_SALE_PRICE', 'MEDIAN_DOM'] as const;
export const SFR = 'Single Family Residential';

export interface MarketRow {
  period: string; // YYYY-MM-01
  region: string;
  state: string;
  propertyType: string;
  medianSalePrice: number;
  medianDom: number;
  homesSold?: number;
  inventory?: number;
}

export interface MarketSnapshot {
  id: string; // release id
  releasedAt: string;
  source: string;
  rows: MarketRow[];
  checkedAt: string;
  status: 'ok' | 'failed';
  error?: string;
}

export class FormatChangedError extends Error {}

export function parseRedfinTsv(tsv: string): MarketRow[] {
  const lines = tsv.replace(/\r/g, '').split('\n').filter((l) => l.trim());
  if (!lines.length) throw new FormatChangedError('Empty file');
  const unq = (v: string) => v.trim().replace(/^"|"$/g, '');
  const header = lines[0].split('\t').map((h) => unq(h).toUpperCase());
  const missing = REQUIRED_COLUMNS.filter((c) => !header.includes(c));
  if (missing.length) throw new FormatChangedError(`Download format changed: missing column(s) ${missing.join(', ')}. Job stopped; last good data kept.`);
  const ix = Object.fromEntries(REQUIRED_COLUMNS.map((c) => [c, header.indexOf(c)])) as Record<(typeof REQUIRED_COLUMNS)[number], number>;
  const soldIx = header.indexOf('HOMES_SOLD');
  const invIx = header.indexOf('INVENTORY');
  const out: MarketRow[] = [];
  for (const line of lines.slice(1)) {
    const v = line.split('\t').map(unq);
    const price = Number(v[ix.MEDIAN_SALE_PRICE]);
    const dom = Number(v[ix.MEDIAN_DOM]);
    if (!Number.isFinite(price) || !Number.isFinite(dom)) continue;
    out.push({
      period: v[ix.PERIOD_BEGIN].slice(0, 7) + '-01', region: v[ix.REGION], state: v[ix.STATE_CODE], propertyType: v[ix.PROPERTY_TYPE], medianSalePrice: price, medianDom: dom,
      homesSold: soldIx >= 0 ? Number(v[soldIx]) || undefined : undefined, inventory: invIx >= 0 ? Number(v[invIx]) || undefined : undefined,
    });
  }
  return out;
}

export interface RankedMetro {
  state: string;
  rank: number;
  region: string;
  midPrice: number;
  midDom: number;
  months: string[];
  monthly: { period: string; price: number; dom: number }[];
}

export function rankMarkets(rows: MarketRow[], opts: { maxPrice?: number; topN?: number; states?: string[] } = {}) {
  const maxPrice = opts.maxPrice ?? 400000;
  const topN = opts.topN ?? 5;
  const states = new Set(opts.states ?? Object.keys(STATES));
  const sfr = rows.filter((r) => r.propertyType === SFR && states.has(r.state));
  const periods = [...new Set(sfr.map((r) => r.period))].sort().reverse().slice(0, 3).sort();
  const byMetro = new Map<string, MarketRow[]>();
  for (const r of sfr) {
    if (!periods.includes(r.period)) continue;
    const k = `${r.state}|${r.region}`;
    byMetro.set(k, [...(byMetro.get(k) ?? []), r]);
  }
  const excluded: { region: string; state: string; reason: string }[] = [];
  const candidates: Omit<RankedMetro, 'rank'>[] = [];
  for (const [k, rs] of byMetro) {
    const [state, region] = k.split('|');
    if (rs.length < 3) {
      excluded.push({ region, state, reason: `Only ${rs.length}/3 months reported` });
      continue;
    }
    const sorted = rs.sort((a, b) => a.period.localeCompare(b.period));
    const midPrice = median(sorted.map((r) => r.medianSalePrice));
    const midDom = median(sorted.map((r) => r.medianDom));
    if (midPrice > maxPrice) {
      excluded.push({ region, state, reason: `Middle price $${Math.round(midPrice).toLocaleString()} > $${maxPrice.toLocaleString()}` });
      continue;
    }
    candidates.push({ state, region, midPrice, midDom, months: periods, monthly: sorted.map((r) => ({ period: r.period, price: r.medianSalePrice, dom: r.medianDom })) });
  }
  const byState: Record<string, RankedMetro[]> = {};
  for (const st of [...new Set(candidates.map((c) => c.state))].sort()) {
    byState[st] = candidates
      .filter((c) => c.state === st)
      .sort((a, b) => a.midDom - b.midDom || a.midPrice - b.midPrice)
      .slice(0, topN)
      .map((c, i) => ({ ...c, rank: i + 1 }));
  }
  return { periods, byState, excluded };
}

export function diffReleases(prev: MarketRow[], next: MarketRow[]) {
  const key = (r: MarketRow) => `${r.state}|${r.region}|${r.period}|${r.propertyType}`;
  const pm = new Map(prev.map((r) => [key(r), r]));
  const changes: { region: string; state: string; period: string; field: string; from: number; to: number }[] = [];
  for (const r of next) {
    const p = pm.get(key(r));
    if (!p) continue;
    if (p.medianSalePrice !== r.medianSalePrice) changes.push({ region: r.region, state: r.state, period: r.period, field: 'median_sale_price', from: p.medianSalePrice, to: r.medianSalePrice });
    if (p.medianDom !== r.medianDom) changes.push({ region: r.region, state: r.state, period: r.period, field: 'median_dom', from: p.medianDom, to: r.medianDom });
  }
  return changes;
}

// ---- Seed data in Redfin's published TSV layout ------------------------------
const METROS: Record<string, [string, number, number][]> = {
  // [metro, base price, base DOM]
  FL: [['Jacksonville, FL metro area', 365000, 48], ['Tampa, FL metro area', 410000, 44], ['Orlando, FL metro area', 425000, 41], ['Lakeland, FL metro area', 325000, 52], ['Ocala, FL metro area', 295000, 58], ['Port St. Lucie, FL metro area', 405000, 55], ['Tallahassee, FL metro area', 290000, 37], ['Gainesville, FL metro area', 335000, 34]],
  GA: [['Atlanta, GA metro area', 395000, 33], ['Gainesville, GA metro area', 360000, 39]],
  AL: [['Huntsville, AL metro area', 330000, 29], ['Birmingham, AL metro area', 280000, 35], ['Mobile, AL metro area', 225000, 42], ['Montgomery, AL metro area', 215000, 47]],
  WI: [['Milwaukee, WI metro area', 330000, 18], ['Madison, WI metro area', 415000, 14], ['Racine, WI metro area', 255000, 21]],
  IL: [['Chicago, IL metro area', 345000, 22], ['Rockford, IL metro area', 185000, 19]],
  CA: [['Sacramento, CA metro area', 560000, 21], ['Bakersfield, CA metro area', 390000, 23], ['Stockton, CA metro area', 495000, 25], ['Riverside, CA metro area', 600000, 30]],
  KY: [['Louisville, KY metro area', 285000, 24], ['Lexington, KY metro area', 315000, 22], ['Bowling Green, KY metro area', 280000, 31]],
  IN: [['Indianapolis, IN metro area', 290000, 20], ['Fort Wayne, IN metro area', 240000, 16], ['South Bend, IN metro area', 215000, 17], ['Evansville, IN metro area', 210000, 23], ['Gary, IN metro area', 265000, 26]],
  MI: [['Detroit, MI metro area', 260000, 19], ['Grand Rapids, MI metro area', 330000, 12], ['Lansing, MI metro area', 235000, 15], ['Ann Arbor, MI metro area', 470000, 13]],
  AR: [['Little Rock, AR metro area', 235000, 38], ['Fayetteville, AR metro area', 375000, 41], ['Fort Smith, AR metro area', 195000, 45], ['Jonesboro, AR metro area', 215000, 49]],
  DE: [['Wilmington, DE metro area', 355000, 17], ['Dover, DE metro area', 320000, 28]],
  ID: [['Boise City, ID metro area', 485000, 34], ['Idaho Falls, ID metro area', 395000, 36], ['Coeur d’Alene, ID metro area', 560000, 51]],
  IA: [['Des Moines, IA metro area', 300000, 29], ['Cedar Rapids, IA metro area', 235000, 27], ['Davenport, IA metro area', 210000, 25], ['Sioux City, IA metro area', 225000, 33], ['Ames, IA metro area', 270000, 31]],
  NE: [['Omaha, NE metro area', 315000, 11], ['Lincoln, NE metro area', 305000, 13]],
  MA: [['Boston, MA metro area', 790000, 19], ['Worcester, MA metro area', 465000, 18], ['Springfield, MA metro area', 330000, 21]],
  WV: [['Charleston, WV metro area', 190000, 44], ['Huntington, WV metro area', 185000, 46]],
  NC: [['Charlotte, NC metro area', 420000, 27], ['Raleigh, NC metro area', 465000, 26], ['Greensboro, NC metro area', 305000, 22], ['Winston-Salem, NC metro area', 285000, 24], ['Fayetteville, NC metro area', 255000, 31]],
  MO: [['Kansas City, MO metro area', 315000, 15], ['St. Louis, MO metro area', 265000, 14], ['Springfield, MO metro area', 260000, 22], ['Columbia, MO metro area', 300000, 20]],
  TN: [['Nashville, TN metro area', 495000, 33], ['Knoxville, TN metro area', 385000, 26], ['Memphis, TN metro area', 265000, 37], ['Chattanooga, TN metro area', 345000, 29], ['Clarksville, TN metro area', 320000, 35], ['Johnson City, TN metro area', 300000, 30]],
  WA: [['Spokane, WA metro area', 425000, 22], ['Tacoma, WA metro area', 580000, 15], ['Seattle, WA metro area', 870000, 11], ['Kennewick, WA metro area', 410000, 24]],
};

/** Build a release in Redfin's TSV layout. `revision` slightly revises the older months (Redfin notes figures can be revised). */
export function synthRelease(endMonth: Date, revision = 0, months = 4): string {
  const header = ['PERIOD_BEGIN', 'PERIOD_END', 'PERIOD_DURATION', 'REGION_TYPE', 'REGION', 'STATE_CODE', 'PROPERTY_TYPE', 'MEDIAN_SALE_PRICE', 'MEDIAN_DOM', 'HOMES_SOLD', 'INVENTORY'];
  const lines = [header.map((h) => `"${h}"`).join('\t')];
  for (const [st, metros] of Object.entries(METROS)) {
    for (const [name, price, dom] of metros) {
      for (let m = months - 1; m >= 0; m--) {
        const d = new Date(Date.UTC(endMonth.getUTCFullYear(), endMonth.getUTCMonth() - m, 1));
        const period = d.toISOString().slice(0, 10);
        const r = rng(`${name}|${period}`);
        const rr = rng(`${name}|${period}|rev${revision}`);
        const seasonal = 1 + 0.03 * Math.sin((d.getUTCMonth() / 12) * Math.PI * 2);
        let p = Math.round((price * seasonal * (0.96 + r.next() * 0.08)) / 500) * 500;
        let dm = Math.max(5, Math.round(dom * (0.85 + r.next() * 0.35)));
        if (revision && m >= 1 && rr.chance(0.35)) {
          p = Math.round((p * (0.985 + rr.next() * 0.03)) / 500) * 500;
          dm = Math.max(5, dm + rr.int(-3, 3));
        }
        // Smaller metros sometimes miss a month: excluded by the "all 3 months" rule.
        if (r.chance(0.025)) continue;
        const end = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
        lines.push([period, end, 30, 'metro', name, st, SFR, p, dm, r.int(80, 2400), r.int(150, 6000)].map((v) => `"${v}"`).join('\t'));
        // Other property types exist in the file and must be filtered out.
        if (r.chance(0.5)) lines.push([period, end, 30, 'metro', name, st, 'Condo/Co-op', Math.round(p * 0.7), dm - 3, r.int(20, 600), r.int(40, 900)].map((v) => `"${v}"`).join('\t'));
      }
    }
  }
  return lines.join('\n');
}
