// Module 7: Seller qualification agent (Agent 3).
// One question at a time, stops at any sign of disinterest, escalates to Reed when a
// seller is upset or mentions a lawyer, scores the seller (25/20/25/15/15) and books
// Reed's calendar for HOT sellers. Replies are the approved script with merge fields:
// the model only extracts facts.

import { addAlert, addMessage, addTask, gate, getSettings, suppress } from '../ctx';
import { localTime } from '../geo';
import type { Store } from '../store';
import { firstName, merge } from '../templates';
import type { Lead, Message, QualAnswers, Qualification, Settings, Task } from '../types';
import { money, rng } from '../util';
import { extractLLM, llmProvider, type Extractor } from './llm';
import { detectIntent, extractRules, STEP_KEYS, type StepKey } from './nlu';

export const QUESTIONS: Record<StepKey, string> = {
  isOwner: 'Thanks for getting back to me! Are you the owner of [Street Address]?',
  reason: 'What has you thinking about selling?',
  timeline: 'If the price worked, how soon would you want to close?',
  condition: 'How is the condition? Anything major like the roof, AC, or foundation?',
  occupancy: 'Is anyone living there now?',
  askingPrice: 'Do you have a number in mind?',
  mortgage: 'Is there a mortgage or any liens on it, and are the payments current?',
  callbackTime: 'Great, Reed can call you today. What time works best?',
};
const REPHRASE: Partial<Record<StepKey, string>> = {
  isOwner: 'Sorry, just to confirm: is the house at [Street Address] yours (or partly yours)?',
  reason: 'No problem. Is there anything going on that has you considering a sale?',
  timeline: 'Roughly, would you want to close in the next month or two, or later on?',
  condition: 'Is the house move-in ready, or does it need some work?',
  occupancy: 'Is the house currently vacant, rented, or are you living there?',
  askingPrice: "Is there a price you'd be happy with, even a rough range?",
  mortgage: 'Do you still owe anything on the house?',
  callbackTime: 'What time today or tomorrow is good for a quick call with Reed?',
};

const TZ_REED = 'America/New_York';

function answered(a: QualAnswers, k: StepKey): boolean {
  switch (k) {
    case 'isOwner': return a.isOwner != null;
    case 'reason': return a.reason != null;
    case 'timeline': return a.timelineDays != null;
    case 'condition': return a.condition != null;
    case 'occupancy': return a.occupancy != null;
    case 'askingPrice': return a.askingPrice !== undefined;
    case 'mortgage': return a.mortgage != null;
    case 'callbackTime': return a.callbackTime != null;
  }
}

