// Module 14: KPI tracking. Headline metric = cost per qualified seller appointment.

import type { Store } from './store';
import type { Deal, Lead, Message, RawRecord } from './types';
import { SMS_VARIANTS, EMAIL_SUBJECTS } from './templates';
import { median } from './util';

export const CHANNEL_UNIT_COST: Record<string, number> = { email: 0.003, sms: 0.015, mail: 0.68, call: 1.1, ai_voice: 0.12 };

export async function computeKpis(s: Store) {
  const [leads, raw, msgs, deals, spend, supp] = await Promise.all([
    s.all<Lead>('leads'), s.all<RawRecord>('raw'), s.all<Message>('messages'), s.all<Deal>('deals'),
    s.all<{ id: string; month: string; module: string; amount: number }>('spend'), s.all<{ id: string; leadId?: string }>('suppression'),
  ]);
  const sent = msgs.filter((m) => m.direction === 'outbound' && (m.status === 'sent' || m.status === 'queued'));
  const inbound = msgs.filter((m) => m.direction === 'inbound');
  const contactedLeads = new Set(sent.map((m) => m.leadId));
  const respondedLeads = new Set(inbound.map((m) => m.leadId));
  const optOutLeads = new Set(supp.map((x) => x.leadId).filter(Boolean));
  const appts = leads.filter((l) => l.appointment);
  const month = new Date().toISOString().slice(0, 7);
  const dataSpend = spend.filter((x) => x.month === month).reduce((a, x) => a + x.amount, 0);
  const channelSpend: Record<string, number> = {};
  for (const m of sent) channelSpend[m.channel] = (channelSpend[m.channel] ?? 0) + (CHANNEL_UNIT_COST[m.channel] ?? 0);
  const totalSpend = dataSpend + Object.values(channelSpend).reduce((a, b) => a + b, 0);

  const channels = ['email', 'sms', 'mail', 'call'].map((ch) => {
    const chSent = sent.filter((m) => m.channel === ch);
    const chLeads = new Set(chSent.map((m) => m.leadId));
    const replied = [...chLeads].filter((id) => inbound.some((i) => i.leadId === id && i.channel === ch)).length;
    const opted = [...chLeads].filter((id) => optOutLeads.has(id)).length;
    const chAppts = appts.filter((l) => chLeads.has(l.id)).length;
    return {
      channel: ch, sent: chSent.length, leads: chLeads.size, replied, responseRate: chLeads.size ? replied / chLeads.size : 0,
      optOutRate: chLeads.size ? opted / chLeads.size : 0, spend: channelSpend[ch] ?? 0, appointments: chAppts,
      costPerAppt: chAppts ? (channelSpend[ch] ?? 0) / chAppts : null,
    };
  });

  const variants = [...SMS_VARIANTS.map((v) => v.id), ...EMAIL_SUBJECTS.map((v) => v.id)].map((id) => {
    const vs = sent.filter((m) => m.variant === id);
    const ls = new Set(vs.map((m) => m.leadId));
    const rep = [...ls].filter((l) => inbound.some((i) => i.leadId === l)).length;
    return { id, sent: vs.length, replies: rep, rate: ls.size ? rep / ls.size : 0 };
  });

  const closed = deals.filter((d) => d.status === 'closed');
  const now = Date.now();
  const trailing3 = closed.filter((d) => d.closedAt && now - new Date(d.closedAt).getTime() < 92 * 86400000).reduce((a, d) => a + d.fee, 0);
  const revenueByMonth: Record<string, number> = {};
  for (const d of closed) if (d.closedAt) revenueByMonth[d.closedAt.slice(0, 7)] = (revenueByMonth[d.closedAt.slice(0, 7)] ?? 0) + d.fee;
  const bySourcePartner: Record<string, { deals: number; fees: number }> = {};
  for (const d of deals) {
    const p = (bySourcePartner[d.sourcePartner] ??= { deals: 0, fees: 0 });
    p.deals++;
    if (d.status === 'closed') p.fees += d.fee;
  }
  const byChannelDeals: Record<string, { deals: number; fees: number; cost: number }> = {};
  for (const d of closed) {
    const c = (byChannelDeals[d.channel] ??= { deals: 0, fees: 0, cost: 0 });
    c.deals++;
    c.fees += d.fee;
    c.cost += d.marketingCost;
  }
  const daysToClose = closed.filter((d) => d.closedAt).map((d) => (new Date(d.closedAt!).getTime() - new Date(d.contractedAt).getTime()) / 86400000);

  const funnel = [
    { stage: 'Records pulled', n: raw.length },
    { stage: 'Matched leads (SFR)', n: leads.length },
    { stage: 'Skip-traced (hit)', n: leads.filter((l) => l.skipTrace?.hit).length },
    { stage: 'Contacted', n: contactedLeads.size },
    { stage: 'Responded', n: respondedLeads.size },
    { stage: 'Qualified appointment', n: appts.length },
    { stage: 'Under contract', n: deals.filter((d) => d.status !== 'cancelled' && !d.id.startsWith('hist')).length },
  ];
  const statusCounts: Record<string, number> = {};
  for (const l of leads) statusCounts[l.status] = (statusCounts[l.status] ?? 0) + 1;

  return {
    headline: {
      costPerQualifiedAppt: appts.length ? totalSpend / appts.length : null,
      totalSpend, dataSpend, appointments: appts.length,
      hotLeads: leads.filter((l) => l.status === 'hot' || l.qualification?.classification === 'HOT').length,
      responseRate: contactedLeads.size ? respondedLeads.size / contactedLeads.size : 0,
      optOutRate: contactedLeads.size ? optOutLeads.size / contactedLeads.size : 0,
      avgFee: closed.length ? closed.reduce((a, d) => a + d.fee, 0) / closed.length : 0,
      avgDaysToClose: daysToClose.length ? daysToClose.reduce((a, b) => a + b, 0) / daysToClose.length : 0,
      trailing3MonthRevenue: trailing3,
      apptToContract: appts.length ? deals.filter((d) => !d.id.startsWith('hist')).length / appts.length : 0,
    },
    funnel, channels, variants, revenueByMonth, bySourcePartner, byChannelDeals, statusCounts,
  };
}

