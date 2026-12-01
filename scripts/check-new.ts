// Exercises every module on a freshly seeded in-memory store and prints a summary.
import { db } from '../lib/store';
import { computeKpis, speedToLead, abReport, splitStatement } from '../lib/kpi';
import { farmPlan } from '../lib/farming';
import { adsReport } from '../lib/ads';
import { fiveFive } from '../lib/five';
import { marketScout } from '../lib/scout';
import { rolloutBoard } from '../lib/rollout';
import { d4dRecent } from '../lib/pipeline/d4d';
import type { Lead, RunLog } from '../lib/types';
import type { MarketSnapshot } from '../lib/markets';

(async () => {
  delete process.env.SUPABASE_URL;
  delete process.env.ANTHROPIC_API_KEY;
  const t = Date.now();
  const s = await db();
  console.log('seed ms', Date.now() - t);
  const leads = await s.all<Lead>('leads');
  const st: Record<string, number> = {};
  for (const l of leads) st[l.status] = (st[l.status] ?? 0) + 1;
  console.log('leads', leads.length, JSON.stringify(st));
  const runs = await s.all<RunLog>('runs');
  for (const r of runs.filter((r) => /re-work|re-check|Follow-ups|Driving/.test(r.module)).slice(-6)) console.log(' run', r.module, '|', r.notes[0]);
  const k = await computeKpis(s);
  console.log('funnel', JSON.stringify(k.funnel.map((f) => f.n)));
  console.log('speed', JSON.stringify(await speedToLead(s)));
  const ab = await abReport(s);
  console.log('ab email', JSON.stringify(ab.email.arms), ab.email.verdict);
  const fp = await farmPlan(s);
  console.log('farm', fp.rows.slice(0, 6).map((r) => `${r.zip}:${r.score}(${r.leads}L,${r.pieces}pc,${r.route.length}stops,${r.routeMiles}mi)`).join(' '));
  const ads = await adsReport(s);
  console.log('ads', ads.rows.map((r) => `${r.name.slice(0, 22)} $${r.spend} leads ${r.formLeads} appts ${r.appts} cpa ${r.costPerAppt?.toFixed(0)} issues ${r.issues.length}`).join(' | '));
  const f = await fiveFive(s);
  console.log('555', f.done, '/', f.total, 'streak', f.streak, 'mls offers', f.mls.map((m) => `${m.list}->${m.offer}`).join(','));
  const snaps = (await s.all<MarketSnapshot>('markets')).sort((a, b) => a.releasedAt.localeCompare(b.releasedAt));
  const sc = marketScout(snaps[snaps.length - 1].rows, snaps[snaps.length - 2]?.rows, leads);
  console.log('scout top5', sc.top20.slice(0, 5).map((r) => `${r.city},${r.state}:${r.score}`).join(' '), '| emerging', sc.emerging.map((r) => r.city).join(','), '| avoid', sc.avoid.length, '| zips', sc.bestZips.map((z) => z.zip).join(','));
  const ro = await rolloutBoard(s);
  console.log('rollout FL', JSON.stringify(ro.waves[0].states[0].checks.map((c) => c.detail)));
  const month = new Date().toISOString().slice(0, 7);
  const prev = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() - 1, 1)).toISOString().slice(0, 7);
  for (const m of [month, prev]) {
    const ss = await splitStatement(s, m);
    console.log('statement', m, 'deals', ss.deals.length, 'gross', ss.gross, 'net', ss.net, 'trailing', ss.trailing3, 'tier', ss.tier);
  }
  console.log('d4d', JSON.stringify((await d4dRecent(s)).map((d) => [d.address, d.match, d.lead?.status, d.lead?.lists])));
  console.log('reworked', leads.filter((l) => l.reworkCount).length, 'stopped', leads.filter((l) => l.stopReason).length);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
