'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';

function Login() {
  const sp = useSearchParams();
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr('');
    const r = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: pw }) });
    if (r.ok) {
      const next = sp.get('next');
      location.href = next && next.startsWith('/') && !next.startsWith('//') ? next : '/';
    } else {
      setErr('That password is not right.');
      setBusy(false);
    }
  }
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 100, display: 'grid', placeItems: 'center', background: 'radial-gradient(1200px 600px at 20% 10%, #123c38 0%, #121418 55%)' }}>
      <form onSubmit={submit} className="card" style={{ width: 380, padding: 28 }}>
        <div className="row" style={{ gap: 12, marginBottom: 18 }}>
          <div className="brand-mark">BP</div>
          <div>
            <div className="b" style={{ fontSize: 16 }}>BrightPath Lead Engine</div>
            <div className="small muted">MF Capital Ventures · private demo</div>
          </div>
        </div>
        <div className="field">
          <label>Demo password</label>
          <input className="input" type="password" autoFocus value={pw} onChange={(e) => setPw(e.target.value)} placeholder="Enter the password you were given" />
        </div>
        {err && <div className="callout bad small" style={{ marginTop: 10 }}>{err}</div>}
        <button className="btn teal" style={{ width: '100%', justifyContent: 'center', marginTop: 14 }} disabled={busy || !pw}>{busy ? 'Checking…' : 'Enter demo'}</button>
        <div className="tiny muted" style={{ marginTop: 12 }}>All seller data in this demo is simulated except the live Chicago open-data feed. Nothing is actually texted, emailed or mailed.</div>
      </form>
    </div>
  );
}

export default function Page() {
  return <Suspense fallback={null}><Login /></Suspense>;
}
