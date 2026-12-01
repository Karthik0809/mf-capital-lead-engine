// Module 3: property score 0-100 (a signal that the owner is worth contacting, never proof
// they want to sell). Also applies the "timing by list" and "equity filter" strategies.

import type { Lead, ListType, ScoreBreakdown, Settings } from '../types';
import { clamp, daysBetween } from '../util';

export const DISTRESS_BASE: Record<ListType, number> = {
  preforeclosure: 35,
  tax_delinquent: 25,
  probate: 22,
  code_violation: 18,
  eviction: 15,
  vacant: 14, // driving for dollars: seen in person, owner unknown motivation
};

export function scoreLead(lead: Lead, settings: Settings, now = new Date().toISOString()): ScoreBreakdown {
  const parts: ScoreBreakdown['parts'] = [];
  const flags: string[] = [];
  // Closed signals (e.g. a dismissed foreclosure) no longer count.
  const open = lead.signals.filter((s) => !s.closedReason);
  const lists = [...new Set(open.map((s) => s.listType))];
  if (!lists.length) return { total: 0, parts, flags: lead.signals.length ? ['all_signals_closed'] : ['no_signals'] };

  const top = lists.reduce((a, b) => (DISTRESS_BASE[a] >= DISTRESS_BASE[b] ? a : b));
  parts.push({ factor: 'Distress type', points: DISTRESS_BASE[top], note: top.replace('_', ' ') });

  if (lists.length > 1) {
    parts.push({ factor: 'List stacking', points: 10 * (lists.length - 1), note: `${lists.length} lists (+10 per extra list)` });
    flags.push('stacked');
  }

  const isPF = lists.includes('preforeclosure');
  if (lead.equityPct != null) {
    if (lead.equityPct >= 50) parts.push({ factor: 'Equity', points: 20, note: `${lead.equityPct}% est. equity` });
    else if (lead.equityPct >= settings.buyBox.minEquityPct) parts.push({ factor: 'Equity', points: 12, note: `${lead.equityPct}% est. equity` });
    else {
      parts.push({ factor: 'Equity', points: 0, note: `${lead.equityPct}% < ${settings.buyBox.minEquityPct}% filter` });
      flags.push(isPF ? 'low_equity_manual_check' : 'low_equity_skip');
    }
  } else {
    flags.push('equity_unknown');
  }

  if (lead.absentee) parts.push({ factor: 'Absentee owner', points: 10, note: 'Mailing address ≠ property' });

  if (lead.estValue != null) {
    const { minValue, maxValue } = settings.buyBox;
    if (lead.estValue >= minValue && lead.estValue <= maxValue) parts.push({ factor: 'Price range', points: 10, note: 'Inside buy box' });
    else {
      parts.push({ factor: 'Price range', points: -15, note: 'Outside buy box' });
      flags.push('out_of_buy_box');
    }
  }
  if (!settings.buyBox.propertyTypes.includes(lead.propertyType)) flags.push('out_of_buy_box');

  // Urgency: deadlines motivate sellers.
  const soonest = open
    .filter((s) => s.saleDate)
    .map((s) => daysBetween(now, s.saleDate!))
    .filter((d) => d >= 0)
    .sort((a, b) => a - b)[0];
  if (soonest != null) {
    const pts = soonest <= 30 ? 12 : soonest <= 60 ? 8 : 4;
    parts.push({ factor: 'Sale deadline', points: pts, note: `Auction/tax sale in ${Math.round(soonest)} days` });
  }
  const freshest = Math.min(...open.map((s) => daysBetween(s.filingDate, now)));
  if (freshest <= 7) parts.push({ factor: 'Fresh filing', points: 5, note: `${Math.round(freshest)} day(s) old` });

  if (lead.protectedRecord) flags.push('protected_record');

  const total = clamp(Math.round(parts.reduce((s, p) => s + p.points, 0)), 0, 100);
  return { total, parts, flags };
}

/** Timing by list: when outreach should start for this lead. */
export function outreachStart(lead: Lead): string | undefined {
  const probate = lead.signals.filter((s) => s.listType === 'probate');
  const others = lead.signals.filter((s) => s.listType !== 'probate');
  if (probate.length && !others.length) {
    const filed = probate.map((s) => new Date(s.filingDate).getTime()).sort()[0];
    return new Date(filed + 30 * 86400000).toISOString(); // probate: 30-60 days after filing, gently
  }
  return undefined;
}
