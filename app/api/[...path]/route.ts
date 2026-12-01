import { NextRequest, NextResponse } from 'next/server';
import { llmProvider } from '@/lib/agent/llm';
import { gateEnabled } from '@/lib/auth';
import { createMetaLead, handleInbound, optOut, QUESTIONS } from '@/lib/agent/qualify';
import { callQueue, logCall, OUTCOMES } from '@/lib/calls';
import { evaluateGate } from '@/lib/compliance';
import { gate, getSettings, suppressedSet } from '@/lib/ctx';
import { approveOffer, closeDeal, matchBuyers, recordDeposit } from '@/lib/dispositions';
import { STATES } from '@/lib/geo';
import { adsReport, checkAd, draftCreatives, saveCampaign } from '@/lib/ads';
import { farmPlan, scheduleMailDrop } from '@/lib/farming';
import { fiveFive, markActivity } from '@/lib/five';
import { abReport, calibrate, computeKpis, speedToLead, splitStatement, type Outcome } from '@/lib/kpi';
import { d4dRecent, d4dSuggestions, OBSERVATIONS, submitD4D } from '@/lib/pipeline/d4d';
import { rolloutBoard, setSignoff } from '@/lib/rollout';
import { marketScout } from '@/lib/scout';
import { diffReleases, FormatChangedError, parseRedfinTsv, rankMarkets, synthRelease, type MarketSnapshot } from '@/lib/markets';
import { runMorning } from '@/lib/pipeline/run';
import { DISTRESS_BASE, scoreLead } from '@/lib/pipeline/score';
import { db, exclusive, flushStore, resetStore } from '@/lib/store';
import type { Alert, Buyer, Channel, ComplianceDecision, Deal, Lead, Message, RawRecord, RunLog, Settings, SourceRegistryRow, Task, Underwriting } from '@/lib/types';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const ok = (data: unknown) => NextResponse.json(data);
const bad = (msg: string, status = 400) => NextResponse.json({ error: msg }, { status });
const byAtDesc = <T extends { at: string }>(a: T, b: T) => b.at.localeCompare(a.at);

function leadRow(l: Lead) {
  return {
    id: l.id, address: l.address, city: l.city, county: l.county, state: l.state, zip: l.zip, owner: l.ownerName,
    status: l.status, score: l.score?.total ?? 0, flags: l.score?.flags ?? [], lists: [...new Set(l.signals.map((s) => s.listType))],
    equityPct: l.equityPct, estValue: l.estValue, absentee: l.absentee, enriched: l.enriched, channel: l.firstTouch.channel,
    sourcePartner: l.firstTouch.sourcePartner, qual: l.qualification?.classification, qualScore: l.qualification?.score,
    appointment: l.appointment?.at, updatedAt: l.updatedAt, createdAt: l.createdAt,
  };
}

