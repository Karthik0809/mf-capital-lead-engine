// Module 2: clean, dedupe, match, stack.
// Parcel ID is the master key. When a feed omits it we fall back to the USPS-normalized
// address key, then to a fuzzy (same number + ZIP, near-identical street, matching owner)
// match. Anything still ambiguous goes to the VA queue instead of creating a duplicate.

import { fuzzyAddressMatch, normalizeAddress, ownerSimilarity, type ParsedAddress } from '../address';
import { addressLine, taxRoll, type Parcel } from '../connectors/florida';
import type { Lead, RawRecord, Signal } from '../types';

export interface MatchResult {
  method: 'parcel_id' | 'address_key' | 'fuzzy' | 'unmatched' | 'no_tax_roll';
  parcel?: Parcel;
  confidence: number;
  notes: string[];
}

interface RollIndex {
  byParcel: Map<string, Parcel>;
  byKey: Map<string, Parcel>;
  byNumberZip: Map<string, { p: Parcel; a: ParsedAddress }[]>;
}

const g = globalThis as unknown as { __rollIdx?: RollIndex };

function index(): RollIndex {
  if (g.__rollIdx) return g.__rollIdx;
  const idx: RollIndex = { byParcel: new Map(), byKey: new Map(), byNumberZip: new Map() };
  for (const p of taxRoll()) {
    const a = normalizeAddress(`${addressLine(p)} ${p.zip}`);
    idx.byParcel.set(p.parcelId, p);
    idx.byKey.set(`${p.county}|${a.key}`, p);
    const k = `${p.county}|${a.number}`;
    const arr = idx.byNumberZip.get(k) ?? [];
    arr.push({ p, a });
    idx.byNumberZip.set(k, arr);
  }
  g.__rollIdx = idx;
  return idx;
}

export function matchRecord(rec: RawRecord): MatchResult {
  if (rec.state !== 'FL') return { method: 'no_tax_roll', confidence: 0, notes: ['No tax roll loaded for this state yet'] };
  const idx = index();
  const notes: string[] = [];
  const ownerCheck = (p: Parcel) => {
    if (!rec.rawOwner || rec.listType === 'probate') return 1;
    return ownerSimilarity(rec.rawOwner, `${p.ownerFirst} ${p.ownerLast}`);
  };
  if (rec.parcelId && idx.byParcel.has(rec.parcelId)) {
    const p = idx.byParcel.get(rec.parcelId)!;
    const os = ownerCheck(p);
    if (os < 0.6) notes.push(`Owner on filing ("${rec.rawOwner}") differs from tax roll; possible recent sale`);
    return { method: 'parcel_id', parcel: p, confidence: os < 0.6 ? 0.7 : 1, notes };
  }
  const a = normalizeAddress(rec.rawAddress);
  if (a.zip) {
    const exact = idx.byKey.get(`${rec.county}|${a.key}`);
    if (exact) return { method: 'address_key', parcel: exact, confidence: 0.95, notes: [`Matched on standardized address "${a.key}"`] };
  }
  const candidates = idx.byNumberZip.get(`${rec.county}|${a.number}`) ?? [];
  let best: { p: Parcel; score: number; os: number } | undefined;
  for (const c of candidates) {
    const as = fuzzyAddressMatch(a, c.a);
    if (as < 0.8) continue;
    if (a.unit && c.a.unit && a.unit !== c.a.unit) continue;
    const os = ownerCheck(c.p);
    const score = as * 0.6 + os * 0.4;
    if (!best || score > best.score) best = { p: c.p, score, os };
  }
  if (best && best.score >= 0.82 && best.os >= 0.75) {
    return { method: 'fuzzy', parcel: best.p, confidence: Number(best.score.toFixed(2)), notes: [`Fuzzy match (address+owner score ${best.score.toFixed(2)})`] };
  }
  return { method: 'unmatched', confidence: best?.score ?? 0, notes: [best ? `Best candidate scored ${best.score.toFixed(2)} (below 0.82): needs human review` : 'No parcel candidate with this street number'] };
}

