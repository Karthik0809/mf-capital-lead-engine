// National rollout in four waves. A state moves to LIVE only when (1) its registry rows are filled
// for the four core lists, (2) its pulls have run clean for 14 days, and (3) the attorney has
// signed off on its legal flags. Inside each state, start with the top Redfin metros.

import { getSettings } from './ctx';
import { STATES } from './geo';
import type { Store } from './store';
import type { RawRecord, SourceRegistryRow } from './types';

const CORE = ['preforeclosure', 'tax_delinquent', 'code_violation', 'probate'] as const;
const WAVE_TIMING: Record<number, string> = { 1: 'Months 1–3', 2: 'Months 4–6', 3: 'Months 7–9', 4: 'Months 10–12' };

export async function rolloutBoard(s: Store) {
  const [registry, raw, settings] = await Promise.all([s.all<SourceRegistryRow>('registry'), s.all<RawRecord>('raw'), getSettings(s)]);
  const since = Date.now() - 14 * 86400000;
  const states = Object.values(STATES).map((st) => {
    const rows = registry.filter((r) => r.state === st.code);
    const counties = [...new Set(rows.map((r) => r.county))];
    // Every county must have a usable row for each core list.
    const filled = counties.length ? Math.min(...counties.map((c) => CORE.filter((lt) => rows.some((r) => r.county === c && r.listType === lt && r.termsChecked && !r.requestOnly)).length)) : 0;
    const cleanDays = new Set(raw.filter((r) => r.state === st.code && new Date(r.pulledAt).getTime() >= since).map((r) => r.pulledAt.slice(0, 10))).size;
    const failing = rows.filter((r) => r.status === 'red').length;
    const signed = !!settings.attorneySignoff?.[st.code];
    const checks = [
      { label: 'Registry rows filled (4 core lists × every county)', ok: counties.length > 0 && filled === 4, detail: counties.length ? `${filled}/4 lists usable in every county (${counties.length} counties)` : 'No registry rows yet' },
      { label: 'Pulls clean for 14 days', ok: cleanDays >= 14 && failing === 0, detail: `${cleanDays}/14 days${failing ? ` · ${failing} source(s) failing` : ''}` },
      { label: 'Attorney sign-off on legal flags', ok: signed, detail: signed ? 'Signed off' : st.outreachHold ? `Pending. ${st.outreachHold}` : st.disclosureRequired ? `Pending: ${st.disclosureRequired}` : 'Pending' },
    ];
    const met = checks.filter((c) => c.ok).length;
    const status = met === 3 ? 'live' : counties.length ? 'building' : 'not_started';
    return { code: st.code, name: st.name, wave: st.wave, timing: WAVE_TIMING[st.wave], marketStatus: st.marketStatus, foreclosure: st.foreclosure, counties, checks, met, status, signed };
  });
  const waves = [1, 2, 3, 4].map((w) => ({ wave: w, timing: WAVE_TIMING[w], states: states.filter((x) => x.wave === w) }));
  return { waves, live: states.filter((x) => x.status === 'live').length, building: states.filter((x) => x.status === 'building').length };
}

export async function setSignoff(s: Store, code: string, signed: boolean) {
  const settings = await getSettings(s);
  settings.attorneySignoff = { ...(settings.attorneySignoff ?? {}), [code]: signed };
  await s.put('meta', settings);
  return settings.attorneySignoff;
}