export function scoreQualification(a: QualAnswers, lead: Pick<Lead, 'estValue' | 'contact' | 'score'>, settings: Pick<Settings, 'hotTimelineDays'>): Omit<Qualification, 'answers' | 'step' | 'extractor'> {
  const parts: Qualification['parts'] = [];
  // Seller motivation (25)
  const g = a.motivationGroup;
  const strong = /\b(behind|foreclos|auction|passed away|died|divorc|bankrupt|tax sale)\w*/i.test(a.reason ?? '');
  const mot = !a.reason ? 0 : g === 'unclear' ? 6 : strong ? 25 : g === 'financial_pressure' || g === 'life_change' ? 21 : 18;
  parts.push({ factor: 'Seller motivation', points: mot, max: 25, note: a.reason ? `${(g ?? 'unclear').replace('_', ' ')}${strong ? ' (urgent)' : ''}` : 'not answered' });
  // Timeline (20)
  const d = a.timelineDays;
  const tl = d == null ? 0 : d <= 30 ? 20 : d <= 60 ? 16 : d <= 90 ? 10 : d <= 180 ? 5 : 1;
  parts.push({ factor: 'Timeline to sell', points: tl, max: 20, note: d == null ? 'not answered' : `~${d} days` });
  // Asking vs estimated value (25)
  let pv = 0;
  let pvNote = 'not answered';
  if (a.askingPrice === null) {
    pv = 14;
    pvNote = 'open to an offer';
  } else if (a.askingPrice != null && lead.estValue) {
    const r = a.askingPrice / lead.estValue;
    pv = r <= 0.65 ? 25 : r <= 0.75 ? 20 : r <= 0.85 ? 14 : r <= 0.95 ? 8 : 2;
    pvNote = `${money(a.askingPrice)} = ${Math.round(r * 100)}% of est. value`;
  }
  parts.push({ factor: 'Asking vs est. value', points: pv, max: 25, note: pvNote });
  // Condition (15): more repairs = more room for a cash/as-is deal
  const lvl = a.condition?.level;
  const cond = lvl === 'heavy' ? 15 : lvl === 'moderate' ? 11 : lvl === 'light' ? 7 : lvl === 'none' ? 3 : 0;
  parts.push({ factor: 'Property condition', points: cond, max: 15, note: lvl ? `${lvl}${a.condition?.items.length ? ': ' + a.condition.items.join(', ') : ''}` : 'not answered' });
  // Decision-maker readiness (15)
  const dm = a.isOwner === 'yes' ? 15 : a.isOwner === 'partial' ? 8 : 0;
  parts.push({ factor: 'Decision-maker readiness', points: dm, max: 15, note: a.isOwner ?? 'not answered' });
  const score = parts.reduce((s, p) => s + p.points, 0);

  // Classification: HOT only with a clear reason AND a timeline <= 60 days. A public record alone never makes a lead HOT.
  const clearReason = !!a.reason && !!g && g !== 'unclear';
  const shortTimeline = d != null && d <= settings.hotTimelineDays;
  let classification: Qualification['classification'] =
    a.reason == null && d == null ? 'PENDING' : clearReason && shortTimeline ? 'HOT' : clearReason || shortTimeline ? 'WARM' : 'COLD';
  // Hard rules override the score.
  const overrides: string[] = [];
  const validPhone = lead.contact?.phones.some((p) => p.valid);
  if (classification === 'HOT') {
    if (a.isOwner === 'no') overrides.push('Not authorized to sell');
    if (lead.contact && !validPhone) overrides.push('No valid phone');
    if (lead.score?.flags.includes('out_of_buy_box')) overrides.push('Outside buy box');
    if (overrides.length) classification = 'WARM';
  }
  if (a.isOwner === 'no' && classification !== 'PENDING') {
    if (!overrides.includes('Not authorized to sell')) overrides.push('Not authorized to sell');
    classification = 'COLD';
  }
  return { score, parts, classification, overrides };
}

export function summarize(lead: Lead, q: Qualification): string {
  const a = q.answers;
  const bits = [
    a.isOwner ? `Owner: ${a.isOwner}` : null,
    a.reason ? `Reason: "${a.reason}" (${(a.motivationGroup ?? 'unclear').replace('_', ' ')})` : null,
    a.timelineDays != null ? `Timeline: ~${a.timelineDays} days` : null,
    a.condition ? `Condition: ${a.condition.level}${a.condition.items.length ? ` (${a.condition.items.join(', ')})` : ''}` : null,
    a.occupancy ? `Occupancy: ${a.occupancy}` : null,
    a.askingPrice !== undefined ? `Asking: ${a.askingPrice === null ? 'open to offer' : money(a.askingPrice)} vs est. value ${money(lead.estValue)}` : null,
    a.mortgage ? `Mortgage: ${a.mortgage.hasMortgage ? 'yes' : 'none'}${a.mortgage.behind ? ', BEHIND' : ''}${a.mortgage.balance ? `, ~${money(a.mortgage.balance)}` : ''}` : null,
    `Signals: ${[...new Set(lead.signals.map((s) => s.listType))].join(' + ')}`,
    `Score ${q.score}/100 → ${q.classification}${q.overrides.length ? ` (override: ${q.overrides.join('; ')})` : ''}`,
  ];
  return bits.filter(Boolean).join(' · ');
}