export interface Outcome { id: string; score: number; contracted: boolean; at: string }

/** Recalibrate the HOT threshold from actual contract results (plan: after the first 50 qualified conversations). */
export function calibrate(outcomes: Outcome[], current = 80) {
  const curve: { t: number; precision: number; recall: number; f1: number; flagged: number }[] = [];
  const positives = outcomes.filter((o) => o.contracted).length;
  for (let t = 40; t <= 95; t++) {
    const flagged = outcomes.filter((o) => o.score >= t);
    const tp = flagged.filter((o) => o.contracted).length;
    const precision = flagged.length ? tp / flagged.length : 0;
    const recall = positives ? tp / positives : 0;
    const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
    curve.push({ t, precision, recall, f1, flagged: flagged.length });
  }
  const best = curve.reduce((a, b) => (b.f1 > a.f1 + 1e-9 || (Math.abs(b.f1 - a.f1) < 1e-9 && b.t > a.t) ? b : a));
  const cur = curve.find((c) => c.t === current)!;
  return { n: outcomes.length, positives, ready: outcomes.length >= 50, suggested: best.t, best, current: cur, curve };
}

// ---------------------------------------------------------------------------
// Speed to lead: "any reply or ad form gets an AI text within 60 seconds and a human call within
// 5 minutes during business hours". Phase 1 checkpoint: 90% of Meta leads contacted within 5 min.
export async function speedToLead(s: Store) {
  const [leads, msgs] = await Promise.all([s.all<Lead>('leads'), s.all<Message>('messages')]);
  const inbound = leads.filter((l) => l.firstTouch.channel === 'meta_ads');
  const firsts = inbound.map((l) => {
    const m = msgs.filter((x) => x.leadId === l.id && x.direction === 'outbound' && x.author === 'ai_agent').sort((a, b) => a.at.localeCompare(b.at))[0];
    const ms = m ? Number(m.meta?.speedToLeadMs ?? new Date(m.at).getTime() - new Date(l.firstTouch.at).getTime()) : null;
    return { lead: l.id, ms, status: m?.status };
  });
  const answered = firsts.filter((f) => f.ms != null);
  const within5 = answered.filter((f) => (f.ms as number) <= 5 * 60000).length;
  const replyLat = msgs.filter((m) => m.author === 'ai_agent' && typeof m.meta?.latencyMs === 'number').map((m) => m.meta!.latencyMs as number);
  return {
    metaLeads: inbound.length, contactedWithin5m: within5, pct: inbound.length ? within5 / inbound.length : 0,
    medianFirstTouchSec: answered.length ? median(answered.map((f) => (f.ms as number) / 1000)) : null,
    medianReplySec: replyLat.length ? median(replyLat.map((x) => x / 1000)) : null,
    queuedForQuietHours: firsts.filter((f) => f.status === 'queued').length,
    checkpointMet: inbound.length > 0 && within5 / inbound.length >= 0.9,
  };
}

