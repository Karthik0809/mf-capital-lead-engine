'use client';

import { useState } from 'react';
import { Badge, money, post, toast } from './ui';

/* eslint-disable @typescript-eslint/no-explicit-any */
export function UnderwritingPanel({ uw, onChange, compact }: { uw: any; onChange?: () => void; compact?: boolean }) {
  const [price, setPrice] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const pctOf = (v: number) => `${Math.max(2, Math.min(100, (v / uw.arv) * 100))}%`;
  async function approve() {
    setBusy(true);
    try {
      const r = await post<any>(`/api/underwriting/${uw.id}/approve`, price ? { contractPrice: Number(price) } : {});
      toast(`Approved. Deal sheet drafted, ${r.matches.length} matching cash buyers`);
      onChange?.();
    } finally {
      setBusy(false);
    }
  }
  async function reject() {
    await post(`/api/underwriting/${uw.id}/reject`);
    toast('Offer rejected; lead stays in acquisitions');
    onChange?.();
  }
  return (
    <div className="stack" style={{ gap: 12 }}>
      <div className="row between">
        <div className="row"><Badge v={uw.status} /><Badge cls={uw.arvConfidence === 'high' ? 'b-ok' : uw.arvConfidence === 'medium' ? 'b-warm' : 'b-bad'}>ARV confidence: {uw.arvConfidence}</Badge></div>
        <span className="tiny muted">{uw.comps.length} comps · MAO = ARV × 70% − repairs − fee</span>
      </div>
      {/* waterfall */}
      <div className="stack" style={{ gap: 6 }}>
        {[
          { k: 'After-repair value (ARV)', v: uw.arv, c: '#0f766e' },
          { k: '× 70%', v: uw.arv * 0.7, c: '#14b8a6' },
          { k: '− Repairs', v: uw.repairTotal, c: '#c27a0e', neg: true },
          { k: '− Assignment fee', v: uw.fee, c: '#6d4bd8', neg: true },
          { k: 'Max allowable offer (MAO)', v: uw.mao, c: '#16181d' },
          { k: 'Opening offer', v: uw.openingOffer, c: '#2f5bd3' },
          ...(uw.sellerAsk != null ? [{ k: 'Seller asking', v: uw.sellerAsk, c: uw.sellerAsk <= uw.mao ? '#15803d' : '#c0262d' }] : []),
        ].map((r) => (
          <div key={r.k} className="row" style={{ gap: 10 }}>
            <div className="small" style={{ width: 180 }}>{r.k}</div>
            <div style={{ flex: 1, background: '#f3f1ed', borderRadius: 6, height: 18 }}><div style={{ width: pctOf(r.v), background: r.c, height: '100%', borderRadius: 6, opacity: r.neg ? 0.75 : 1 }} /></div>
            <div className="mono small b" style={{ width: 88, textAlign: 'right' }}>{r.neg ? '−' : ''}{money(r.v)}</div>
          </div>
        ))}
      </div>
      <div className="callout info small">{uw.recommendation}</div>
      {!compact && (
        <div className="grid g2">
          <div>
            <div className="tiny muted" style={{ marginBottom: 4 }}>Comparable renovated sales (weighted by recency, size, beds, same ZIP)</div>
            <table className="t">
              <thead><tr><th>Address</th><th className="num">Sold</th><th className="num">$/sf</th><th className="num">Wt</th></tr></thead>
              <tbody>{uw.comps.map((c: any) => <tr key={c.address}><td className="small">{c.address}<div className="tiny muted">{c.soldDate} · {c.sqft} sf · {c.beds} bd</div></td><td className="num mono">{money(c.soldPrice)}</td><td className="num mono">${c.ppsf}</td><td className="num mono">{c.weight}</td></tr>)}</tbody>
            </table>
          </div>
          <div>
            <div className="tiny muted" style={{ marginBottom: 4 }}>Repair estimate (from the seller's own answers)</div>
            <table className="t">
              <tbody>{uw.repairs.map((r: any) => <tr key={r.item}><td className="small">{r.item}</td><td className="num mono">{money(r.cost)}</td></tr>)}<tr><td className="b">Total</td><td className="num mono b">{money(uw.repairTotal)}</td></tr></tbody>
            </table>
            <div className="callout warn small" style={{ marginTop: 10 }}>
              <b>Novation option:</b> list at {money(uw.novation.listPrice)} after light cosmetics → seller nets ≈ <b>{money(uw.novation.sellerNet)}</b> in ~{uw.novation.days} days (our fee {money(uw.novation.ourFee)}).
            </div>
          </div>
        </div>
      )}
      {uw.status === 'pending_reed' && (
        <div className="row" style={{ borderTop: '1px solid var(--line)', paddingTop: 12 }}>
          <span className="small muted">Reed verifies comps, title and repairs, then approves:</span>
          <input className="input" style={{ width: 150 }} placeholder={`Contract ${money(uw.sellerAsk != null && uw.sellerAsk <= uw.mao ? uw.sellerAsk : uw.openingOffer)}`} value={price} onChange={(e) => setPrice(e.target.value.replace(/[^\d]/g, ''))} />
          <button className="btn teal" disabled={busy} onClick={approve}>✓ Approve offer → dispositions</button>
          <button className="btn danger" onClick={reject}>Reject</button>
        </div>
      )}
    </div>
  );
}