/** Find a free 30-min slot on Reed's calendar at or after the requested local time (Mon-Sat, 9-18 ET). */
export function findSlot(requested: string, busy: string[], from = new Date()): Date {
  const [hm, tomorrow] = requested === 'next' ? ['00:00', ''] : requested.split(' ');
  const [rh, rm] = hm.split(':').map(Number);
  const reqMin = rh * 60 + (rm || 0);
  const start = new Date(Math.ceil((from.getTime() + 15 * 60000) / 1800000) * 1800000);
  const todayLabel = localTime(from, TZ_REED).weekday;
  const busyMs = busy.map((b) => new Date(b).getTime());
  for (let i = 0; i < 6 * 48; i++) {
    const t = new Date(start.getTime() + i * 1800000);
    const lt = localTime(t, TZ_REED);
    const mins = lt.hour * 60 + lt.minute;
    if (tomorrow && lt.weekday === todayLabel) continue;
    if (lt.weekday === 'Sun' || lt.hour < 9 || mins > 17 * 60 + 30) continue;
    if (mins < reqMin) continue; // "after 2pm" holds on whichever day the first free slot lands
    if (busyMs.some((b) => Math.abs(b - t.getTime()) < 30 * 60000)) continue;
    return t;
  }
  return start;
}

export interface InboundResult {
  replies: Message[];
  lead: Lead;
  intent: string;
  extracted: Partial<QualAnswers>;
  extractor: Extractor;
}