export function signalFrom(rec: RawRecord): Signal {
  const detail =
    rec.listType === 'preforeclosure'
      ? `${rec.plaintiff ?? 'Lender'} v. owner${rec.saleDate ? `, sale ${rec.saleDate}` : ''}`
      : rec.listType === 'tax_delinquent'
        ? `${rec.taxYearsOwed} yr(s) unpaid, ${rec.status}`
        : rec.listType === 'code_violation'
          ? `${rec.violationType ?? 'Violation'} (${rec.status ?? 'OPEN'})`
          : rec.listType === 'probate'
            ? `PR: ${rec.personalRepresentative?.name ?? 'unknown'}`
            : rec.listType === 'vacant'
              ? `Spotted driving for dollars${rec.observations?.length ? `: ${rec.observations.join(', ')}` : ''}`
              : `Landlord filing vs tenant`;
  return {
    listType: rec.listType,
    sourceId: rec.sourceId,
    rawId: rec.id,
    caseNumber: rec.caseNumber,
    filingDate: rec.filingDate,
    saleDate: rec.saleDate,
    amount: rec.amount,
    detail,
  };
}

export function leadFromParcel(p: Parcel, rec: RawRecord, now: string): Lead {
  const equityPct = p.justValue ? Math.round(((p.justValue - p.loanBalance) / p.justValue) * 100) : undefined;
  const line = addressLine(p);
  return {
    id: `L-${p.parcelId}`,
    parcelId: p.parcelId,
    addressKey: normalizeAddress(`${line} ${p.zip}`).key,
    address: line,
    city: p.city,
    county: p.county,
    state: p.state,
    zip: p.zip,
    market: p.market,
    propertyType: p.propertyType,
    beds: p.beds,
    baths: p.baths,
    sqft: p.sqft,
    yearBuilt: p.yearBuilt,
    estValue: p.justValue,
    loanBalance: p.loanBalance,
    equityPct,
    ownerName: `${p.ownerFirst} ${p.ownerMiddle} ${p.ownerLast}`,
    mailingAddress: `${p.mailing.line}, ${p.mailing.city}, ${p.mailing.st} ${p.mailing.zip}`,
    absentee: p.absentee,
    homestead: p.homestead,
    lat: p.lat,
    lng: p.lng,
    protectedRecord: p.protectedRecord,
    enriched: true,
    signals: [],
    firstTouch: { sourceId: rec.sourceId, listType: rec.listType, at: rec.pulledAt || now, channel: rec.sourceId === 'driving_for_dollars' ? 'driving_for_dollars' : 'county_list', sourcePartner: 'Chase' },
    status: 'new',
    createdAt: now,
    updatedAt: now,
  };
}

export function leadFromUnenriched(rec: RawRecord, now: string): Lead {
  const a = normalizeAddress(rec.rawAddress);
  return {
    id: `L-ADDR-${rec.state}-${a.key.replace(/[^A-Z0-9]+/g, '-')}`,
    parcelId: `ADDR:${a.key}`,
    addressKey: a.key,
    address: a.line1,
    city: a.city || (rec.state === 'IL' ? 'CHICAGO' : ''),
    county: rec.county,
    state: rec.state,
    zip: a.zip,
    market: rec.state === 'IL' ? 'Chicago' : rec.county,
    propertyType: 'UNKNOWN',
    ownerName: rec.rawOwner || 'UNKNOWN (needs enrichment)',
    mailingAddress: '',
    absentee: false,
    enriched: false,
    signals: [],
    firstTouch: { sourceId: rec.sourceId, listType: rec.listType, at: now, channel: 'county_list', sourcePartner: 'Chase' },
    status: 'needs_review',
    reviewReasons: ['No parcel/owner data for this state yet: enrich via vendor or assessor before skip tracing'],
    createdAt: now,
    updatedAt: now,
  };
}

/** Merge a signal into a lead. Returns false when this exact record was already stacked (dedupe). */
export function stackSignal(lead: Lead, rec: RawRecord): boolean {
  if (lead.signals.some((s) => s.rawId === rec.id || (s.caseNumber === rec.caseNumber && s.listType === rec.listType))) return false;
  lead.signals.push(signalFrom(rec));
  if (rec.listType === 'probate' && rec.personalRepresentative) {
    lead.reviewReasons = lead.reviewReasons?.filter((r) => !r.startsWith('Probate')) ?? [];
  }
  return true;
}
