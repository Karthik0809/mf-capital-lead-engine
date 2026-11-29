'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { Conversation } from '@/components/Conversation';
import { ago, Badge, Card, Loading, money, PageHead, post, Ring, title, toast, useApi } from '@/components/ui';

/* eslint-disable @typescript-eslint/no-explicit-any */
function Inbox() {
  const sp = useSearchParams();
  const router = useRouter();
  const list = useApi<any[]>('/api/conversations');
  const [sel, setSel] = useState<string | null>(sp.get('lead'));
  const detail = useApi<any>(sel ? `/api/leads/${sel}` : null, [sel]);
  const [filter, setFilter] = useState('all');

  useEffect(() => {
    // The demo store is per server instance; if a lead vanished after a cold start, fall back to the list.
    if (detail.error && sel) {
      toast('That conversation was reset (demo server restarted). Showing current conversations.');
      setSel(null);
      list.reload();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detail.error]);
  useEffect(() => {
    if (!sel && list.data?.length) setSel((list.data.find((c) => c.status === 'conversing') ?? list.data[0]).id);
  }, [list.data, sel]);

  async function newLead() {
    const r = await post<any>('/api/meta-lead', {});
    toast('Meta lead form submitted: consent stored, AI texted within 1s');
    await list.reload();
    setSel(r.leadId);
    router.replace(`/inbox?lead=${r.leadId}`);
  }
  const rows = (list.data ?? []).filter((c) => filter === 'all' || (filter === 'hot' ? c.qual === 'HOT' : filter === 'open' ? ['conversing', 'in_outreach'].includes(c.status) : ['do_not_contact', 'escalated'].includes(c.status)));

  return (
    <>
      <PageHead
        title="AI seller inbox"
        sub="Agent 3 answers every reply within seconds, asks one question at a time, stops at any sign of disinterest, escalates to Reed when a seller is upset, and books Reed's calendar for HOT sellers. You play the seller."
        right={<button className="btn teal" onClick={newLead}>＋ New inbound Meta lead</button>}
      />
      <div className="grid inbox-grid">
        <Card bodyClass="">
          <div className="row wrap" style={{ padding: 10, gap: 4, borderBottom: '1px solid var(--line)' }}>
            {['all', 'open', 'hot', 'stopped'].map((f) => <button key={f} className={`btn sm ${filter === f ? 'primary' : ''}`} onClick={() => setFilter(f)}>{f}</button>)}
          </div>
          <div style={{ maxHeight: '72vh', overflow: 'auto' }}>
            {!list.data && <div style={{ padding: 12 }}><Loading /></div>}
            {rows.map((c) => (
              <div key={c.id} onClick={() => { setSel(c.id); router.replace(`/inbox?lead=${c.id}`); }} style={{ padding: '10px 12px', borderBottom: '1px solid var(--line-2)', cursor: 'pointer', background: sel === c.id ? 'var(--accent-soft)' : undefined }}>
                <div className="row between"><span className="b small">{title(c.owner)}</span><span className="tiny muted">{ago(c.lastAt)}</span></div>
                <div className="tiny muted">{title(c.address)}, {title(c.city)}</div>
                <div className="row between" style={{ marginTop: 4 }}>
                  <span className="tiny" style={{ color: 'var(--ink-2)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 190 }}>{c.last}</span>
                  <Badge v={c.qual && c.qual !== 'PENDING' ? c.qual : c.status} />
                </div>
              </div>
            ))}
          </div>
        </Card>
        <div className="stack" style={{ gap: 16 }}>
          {!sel || !detail.data ? <Loading h={520} /> : (
            <>
              <Card
                title={<span className="row">{title(detail.data.lead.contact?.name ?? detail.data.lead.ownerName)} <Badge v={detail.data.lead.status} /></span>}
                sub={`${title(detail.data.lead.address)} · est. value ${money(detail.data.lead.estValue)}`}
                right={<Link className="btn sm" href={`/leads/${sel}`}>Open lead →</Link>}
                bodyClass=""
              >
                <Conversation detail={detail.data} onChange={() => { detail.reload(); list.reload(); }} />
              </Card>
              {detail.data.underwriting && (
                <Card title="Offer prep ready" sub="ran automatically when the seller qualified HOT" right={<Ring value={detail.data.lead.qualification?.score ?? 0} size={36} stroke={4} />}>
                  <div className="row wrap" style={{ gap: 16 }}>
                    <div><div className="tiny muted">ARV</div><div className="b mono">{money(detail.data.underwriting.arv)}</div></div>
                    <div><div className="tiny muted">Repairs</div><div className="b mono">{money(detail.data.underwriting.repairTotal)}</div></div>
                    <div><div className="tiny muted">MAO</div><div className="b mono">{money(detail.data.underwriting.mao)}</div></div>
                    <div><div className="tiny muted">Seller ask</div><div className="b mono">{detail.data.underwriting.sellerAsk == null ? 'open' : money(detail.data.underwriting.sellerAsk)}</div></div>
                    <div style={{ flex: 1, minWidth: 240 }} className="callout info small">{detail.data.underwriting.recommendation}</div>
                  </div>
                </Card>
              )}
            </>
          )}
        </div>
      </div>
    </>
  );
}

export default function Page() {
  return <Suspense fallback={<Loading h={500} />}><Inbox /></Suspense>;
}
