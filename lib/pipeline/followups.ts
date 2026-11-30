// Module 6 (continued): send follow-ups that have come due (email sequence days 3/10/21/45/90,
// 21-day nurture texts). Every send is re-checked by the compliance gate at send time, because
// a lot can change in three weeks: opt-outs, a booked appointment, a state hold.

import { gate, getSettings, RunLogger, suppressedSet } from '../ctx';
import type { Store } from '../store';
import type { Lead, Message } from '../types';

const STOP_STATUSES = new Set(['do_not_contact', 'escalated', 'hot', 'under_contract', 'assigned', 'closed']);

export async function sendDueTouches(s: Store, now = new Date(), trigger = 'manual') {
  const log = new RunLogger('m6 Follow-ups due', trigger);
  const [msgs, settings, suppressed] = await Promise.all([s.all<Message>('messages'), getSettings(s), suppressedSet(s)]);
  const due = msgs.filter((m) => m.status === 'scheduled' && new Date(m.at) <= now).sort((a, b) => a.at.localeCompare(b.at));
  log.log.inCount = due.length;
  const leads = new Map<string, Lead | undefined>();
  let sent = 0;
  let blocked = 0;
  let waiting = 0;
  for (const m of due) {
    if (!leads.has(m.leadId)) leads.set(m.leadId, await s.get<Lead>('leads', m.leadId));
    const lead = leads.get(m.leadId);
    if (!lead || STOP_STATUSES.has(lead.status)) {
      await s.put('messages', { ...m, status: 'blocked', meta: { ...m.meta, cancelled: lead ? `lead is ${lead.status.replace(/_/g, ' ')}` : 'lead removed' } });
      blocked++;
      continue;
    }
    // Scheduled touches are never treated as replies: texts still need stored consent.
    const d = await gate(s, lead, m.channel, { at: now, settings, suppressed });
    const failed = d.checks.filter((c) => !c.pass);
    if (d.allowed) {
      await s.put('messages', { ...m, status: 'sent', at: now.toISOString(), meta: { ...m.meta, scheduledFor: m.at, gate: d.id, to: d.target } });
      sent++;
    } else if (failed.every((c) => c.rule.startsWith('Quiet hours'))) {
      waiting++; // try again on the next run, inside the recipient's allowed hours
    } else {
      await s.put('messages', { ...m, status: 'blocked', meta: { ...m.meta, scheduledFor: m.at, gate: d.id, blockedBy: failed.map((c) => c.rule).join(', ') } });
      blocked++;
    }
  }
  log.log.outCount = sent;
  log.note(`${sent} sent · ${blocked} blocked or cancelled by the gate · ${waiting} held for quiet hours`);
  return log.finish(s);
}