// A/B testing: "rotate the five text versions and two email subjects; report reply rate weekly;
// keep the winner". A winner is declared only with enough sends and a clear gap (two-proportion z-test).
export async function abReport(s: Store) {
  const msgs = await s.all<Message>('messages');
  const inbound = msgs.filter((m) => m.direction === 'inbound');
  const firstSends = new Map<string, Message>();
  for (const m of msgs.filter((x) => x.variant && x.direction === 'outbound' && x.status === 'sent').sort((a, b) => a.at.localeCompare(b.at))) {
    const k = `${m.leadId}|${m.channel}`;
    if (!firstSends.has(k)) firstSends.set(k, m);
  }
  const group = (ids: string[], label: string) => {
    const arms = ids.map((id) => {
      const sends = [...firstSends.values()].filter((m) => m.variant === id);
      const replies = sends.filter((m) => inbound.some((i) => i.leadId === m.leadId && i.at > m.at && new Date(i.at).getTime() - new Date(m.at).getTime() < 14 * 86400000)).length;
      return { id, sent: sends.length, replies, rate: sends.length ? replies / sends.length : 0 };
    });
    const best = [...arms].sort((a, b) => b.rate - a.rate)[0];
    const rest = arms.filter((a) => a !== best);
    const pool = rest.reduce((x, a) => ({ n: x.n + a.sent, r: x.r + a.replies }), { n: 0, r: 0 });
    let verdict = 'Keep testing: not enough sends yet';
    let z = 0;
    if (best && best.sent >= 30 && pool.n >= 30) {
      const p2 = pool.r / pool.n;
      const p = (best.replies + pool.r) / (best.sent + pool.n);
      const se = Math.sqrt(p * (1 - p) * (1 / best.sent + 1 / pool.n));
      z = se ? (best.rate - p2) / se : 0;
      verdict = z >= 1.96 ? `Keep the winner: ${best.id} (significant at 95%)` : `${best.id} leads, but the gap isn't significant yet: keep rotating`;
    }
    return { label, arms, leader: best?.id, z: Math.round(z * 100) / 100, verdict };
  };
  return { email: group(EMAIL_SUBJECTS.map((v) => v.id), 'Email subject lines'), sms: group(SMS_VARIANTS.map((v) => v.id), 'First-touch texts (opted-in only)') };
}

// Monthly Split Statement inputs: closed fees by Source Partner, costs, and trailing 3-month
// revenue against the profit-split tiers (tier thresholds come from the Revenue Split Agreement
// and are configurable in settings; the defaults are placeholders).
export const DEFAULT_TIERS = [
  { upTo: 40000, reedPct: 50, chasePct: 50 },
  { upTo: 80000, reedPct: 50, chasePct: 50 },
  { upTo: Infinity, reedPct: 50, chasePct: 50 },
];

export async function splitStatement(s: Store, month: string, tiers = DEFAULT_TIERS) {
  const [deals, spend] = await Promise.all([s.all<Deal>('deals'), s.all<{ id: string; month: string; module: string; amount: number; note?: string }>('spend')]);
  const closed = deals.filter((d) => d.status === 'closed' && d.closedAt?.startsWith(month)).sort((a, b) => (a.closedAt ?? '').localeCompare(b.closedAt ?? ''));
  const gross = closed.reduce((a, d) => a + d.fee, 0);
  const dealMarketing = closed.reduce((a, d) => a + d.marketingCost, 0);
  const tools = spend.filter((x) => x.month === month).reduce((a, x) => a + x.amount, 0);
  const end = new Date(`${month}-01T00:00:00Z`);
  const from = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - 2, 1)).toISOString().slice(0, 7);
  const trailing = deals.filter((d) => d.status === 'closed' && d.closedAt && d.closedAt.slice(0, 7) >= from && d.closedAt.slice(0, 7) <= month).reduce((a, d) => a + d.fee, 0);
  const tierIx = tiers.findIndex((t) => trailing <= t.upTo);
  const tier = tiers[tierIx];
  const net = gross - dealMarketing - tools;
  const byPartner: Record<string, { deals: number; fees: number }> = {};
  for (const d of closed) {
    const p = (byPartner[d.sourcePartner] ??= { deals: 0, fees: 0 });
    p.deals++;
    p.fees += d.fee;
  }
  return {
    month, deals: closed.map((d) => ({ id: d.id, address: d.address, county: d.county, closedAt: d.closedAt, fee: d.fee, channel: d.channel, sourcePartner: d.sourcePartner, marketingCost: d.marketingCost })),
    gross, dealMarketing, tools: Math.round(tools * 100) / 100, net: Math.round(net * 100) / 100, byPartner,
    trailing3: trailing, trailingFrom: from, tier: tierIx + 1, tierRule: tier, shares: { reed: Math.round(net * tier.reedPct) / 100, chase: Math.round(net * tier.chasePct) / 100 },
    months: [...new Set(deals.filter((d) => d.closedAt).map((d) => d.closedAt!.slice(0, 7)))].sort().reverse(),
  };
}
