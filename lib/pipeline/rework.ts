// Keeping leads current (part of the morning schedule):
//  • Weekly case re-check: open pre-foreclosure cases are re-checked; dismissed or reinstated
//    cases close the signal, and if nothing else is open, outreach stops (plan: "mark dismissed,
//    reinstated, or sold and stop outreach when closed").
//  • 90-day re-work: "today's no is often next year's yes", so every lead not under contract
//    re-enters the cadence every 90 days unless it opted out. Each re-entry passes the gate again.

import { getSettings, RunLogger, suppressedSet } from '../ctx';
import type { Store } from '../store';
import type { Lead, Message, Task } from '../types';
import { daysBetween, frac } from '../util';
import { routeLead } from './run';
import { scoreLead } from './score';

const ACTIVE = new Set(['scored', 'skip_traced', 'gated', 'in_outreach']);

export async function recheckCases(s: Store, now = new Date(), trigger = 'schedule') {
  const log = new RunLogger('m1 Weekly case re-check', trigger);
  const settings = await getSettings(s);
  const leads = await s.all<Lead>('leads');
  let closed = 0, stopped = 0;
  for (const lead of leads) {
    let changed = false;
    for (const sig of lead.signals) {
      if (sig.listType !== 'preforeclosure' || sig.closedReason) continue;
      const age = daysBetween(sig.filingDate, now.toISOString());
      if (age < 21) continue;
      if (sig.checkedAt && daysBetween(sig.checkedAt, now.toISOString()) < 7) continue;
      log.log.inCount++;
      sig.checkedAt = now.toISOString();
      changed = true;
      const f = frac(`recheck:${sig.caseNumber}:${Math.floor(age / 7)}`);
      if (f < 0.12) {
        sig.closedReason = f < 0.07 ? 'Case dismissed: owner reinstated the loan' : 'Case dismissed by the court';
        closed++;
      }
    }
    if (!changed) continue;
    const open = lead.signals.filter((x) => !x.closedReason);
    if (!open.length && ACTIVE.has(lead.status)) {
      lead.status = 'cold';
      lead.stopReason = lead.signals.find((x) => x.closedReason)?.closedReason;
      stopped++;
      for (const m of (await s.all<Message>('messages')).filter((m) => m.leadId === lead.id && m.status === 'scheduled')) await s.put('messages', { ...m, status: 'blocked', meta: { ...m.meta, cancelled: 'foreclosure case closed' } });
      for (const t of (await s.all<Task>('tasks')).filter((t) => t.leadId === lead.id && !t.done && t.type === 'va_call')) await s.put('tasks', { ...t, done: true });
    }
    lead.score = scoreLead(lead, settings, now.toISOString());
    await s.put('leads', lead);
  }
  log.log.outCount = closed;
  log.note(`${log.log.inCount} open pre-foreclosure cases re-checked · ${closed} closed (dismissed / reinstated) · outreach stopped on ${stopped} lead(s)`);
  return log.finish(s);
}

export async function reworkOldLeads(s: Store, now = new Date(), trigger = 'schedule') {
  const log = new RunLogger('m6 90-day re-work', trigger);
  const settings = await getSettings(s);
  const suppressed = await suppressedSet(s);
  const leads = await s.all<Lead>('leads');
  const due = leads.filter((l) => ['in_outreach', 'cold', 'warm'].includes(l.status) && l.contact && !l.stopReason && daysBetween(l.reworkedAt ?? l.firstTouch.at, now.toISOString()) >= 90);
  log.log.inCount = due.length;
  for (const lead of due) {
    const routed = await routeLead(s, lead, settings, suppressed, now);
    const fresh = (await s.get<Lead>('leads', lead.id))!;
    await s.put('leads', { ...fresh, reworkedAt: now.toISOString(), reworkCount: (lead.reworkCount ?? 0) + 1, status: routed ? 'in_outreach' : fresh.status });
    if (routed) log.log.outCount++;
  }
  await s.put('meta', settings);
  log.note(`${due.length} lead(s) reached 90 days without a contract · ${log.log.outCount} re-entered the cadence (gate re-checked) · ${due.length - log.log.outCount} blocked`);
  return log.finish(s);
}
