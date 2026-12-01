// The daily schedule (6:00 pull -> 6:15 dedupe -> 6:30 skip trace -> 7:00 score -> 7:15 gate -> 8:00 route)
// as one orchestrated, logged, resumable run. Each module honours its own off switch.

import { pullChicago } from '../connectors/chicago';
import { pullFloridaSource } from '../connectors/florida';
import { addAlert, addMessage, addSpend, addTask, gate, getSettings, moduleOn, RunLogger, suppressedSet } from '../ctx';
import { localTime } from '../geo';
import type { Store } from '../store';
import { EMAIL_SUBJECTS, FIRST_EMAIL, FOLLOW_UPS, MAIL_PIECE, merge, SMS_VARIANTS } from '../templates';
import type { Lead, RawRecord, RunLog, Settings, SourceRegistryRow } from '../types';
import { daysFromNow } from '../util';
import { leadFromParcel, leadFromUnenriched, matchRecord, stackSignal } from './match';
import { outreachStart, scoreLead } from './score';
import { skipTrace } from './skiptrace';

export interface RunSummary {
  day: string;
  logs: RunLog[];
  newRaw: number;
  leadsTouched: number;
}

export async function runMorning(s: Store, opts: { day?: string; includeLive?: boolean; trigger?: string } = {}): Promise<RunSummary> {
  const day = opts.day ?? new Date().toISOString().slice(0, 10);
  const trigger = opts.trigger ?? 'manual';
  const settings = await getSettings(s);
  const logs: RunLog[] = [];

  // ---- Module 1: extraction -------------------------------------------------
  const m1 = new RunLogger('m1 Data extraction', trigger);
  const newRaw: RawRecord[] = [];
  if (!moduleOn(settings, 'm1')) m1.note('Module paused (off switch): no pulls');
  else {
    const registry = await s.all<SourceRegistryRow>('registry');
    const existingRaw = new Set((await s.all<RawRecord>('raw')).map((r) => r.id));
    for (const src of registry) {
      if (!src.termsChecked) {
        src.status = 'red';
        src.statusNote = 'Blocked: no registry confirmation that site terms allow automated access';
        m1.note(`${src.id}: refused (terms_checked empty)`);
        await s.put('registry', src);
        continue;
      }
      if (src.requestOnly) {
        src.status = 'yellow';
        src.statusNote = 'Request-only source: records request emailed, waiting for file';
        await addTask(s, { leadId: src.id, type: 'records_request', title: `Email Chapter 119 records request to ${src.office}`, due: daysFromNow(1), priority: 2 });
        m1.note(`${src.id}: request-only, flagged yellow`);
        await s.put('registry', src);
        continue;
      }
      try {
        let recs: RawRecord[] = [];
        if (src.connector === 'fl_sim') recs = pullFloridaSource(src, day);
        else if (src.connector === 'chicago_socrata') {
          if (!opts.includeLive) continue;
          recs = await pullChicago(src, 20);
        }
        let added = 0;
        for (const r of recs) {
          if (existingRaw.has(r.id)) continue;
          existingRaw.add(r.id);
          newRaw.push(r);
          added++;
        }
        m1.log.inCount += recs.length;
        src.lastSuccess = new Date().toISOString();
        src.status = 'green';
        src.statusNote = `${recs.length} records, ${added} new`;
        await s.put('registry', src);
      } catch (e) {
        m1.log.failures++;
        src.status = 'red';
        src.statusNote = `Pull failed ${new Date().toISOString().slice(0, 16)}: ${(e as Error).message}. Keeping last good data.`;
        await s.put('registry', src);
        await addAlert(s, { level: 'error', title: `Source down: ${src.id}`, body: src.statusNote });
      }
    }
    await s.putMany('raw', newRaw);
    m1.log.outCount = newRaw.length;
  }
  logs.push(await m1.finish(s));

  // ---- Module 2: clean, dedupe, match, stack --------------------------------
  const m2 = new RunLogger('m2 Clean, dedupe, match', trigger);
  const touched = new Map<string, Lead>();
  if (!moduleOn(settings, 'm2')) m2.note('Module paused: raw records held for next run');
  else {
    const leads = new Map((await s.all<Lead>('leads')).map((l) => [l.id, l]));
    const stats = { parcel_id: 0, address_key: 0, fuzzy: 0, unmatched: 0, no_tax_roll: 0, dropped: 0, stacked: 0, dupes: 0 };
    const now = new Date().toISOString();
    for (const rec of newRaw) {
      m2.log.inCount++;
      const m = matchRecord(rec);
      stats[m.method]++;
      rec.matchMethod = m.method;
      let lead: Lead | undefined;
      if (m.parcel) {
        if (m.parcel.propertyType !== 'SFR') {
          rec.matchMethod = `dropped:${m.parcel.propertyType}`;
          stats.dropped++;
          await s.put('raw', rec);
          continue;
        }
        const id = `L-${m.parcel.parcelId}`;
        lead = leads.get(id) ?? leadFromParcel(m.parcel, rec, now);
        if (m.notes.some((n) => n.includes('differs'))) lead.reviewReasons = [...new Set([...(lead.reviewReasons ?? []), ...m.notes])];
      } else if (m.method === 'no_tax_roll') {
        const tmp = leadFromUnenriched(rec, now);
        lead = leads.get(tmp.id) ?? tmp;
      } else {
        await addTask(s, { leadId: rec.id, type: 'review_match', title: `Match by hand: "${rec.rawAddress}" (${rec.rawOwner || 'no owner'}): ${m.notes[0]}`, due: daysFromNow(1), priority: 3 });
        await s.put('raw', rec);
        continue;
      }
      const isNew = !leads.has(lead.id);
      if (stackSignal(lead, rec)) {
        if (!isNew && lead.signals.length > 1) stats.stacked++;
      } else stats.dupes++;
      lead.updatedAt = now;
      leads.set(lead.id, lead);
      touched.set(lead.id, lead);
      rec.matchedLeadId = lead.id;
      await s.put('raw', rec);
    }
    m2.log.outCount = touched.size;
    m2.note(
      `parcel ${stats.parcel_id} · address ${stats.address_key} · fuzzy ${stats.fuzzy} · unmatched→VA ${stats.unmatched} · no tax roll ${stats.no_tax_roll} · non-SFR dropped ${stats.dropped} · newly stacked ${stats.stacked} · dupes ${stats.dupes}`
    );
  }
  logs.push(await m2.finish(s));

  // ---- Module 3: score --------------------------------------------------------
  const m3 = new RunLogger('m3 Property score', trigger);
  if (moduleOn(settings, 'm3')) {
    for (const lead of touched.values()) {
      if (!lead.enriched) continue;
      m3.log.inCount++;
      lead.score = scoreLead(lead, settings);
      lead.outreachEligibleAfter = outreachStart(lead);
      if (lead.status === 'new') lead.status = 'scored';
      if (lead.score.flags.includes('low_equity_manual_check'))
        await addTask(s, { leadId: lead.id, type: 'manual_equity_check', title: `Pre-foreclosure under equity filter (${lead.equityPct}%): quick manual check`, due: daysFromNow(1), priority: 2 });
      m3.log.outCount++;
    }
  } else m3.note('Module paused');
  await s.putMany('leads', [...touched.values()]);
  logs.push(await m3.finish(s));

  // ---- Module 4: skip trace (highest score first, daily spend cap) -----------
  const m4 = new RunLogger('m4 Skip tracing', trigger);
  if (moduleOn(settings, 'm4')) {
    const all = await s.all<Lead>('leads');
    const today = day; // the cap is per pull-day, so a backfill respects each day's budget
    let spentToday = all.filter((l) => l.skipTrace?.at.startsWith(today)).reduce((a, l) => a + (l.skipTrace?.cost ?? 0), 0);
    const suppressed = await suppressedSet(s);
    const queue = all
      .filter((l) => l.status === 'scored' && !l.skipTrace && (l.score?.total ?? 0) >= settings.scoreCutoffForSkipTrace)
      .filter((l) => !l.score?.flags.includes('low_equity_skip') && !l.score?.flags.includes('out_of_buy_box'))
      .sort((a, b) => (b.score?.total ?? 0) - (a.score?.total ?? 0));
    m4.log.inCount = queue.length;
    let deferred = 0;
    for (const lead of queue) {
      if (spentToday + settings.skipTraceCostPerRecord > settings.skipTraceDailyCap + 1e-9) {
        deferred++;
        continue;
      }
      const res = skipTrace(lead, suppressed);
      spentToday += settings.skipTraceCostPerRecord;
      m4.log.cost += settings.skipTraceCostPerRecord;
      lead.skipTrace = { at: day === new Date().toISOString().slice(0, 10) ? new Date().toISOString() : `${day}T11:30:00.000Z`, hit: res.hit, cost: settings.skipTraceCostPerRecord };
      if (res.hit) {
        lead.contact = res.contact;
        lead.status = 'skip_traced';
        m4.log.outCount++;
      }
      await s.put('leads', lead);
    }
    await addSpend(s, 'm4', m4.log.cost, 'Skip-trace vendor');
    m4.note(`${m4.log.outCount} hits / ${m4.log.inCount - deferred} sent · ${deferred} deferred by daily cap ($${settings.skipTraceDailyCap}) · spent today $${spentToday.toFixed(2)}`);
  } else m4.note('Module paused: scored leads wait');
  logs.push(await m4.finish(s));

  // ---- Modules 5+6: compliance gate, then route to channels -----------------
  const m6 = new RunLogger('m5+m6 Gate & route', trigger);
  const traced = (await s.all<Lead>('leads')).filter((l) => l.status === 'skip_traced');
  const suppressed = await suppressedSet(s);
  for (const lead of traced) {
    m6.log.inCount++;
    // Backfilled days are routed at 8 AM ET of that day, so their follow-up schedule lines up with reality.
    const touchAt = day === new Date().toISOString().slice(0, 10) ? new Date() : new Date(`${day}T13:00:00.000Z`);
    const sent = await routeLead(s, lead, settings, suppressed, touchAt);
    if (sent) m6.log.outCount++;
  }
  await s.put('meta', settings);
  m6.note(`${m6.log.outCount} leads entered outreach; ${m6.log.inCount - m6.log.outCount} fully blocked by the gate`);
  logs.push(await m6.finish(s));

  // ---- Module 6 (continued): follow-ups that have come due -------------------
  const { sendDueTouches } = await import('./followups');
  logs.push(await sendDueTouches(s, new Date(), trigger));

  // ---- Keeping leads current: weekly case re-check, then the 90-day re-work ---------
  const { recheckCases, reworkOldLeads } = await import('./rework');
  logs.push(await recheckCases(s, new Date(), trigger));
  logs.push(await reworkOldLeads(s, new Date(), trigger));

  return { day, logs, newRaw: newRaw.length, leadsTouched: touched.size };
}

