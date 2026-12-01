import { Badge, Card, PageHead } from '@/components/ui';

const FLOW = [
  { id: 'm1', t: 'Extract', d: 'Registry-gated county pulls + live Chicago API', x: 0 },
  { id: 'm2', t: 'Match & stack', d: 'USPS normalize → parcel / address / fuzzy', x: 1 },
  { id: 'm3', t: 'Score', d: 'Distress, stacking, equity, absentee, deadline', x: 2 },
  { id: 'm4', t: 'Skip trace', d: 'Score-ordered, daily $ cap', x: 3 },
  { id: 'm5', t: 'Compliance gate', d: 'Fails closed · every check logged', x: 4, gate: true },
  { id: 'm6', t: 'Outreach', d: 'Email seq · VA queue · mail · consented SMS', x: 5 },
];
const FLOW2 = [
  { id: 'm7', t: 'AI qualification', d: '8 questions, one at a time · STOP / lawyer handling', x: 0 },
  { id: 'm7', t: 'Book Reed', d: 'HOT = clear reason + ≤60 days · calendar slotting', x: 1 },
  { id: 'm8', t: 'Underwrite', d: 'Weighted comps ARV · repairs · MAO · novation', x: 2 },
  { id: 'R', t: 'Reed approves', d: 'Human commits to every offer', x: 3, human: true },
  { id: 'm12', t: 'Dispositions', d: 'Buyer match · deal sheet · deposit', x: 4 },
  { id: 'm14', t: 'KPIs', d: 'Cost per qualified appointment', x: 5 },
];

function Diagram() {
  const bw = 150, bh = 64, gx = 22, W = 6 * bw + 5 * gx + 40;
  const box = (n: any, row: number) => {
    const x = 20 + n.x * (bw + gx);
    const y = 30 + row * 150;
    const fill = n.gate ? '#fdebe6' : n.human ? '#fbf1df' : '#ffffff';
    const stroke = n.gate ? '#e2482d' : n.human ? '#c27a0e' : '#d9d5cd';
    return (
      <g key={row + n.t}>
        <rect x={x} y={y} width={bw} height={bh} rx={12} fill={fill} stroke={stroke} strokeWidth={n.gate ? 2 : 1.2} />
        <text x={x + 10} y={y + 20} fontSize="10" fill="#737885" fontFamily="monospace">{n.id}</text>
        <text x={x + 10} y={y + 37} fontSize="13" fontWeight="700" fill="#16181d">{n.t}</text>
        <foreignObject x={x + 8} y={y + 40} width={bw - 14} height={26}><div style={{ fontSize: 9.5, color: '#5d616b', lineHeight: 1.15 }}>{n.d}</div></foreignObject>
        {n.x < 5 && <path d={`M${x + bw + 2},${y + bh / 2} L${x + bw + gx - 4},${y + bh / 2}`} stroke="#0f766e" strokeWidth="2" markerEnd="url(#arr)" />}
      </g>
    );
  };
  return (
    <svg viewBox={`0 0 ${W} 300`} style={{ width: '100%', height: 'auto' }}>
      <defs><marker id="arr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="#0f766e" /></marker></defs>
      <text x={20} y={18} fontSize="11" fill="#737885" fontWeight="700" letterSpacing="1">DAILY 6:00 → 8:00 AM PIPELINE</text>
      {FLOW.map((n) => box(n, 0))}
      <path d={`M${20 + 5 * (bw + gx) + bw / 2},${30 + bh + 2} L${20 + 5 * (bw + gx) + bw / 2},132 L${20 + bw / 2},132 L${20 + bw / 2},${180 - 4}`} stroke="#6d4bd8" strokeWidth="2" fill="none" strokeDasharray="5 4" markerEnd="url(#arr)" />
      <rect x={W / 2 - 170} y={120} width={340} height={22} rx={11} fill="#efeafc" />
      <text x={W / 2} y={135} fontSize="11" fill="#6d4bd8" fontWeight="600" textAnchor="middle">seller replies / Meta lead form · AI answers in ~1 s</text>
      <text x={20 + bw + 16} y={170} fontSize="11" fill="#737885" fontWeight="700" letterSpacing="1">ALL DAY: QUALIFY → OFFER → ASSIGN</text>
      {FLOW2.map((n) => box(n, 1))}
    </svg>
  );
}

const MODULES: [string, string, string, string][] = [
  ['1', 'Data extraction', 'Registry-gated county pulls, live Chicago open data, raw copies with source and date', '/sources'],
  ['2', 'Clean, dedupe, match', 'USPS standardization, parcel / address / fuzzy matching, list stacking', '/sources'],
  ['3', 'Property score', 'Distress, stacking, equity, absentee, buy box, deadlines; timing by list', '/leads'],
  ['4', 'Skip tracing', 'Score-ordered, daily spend cap, phone type, DNC scrub', '/sources'],
  ['5', 'Compliance gate', 'Fails closed; consent, DNC, quiet hours, call caps, state flags', '/compliance'],
  ['6', 'Outreach & nurturing', 'Email sequence, VA call queue, mail, consented SMS, follow-ups, 90-day re-work', '/calls'],
  ['7', 'Seller qualification', 'AI agent: one question at a time, HOT rule, booking, safety stops', '/inbox'],
  ['8', 'Underwriting', 'Weighted comps ARV, repairs from the seller’s words, MAO, novation', '/deals'],
  ['9', 'Geo farming', 'Farm ZIPs, monthly mail drops, door hangers, driving routes', '/farming'],
  ['10', 'Digital ads', 'Housing-ad rule checks, creative drafts, cost per qualified appointment', '/ads'],
  ['11', 'Agent outreach (5-5-5)', 'Daily MLS offers, agents, cash buyers, warm leads, streak', '/five'],
  ['12', 'Dispositions', 'Buyer matching, deal sheet that markets the contract, deposit, close', '/deals'],
  ['13', 'Market Scout', 'Monthly top 20 + emerging + avoid, state filter; Redfin tracker', '/scout'],
  ['14', 'KPI tracking', 'Cost per qualified appointment, speed to lead, A/B, split statement', '/statement'],
];

