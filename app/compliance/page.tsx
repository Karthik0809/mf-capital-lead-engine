'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ago, Badge, Card, Checks, Loading, PageHead, post, Stat, useApi } from '@/components/ui';

/* eslint-disable @typescript-eslint/no-explicit-any */
function etAt(hour: number) {
  // Build an ISO time that is `hour`:15 in America/New_York today.
  const now = new Date();
  for (let h = -36; h <= 36; h++) {
    const t = new Date(now.getTime() + h * 3600000);
    const hh = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' }).format(t));
    if (hh === hour) return new Date(Math.floor(t.getTime() / 3600000) * 3600000 + 15 * 60000).toISOString();
  }
  return now.toISOString();
}

const PRESETS: { name: string; f: any }[] = [
  { name: 'Cold text to a skip-traced FL mobile', f: { channel: 'sms', phone: '+19045550188', state: 'FL', consent: false } },
  { name: 'Text with Meta-form consent, 2 PM', f: { channel: 'sms', phone: '+19045550188', state: 'FL', consent: true, hour: 14 } },
  { name: 'Consented text to a 206 (Seattle) number', f: { channel: 'sms', phone: '+12065550110', state: 'FL', recipientState: 'WA', consent: true, hour: 14 } },
  { name: 'VA call at 8:15 PM (FL quiet hours)', f: { channel: 'call', phone: '+19045550101', state: 'FL', hour: 20 } },
  { name: '4th call in 24h (FL 501.059)', f: { channel: 'call', phone: '+19045550101', state: 'FL', hour: 11, callsLast24h: 3 } },
  { name: 'Number on National DNC', f: { channel: 'call', phone: '+19045550102', state: 'FL', hour: 11, dncNational: true } },
  { name: 'Outbound AI-voice cold call', f: { channel: 'ai_voice', phone: '+19045550103', state: 'FL', hour: 11 } },
  { name: 'Illinois property (licensing hold)', f: { channel: 'mail', state: 'IL' } },
  { name: 'Probate filed 12 days ago', f: { channel: 'mail', state: 'FL', probateDaysSinceFiling: 12 } },
  { name: 'Seller who opted out by email', f: { channel: 'call', phone: '+19045550104', state: 'FL', hour: 11, optedOut: true } },
];

