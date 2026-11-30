'use client';

import { useState } from 'react';
import { ago, Badge, Card, dt, Loading, money, PageHead, post, toast, useApi } from '@/components/ui';

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function Markets() {
  const { data, reload } = useApi<any>('/api/markets');
  const [st, setSt] = useState<string>('ALL');
  const [tsv, setTsv] = useState('');
  const [busy, setBusy] = useState(false);
  if (!data) return <Loading h={400} />;
  const r = data.ranking;
  const states = Object.keys(r?.byState ?? {});
  const shown = st === 'ALL' ? states : [st];
  const monthLbl = (p: string) => new Date(p + 'T12:00:00Z').toLocaleString('en-US', { month: 'short', year: '2-digit' });

  async function check(mode: string) {
    setBusy(true);
    try {
      const res = await post<any>('/api/markets/check', { mode, tsv });
      toast(res.ok ? `New release stored: ${res.rows} rows. Ranking recomputed` : `Check failed: ${res.error}`);
      reload();
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHead
        title="Market tracker"
        sub="Where homes sell fastest at a price a wholesale buyer can afford. Single-family metros in the 20 target states, latest 3 complete months, middle value (median of 3) price ≤ $400k, ranked by middle days on market; ties go to the lower price; top 5 per state."
        right={<><button className="btn" disabled={busy} onClick={() => check('broken')} title="Feeds a release with a renamed column to prove the job stops and keeps the last good data">Test: broken file format</button><button className="btn teal" disabled={busy} onClick={() => check('revise')}>↻ Check for new release</button></>}
      />
      <div className="row wrap" style={{ marginBottom: 12, gap: 10 }}>
        <span className="small">Months covered: {r?.periods.map((p: string) => <Badge key={p} cls="b-teal">{monthLbl(p)}</Badge>)}</span>
        <span className="small muted">Last successful check {ago(data.lastSuccess)} ({dt(data.lastSuccess)})</span>
        {data.lastFailure && <span className="small b" style={{ color: 'var(--bad)' }}>✕ Last check failed {dt(data.lastFailure.checkedAt)}: {data.lastFailure.error} Table shows last good data.</span>}
      </div>
      <div className="row wrap" style={{ marginBottom: 14, gap: 4 }}>
        <button className={`btn sm ${st === 'ALL' ? 'primary' : ''}`} onClick={() => setSt('ALL')}>All states</button>
        {states.map((s) => <button key={s} className={`btn sm ${st === s ? 'primary' : ''}`} onClick={() => setSt(s)}>{s}{data.states[s]?.marketStatus !== 'approved' && <span style={{ color: 'var(--warm)' }}> •</span>}</button>)}
      </div>

      <div className="grid g2" style={{ marginBottom: 16 }}>
        {shown.map((s) => (
          <Card key={s} title={<span className="row">{data.states[s]?.name ?? s} <Badge cls={data.states[s]?.marketStatus === 'approved' ? 'b-ok' : 'b-warm'}>{data.states[s]?.marketStatus}</Badge> <Badge cls="b-grey">wave {data.states[s]?.wave}</Badge></span>} bodyClass="">
            <table className="t">
              <thead><tr><th>#</th><th>Metro</th><th className="num">Mid price</th><th className="num">Mid DOM</th><th>3 months (price / DOM)</th><th className="num">MoM</th></tr></thead>
              <tbody>{r.byState[s].map((m: any) => {
                const mv = data.moves[`${s}|${m.region}`];
                return (
                  <tr key={m.region}>
                    <td className="b mono">{m.rank}</td>
                    <td className="small b">{m.region.replace(' metro area', '')}</td>
                    <td className="num mono">{money(m.midPrice)}</td>
                    <td className="num mono b">{m.midDom}</td>
                    <td className="tiny mono muted">{m.monthly.map((x: any) => `${Math.round(x.price / 1000)}k/${x.dom}d`).join(' · ')}</td>
                    <td className="num mono" style={{ color: mv > 0 ? 'var(--ok)' : mv < 0 ? 'var(--bad)' : 'var(--muted)' }}>{mv == null ? 'new' : mv > 0 ? `▲${mv}` : mv < 0 ? `▼${-mv}` : '='}</td>
                  </tr>
                );
              })}</tbody>
            </table>
          </Card>
        ))}
      </div>

      <div className="grid g3">
        <Card title="Revisions vs previous release" sub="Redfin revises figures after release" bodyClass="card-b scroll">
          {data.revisions.length === 0 && <div className="muted small">No revisions.</div>}
          <table className="t"><tbody>{data.revisions.map((x: any, i: number) => <tr key={i}><td className="small">{x.region.replace(' metro area', '')}<div className="tiny muted">{monthLbl(x.period)} · {x.field.replace(/_/g, ' ')}</div></td><td className="num mono small">{x.field.includes('price') ? money(x.from) : x.from} → <b>{x.field.includes('price') ? money(x.to) : x.to}</b></td></tr>)}</tbody></table>
        </Card>
        <Card title="Excluded metros" sub="price screen / missing months" bodyClass="card-b scroll">
          {r.excluded.map((x: any) => <div key={x.state + x.region} className="small" style={{ padding: '4px 0', borderBottom: '1px dashed var(--line-2)' }}>{x.region.replace(' metro area', '')} <span className="tiny muted">· {x.reason}</span></div>)}
        </Card>
        <Card title="Snapshots" sub="each release stored separately">
          {data.snapshots.map((x: any) => <div key={x.id} className="row between small" style={{ padding: '4px 0' }}><span className="mono tiny">{x.id}</span><span>{x.status === 'ok' ? <Badge cls="b-ok">{x.rows} rows</Badge> : <Badge cls="b-bad" >failed</Badge>}</span></div>)}
          <div className="divider" />
          <div className="field"><label>Upload a Redfin metro tracker extract (TSV)</label><textarea className="textarea mono" rows={4} value={tsv} onChange={(e) => setTsv(e.target.value)} placeholder={'"PERIOD_BEGIN"\t"REGION"\t"STATE_CODE"\t"PROPERTY_TYPE"\t"MEDIAN_SALE_PRICE"\t"MEDIAN_DOM"…'} /></div>
          <button className="btn sm" style={{ marginTop: 6 }} disabled={!tsv || busy} onClick={() => check('upload')}>Ingest file</button>
        </Card>
      </div>
    </>
  );
}
