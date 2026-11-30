'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ago, Badge, Card, ListBadge, Loading, PageHead, post, Ring, Stat, title, toast, useApi } from '@/components/ui';

/* eslint-disable @typescript-eslint/no-explicit-any */
const OUTCOMES: { id: string; label: string; cls?: string; hint: string }[] = [
  { id: 'no_answer', label: 'No answer', hint: 'Retry next business day (max 3 attempts)' },
  { id: 'voicemail', label: 'Left voicemail', hint: 'Logs the under-20-second script; retry next day' },
  { id: 'call_back_later', label: 'Call back later', hint: 'Queues a call-back in 3 days' },
  { id: 'not_interested', label: 'Not interested', hint: 'Marks cold; re-enters cadence in 90 days' },
  { id: 'interested', label: 'Interested', cls: 'teal', hint: 'Continue qualifying in the AI inbox' },
  { id: 'wrong_number', label: 'Wrong number', cls: 'danger', hint: 'Do-not-contact in every channel' },
  { id: 'do_not_call', label: 'Do not call', cls: 'danger', hint: 'Do-not-contact in every channel' },
];

export default function Calls() {
  const { data, reload } = useApi<any>('/api/calls');
  const router = useRouter();
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState('');

  async function log(taskId: string, outcome: string, leadId: string) {
    setBusy(taskId);
    try {
      const r = await fetch(`/api/calls/${taskId}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ outcome, note }) });
      const j = await r.json();
      if (r.status === 409) toast(`Blocked by the compliance gate: ${j.blockedBy?.[0] ?? ''}`);
      else if (!r.ok) toast(j.error ?? 'Could not log the call');
      else {
        toast(`Call #${j.attempt} logged. ${j.next}`);
        setNote('');
        if (outcome === 'interested') router.push(`/inbox?lead=${leadId}`);
      }
      reload();
    } finally {
      setBusy(null);
    }
  }

  if (!data) return <Loading h={400} />;
  const s = data.stats;
  return (
    <>
      <PageHead
        title="VA call queue"
        sub="Cold calls are made by a person, never an auto-dialer. Stacked leads go to the top. Each dial is re-checked by the compliance gate at the moment of the call, and every attempt is logged. That log is what Florida's 3-calls-in-24-hours rule counts."
        right={<button className="btn" onClick={() => post('/api/followups/run').then((r: any) => { toast(r.notes?.[0] ?? 'Follow-ups checked'); })}>Send due follow-ups now</button>}
      />
      <div className="grid g5" style={{ marginBottom: 16 }}>
        <Stat lbl="In queue" val={s.queue} />
        <Stat lbl="Callable right now" val={<span style={{ color: s.callable ? 'var(--ok)' : 'var(--muted)' }}>{s.callable}</span>} hint="Inside recipient-local calling hours" />
        <Stat lbl="Calls in last 24h" val={s.callsToday} />
        <Stat lbl="Conversations" val={s.connects} hint="Reached a person" />
        <Stat lbl="Interested" val={<span style={{ color: 'var(--hot)' }}>{s.interested}</span>} hint="Handed to qualification" />
      </div>
      {data.rows.length === 0 && <Card><div className="muted small">The queue is empty. Run the morning pipeline to route new leads here.</div></Card>}
      <div className="stack" style={{ gap: 10 }}>
        {data.rows.map((r: any) => (
          <Card key={r.task.id} bodyClass="card-b" className="">
            <div className="row" style={{ gap: 14, alignItems: 'flex-start', paddingTop: 12 }}>
              <Ring value={r.lead.score} size={46} stroke={5} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="row wrap between">
                  <div className="row wrap">
                    <Link href={`/leads/${r.lead.id}`} className="b">{title(r.lead.address)}</Link>
                    <span className="small muted">{title(r.lead.city)}, {r.lead.state}</span>
                    {r.lead.lists.length > 1 && <Badge cls="b-hot">Stacked</Badge>}
                    {r.lead.lists.map((t: string) => <ListBadge key={t} t={t} />)}
                  </div>
                  <span className="tiny muted">due {ago(r.task.due)}</span>
                </div>
                <div className="row wrap small" style={{ marginTop: 4, gap: 12 }}>
                  <span>Ask for <b>{title(r.lead.contact ?? r.lead.owner)}</b>{r.lead.role === 'personal_representative' && <span className="muted"> (personal representative)</span>}</span>
                  <span className="mono b">{r.dial ?? 'no number'}</span>
                  {r.lineType && <Badge cls="b-grey">{r.lineType}</Badge>}
                  <span className="muted">attempt {r.attempts + 1} of 3</span>
                  {r.lastOutcome && <span className="muted">last: {String(r.lastOutcome).replace(/_/g, ' ')}</span>}
                </div>
                {!r.canCall && <div className="callout warn small" style={{ marginTop: 8 }}>Not callable right now: {r.blockedBy.join(' · ')}</div>}
                <div className="row wrap" style={{ marginTop: 10, gap: 6 }}>
                  {OUTCOMES.map((o) => (
                    <button key={o.id} title={o.hint} className={`btn sm ${o.cls ?? ''}`} disabled={!r.canCall || busy === r.task.id} onClick={() => log(r.task.id, o.id, r.lead.id)}>{o.label}</button>
                  ))}
                  <button className="btn sm" style={{ marginLeft: 'auto' }} onClick={() => setOpen(open === r.task.id ? null : r.task.id)}>{open === r.task.id ? 'Hide script' : 'Show script'}</button>
                </div>
                {open === r.task.id && (
                  <div className="grid g2" style={{ marginTop: 10 }}>
                    <div className="callout info small"><b>Opener.</b> {r.opener}<div style={{ marginTop: 6 }}><b>If asked how we got the number:</b> “Your property came up in public records for the area, and we use a data service to find owner contact information. If you’d rather I not call again, I’ll take you off our list right now.”</div></div>
                    <div className="stack">
                      <div className="callout ok small"><b>Voicemail (under 20 s).</b> {r.voicemail}</div>
                      <input className="input" placeholder="Optional note for the log" value={note} onChange={(e) => setNote(e.target.value)} />
                    </div>
                  </div>
                )}
              </div>
            </div>
          </Card>
        ))}
      </div>
    </>
  );
}