export default function Compliance() {
  const { data } = useApi<any>('/api/compliance');
  const [f, setF] = useState<any>({ channel: 'sms', phone: '+19045550188', state: 'FL', consent: false, hour: 14, lineType: 'mobile' });
  const [res, setRes] = useState<any>(null);
  const [active, setActive] = useState(0);

  async function test(form = f) {
    const body = { ...form, at: form.hour != null ? etAt(form.hour) : undefined };
    setRes(await post('/api/compliance/test', body));
  }
  useEffect(() => {
    test(PRESETS[0].f);
    setF({ ...f, ...PRESETS[0].f });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const set = (k: string, v: any) => setF((x: any) => ({ ...x, [k]: v }));
  if (!data) return <Loading h={400} />;
  const fails = Object.entries(data.failByRule as Record<string, number>).sort((a, b) => b[1] - a[1]);
  const maxF = Math.max(1, ...fails.map((x) => x[1]));

  return (
    <>
      <PageHead title="Compliance gate" sub="Module 5, the most important piece: a hard stop in front of every touch, failing closed. DNC, opt-outs, consent, channel eligibility, quiet hours, call frequency and per-state legal flags, with every check logged. Research notes for attorney review, not legal advice." />
      <div className="grid g4" style={{ marginBottom: 16 }}>
        <Stat lbl="Gate decisions logged" val={data.total.toLocaleString()} hint="kept 4+ years" />
        <Stat lbl="Allowed" val={<span style={{ color: 'var(--ok)' }}>{data.allowed.toLocaleString()}</span>} />
        <Stat lbl="Blocked" val={<span style={{ color: 'var(--bad)' }}>{data.blocked.toLocaleString()}</span>} hint="each with the rule that stopped it" />
        <Stat lbl="Suppressed identities" val={data.suppression.length} hint="STOP in any channel = out of every channel" />
      </div>

      <div className="grid g3" style={{ marginBottom: 16 }}>
        <Card title="Rule tester" sub="evaluate any touch before it happens" className="span2">
          <div className="row wrap" style={{ gap: 5, marginBottom: 12 }}>
            {PRESETS.map((p, i) => <button key={p.name} className={`btn sm ${active === i ? 'primary' : ''}`} onClick={() => { const nf = { lineType: 'mobile', hour: 14, ...p.f }; setF(nf); setActive(i); test(nf); }}>{p.name}</button>)}
          </div>
          <div className="grid g2">
            <div className="grid g2" style={{ gap: 10, alignContent: 'start' }}>
              <div className="field"><label>Channel</label><select className="select" value={f.channel} onChange={(e) => set('channel', e.target.value)}><option value="sms">SMS</option><option value="call">Human call (VA)</option><option value="ai_voice">AI voice (outbound)</option><option value="email">Email</option><option value="mail">Direct mail</option></select></div>
              <div className="field"><label>Phone</label><input className="input mono" value={f.phone ?? ''} onChange={(e) => set('phone', e.target.value)} /></div>
              <div className="field"><label>Property state</label><select className="select" value={f.state} onChange={(e) => set('state', e.target.value)}>{Object.keys(data.states).map((s) => <option key={s}>{s}</option>)}</select></div>
              <div className="field"><label>Recipient state (mailing)</label><select className="select" value={f.recipientState ?? ''} onChange={(e) => set('recipientState', e.target.value || undefined)}><option value="">same</option>{Object.keys(data.states).map((s) => <option key={s}>{s}</option>)}</select></div>
              <div className="field"><label>Send time (ET hour)</label><input className="input" type="number" min={0} max={23} value={f.hour ?? ''} onChange={(e) => set('hour', e.target.value === '' ? undefined : Number(e.target.value))} /></div>
              <div className="field"><label>Calls in last 24h</label><input className="input" type="number" min={0} value={f.callsLast24h ?? 0} onChange={(e) => set('callsLast24h', Number(e.target.value))} /></div>
              <div className="field"><label>Line type</label><select className="select" value={f.lineType} onChange={(e) => set('lineType', e.target.value)}><option>mobile</option><option>landline</option><option>voip</option></select></div>
              <div className="field"><label>Probate days since filing</label><input className="input" value={f.probateDaysSinceFiling ?? ''} onChange={(e) => set('probateDaysSinceFiling', e.target.value)} placeholder="n/a" /></div>
              <label className="check"><input type="checkbox" checked={!!f.consent} onChange={(e) => set('consent', e.target.checked)} /> SMS consent on file</label>
              <label className="check"><input type="checkbox" checked={!!f.dncNational} onChange={(e) => set('dncNational', e.target.checked)} /> On National DNC</label>
              <label className="check"><input type="checkbox" checked={!!f.dncState} onChange={(e) => set('dncState', e.target.checked)} /> On Florida DNC</label>
              <label className="check"><input type="checkbox" checked={!!f.optedOut} onChange={(e) => set('optedOut', e.target.checked)} /> Opted out earlier</label>
              <label className="check"><input type="checkbox" checked={!!f.inbound} onChange={(e) => set('inbound', e.target.checked)} /> Seller texted us first</label>
              <label className="check"><input type="checkbox" checked={!!f.protected} onChange={(e) => set('protected', e.target.checked)} /> Protected-owner record</label>
              <button className="btn teal" style={{ gridColumn: 'span 2' }} onClick={() => test()}>Evaluate touch</button>
            </div>
            <div>
              {res && (
                <>
                  <div className={`callout ${res.allowed ? 'ok' : 'bad'}`} style={{ marginBottom: 10, fontSize: 15 }}>
                    <b>{res.allowed ? '✓ ALLOWED' : '✕ BLOCKED'}</b> · {res.channel.toUpperCase()} → {res.target}
                    {!res.allowed && <div className="small" style={{ marginTop: 4 }}>Stopped by: {res.checks.filter((c: any) => !c.pass).map((c: any) => c.rule).join(', ')}</div>}
                  </div>
                  <Checks checks={res.checks} />
                </>
              )}
            </div>
          </div>
        </Card>
        <Card title="What gets blocked" sub="failed checks across all logged decisions">
          {fails.map(([rule, n]) => (
            <div key={rule} style={{ marginBottom: 8 }}>
              <div className="row between small"><span>{rule}</span><span className="mono">{n}</span></div>
              <div className="bar"><span style={{ width: `${(n / maxF) * 100}%`, background: 'var(--bad)' }} /></div>
            </div>
          ))}
        </Card>
      </div>

      <div className="grid g3">
        <Card title="State legal flags" sub="stored as settings per state" className="span2" bodyClass="card-b scroll">
          <table className="t">
            <thead><tr><th>State</th><th>Wave</th><th>Foreclosure</th><th>Earliest signal</th><th>Market filter</th><th>System setting</th></tr></thead>
            <tbody>{Object.values(data.states as Record<string, any>).sort((a: any, b: any) => a.wave - b.wave).map((s: any) => (
              <tr key={s.code}><td className="b">{s.name}</td><td className="mono">{s.wave}</td><td className="small">{s.foreclosure.replace('_', '-')}</td><td className="small">{s.earliestSignal}</td><td><Badge cls={s.marketStatus === 'approved' ? 'b-ok' : s.marketStatus === 'restricted' ? 'b-warm' : 'b-bad'}>{s.marketStatus}</Badge></td>
                <td className="tiny">{[s.outreachHold && `HOLD: ${s.outreachHold}`, s.blockSmsToResidents && `No cold texts: ${s.blockSmsToResidents}`, s.quietHours && `Quiet hours ${s.quietHours.start}–${s.quietHours.end}`, s.maxCallsPer24h && `≤${s.maxCallsPer24h} calls/24h`, s.disclosureRequired].filter(Boolean).join(' · ') || <span className="muted">Federal TCPA + DNC</span>}</td></tr>
            ))}</tbody>
          </table>
        </Card>
        <Card title="Suppression list" sub="every channel" bodyClass="card-b scroll">
          {data.suppression.length === 0 && <div className="muted small">Empty.</div>}
          {data.suppression.map((s: any) => (
            <div key={s.id} style={{ padding: '6px 0', borderBottom: '1px dashed var(--line-2)' }}>
              <div className="row between"><span className="mono small">{s.id}</span><span className="tiny muted">{ago(s.at)}</span></div>
              <div className="tiny muted">{s.reason} {s.leadId && <Link href={`/leads/${s.leadId}`} style={{ textDecoration: 'underline' }}>lead</Link>}</div>
            </div>
          ))}
        </Card>
      </div>
    </>
  );
}
