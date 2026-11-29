// Module 8: underwriting & offer prep. Comps-weighted ARV, repair estimate from the
// seller's own condition answers, MAO = ARV × 70% − repairs − fee, plus a novation option.
// Reed verifies comps, title and repairs before any offer goes out.

import { addTask, getSettings } from './ctx';
import { addressLine, taxRoll, type Parcel } from './connectors/florida';
import type { Store } from './store';
import type { Lead, QualAnswers, Underwriting } from './types';
import { daysBetween, median, round, uid, weightedMedian } from './util';

export const ITEM_COST: Record<string, number> = {
  roof: 12000, hvac: 7500, foundation: 18000, plumbing: 6500, electrical: 5500, water_damage: 8000,
  mold: 7000, kitchen: 15000, bathroom: 7000, windows: 6000, flooring: 5000, termites: 2500, fire_damage: 25000, paint: 0,
};
const BASE_PSF: Record<string, number> = { none: 5, light: 12, moderate: 22, heavy: 38 };

export function selectComps(subject: Pick<Lead, 'county' | 'zip' | 'sqft' | 'beds' | 'parcelId'>, roll: Parcel[] = taxRoll(), now = new Date()) {
  const sq = subject.sqft || 1400;
  const pool = roll.filter(
    (p) => p.county === subject.county && p.propertyType === 'SFR' && p.renovatedSale && p.parcelId !== subject.parcelId &&
      daysBetween(p.lastSaleDate, now.toISOString()) <= 180 && Math.abs(p.sqft - sq) / sq <= 0.35 && Math.abs(p.beds - (subject.beds ?? 3)) <= 1
  );
  // Same-ZIP comps first; widen to the county only when the ZIP has fewer than 3 sales.
  const sameZip = pool.filter((p) => p.zip === subject.zip);
  const use = sameZip.length >= 3 ? sameZip : pool;
  return use
    .map((p) => {
      const age = daysBetween(p.lastSaleDate, now.toISOString());
      const w = (1 - age / 365) * (1 - Math.abs(p.sqft - sq) / sq) * (p.beds === subject.beds ? 1 : 0.8) * (p.zip === subject.zip ? 1.25 : 1);
      return { address: `${addressLine(p)}, ${p.zip}`, soldPrice: p.lastSalePrice, soldDate: p.lastSaleDate, sqft: p.sqft, beds: p.beds, ppsf: Math.round(p.lastSalePrice / p.sqft), weight: Number(w.toFixed(3)) };
    })
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 6);
}

export function estimateRepairs(a: QualAnswers | undefined, sqft: number, yearBuilt?: number) {
  const level = a?.condition?.level ?? 'moderate';
  const lines: { item: string; cost: number }[] = [];
  lines.push({ item: `Base rehab (${level}${a?.condition ? '' : ', assumed: not yet answered'}) @ $${BASE_PSF[level]}/sqft`, cost: Math.round(BASE_PSF[level] * sqft) });
  for (const it of a?.condition?.items ?? []) if (ITEM_COST[it]) lines.push({ item: it.replace('_', ' '), cost: ITEM_COST[it] });
  const sub = lines.reduce((s, l) => s + l.cost, 0);
  if (yearBuilt && yearBuilt < 1970) lines.push({ item: `Pre-1970 contingency (built ${yearBuilt}) +10%`, cost: Math.round(sub * 0.1) });
  if (a?.occupancy === 'tenant') lines.push({ item: 'Tenant turnover / cash-for-keys', cost: 2500 });
  const total = round(lines.reduce((s, l) => s + l.cost, 0), 500);
  return { lines, total };
}

export function computeOffer(arv: number, repairs: number, fee: number, pct = 0.7) {
  const mao = Math.max(0, round(arv * pct - repairs - fee, 500));
  const openingOffer = Math.max(0, Math.floor((mao * 0.92) / 1000) * 1000);
  return { mao, openingOffer };
}

export async function underwrite(s: Store, leadId: string): Promise<Underwriting> {
  const lead = (await s.get<Lead>('leads', leadId))!;
  const settings = await getSettings(s);
  const comps = selectComps(lead);
  const sqft = lead.sqft || 1400;
  let arv: number;
  let conf: Underwriting['arvConfidence'];
  if (comps.length >= 3) {
    const ppsf = weightedMedian(comps.map((c) => c.ppsf), comps.map((c) => c.weight));
    arv = round(ppsf * sqft, 1000);
    const vals = comps.map((c) => c.ppsf);
    const m = median(vals);
    const cv = Math.sqrt(vals.reduce((s2, v) => s2 + (v - m) ** 2, 0) / vals.length) / m;
    conf = comps.length >= 5 && cv < 0.15 ? 'high' : 'medium';
    // Sanity check against the assessed value: a comp set this far off usually means mismatched comps.
    if (lead.estValue && (arv / lead.estValue > 1.6 || arv / lead.estValue < 0.8)) conf = 'low';
  } else {
    arv = round((lead.estValue ?? 150000) * 1.15, 1000);
    conf = 'low';
  }
  const a = lead.qualification?.answers;
  const rep = estimateRepairs(a, sqft, lead.yearBuilt);
  const { mao, openingOffer } = computeOffer(arv, rep.total, settings.assignmentFee, settings.maoPct);
  const cosmetic = Math.round(BASE_PSF.light * sqft);
  const listPrice = round(arv * 0.97, 1000);
  const ourFeeNov = 15000;
  const sellerNet = round(listPrice - listPrice * 0.08 - cosmetic - ourFeeNov, 500);
  const ask = a?.askingPrice ?? null;
  const spread = ask == null ? null : mao - ask;
  let recommendation: string;
  const ratio = lead.estValue ? arv / lead.estValue : 1;
  const sanity = conf === 'low' && lead.estValue ? ` ARV is ${ratio.toFixed(2)}× assessed value: Reed to verify comps in person before offering.` : '';
  if (ask == null) recommendation = `Seller open to offer: open at $${openingOffer.toLocaleString()}, walk-away MAO $${mao.toLocaleString()}.`;
  else if (ask <= mao) recommendation = `Wholesale: ask $${ask.toLocaleString()} is inside MAO ($${spread!.toLocaleString()} cushion). Offer $${Math.min(openingOffer, ask).toLocaleString()}.`;
  else if (ask <= sellerNet) recommendation = `Ask exceeds MAO by $${(-spread!).toLocaleString()}. Present novation: seller nets ~$${sellerNet.toLocaleString()} in ~75 days vs our cash MAO $${mao.toLocaleString()}.`;
  else recommendation = `Gap of $${(ask - mao).toLocaleString()} over MAO and above novation net: present both options, else nurture (WARM).`;
  recommendation += sanity;
  const uw: Underwriting = {
    id: uid('uw'), leadId, at: new Date().toISOString(), comps, arv, arvConfidence: conf, repairs: rep.lines, repairTotal: rep.total,
    fee: settings.assignmentFee, mao, openingOffer, novation: { listPrice, sellerNet, ourFee: ourFeeNov, days: 75 }, sellerAsk: ask, spread, recommendation, status: 'pending_reed',
  };
  await s.put('underwriting', uw);
  lead.underwritingId = uw.id;
  await s.put('leads', lead);
  await addTask(s, { leadId, type: 'approve_offer', title: `Reed: verify comps/title/repairs and approve offer on ${lead.address} (MAO $${mao.toLocaleString()})`, due: new Date(Date.now() + 3600000).toISOString(), priority: 400 });
  return uw;
}
