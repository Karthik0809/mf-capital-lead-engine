// LIVE connector: City of Chicago "Building Violations" open dataset (Socrata API, no scraping).
// https://data.cityofchicago.org/Buildings/Building-Violations/22u3-xenr
// Records carry no parcel ID or owner, so they land as "needs enrichment" and route to the
// VA review queue. Illinois is also on legal hold, so the compliance gate blocks outreach:
// the pipeline shows the data flowing while the guardrails hold.

import type { RawRecord, SourceRegistryRow } from '../types';

interface SocrataRow {
  id?: string;
  violation_date?: string;
  violation_code?: string;
  violation_status?: string;
  violation_description?: string;
  address?: string;
  property_group?: string;
  latitude?: string;
  longitude?: string;
}

export async function pullChicago(src: SourceRegistryRow, limit = 25): Promise<RawRecord[]> {
  const url = new URL(src.sourceUrl);
  url.searchParams.set('$where', "violation_status='OPEN'");
  url.searchParams.set('$order', 'violation_date DESC');
  url.searchParams.set('$limit', String(limit));
  const res = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`Socrata responded ${res.status}`);
  const rows = (await res.json()) as SocrataRow[];
  if (!Array.isArray(rows)) throw new Error('Unexpected payload shape (not an array): stopping instead of guessing');
  const required = ['address', 'violation_date'];
  if (rows.length && !required.every((k) => k in rows[0])) {
    throw new Error(`Format changed: expected fields ${required.join(', ')}. Stopping and alerting.`);
  }
  const now = new Date().toISOString();
  return rows.map((r) => ({
    id: `${src.id}:${r.id ?? `${r.address ?? ''}${r.violation_date ?? ''}`}`,
    sourceId: src.id,
    county: src.county,
    state: src.state,
    listType: 'code_violation',
    pulledAt: now,
    caseNumber: String(r.id ?? ''),
    filingDate: (r.violation_date ?? now).slice(0, 10),
    rawAddress: `${r.address ?? ''}, CHICAGO, IL`,
    rawOwner: '',
    violationType: r.violation_description?.slice(0, 80),
    status: r.violation_status,
    payload: { code: r.violation_code, lat: r.latitude, lng: r.longitude, group: r.property_group },
  }));
}
