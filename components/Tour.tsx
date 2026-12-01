'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';

const STEPS = [
  {
    path: '/',
    title: 'The 30-second picture',
    body: 'This is MF Capital Ventures’ lead engine. The headline number is cost per qualified seller appointment, not cost per lead. The funnel shows county records narrowing down to signed contracts.',
    try: 'Click “Run morning pipeline”. It runs the 6:00 → 8:00 AM jobs, and the log under “This run” shows what each module did.',
  },
  {
    path: '/sources',
    title: 'Where the leads come from',
    body: 'Each county source needs a registry row before anything is pulled. One Orange County source is refused because nobody confirmed its site terms, and one Hillsborough office is yellow because it only releases files on request. The Chicago rows are real, pulled live from the city’s open data.',
    try: 'Click “Confirm terms” on the red row, then pull again.',
  },
  {
    path: '/compliance',
    title: 'Nothing goes out without passing the gate',
    body: 'Every text, call, email and mailer is checked first: consent, Do Not Call lists, the recipient’s local quiet hours, Florida’s 3-calls-a-day limit, Washington’s texting ban, the Illinois licensing hold. Every decision is logged.',
    try: 'Click the presets: a cold text, a Seattle number, an 8:15 PM call.',
  },
  {
    path: '/inbox',
    title: 'The AI qualifies sellers',
    body: 'You play the seller. The agent asks one question at a time and scores the answers. HOT means a clear reason to sell AND a timeline of 60 days or less. HOT sellers get a call booked on Reed’s calendar, and the offer math runs automatically.',
    try: 'Click “New inbound Meta lead”, then reply with the quick-reply buttons. Also try STOP, or “I’m calling my lawyer”.',
  },
  {
    path: '/calls',
    title: 'People make the cold calls',
    body: 'The VA works this queue, with stacked leads first. Each dial is re-checked at the moment of the call. Outcomes move the lead forward: retry tomorrow, call back later, hand to qualification, or remove from every channel.',
    try: 'Open a script, then log “Left voicemail” or “Interested”.',
  },
  {
    path: '/field',
    title: 'Driving for dollars',
    body: 'Spot a run-down or vacant house, snap a photo, and it goes straight into the pipeline: matched to its parcel, stacked with any county lists, scored, skip traced and checked by the gate, step by step.',
    try: 'Pick a house "on today’s route", tick what you see, and add it.',
  },
  {
    path: '/farming',
    title: 'Geo farming',
    body: 'Farm ZIPs are picked from lead scores, stacking and the Redfin metro rank. Each farm gets monthly mail, door hangers and a driving route. ZIP targeting runs through mail, never Meta ads.',
    try: 'Click a ZIP on the map, then schedule its mail drop.',
  },
  {
    path: '/ads',
    title: 'Ads that follow housing rules',
    body: 'Campaigns are ranked by cost per qualified appointment. The ad builder blocks anything Meta or Fair Housing rules forbid: ZIP targeting, age or gender targeting, lookalikes, or wording about who should live there.',
    try: 'Switch Location to ZIP codes, or type “perfect for families”, and watch the checker.',
  },
  {
    path: '/five',
    title: 'The 5-5-5 habit',
    body: 'Every day: 5 distressed MLS listings with a drafted offer, 5 agents, 5 cash buyers and 5 past or warm leads, with scripts. Progress and the streak are tracked.',
    try: 'Approve an MLS offer and tick off a few contacts.',
  },
  {
    path: '/scout',
    title: 'Where to expand next',
    body: 'The Market Scout ranks metros in all 20 states on population growth, price, investor activity, liquidity, distress supply and regulation, then applies the state compliance filter. The rollout board decides when a state can go live.',
    try: 'Look at the emerging markets, then open State rollout.',
  },
  {
    path: '/deals',
    title: 'Reed approves every offer',
    body: 'Offer prep shows the after-repair value from nearby sales, repairs priced from what the seller said, and the maximum offer (ARV × 70% − repairs − fee), plus a novation option. Approving matches the deal to cash buyers and drafts a deal sheet that markets the contract, not the house.',
    try: 'Approve the pending offer, record a buyer deposit, then close at title.',
  },
  {
    path: '/settings',
    title: 'Every module has an off switch',
    body: 'Each module can be paused without breaking the others, and each has a cost meter. Turning off the compliance gate does not let messages through: it blocks everything.',
    try: 'Look at the HOT-threshold recalibration curve built from past contract outcomes.',
  },
];

const KEY = 'bp_tour_v2';
let opener: (() => void) | null = null;
export function openTour() {
  opener?.();
}

export function Tour() {
  const path = usePathname();
  const [step, setStep] = useState<number | null>(null);
  useEffect(() => {
    opener = () => setStep(0);
    const saved = localStorage.getItem(KEY);
    // Don't pop the tour over the demo video; it still opens from the sidebar button.
    if (location.pathname === '/demo') return () => { opener = null; };
    if (saved === null) setStep(0);
    else if (saved !== 'done') setStep(Number(saved) || 0);
    return () => {
      opener = null;
    };
  }, []);
  useEffect(() => {
    if (step !== null) localStorage.setItem(KEY, String(step));
  }, [step]);
  if (step === null || path === '/login') return null;
  const s = STEPS[step];
  const here = path === s.path;
  const close = () => {
    localStorage.setItem(KEY, 'done');
    setStep(null);
  };
  return (
    <div className="tour" role="dialog" aria-label="Guided tour">
      <div className="row between">
        <span className="tiny" style={{ color: '#9fd8d0', fontWeight: 700, letterSpacing: 0.6 }}>GUIDED TOUR · {step + 1} / {STEPS.length}</span>
        <button className="tour-x" onClick={close} aria-label="Close tour">✕</button>
      </div>
      <div className="tour-bar"><span style={{ width: `${((step + 1) / STEPS.length) * 100}%` }} /></div>
      <div className="b" style={{ fontSize: 15, marginTop: 8 }}>{s.title}</div>
      <div className="small" style={{ marginTop: 6, color: '#d9dde3' }}>{s.body}</div>
      <div className="small" style={{ marginTop: 8, color: '#fff' }}><b>Try it:</b> {s.try}</div>
      <div className="row" style={{ marginTop: 12, gap: 6 }}>
        {step > 0 && <button className="btn sm" onClick={() => setStep(step - 1)}>Back</button>}
        {!here && <Link className="btn sm teal" href={s.path}>Go to this page</Link>}
        <span style={{ flex: 1 }} />
        {step < STEPS.length - 1 ? (
          <Link className="btn sm primary" href={STEPS[step + 1].path} onClick={() => setStep(step + 1)} style={{ background: '#fff', color: 'var(--ink)' }}>Next →</Link>
        ) : (
          <button className="btn sm primary" onClick={close} style={{ background: '#fff', color: 'var(--ink)' }}>Finish</button>
        )}
      </div>
    </div>
  );
}
