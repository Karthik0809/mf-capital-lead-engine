'use client';

import { Camera, Car, Check, MapPin, X } from 'lucide-react';
import Link from 'next/link';
import { useRef, useState } from 'react';
import { ago, Badge, Card, ListBadge, Loading, PageHead, post, Ring, title, toast, useApi } from '@/components/ui';

/* eslint-disable @typescript-eslint/no-explicit-any */

/** Resize to max 800px and JPEG-compress in the browser so uploads stay small on a phone connection. */
async function compress(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  const img = new Image();
  await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
  const scale = Math.min(1, 800 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * scale);
  c.height = Math.round(img.height * scale);
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  URL.revokeObjectURL(url);
  return c.toDataURL('image/jpeg', 0.72);
}

export default function Field() {
  const [county, setCounty] = useState('Duval');
  const { data, reload } = useApi<any>(`/api/d4d?county=${county}`, [county]);
  const [address, setAddress] = useState('');
  const [photo, setPhoto] = useState<string | null>(null);
  const [obs, setObs] = useState<string[]>([]);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<any>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  async function onFile(f?: File) {
    if (!f) return;
    try {
      setPhoto(await compress(f));
    } catch {
      toast('Could not read that image');
    }
  }
  async function submit() {
    setBusy(true);
    setResult(null);
    try {
      const r = await post<any>('/api/d4d', { address, photo, observations: obs, notes, spotter: 'Chase' });
      setResult(r);
      toast(r.ok ? 'Added to the pipeline' : 'Sent to the VA review queue');
      reload();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const reset = () => { setAddress(''); setPhoto(null); setObs([]); setNotes(''); setResult(null); };

  return (
    <>
      <PageHead
        icon={<Car size={20} />}
        title="Driving for dollars"
        sub="Spot a run-down or vacant-looking house, snap a photo, and it goes straight into the pipeline: the address is standardized, matched to its parcel, stacked with any county lists, scored, skip traced and checked by the compliance gate."
      />
      <div className="grid" style={{ gridTemplateColumns: 'minmax(320px, 420px) minmax(0, 1fr)', alignItems: 'start' }}>
        <div className="card" style={{ padding: 0, overflow: 'hidden', borderRadius: 26, border: '8px solid #16181d', boxShadow: '0 20px 50px rgba(0,0,0,.18)' }}>
          <div style={{ background: '#16181d', color: 'white', padding: '8px 16px 12px', display: 'flex', alignItems: 'center', gap: 8 }}>
            <MapPin size={16} color="#5eead4" /> <b style={{ fontSize: 14 }}>Field app</b>
            <select className="select" style={{ marginLeft: 'auto', width: 140, padding: '3px 8px', background: '#22262d', color: 'white', borderColor: '#333' }} value={county} onChange={(e) => setCounty(e.target.value)}>
              {['Duval', 'Hillsborough', 'Orange'].map((c) => <option key={c}>{c}</option>)}
            </select>
          </div>
          <div style={{ padding: 16 }} className="stack">
            <div onClick={() => fileRef.current?.click()} style={{ cursor: 'pointer', position: 'relative' }}>
              {photo ? <img src={photo} alt="House photo" className="photo" style={{ display: 'block' }} /> : <div className="photo"><div className="stack" style={{ alignItems: 'center', gap: 6 }}><Camera size={28} /><span>Tap to take a photo</span></div></div>}
              {photo && <button className="btn sm" style={{ position: 'absolute', top: 8, right: 8 }} onClick={(e) => { e.stopPropagation(); setPhoto(null); }}><X size={12} /></button>}
            </div>
            <input ref={fileRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => onFile(e.target.files?.[0])} />
            <div className="field">
              <label>Address</label>
              <input className="input" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="1234 Oak St, Jacksonville, FL 32205" />
            </div>
            {data?.suggestions?.length > 0 && !address && (
              <div>
                <div className="tiny muted" style={{ marginBottom: 4 }}>On today&apos;s route</div>
                <div className="stack" style={{ gap: 4 }}>
                  {data.suggestions.slice(0, 4).map((x: any) => <button key={x.parcelId} className="btn sm" style={{ justifyContent: 'flex-start' }} onClick={() => setAddress(x.address)}><MapPin size={12} /> {title(x.address)}</button>)}
                </div>
              </div>
            )}
            <div>
              <div className="tiny muted" style={{ marginBottom: 6 }}>What do you see?</div>
              <div className="row wrap" style={{ gap: 6 }}>
                {(data?.observations ?? []).map((o: string) => (
                  <span key={o} className={`obs ${obs.includes(o) ? 'on' : ''}`} onClick={() => setObs(obs.includes(o) ? obs.filter((x) => x !== o) : [...obs, o])}>{obs.includes(o) && <Check size={12} />}{o}</span>
                ))}
              </div>
            </div>
            <input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Notes (optional)" />
            <button className="btn teal" style={{ justifyContent: 'center', padding: '11px 14px' }} disabled={busy || !address.trim()} onClick={submit}>{busy ? 'Adding to pipeline…' : 'Add to pipeline'}</button>
            {result && (
              <div className="stack" style={{ gap: 0, marginTop: 4 }}>
                {result.steps.map((st: any) => (
                  <div key={st.step} className="step-line">
                    <span className="dotc" style={{ background: st.ok ? 'var(--ok)' : 'var(--warm)' }}>{st.ok ? '✓' : '!'}</span>
                    <div><div className="small b">{st.step}</div><div className="tiny muted">{st.detail}</div></div>
                  </div>
                ))}
                <div className="row" style={{ marginTop: 6 }}>
                  {result.leadId && <Link className="btn sm teal" href={`/leads/${result.leadId}`}>Open lead</Link>}
                  <button className="btn sm" onClick={reset}>Spot another</button>
                </div>
              </div>
            )}
          </div>
        </div>

        <Card title="Field log" sub="houses spotted, with what happened to each">
          {!data ? <Loading /> : data.recent.length === 0 ? <div className="muted small">Nothing spotted yet.</div> : (
            <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 12 }}>
              {data.recent.map((r: any) => (
                <div key={r.id} className="card flat" style={{ padding: 10 }}>
                  {r.photo ? <img src={r.photo} alt="" className="photo" /> : <div className="photo"><Camera size={20} /></div>}
                  <div className="b small" style={{ marginTop: 8 }}>{title(r.address)}</div>
                  <div className="tiny muted">{ago(r.at)}</div>
                  <div className="row wrap" style={{ marginTop: 6, gap: 4 }}>{r.observations.map((o: string) => <Badge key={o} cls="b-grey">{o}</Badge>)}</div>
                  {r.lead ? (
                    <Link href={`/leads/${r.lead.id}`} className="row between" style={{ marginTop: 8 }}>
                      <div className="row wrap" style={{ gap: 4 }}>{r.lead.lists.map((t: string) => <ListBadge key={t} t={t} />)}</div>
                      <div className="row"><Ring value={r.lead.score} size={30} stroke={4} /><Badge v={r.lead.status} /></div>
                    </Link>
                  ) : <div style={{ marginTop: 8 }}><Badge cls="b-warm">{r.match === 'unmatched' ? 'VA review' : 'outside buy box'}</Badge></div>}
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </>
  );
}
