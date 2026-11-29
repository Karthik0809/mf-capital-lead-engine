'use client';

import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { Badge, Card, label, ListBadge, Loading, money, PageHead, Ring, title, useApi } from '@/components/ui';

/* eslint-disable @typescript-eslint/no-explicit-any */
const STATUSES = ['all', 'in_outreach', 'conversing', 'hot', 'warm', 'cold', 'under_contract', 'scored', 'gated', 'needs_review', 'do_not_contact', 'escalated'];
const LISTS = ['all', 'preforeclosure', 'tax_delinquent', 'code_violation', 'probate', 'eviction'];

export default function Leads() {
  const { data } = useApi<any[]>('/api/leads');
  const router = useRouter();
  const [status, setStatus] = useState('all');
  const [list, setList] = useState('all');
  const [county, setCounty] = useState('all');
  const [stacked, setStacked] = useState(false);
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<'score' | 'updated' | 'equity'>('score');

  const counties = useMemo(() => ['all', ...new Set((data ?? []).map((l) => l.county))], [data]);
  const rows = useMemo(() => {
    let r = (data ?? []).filter((l) => (status === 'all' || l.status === status) && (list === 'all' || l.lists.includes(list)) && (county === 'all' || l.county === county) && (!stacked || l.lists.length > 1));
    if (q) {
      const s = q.toLowerCase();
      r = r.filter((l) => `${l.address} ${l.owner} ${l.city} ${l.id}`.toLowerCase().includes(s));
    }
    return r.sort((a, b) => (sort === 'score' ? b.score - a.score : sort === 'equity' ? (b.equityPct ?? -1) - (a.equityPct ?? -1) : b.updatedAt.localeCompare(a.updatedAt)));
  }, [data, status, list, county, stacked, q, sort]);

  const statusCount = (s: string) => (data ?? []).filter((l) => s === 'all' || l.status === s).length;

  return (
    <>
      <PageHead title="Leads" sub="One record per property and owner, from first discovery to closing. Parcel ID is the master key; every lead keeps its first-touch source and Source Partner." />
      <div className="row wrap" style={{ marginBottom: 12 }}>
        {STATUSES.map((s) => (
          <button key={s} className={`btn sm ${status === s ? 'primary' : ''}`} onClick={() => setStatus(s)}>
            {label(s)} <span className="mono tiny" style={{ opacity: 0.7 }}>{data ? statusCount(s) : ''}</span>
          </button>
        ))}
      </div>
      <Card bodyClass="">
        <div className="row wrap" style={{ padding: 12, gap: 10, borderBottom: '1px solid var(--line)' }}>
          <input className="input" style={{ maxWidth: 280 }} placeholder="Search address, owner, parcel…" value={q} onChange={(e) => setQ(e.target.value)} />
          <select className="select" style={{ maxWidth: 180 }} value={list} onChange={(e) => setList(e.target.value)}>{LISTS.map((l) => <option key={l} value={l}>{l === 'all' ? 'All lists' : label(l)}</option>)}</select>
          <select className="select" style={{ maxWidth: 160 }} value={county} onChange={(e) => setCounty(e.target.value)}>{counties.map((c) => <option key={c} value={c}>{c === 'all' ? 'All counties' : c}</option>)}</select>
          <select className="select" style={{ maxWidth: 170 }} value={sort} onChange={(e) => setSort(e.target.value as any)}><option value="score">Sort: score</option><option value="equity">Sort: equity</option><option value="updated">Sort: recently updated</option></select>
          <label className="check"><input type="checkbox" checked={stacked} onChange={(e) => setStacked(e.target.checked)} /> Stacked only (2+ lists)</label>
          <span className="muted small" style={{ marginLeft: 'auto' }}>{rows.length} leads</span>
        </div>
        {!data ? <div style={{ padding: 16 }}><Loading h={300} /></div> : (
          <div style={{ maxHeight: '68vh', overflow: 'auto' }}>
            <table className="t">
              <thead><tr><th>Score</th><th>Property</th><th>Owner</th><th>Distress lists</th><th className="num">Est. value</th><th className="num">Equity</th><th>Flags</th><th>Status</th></tr></thead>
              <tbody>
                {rows.slice(0, 400).map((l) => (
                  <tr key={l.id} className="click" onClick={() => router.push(`/leads/${l.id}`)}>
                    <td><Ring value={l.score} size={36} stroke={4} /></td>
                    <td><div className="b">{title(l.address)}</div><div className="tiny muted">{title(l.city)} · {l.county}, {l.state} {l.zip}</div></td>
                    <td className="small">{title(l.owner)}{l.absentee && <div className="tiny" style={{ color: 'var(--violet)' }}>absentee</div>}</td>
                    <td><div className="row wrap">{l.lists.map((t: string) => <ListBadge key={t} t={t} />)}</div></td>
                    <td className="num mono">{money(l.estValue)}</td>
                    <td className="num mono">{l.equityPct == null ? '—' : `${l.equityPct}%`}</td>
                    <td><div className="row wrap">{l.flags.filter((f: string) => f !== 'stacked').slice(0, 2).map((f: string) => <Badge key={f} cls="b-grey">{label(f)}</Badge>)}{!l.enriched && <Badge cls="b-warm">needs enrichment</Badge>}</div></td>
                    <td><Badge v={l.status} />{l.qual && l.qual !== 'PENDING' && <div style={{ marginTop: 3 }}><Badge v={l.qual} /></div>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