/** Next 10:00 local time for the recipient (when the VA calls). */
export function nextCallWindow(tz: string, from = new Date()): Date {
  const now = from;
  for (let h = 0; h < 72; h++) {
    const t = new Date(now.getTime() + h * 3600000);
    const lt = localTime(t, tz);
    if (lt.hour === 10 && !['Sat', 'Sun'].includes(lt.weekday)) return new Date(t.getTime() - lt.minute * 60000);
  }
  return now;
}

export async function routeLead(s: Store, lead: Lead, settings: Settings, suppressed: Set<string>, now = new Date()): Promise<boolean> {
  const opts = { settings, suppressed };
  const email = await gate(s, lead, 'email', { ...opts, at: now });
  const callAt = nextCallWindow(lead.contact?.timezone ?? 'America/New_York');
  const call = await gate(s, lead, 'call', { ...opts, at: callAt });
  const mail = await gate(s, lead, 'mail', { ...opts, at: now });
  const sms = await gate(s, lead, 'sms', { ...opts, at: now });
  let any = false;
  if (email.allowed) {
    const subj = EMAIL_SUBJECTS[settings.emailVariantCursor++ % EMAIL_SUBJECTS.length];
    await addMessage(s, { leadId: lead.id, direction: 'outbound', channel: 'email', body: `Subject: ${merge(subj.subject, lead, settings)}\n\n${merge(FIRST_EMAIL, lead, settings)}`, at: now.toISOString(), variant: subj.id, status: 'sent', author: 'sequence', meta: { to: email.target } });
    for (const f of FOLLOW_UPS)
      await addMessage(s, { leadId: lead.id, direction: 'outbound', channel: 'email', body: `Subject: ${merge(f.subject, lead, settings)}\n\n${f.idea}`, at: daysFromNow(f.day, now.getTime()), status: 'scheduled', author: 'sequence', meta: { day: f.day } });
    any = true;
  }
  if (call.allowed) {
    const stacked = new Set(lead.signals.map((x) => x.listType)).size > 1;
    await addTask(s, { leadId: lead.id, type: 'va_call', title: `Call ${lead.contact?.name} re ${lead.address}${stacked ? ' (STACKED)' : ''}`, due: callAt.toISOString(), priority: (lead.score?.total ?? 0) + (stacked ? 100 : 0) });
    any = true;
  }
  if (mail.allowed) {
    await addMessage(s, { leadId: lead.id, direction: 'outbound', channel: 'mail', body: merge(MAIL_PIECE, lead, settings), at: now.toISOString(), status: 'queued', author: 'sequence', meta: { to: mail.target } });
    any = true;
  }
  if (sms.allowed) {
    const v = SMS_VARIANTS[settings.smsVariantCursor++ % SMS_VARIANTS.length];
    await addMessage(s, { leadId: lead.id, direction: 'outbound', channel: 'sms', body: merge(v.body, lead, settings), at: now.toISOString(), variant: v.id, status: 'sent', author: 'sequence', meta: { to: sms.target } });
    any = true;
  }
  lead.status = any ? 'in_outreach' : 'gated';
  lead.updatedAt = now.toISOString();
  await s.put('leads', lead);
  return any;
}
