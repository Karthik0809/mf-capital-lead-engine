'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';

const NAV = [
  { sec: 'Operate' },
  { href: '/', ico: '◎', label: 'Command center' },
  { href: '/leads', ico: '▤', label: 'Leads' },
  { href: '/inbox', ico: '✉', label: 'AI seller inbox', pill: 'conv' },
  { href: '/deals', ico: '◆', label: 'Offers & dispositions', pill: 'offers' },
  { sec: 'Data & guardrails' },
  { href: '/sources', ico: '⇣', label: 'County data pipeline' },
  { href: '/compliance', ico: '⛨', label: 'Compliance gate' },
  { href: '/markets', ico: '↗', label: 'Market tracker' },
  { sec: 'System' },
  { href: '/settings', ico: '⚙', label: 'Modules & tuning' },
  { href: '/system', ico: '⌬', label: 'How it works' },
] as const;

export function Sidebar() {
  const path = usePathname();
  const [info, setInfo] = useState<{ storage?: string; claude?: boolean; hot?: number; offers?: number }>({});
  useEffect(() => {
    fetch('/api/dashboard').then((r) => r.json()).then((d) => setInfo({ storage: d.storage, claude: d.claude, hot: d.kpis?.headline?.hotLeads, offers: d.tasks?.filter((t: { type: string }) => t.type === 'approve_offer').length })).catch(() => {});
  }, [path]);
  return (
    <aside className="side">
      <div className="brand">
        <div className="brand-mark">BP</div>
        <div>
          <div className="brand-title">BrightPath Lead Engine</div>
          <div className="brand-sub">MF Capital Ventures</div>
        </div>
      </div>
      <nav className="nav">
        {NAV.map((n, i) =>
          'sec' in n ? (
            <div key={i} className="nav-sec">{n.sec}</div>
          ) : (
            <Link key={n.href} href={n.href} className={(n.href === '/' ? path === '/' : path.startsWith(n.href)) ? 'active' : ''}>
              <span className="ico">{n.ico}</span>
              {n.label}
              {'pill' in n && n.pill === 'conv' && !!info.hot && <span className="pill">{info.hot} hot</span>}
              {'pill' in n && n.pill === 'offers' && !!info.offers && <span className="pill">{info.offers}</span>}
            </Link>
          )
        )}
      </nav>
      <div className="side-foot">
        <div>Pilot: <b>FL · Duval, Hillsborough, Orange</b></div>
        <div>Live feed: <b>Chicago open data</b></div>
        <div>Store: <b>{info.storage ?? '…'}</b> · Extractor: <b>{info.claude ? 'Claude' : 'rules'}</b></div>
      </div>
    </aside>
  );
}
