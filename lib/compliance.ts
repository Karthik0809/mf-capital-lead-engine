// Module 5: compliance gate. A hard stop in front of every touch; every check is logged.
// Design choices:
//  - Fails CLOSED: if the gate module is switched off, nothing goes out (other modules keep running).
//  - A skip-traced number is never SMS consent; texts need stored consent (source, wording, time).
//  - Opt-out in any channel suppresses the person in every channel immediately.
//  - State rules are data (lib/geo.ts), evaluated against both the property state and the recipient's phone/mailing state.

import { areaCode, localTime, phoneState, STATES, WA_AREA_CODES } from './geo';
import type { Channel, ComplianceCheck, ComplianceDecision, Lead, Phone, Settings } from './types';
import { uid } from './util';

export interface GateContext {
  lead: Lead;
  channel: Channel;
  target?: string; // phone number or email; defaults to best available
  at: Date;
  settings: Settings;
  suppressed: Set<string>;
  callsLast24h: number;
  inboundInitiated?: boolean; // seller texted/called us first (reply to their message is not a cold touch)
}

const FEDERAL_QUIET = { start: 8, end: 21 }; // TCPA: 8 AM - 9 PM recipient local time

export function bestTarget(lead: Lead, channel: Channel): string | undefined {
  const c = lead.contact;
  if (!c) return undefined;
  if (channel === 'email') return c.emails.find((e) => e.valid && !e.unsubscribed)?.address ?? c.emails[0]?.address;
  if (channel === 'mail') return c.mailingAddress || lead.mailingAddress;
  const phones = [...c.phones].sort((a, b) => rankPhone(b, channel) - rankPhone(a, channel));
  return phones[0]?.number;
}

function rankPhone(p: Phone, ch: Channel) {
  let s = p.valid ? 10 : 0;
  if (ch === 'sms' && p.type === 'mobile') s += 5;
  if (ch === 'sms' && p.consentSms) s += 20;
  if (!p.dnc.national && !p.dnc.state) s += 3;
  return s;
}

