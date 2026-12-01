'use client';

import { FileText, Printer } from 'lucide-react';
import { useState } from 'react';
import { Badge, Card, Loading, money, PageHead, title, useApi } from '@/components/ui';

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function Statement() {
  const [month, setMonth] = useState<string>('');
  const { data } = useApi<any>(`/api/statement${month ? `?month=${month}` : ''}`, [month]);
  if (!data) return <Loading h={500} />;
  const label = (m: string) => new Date(m + '-15T12:00:00Z').toLocaleString('en-US', { month: 'long', year: 'numeric' });
  return (
    <>
      <PageHead
        icon={<FileText size={20} />}
        title="Monthly Split Statement"
        sub="Module 14 output: closed assignment fees by Source Partner, the costs against them, and trailing 3-month revenue against the profit-split tiers in the Revenue Split Agreement."
        right={
          <div className="row no-print">
            <select className="select" style={{ width: 190 }} value={data.month} onChange={(e) => setMonth(e.target.value)}>{data.months.map((m: string) => <option key={m} value={m}>{label(m)}</option>)}</select>
            <button className="btn" onClick={() => window.print()}><Printer size={14} /> Print / PDF</button>
          </div>
        }
      />
      <Card>
        <div className="row between" style={{ padding: '10px 0 16px', borderBottom: '2px solid var(--ink)' }}>
          <div><div className="b" style={{ fontSize: 20 }}>MF Capital Ventures · BrightPath Home Buyers</div><div className="muted small">Monthly Split Statement · {label(data.month)}</div></div>
          <div style={{ textAlign: 'right' }}><div className="tiny muted">Trailing 3 months ({label(data.trailingFrom)} – {label(data.month)})</div><div className="b" style={{ fontSize: 22 }}>{money(data.trailing3)}</div><Badge cls="b-teal">Tier {data.tier}</Badge></div>
        </div>
        <div className="kpi-strip" style={{ margin: '16px 0' }}>
          <div className="mini"><div className="k">Gross assignment fees</div><div className="v">{money(data.gross)}</div></div>
          <div className="mini"><div className="k">Deal marketing costs</div><div className="v">−{money(data.dealMarketing)}</div></div>
          <div className="mini"><div className="k">Tools, data & ads (month)</div><div className="v">−{money(data.tools)}</div></div>
          <div className="mini" style={{ background: 'var(--accent-soft)' }}><div className="k">Net distributable</div><div className="v" style={{ color: 'var(--accent)' }}>{money(data.net)}</div></div>
        </div>
        <table className="t">
          <thead><tr><th>Closed</th><th>Property</th><th>County</th><th>Channel</th><th>Source Partner</th><th className="num">Marketing</th><th className="num">Fee</th></tr></thead>
          <tbody>
            {data.deals.length === 0 && <tr><td colSpan={7} className="muted">No deals closed this month.</td></tr>}
            {data.deals.map((d: any) => <tr key={d.id}><td className="small">{d.closedAt?.slice(0, 10)}</td><td className="small b">{title(d.address)}</td><td className="small">{d.county}</td><td><Badge cls="b-grey">{d.channel.replace(/_/g, ' ')}</Badge></td><td className="small b">{d.sourcePartner}</td><td className="num mono">{money(d.marketingCost)}</td><td className="num mono b">{money(d.fee)}</td></tr>)}
          </tbody>
        </table>
        <div className="grid g2" style={{ marginTop: 16 }}>
          <div>
            <div className="tiny muted" style={{ marginBottom: 6 }}>By Source Partner</div>
            <table className="t"><tbody>{Object.entries(data.byPartner as Record<string, any>).map(([p, v]) => <tr key={p}><td className="b">{p}</td><td className="num mono">{v.deals} deal(s)</td><td className="num mono">{money(v.fees)}</td></tr>)}</tbody></table>
          </div>
          <div>
            <div className="tiny muted" style={{ marginBottom: 6 }}>Split at tier {data.tier} ({data.tierRule.reedPct}% / {data.tierRule.chasePct}%)</div>
            <table className="t"><tbody><tr><td className="b">Reed</td><td className="num mono b">{money(data.shares.reed)}</td></tr><tr><td className="b">Chase</td><td className="num mono b">{money(data.shares.chase)}</td></tr></tbody></table>
            <div className="tiny muted" style={{ marginTop: 6 }}>Tier thresholds and percentages are placeholders: set them from the Revenue Split Agreement.</div>
          </div>
        </div>
      </Card>
    </>
  );
}
