'use client';

import Link from 'next/link';
import { UnderwritingPanel } from '@/components/UnderwritingPanel';
import { Badge, Card, label, Loading, money, PageHead, post, Stat, title, toast, useApi } from '@/components/ui';

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function Deals() {
  const { data, reload } = useApi<any>('/api/deals');
  if (!data) return <Loading h={400} />;
  const closedFees = data.history.reduce((a: number, d: any) => a + d.fee, 0);

  async function deposit(dealId: string, buyerId: string) {
    await post(`/api/deals/${dealId}/deposit`, { buyerId, amount: 5000 });
    toast('Buyer deposit recorded: contract assigned');
    reload();
  }
  async function close(dealId: string) {
    await post(`/api/deals/${dealId}/close`);
    toast('Closed at title. Fee realized and attributed to the Source Partner');
    reload();
  }

  return (
    <>
      <PageHead title="Offers & dispositions" sub="Reed approves every offer. Approved contracts go to Agent 4, which matches the opted-in cash-buyer list and drafts a deal sheet that markets the contract, never the house." />
      <div className="grid g4" style={{ marginBottom: 16 }}>
        <Stat lbl="Offers awaiting Reed" val={data.pending.length} hint="Offer prep ready within the hour" />
        <Stat lbl="Active contracts" val={data.active.length} />
        <Stat lbl="Opted-in cash buyers" val={`${data.activeBuyers}/${data.buyers}`} hint={data.buyerCounties.map((c: any) => `${c.county} ${c.buyers}`).join(' · ')} />
        <Stat lbl="Closed fees (history)" val={money(closedFees)} hint={`${data.history.length} deals`} />
      </div>

      {data.pending.map((u: any) => (
        <Card key={u.id} className="" title={<span className="row">Offer prep: <Link href={`/leads/${u.leadId}`}>{title(u.lead?.address)}</Link> <Badge v="HOT" /></span>} sub={u.lead ? `${title(u.lead.city)} · ${title(u.lead.owner)}` : ''}>
          {u.summary && <div className="small muted" style={{ marginBottom: 12 }}>{u.summary}</div>}
          <UnderwritingPanel uw={u} onChange={reload} />
        </Card>
      ))}
      {data.pending.length > 0 && <div style={{ height: 16 }} />}

      <div className="grid g2" style={{ marginBottom: 16 }}>
        {data.active.length === 0 && <Card title="Active contracts"><div className="muted small">Approve an offer to start dispositions.</div></Card>}
        {data.active.map((d: any) => (
          <Card key={d.id} title={<span className="row">{title(d.address)} <Badge v={d.status} /></span>} sub={`contract ${money(d.contractPrice)} → assignment ${money(d.assignmentPrice)}`}
            right={d.status === 'assigned' ? <button className="btn sm teal" onClick={() => close(d.id)}>Close at title</button> : null}>
            <div className="grid g2">
              <div>
                <div className="tiny muted" style={{ marginBottom: 6 }}>Matched buyers (area · price · rehab appetite · recency)</div>
                {d.matches.length === 0 && <div className="callout warn small">No opted-in buyers cover {d.county}. Buyers-list-first rule: don't market yet.</div>}
                {d.matches.map((m: any) => (
                  <div key={m.buyer.id} className="row between" style={{ padding: '6px 0', borderBottom: '1px dashed var(--line-2)' }}>
                    <div><div className="small b">{m.buyer.name} · {m.buyer.company}</div><div className="tiny muted">{m.reasons.join(' · ')}</div></div>
                    <div className="row"><span className="mono small">{m.score}</span>{d.status === 'marketing' && <button className="btn sm" onClick={() => deposit(d.id, m.buyer.id)}>Deposit in</button>}{d.buyerId === m.buyer.id && <Badge cls="b-ok">assigned</Badge>}</div>
                  </div>
                ))}
              </div>
              <div><div className="tiny muted" style={{ marginBottom: 6 }}>Deal sheet (to opted-in buyers)</div><pre className="sheet">{d.dealSheet}</pre></div>
            </div>
          </Card>
        ))}
      </div>

      <Card title="Closed deal history" sub="attribution by channel and Source Partner" bodyClass="">
        <table className="t">
          <thead><tr><th>Property</th><th>County</th><th>Channel</th><th>Source Partner</th><th className="num">Contract</th><th className="num">Fee</th><th className="num">Mktg cost</th><th>Closed</th></tr></thead>
          <tbody>{data.history.map((d: any) => <tr key={d.id}><td className="small">{title(d.address)}</td><td className="small">{d.county}</td><td><Badge cls="b-grey">{label(d.channel)}</Badge></td><td className="small b">{d.sourcePartner}</td><td className="num mono">{money(d.contractPrice)}</td><td className="num mono">{money(d.fee)}</td><td className="num mono">{money(d.marketingCost)}</td><td className="small muted">{d.closedAt?.slice(0, 10)}</td></tr>)}</tbody>
        </table>
      </Card>
    </>
  );
}