export default function System() {
  return (
    <>
      <PageHead title="How it works" sub="A working prototype of the MF Capital Ventures AI automation plan: 4 agents, 1 shared database, compliance gate in front of every touch. Built to show the non-obvious parts end to end." />
      <Card title="System flow" sub="every box is live code you can exercise in this app"><Diagram /></Card>
      <div className="grid g3" style={{ marginTop: 16 }}>
        <Card title="The hard parts, implemented">
          <ul className="small" style={{ paddingLeft: 18, margin: 0, display: 'grid', gap: 6 }}>
            <li><b>Entity resolution:</b> USPS Pub-28 address standardization, "LAST, FIRST" owner parsing, typo-tolerant fuzzy match (Levenshtein, address+owner score), VA queue below 0.82 confidence, never a duplicate contact.</li>
            <li><b>List stacking</b> on the parcel master key with first-touch source and Source Partner preserved.</li>
            <li><b>Compliance gate</b> that fails closed, evaluates recipient-local quiet hours (Intl time zones), FL 3-calls/24h, WA area-code text ban, IL licensing hold, probate timing, DNC with consent exceptions, CAN-SPAM, one opt-out → every channel.</li>
            <li><b>Conversational agent</b> with deterministic safety intents (STOP, lawyer), multi-answer extraction, re-ask then VA review, hard-rule overrides, calendar slotting around Reed's commitments.</li>
            <li><b>Underwriting:</b> similarity-weighted median $/sf comps, confidence by dispersion, repair model from the seller's words, MAO, novation comparison.</li>
            <li><b>Redfin tracker:</b> median-of-3 rule, revision diffs between snapshots, schema check that stops instead of guessing.</li>
            <li><b>Threshold recalibration</b> from contract outcomes (precision / recall / F1 sweep).</li>
          </ul>
        </Card>
        <Card title="Real vs. simulated" sub="honest scope">
          <div className="stack small">
            <div><Badge cls="b-ok">real</Badge> City of Chicago Building Violations, pulled live from the Socrata API (open data, no scraping).</div>
            <div><Badge cls="b-ok">real</Badge> All scoring, matching, gate, agent, underwriting, ranking and KPI logic.</div>
            <div><Badge cls="b-ok">optional real</Badge> Claude (claude-opus-5-5) structured extraction when <span className="mono">ANTHROPIC_API_KEY</span> is set; rule extractor otherwise. Safety intents never depend on the model.</div>
            <div><Badge cls="b-warm">simulated</Badge> Florida clerk / tax collector feeds and the DOR tax roll (deterministic generator in the real formats, with realistic messiness).</div>
            <div><Badge cls="b-warm">simulated</Badge> Skip-trace vendor + DNC scrub service, message delivery (nothing is actually texted, emailed or mailed).</div>
            <div><Badge cls="b-warm">simulated</Badge> Redfin release files (same TSV layout; real files can be pasted in).</div>
            <div><Badge cls="b-warm">simulated</Badge> Ad delivery numbers, MLS listings for the 5-5-5, and the Census / investor inputs to the Market Scout (no ad accounts or MLS feed are connected).</div>
          </div>
        </Card>
        <Card title="Stack & checkpoints">
          <div className="stack small">
            <div><b>Next.js 15 + React 19 + TypeScript</b>, one deployable app on Vercel. Domain engine in <span className="mono">/lib</span> is framework-free and unit-tested.</div>
            <div><b>Storage:</b> Supabase Postgres behind secret-gated functions, with an in-memory working copy that syncs by version (falls back to a deterministic in-memory seed without credentials).</div>
            <div className="divider" />
            <div><Badge cls="b-teal">Phase 0</Badge> test lead moves end to end with every field and log filled</div>
            <div><Badge cls="b-teal">Phase 1</Badge> inbound Meta leads contacted in &lt; 5 min (AI reply in ~1 s)</div>
            <div><Badge cls="b-teal">Phase 2</Badge> 3 counties, owner match rate measured (target 70%+)</div>
            <div><Badge cls="b-teal">Phase 4</Badge> offer prep ready within 1 hour of a hot lead (instant)</div>
            <div><Badge cls="b-teal">Every module</Badge> trigger, I/O, rules, error handling, logs, tests, off switch, cost meter</div>
          </div>
        </Card>
      </div>
      <div style={{ height: 16 }} />
      <Card title="All 14 modules" sub="from the plan · every one is live in this app" className="" bodyClass="">
        <table className="t">
          <thead><tr><th>#</th><th>Module</th><th>What it does here</th><th>Where</th></tr></thead>
          <tbody>
            {MODULES.map((m) => <tr key={m[0]}><td className="mono">{m[0]}</td><td className="b small">{m[1]}</td><td className="small">{m[2]}</td><td><a className="small" style={{ color: 'var(--accent)' }} href={m[3]}>{m[3]}</a></td></tr>)}
          </tbody>
        </table>
      </Card>
    </>
  );
}
