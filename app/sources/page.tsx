'use client';

import { useState } from 'react';
import { ago, Badge, Card, label, ListBadge, Loading, PageHead, post, Stat, toast, useApi } from '@/components/ui';

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function Sources() {
  const { data, reload } = useApi<any>('/api/sources');
  const [running, setRunning] = useState(false);
  if (!data) return <Loading h={400} />;
  const mm = data.matchMethods as Record<string, number>;
  const matched = (mm.parcel_id ?? 0) + (mm.address_key ?? 0) + (mm.fuzzy ?? 0);
  const fl = data.totalRaw - (mm.no_tax_roll ?? 0);

  async function run(live: boolean) {
    setRunning(true);
    try {
      const r = await post<any>('/api/pipeline/run', { includeLive: live });
      toast(`${r.newRaw} new records pulled · ${r.leadsTouched} leads touched`);
      reload();
    } finally {
      setRunning(false);
    }
  }
  async function patch(id: string, body: any, msg: string) {
    await post(`/api/sources/${id}`, body);
    toast(msg);
    reload();
  }

  return (
    <>
      <PageHead
        title="County data pipeline"
        sub="Modules 1–4. No pipeline runs against a source without a registry row, and a row whose site terms haven't been checked is refused. Request-only offices go yellow until the file arrives. Re-running a day is idempotent."
        right={<><button className="btn" disabled={running} onClick={() => run(false)}>Run Florida pulls</button><button className="btn teal" disabled={running} onClick={() => run(true)}>{running ? <span className="pulse">Pulling…</span> : '⇣ Pull incl. live Chicago API'}</button></>}
      />
      <div className="grid g4" style={{ marginBottom: 16 }}>
        <Stat lbl="Raw records stored" val={data.totalRaw.toLocaleString()} hint="Raw copy kept with source + date" />
        <Stat lbl="FL owner match rate" val={fl ? `${Math.round((matched / fl) * 100)}%` : '—'} hint="Phase 2 checkpoint: 70%+" />
        <Stat lbl="Match methods" val={<span style={{ fontSize: 15 }}>parcel {mm.parcel_id ?? 0} · address {mm.address_key ?? 0} · fuzzy {mm.fuzzy ?? 0}</span>} hint={`unmatched → VA ${mm.unmatched ?? 0} · non-SFR dropped ${mm.dropped ?? 0}`} />
        <Stat lbl="Live (Chicago) records" val={mm.no_tax_roll ?? 0} hint="No IL tax roll yet → enrichment queue; IL on legal hold" />
      </div>

      <Card title="Source registry" sub="one row per county per list type" bodyClass="" className="">
        <table className="t">
          <thead><tr><th></th><th>Source</th><th>List</th><th>Office</th><th>Method</th><th>Freq</th><th>Terms checked</th><th className="num">Records</th><th>Last success</th><th>Status</th><th></th></tr></thead>
          <tbody>
            {data.registry.map((r: any) => (
              <tr key={r.id}>
                <td><span className="dot" style={{ width: 10, height: 10, background: r.status === 'green' ? 'var(--ok)' : r.status === 'yellow' ? 'var(--warm)' : 'var(--bad)' }} /></td>
                <td><div className="b small">{r.county}, {r.state}</div><div className="mono tiny muted">{r.id}</div></td>
                <td><ListBadge t={r.listType} /></td>
                <td className="small" style={{ minWidth: 220 }}>{r.office}<div className="tiny muted">{r.reportType}</div></td>
                <td><Badge cls={r.retrievalMethod === 'api' ? 'b-teal' : r.retrievalMethod === 'records_request' ? 'b-warm' : 'b-grey'}>{label(r.retrievalMethod)}</Badge></td>
                <td className="small">{r.frequency}</td>
                <td className="small">{r.termsChecked ?? <span style={{ color: 'var(--bad)' }} className="b">not checked</span>}</td>
                <td className="num mono">{r.records}</td>
                <td className="tiny muted">{ago(r.lastSuccess)}</td>
                <td className="tiny" style={{ maxWidth: 230 }}>{r.statusNote}</td>
                <td>
                  {!r.termsChecked && <button className="btn sm" onClick={() => patch(r.id, { termsChecked: new Date().toISOString().slice(0, 10) }, 'Terms confirmed: source will be pulled on the next run')}>Confirm terms</button>}
                  {r.requestOnly && <button className="btn sm" onClick={() => patch(r.id, { fileArrived: true }, 'Records file received: switched to bulk download')}>File arrived</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <div className="grid g2" style={{ marginTop: 16 }}>
        <Card title="Run log" sub="every run, record count, failure and cost" bodyClass="card-b scroll">
          <table className="t">
            <thead><tr><th>Module</th><th>Trigger</th><th className="num">In → out</th><th className="num">Cost</th><th>When</th></tr></thead>
            <tbody>{data.runs.map((r: any) => (
              <tr key={r.id} title={r.notes.join('\n')}><td className="small b">{r.module}{r.failures > 0 && <Badge cls="b-bad">{r.failures} failed</Badge>}<div className="tiny muted" style={{ fontWeight: 400 }}>{r.notes[0]?.slice(0, 120)}</div></td><td className="tiny muted">{r.trigger}</td><td className="num mono">{r.inCount} → {r.outCount}</td><td className="num mono">{r.cost ? `$${r.cost.toFixed(2)}` : ''}</td><td className="tiny muted">{ago(r.startedAt)}</td></tr>
            ))}</tbody>
          </table>
        </Card>
        <Card title="Latest raw records" sub="exactly as the county published them" bodyClass="card-b scroll">
          <table className="t">
            <thead><tr><th>List</th><th>Raw address</th><th>Raw owner</th><th>Match</th></tr></thead>
            <tbody>{data.sample.map((r: any) => (
              <tr key={r.id}><td><ListBadge t={r.listType} /><div className="tiny muted mono">{r.county}</div></td><td className="small">{r.rawAddress}{r.violationType && <div className="tiny muted">{r.violationType}</div>}</td><td className="small">{r.rawOwner || '—'}</td><td><Badge cls={!r.matchMethod ? 'b-grey' : r.matchMethod.startsWith('dropped') ? 'b-grey' : r.matchMethod === 'unmatched' ? 'b-warm' : r.matchMethod === 'no_tax_roll' ? 'b-violet' : 'b-ok'}>{label(r.matchMethod ?? 'pending')}</Badge></td></tr>
            ))}</tbody>
          </table>
        </Card>
      </div>
    </>
  );
}
