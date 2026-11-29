// Outreach scripts from the plan. Brackets are merge fields filled from the lead record.

import type { Lead, Settings } from './types';

export const SMS_VARIANTS = [
  { id: 'A-short', body: 'Hi [First Name], this is Reed with BrightPath Home Buyers. Would you consider a cash offer on [Street Address]? Reply STOP to opt out.' },
  { id: 'B-conversational', body: "Hi [First Name], Reed here with BrightPath Home Buyers. I'm looking for a home in [City] and wanted to see if you'd ever think about selling [Street Address]. Reply STOP to opt out." },
  { id: 'C-low-pressure', body: "Hi [First Name], this is Reed with BrightPath Home Buyers. No pressure at all, but if you've thought about selling [Street Address], I'd be happy to make a cash offer. Reply STOP to opt out." },
  { id: 'D-as-is', body: 'Hi [First Name], Reed with BrightPath Home Buyers. We buy houses as-is, with no repairs or agent fees. Any interest in an offer on [Street Address]? Reply STOP to opt out.' },
  { id: 'E-quick-call', body: 'Hi [First Name], this is Reed with BrightPath Home Buyers. Do you have two minutes this week to talk about [Street Address]? Reply STOP to opt out.' },
];

export const EMAIL_SUBJECTS = [
  { id: 'S1', subject: 'Cash offer for [Street Address]' },
  { id: 'S2', subject: 'Question about [Street Address]' },
];

export const FIRST_EMAIL = `Hi [First Name],

My name is Reed, and I'm with BrightPath Home Buyers. We buy houses in [City] for cash, as-is, so there's no need for repairs, cleaning, or showings, and we can close on your timeline.

I'm reaching out about [Street Address]. If you've thought about selling, I'd be glad to give you a no-obligation cash offer. If now isn't the right time, no problem at all.

Would you be open to a quick call this week?

Reed
BrightPath Home Buyers
[Phone]

If you'd rather not hear from us, reply "remove" and we won't contact you again.
[Company Address] · Unsubscribe: [Unsubscribe]`;

export const FOLLOW_UPS = [
  { day: 3, subject: 'Following up on [Street Address]', idea: 'Short reminder: cash, as-is, flexible closing.' },
  { day: 10, subject: 'A few ways we can help', idea: 'Options: fast close, later close date, help with moving, taking items left in the house.' },
  { day: 21, subject: 'How the process works', idea: 'Three simple steps: talk, see the house, get a written offer.' },
  { day: 45, subject: 'Still interested in [Street Address]', idea: 'Brief check-in.' },
  { day: 90, subject: 'Checking in', idea: 'Quarterly nurture from here on, until they reply or opt out.' },
];

export const CALL_OPENER =
  "Hi, is this [First Name]? This is Reed with BrightPath Home Buyers. I'm calling about [Street Address]. I buy houses in the area for cash, and I wanted to see if you'd consider an offer. Is now an OK time for a minute?";

export const MAIL_PIECE = 'Postcard: "We buy houses in [City] as-is for cash: [Street Address]". Call Reed at [Phone].';

const cap = (s: string) => s.toLowerCase().replace(/\b\w/g, (m) => m.toUpperCase());

export function firstName(lead: Lead): string {
  const n = lead.contact?.name ?? lead.ownerName;
  return cap(n.replace(/^ESTATE OF /, '').split(/\s+/)[0] ?? 'there');
}

export function merge(tpl: string, lead: Lead, settings: Settings, extra: Record<string, string> = {}): string {
  const fields: Record<string, string> = {
    'First Name': firstName(lead),
    'Street Address': cap(lead.address),
    City: cap(lead.city || lead.market),
    Phone: settings.reedPhone,
    'Company Address': settings.companyAddress,
    Unsubscribe: settings.unsubscribeUrl,
    ...extra,
  };
  return tpl.replace(/\[([^\]]+)\]/g, (m, k) => fields[k] ?? m);
}
