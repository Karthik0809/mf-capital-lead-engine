import { db } from '../lib/store';
import { computeKpis } from '../lib/kpi';
import type { Lead, Message, RunLog, ComplianceDecision } from '../lib/types';
(async () => {
  const t = Date.now();
  const s = await db();
  console.log('seed ms', Date.now() - t);
  const leads = await s.all<Lead>('leads');
  const st: Record<string, number> = {};
  for (const l of leads) st[l.status] = (st[l.status] ?? 0) + 1;
  console.log('leads', leads.length, st);
  const runs = await s.all<RunLog>('runs');
  for (const r of runs.slice(-7)) console.log(r.module, r.inCount, r.outCount, r.failures, r.notes.join(' | '));
  const k = await computeKpis(s);
  console.log(JSON.stringify(k.headline), JSON.stringify(k.funnel));
  const msgs = await s.all<Message>('messages');
  for (const l of leads.filter((l) => l.firstTouch.channel === 'meta_ads')) {
    console.log('\n==', l.ownerName, l.status, l.qualification?.classification, l.qualification?.score, l.appointment?.at);
    for (const m of msgs.filter((m) => m.leadId === l.id).sort((a, b) => a.at.localeCompare(b.at))) console.log(`  [${m.direction} ${m.status}] ${m.body.slice(0, 110)}`);
  }
  const cds = await s.all<ComplianceDecision>('compliance');
  const fails: Record<string, number> = {};
  for (const d of cds) for (const c of d.checks) if (!c.pass) fails[`${d.channel}:${c.rule}`] = (fails[`${d.channel}:${c.rule}`] ?? 0) + 1;
  console.log(fails);
})();
