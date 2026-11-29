'use client';

import { useEffect, useRef, useState } from 'react';
import { Badge, dt, label, money, post, Ring, toast } from './ui';

/* eslint-disable @typescript-eslint/no-explicit-any */
const STEP_KEYS = ['isOwner', 'reason', 'timeline', 'condition', 'occupancy', 'askingPrice', 'mortgage', 'callbackTime'];
const STEP_LBL: Record<string, string> = { isOwner: 'Owner?', reason: 'Why sell', timeline: 'How soon', condition: 'Condition', occupancy: 'Occupancy', askingPrice: 'Price', mortgage: 'Mortgage', callbackTime: 'Book Reed' };

const QUICK = [
  "Yes, that's me",
  "I'm behind on payments and got a foreclosure notice",
  'ASAP, within 30 days',
  'Roof leaks, AC is old',
  "It's vacant",
  'Around 140k',
  'Owe about 80k',
  'Tomorrow at 10am',
  'how did you get my number?',
  'STOP',
  "I'm calling my lawyer",
];

function answerText(a: any, k: string): string | null {
  switch (k) {
    case 'isOwner': return a.isOwner ?? null;
    case 'reason': return a.reason ? `${label(a.motivationGroup ?? 'unclear')}` : null;
    case 'timeline': return a.timelineDays != null ? `~${a.timelineDays} days` : null;
    case 'condition': return a.condition ? `${a.condition.level}${a.condition.items?.length ? ': ' + a.condition.items.join(', ') : ''}` : null;
    case 'occupancy': return a.occupancy ?? null;
    case 'askingPrice': return a.askingPrice === null ? 'open to offer' : a.askingPrice != null ? money(a.askingPrice) : null;
    case 'mortgage': return a.mortgage ? (a.mortgage.hasMortgage ? `yes${a.mortgage.behind ? ', behind' : ''}${a.mortgage.balance ? `, ${money(a.mortgage.balance)}` : ''}` : 'none') : null;
    case 'callbackTime': return a.callbackTime ?? null;
  }
  return null;
}

