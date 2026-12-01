// Driving for dollars: a run-down or vacant-looking house spotted in person. The mobile form
// sends a photo + address; the record goes through the same pipeline as a county record:
// standardize → match to the parcel → stack → score → skip trace (daily cap) → compliance gate → route.

import { normalizeAddress } from '../address';
import { addTask, getSettings, RunLogger, suppressedSet } from '../ctx';
import { addressLine, taxRoll } from '../connectors/florida';
import { PILOT_COUNTIES } from '../geo';
import type { Store } from '../store';
import type { Lead, RawRecord } from '../types';
import { leadFromParcel, matchRecord, stackSignal } from './match';
import { routeLead } from './run';
import { outreachStart, scoreLead } from './score';
import { skipTrace } from './skiptrace';

export const OBSERVATIONS = ['Vacant / boarded', 'Overgrown yard', 'Roof damage', 'Mail piling up', 'Broken windows', 'Code notice posted', 'Junk vehicles', 'Peeling paint'] as const;

export interface D4DInput {
  address: string;
  photo?: string;
  observations?: string[];
  notes?: string;
  spotter?: string;
}

export interface D4DResult {
  ok: boolean;
  leadId?: string;
  steps: { step: string; ok: boolean; detail: string }[];
}

export async function submitD4D(s: Store, input: D4DInput): Promise<D4DResult> {
  const log = new RunLogger('Driving for dollars', `mobile form (${input.spotter || 'field'})`);
  const steps: D4DResult['steps'] = [];
  const settings = await getSettings(s);
  const now = new Date().toISOString();
  const a = normalizeAddress(input.address);
  steps.push({ step: 'Standardize address', ok: !!a.number, detail: a.key || 'Could not read a street number' });

  const counties = PILOT_COUNTIES.filter((c) => !a.zip || (c.zips as readonly string[]).includes(a.zip)).map((c) => c.county);
  const base: RawRecord = {
    id: `driving_for_dollars:${Date.now().toString(36)}`, sourceId: 'driving_for_dollars', county: counties[0] ?? 'Unknown', state: 'FL', listType: 'vacant',
    pulledAt: now, caseNumber: `D4D-${Date.now().toString(36).toUpperCase()}`, filingDate: now.slice(0, 10), rawAddress: input.address, rawOwner: '',
    photo: input.photo, observations: input.observations ?? [], status: 'OBSERVED', payload: { notes: input.notes ?? '', spotter: input.spotter ?? '' },
  };
  let rec = base;
  let match = matchRecord(base);
  for (const county of counties) {
    const r = { ...base, county };
    const m = matchRecord(r);
    if (m.parcel) {
      rec = r;
      match = m;
      break;
    }
  }
  log.log.inCount = 1;
  if (!match.parcel) {
    await s.put('raw', { ...rec, matchMethod: 'unmatched' });
    await addTask(s, { leadId: rec.id, type: 'review_match', title: `Driving for dollars: match "${input.address}" by hand`, due: now, priority: 3 });
    steps.push({ step: 'Match to parcel', ok: false, detail: `${match.notes[0] ?? 'No parcel found'}: sent to the VA review queue` });
    await log.finish(s);
    return { ok: false, steps };
  }
  const p = match.parcel;
  steps.push({ step: 'Match to parcel', ok: true, detail: `${p.parcelId} via ${match.method.replace('_', ' ')} (${p.county} County)` });
  if (p.propertyType !== 'SFR') {
    await s.put('raw', { ...rec, matchMethod: `dropped:${p.propertyType}` });
    steps.push({ step: 'Buy box', ok: false, detail: `${p.propertyType} parcel: outside the single-family buy box` });
    await log.finish(s);
    return { ok: false, steps };
  }

  const id = `L-${p.parcelId}`;
  const existing = await s.get<Lead>('leads', id);
  const lead = existing ?? leadFromParcel(p, rec, now);
  stackSignal(lead, rec);
  const lists = [...new Set(lead.signals.map((x) => x.listType))];
  steps.push({ step: existing ? 'Stack on existing lead' : 'Create lead', ok: true, detail: existing ? `Now on ${lists.length} lists: ${lists.join(', ').replace(/_/g, ' ')}` : `New lead for ${lead.ownerName}` });

  lead.score = scoreLead(lead, settings);
  lead.outreachEligibleAfter = outreachStart(lead);
  if (lead.status === 'new') lead.status = 'scored';
  steps.push({ step: 'Score', ok: true, detail: `${lead.score.total}/100${lead.score.flags.length ? ` · ${lead.score.flags.join(', ').replace(/_/g, ' ')}` : ''}` });
  await s.put('raw', { ...rec, matchedLeadId: lead.id, matchMethod: match.method });

  // Skip trace right away (same cutoff and daily cap as the morning run).
  if (lead.status === 'scored' && !lead.skipTrace) {
    const all = await s.all<Lead>('leads');
    const today = now.slice(0, 10);
    const spent = all.filter((l) => l.skipTrace?.at.startsWith(today)).reduce((x, l) => x + (l.skipTrace?.cost ?? 0), 0);
    // A spotted house skips the score cutoff (a person picked it on purpose) but still respects the daily cap.
    if (spent + settings.skipTraceCostPerRecord > settings.skipTraceDailyCap) steps.push({ step: 'Skip trace', ok: false, detail: `Daily cap ($${settings.skipTraceDailyCap}) reached: queued for tomorrow` });
    else {
      const res = skipTrace(lead, await suppressedSet(s));
      lead.skipTrace = { at: now, hit: res.hit, cost: settings.skipTraceCostPerRecord };
      log.log.cost = settings.skipTraceCostPerRecord;
      if (res.hit) {
        lead.contact = res.contact;
        lead.status = 'skip_traced';
      }
      steps.push({ step: 'Skip trace', ok: res.hit, detail: res.hit ? `${res.contact!.phones.length} phone(s), ${res.contact!.emails.length} email(s) for ${res.contact!.name}` : 'No hit' });
    }
  }
  await s.put('leads', lead);

  if (lead.status === 'skip_traced') {
    const routed = await routeLead(s, lead, settings, await suppressedSet(s));
    await s.put('meta', settings);
    steps.push({ step: 'Compliance gate → outreach', ok: routed, detail: routed ? 'Email sequence, VA call queue and/or mail queued' : 'Every channel blocked by the gate (see the lead)' });
    log.log.outCount = routed ? 1 : 0;
  }
  log.note(`${addressLine(p)}: ${steps.map((x) => `${x.step} ${x.ok ? '✓' : '✕'}`).join(' · ')}`);
  await log.finish(s);
  return { ok: true, leadId: lead.id, steps };
}

