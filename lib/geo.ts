// Per-state settings (stored as data, not code paths) so an agent cannot send a message
// or sign a contract a state's rules do not allow. Research notes for attorney review, not legal advice.

export interface StateRule {
  code: string;
  name: string;
  foreclosure: 'judicial' | 'non_judicial' | 'both';
  earliestSignal: string;
  wave: 1 | 2 | 3 | 4;
  marketStatus: 'approved' | 'restricted' | 'excluded';
  outreachHold?: string; // blocks all outbound outreach for properties in this state
  blockSmsToResidents?: string;
  quietHours?: { start: number; end: number };
  maxCallsPer24h?: number;
  disclosureRequired?: string;
  timezone: string;
}

export const STATES: Record<string, StateRule> = {
  FL: { code: 'FL', name: 'Florida', foreclosure: 'judicial', earliestSignal: 'Lis pendens (Clerk Official Records)', wave: 1, marketStatus: 'approved', quietHours: { start: 8, end: 20 }, maxCallsPer24h: 3, timezone: 'America/New_York' },
  GA: { code: 'GA', name: 'Georgia', foreclosure: 'non_judicial', earliestSignal: 'Notice of Sale Under Power (legal newspaper)', wave: 2, marketStatus: 'approved', timezone: 'America/New_York' },
  AL: { code: 'AL', name: 'Alabama', foreclosure: 'non_judicial', earliestSignal: 'Sale notice, 3 weeks in county newspaper', wave: 2, marketStatus: 'approved', timezone: 'America/Chicago' },
  WI: { code: 'WI', name: 'Wisconsin', foreclosure: 'judicial', earliestSignal: 'Circuit court case (WCCA)', wave: 3, marketStatus: 'restricted', disclosureRequired: 'Wholesaling disclosure (attorney to supply)', timezone: 'America/Chicago' },
  IL: { code: 'IL', name: 'Illinois', foreclosure: 'judicial', earliestSignal: 'Chancery case + recorded lis pendens', wave: 4, marketStatus: 'restricted', outreachHold: 'Illinois: >1 wholesale deal per 12 months requires a broker license. Hold until a licensed partner is in place.', timezone: 'America/Chicago' },
  CA: { code: 'CA', name: 'California', foreclosure: 'non_judicial', earliestSignal: 'Notice of Default (county recorder)', wave: 4, marketStatus: 'approved', timezone: 'America/Los_Angeles' },
  KY: { code: 'KY', name: 'Kentucky', foreclosure: 'judicial', earliestSignal: 'Circuit court suit; lis pendens', wave: 2, marketStatus: 'restricted', disclosureRequired: 'License requirement unverified: attorney to confirm', timezone: 'America/New_York' },
  IN: { code: 'IN', name: 'Indiana', foreclosure: 'judicial', earliestSignal: 'Court case (MyCase)', wave: 2, marketStatus: 'approved', timezone: 'America/Indiana/Indianapolis' },
  MI: { code: 'MI', name: 'Michigan', foreclosure: 'non_judicial', earliestSignal: "Sheriff's sale notice, 4 weeks", wave: 3, marketStatus: 'approved', timezone: 'America/Detroit' },
  AR: { code: 'AR', name: 'Arkansas', foreclosure: 'both', earliestSignal: 'Notice of default or circuit suit', wave: 2, marketStatus: 'approved', timezone: 'America/Chicago' },
  DE: { code: 'DE', name: 'Delaware', foreclosure: 'judicial', earliestSignal: 'Superior Court foreclosure case', wave: 3, marketStatus: 'approved', timezone: 'America/New_York' },
  ID: { code: 'ID', name: 'Idaho', foreclosure: 'non_judicial', earliestSignal: 'Notice of default (recorder)', wave: 3, marketStatus: 'approved', timezone: 'America/Boise' },
  IA: { code: 'IA', name: 'Iowa', foreclosure: 'judicial', earliestSignal: 'District court petition', wave: 3, marketStatus: 'restricted', disclosureRequired: 'Wholesaling disclosure (attorney to supply)', timezone: 'America/Chicago' },
  NE: { code: 'NE', name: 'Nebraska', foreclosure: 'non_judicial', earliestSignal: 'Notice of default (register of deeds)', wave: 3, marketStatus: 'restricted', disclosureRequired: 'Wholesaling disclosure (attorney to supply)', timezone: 'America/Chicago' },
  MA: { code: 'MA', name: 'Massachusetts', foreclosure: 'non_judicial', earliestSignal: 'Land Court Servicemembers case', wave: 4, marketStatus: 'approved', timezone: 'America/New_York' },
  WV: { code: 'WV', name: 'West Virginia', foreclosure: 'non_judicial', earliestSignal: 'Trustee sale notice', wave: 3, marketStatus: 'approved', timezone: 'America/New_York' },
  NC: { code: 'NC', name: 'North Carolina', foreclosure: 'non_judicial', earliestSignal: 'Clerk special proceeding', wave: 2, marketStatus: 'approved', timezone: 'America/New_York' },
  MO: { code: 'MO', name: 'Missouri', foreclosure: 'non_judicial', earliestSignal: "Trustee's sale notice", wave: 2, marketStatus: 'restricted', disclosureRequired: 'Wholesaling disclosure (attorney to supply)', timezone: 'America/Chicago' },
  TN: { code: 'TN', name: 'Tennessee', foreclosure: 'non_judicial', earliestSignal: 'Trustee sale notice (approved notice sites)', wave: 2, marketStatus: 'restricted', disclosureRequired: 'Wholesaling disclosure (attorney to supply)', timezone: 'America/Chicago' },
  WA: { code: 'WA', name: 'Washington', foreclosure: 'non_judicial', earliestSignal: 'Notice of default, then Notice of Trustee Sale', wave: 4, marketStatus: 'approved', blockSmsToResidents: 'RCW 19.190.060 bars commercial texts to WA residents; WA area codes presumed in-state.', timezone: 'America/Los_Angeles' },
};