export function Conversation({ detail, onChange, height = 520 }: { detail: any; onChange: () => void; height?: number }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<any>(null);
  const box = useRef<HTMLDivElement>(null);
  const lead = detail.lead;
  const msgs = (detail.messages as any[]).filter((m) => m.status !== 'scheduled' && (m.channel === 'sms' || m.author === 'ai_agent' || m.direction === 'inbound'));
  const q = lead.qualification;
  const a = q?.answers ?? {};
  const closed = ['do_not_contact', 'escalated'].includes(lead.status);

  useEffect(() => {
    box.current?.scrollTo({ top: box.current.scrollHeight, behavior: 'smooth' });
  }, [msgs.length, busy]);

  async function send(t?: string) {
    const body = (t ?? text).trim();
    if (!body) return;
    setBusy(true);
    setText('');
    try {
      const r = await post<any>(`/api/leads/${lead.id}/reply`, { text: body });
      setLast(r);
      if (r.intent === 'opt_out') toast('Opt-out: suppressed in every channel, scheduled touches cancelled');
      if (r.intent === 'escalate') toast('AI stopped and alerted Reed (escalation)');
      if (r.lead?.status === 'hot') toast('HOT seller: call booked, offer prep running');
      onChange();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid" style={{ gridTemplateColumns: 'minmax(0,1.5fr) minmax(260px,1fr)', gap: 0 }}>
      <div style={{ borderRight: '1px solid var(--line)', display: 'flex', flexDirection: 'column' }}>
        <div className="chat" ref={box} style={{ height }}>
          {msgs.length === 0 && <div className="muted small" style={{ textAlign: 'center', marginTop: 40 }}>No messages yet. Type as the seller below to start the AI qualification flow.</div>}
          {msgs.map((m) => (
            <div key={m.id} className={`bubble ${m.direction === 'inbound' ? 'in' : 'out'} ${m.status === 'blocked' ? 'blocked' : ''} ${m.status === 'queued' ? 'queued' : ''} ${m.author === 'sequence' ? 'seq' : ''}`}>
              {m.channel === 'email' && m.direction === 'outbound' ? m.body.split('\n')[0] : m.body}
              <div className="meta">
                {m.direction === 'inbound' ? 'Seller' : m.author === 'ai_agent' ? 'AI agent' : m.author === 'sequence' ? `Sequence ${m.variant ?? ''}` : m.author} · {m.channel.toUpperCase()} · {dt(m.at)}
                {m.status === 'blocked' && ' · BLOCKED by compliance gate'}
                {m.status === 'queued' && ` · QUEUED: ${m.meta?.queuedReason ?? 'quiet hours'}`}
                {m.meta?.latencyMs != null && m.direction === 'outbound' && m.author === 'ai_agent' && ` · replied in ${(m.meta.latencyMs / 1000).toFixed(1)}s`}
              </div>
            </div>
          ))}
          {busy && <div className="typing pulse">AI agent is reading the reply…</div>}
        </div>
        <div style={{ borderTop: '1px solid var(--line)', padding: 10 }}>
          <div className="row wrap" style={{ gap: 5, marginBottom: 8 }}>
            {QUICK.map((t) => <button key={t} className="btn sm" disabled={busy || closed} onClick={() => send(t)}>{t}</button>)}
          </div>
          <form className="row" onSubmit={(e) => { e.preventDefault(); send(); }}>
            <input className="input" placeholder={closed ? `Conversation closed (${label(lead.status)})` : 'Reply as the seller…'} value={text} disabled={busy || closed} onChange={(e) => setText(e.target.value)} />
            <button className="btn teal" disabled={busy || closed || !text.trim()}>Send as seller</button>
          </form>
        </div>
      </div>

      <div style={{ padding: 14, overflow: 'auto', maxHeight: height + 120 }}>
        <div className="row between" style={{ marginBottom: 10 }}>
          <div>
            <div className="tiny muted">Qualification</div>
            <div className="row" style={{ marginTop: 4 }}><Badge v={q?.classification ?? 'PENDING'} />{q?.overrides?.length > 0 && <Badge cls="b-bad">override</Badge>}</div>
          </div>
          <Ring value={q?.score ?? 0} size={58} />
        </div>
        {q?.overrides?.length > 0 && <div className="callout bad small" style={{ marginBottom: 10 }}>Hard rule: {q.overrides.join('; ')}: never HOT.</div>}
        <div className="stack" style={{ gap: 4 }}>
          {STEP_KEYS.map((k, i) => {
            const v = answerText(a, k);
            const cur = (q?.step ?? 0) === i && !closed;
            return (
              <div key={k} className="row" style={{ alignItems: 'flex-start' }}>
                <span className={`step-chip ${v ? 'done' : cur ? 'cur' : ''}`}>{v ? '✓' : i + 1}</span>
                <div style={{ flex: 1 }}>
                  <div className="small b">{STEP_LBL[k]}</div>
                  <div className="tiny muted">{v ?? (cur ? 'asking now…' : '—')}</div>
                </div>
              </div>
            );
          })}
        </div>
        {q?.parts?.length > 0 && (
          <>
            <div className="divider" />
            <div className="tiny muted" style={{ marginBottom: 6 }}>Score (25 / 20 / 25 / 15 / 15)</div>
            {q.parts.map((p: any) => (
              <div key={p.factor} style={{ marginBottom: 7 }}>
                <div className="row between small"><span>{p.factor}</span><span className="mono">{p.points}/{p.max}</span></div>
                <div className="bar"><span style={{ width: `${(p.points / p.max) * 100}%` }} /></div>
                <div className="tiny muted">{p.note}</div>
              </div>
            ))}
          </>
        )}
        {last && (
          <>
            <div className="divider" />
            <div className="tiny muted">Last turn: intent <b>{label(last.intent)}</b> · extractor <b>{last.extractor}</b></div>
            <pre className="sheet" style={{ marginTop: 6, maxHeight: 140, overflow: 'auto' }}>{JSON.stringify(last.extracted, null, 1)}</pre>
          </>
        )}
        {lead.appointment && <div className="callout ok small" style={{ marginTop: 10 }}>📅 Call with Reed booked {dt(lead.appointment.at)}</div>}
      </div>
    </div>
  );
}