export async function handleInbound(s: Store, leadId: string, text: string, opts: { channel?: 'sms' | 'email'; now?: Date } = {}): Promise<InboundResult> {
  const lead = (await s.get<Lead>('leads', leadId))!;
  if (!lead) throw new Error('Lead not found');
  const settings = await getSettings(s);
  const channel = opts.channel ?? 'sms';
  const now = opts.now ?? new Date();
  const msgs = (await s.all<Message>('messages')).filter((m) => m.leadId === leadId).sort((a, b) => a.at.localeCompare(b.at));
  const firstInbound = !msgs.some((m) => m.direction === 'inbound');
  await addMessage(s, { leadId, direction: 'inbound', channel, body: text, at: now.toISOString(), status: 'received', author: 'seller' });

  const replies: Message[] = [];
  const reply = async (body: string, meta: Record<string, unknown> = {}) => {
    // Every reply still passes the gate (inbound-initiated: consent to respond, but suppression/state holds still apply).
    const d = await gate(s, lead, channel, { inbound: true, settings, at: now });
    // Quiet hours only delay a reply (queued for 8 AM local); any other failed check blocks it.
    const onlyQuiet = !d.allowed && d.checks.filter((c) => !c.pass).every((c) => c.rule.startsWith('Quiet hours'));
    const m = await addMessage(s, {
      leadId, direction: 'outbound', channel, body: merge(body, lead, settings), at: new Date(now.getTime() + 1000 + replies.length * 10).toISOString(),
      status: d.allowed ? 'sent' : onlyQuiet ? 'queued' : 'blocked', author: 'ai_agent',
      meta: { ...meta, latencyMs: opts.now ? 900 + replies.length * 150 : Date.now() - now.getTime(), gate: d.id, ...(onlyQuiet ? { queuedReason: 'Quiet hours: releases at 8:00 AM recipient local time' } : {}) },
    });
    replies.push(m);
  };

  const q: Qualification = lead.qualification ?? { answers: {}, step: 0, score: 0, parts: [], classification: 'PENDING', overrides: [], extractor: 'rules' };
  const retries = ((q as unknown as { retries?: Record<string, number> }).retries ??= {});

  if (lead.status === 'do_not_contact') {
    return { replies, lead, intent: 'already_opted_out', extracted: {}, extractor: 'rules' };
  }

  if (firstInbound) {
    lead.status = 'conversing';
    const lt = localTime(now, TZ_REED);
    if (lt.hour >= 9 && lt.hour < 18 && lt.weekday !== 'Sun')
      await addTask(s, { leadId, type: 'human_call_5min', title: `Speed to lead: call ${lead.contact?.name ?? lead.ownerName} within 5 minutes`, due: new Date(now.getTime() + 5 * 60000).toISOString(), priority: 500 });
  }

  const intent = detectIntent(text);
  const step = STEP_KEYS[Math.min(q.step, STEP_KEYS.length - 1)];

  if (intent === 'opt_out') {
    await reply("Understood, I won't contact you again.", { kind: 'opt_out_confirm' });
    await optOut(s, lead, `Seller replied "${text.slice(0, 40)}"`);
    q.classification = 'DO_NOT_CONTACT';
    lead.qualification = q;
    await s.put('leads', lead);
    return { replies, lead, intent, extracted: {}, extractor: 'rules' };
  }
  if (intent === 'escalate') {
    lead.status = 'escalated';
    await cancelScheduled(s, lead.id, 'escalated');
    await addAlert(s, { level: 'error', title: `Escalation: ${lead.address}`, body: `AI stopped. Seller said: "${text}". Reed to handle personally.`, leadId });
    lead.qualification = q;
    await s.put('leads', lead);
    return { replies, lead, intent, extracted: {}, extractor: 'rules' };
  }
  if (intent === 'human') {
    await addAlert(s, { level: 'warning', title: `Seller asked for a person: ${lead.address}`, body: text, leadId });
    await addTask(s, { leadId, type: 'human_call_5min', title: `Seller requested a human: call ${firstName(lead)} now`, due: new Date(now.getTime() + 5 * 60000).toISOString(), priority: 600 });
    q.step = STEP_KEYS.indexOf('callbackTime');
    await reply("Of course. I'll have Reed call you personally. What time works best?");
    lead.qualification = q;
    await s.put('leads', lead);
    return { replies, lead, intent, extracted: {}, extractor: 'rules' };
  }
  if (intent === 'how_got_number' || intent === 'who_is_this') {
    await reply(
      intent === 'how_got_number'
        ? "Fair question! Your property came up in public records for the area, and we use a data service to find owner contact information. If you'd rather I not contact you again, just say so and I'll take you off our list."
        : "This is Reed with BrightPath Home Buyers. We buy houses in [City] for cash, as-is. I reached out about [Street Address]."
    );
    await reply(QUESTIONS[step]);
    lead.qualification = q;
    await s.put('leads', lead);
    return { replies, lead, intent, extracted: {}, extractor: 'rules' };
  }

  // ---- Extract answers ----------------------------------------------------
  const rules = extractRules(text, step, now);
  let extracted: Partial<QualAnswers> = rules;
  let extractor: Extractor = 'rules';
  if (llmProvider() !== 'rules') {
    const history = msgs.slice(-8).map((m) => `${m.direction === 'inbound' ? 'Seller' : 'Us'}: ${m.body.slice(0, 200)}`).join('\n');
    const c = await extractLLM({ question: merge(QUESTIONS[step], lead, settings), message: text, address: lead.address, history });
    if (c) {
      extracted = { ...rules, ...c.answers };
      extractor = c.by;
    }
  }
  const a = q.answers;
  for (const [k, v] of Object.entries(extracted) as [keyof QualAnswers, unknown][]) {
    const isCurrent = (k === 'timelineDays' || k === 'timelineText' ? 'timeline' : k === 'motivationGroup' ? 'reason' : k) === step;
    if (isCurrent || (a as Record<string, unknown>)[k] === undefined) (a as Record<string, unknown>)[k] = v;
  }
  q.extractor = extractor;

  // Not-the-owner: thank and close politely.
  if (a.isOwner === 'no') {
    Object.assign(q, scoreQualification(a, lead, settings));
    await reply('Thanks for letting me know, and sorry for the bother. Have a great day!');
    lead.status = 'cold';
    lead.qualification = q;
    await s.put('leads', lead);
    return { replies, lead, intent, extracted, extractor };
  }

  if (!answered(a, step)) {
    retries[step] = (retries[step] ?? 0) + 1;
    if (retries[step] === 1) {
      await reply(REPHRASE[step] ?? QUESTIONS[step]);
      lead.qualification = q;
      await s.put('leads', lead);
      return { replies, lead, intent, extracted, extractor };
    }
    // Second miss: move on, and let a VA review the transcript.
    await addTask(s, { leadId, type: 'review_qualification', title: `AI unsure about "${step}" answer: review conversation`, due: new Date(now.getTime() + 3600000).toISOString(), priority: 50 });
    if (step !== 'callbackTime') (a as Record<string, unknown>)[step === 'timeline' ? 'timelineText' : step] = undefined;
    q.step = STEP_KEYS.indexOf(step) + 1;
  }

  // Score and decide next move.
  Object.assign(q, scoreQualification(a, lead, settings));
  const next = STEP_KEYS.find((k, i) => i >= 0 && !answered(a, k) && !(retries[k] >= 2));
  const nextIdx = next ? STEP_KEYS.indexOf(next) : STEP_KEYS.length;
  q.step = nextIdx;

  if (next && next !== 'callbackTime') {
    await reply(QUESTIONS[next]);
  } else if (next === 'callbackTime' || (!next && !lead.appointment)) {
    if (q.classification === 'HOT') {
      if (!a.callbackTime) await reply(QUESTIONS.callbackTime);
    } else if (q.classification === 'WARM' && lead.status !== 'warm') {
      await reply("Thanks [First Name], that's really helpful. No pressure at all. I'll check back in a few weeks, and you can text me here anytime.");
      lead.status = 'warm';
      await addMessage(s, { leadId, direction: 'outbound', channel: 'sms', body: merge('Hi [First Name], Reed again. Just checking in on [Street Address]. Has anything changed on your end?', lead, settings), at: new Date(now.getTime() + 21 * 86400000).toISOString(), status: 'scheduled', author: 'sequence', meta: { nurture: true } });
    } else if (q.classification !== 'WARM' && lead.status !== 'cold') {
      await reply('Thanks for the info, [First Name]. If anything changes, just text me here. Have a great day!');
      lead.status = 'cold';
    }
  }

  if (a.callbackTime && q.classification === 'HOT' && !lead.appointment) {
    const busy = await calendarBusy(s);
    const slot = findSlot(a.callbackTime, busy, opts.now ? new Date() : now);
    const lt = localTime(slot, TZ_REED);
    const label = `${lt.weekday} at ${((lt.hour + 11) % 12) + 1}:${String(lt.minute).padStart(2, '0')} ${lt.hour >= 12 ? 'PM' : 'AM'} ET`;
    lead.appointment = { at: slot.toISOString(), with: 'Reed', note: `Requested "${a.callbackTime}"` };
    await reply(`Perfect. Reed will call you ${label}. Talk soon!`);
    lead.status = 'hot';
    q.summary = summarize(lead, q);
    await addAlert(s, { level: 'hot', title: `HOT seller: ${lead.address}`, body: `${q.summary}\nCall booked ${label}.`, leadId });
    lead.qualification = q;
    await s.put('leads', lead);
    const { underwrite } = await import('../underwriting');
    await underwrite(s, lead.id);
    await cancelScheduled(s, lead.id, 'moved to acquisitions');
    return { replies, lead: (await s.get<Lead>('leads', lead.id))!, intent, extracted, extractor };
  }

  q.summary = summarize(lead, q);
  lead.qualification = q;
  lead.updatedAt = now.toISOString();
  await s.put('leads', lead);
  return { replies, lead, intent, extracted, extractor };
}

