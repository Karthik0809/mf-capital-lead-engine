'use client';

import { Compass, TrendingDown, TrendingUp } from 'lucide-react';
import { Badge, Card, Loading, money, PageHead, useApi } from '@/components/ui';

/* eslint-disable @typescript-eslint/no-explicit-any */
const COLORS: Record<string, string> = { population: '#0f766e', price: '#14b8a6', investor: '#2f5bd3', liquidity: '#6d4bd8', distress: '#c27a0e', regulation: '#737885' };

export default function Scout() {
  const { data } = useApi<any>('/api/scout');
  if (!data) return <Loading h={500} />;
  const monthLbl = (p: string) => new Date(p + 'T12:00:00Z').toLocaleString('en-US', { month: 'short', year: '2-digit' });
  return (
    <>
      <PageHead
        icon={<Compass size={20} />}
        title="Market Scout"
        sub="Module 13 (Agent 1). Ranks every metro in the 20 target states each month on the plan's weighted factors, then applies the state compliance filter: Approved, Restricted (extra licensing, disclosures or attorney review) or Excluded (never recommended)."
        right={<div className="small muted">Data: Redfin {data.periods.map(monthLbl).join(' · ')} · {data.considered} metros</div>}
      />
      <div className="row wrap" style={{ gap: 14, marginBottom: 14 }}>
        {data.weights.map((w: any) => <span key={w.key} className="row small" style={{ gap: 6 }}><span className="dot" style={{ background: COLORS[w.key], width: 10, height: 10 }} />{w.label} <span className="muted mono">{w.max}</span></span>)}
      </div>
      <div className="grid g3" style={{ marginBottom: 16 }}>
        <Card title="Top 20 markets" sub="score out of 100" className="span2" bodyClass="card-b scroll">
          <table className="t">
            <thead><tr><th>#</th><th>Metro</th><th>Filter</th><th style={{ width: '38%' }}>Score breakdown</th><th className="num">Score</th><th className="num">Mid price</th><th className="num">Pop 1y</th><th className="num">MoM</th></tr></thead>
            <tbody>{data.top20.map((m: any) => (
              <tr key={m.region}>
                <td className="mono b">{m.rank}</td>
                <td><div className="b small">{m.city}, {m.state}</div><div className="tiny muted">{m.counties.slice(0, 3).join(', ')}{m.counties.length ? ' County' : ''}</div></td>
                <td><Badge cls={m.status === 'approved' ? 'b-ok' : 'b-warm'}>{m.status}</Badge></td>
                <td>
                  <div style={{ display: 'flex', height: 12, borderRadius: 6, overflow: 'hidden', background: '#efede8' }} title={Object.entries(m.parts).map(([k, v]) => `${k} ${v}`).join(' · ')}>
                    {Object.entries(m.parts).map(([k, v]) => <span key={k} style={{ width: `${v}%`, background: COLORS[k] }} />)}
                  </div>
                </td>
                <td className="num mono b">{m.score}</td>
                <td className="num mono">{money(m.price)}</td>
                <td className="num mono">{m.pop1 > 0 ? '+' : ''}{m.pop1}%</td>
                <td className="num mono" style={{ color: m.move > 0 ? 'var(--ok)' : m.move < 0 ? 'var(--bad)' : 'var(--muted)' }}>{m.move == null ? 'new' : m.move > 0 ? `▲${m.move}` : m.move < 0 ? `▼${-m.move}` : '='}</td>
              </tr>
            ))}</tbody>
          </table>
        </Card>
        <div className="stack" style={{ gap: 16 }}>
          <Card title={<span className="row"><TrendingUp size={15} /> Top 5 emerging</span>} sub="biggest score gains, outside the top 10">
            {data.emerging.map((m: any) => (
              <div key={m.region} className="row between" style={{ padding: '6px 0', borderBottom: '1px dashed var(--line-2)' }}>
                <span className="small"><b>{m.city}, {m.state}</b> <span className="muted">#{m.rank}</span></span>
                <span className="mono small" style={{ color: 'var(--ok)' }}>+{m.delta} pts</span>
              </div>
            ))}
          </Card>
          <Card title={<span className="row"><TrendingDown size={15} /> Markets to avoid</span>}>
            {data.avoid.map((m: any) => <div key={m.region} className="small" style={{ padding: '5px 0', borderBottom: '1px dashed var(--line-2)' }}><b>{m.region.replace(' metro area', '')}</b><div className="tiny muted">{m.reason}</div></div>)}
          </Card>
        </div>
      </div>
      <div className="grid g3">
        <Card title="Best ZIPs to pull lists from" sub="from our own Florida pipeline">
          <table className="t"><tbody>{data.bestZips.map((z: any) => <tr key={z.zip}><td className="b">{z.zip}</td><td className="small">{z.county}</td><td className="num mono">{z.n} leads</td><td className="num mono">avg {z.avg}</td><td className="num mono">{z.stacked} stacked</td></tr>)}</tbody></table>
        </Card>
        <Card title="State compliance filter" sub="research notes for attorney review" className="span2">
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 8 }}>
            {data.stateFilter.map((s: any) => (
              <div key={s.code} className="mini" title={s.note}>
                <div className="row between"><b className="small">{s.name}</b><span className="tiny muted">W{s.wave}</span></div>
                <Badge cls={s.status === 'approved' ? 'b-ok' : s.status === 'restricted' ? 'b-warm' : 'b-bad'}>{s.status}</Badge>
                {s.note && <div className="tiny muted" style={{ marginTop: 4, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.note}</div>}
              </div>
            ))}
          </div>
        </Card>
      </div>
    </>
  );
}
