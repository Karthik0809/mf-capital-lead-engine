'use client';

import { Car, Compass, Flag, FlaskConical, ListChecks, Map as MapIcon, Megaphone, Zap } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ago, Badge, Card, dt, kmoney, label, ListBadge, Loading, MiniBars, money, PageHead, pct, post, Ring, Stat, title, toast, useApi } from '@/components/ui';

/* eslint-disable @typescript-eslint/no-explicit-any */
type D = any;

export default function Dashboard() {
  const { data, reload } = useApi<D>('/api/dashboard');
  const ins = useApi<D>('/api/insights');
  const router = useRouter();
  const [running, setRunning] = useState(false);
  const [live, setLive] = useState(true);
  const [lastRun, setLastRun] = useState<D | null>(null);

  async function run() {
    setRunning(true);
    try {
      const r = await post<D>('/api/pipeline/run', { includeLive: live });
      setLastRun(r);
      toast(`Pipeline finished: ${r.newRaw} new records, ${r.leadsTouched} leads touched`);
      reload();
    } catch (e) {
      toast(`Run failed: ${(e as Error).message}`);
    } finally {
      setRunning(false);
    }
  }
  async function metaLead() {
    const r = await post<D>('/api/meta-lead', {});
    toast('New Meta lead: AI texted the seller within 1 second');
    router.push(`/inbox?lead=${r.leadId}`);
  }

  if (!data) return <><PageHead title="Command center" sub="Booting the engine: seeding the tax roll, running a 7-day pipeline backfill and live county pulls…" /><div className="grid g4"><Loading /><Loading /><Loading /><Loading /></div></>;
  const k = data.kpis;
  const h = k.headline;
  const maxFunnel = Math.max(...k.funnel.map((f: D) => f.n));
  const rev = Object.entries(k.revenueByMonth as Record<string, number>).sort().slice(-6).map(([m, v]) => ({ k: new Date(m + '-15').toLocaleString('en-US', { month: 'short' }), v }));
  const latestTrigger = data.runs.find((r: D) => !r.module.startsWith('Driving'))?.trigger;
  const runLogs = lastRun?.logs ?? data.runs.filter((r: D) => r.trigger === latestTrigger).slice().reverse();

  return (
    <>
      <PageHead
        title="Command center"
        sub="Only qualified, motivated sellers reach Reed's calendar. Four agents, one shared record per property and owner, and nothing goes out without passing the compliance gate."
        right={
          <>
            <label className="check small muted" style={{ whiteSpace: 'nowrap' }}><input type="checkbox" checked={live} onChange={(e) => setLive(e.target.checked)} /> include live Chicago feed</label>
            <button className="btn" onClick={metaLead}>＋ Simulate Meta lead</button>
            <button className="btn teal" onClick={run} disabled={running}>{running ? <span className="pulse">Running 6:00 → 8:00 AM jobs…</span> : '▶ Run morning pipeline'}</button>
          </>
        }
      />

      <div className="grid g5" style={{ marginBottom: 16 }}>
        <Stat hero lbl="Cost / qualified appt" val={h.costPerQualifiedAppt == null ? '—' : money(h.costPerQualifiedAppt)} hint={`${money(h.totalSpend)} spend · ${h.appointments} appts this month`} />
        <Stat lbl="Hot sellers" val={<span style={{ color: 'var(--hot)' }}>{h.hotLeads}</span>} hint="Clear reason + ≤ 60-day timeline" />
        <Stat lbl="Response rate" val={pct(h.responseRate, 1)} hint={`Opt-out ${pct(h.optOutRate, 1)}`} />
        <Stat lbl="Avg assignment fee" val={money(h.avgFee)} hint={`${h.avgDaysToClose.toFixed(0)} days contract → close`} />
        <Stat lbl="Trailing 3-mo revenue" val={kmoney(h.trailing3MonthRevenue)} hint="Feeds the Monthly Split Statement" />
      </div>

      <div className="grid g3" style={{ marginBottom: 16 }}>
        <Card title="Lead funnel" sub="records → contracts" className="span2">
          {k.funnel.map((f: D) => (
            <div key={f.stage} className="funnel-row">
              <div className="small">{f.stage}</div>
              <div><div className="funnel-bar" style={{ width: `${Math.max(1, (f.n / maxFunnel) * 100)}%` }} /></div>
              <div className="num b mono">{f.n.toLocaleString()}</div>
            </div>
          ))}
        </Card>
        <Card title="Alerts" right={<Link href="/inbox" className="small muted">inbox →</Link>} bodyClass="card-b scroll" >
          <div className="stack">
            {data.alerts.length === 0 && <div className="muted small">No alerts.</div>}
            {data.alerts.map((a: D) => (
              <Link key={a.id} href={a.leadId ? `/leads/${a.leadId}` : '/sources'} className="stack" style={{ gap: 2, padding: '8px 10px', borderRadius: 10, background: a.level === 'hot' ? 'var(--hot-soft)' : a.level === 'error' ? 'var(--bad-soft)' : a.level === 'warning' ? 'var(--warm-soft)' : 'var(--panel-2)' }}>
                <div className="row between"><span className="b small">{a.level === 'hot' ? '🔥 ' : a.level === 'error' ? '⚠ ' : ''}{a.title}</span><span className="tiny muted">{ago(a.at)}</span></div>
                <div className="tiny muted" style={{ whiteSpace: 'pre-wrap' }}>{a.body.slice(0, 220)}</div>
              </Link>
            ))}
          </div>
        </Card>
      </div>

      <div className="grid g3" style={{ marginBottom: 16 }}>
        <Card title="Acquisitions pipeline" sub="hot sellers with booked calls" className="span2" bodyClass="">
          <table className="t">
            <thead><tr><th>Property</th><th>Seller</th><th>Lists</th><th>Qual</th><th>Call with Reed</th><th>Status</th></tr></thead>
            <tbody>
              {data.hot.length === 0 && <tr><td colSpan={6} className="muted">No hot sellers yet. Reply as a seller in the AI inbox.</td></tr>}
              {data.hot.map((l: D) => (
                <tr key={l.id} className="click" onClick={() => router.push(`/leads/${l.id}`)}>
                  <td><div className="b">{title(l.address)}</div><div className="tiny muted">{title(l.city)}, {l.state} · {l.channel === 'meta_ads' ? 'Meta ads (Reed)' : 'County list (Chase)'}</div></td>
                  <td className="small">{title(l.owner)}</td>
                  <td><div className="row wrap">{l.lists.length ? l.lists.map((t: string) => <ListBadge key={t} t={t} />) : <span className="tiny muted">inbound</span>}</div></td>
                  <td><div className="row"><Ring value={l.qualScore ?? 0} size={34} stroke={4} /><Badge v={l.qual} /></div></td>
                  <td className="small">{dt(l.appointment)}</td>
                  <td><Badge v={l.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
        <Card title="Work queue" sub={`${data.openTasks} open`} bodyClass="card-b scroll">
          <div className="stack">
            {data.tasks.map((t: D) => (
              <Link key={t.id} href={t.type === 'va_call' ? '/calls' : t.leadId?.startsWith('L-') ? `/leads/${t.leadId}` : t.type === 'records_request' ? '/sources' : '/leads'} className="row" style={{ alignItems: 'flex-start', padding: '6px 0', borderBottom: '1px dashed var(--line-2)' }}>
                <Badge cls={t.type === 'approve_offer' ? 'b-ok' : t.type.includes('5min') ? 'b-hot' : t.type === 'va_call' ? 'b-teal' : 'b-warm'}>{label(t.type).replace('5min', '5-min')}</Badge>
                <div style={{ flex: 1 }}><div className="small">{t.title}</div><div className="tiny muted">due {ago(t.due)}</div></div>
              </Link>
            ))}
          </div>
        </Card>
      </div>

      <div className="grid g4" style={{ marginBottom: 16 }}>
        <Card title={<span className="row"><Zap size={15} /> Speed to lead</span>} sub="Phase 1 checkpoint">
          {!ins.data ? <Loading h={80} /> : (
            <>
              <div className="row" style={{ gap: 14 }}>
                <Ring value={ins.data.speed.pct * 100} size={64} stroke={7} color={ins.data.speed.checkpointMet ? 'var(--ok)' : 'var(--warm)'} />
                <div>
                  <div className="b">{ins.data.speed.contactedWithin5m}/{ins.data.speed.metaLeads} Meta leads</div>
                  <div className="small muted">contacted within 5 min (target 90%)</div>
                  <div className="small" style={{ marginTop: 2 }}>AI first text: <b>{ins.data.speed.medianFirstTouchSec ?? '—'}s</b> median</div>
                </div>
              </div>
              {ins.data.speed.queuedForQuietHours > 0 && <div className="tiny muted" style={{ marginTop: 6 }}>{ins.data.speed.queuedForQuietHours} first text(s) held for quiet hours</div>}
            </>
          )}
        </Card>
        <Card title={<span className="row"><FlaskConical size={15} /> A/B test</span>} sub="email subject lines">
          {!ins.data ? <Loading h={80} /> : (
            <>
              {ins.data.ab.email.arms.map((a: D) => (
                <div key={a.id} style={{ marginBottom: 6 }}>
                  <div className="row between small"><span className="b">{a.id}{a.id === ins.data.ab.email.leader ? ' ★' : ''}</span><span className="mono">{a.replies}/{a.sent} · {pct(a.rate, 1)}</span></div>
                  <div className="bar"><span style={{ width: `${Math.min(100, a.rate * 300)}%` }} /></div>
                </div>
              ))}
              <div className="tiny muted">{ins.data.ab.email.verdict}</div>
            </>
          )}
        </Card>
        <Card title="Growth engines" sub="modules 9–13" className="span2">
          <div className="grid g2" style={{ gap: 8 }}>
            {[
              { href: '/field', icon: Car, t: 'Driving for dollars', d: 'Photo + address → pipeline' },
              { href: '/farming', icon: MapIcon, t: 'Geo farming', d: 'Farm ZIPs, mail drops, routes' },
              { href: '/ads', icon: Megaphone, t: 'Digital ads', d: 'Housing-rule checks, cost / appt' },
              { href: '/five', icon: ListChecks, t: '5-5-5 daily', d: 'Agents, buyers, warm leads' },
              { href: '/scout', icon: Compass, t: 'Market Scout', d: 'Top 20 markets, state filter' },
              { href: '/rollout', icon: Flag, t: 'State rollout', d: '4 waves, attorney sign-off' },
            ].map((g) => (
              <Link key={g.href} href={g.href} className="row" style={{ gap: 10, padding: '8px 10px', borderRadius: 10, border: '1px solid var(--line)', background: 'var(--panel-2)' }}>
                <span className="page-ico" style={{ width: 30, height: 30 }}><g.icon size={15} /></span>
                <span><span className="b small">{g.t}</span><span className="tiny muted" style={{ display: 'block' }}>{g.d}</span></span>
              </Link>
            ))}
          </div>
        </Card>
      </div>

      <div className="grid g3">
        <Card title={lastRun ? 'This run' : 'Latest pipeline run'} sub="module logs" right={<Link href="/sources" className="small muted">all runs →</Link>}>
          <div className="timeline">
            {runLogs.map((r: D) => (
              <div key={r.id} className={`tl-item ${r.failures ? 'bad' : r.outCount === 0 ? 'warn' : ''}`}>
                <div className="row between"><span className="b small">{r.module}</span><span className="mono tiny muted">{r.inCount} → {r.outCount}{r.cost ? ` · $${r.cost.toFixed(2)}` : ''}</span></div>
                {r.notes.slice(0, 3).map((n: string, i: number) => <div key={i} className="tiny muted">{n}</div>)}
              </div>
            ))}
          </div>
        </Card>
        <Card title="Channels" sub="this month" bodyClass="">
          <table className="t">
            <thead><tr><th>Channel</th><th className="num">Sent</th><th className="num">Reply</th><th className="num">Opt-out</th><th className="num">Spend</th></tr></thead>
            <tbody>
              {k.channels.map((c: D) => (
                <tr key={c.channel}><td className="b">{c.channel === 'call' ? 'VA calls' : label(c.channel).toUpperCase()}</td><td className="num mono">{c.sent}</td><td className="num mono">{pct(c.responseRate, 1)}</td><td className="num mono">{pct(c.optOutRate, 1)}</td><td className="num mono">{money(c.spend)}</td></tr>
              ))}
            </tbody>
          </table>
          <div className="card-b" style={{ paddingTop: 10 }}>
            <div className="tiny muted" style={{ marginBottom: 6 }}>Closed-deal revenue by month</div>
            <MiniBars data={rev} height={70} fmt={(n) => kmoney(n)} />
          </div>
        </Card>
        <Card title="Modules" right={<Link href="/settings" className="small muted">switches →</Link>}>
          <div className="grid" style={{ gridTemplateColumns: '1fr 1fr', gap: 6 }}>
            {data.modules.map((m: D) => (
              <div key={m.id} className="row small" style={{ padding: '4px 0' }}>
                <span className="dot" style={{ background: m.enabled ? 'var(--ok)' : '#c9c6bf' }} />
                <span className="mono tiny muted">{m.id}</span>
                <span style={{ color: m.enabled ? 'var(--ink)' : 'var(--muted)' }}>{m.name}</span>
              </div>
            ))}
          </div>
          <div className="divider" />
          <div className="tiny muted" style={{ marginBottom: 6 }}>Source registry</div>
          <div className="row wrap">
            {data.registry.map((r: D) => <span key={r.id} title={`${r.id}: ${r.statusNote ?? ''}`} className="dot" style={{ width: 12, height: 12, borderRadius: 3, background: r.status === 'green' ? 'var(--ok)' : r.status === 'yellow' ? 'var(--warm)' : 'var(--bad)' }} />)}
          </div>
        </Card>
      </div>
    </>
  );
}
