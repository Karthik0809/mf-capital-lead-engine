'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { Conversation } from '@/components/Conversation';
import { UnderwritingPanel } from '@/components/UnderwritingPanel';
import { ago, Badge, Card, Checks, dt, label, ListBadge, Loading, money, PageHead, post, Ring, title, toast, useApi } from '@/components/ui';

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function LeadDetail() {
  const { id } = useParams<{ id: string }>();
  const { data, reload, error } = useApi<any>(`/api/leads/${id}`);
  const [tab, setTab] = useState<'overview' | 'compliance' | 'conversation' | 'offer' | 'provenance'>('overview');
  if (error)
    return (
      <Card title="Lead not found">
        <div className="small muted">This lead isn&apos;t in the current demo store. The prototype keeps data in memory per server instance and reseeds on a cold start (set DATABASE_URL for persistence).</div>
        <div style={{ marginTop: 10 }}><Link className="btn" href="/leads">Back to leads</Link></div>
      </Card>
    );
  if (!data) return <Loading h={400} />;
  const l = data.lead;
  const stackedLists = [...new Set(l.signals.map((s: any) => s.listType))] as string[];

  async function recheck(channel: string) {
    const d = await post<any>(`/api/leads/${l.id}/gate`, { channel });
    toast(`${channel.toUpperCase()}: ${d.allowed ? 'ALLOWED' : 'BLOCKED'} (${d.checks.filter((c: any) => !c.pass).map((c: any) => c.rule).join(', ') || 'all checks passed'})`);
    reload();
  }
  async function optout() {
    await post(`/api/leads/${l.id}/optout`, { reason: 'Manual: seller asked by phone' });
    toast('Suppressed in every channel');
    reload();
  }

  return (
    <>
      <PageHead
        crumbs={<><Link href="/leads">Leads</Link> / <span className="mono">{l.parcelId}</span></>}
        title={<span className="row" style={{ gap: 12 }}>{title(l.address)}<Badge v={l.status} />{l.qualification && <Badge v={l.qualification.classification} />}</span>}
        sub={<>{title(l.city)}, {l.county} County, {l.state} {l.zip} · Owner <b>{title(l.ownerName)}</b> · first touch <b>{label(l.firstTouch.listType)}</b> via {label(l.firstTouch.channel)} · Source Partner <b>{l.firstTouch.sourcePartner}</b></>}
        right={<>{l.status !== 'do_not_contact' && <button className="btn danger" onClick={optout}>Mark do-not-contact</button>}</>}
      />
      <div className="tabs">
        {(['overview', 'compliance', 'conversation', 'offer', 'provenance'] as const).map((t) => (
          <button key={t} className={`tab ${tab === t ? 'active' : ''}`} onClick={() => setTab(t)}>
            {t === 'overview' ? 'Overview & score' : t === 'compliance' ? 'Contacts & compliance' : t === 'conversation' ? `Conversation (${data.messages.filter((m: any) => m.status !== 'scheduled').length})` : t === 'offer' ? 'Underwriting & deal' : 'Source provenance'}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <div className="grid g3">
          <Card title="Property score" sub="signal, not proof">
            <div className="row" style={{ gap: 16, marginBottom: 12 }}>
              <Ring value={l.score?.total ?? 0} size={84} stroke={8} />
              <div className="stack" style={{ gap: 4 }}>
                {stackedLists.length > 1 && <Badge cls="b-hot">Stacked: {stackedLists.length} lists</Badge>}
                {(l.score?.flags ?? []).filter((f: string) => f !== 'stacked').map((f: string) => <Badge key={f} cls="b-grey">{label(f)}</Badge>)}
              </div>
            </div>
            {(l.score?.parts ?? []).map((p: any) => (
              <div key={p.factor} className="row between small" style={{ padding: '5px 0', borderBottom: '1px dashed var(--line-2)' }}>
                <span>{p.factor}<div className="tiny muted">{p.note}</div></span>
                <span className="mono b" style={{ color: p.points < 0 ? 'var(--bad)' : 'var(--ink)' }}>{p.points > 0 ? '+' : ''}{p.points}</span>
              </div>
            ))}
            {l.outreachEligibleAfter && <div className="callout warn small" style={{ marginTop: 10 }}>Timing by list: probate outreach opens {dt(l.outreachEligibleAfter)} (30 days after filing, gently).</div>}
          </Card>
          <Card title="Distress signals" sub="stacked on this parcel">
            <div className="timeline">
              {l.signals.map((s: any) => (
                <div key={s.rawId} className="tl-item">
                  <div className="row between"><ListBadge t={s.listType} /><span className="tiny muted">filed {s.filingDate}</span></div>
                  <div className="small" style={{ marginTop: 3 }}>{s.detail}</div>
                  <div className="tiny muted mono">{s.caseNumber}{s.amount ? ` · ${money(s.amount)}` : ''}{s.saleDate ? ` · sale ${s.saleDate}` : ''}</div>
                </div>
              ))}
            </div>
            {l.reviewReasons?.length > 0 && <div className="callout warn small">{l.reviewReasons.join(' · ')}</div>}
          </Card>
          <Card title="Property & owner" sub="tax roll + vendor">
            <div className="kv">
              <span className="k">Type</span><span>{l.propertyType} · {l.beds ?? '—'} bd / {l.baths ?? '—'} ba · {l.sqft?.toLocaleString() ?? '—'} sf · {l.yearBuilt ?? '—'}</span>
              <span className="k">Est. value</span><span className="mono">{money(l.estValue)}</span>
              <span className="k">Loan balance</span><span className="mono">{money(l.loanBalance)}</span>
              <span className="k">Equity</span><span>{l.equityPct == null ? '—' : <span className="mono">{l.equityPct}%</span>}</span>
              <span className="k">Owner</span><span>{title(l.ownerName)}</span>
              <span className="k">Mailing</span><span className="small">{title(l.mailingAddress) || '—'}</span>
              <span className="k">Absentee</span><span>{l.absentee ? <Badge cls="b-violet">yes: mailing ≠ property</Badge> : 'no'}</span>
              <span className="k">Homestead</span><span>{l.homestead ? 'yes' : 'no'}</span>
              <span className="k">Skip trace</span><span>{l.skipTrace ? `${l.skipTrace.hit ? 'hit' : 'no hit'} · $${l.skipTrace.cost.toFixed(2)} · ${ago(l.skipTrace.at)}` : 'not sent (score below cutoff, filtered, or capped)'}</span>
              <span className="k">Appointment</span><span>{l.appointment ? dt(l.appointment.at) : '—'}</span>
            </div>
            {l.qualification?.summary && <><div className="divider" /><div className="tiny muted">AI call summary</div><div className="small">{l.qualification.summary}</div></>}
          </Card>
        </div>
      )}

      {tab === 'compliance' && (
        <div className="grid g3">
          <Card title="Contact" sub={l.contact ? label(l.contact.role) : 'not skip-traced'}>
            {!l.contact ? <div className="muted small">No contact data yet.</div> : (
              <div className="stack">
                <div className="b">{title(l.contact.name)}</div>
                <div className="tiny muted">Timezone {l.contact.timezone}</div>
                {l.contact.phones.map((p: any) => (
                  <div key={p.number} className="card flat" style={{ padding: 10 }}>
                    <div className="row between"><span className="mono b">{p.number}</span><Badge cls={p.valid ? 'b-ok' : 'b-bad'}>{p.valid ? p.type : 'invalid'}</Badge></div>
                    <div className="row wrap" style={{ marginTop: 6 }}>
                      {p.dnc.national && <Badge cls="b-bad">National DNC</Badge>}
                      {p.dnc.state && <Badge cls="b-bad">FL DNC</Badge>}
                      {p.dnc.internal && <Badge cls="b-bad">Opted out</Badge>}
                      {p.consentSms ? <Badge cls="b-ok">SMS consent · {p.consentSms.source}</Badge> : <Badge cls="b-grey">no SMS consent</Badge>}
                    </div>
                  </div>
                ))}
                {l.contact.emails.map((e: any) => <div key={e.address} className="row between small"><span className="mono">{e.address}</span><Badge cls={e.unsubscribed ? 'b-bad' : e.valid ? 'b-ok' : 'b-bad'}>{e.unsubscribed ? 'unsubscribed' : e.valid ? 'valid' : 'invalid'}</Badge></div>)}
              </div>
            )}
          </Card>
          <Card title="Latest gate decision per channel" sub={`${data.complianceHistory} checks logged`} className="span2">
            <div className="grid g2">
              {['email', 'call', 'sms', 'mail'].map((ch) => {
                const d = data.compliance.find((x: any) => x.channel === ch);
                return (
                  <div key={ch} className="card flat" style={{ padding: 12 }}>
                    <div className="row between" style={{ marginBottom: 6 }}>
                      <span className="b">{ch === 'call' ? 'Human call (VA)' : ch.toUpperCase()}</span>
                      <div className="row">{d ? <Badge cls={d.allowed ? 'b-ok' : 'b-bad'}>{d.allowed ? 'allowed' : 'blocked'}</Badge> : <Badge cls="b-grey">not evaluated</Badge>}<button className="btn sm" onClick={() => recheck(ch)}>Re-check now</button></div>
                    </div>
                    {d ? <><div className="tiny muted" style={{ marginBottom: 4 }}>{dt(d.at)} → {d.target || 'no target'}</div><Checks checks={d.checks} /></> : <div className="tiny muted">Gate runs before every touch.</div>}
                  </div>
                );
              })}
            </div>
          </Card>
        </div>
      )}

      {tab === 'conversation' && (
        <div className="grid g3">
          <Card title="AI seller conversation" sub="type as the seller to drive the agent" className="span2" bodyClass=""><Conversation detail={data} onChange={reload} height={440} /></Card>
          <Card title="Outreach timeline" sub="sequence, mail, scheduled follow-ups" bodyClass="card-b scroll">
            <div className="timeline">
              {data.messages.filter((m: any) => m.author === 'sequence').map((m: any) => (
                <div key={m.id} className={`tl-item ${m.status === 'blocked' ? 'bad' : m.status === 'scheduled' ? 'warn' : ''}`}>
                  <div className="row between"><span className="small b">{m.channel.toUpperCase()} {m.variant && <span className="mono tiny muted">{m.variant}</span>}</span><Badge cls={m.status === 'sent' ? 'b-ok' : m.status === 'blocked' ? 'b-bad' : m.status === 'queued' ? 'b-blue' : 'b-warm'}>{m.status}{m.meta?.cancelled ? ` (${m.meta.cancelled})` : ''}</Badge></div>
                  <div className="tiny muted">{dt(m.at)}</div>
                  <div className="tiny" style={{ marginTop: 2 }}>{m.body.split('\n')[0].slice(0, 90)}</div>
                </div>
              ))}
            </div>
            {data.tasks.length > 0 && <><div className="divider" /><div className="tiny muted">Tasks</div>{data.tasks.map((t: any) => <div key={t.id} className="small" style={{ padding: '4px 0' }}><Badge cls={t.done ? 'b-grey' : 'b-teal'}>{label(t.type)}</Badge> {t.title}</div>)}</>}
          </Card>
        </div>
      )}

      {tab === 'offer' && (
        <div className="grid g3">
          <Card title="Underwriting & offer prep" sub="module 8" className="span2">
            {data.underwriting ? <UnderwritingPanel uw={data.underwriting} onChange={reload} /> : <div className="muted small">Runs automatically the moment a seller qualifies as HOT.</div>}
          </Card>
          <Card title="Deal & dispositions" sub="module 12">
            {!data.deal ? <div className="muted small">No contract yet.</div> : (
              <div className="stack">
                <div className="row between"><Badge v={data.deal.status} /><span className="mono small">fee {money(data.deal.fee)}</span></div>
                <div className="kv"><span className="k">Contract</span><span className="mono">{money(data.deal.contractPrice)}</span><span className="k">Assignment</span><span className="mono">{money(data.deal.assignmentPrice)}</span></div>
                <div className="tiny muted">Matched cash buyers</div>
                {data.matches.map((m: any) => <div key={m.buyer.id} className="row between small"><span>{m.buyer.name} · {m.buyer.company}</span><span className="mono">{m.score}</span></div>)}
                <Link className="btn sm" href="/deals">Open dispositions →</Link>
              </div>
            )}
          </Card>
        </div>
      )}

      {tab === 'provenance' && (
        <Card title="Raw records behind this lead" sub="stored with source and pull date" bodyClass="">
          <table className="t">
            <thead><tr><th>Source</th><th>List</th><th>Raw address (as published)</th><th>Raw owner</th><th>Parcel on filing</th><th>Match method</th><th>Pulled</th></tr></thead>
            <tbody>{data.raw.map((r: any) => (
              <tr key={r.id}><td className="mono tiny">{r.sourceId}</td><td><ListBadge t={r.listType} /></td><td className="small">{r.rawAddress}</td><td className="small">{r.rawOwner || '—'}</td><td className="mono tiny">{r.parcelId ?? <span className="muted">missing</span>}</td><td><Badge cls={r.matchMethod === 'parcel_id' ? 'b-ok' : r.matchMethod === 'fuzzy' ? 'b-warm' : 'b-blue'}>{label(r.matchMethod)}</Badge></td><td className="tiny muted">{r.pulledAt.slice(0, 10)}</td></tr>
            ))}</tbody>
          </table>
        </Card>
      )}
    </>
  );
}
