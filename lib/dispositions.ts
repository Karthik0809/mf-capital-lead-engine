// Module 12: dispositions (Agent 4). Segments the opted-in buyer list by area, price,
// rehab appetite and property type; drafts the deal sheet (marketing the CONTRACT, not
// the property); tracks the buyer deposit through assignment and close.

import { addAlert, getSettings } from './ctx';
import type { Store } from './store';
import type { Buyer, Deal, Lead, Underwriting } from './types';
import { daysBetween, money, uid } from './util';

export function matchBuyers(deal: Pick<Deal, 'county' | 'state' | 'assignmentPrice'>, repairs: number, buyers: Buyer[], now = new Date()) {
  return buyers
    .map((b) => {
      const reasons: string[] = [];
      let score = 0;
      if (!b.optedIn) return { buyer: b, score: 0, reasons: ['Not opted in to deal emails'] };
      if (b.state !== deal.state || !b.counties.includes(deal.county)) return { buyer: b, score: 0, reasons: ['Outside buy area'] };
      score += 40;
      reasons.push(`Buys in ${deal.county}`);
      if (deal.assignmentPrice >= b.minPrice && deal.assignmentPrice <= b.maxPrice) {
        score += 25;
        reasons.push('Price in range');
      } else if (deal.assignmentPrice <= b.maxPrice * 1.08) {
        score += 10;
        reasons.push('Slightly above max');
      } else return { buyer: b, score: 0, reasons: ['Price above range'] };
      if (repairs <= b.maxRehab) {
        score += 20;
        reasons.push(`Rehab ${money(repairs)} ≤ ${money(b.maxRehab)}`);
      } else score += 5;
      const idle = daysBetween(b.lastActive, now.toISOString());
      score += idle <= 14 ? 10 : idle <= 45 ? 5 : 0;
      score += Math.min(5, b.dealsClosed);
      return { buyer: b, score, reasons };
    })
    .filter((m) => m.score > 0)
    .sort((a, b) => b.score - a.score);
}

export function dealSheet(lead: Lead, uw: Underwriting, deal: Deal, phone: string): string {
  const cap = (x: string) => x.toLowerCase().replace(/\b\w/g, (m) => m.toUpperCase());
  const walk = new Date(Date.now() + 3 * 86400000);
  const close = new Date(Date.now() + 21 * 86400000);
  return `Subject: Off-market ${lead.beds}/${lead.baths} in ${cap(lead.city)}: ${money(deal.assignmentPrice)}

${cap(lead.address)}, ${cap(lead.city)} ${lead.zip}
${lead.beds} bed / ${lead.baths} bath, ${lead.sqft?.toLocaleString()} sq ft, built ${lead.yearBuilt}
Asking: ${money(deal.assignmentPrice)} · Estimated after-repair value: ${money(uw.arv)} · Estimated repairs: ${money(uw.repairTotal)}
Walkthrough: ${walk.toDateString()} 10:00 AM
Assignment of contract, cash or hard money, closing by ${close.toDateString()}.
Reply or call Reed at ${phone} to lock it up. First signed assignment and deposit wins.`;
}

export async function approveOffer(s: Store, uwId: string, contractPrice?: number) {
  const uw = (await s.get<Underwriting>('underwriting', uwId))!;
  const lead = (await s.get<Lead>('leads', uw.leadId))!;
  const settings = await getSettings(s);
  uw.status = 'approved';
  await s.put('underwriting', uw);
  const price = contractPrice ?? (uw.sellerAsk != null && uw.sellerAsk <= uw.mao ? Math.min(uw.sellerAsk, uw.mao) : uw.openingOffer);
  const deal: Deal = {
    id: uid('deal'), leadId: lead.id, address: lead.address, county: lead.county, state: lead.state,
    contractPrice: price, assignmentPrice: price + settings.assignmentFee, fee: settings.assignmentFee,
    status: 'marketing', channel: lead.firstTouch.channel, sourcePartner: lead.firstTouch.sourcePartner,
    contractedAt: new Date().toISOString(), marketingCost: 0,
  };
  const buyers = await s.all<Buyer>('buyers');
  const matches = matchBuyers(deal, uw.repairTotal, buyers);
  if (!matches.length) {
    deal.status = 'under_contract';
    await addAlert(s, { level: 'warning', title: `No active buyers for ${lead.county}`, body: 'Buyers-list-first rule: do not market this county until buyers are sourced.', leadId: lead.id });
  }
  deal.dealSheet = dealSheet(lead, uw, deal, settings.reedPhone);
  await s.put('deals', deal);
  lead.dealId = deal.id;
  lead.status = 'under_contract';
  await s.put('leads', lead);
  return { deal, matches: matches.slice(0, 8) };
}

export async function recordDeposit(s: Store, dealId: string, buyerId: string, amount: number) {
  const deal = (await s.get<Deal>('deals', dealId))!;
  deal.buyerId = buyerId;
  deal.deposit = amount;
  deal.status = 'assigned';
  await s.put('deals', deal);
  const lead = await s.get<Lead>('leads', deal.leadId);
  if (lead) await s.put('leads', { ...lead, status: 'assigned' });
  return deal;
}

export async function closeDeal(s: Store, dealId: string) {
  const deal = (await s.get<Deal>('deals', dealId))!;
  deal.status = 'closed';
  deal.closedAt = new Date().toISOString();
  await s.put('deals', deal);
  const lead = await s.get<Lead>('leads', deal.leadId);
  if (lead) await s.put('leads', { ...lead, status: 'closed' });
  return deal;
}
