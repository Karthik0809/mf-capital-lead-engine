'use client';

import { AlertTriangle, CheckCircle2, Megaphone, Sparkles, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Badge, Card, Loading, money, PageHead, post, toast, useApi } from '@/components/ui';

/* eslint-disable @typescript-eslint/no-explicit-any */
const START = {
  platform: 'meta', name: 'Meta · Tired landlord · Orlando', market: 'Orlando', specialAdCategory: 'HOUSING', radius: true, miles: 20, zips: '32805, 32808',
  ageMin: 18, ageMax: 65, genders: 'all', customerList: true, lookalike: false,
  headline: 'Tired of being a landlord in Orlando?', primary: 'BrightPath Home Buyers buys rentals as-is, tenants in place. Get a fair cash offer and close on your timeline.', dailyBudget: 25,
};

function toCampaign(f: typeof START) {
  return {
    platform: f.platform, name: f.name, market: f.market, specialAdCategory: f.platform === 'meta' ? (f.specialAdCategory || null) : null,
    geo: f.radius ? { type: 'radius', miles: Number(f.miles), center: `${f.market}, FL` } : { type: 'zips', zips: f.zips.split(/[,\s]+/).filter(Boolean) },
    ageMin: Number(f.ageMin), ageMax: Number(f.ageMax), genders: f.genders,
    audiences: [...(f.customerList ? ['customer list: county list owners'] : []), ...(f.lookalike ? ['lookalike: past sellers'] : [])],
    headline: f.headline, primary: f.primary, dailyBudget: Number(f.dailyBudget),
  };
}

