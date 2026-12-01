'use client';

import {
  Car, Clapperboard, Compass, DatabaseZap, FileText, Flag, Handshake, LayoutDashboard, ListChecks, LogOut, Map, Megaphone, MessagesSquare,
  PhoneCall, PlayCircle, Rows3, ShieldCheck, SlidersHorizontal, TrendingUp, Workflow, type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { openTour } from './Tour';

type Item = { href: string; icon: LucideIcon; label: string; pill?: 'hot' | 'calls' | 'offers' };
const NAV: { sec: string; items: Item[] }[] = [
  {
    sec: 'Operate',
    items: [
      { href: '/', icon: LayoutDashboard, label: 'Command center' },
      { href: '/leads', icon: Rows3, label: 'Leads' },
      { href: '/inbox', icon: MessagesSquare, label: 'AI seller inbox', pill: 'hot' },
      { href: '/calls', icon: PhoneCall, label: 'VA call queue', pill: 'calls' },
      { href: '/field', icon: Car, label: 'Driving for dollars' },
    ],
  },
  {
    sec: 'Grow',
    items: [
      { href: '/farming', icon: Map, label: 'Geo farming' },
      { href: '/ads', icon: Megaphone, label: 'Digital ads' },
      { href: '/five', icon: ListChecks, label: '5-5-5 daily' },
      { href: '/scout', icon: Compass, label: 'Market Scout' },
    ],
  },
  {
    sec: 'Deals',
    items: [
      { href: '/deals', icon: Handshake, label: 'Offers & dispositions', pill: 'offers' },
      { href: '/statement', icon: FileText, label: 'Split statement' },
    ],
  },
  {
    sec: 'Guardrails',
    items: [
      { href: '/sources', icon: DatabaseZap, label: 'County data pipeline' },
      { href: '/compliance', icon: ShieldCheck, label: 'Compliance gate' },
      { href: '/markets', icon: TrendingUp, label: 'Market tracker' },
      { href: '/rollout', icon: Flag, label: 'State rollout' },
    ],
  },
  {
    sec: 'System',
    items: [
      { href: '/settings', icon: SlidersHorizontal, label: 'Modules & tuning' },
      { href: '/system', icon: Workflow, label: 'How it works' },
      { href: '/demo', icon: Clapperboard, label: 'Demo video' },
    ],
  },
];

type Pills = { hot?: number; offers?: number; calls?: number; gate?: boolean };

export function Sidebar() {
  const path = usePathname();
  const [p, setP] = useState<Pills>({});
  useEffect(() => {
    if (path === '/login') return;
    fetch('/api/dashboard')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setP({ hot: d.kpis?.headline?.hotLeads, offers: d.tasks?.filter((t: { type: string }) => t.type === 'approve_offer').length, calls: d.callQueue, gate: d.gate }))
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
        {NAV.map((g) => (
          <div key={g.sec} className="nav-group">
            <div className="nav-sec">{g.sec}</div>
            {g.items.map((n) => {
              const Icon = n.icon;
              const active = n.href === '/' ? path === '/' : path.startsWith(n.href);
              const pill = n.pill ? p[n.pill] : undefined;
              return (
                <Link key={n.href} href={n.href} className={active ? 'active' : ''}>
                  <Icon size={16} strokeWidth={1.9} className="ico" />
                  {n.label}
                  {!!pill && <span className={`pill ${n.pill === 'calls' ? 'pill-teal' : ''}`}>{pill}{n.pill === 'hot' ? ' hot' : ''}</span>}
                </Link>
              );
            })}
          </div>
        ))}
      </nav>
      <div className="side-foot">
        <button className="side-btn" onClick={openTour}><PlayCircle size={14} /> Guided tour</button>
        <Link href="/demo" className="side-btn" style={{ marginTop: 6, textDecoration: 'none' }}><Clapperboard size={14} /> Watch the demo (6:45)</Link>
        <div style={{ marginTop: 8 }}>Pilot: <b>FL · Duval, Hillsborough, Orange</b></div>
        <div>Live feed: <b>Chicago open data</b></div>
        {p.gate && <button className="side-link" onClick={signOut}><LogOut size={11} /> Sign out</button>}
      </div>
    </aside>
  );
}
