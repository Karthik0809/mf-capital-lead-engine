// Module 4: skip tracing (vendor stand-in) + DNC scrub service stand-in.
// Only records above the score cutoff are sent, highest score first, until the daily
// spend cap is reached. Results are deterministic per contact so reruns are stable.

import { AREA_CODES, timezoneForState } from '../geo';
import type { Contact, Lead, Phone, PhoneType } from '../types';
import { frac, rng } from '../util';

const LOCAL_AC: Record<string, string[]> = { Duval: ['904'], Hillsborough: ['813', '727'], Orange: ['407', '321'], Cook: ['312', '773'] };

export function nationalDnc(number: string) {
  return frac(`dnc:${number}`) < 0.17;
}
export function stateDnc(number: string, state?: string) {
  return state === 'FL' && frac(`fldnc:${number}`) < 0.06;
}

export function skipTrace(lead: Lead, suppressed: Set<string>): { hit: boolean; contact?: Contact } {
  const probate = lead.signals.find((s) => s.listType === 'probate');
  const prName = probate?.detail?.startsWith('PR: ') ? probate.detail.slice(4) : undefined;
  const name = prName ?? lead.ownerName;
  const role = prName ? 'personal_representative' : 'owner';
  const key = `${lead.parcelId}|${name}`;
  const r = rng(`skip:${key}`);
  if (!r.chance(0.8)) return { hit: false };
  const mailingState = lead.mailingAddress.match(/,\s*([A-Z]{2})\s+\d{5}/)?.[1] ?? lead.state;
  // Out-of-state owners get their home-state area code.
  const oosAc = Object.entries(AREA_CODES).filter(([, st]) => st === mailingState).map(([ac]) => ac);
  const acs = mailingState !== lead.state && oosAc.length ? oosAc : LOCAL_AC[lead.county] ?? ['904'];
  const nPhones = r.int(1, 3);
  const phones: Phone[] = [];
  for (let i = 0; i < nPhones; i++) {
    const ac = r.pick(acs);
    const number = `+1${ac}${r.int(200, 989)}${String(r.int(0, 9999)).padStart(4, '0')}`;
    const t = r.next();
    const type: PhoneType = t < 0.66 ? 'mobile' : t < 0.9 ? 'landline' : 'voip';
    const st = AREA_CODES[ac];
    phones.push({
      number,
      type,
      valid: r.chance(0.9),
      dnc: { national: nationalDnc(number), state: stateDnc(number, st), internal: suppressed.has(number) },
    });
  }
  const emails: Contact['emails'] = r.chance(0.6)
    ? [{ address: `${name.toLowerCase().split(' ')[0]}.${name.toLowerCase().split(' ').slice(-1)[0]}${r.int(1, 99)}@${r.pick(['gmail.com', 'yahoo.com', 'outlook.com', 'aol.com'])}`, valid: r.chance(0.86) }]
    : [];
  for (const e of emails) if (suppressed.has(e.address)) e.unsubscribed = true;
  return {
    hit: true,
    contact: {
      name,
      role,
      phones,
      emails,
      mailingAddress: lead.mailingAddress,
      timezone: timezoneForState(mailingState),
    },
  };
}