export const WA_AREA_CODES = ['206', '253', '360', '425', '509', '564'];

// Area code -> state for numbers the skip tracer returns (subset sufficient for the pilot + out-of-state absentee owners).
export const AREA_CODES: Record<string, string> = {
  '904': 'FL', '813': 'FL', '727': 'FL', '407': 'FL', '321': 'FL', '689': 'FL', '561': 'FL', '954': 'FL', '305': 'FL', '352': 'FL', '863': 'FL', '772': 'FL', '850': 'FL',
  '404': 'GA', '678': 'GA', '770': 'GA', '312': 'IL', '773': 'IL', '872': 'IL', '630': 'IL',
  '206': 'WA', '253': 'WA', '360': 'WA', '425': 'WA', '509': 'WA', '564': 'WA',
  '212': 'NY', '718': 'NY', '917': 'NY', '617': 'MA', '704': 'NC', '919': 'NC', '615': 'TN', '901': 'TN',
  '313': 'MI', '502': 'KY', '317': 'IN', '214': 'TX', '512': 'TX', '602': 'AZ', '303': 'CO', '415': 'CA', '619': 'CA',
};

const TZ_BY_STATE: Record<string, string> = {
  NY: 'America/New_York', TX: 'America/Chicago', AZ: 'America/Phoenix', CO: 'America/Denver',
};

export function phoneState(e164: string): string | undefined {
  const digits = e164.replace(/\D/g, '');
  const ac = digits.length === 11 ? digits.slice(1, 4) : digits.slice(0, 3);
  return AREA_CODES[ac];
}

export function areaCode(e164: string): string {
  const digits = e164.replace(/\D/g, '');
  return digits.length === 11 ? digits.slice(1, 4) : digits.slice(0, 3);
}

export function timezoneForState(st: string | undefined): string {
  if (!st) return 'America/New_York';
  return STATES[st]?.timezone ?? TZ_BY_STATE[st] ?? 'America/New_York';
}

/** Local hour (0-23) and weekday in a given IANA timezone. */
export function localTime(at: Date, tz: string): { hour: number; minute: number; weekday: string; label: string } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hour: 'numeric', minute: '2-digit', hourCycle: 'h23', weekday: 'short',
  }).formatToParts(at);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  const hour = Number(get('hour')) % 24;
  const minute = Number(get('minute'));
  return { hour, minute, weekday: get('weekday'), label: `${get('weekday')} ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')} ${tz.split('/')[1]?.replace('_', ' ')}` };
}

// 20 target states -> markets (county) from the plan; FL pilot counties come first.
export const PILOT_COUNTIES = [
  { county: 'Duval', state: 'FL', market: 'Jacksonville', zips: ['32205', '32207', '32208', '32210', '32244'], city: 'JACKSONVILLE', areaCodes: ['904'] },
  { county: 'Hillsborough', state: 'FL', market: 'Tampa', zips: ['33603', '33604', '33610', '33612', '33619'], city: 'TAMPA', areaCodes: ['813'] },
  { county: 'Orange', state: 'FL', market: 'Orlando', zips: ['32805', '32808', '32811', '32822', '32839'], city: 'ORLANDO', areaCodes: ['407', '689'] },
] as const;