async function calendarBusy(s: Store): Promise<string[]> {
  const cal = await s.get<{ id: string; busy: { at: string; label: string }[] }>('meta', 'calendar');
  const appts = (await s.all<Lead>('leads')).filter((l) => l.appointment).map((l) => l.appointment!.at);
  return [...(cal?.busy.map((b) => b.at) ?? []), ...appts];
}

async function cancelScheduled(s: Store, leadId: string, why: string) {
  const msgs = (await s.all<Message>('messages')).filter((m) => m.leadId === leadId && m.status === 'scheduled');
  for (const m of msgs) await s.put('messages', { ...m, status: 'blocked', meta: { ...m.meta, cancelled: why } });
  const tasks = (await s.all<Task>('tasks')).filter((t) => t.leadId === leadId && !t.done && t.type === 'va_call');
  for (const t of tasks) await s.put('tasks', { ...t, done: true });
}

/** STOP in any channel removes the person from every channel, immediately. */
export async function optOut(s: Store, lead: Lead, reason: string) {
  const ids = [...(lead.contact?.phones.map((p) => p.number) ?? []), ...(lead.contact?.emails.map((e) => e.address) ?? [])];
  await suppress(s, ids, reason, lead.id);
  lead.status = 'do_not_contact';
  if (lead.contact) {
    for (const p of lead.contact.phones) p.dnc.internal = true;
    for (const e of lead.contact.emails) e.unsubscribed = true;
  }
  await cancelScheduled(s, lead.id, 'opted out');
  await s.put('leads', lead);
}

