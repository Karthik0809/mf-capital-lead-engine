// Module 13: Market Scout (Agent 1). Ranks U.S. metros monthly on the plan's weighted factors and
// applies the state compliance filter (Approved / Restricted / Excluded: excluded states are never
// recommended). Price, liquidity and supply come from the Redfin release; population growth,
// investor activity and distress supply are stand-ins for the Census and housing datasets.

import { STATES } from './geo';
import { median, rng } from './util';
import { SFR, type MarketRow } from './markets';
import type { Lead } from './types';

export const SCOUT_WEIGHTS = [
  { key: 'population', label: 'Population growth (1-yr & 5-yr)', max: 25 },
  { key: 'price', label: 'Median price ($150k–$350k screen)', max: 25 },
  { key: 'investor', label: 'Investor & cash-buyer activity', max: 20 },
  { key: 'liquidity', label: 'Liquidity (DOM, inventory, sales)', max: 15 },
  { key: 'distress', label: 'Distressed-property supply', max: 10 },
  { key: 'regulation', label: 'Wholesaling regulation', max: 5 },
] as const;

// Counties that make up each metro (from the plan's target-market table where listed).
const COUNTIES: Record<string, string[]> = {
  Jacksonville: ['Duval'], Tampa: ['Hillsborough'], Orlando: ['Orange'], Lakeland: ['Polk'], Ocala: ['Marion'], 'Port St. Lucie': ['St. Lucie'], Tallahassee: ['Leon'], Gainesville: ['Alachua', 'Hall'],
  Atlanta: ['Cobb', 'Coweta'], Huntsville: ['Madison', 'Limestone'], Birmingham: ['Jefferson', 'Shelby'], Mobile: ['Mobile'], Montgomery: ['Montgomery'], Milwaukee: ['Milwaukee', 'Waukesha'], Madison: ['Dane'],
  Racine: ['Racine', 'Kenosha'], Chicago: ['Cook', 'DuPage'], Rockford: ['Winnebago'], Sacramento: ['Sacramento'], Bakersfield: ['Kern'], Stockton: ['San Joaquin'], Riverside: ['Riverside'], Louisville: ['Jefferson'],
  Lexington: ['Fayette'], 'Bowling Green': ['Warren'], Indianapolis: ['Marion'], 'Fort Wayne': ['Allen'], 'South Bend': ['St. Joseph'], Evansville: ['Vanderburgh'], Gary: ['Lake', 'Porter'], Detroit: ['Wayne', 'Macomb'],
  'Grand Rapids': ['Kent'], Lansing: ['Ingham', 'Eaton'], 'Ann Arbor': ['Washtenaw'], 'Little Rock': ['Pulaski'], Fayetteville: ['Washington', 'Benton', 'Cumberland'], 'Fort Smith': ['Sebastian'], Jonesboro: ['Craighead'],
  Wilmington: ['New Castle'], Dover: ['Kent'], 'Boise City': ['Ada', 'Canyon'], 'Idaho Falls': ['Bonneville'], 'Coeur d’Alene': ['Kootenai'], 'Des Moines': ['Polk', 'Warren', 'Dallas'], 'Cedar Rapids': ['Linn'],
  Davenport: ['Scott'], 'Sioux City': ['Woodbury'], Ames: ['Story'], Omaha: ['Douglas'], Lincoln: ['Lancaster'], Boston: ['Suffolk'], Worcester: ['Worcester'], Springfield: ['Hampden', 'Greene', 'Christian'],
  Charleston: ['Kanawha'], Huntington: ['Cabell', 'Wayne'], Charlotte: ['Mecklenburg'], Raleigh: ['Wake', 'Durham'], Greensboro: ['Guilford'], 'Winston-Salem': ['Forsyth'], 'Kansas City': ['Jackson', 'Clay'],
  'St. Louis': ['St. Louis City'], Columbia: ['Boone'], Nashville: ['Davidson'], Knoxville: ['Knox'], Memphis: ['Shelby'], Chattanooga: ['Hamilton'], Clarksville: ['Montgomery'], 'Johnson City': ['Washington', 'Carter'],
  Spokane: ['Spokane'], Tacoma: ['Pierce'], Seattle: ['King'], Kennewick: ['Benton'],
};

const cityOf = (region: string) => region.replace(/, [A-Z]{2} metro area$/, '');
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

