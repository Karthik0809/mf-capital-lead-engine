// VA call queue: the human side of outreach. Cold calls are made by a person (never an
// auto-dialer or outbound AI voice). Each dial is re-checked by the compliance gate at the
// moment of the call, every attempt is logged (that log is what the FL 3-calls-in-24h rule
// counts), and the outcome moves the lead forward.

import { optOut } from './agent/qualify';
import { evaluateGate, bestTarget } from './compliance';
import { addMessage, addTask, callsLast24h, gate, getSettings, suppressedSet } from './ctx';
import { nextCallWindow } from './pipeline/run';
import type { Store } from './store';
import { CALL_OPENER, merge } from './templates';
import type { Lead, Message, Task } from './types';

export const MAX_ATTEMPTS = 3;
export const OUTCOMES = ['no_answer', 'voicemail', 'call_back_later', 'not_interested', 'interested', 'wrong_number', 'do_not_call'] as const;
export type CallOutcome = (typeof OUTCOMES)[number];

const VOICEMAIL = "Hi [First Name], this is Reed with BrightPath Home Buyers. I'm calling about [Street Address]. If you've thought about selling, I'd be glad to make you a cash offer, as-is. You can reach me at [Phone]. Thanks.";

export async function callQueue(s: Store, now = new Date()) {
  const [tasks, msgs, settings, suppressed] = await Promise.all([s.all<Task>('tasks'), s.all<Message>('messages'), getSettings(s), suppressedSet(s)]);
  const open = tasks.filter((t) => t.type === 'va_call' && !t.done);
  const rows = [];
  for (const t of open) {
    const lead = await s.get<Lead>('leads', t.leadId);
    if (!lead) continue;
    const calls = msgs.filter((m) => m.leadId === lead.id && m.channel === 'call' && m.direction === 'outbound');
    const in24 = calls.filter((m) => now.getTime() - new Date(m.at).getTime() < 86400000).length;
    // Preview only (not logged): the real check is logged when the VA records the call.
    const d = evaluateGate({ lead, channel: 'call', at: now, settings, suppressed, callsLast24h: in24 });
    const phone = lead.contact?.phones.find((p) => p.number === d.target);
    rows.push({
      task: t,
      lead: {
        id: lead.id, address: lead.address, city: lead.city, state: lead.state, owner: lead.ownerName, contact: lead.contact?.name, role: lead.contact?.role,
        score: lead.score?.total ?? 0, lists: [...new Set(lead.signals.map((x) => x.listType))], equityPct: lead.equityPct, status: lead.status, timezone: lead.contact?.timezone,
      },
      dial: d.target, lineType: phone?.type, attempts: calls.length, lastOutcome: calls.sort((a, b) => b.at.localeCompare(a.at))[0]?.meta?.outcome,
      canCall: d.allowed, blockedBy: d.checks.filter((c) => !c.pass).map((c) => `${c.rule}: ${c.detail}`),
      opener: merge(CALL_OPENER, lead, settings), voicemail: merge(VOICEMAIL, lead, settings),
    });
  }
  const todays = msgs.filter((m) => m.channel === 'call' && m.author === 'va' && now.getTime() - new Date(m.at).getTime() < 86400000);
  return {
    rows: rows.sort((a, b) => Number(b.canCall) - Number(a.canCall) || b.task.priority - a.task.priority),
    stats: {
      queue: rows.length, callable: rows.filter((r) => r.canCall).length, callsToday: todays.length,
      connects: todays.filter((m) => ['interested', 'not_interested', 'call_back_later'].includes(String(m.meta?.outcome))).length,
      interested: todays.filter((m) => m.meta?.outcome === 'interested').length,
    },
  };
}

export async function logCall(s: Store, taskId: string, outcome: CallOutcome, note = '', now = new Date()) {
  const task = await s.get<Task>('tasks', taskId);
  if (!task || task.done) throw new Error('This call is no longer in the queue');
  const lead = await s.get<Lead>('leads', task.leadId);
  if (!lead) throw new Error('Lead not found');
  const settings = await getSettings(s);
  const target = bestTarget(lead, 'call');
  const d = await gate(s, lead, 'call', { at: now, target, settings });
  if (!d.allowed) {
    return { ok: false as const, blockedBy: d.checks.filter((c) => !c.pass).map((c) => `${c.rule}: ${c.detail}`) };
  }
  const prior = (await s.all<Message>('messages')).filter((m) => m.leadId === lead.id && m.channel === 'call' && m.direction === 'outbound').length;
  const attempt = prior + 1;
  const label = outcome.replace(/_/g, ' ');
  await addMessage(s, {
    leadId: lead.id, direction: 'outbound', channel: 'call', status: 'sent', author: 'va', at: now.toISOString(),
    body: `VA call #${attempt} to ${target}: ${label}${note ? `. ${note}` : ''}${outcome === 'voicemail' ? `\nVoicemail left: "${merge(VOICEMAIL, lead, settings)}"` : ''}`,
    meta: { outcome, attempt, taskId, gate: d.id, callsInLast24hBefore: await callsLast24h(s, lead.id, now) - 1 },
  });
  await s.put('tasks', { ...task, done: true });
  const tz = lead.contact?.timezone ?? 'America/New_York';
  let next: string | undefined;
  let leadStatus = lead.status;

  if (outcome === 'no_answer' || outcome === 'voicemail') {
    if (attempt < MAX_ATTEMPTS) {
      const due = nextCallWindow(tz, new Date(now.getTime() + 20 * 3600000));
      await addTask(s, { leadId: lead.id, type: 'va_call', title: `Call ${lead.contact?.name} re ${lead.address} (attempt ${attempt + 1} of ${MAX_ATTEMPTS})`, due: due.toISOString(), priority: task.priority - 5 });
      next = `Next attempt queued for ${due.toISOString()}`;
    } else next = `Reached ${MAX_ATTEMPTS} attempts: stays in the email and mail cadence`;
  } else if (outcome === 'call_back_later') {
    const due = nextCallWindow(tz, new Date(now.getTime() + 3 * 86400000));
    await addTask(s, { leadId: lead.id, type: 'va_call', title: `Call back ${lead.contact?.name} re ${lead.address} (asked for a later call)`, due: due.toISOString(), priority: task.priority });
    next = `Call-back queued for ${due.toISOString()}`;
  } else if (outcome === 'not_interested') {
    leadStatus = 'cold';
    next = 'Marked cold. Re-enters the cadence in 90 days unless they opt out';
  } else if (outcome === 'interested') {
    leadStatus = 'conversing';
    next = 'Interested: continue the qualifying questions in the AI seller inbox (type the seller’s answers as you hear them)';
  } else if (outcome === 'wrong_number' || outcome === 'do_not_call') {
    await optOut(s, lead, outcome === 'wrong_number' ? 'VA call: wrong number' : 'VA call: asked not to be contacted');
    return { ok: true as const, attempt, next: 'Suppressed in every channel; scheduled touches cancelled' };
  }
  const fresh = (await s.get<Lead>('leads', lead.id))!;
  await s.put('leads', { ...fresh, status: leadStatus, updatedAt: now.toISOString() });
  return { ok: true as const, attempt, next };
}