export default function Ads() {
  const { data, reload } = useApi<any>('/api/ads');
  const [f, setF] = useState(START);
  const [issues, setIssues] = useState<any[]>([]);
  const [drafts, setDrafts] = useState<any[]>([]);
  const set = (k: string, v: any) => setF((x) => ({ ...x, [k]: v }));

  useEffect(() => {
    const t = setTimeout(() => post<any[]>('/api/ads/check', toCampaign(f)).then(setIssues).catch(() => {}), 250);
    return () => clearTimeout(t);
  }, [f]);

  const blocked = issues.some((i) => i.severity === 'block');
  async function launch() {
    const c = await post<any>('/api/ads', { ...toCampaign(f), launch: true });
    toast(c.status === 'active' ? `Launched "${c.name}"` : `Rejected: ${c.issues.filter((i: any) => i.severity === 'block').map((i: any) => i.rule).join(', ')}`);
    reload();
  }
  async function getDrafts() {
    const r = await fetch(`/api/ads/drafts?city=${encodeURIComponent(f.market)}`).then((x) => x.json());
    setDrafts(r);
  }
  if (!data) return <Loading h={500} />;

  return (
    <>
      <PageHead
        icon={<Megaphone size={20} />}
        title="Digital ads"
        sub="Module 10. Meta (through REI Transfer, Reed as Source Partner) and Google. Every ad is checked against housing-ad rules before it can run, and campaigns are judged on cost per qualified appointment, not cost per lead. Lead-form sellers go straight to the AI agent."
      />
      <div className="kpi-strip" style={{ marginBottom: 16 }}>
        <div className="mini"><div className="k">Ad spend to date</div><div className="v">{money(data.totals.spend)}</div></div>
        <div className="mini"><div className="k">Form leads</div><div className="v">{data.totals.leads}</div></div>
        <div className="mini"><div className="k">Qualified appointments</div><div className="v">{data.totals.appts}</div></div>
        <div className="mini"><div className="k">Cost / qualified appt</div><div className="v" style={{ color: 'var(--accent)' }}>{data.totals.appts ? money(data.totals.spend / data.totals.appts) : '—'}</div></div>
        <div className="mini"><div className="k">Retargeting list</div><div className="v">{data.retargetAudience}</div><div className="tiny muted">list owners with a valid email</div></div>
      </div>

      <Card title="Campaigns" sub="sorted by cost per qualified appointment · delivery is simulated, leads are real" bodyClass="" className="">
        <table className="t">
          <thead><tr><th>Campaign</th><th>Targeting</th><th className="num">Spend</th><th className="num">Clicks</th><th className="num">Leads</th><th className="num">Appts</th><th className="num">Cost / lead</th><th className="num">Cost / appt</th><th>Rules</th><th>Status</th></tr></thead>
          <tbody>{data.rows.map((c: any) => (
            <tr key={c.id}>
              <td><div className="b small">{c.name}</div><div className="tiny muted">{c.platform === 'meta' ? 'Meta' : 'Google'} · Source Partner {c.sourcePartner}{c.liveLeads ? ` · ${c.liveLeads} live lead(s) in the AI inbox` : ''}</div></td>
              <td className="tiny">{c.geo.type === 'radius' ? `${c.geo.miles} mi around ${c.geo.center}` : `ZIPs ${c.geo.zips.join(', ')}`}<br />{c.specialAdCategory === 'HOUSING' ? 'Special Ad Category: Housing' : c.platform === 'google' ? 'Google housing policy' : 'no special category'}</td>
              <td className="num mono">{money(c.spend)}</td><td className="num mono">{c.clicks.toLocaleString()}</td><td className="num mono">{c.formLeads}</td><td className="num mono b">{c.appts}</td>
              <td className="num mono">{c.cpl == null ? '—' : money(c.cpl)}</td><td className="num mono b" style={{ color: 'var(--accent)' }}>{c.costPerAppt == null ? '—' : money(c.costPerAppt)}</td>
              <td>{c.issues.filter((i: any) => i.severity === 'block').length ? <Badge cls="b-bad">{c.issues.length} issue(s)</Badge> : <Badge cls="b-ok">compliant</Badge>}</td>
              <td><Badge v={c.status === 'active' ? 'ok' : c.status === 'rejected' ? 'failed' : undefined} cls={c.status === 'paused' || c.status === 'draft' ? 'b-grey' : undefined}>{c.status}</Badge></td>
            </tr>
          ))}</tbody>
        </table>
      </Card>

      <div className="grid g3" style={{ marginTop: 16 }}>
        <Card title="Ad builder" sub="rules are checked as you type" className="span2">
          <div className="grid g3" style={{ gap: 10 }}>
            <div className="field"><label>Platform</label><select className="select" value={f.platform} onChange={(e) => set('platform', e.target.value)}><option value="meta">Meta (Facebook / Instagram)</option><option value="google">Google Ads</option></select></div>
            <div className="field"><label>Market</label><select className="select" value={f.market} onChange={(e) => set('market', e.target.value)}>{['Jacksonville', 'Tampa', 'Orlando'].map((m) => <option key={m}>{m}</option>)}</select></div>
            <div className="field"><label>Daily budget ($)</label><input className="input mono" value={f.dailyBudget} onChange={(e) => set('dailyBudget', e.target.value)} /></div>
            {f.platform === 'meta' && <div className="field"><label>Special ad category</label><select className="select" value={f.specialAdCategory} onChange={(e) => set('specialAdCategory', e.target.value)}><option value="HOUSING">Housing</option><option value="">None</option></select></div>}
            <div className="field"><label>Location</label><select className="select" value={f.radius ? 'radius' : 'zips'} onChange={(e) => set('radius', e.target.value === 'radius')}><option value="radius">Radius around city</option><option value="zips">Specific ZIP codes</option></select></div>
            {f.radius ? <div className="field"><label>Radius (miles)</label><input className="input mono" value={f.miles} onChange={(e) => set('miles', e.target.value)} /></div> : <div className="field"><label>ZIP codes</label><input className="input mono" value={f.zips} onChange={(e) => set('zips', e.target.value)} /></div>}
            <div className="field"><label>Age</label><div className="row"><input className="input mono" value={f.ageMin} onChange={(e) => set('ageMin', e.target.value)} /><span>–</span><input className="input mono" value={f.ageMax} onChange={(e) => set('ageMax', e.target.value)} /></div></div>
            <div className="field"><label>Gender</label><select className="select" value={f.genders} onChange={(e) => set('genders', e.target.value)}><option value="all">All</option><option value="male">Men</option><option value="female">Women</option></select></div>
            <div className="field"><label>Audiences</label><label className="check"><input type="checkbox" checked={f.customerList} onChange={(e) => set('customerList', e.target.checked)} /> Retarget list owners</label><label className="check"><input type="checkbox" checked={f.lookalike} onChange={(e) => set('lookalike', e.target.checked)} /> Lookalike of past sellers</label></div>
          </div>
          <div className="field" style={{ marginTop: 10 }}><label>Headline</label><input className="input" value={f.headline} onChange={(e) => set('headline', e.target.value)} /></div>
          <div className="field" style={{ marginTop: 8 }}><label>Primary text</label><textarea className="textarea" rows={2} value={f.primary} onChange={(e) => set('primary', e.target.value)} /></div>
          <div className="row" style={{ marginTop: 10 }}>
            <button className="btn" onClick={getDrafts}><Sparkles size={14} /> Draft 3 variants</button>
            <span style={{ flex: 1 }} />
            <button className="btn teal" disabled={blocked} onClick={launch}>{blocked ? 'Fix the blocking issues to launch' : 'Launch campaign'}</button>
          </div>
          {drafts.length > 0 && (
            <div className="grid g3" style={{ marginTop: 12 }}>
              {drafts.map((d, i) => (
                <div key={i} className="ad-preview" style={{ cursor: 'pointer' }} onClick={() => { set('headline', d.headline); set('primary', d.primary); }}>
                  <div style={{ padding: 10 }}><div className="b small">{d.headline}</div><div className="tiny muted" style={{ marginTop: 4 }}>{d.primary}</div></div>
                  <div style={{ padding: '0 10px 10px' }}>{d.issues.filter((x: any) => x.severity === 'block').length ? <Badge cls="b-bad">needs edits</Badge> : <Badge cls="b-ok">passes rules · click to use</Badge>}</div>
                </div>
              ))}
            </div>
          )}
        </Card>
        <Card title="Preview & rule check">
          <div className="ad-preview">
            <div style={{ padding: '10px 12px' }} className="row"><div className="brand-mark" style={{ width: 28, height: 28, fontSize: 11 }}>BP</div><div><div className="small b">BrightPath Home Buyers</div><div className="tiny muted">Sponsored</div></div></div>
            <div style={{ padding: '0 12px 10px' }} className="small">{f.primary}</div>
            <div className="img">{f.headline}</div>
            <div className="row between" style={{ padding: '8px 12px' }}><span className="tiny muted">{f.market.toUpperCase()} · CASH OFFER</span><span className="btn sm">Get offer</span></div>
          </div>
          <div style={{ marginTop: 10 }}>
            {issues.length === 0 && <div className="issue ok"><CheckCircle2 size={15} /> Passes every housing-ad rule</div>}
            {issues.map((i) => (
              <div key={i.rule} className={`issue ${i.severity}`}>{i.severity === 'block' ? <XCircle size={15} /> : <AlertTriangle size={15} />}<div><b>{i.rule}.</b> {i.detail}</div></div>
            ))}
          </div>
          <div className="tiny muted" style={{ marginTop: 10 }}>Try it: switch Location to ZIP codes, set age to 35–55, tick Lookalike, or write &ldquo;perfect for families&rdquo; in the headline.</div>
        </Card>
      </div>
    </>
  );
}
