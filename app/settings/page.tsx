'use client';

import { useEffect, useState } from 'react';
import { Badge, Card, Loading, money, PageHead, pct, post, toast, Toggle, useApi } from '@/components/ui';

/* eslint-disable @typescript-eslint/no-explicit-any */
function CalibrationChart({ c }: { c: any }) {
  const W = 560, H = 200, P = 28;
  const x = (t: number) => P + ((t - 40) / 55) * (W - P * 2);
  const y = (v: number) => H - P - v * (H - P * 2);
  const line = (k: string) => c.curve.map((p: any, i: number) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p[k]).toFixed(1)}`).join(' ');
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 'auto' }}>
      {[0, 0.25, 0.5, 0.75, 1].map((v) => <g key={v}><line x1={P} x2={W - P} y1={y(v)} y2={y(v)} stroke="#efede8" /><text x={4} y={y(v) + 4} fontSize="10" fill="#737885">{v * 100}%</text></g>)}
      {[40, 50, 60, 70, 80, 90].map((t) => <text key={t} x={x(t) - 6} y={H - 8} fontSize="10" fill="#737885">{t}</text>)}
      <path d={line('precision')} fill="none" stroke="#2f5bd3" strokeWidth="2" />
      <path d={line('recall')} fill="none" stroke="#c27a0e" strokeWidth="2" />
      <path d={line('f1')} fill="none" stroke="#0f766e" strokeWidth="3" />
      <line x1={x(c.suggested)} x2={x(c.suggested)} y1={P - 6} y2={H - P} stroke="#0f766e" strokeDasharray="4 3" />
      <text x={x(c.suggested) + 4} y={P} fontSize="11" fill="#0f766e" fontWeight="700">suggested {c.suggested}</text>
      <line x1={x(80)} x2={x(80)} y1={P + 10} y2={H - P} stroke="#e2482d" strokeDasharray="2 3" />
      <text x={x(80) + 4} y={H - P - 8} fontSize="11" fill="#e2482d">current 80</text>
    </svg>
  );
}

const MOD_LINK: Record<string, string> = { m1: '/sources', m2: '/sources', m3: '/leads', m4: '/sources', m5: '/compliance', m6: '/calls', m7: '/inbox', m8: '/deals', m9: '/farming', m10: '/ads', m11: '/five', m12: '/deals', m13: '/scout', m14: '/statement' };

export default function Settings() {
  const { data, reload } = useApi<any>('/api/settings');
  const cal = useApi<any>('/api/calibration');
  const [form, setForm] = useState<any>(null);
  useEffect(() => {
    if (data) setForm(data.settings);
  }, [data]);
  if (!data || !form) return <Loading h={400} />;
  const spendBy: Record<string, number> = {};
  for (const s of data.spend) spendBy[s.module] = (spendBy[s.module] ?? 0) + s.amount;

  async function toggle(id: string, enabled: boolean) {
    await post('/api/settings', { module: { id, enabled } });
    toast(`${id} ${enabled ? 'resumed' : 'paused'}${id === 'm5' && !enabled ? ': gate now FAILS CLOSED, nothing can be sent' : ''}`);
    reload();
  }
  async function save() {
    await post('/api/settings', { buyBox: form.buyBox, scoreCutoffForSkipTrace: Number(form.scoreCutoffForSkipTrace), skipTraceDailyCap: Number(form.skipTraceDailyCap), assignmentFee: Number(form.assignmentFee), hotTimelineDays: Number(form.hotTimelineDays), maoPct: Number(form.maoPct) });
    toast('Settings saved: applied on the next run');
    reload();
  }
  async function reset() {
    if (!confirm('Reset all demo data and re-run the 7-day seed?')) return;
    await post('/api/reset');
    toast('Demo data reset');
    location.href = '/';
  }
  const num = (k: string, v: string) => setForm({ ...form, [k]: v });
  const bb = (k: string, v: string) => setForm({ ...form, buyBox: { ...form.buyBox, [k]: Number(v) } });

  return (
    <>
      <PageHead title="Modules & tuning" sub="Every module has one off switch that pauses it without breaking the others, a cost meter, and a run log." right={<button className="btn danger" onClick={reset}>Reset demo data</button>} />
      <div className="grid g3" style={{ marginBottom: 16 }}>
        <Card title="Module switches" className="span2" bodyClass="">
          <table className="t">
            <thead><tr><th>#</th><th>Module</th><th>Trigger</th><th className="num">Spend this month</th><th>On</th></tr></thead>
            <tbody>{form.modules.map((m: any) => (
              <tr key={m.id}><td className="mono tiny">{m.id}</td><td className="b small">{m.name}{m.id === 'm5' && <div className="tiny" style={{ color: 'var(--bad)', fontWeight: 400 }}>Fails closed when off</div>}{MOD_LINK[m.id] && <a href={MOD_LINK[m.id]} className="tiny" style={{ fontWeight: 400, color: 'var(--accent)', display: 'block' }}>open →</a>}</td><td className="small muted">{m.trigger}</td><td className="num mono">{spendBy[m.id] ? money(spendBy[m.id]) : '—'}</td><td><Toggle on={m.enabled} onChange={(v) => toggle(m.id, v)} /></td></tr>
            ))}</tbody>
          </table>
        </Card>
        <Card title="Buy box & budgets">
          <div className="grid g2" style={{ gap: 10 }}>
            <div className="field"><label>Min value</label><input className="input mono" value={form.buyBox.minValue} onChange={(e) => bb('minValue', e.target.value)} /></div>
            <div className="field"><label>Max value</label><input className="input mono" value={form.buyBox.maxValue} onChange={(e) => bb('maxValue', e.target.value)} /></div>
            <div className="field"><label>Min equity %</label><input className="input mono" value={form.buyBox.minEquityPct} onChange={(e) => bb('minEquityPct', e.target.value)} /></div>
            <div className="field"><label>Skip-trace score cutoff</label><input className="input mono" value={form.scoreCutoffForSkipTrace} onChange={(e) => num('scoreCutoffForSkipTrace', e.target.value)} /></div>
            <div className="field"><label>Skip-trace daily cap ($)</label><input className="input mono" value={form.skipTraceDailyCap} onChange={(e) => num('skipTraceDailyCap', e.target.value)} /></div>
            <div className="field"><label>Assignment fee ($)</label><input className="input mono" value={form.assignmentFee} onChange={(e) => num('assignmentFee', e.target.value)} /></div>
            <div className="field"><label>MAO % of ARV</label><input className="input mono" value={form.maoPct} onChange={(e) => num('maoPct', e.target.value)} /></div>
            <div className="field"><label>HOT timeline (days)</label><input className="input mono" value={form.hotTimelineDays} onChange={(e) => num('hotTimelineDays', e.target.value)} /></div>
          </div>
          <button className="btn teal" style={{ marginTop: 12 }} onClick={save}>Save</button>
          <div className="divider" />
          <div className="small">Answer extractor: {data.llm === 'claude' ? <Badge cls="b-ok">Claude (claude-opus-5-5)</Badge> : data.llm === 'gemini' ? <Badge cls="b-ok">Gemini (free tier)</Badge> : <Badge cls="b-grey">deterministic rules</Badge>}</div>
          <div className="tiny muted" style={{ marginTop: 4 }}>Add GEMINI_API_KEY (free from Google AI Studio) or ANTHROPIC_API_KEY to let a model extract answers. Opt-out and escalation stay rule-based either way.</div>
          <div className="small" style={{ marginTop: 6 }}>Storage: <Badge cls={data.storage === 'supabase' ? 'b-ok' : 'b-blue'}>{data.storage}</Badge></div>
        </Card>
      </div>
      <Card title="HOT threshold recalibration" sub="plan: recalibrate after the first 50 qualified conversations using actual contract results">
        {!cal.data ? <Loading /> : (
          <div className="grid g3">
            <div className="span2"><CalibrationChart c={cal.data} /><div className="row small" style={{ gap: 14 }}><span style={{ color: '#2f5bd3' }}>━ precision</span><span style={{ color: '#c27a0e' }}>━ recall</span><span style={{ color: '#0f766e' }}>━ F1</span></div></div>
            <div className="stack">
              <div className={`callout ${cal.data.ready ? 'ok' : 'warn'} small`}>{cal.data.n} qualified conversations with outcomes ({cal.data.positives} went to contract). {cal.data.ready ? 'Enough data to recalibrate.' : 'Need 50+ before trusting this.'}</div>
              <div className="kv">
                <span className="k">Current (80)</span><span className="mono">P {pct(cal.data.current.precision)} · R {pct(cal.data.current.recall)} · F1 {cal.data.current.f1.toFixed(2)}</span>
                <span className="k">Suggested ({cal.data.suggested})</span><span className="mono b">P {pct(cal.data.best.precision)} · R {pct(cal.data.best.recall)} · F1 {cal.data.best.f1.toFixed(2)}</span>
                <span className="k">Flagged at suggested</span><span className="mono">{cal.data.best.flagged} leads</span>
              </div>
              <div className="tiny muted">The HOT rule (clear reason + ≤ 60-day timeline) still gates classification; the numeric threshold ranks sellers inside each group and decides when Reed is alerted.</div>
            </div>
          </div>
        )}
      </Card>
    </>
  );
}
