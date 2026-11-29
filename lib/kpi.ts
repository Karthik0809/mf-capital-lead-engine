// Module 14: KPI tracking. Headline metric = cost per qualified seller appointment.

import type { Store } from './store';
import type { Deal, Lead, Message, RawRecord } from './types';
import { SMS_VARIANTS, EMAIL_SUBJECTS } from './templates';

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