async function handle(req: NextRequest, path: string[]) {
  const s = await db();
  const method = req.method;
  const body = method === 'POST' ? await req.json().catch(() => ({})) : {};
  const [a, b, c] = path;

  // ---------- dashboard ----------
  if (a === 'dashboard') {
    const [kpis, alerts, tasks, runs, settings, registry] = await Promise.all([
      computeKpis(s), s.all<Alert>('alerts'), s.all<Task>('tasks'), s.all<RunLog>('runs'), getSettings(s), s.all<SourceRegistryRow>('registry'),
    ]);
    const leads = await s.all<Lead>('leads');
    return ok({
      kpis,
      alerts: alerts.sort(byAtDesc).slice(0, 12),
      tasks: tasks.filter((t) => !t.done).sort((x, y) => y.priority - x.priority).slice(0, 14),
      openTasks: tasks.filter((t) => !t.done).length,
      callQueue: tasks.filter((t) => t.type === 'va_call' && !t.done).length,
      runs: runs.sort((x, y) => y.startedAt.localeCompare(x.startedAt)).slice(0, 24),
      modules: settings.modules,
      registry: registry.map((r) => ({ id: r.id, county: r.county, state: r.state, listType: r.listType, status: r.status, statusNote: r.statusNote })),
      hot: leads.filter((l) => l.status === 'hot' || l.status === 'under_contract' || l.appointment).map(leadRow),
      topQueue: leads.filter((l) => l.status === 'in_outreach').sort((x, y) => (y.score?.total ?? 0) - (x.score?.total ?? 0)).slice(0, 6).map(leadRow),
      claude: llmProvider() !== 'rules',
      llm: llmProvider(),
      gate: gateEnabled(),
      storage: s.kind === 'postgres' ? 'supabase' : 'memory',
    });
  }

  // ---------- leads ----------
  if (a === 'leads' && !b) return ok((await s.all<Lead>('leads')).map(leadRow).sort((x, y) => y.score - x.score));
  if (a === 'leads' && b && !c) {
    const lead = await s.get<Lead>('leads', b);
    if (!lead) return bad('not found', 404);
    const [msgs, cds, tasks, raw] = await Promise.all([s.all<Message>('messages'), s.all<ComplianceDecision>('compliance'), s.all<Task>('tasks'), s.all<RawRecord>('raw')]);
    const uw = lead.underwritingId ? await s.get<Underwriting>('underwriting', lead.underwritingId) : undefined;
    const deal = lead.dealId ? await s.get<Deal>('deals', lead.dealId) : undefined;
    let matches: ReturnType<typeof matchBuyers> = [];
    if (deal && uw) matches = matchBuyers(deal, uw.repairTotal, await s.all<Buyer>('buyers')).slice(0, 8);
    const latest: Record<string, ComplianceDecision> = {};
    for (const d of cds.filter((x) => x.leadId === b).sort((x, y) => x.at.localeCompare(y.at))) latest[d.channel] = d;
    return ok({
      lead, messages: msgs.filter((m) => m.leadId === b).sort((x, y) => x.at.localeCompare(y.at)),
      compliance: Object.values(latest), complianceHistory: cds.filter((x) => x.leadId === b).length,
      tasks: tasks.filter((t) => t.leadId === b), raw: raw.filter((r) => r.matchedLeadId === b),
      underwriting: uw, deal, matches, questions: QUESTIONS,
    });
  }
  if (a === 'leads' && c === 'reply' && method === 'POST') {
    if (!body.text?.trim()) return bad('text required');
    const r = await exclusive(() => handleInbound(s, b, String(body.text).slice(0, 600), { channel: body.channel === 'email' ? 'email' : 'sms' }));
    return ok(r);
  }
  if (a === 'leads' && c === 'gate' && method === 'POST') {
    const lead = await s.get<Lead>('leads', b);
    if (!lead) return bad('not found', 404);
    const d = await gate(s, lead, body.channel as Channel, { at: body.at ? new Date(body.at) : undefined, target: body.target });
    return ok(d);
  }
  if (a === 'leads' && c === 'optout' && method === 'POST') {
    const lead = await s.get<Lead>('leads', b);
    if (!lead) return bad('not found', 404);
    await optOut(s, lead, body.reason ?? 'Manual opt-out');
    return ok({ ok: true });
  }
  if (a === 'leads' && c === 'rescore' && method === 'POST') {
    const lead = await s.get<Lead>('leads', b);
    if (!lead) return bad('not found', 404);
    lead.score = scoreLead(lead, await getSettings(s));
    await s.put('leads', lead);
    return ok(lead.score);
  }
  if (a === 'meta-lead' && method === 'POST') {
    const r = await exclusive(() => createMetaLead(s, new Date(), body.name));
    return ok({ leadId: r.lead.id, message: r.message, decision: r.decision });
  }

  // ---------- conversations ----------
  if (a === 'conversations') {
    const [leads, msgs] = await Promise.all([s.all<Lead>('leads'), s.all<Message>('messages')]);
    const withConvo = leads.filter((l) => msgs.some((m) => m.leadId === l.id && (m.author === 'ai_agent' || m.direction === 'inbound')));
    return ok(
      withConvo
        .map((l) => {
          const lm = msgs.filter((m) => m.leadId === l.id && m.status !== 'scheduled').sort((x, y) => x.at.localeCompare(y.at));
          const last = lm[lm.length - 1];
          return { ...leadRow(l), last: last?.body.slice(0, 90), lastAt: last?.at, step: l.qualification?.step ?? 0 };
        })
        .sort((x, y) => (y.lastAt ?? '').localeCompare(x.lastAt ?? ''))
    );
  }

  // ---------- pipeline ----------
  if (a === 'pipeline' && b === 'run' && method === 'POST') {
    const r = await exclusive(() => runMorning(s, { includeLive: !!body.includeLive, trigger: body.includeLive ? 'manual + live Chicago' : 'manual run' }));
    return ok(r);
  }
  if (a === 'sources') {
    if (b && method === 'POST') {
      const row = await s.get<SourceRegistryRow>('registry', b);
      if (!row) return bad('not found', 404);
      if (body.termsChecked !== undefined) row.termsChecked = body.termsChecked;
      if (body.requestOnly !== undefined) row.requestOnly = body.requestOnly;
      if (body.fileArrived) {
        row.requestOnly = false;
        row.retrievalMethod = 'bulk_download';
        row.statusNote = 'Records-request file received; switched to bulk download';
      }
      await s.put('registry', row);
      return ok(row);
    }
    const [registry, runs, raw] = await Promise.all([s.all<SourceRegistryRow>('registry'), s.all<RunLog>('runs'), s.all<RawRecord>('raw')]);
    const counts: Record<string, number> = {};
    const methods: Record<string, number> = {};
    for (const r of raw) {
      counts[r.sourceId] = (counts[r.sourceId] ?? 0) + 1;
      const m = (r.matchMethod ?? 'pending').split(':')[0];
      methods[m] = (methods[m] ?? 0) + 1;
    }
    return ok({
      registry: registry.sort((x, y) => x.id.localeCompare(y.id)).map((r) => ({ ...r, records: counts[r.id] ?? 0 })),
      runs: runs.sort((x, y) => y.startedAt.localeCompare(x.startedAt)).slice(0, 40),
      matchMethods: methods,
      sample: raw.sort((x, y) => y.pulledAt.localeCompare(x.pulledAt)).slice(0, 40),
      totalRaw: raw.length,
    });
  }

  // ---------- compliance ----------
  if (a === 'compliance' && !b) {
    const cds = (await s.all<ComplianceDecision>('compliance')).sort(byAtDesc);
    const supp = await s.all<{ id: string; reason: string; at: string; leadId?: string }>('suppression');
    const failByRule: Record<string, number> = {};
    for (const d of cds) for (const ch of d.checks) if (!ch.pass) failByRule[ch.rule] = (failByRule[ch.rule] ?? 0) + 1;
    return ok({
      total: cds.length, allowed: cds.filter((d) => d.allowed).length, blocked: cds.filter((d) => !d.allowed).length,
      failByRule, recent: cds.slice(0, 60), suppression: supp.sort(byAtDesc), states: STATES,
    });
  }
  if (a === 'compliance' && b === 'test' && method === 'POST') {
    // Evaluate a hypothetical touch without touching real leads.
    const settings = await getSettings(s);
    const phone = String(body.phone || '+19045550123');
    const tz = STATES[body.recipientState]?.timezone ?? STATES[body.state]?.timezone ?? 'America/New_York';
    const lead: Lead = {
      id: 'test', parcelId: 'test', addressKey: '', address: '123 TEST ST', city: 'TEST', county: 'Duval', state: body.state || 'FL', zip: '32205', market: '',
      propertyType: 'SFR', ownerName: 'TEST OWNER', mailingAddress: `1 MAIN ST, CITY, ${body.recipientState || body.state || 'FL'} 00000`, absentee: false, enriched: true,
      signals: [], firstTouch: { sourceId: 't', listType: 'preforeclosure', at: '', channel: 'test', sourcePartner: '' }, status: 'skip_traced', createdAt: '', updatedAt: '',
      protectedRecord: !!body.protected,
      outreachEligibleAfter: body.probateDaysSinceFiling != null && body.probateDaysSinceFiling !== '' ? new Date(Date.now() + (30 - Number(body.probateDaysSinceFiling)) * 86400000).toISOString() : undefined,
      contact: {
        name: 'Test Owner', role: 'owner', timezone: tz, mailingAddress: '',
        phones: [{ number: phone, type: body.lineType || 'mobile', valid: body.valid !== false, dnc: { national: !!body.dncNational, state: !!body.dncState, internal: false }, consentSms: body.consent ? { source: 'Web form', wording: 'Agree to texts', at: new Date().toISOString() } : undefined }],
        emails: [{ address: 'owner@example.com', valid: true, unsubscribed: !!body.unsubscribed }],
      },
    };
    const sup = await suppressedSet(s);
    if (body.optedOut) sup.add(phone);
    const d = evaluateGate({ lead, channel: body.channel || 'sms', target: body.channel === 'email' ? 'owner@example.com' : body.channel === 'mail' ? '1 MAIN ST' : phone, at: body.at ? new Date(body.at) : new Date(), settings, suppressed: sup, callsLast24h: Number(body.callsLast24h || 0), inboundInitiated: !!body.inbound });
    return ok(d);
  }

  // ---------- underwriting / deals ----------
  if (a === 'deals' && !b) {
    const [deals, uws, leads, buyers] = await Promise.all([s.all<Deal>('deals'), s.all<Underwriting>('underwriting'), s.all<Lead>('leads'), s.all<Buyer>('buyers')]);
    const lm = new Map(leads.map((l) => [l.id, l]));
    return ok({
      pending: uws.filter((u) => u.status === 'pending_reed').map((u) => ({ ...u, lead: lm.get(u.leadId) && leadRow(lm.get(u.leadId)!), summary: lm.get(u.leadId)?.qualification?.summary })),
      active: deals.filter((d) => !d.id.startsWith('hist')).map((d) => {
        const uw = uws.find((u) => u.leadId === d.leadId);
        return { ...d, matches: uw ? matchBuyers(d, uw.repairTotal, buyers).slice(0, 6) : [], lead: lm.get(d.leadId) && leadRow(lm.get(d.leadId)!) };
      }),
      history: deals.filter((d) => d.id.startsWith('hist')).sort((x, y) => (y.closedAt ?? '').localeCompare(x.closedAt ?? '')),
      buyers: buyers.length, activeBuyers: buyers.filter((x) => x.optedIn).length,
      buyerCounties: ['Duval', 'Hillsborough', 'Orange'].map((cty) => ({ county: cty, buyers: buyers.filter((x) => x.optedIn && x.counties.includes(cty)).length })),
    });
  }
  if (a === 'underwriting' && c === 'approve' && method === 'POST') return ok(await exclusive(() => approveOffer(s, b, body.contractPrice ? Number(body.contractPrice) : undefined)));
  if (a === 'underwriting' && c === 'reject' && method === 'POST') {
    const uw = await s.get<Underwriting>('underwriting', b);
    if (!uw) return bad('not found', 404);
    uw.status = 'rejected';
    await s.put('underwriting', uw);
    return ok(uw);
  }
  if (a === 'deals' && c === 'deposit' && method === 'POST') return ok(await recordDeposit(s, b, body.buyerId, Number(body.amount || 5000)));
  if (a === 'deals' && c === 'close' && method === 'POST') return ok(await closeDeal(s, b));
  if (a === 'buyers') return ok(await s.all<Buyer>('buyers'));

  // ---------- markets ----------
  if (a === 'markets' && !b) {
    const snaps = (await s.all<MarketSnapshot>('markets')).sort((x, y) => x.releasedAt.localeCompare(y.releasedAt));
    const good = snaps.filter((x) => x.status === 'ok');
    const latest = good[good.length - 1];
    const prev = good[good.length - 2];
    const ranking = latest ? rankMarkets(latest.rows) : null;
    const prevRanking = prev ? rankMarkets(prev.rows) : null;
    const moves: Record<string, number | null> = {};
    if (ranking && prevRanking)
      for (const [st, list] of Object.entries(ranking.byState))
        for (const m of list) {
          const old = prevRanking.byState[st]?.find((x) => x.region === m.region);
          moves[`${st}|${m.region}`] = old ? old.rank - m.rank : null;
        }
    const failed = snaps.filter((x) => x.status === 'failed').sort((x, y) => y.checkedAt.localeCompare(x.checkedAt))[0];
    return ok({
      ranking, moves, states: STATES,
      snapshots: snaps.map((x) => ({ id: x.id, releasedAt: x.releasedAt, rows: x.rows.length, status: x.status, error: x.error, checkedAt: x.checkedAt })),
      revisions: latest && prev ? diffReleases(prev.rows, latest.rows).slice(0, 80) : [],
      lastSuccess: latest?.checkedAt, lastFailure: failed && (!latest || failed.checkedAt > latest.checkedAt) ? failed : null,
    });
  }
  if (a === 'markets' && b === 'check' && method === 'POST') {
    const mode = body.mode as 'revise' | 'broken' | 'upload';
    const snaps = await s.all<MarketSnapshot>('markets');
    const id = `redfin-check-${Date.now()}`;
    try {
      let tsv: string;
      if (mode === 'upload') tsv = String(body.tsv ?? '');
      else if (mode === 'broken') tsv = synthRelease(new Date(), 2).replace('MEDIAN_DOM', 'DAYS_ON_MKT_MEDIAN');
      else {
        const now = new Date();
        tsv = synthRelease(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)), snaps.length + 1);
      }
      const rows = parseRedfinTsv(tsv);
      if (!rows.length) throw new FormatChangedError('No usable rows');
      await s.put('markets', { id, releasedAt: new Date().toISOString(), source: mode === 'upload' ? 'uploaded TSV' : 'redfin_metro_market_tracker.tsv000.gz', rows, checkedAt: new Date().toISOString(), status: 'ok' } satisfies MarketSnapshot);
      return ok({ ok: true, rows: rows.length });
    } catch (e) {
      await s.put('markets', { id, releasedAt: new Date().toISOString(), source: mode, rows: [], checkedAt: new Date().toISOString(), status: 'failed', error: (e as Error).message } satisfies MarketSnapshot);
      return ok({ ok: false, error: (e as Error).message });
    }
  }

  // ---------- settings / tasks / calibration ----------
  if (a === 'settings') {
    const settings = await getSettings(s);
    if (method === 'POST') {
      const next: Settings = { ...settings, ...body, modules: settings.modules, id: 'settings' };
      if (body.module) next.modules = settings.modules.map((m) => (m.id === body.module.id ? { ...m, enabled: !!body.module.enabled } : m));
      delete (next as unknown as Record<string, unknown>).module;
      await s.put('meta', next);
      return ok(next);
    }
    const spend = await s.all<{ id: string; month: string; module: string; amount: number; events: number }>('spend');
    return ok({ settings, spend, distressBase: DISTRESS_BASE, claude: llmProvider() !== 'rules', llm: llmProvider(), storage: s.kind === 'postgres' ? 'supabase' : 'memory' });
  }
  if (a === 'calibration') {
    const settings = await getSettings(s);
    const outcomes = await s.all<Outcome>('outcomes');
    return ok(calibrate(outcomes, (settings as unknown as { hotScoreThreshold?: number }).hotScoreThreshold ?? 80));
  }
  if (a === 'tasks') {
    if (b && c === 'done' && method === 'POST') {
      const t = await s.get<Task>('tasks', b);
      if (t) await s.put('tasks', { ...t, done: true });
      return ok({ ok: true });
    }
    return ok((await s.all<Task>('tasks')).filter((t) => !t.done).sort((x, y) => y.priority - x.priority));
  }
  if (a === 'alerts' && b === 'read' && method === 'POST') {
    for (const al of await s.all<Alert>('alerts')) if (!al.read) await s.put('alerts', { ...al, read: true });
    return ok({ ok: true });
  }
  if (a === 'reset' && method === 'POST') {
    await exclusive(() => resetStore());
    return ok({ ok: true });
  }

  // ---------- driving for dollars ----------
  if (a === 'd4d' && method === 'GET') {
    const county = req.nextUrl.searchParams.get('county') || 'Duval';
    return ok({ recent: await d4dRecent(s), suggestions: await d4dSuggestions(s, county), observations: OBSERVATIONS });
  }
  if (a === 'd4d' && method === 'POST') {
    if (!String(body.address ?? '').trim()) return bad('Address required');
    if (body.photo && String(body.photo).length > 1_500_000) return bad('Photo too large');
    return ok(await exclusive(() => submitD4D(s, { address: String(body.address).slice(0, 200), photo: body.photo, observations: (body.observations ?? []).slice(0, 8), notes: String(body.notes ?? '').slice(0, 300), spotter: String(body.spotter ?? 'Field').slice(0, 40) })));
  }

  // ---------- geo farming ----------
  if (a === 'farming' && !b) return ok(await farmPlan(s));
  if (a === 'farming' && b === 'schedule' && method === 'POST') return ok(await exclusive(() => scheduleMailDrop(s, String(body.zip))));

  // ---------- digital ads ----------
  if (a === 'ads' && !b && method === 'GET') return ok(await adsReport(s));
  if (a === 'ads' && b === 'drafts') return ok(draftCreatives(req.nextUrl.searchParams.get('city') || 'Jacksonville', String(Date.now())));
  if (a === 'ads' && b === 'check' && method === 'POST') return ok(checkAd(body));
  if (a === 'ads' && !b && method === 'POST') return ok(await exclusive(() => saveCampaign(s, body)));

  // ---------- 5-5-5 ----------
  if (a === 'five' && method === 'GET') return ok(await fiveFive(s));
  if (a === 'five' && method === 'POST') return ok(await exclusive(() => markActivity(s, String(body.id), { approved: body.approved, note: body.note })));

  // ---------- market scout / rollout / reporting ----------
  if (a === 'scout') {
    const snaps = (await s.all<MarketSnapshot>('markets')).filter((x) => x.status === 'ok').sort((x, y) => x.releasedAt.localeCompare(y.releasedAt));
    if (!snaps.length) return bad('No market data yet');
    return ok(marketScout(snaps[snaps.length - 1].rows, snaps[snaps.length - 2]?.rows, await s.all<Lead>('leads')));
  }
  if (a === 'rollout' && !b) return ok(await rolloutBoard(s));
  if (a === 'rollout' && b && method === 'POST') return ok(await setSignoff(s, b.toUpperCase(), !!body.signed));
  if (a === 'llm' && b === 'check') {
    const { geminiCheck } = await import('@/lib/agent/gemini');
    return ok({ provider: llmProvider(), gemini: await geminiCheck() });
  }
  if (a === 'insights') return ok({ speed: await speedToLead(s), ab: await abReport(s) });
  if (a === 'statement') {
    const settings = await getSettings(s);
    const m = req.nextUrl.searchParams.get('month') || new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() - 1, 1)).toISOString().slice(0, 7);
    return ok(await splitStatement(s, m, settings.splitTiers?.length ? settings.splitTiers : undefined));
  }

  // ---------- VA call queue ----------
  if (a === 'calls' && !b) return ok(await callQueue(s));
  if (a === 'calls' && b && method === 'POST') {
    if (!OUTCOMES.includes(body.outcome)) return bad('Unknown call outcome');
    const r = await exclusive(() => logCall(s, b, body.outcome, String(body.note ?? '').slice(0, 300)));
    return r.ok ? ok(r) : NextResponse.json(r, { status: 409 });
  }
  if (a === 'followups' && b === 'run' && method === 'POST') {
    const { sendDueTouches } = await import('@/lib/pipeline/followups');
    return ok(await exclusive(() => sendDueTouches(s, new Date(), 'manual')));
  }
  return bad(`No route for ${method} /api/${path.join('/')}`, 404);
}

type Ctx = { params: Promise<{ path: string[] }> };
async function wrap(req: NextRequest, ctx: Ctx) {
  try {
    const { path } = await ctx.params;
    const res = await handle(req, path);
    if (req.method === 'POST') await flushStore(); // persist this action's changes before responding
    return res;
  } catch (e) {
    console.error(e);
    return bad((e as Error).message || 'Server error', 500);
  }
}
export const GET = wrap;
export const POST = wrap;
