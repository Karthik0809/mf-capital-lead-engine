'use client';

import { Clapperboard } from 'lucide-react';
import Link from 'next/link';
import { useRef } from 'react';
import { Card, PageHead } from '@/components/ui';

// Start times match the rendered video exactly (computed from its scene timeline).
const CHAPTERS: { t: string; label: string; href?: string }[] = [
  { t: '0:00', label: 'Intro: what the system does', href: '/system' },
  { t: '0:17', label: 'System flow: the daily pipeline and the gate', href: '/system' },
  { t: '0:35', label: 'Architecture: 4 agents, 1 shared database', href: '/system' },
  { t: '0:58', label: 'Command center: run the morning pipeline', href: '/' },
  { t: '1:13', label: 'County data pipeline and source registry', href: '/sources' },
  { t: '1:28', label: 'Lead detail: matching, stacking, score breakdown', href: '/leads' },
  { t: '1:39', label: 'Compliance gate: rule tester', href: '/compliance' },
  { t: '1:51', label: 'AI seller inbox: qualification, booking, STOP', href: '/inbox' },
  { t: '2:11', label: 'Offers & dispositions: MAO, approval, buyers', href: '/deals' },
  { t: '2:24', label: 'VA call queue', href: '/calls' },
  { t: '2:33', label: 'Keeping leads current: re-checks and 90-day re-work', href: '/settings' },
  { t: '2:46', label: 'Driving for dollars', href: '/field' },
  { t: '2:56', label: 'Geo farming', href: '/farming' },
  { t: '3:07', label: 'Digital ads with housing-ad rules', href: '/ads' },
  { t: '3:21', label: '5-5-5 daily', href: '/five' },
  { t: '3:31', label: 'Market Scout', href: '/scout' },
  { t: '3:40', label: 'Split statement', href: '/statement' },
  { t: '3:48', label: 'Insights: speed to lead and A/B tests', href: '/' },
  { t: '4:01', label: 'Technical decision: matching messy county records' },
  { t: '4:29', label: 'Technical decision: a gate that fails closed' },
  { t: '4:52', label: 'Technical decision: where AI is used, and where it is not' },
  { t: '5:18', label: 'Technical decision: the data layer' },
  { t: '5:41', label: 'Technical decision: verification and tests' },
  { t: '6:05', label: 'How it was built with AI' },
];

const secs = (t: string) => t.split(':').reduce((a, n) => a * 60 + Number(n), 0);

export default function DemoPage() {
  const video = useRef<HTMLVideoElement>(null);
  function jump(t: string) {
    const v = video.current;
    if (!v) return;
    v.currentTime = secs(t);
    v.play().catch(() => {});
    v.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  return (
    <>
      <PageHead
        icon={<Clapperboard size={19} />}
        title="Demo video"
        sub="A 6:45 walkthrough of the whole system, narrated by an AI voice with captions burned in. Everything shown is this live app: jump to a chapter, then open that page to try it yourself."
      />
      <Card>
        <video
          ref={video}
          controls
          preload="metadata"
          playsInline
          poster="/demo-poster.jpg"
          style={{ width: '100%', display: 'block', borderRadius: 10, background: '#000', marginTop: 12 }}
        >
          <source src="/demo.mp4" type="video/mp4" />
        </video>
      </Card>
      <div style={{ height: 16 }} />
      <Card title="Chapters" sub="click a time to jump there">
        <div style={{ display: 'grid', gap: 2 }}>
          {CHAPTERS.map((c) => (
            <div key={c.t} style={{ display: 'flex', gap: 12, alignItems: 'center', padding: '4px 0', borderBottom: '1px solid var(--line)' }}>
              <button className="btn sm" style={{ fontFamily: 'monospace', minWidth: 54 }} onClick={() => jump(c.t)}>{c.t}</button>
              <span style={{ flex: 1 }}>{c.label}</span>
              {c.href && <Link href={c.href} className="btn sm">Try it →</Link>}
            </div>
          ))}
        </div>
      </Card>
    </>
  );
}
