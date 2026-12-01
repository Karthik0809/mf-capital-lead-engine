'use client';

import { Map as MapIcon, Navigation } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { Badge, Card, Loading, money, PageHead, post, title, toast, useApi } from '@/components/ui';

/* eslint-disable @typescript-eslint/no-explicit-any */

function FarmMap({ rows, sel, onSel }: { rows: any[]; sel: any; onSel: (z: string) => void }) {
  const county = rows.filter((r) => r.county === sel.county);
  // Zoom to the selected ZIP (neighbouring ZIPs stay visible at the edges) so the route reads clearly.
  const [cLat, cLng] = sel.center as number[];
  const [minLat, maxLat, minLng, maxLng] = [cLat - 0.055, cLat + 0.055, cLng - 0.09, cLng + 0.09];
  const W = 720, H = 440;
  const sx = W / (maxLng - minLng), sy = H / (maxLat - minLat);
  const s = Math.min(sx, sy);
  const ox = (W - (maxLng - minLng) * s) / 2, oy = (H - (maxLat - minLat) * s) / 2;
  const X = (lng: number) => ox + (lng - minLng) * s;
  const Y = (lat: number) => oy + (maxLat - lat) * s;
  const R = 0.03 * s; // ZIP footprint (parcels are spread about ±0.025° around the centroid)
  const route = sel.route as any[];
  const path = [sel.center, ...route.map((p) => [p.lat, p.lng])].map((p: number[], i: number) => `${i ? 'L' : 'M'}${X(p[1]).toFixed(1)},${Y(p[0]).toFixed(1)}`).join(' ');
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 'auto', background: 'linear-gradient(180deg,#f3f7f6,#eef2f1)', borderRadius: 12 }}>
      <defs>
        <pattern id="grid" width="36" height="36" patternUnits="userSpaceOnUse"><path d="M36 0H0V36" fill="none" stroke="#e1e8e6" strokeWidth="1" /></pattern>
      </defs>
      <rect width={W} height={H} fill="url(#grid)" />
      {county.map((r) => (
        <g key={r.zip} onClick={() => onSel(r.zip)} style={{ cursor: 'pointer' }}>
          <circle cx={X(r.center[1])} cy={Y(r.center[0])} r={R} fill={r.farm ? 'rgba(20,184,166,.16)' : 'rgba(115,120,133,.08)'} stroke={r.zip === sel.zip ? '#0f766e' : r.farm ? '#14b8a6' : '#c9c6bf'} strokeWidth={r.zip === sel.zip ? 2.5 : 1.2} strokeDasharray={r.farm ? '' : '4 4'} />
          <text x={X(r.center[1])} y={Y(r.center[0]) - R - 5} textAnchor="middle" fontSize="12" fontWeight="700" fill={r.farm ? '#0f766e' : '#737885'}>{r.zip}{r.farm ? ' · farm' : ''}</text>
        </g>
      ))}
      {county.flatMap((r) => r.points).map((p: any) => (
        <circle key={p.id} cx={X(p.lng)} cy={Y(p.lat)} r={p.stacked ? 5 : 3.6} fill={p.score >= 75 ? '#e2482d' : p.score >= 50 ? '#c27a0e' : '#5b6b85'} stroke="white" strokeWidth="1.2" opacity="0.9" />
      ))}
      <path d={path} fill="none" stroke="#0f766e" strokeWidth="2.5" strokeDasharray="6 4" strokeLinejoin="round" />
      <circle cx={X(sel.center[1])} cy={Y(sel.center[0])} r={7} fill="#16181d" />
      {route.map((p, i) => (
        <g key={p.id}>
          <circle cx={X(p.lng)} cy={Y(p.lat)} r={10} fill={p.kind === 'lead' ? '#0f766e' : '#6d4bd8'} stroke="white" strokeWidth="2" />
          <text x={X(p.lng)} y={Y(p.lat) + 4} textAnchor="middle" fontSize="10" fontWeight="800" fill="white">{i + 1}</text>
        </g>
      ))}
      <g transform={`translate(${W - 262} 10)`} fontSize="11" fill="#3b3f48">
        <rect width="250" height="54" rx="8" fill="white" opacity="0.92" />
        <circle cx="14" cy="16" r="5" fill="#e2482d" /><text x="24" y="20">score 75+</text>
        <circle cx="90" cy="16" r="5" fill="#c27a0e" /><text x="100" y="20">50–74</text>
        <circle cx="150" cy="16" r="5" fill="#5b6b85" /><text x="160" y="20">&lt;50 (larger = stacked)</text>
        <circle cx="14" cy="38" r="7" fill="#0f766e" /><text x="26" y="42">route stop (lead)</text>
        <circle cx="128" cy="38" r="7" fill="#6d4bd8" /><text x="140" y="42">look-at (no lead yet)</text>
      </g>
      <text x={W - 12} y={H - 10} textAnchor="end" fontSize="10" fill="#9aa1ab">Schematic: parcels placed around ZIP centroids</text>
    </svg>
  );
}