function scoreRelease(rows: MarketRow[]) {
  const sfr = rows.filter((r) => r.propertyType === SFR && STATES[r.state]);
  const periods = [...new Set(sfr.map((r) => r.period))].sort().slice(-3);
  const by = new Map<string, MarketRow[]>();
  for (const r of sfr) if (periods.includes(r.period)) by.set(`${r.state}|${r.region}`, [...(by.get(`${r.state}|${r.region}`) ?? []), r]);
  const out = [];
  for (const [k, rs] of by) {
    if (rs.length < 3) continue;
    const [state, region] = k.split('|');
    const price = median(rs.map((r) => r.medianSalePrice));
    const dom = median(rs.map((r) => r.medianDom));
    const sold = median(rs.map((r) => r.homesSold ?? 0));
    const inv = median(rs.map((r) => r.inventory ?? 0));
    const g = rng(`scout:${region}`);
    const pop1 = -0.4 + g.next() * 3.6; // % per year (Census estimate stand-in)
    const pop5 = pop1 * 4 + (g.next() - 0.4) * 3;
    const investor = 0.1 + g.next() * 0.22; // share of sales to investors / cash buyers
    const distress = 0.2 + g.next() * 0.8; // index of distressed supply
    const status = STATES[state].marketStatus;
    const monthsSupply = sold ? inv / sold : 6;
    const parts = {
      population: Math.round(25 * (0.6 * clamp01((pop1 + 0.5) / 4) + 0.4 * clamp01((pop5 + 2) / 16))),
      price: Math.round(price >= 150000 && price <= 350000 ? 25 - Math.abs(price - 240000) / 18000 : Math.max(0, 14 - Math.abs(price < 150000 ? 150000 - price : price - 350000) / 9000)),
      investor: Math.round(20 * clamp01((investor - 0.1) / 0.22)),
      liquidity: Math.round(15 * (0.6 * clamp01((70 - dom) / 60) + 0.4 * clamp01((8 - monthsSupply) / 6))),
      distress: Math.round(10 * distress),
      regulation: status === 'approved' ? 5 : status === 'restricted' ? 2 : 0,
    };
    const score = Object.values(parts).reduce((a, b) => a + b, 0);
    out.push({ region, city: cityOf(region), state, status, price, dom, pop1: Math.round(pop1 * 10) / 10, pop5: Math.round(pop5 * 10) / 10, investor: Math.round(investor * 100), monthsSupply: Math.round(monthsSupply * 10) / 10, parts, score, counties: COUNTIES[cityOf(region)] ?? [] });
  }
  return { periods, rows: out.sort((a, b) => b.score - a.score) };
}

export function marketScout(latest: MarketRow[], previous: MarketRow[] | undefined, leads: Lead[]) {
  const cur = scoreRelease(latest);
  const prev = previous ? scoreRelease(previous) : null;
  const prevRank = new Map(prev?.rows.filter((r) => r.status !== 'excluded').map((r, i) => [r.region, { rank: i + 1, score: r.score }]) ?? []);
  const eligible = cur.rows.filter((r) => r.status !== 'excluded');
  const ranked = eligible.map((r, i) => {
    const p = prevRank.get(r.region);
    return { ...r, rank: i + 1, move: p ? p.rank - (i + 1) : null, delta: p ? r.score - p.score : null };
  });
  const top20 = ranked.slice(0, 20);
  const emerging = ranked.filter((r) => r.rank > 10 && r.delta != null).sort((a, b) => (b.delta ?? 0) - (a.delta ?? 0) || a.rank - b.rank).slice(0, 5);
  const avoid = cur.rows
    .filter((r) => r.status === 'excluded' || r.price > 450000 || r.score < 40)
    .map((r) => ({ region: r.region, state: r.state, score: r.score, reason: r.status === 'excluded' ? 'State excluded by the compliance filter' : r.price > 450000 ? `Middle price $${Math.round(r.price / 1000)}k: too expensive for wholesale buyers` : 'Low overall score' }))
    .slice(0, 8);
  // Best ZIPs come from our own pipeline where we have it (the Florida pilot).
  const zipStats = new Map<string, { zip: string; county: string; n: number; sum: number; stacked: number }>();
  for (const l of leads.filter((x) => x.state === 'FL' && x.enriched)) {
    const z = zipStats.get(l.zip) ?? { zip: l.zip, county: l.county, n: 0, sum: 0, stacked: 0 };
    z.n++;
    z.sum += l.score?.total ?? 0;
    if (new Set(l.signals.map((x) => x.listType)).size > 1) z.stacked++;
    zipStats.set(l.zip, z);
  }
  const bestZips = [...zipStats.values()].map((z) => ({ ...z, avg: Math.round(z.sum / z.n) })).sort((a, b) => b.avg * Math.log(1 + b.n) - a.avg * Math.log(1 + a.n)).slice(0, 6);
  const stateFilter = Object.values(STATES).map((s) => ({ code: s.code, name: s.name, status: s.marketStatus, wave: s.wave, note: s.outreachHold ?? s.blockSmsToResidents ?? s.disclosureRequired ?? '' }));
  return { periods: cur.periods, weights: SCOUT_WEIGHTS, top20, emerging, avoid, bestZips, stateFilter, considered: cur.rows.length };
}
