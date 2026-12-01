'use client';

import { Flag } from 'lucide-react';
import { Badge, Loading, PageHead, post, toast, Toggle, useApi } from '@/components/ui';

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function Rollout() {
  const { data, reload } = useApi<any>('/api/rollout');
  if (!data) return <Loading h={500} />;
  async function sign(code: string, signed: boolean) {
    await post(`/api/rollout/${code}`, { signed });
    toast(`${code}: attorney sign-off ${signed ? 'recorded' : 'removed'}`);
    reload();
  }
  return (
    <>
      <PageHead
        icon={<Flag size={20} />}
        title="State rollout"
        sub="Not all 20 states at once. Each wave reuses what the last one built. A state goes live only when its registry rows are filled, its pulls have run clean for 14 days, and the attorney has signed off on its legal flags."
        right={<div className="row"><Badge cls="b-ok">{data.live} live</Badge><Badge cls="b-warm">{data.building} building</Badge></div>}
      />
      <div className="grid g4" style={{ alignItems: 'start' }}>
        {data.waves.map((w: any) => (
          <div key={w.wave} className="wave-col">
            <div className="row between"><b>Wave {w.wave}</b><span className="small muted">{w.timing}</span></div>
            {w.states.map((s: any) => (
              <div key={s.code} className="state-card">
                <div className="row between">
                  <b className="small">{s.name}</b>
                  <Badge cls={s.status === 'live' ? 'b-ok' : s.status === 'building' ? 'b-warm' : 'b-grey'}>{s.status.replace('_', ' ')}</Badge>
                </div>
                <div className="tiny muted">{s.foreclosure.replace('_', '-')} · market filter: {s.marketStatus}</div>
                <div style={{ marginTop: 6 }}>
                  {s.checks.map((c: any) => (
                    <div key={c.label} className="row" style={{ gap: 6, alignItems: 'flex-start', padding: '2px 0' }}>
                      <span className={c.ok ? 'pass' : 'fail'} style={{ fontSize: 12 }}>{c.ok ? '✓' : '○'}</span>
                      <span className="tiny" title={c.detail}>{c.label.split(' (')[0]}<span className="muted"> · {c.detail.length > 60 ? c.detail.slice(0, 60) + '…' : c.detail}</span></span>
                    </div>
                  ))}
                </div>
                <div className="row between" style={{ marginTop: 6 }}><span className="tiny muted">Attorney sign-off</span><Toggle on={s.signed} onChange={(v) => sign(s.code, v)} /></div>
              </div>
            ))}
          </div>
        ))}
      </div>
    </>
  );
}