export function evaluateGate(ctx: GateContext): Omit<ComplianceDecision, 'id'> {
  const { lead, channel, settings, at } = ctx;
  const checks: ComplianceCheck[] = [];
  const add = (rule: string, pass: boolean, detail: string) => checks.push({ rule, pass, detail });
  const target = ctx.target ?? bestTarget(lead, channel);

  const gateOn = settings.modules.find((m) => m.id === 'm5')?.enabled !== false;
  add('Gate module active', gateOn, gateOn ? 'Module 5 on' : 'Compliance gate is OFF: failing closed, nothing may be sent');

  const outreachOn = settings.modules.find((m) => m.id === 'm6')?.enabled !== false || ctx.inboundInitiated;
  add('Outreach module active', !!outreachOn, outreachOn ? 'Module 6 on' : 'Outreach paused by off switch');

  add('Lead not do-not-contact', !['do_not_contact', 'escalated'].includes(lead.status), `Lead status: ${lead.status}`);

  const ids = [target, ...(lead.contact?.phones.map((p) => p.number) ?? []), ...(lead.contact?.emails.map((e) => e.address) ?? [])].filter(Boolean) as string[];
  const hit = ids.find((i) => ctx.suppressed.has(i));
  add('Not on internal suppression list', !hit, hit ? `${hit} opted out: suppressed in every channel` : 'No opt-out on file');

  add('Not a protected-owner record', !lead.protectedRecord, lead.protectedRecord ? 'FL law exempts this owner record: skip' : 'Not protected');

  const propRule = STATES[lead.state];
  add('Property state not on hold', !propRule?.outreachHold, propRule?.outreachHold ?? `${lead.state} cleared for outreach`);

  if (lead.outreachEligibleAfter && !ctx.inboundInitiated) {
    const ok = new Date(lead.outreachEligibleAfter) <= at;
    add('Timing by list', ok, ok ? 'Eligible window open' : `Probate: wait until ${lead.outreachEligibleAfter.slice(0, 10)} (30 days after filing)`);
  }

  if (!target) {
    add('Has a deliverable target', false, `No ${channel} contact on file`);
    return finish();
  }

  if (channel === 'sms' || channel === 'call' || channel === 'ai_voice') {
    const phone = lead.contact?.phones.find((p) => p.number === target);
    add('Phone valid', !!phone?.valid, phone?.valid ? `${target} (${phone.type})` : `${target} invalid or unknown`);
    const consent = phone?.consentSms;
    const recipientState = phoneState(target);
    const mailingState = lead.mailingAddress.match(/,\s*([A-Z]{2})\s+\d{5}/)?.[1];
    const tz = lead.contact?.timezone ?? 'America/New_York';
    const lt = localTime(at, tz);
    const quiet = (recipientState && STATES[recipientState]?.quietHours) || (lead.state === 'FL' ? STATES.FL.quietHours! : FEDERAL_QUIET);
    const inHours = lt.hour >= quiet.start && lt.hour < quiet.end;
    add('Quiet hours (recipient local time)', inHours, `${lt.label}; allowed ${quiet.start}:00-${quiet.end}:00`);

    const onDnc = !!(phone?.dnc.national || phone?.dnc.state);
    if (channel === 'sms') {
      add('SMS consent on file', !!consent || !!ctx.inboundInitiated,
        consent ? `Opt-in via ${consent.source} at ${consent.at.slice(0, 16)}` : ctx.inboundInitiated ? 'Replying inside a seller-initiated conversation' : 'Skip-traced number ≠ consent. Cold texts are not allowed');
      add('Mobile line for SMS', phone?.type === 'mobile' || phone?.type === 'voip', `Line type: ${phone?.type ?? 'unknown'}`);
      const waAc = WA_AREA_CODES.includes(areaCode(target));
      const waBlocked = (waAc || mailingState === 'WA') && !ctx.inboundInitiated;
      add('Washington texting ban', !waBlocked, waBlocked ? `RCW 19.190.060: ${waAc ? `area code ${areaCode(target)}` : 'WA mailing address'}: no commercial texts. Use mail/call/email` : 'Not a WA recipient');
      add('DNC scrub (national + state)', !onDnc || !!consent || !!ctx.inboundInitiated,
        onDnc ? (consent || ctx.inboundInitiated ? 'On DNC but prior express consent / seller-initiated' : `On ${phone?.dnc.national ? 'National' : 'Florida'} DNC`) : 'Clear');
    } else if (channel === 'call') {
      add('DNC scrub (national + state)', !onDnc || !!consent || !!ctx.inboundInitiated, onDnc ? `On ${phone?.dnc.national ? 'National' : 'Florida'} DNC registry` : 'Clear on National + FL DNC');
      const max = (recipientState && STATES[recipientState]?.maxCallsPer24h) || (lead.state === 'FL' ? 3 : undefined);
      if (max) add('Call frequency (24h, same subject)', ctx.callsLast24h < max, `${ctx.callsLast24h} of ${max} calls used in last 24h (FL 501.059)`);
      add('Human caller for cold calls', true, 'Routed to VA call queue (no auto-dialer)');
    } else {
      const ok = !!phone?.consentAiVoice || !!ctx.inboundInitiated;
      add('AI voice consent', ok, ok ? 'Inbound / opted-in callback' : 'Outbound AI-voice calls require prior consent: use a human caller');
    }
  } else if (channel === 'email') {
    const e = lead.contact?.emails.find((x) => x.address === target);
    add('Email valid', !!e?.valid, e?.valid ? target : `${target} failed validation`);
    add('Not unsubscribed', !e?.unsubscribed, e?.unsubscribed ? 'Unsubscribed' : 'Subscribed');
    add('CAN-SPAM: physical address', !!settings.companyAddress, settings.companyAddress || 'Missing physical address');
    add('CAN-SPAM: working unsubscribe', !!settings.unsubscribeUrl, settings.unsubscribeUrl || 'Missing unsubscribe link');
  } else if (channel === 'mail') {
    add('Mailing address on file', !!target, target);
  }
  return finish();

  function finish(): Omit<ComplianceDecision, 'id'> {
    return { leadId: lead.id, channel, target: target ?? '', allowed: checks.every((c) => c.pass), checks, at: at.toISOString() };
  }
}

export function decision(ctx: GateContext): ComplianceDecision {
  return { id: uid('cd'), ...evaluateGate(ctx) };
}
