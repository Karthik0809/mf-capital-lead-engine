'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { openTour } from './Tour';

const NAV = [
  { sec: 'Operate' },
  { href: '/', ico: '◎', label: 'Command center' },
  { href: '/leads', ico: '▤', label: 'Leads' },
  { href: '/inbox', ico: '✉', label: 'AI seller inbox', pill: 'hot' },
  { href: '/calls', ico: '☎', label: 'VA call queue', pill: 'calls' },
  { href: '/deals', ico: '◆', label: 'Offers & dispositions', pill: 'offers' },
  { sec: 'Data & guardrails' },
  { href: '/sources', ico: '⇣', label: 'County data pipeline' },
  { href: '/compliance', ico: '⛨', label: 'Compliance gate' },
  { href: '/markets', ico: '↗', label: 'Market tracker' },
  { sec: 'System' },
  { href: '/settings', ico: '⚙', label: 'Modules & tuning' },
  { href: '/system', ico: '⌬', label: 'How it works' },
] as const;

type Pills = { hot?: number; offers?: number; calls?: number };

export function Sidebar() {
  const path = usePathname();
  const [p, setP] = useState<Pills>({});
  useEffect(() => {
    if (path === '/login') return;
    fetch('/api/dashboard')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setP({ hot: d.kpis?.headline?.hotLeads, offers: d.tasks?.filter((t: { type: string }) => t.type === 'approve_offer').length, calls: d.callQueue }))
      .catch(() => {});
  }, [path]);
  if (path === '/login') return null;
  async function signOut() {
    await fetch('/api/login', { method: 'DELETE' });
    location.href = '/login';
  }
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
              {'pill' in n && !!p[n.pill as keyof Pills] && <span className={`pill ${n.pill === 'calls' ? 'pill-teal' : ''}`}>{p[n.pill as keyof Pills]}{n.pill === 'hot' ? ' hot' : ''}</span>}
            </Link>
          )
        )}
      </nav>
      <div className="side-foot">
        <button className="side-btn" onClick={openTour}>▶ Guided tour</button>
        <div style={{ marginTop: 8 }}>Pilot: <b>FL · Duval, Hillsborough, Orange</b></div>
        <div>Live feed: <b>Chicago open data</b></div>
        <button className="side-link" onClick={signOut}>Sign out</button>
      </div>
    </aside>
  );
}