/** Simulates a Meta lead form / inbound call: creates SMS consent and starts the AI conversation within seconds. */
export async function inboundLeadForm(s: Store, leadId: string, phone: string, when = new Date()) {
  const lead = (await s.get<Lead>('leads', leadId))!;
  const settings = await getSettings(s);
  const at = when.toISOString();
  if (!lead.contact) lead.contact = { name: lead.ownerName, role: 'owner', phones: [], emails: [], mailingAddress: lead.mailingAddress, timezone: 'America/New_York' };
  let p = lead.contact.phones.find((x) => x.number === phone);
  if (!p) {
    p = { number: phone, type: 'mobile', valid: true, dnc: { national: false, state: false, internal: false } };
    lead.contact.phones.unshift(p);
  }
  p.consentSms = { source: 'Meta lead form (Reed = Source Partner)', wording: 'By submitting, you agree BrightPath Home Buyers may text you about your property. Reply STOP to opt out.', at };
  if (lead.firstTouch.channel !== 'county_list') lead.firstTouch = { ...lead.firstTouch, channel: 'meta_ads', sourcePartner: 'Reed' };
  lead.status = 'conversing';
  await s.put('leads', lead);
  const d = await gate(s, lead, 'sms', { target: phone, settings, at: when });
  const msg = await addMessage(s, {
    leadId, direction: 'outbound', channel: 'sms', author: 'ai_agent', at: new Date(when.getTime() + 1000).toISOString(),
    body: merge(`Hi [First Name], this is Reed with BrightPath Home Buyers. Thanks for reaching out about [Street Address]! ${QUESTIONS.isOwner.replace('Thanks for getting back to me! ', '')} Reply STOP to opt out.`, lead, settings),
    // Like every agent reply, quiet hours only delay the first text (released at 8 AM local); other failures block it.
    status: d.allowed ? 'sent' : d.checks.filter((c) => !c.pass).every((c) => c.rule.startsWith('Quiet hours')) ? 'queued' : 'blocked',
    meta: { speedToLeadMs: 1000, gate: d.id, ...(!d.allowed ? { queuedReason: 'Quiet hours: releases at 8:00 AM recipient local time' } : {}) },
  });
  return { lead, message: msg, decision: d };
}

/** A brand-new inbound seller from a Meta lead form (no county record needed; Reed is Source Partner). */
export async function createMetaLead(s: Store, when = new Date(), name?: string, campaignId = 'cmp_meta_jax') {
  const { taxRoll } = await import('../connectors/florida');
  const { leadFromParcel } = await import('../pipeline/match');
  const existing = new Set((await s.all<Lead>('leads')).map((l) => l.parcelId));
  const pool = taxRoll().filter((p) => p.propertyType === 'SFR' && !existing.has(p.parcelId) && p.justValue <= 380000 && p.justValue >= 90000);
  // Seeded leads are picked deterministically so every server instance rebuilds the same world.
  const rand = name ? rng(`meta:${name}`).next : Math.random;
  const p = pool[Math.floor(rand() * pool.length)];
  const lead = leadFromParcel(p, { id: 'meta', sourceId: 'meta_lead_form', county: p.county, state: 'FL', listType: 'preforeclosure', pulledAt: when.toISOString(), caseNumber: '', filingDate: '', rawAddress: '', rawOwner: '' } as never, when.toISOString());
  lead.firstTouch = { sourceId: 'meta_lead_form', listType: 'preforeclosure', at: when.toISOString(), channel: 'meta_ads', sourcePartner: 'Reed', campaignId };
  if (name) lead.ownerName = name;
  lead.status = 'conversing';
  lead.score = { total: 0, parts: [{ factor: 'Inbound (Meta lead form)', points: 0, note: 'Scored by conversation, not by list' }], flags: ['inbound'] };
  lead.contact = { name: lead.ownerName, role: 'owner', phones: [], emails: [], mailingAddress: lead.mailingAddress, timezone: 'America/New_York' };
  await s.put('leads', lead);
  const phone = `+1904555${String(100 + Math.floor(rand() * 99)).padStart(4, '0')}`;
  return inboundLeadForm(s, lead.id, phone, when);
}