export default function Farming() {
  const { data, reload } = useApi<any>('/api/farming');
  const [zip, setZip] = useState<string | null>(null);
  const sel = useMemo(() => (data ? data.rows.find((r: any) => r.zip === (zip ?? data.rows[0].zip)) : null), [data, zip]);
  if (!data || !sel) return <Loading h={500} />;
  const farms = data.rows.filter((r: any) => r.farm);
  const pieces = farms.reduce((a: number, r: any) => a + r.pieces, 0);
  const cost = farms.reduce((a: number, r: any) => a + r.mailCost + r.hangerCost, 0);

  async function schedule(z: string) {
    const r = await post<any>('/api/farming/schedule', { zip: z });
    toast(r.ok ? `Mail drop for ${z} scheduled for ${r.doc.month}: ${r.doc.pieces} postcards + ${r.doc.hangers} door hangers (${money(r.doc.cost)})` : r.error);
    reload();
  }

  return (
    <>
      <PageHead
        icon={<MapIcon size={20} />}
        title="Geo farming"
        sub="Module 9. Farm ZIPs are picked from lead scores, distress density, list stacking, deal history and the Redfin metro rank. Each farm gets the same mail every month, door hangers on code-violation and vacant houses, and a driving-for-dollars route."
      />
      <div className="kpi-strip" style={{ marginBottom: 16 }}>
        <div className="mini"><div className="k">Farm ZIPs</div><div className="v">{farms.length} of {data.rows.length}</div></div>
        <div className="mini"><div className="k">Monthly postcards</div><div className="v">{pieces.toLocaleString()}</div></div>
        <div className="mini"><div className="k">Mail + hangers / month</div><div className="v">{money(cost)}</div></div>
        <div className="mini"><div className="k">Next drop</div><div className="v">{data.month}</div></div>
        <div className="mini" style={{ background: 'var(--warm-soft)', borderColor: '#f0d9ac' }}><div className="k" style={{ color: '#7a4d06' }}>Targeting rule</div><div className="small" style={{ color: '#7a4d06', marginTop: 2 }}>ZIP-level targeting runs through <b>mail</b>, never Meta (housing ads can&apos;t target ZIPs)</div></div>
      </div>
      <div className="grid g3" style={{ marginBottom: 16 }}>
        <Card title={`${sel.county} County`} sub="click a ZIP" className="span2" right={<div className="row">{['Duval', 'Hillsborough', 'Orange'].map((c) => <button key={c} className={`btn sm ${sel.county === c ? 'primary' : ''}`} onClick={() => setZip(data.rows.find((r: any) => r.county === c).zip)}>{c}</button>)}</div>}>
          <FarmMap rows={data.rows} sel={sel} onSel={setZip} />
        </Card>
        <Card title={<span className="row"><Navigation size={14} /> Route · {sel.zip}</span>} sub={`${sel.route.length} stops · ${sel.routeMiles} mi`}>
          <div className="row wrap" style={{ gap: 6, marginBottom: 10 }}>
            <Badge cls={sel.farm ? 'b-teal' : 'b-grey'}>{sel.farm ? 'Farm ZIP' : 'Not a farm'}</Badge>
            <Badge cls="b-grey">score {sel.score}</Badge>
            {sel.metroRank && <Badge cls="b-blue">{sel.market} #{sel.metroRank} in FL (Redfin)</Badge>}
          </div>
          <div className="stack" style={{ gap: 2 }}>
            {sel.route.map((p: any, i: number) => (
              <div key={p.id} className="row" style={{ padding: '5px 0', borderBottom: '1px dashed var(--line-2)' }}>
                <span className="step-chip done" style={{ background: p.kind === 'lead' ? 'var(--accent)' : 'var(--violet)' }}>{i + 1}</span>
                <div style={{ flex: 1 }}>{p.kind === 'lead' ? <Link className="small b" href={`/leads/${p.id}`}>{title(p.address)}</Link> : <span className="small">{title(p.address)}</span>}<div className="tiny muted">{p.kind === 'lead' ? `lead · score ${p.score}` : 'distress-prone parcel: look and photograph'}</div></div>
              </div>
            ))}
          </div>
          <div className="divider" />
          <div className="kv small">
            <span className="k">Postcards</span><span className="mono">{sel.pieces} · {money(sel.mailCost)}</span>
            <span className="k">Door hangers</span><span className="mono">{sel.hangers} · {money(sel.hangerCost)}</span>
          </div>
          <button className="btn teal" style={{ marginTop: 10, width: '100%', justifyContent: 'center' }} disabled={sel.scheduled} onClick={() => schedule(sel.zip)}>{sel.scheduled ? `Scheduled for ${data.month}` : `Schedule ${data.month} mail drop`}</button>
        </Card>
      </div>
      <Card title="ZIP ranking" sub="farm score = distress density + avg lead score + stacking + metro rank + deal history" bodyClass="">
        <table className="t">
          <thead><tr><th>#</th><th>ZIP</th><th>County</th><th className="num">Farm score</th><th className="num">Leads</th><th className="num">Stacked</th><th className="num">Avg score</th><th className="num">Parcels</th><th className="num">Mail / mo</th><th>Status</th></tr></thead>
          <tbody>{data.rows.map((r: any, i: number) => (
            <tr key={r.zip} className="click" onClick={() => setZip(r.zip)} style={{ background: r.zip === sel.zip ? 'var(--accent-soft)' : undefined }}>
              <td className="mono">{i + 1}</td><td className="b">{r.zip}</td><td className="small">{r.county} · {r.market}</td><td className="num mono b">{r.score}</td><td className="num mono">{r.leads}</td><td className="num mono">{r.stacked}</td><td className="num mono">{r.avgScore}</td><td className="num mono">{r.parcels}</td><td className="num mono">{money(r.mailCost + r.hangerCost)}</td>
              <td>{r.farm ? <Badge cls="b-teal">farm</Badge> : <Badge cls="b-grey">watch</Badge>} {r.scheduled && <Badge cls="b-ok">mail scheduled</Badge>}</td>
            </tr>
          ))}</tbody>
        </table>
      </Card>
    </>
  );
}