/** Nearby houses for the demo form: distress-prone single-family parcels not yet in the pipeline. */
export async function d4dSuggestions(s: Store, county = 'Duval', n = 6) {
  const leads = new Set((await s.all<Lead>('leads')).map((l) => l.parcelId));
  return taxRoll()
    .filter((p) => p.county === county && p.propertyType === 'SFR' && p.distressProne && !leads.has(p.parcelId))
    .slice(0, n)
    .map((p) => ({ address: `${addressLine(p)}, ${p.city}, FL ${p.zip}`, parcelId: p.parcelId }));
}

/** Recent driving-for-dollars submissions (for the field log). */
export async function d4dRecent(s: Store) {
  const raw = (await s.all<RawRecord>('raw')).filter((r) => r.sourceId === 'driving_for_dollars').sort((a, b) => b.pulledAt.localeCompare(a.pulledAt));
  const out = [];
  for (const r of raw.slice(0, 12)) {
    const lead = r.matchedLeadId ? await s.get<Lead>('leads', r.matchedLeadId) : undefined;
    out.push({ id: r.id, at: r.pulledAt, address: r.rawAddress, photo: r.photo, observations: r.observations ?? [], match: r.matchMethod, lead: lead && { id: lead.id, status: lead.status, score: lead.score?.total ?? 0, lists: [...new Set(lead.signals.map((x) => x.listType))] } });
  }
  return out;
}
