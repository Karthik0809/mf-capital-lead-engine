'use client';

import { Check, Flame, ListChecks } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Badge, Card, Loading, MiniBars, money, PageHead, post, Ring, title, toast, useApi } from '@/components/ui';

/* eslint-disable @typescript-eslint/no-explicit-any */
function Box({ on, onClick }: { on: boolean; onClick: () => void }) {
  return <span className={`check-box ${on ? 'on' : ''}`} onClick={onClick} role="checkbox" aria-checked={on}>{on && <Check size={13} strokeWidth={3} />}</span>;
}

export default function Five() {
  const { data, reload } = useApi<any>('/api/five');
  const [script, setScript] = useState<string | null>(null);
  if (!data) return <Loading h={500} />;
  const mark = async (id: string, extra: any = {}) => {
    await post('/api/five', { id, ...extra });
    reload();
  };
  const merge = (t: string, name: string, city = 'Jacksonville', addr = '') => t.replace('[Name]', name.split(' ')[0]).replace('[City]', city).replace('[Street Address]', title(addr));
  const groupDone = (rows: any[]) => rows.filter((r) => r.done).length;

  return (
    <>
      <PageHead
        icon={<ListChecks size={20} />}
        title="5-5-5 daily"
        sub="Module 11. The daily habit from the notes: 5 distressed MLS listings with a drafted offer, 5 local agents, 5 cash buyers and 5 past or warm leads, every day. Reed approves every offer. MLS data would come in under Chase's access rules (simulated here)."
        right={<div className="row" style={{ gap: 14 }}><Ring value={(data.done / data.total) * 100} size={64} stroke={7} color="var(--accent)" /><div><div className="b" style={{ fontSize: 20 }}>{data.done}/{data.total}</div><div className="small muted">done today</div><div className="small row" style={{ gap: 4, color: 'var(--hot)' }}><Flame size={13} /> {data.streak}-day streak</div></div></div>}
      />
      <div className="grid g3" style={{ marginBottom: 16 }}>
        <Card title="Distressed MLS listings" sub={`${groupDone(data.mls)}/5 · offers need Reed's approval`} className="span2" bodyClass="">
          <table className="t">
            <thead><tr><th></th><th>Listing</th><th className="num">List</th><th className="num">DOM</th><th className="num">ARV</th><th className="num">Max offer</th><th className="num">Our offer</th><th></th></tr></thead>
            <tbody>{data.mls.map((m: any) => (
              <tr key={m.id}>
                <td><Box on={m.done} onClick={() => mark(m.id)} /></td>
                <td><div className="b small">{title(m.address)}</div><div className="tiny muted">{m.beds} bd · {m.sqft.toLocaleString()} sf · {m.cuts} price cut(s) · {m.agent}</div><div className="tiny" style={{ color: 'var(--ink-2)' }}>&ldquo;{m.remarks}&rdquo;</div></td>
                <td className="num mono">{money(m.list)}</td><td className="num mono">{m.dom}</td><td className="num mono">{money(m.arv)}</td><td className="num mono">{money(m.mao)}</td>
                <td className="num mono b">{money(m.offer)}<div className="tiny muted">{Math.round(m.pctOfList * 100)}% of list</div></td>
                <td>{m.approved ? <Badge cls="b-ok">approved · sent</Badge> : <button className="btn sm teal" onClick={() => { mark(m.id, { approved: true }); toast(`Offer of ${money(m.offer)} approved and sent to the listing agent`); }}>Approve offer</button>}</td>
              </tr>
            ))}</tbody>
          </table>
        </Card>
        <Card title="Last 14 days" sub="items done per day">
          <MiniBars data={data.history.map((h: any) => ({ k: h.date.slice(8), v: h.done }))} height={120} />
          <div className="tiny muted" style={{ marginTop: 8 }}>A day counts toward the streak at 15 of 20.</div>
        </Card>
      </div>
      <div className="grid g3">
        {[
          { key: 'agents', label: 'Local agents', sub: '3 new + 2 follow-ups', rows: data.agents, render: (r: any) => <><div className="b small">{r.name} {r.followUp && <Badge cls="b-blue">follow-up</Badge>}</div><div className="tiny muted">{r.brokerage} · {r.county} · {r.phone}</div></>, script: (r: any) => merge(data.scripts.agent, r.name, r.county === 'Duval' ? 'Jacksonville' : r.county === 'Hillsborough' ? 'Tampa' : 'Orlando') },
          { key: 'buyers', label: 'Cash buyers', sub: 'least recently contacted first', rows: data.buyers, render: (r: any) => <><div className="b small">{r.name} · {r.company}</div><div className="tiny muted">{r.counties.join(', ')} · {money(r.range[0])}–{money(r.range[1])} · last touched {r.lastTouched}</div></>, script: (r: any) => merge(data.scripts.buyer, r.name) },
          { key: 'leads', label: 'Past & warm leads', sub: 'warm first, then the oldest', rows: data.leads, render: (r: any) => <><Link href={`/leads/${r.ref}`} className="b small">{title(r.name)}</Link><div className="tiny muted">{title(r.address)} · <Badge v={r.qual && r.qual !== 'PENDING' ? r.qual : r.status} /></div></>, script: (r: any) => merge(data.scripts.lead, title(r.name), r.city, r.address) },
        ].map((g) => (
          <Card key={g.key} title={g.label} sub={`${groupDone(g.rows)}/${g.rows.length} · ${g.sub}`}>
            {g.rows.map((r: any) => (
              <div key={r.id} className="check-item">
                <Box on={r.done} onClick={() => mark(r.id)} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  {g.render(r)}
                  <button className="side-link" style={{ color: 'var(--accent)', marginTop: 4 }} onClick={() => setScript(script === r.id ? null : r.id)}>{script === r.id ? 'hide script' : 'script'}</button>
                  {script === r.id && <div className="callout info small" style={{ marginTop: 6 }}>{g.script(r)}</div>}
                </div>
              </div>
            ))}
          </Card>
        ))}
      </div>
    </>
  );
}
