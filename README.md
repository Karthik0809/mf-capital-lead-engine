# BrightPath Lead Engine

A working, end-to-end prototype of the **MF Capital Ventures AI Automation & Data Technology Plan**: only qualified, motivated sellers reach Reed's calendar.

County distress records → USPS-standardized match & list stacking → property score → skip trace (score-ordered, daily cap) → **compliance gate** → outreach → **AI seller qualification** → booking → underwriting (MAO) → Reed's approval → dispositions → KPIs.

**Stack:** Next.js 15 · React 19 · TypeScript · Vercel. The domain engine in `lib/` is framework-free and unit-tested (92 tests).

---

## Access

The live demo is open: no login. A **6:45 narrated demo video** is on the site at `/demo`, with chapters you can jump to. A **Guided tour** opens on first visit and can be reopened from the sidebar. (An optional password gate exists: set `DEMO_PASSWORD_GATE=on`.)

## What to try (5 minutes)

1. **Command center** (`/`): click **Run morning pipeline** (with *live Chicago feed* on). It runs the 6:00 → 8:00 AM schedule: pulls, matching, scoring, skip tracing, the gate and routing, with a log for every module.
2. **AI seller inbox** (`/inbox`): click **New inbound Meta lead**, then reply as the seller. Try `yes that's me` → `I'm behind on the mortgage` → `ASAP` → `roof leaks` → `vacant` → `around 140k` → `owe 80k` → `tomorrow at 10am`. The agent asks one question at a time, scores 25/20/25/15/15, marks the seller **HOT**, books Reed around his existing commitments, and runs offer prep. Also try `STOP`, `how did you get my number?`, or `I'm calling my lawyer`.
3. **VA call queue** (`/calls`): cold calls are made by a person. Each dial is re-checked by the gate at that moment (try it after 8 PM Eastern: Florida numbers lock). Log *No answer*, *Left voicemail*, *Call back later*, *Interested* (continues in the AI inbox) or *Wrong number* (suppressed everywhere). The 3-calls-in-24h rule counts these logged calls.
4. **Offers & dispositions** (`/deals`): read the MAO waterfall, weighted comps, repair estimate and novation option. **Approve** to match cash buyers and draft the deal sheet, then record a deposit and close.
5. **Compliance gate** (`/compliance`): use the rule-tester presets: cold text without consent, a Seattle 206 number, an 8:15 PM call, a 4th call in 24h, National DNC, an Illinois property, probate day 12.
6. **County data pipeline** (`/sources`): the registry refuses a source whose terms haven't been checked and flags request-only offices yellow. Click **Confirm terms** / **File arrived** and re-run.
7. **Market tracker** (`/markets`): ranks metros by the median-of-3 rule. Click **Check for new release** to see revisions and rank moves, or **Simulate format change** to see the job stop and keep the last good data.
8. **Modules & tuning** (`/settings`): turn module 5 off and every touch is blocked (it fails closed). The HOT-threshold recalibration curve is there too.

## Growth modules (9–14)

| Page | What it does |
|---|---|
| **Driving for dollars** (`/field`) | Phone-style form: photo (compressed in the browser) + address + what you see. The record is standardized, matched to its parcel, stacked, scored, skip traced (a person picked it, so it skips the score cutoff but respects the daily cap) and routed through the gate, with every step shown. |
| **Geo farming** (`/farming`) | Ranks ZIPs on distress density, average lead score, stacking, deal history and the Redfin metro rank; top 5 become farms. Monthly postcards + door hangers with costs, a nearest-neighbour driving route on a schematic map, and one-click mail-drop scheduling. ZIP targeting runs through mail, never Meta. |
| **Digital ads** (`/ads`) | Campaigns ranked by cost per qualified appointment. A live checker enforces housing-ad rules: Meta Special Ad Category, no ZIP/age/gender targeting, 15-mile minimum radius, no lookalikes, Fair Housing wording, honest sender. Rejected ads can't launch. Lead-form sellers are attributed to their campaign. |
| **5-5-5 daily** (`/five`) | Every day: 5 distressed MLS listings with a comps-based offer (Reed approves), 5 agents, 5 cash buyers, 5 past or warm leads, scripts, streak and 14-day history. |
| **Market Scout** (`/scout`) | Monthly ranking on the plan's weights (population 25, price 25, investor activity 20, liquidity 15, distress 10, regulation 5) with the state filter; top 20, top 5 emerging, markets to avoid, best ZIPs. |
| **Split statement** (`/statement`) | Monthly Split Statement: fees by Source Partner, costs, net, trailing 3-month revenue against the tiers; printable. |
| **State rollout** (`/rollout`) | Four waves; a state is live only with registry rows filled, 14 clean pull days and attorney sign-off. |
| Keeping leads current | Weekly pre-foreclosure re-check (dismissed / reinstated cases stop outreach) and the 90-day re-work of every lead not under contract. |
| Insights | Speed to lead (Phase 1 checkpoint: 90% of Meta leads contacted within 5 minutes) and the A/B report (two-proportion test before declaring a winner). |

## The non-obvious parts

| Area | What's implemented |
|---|---|
| Entity resolution (m2) | USPS Pub-28 address standardization (suffixes, directionals, ordinals, units); `LAST, FIRST M` / `ET AL` / `ESTATE OF` owner parsing; parcel ID → address key → fuzzy match (Levenshtein street + owner similarity, 0.82 threshold); anything ambiguous goes to a VA queue, never a duplicate contact; non-SFR parcels dropped; first-touch source and Source Partner preserved. |
| List stacking & scoring (m3) | +10 per extra list, equity filter (pre-foreclosure gets a manual check instead of a skip), absentee, buy box, auction/tax-sale deadline urgency, filing freshness, probate "30–60 days after filing" timing. |
| Follow-ups & schedule (m6) | Email sequence (days 3/10/21/45/90) and nurture texts send when due, each re-checked by the gate at send time (opt-outs, bookings and state holds cancel them; quiet hours hold them). A Vercel Cron job runs the whole morning schedule daily at 6:00 AM ET. |
| VA call queue | Human-only cold calls, stacked leads first, gate check at dial time, outcome logging with up to 3 attempts, call-backs, hand-off to qualification, and wrong-number/do-not-call suppression. |
| Skip trace (m4) | Only above the score cutoff, highest score first, stops at the daily $ cap (per pull-day, so backfills respect each day's budget); cost meter. |
| Compliance gate (m5) | Fails closed. Consent required for SMS (a skip-traced number ≠ consent). National + FL DNC. Recipient-local quiet hours via IANA time zones. FL ≤3 calls/24h. WA area-code texting ban. IL licensing hold. No outbound AI voice without consent. CAN-SPAM. Protected owner records. One opt-out suppresses every channel and cancels scheduled touches. Every check is logged. |
| Qualification agent (m7) | Deterministic safety intents (STOP / wrong number / not interested → one confirmation + DNC everywhere; lawyer / harassment → stop + alert Reed) that **never depend on a model**. Multi-answer extraction from one message; re-asks once, then hands off to a VA review; HOT = clear reason **and** ≤ 60 days; hard overrides (not the owner, no valid phone, outside the buy box → never HOT); speed-to-lead task; calendar slotting; quiet-hour replies are queued, not sent. Optional **Claude** (`claude-opus-5-5`, structured JSON output) extraction with a circuit breaker back to rules. |
| Underwriting (m8) | Same-ZIP-first comps weighted by recency, size and beds → weighted-median $/sf ARV; confidence from comp count and dispersion, plus a sanity check against assessed value; repair model built from the seller's own words; MAO = ARV × 70% − repairs − fee; opening offer; novation seller-net comparison. |
| Dispositions (m12) | Buyer matching by county, price band, rehab appetite and recency; "buyers list first" (won't market a county with no buyers); a deal sheet that markets the contract, not the house; deposit → assigned → closed. |
| Market tracker (m13) | Redfin metro-tracker TSV parser with a schema check; latest 3 complete months; median-of-3; ≤ $400k; DOM ascending, lower price breaks ties; top 5 per state; each release stored as a snapshot with revision diffs and rank moves. |
| KPIs (m14) | Cost per qualified appointment (headline), funnel, channel response/opt-out/spend, A/B variant reply rates, Source Partner attribution, trailing 3-month revenue; HOT-threshold recalibration from contract outcomes (precision/recall/F1 sweep). |

Every module has an off switch, a run log and a cost meter (`/settings`, `/sources`).

## Real vs. simulated

- **Real:** City of Chicago *Building Violations* pulled live from the Socrata open-data API. All engine logic.
- **Optional real:** Claude extraction when `ANTHROPIC_API_KEY` is set.
- **Simulated (deterministic, in the real formats):** Florida clerk / tax collector feeds and the DOR tax roll, the skip-trace vendor + DNC scrub, Redfin release files (you can paste a real extract), and message delivery (nothing is actually sent).
- **Simulated:** ad delivery numbers, MLS listings for the 5-5-5, and the Census / investor-activity inputs to the Market Scout.

## Run locally

```bash
npm install
npm run dev        # http://localhost:3000
npm test           # 92 unit and integration tests (node:test)
npm run build
```

Environment (all optional, see `.env.example`):

- `GEMINI_API_KEY` (free tier from Google AI Studio) or `ANTHROPIC_API_KEY`: lets a model extract the seller's answers into structured fields. Without either, the deterministic extractor does it. Opt-out and escalation are always rule-based, and any model failure falls back to the rules (5-minute circuit breaker).
- `SUPABASE_URL`, `SUPABASE_KEY`, `STORE_SECRET`: durable storage on Supabase Postgres (schema in `supabase/schema.sql`). The app keeps a fast in-memory working copy: a cold start loads everything in one call (~0.5 s), every request checks a version counter and reloads only if another server instance wrote, and every action saves just the changed records in bulk (~100 ms). The `docs` table isn't reachable through Supabase's public API; reads and writes go only through `SECURITY DEFINER` functions that check the server-only `STORE_SECRET`. Without these variables, the app falls back to an in-memory store that seeds itself on boot.

The live deployment runs with Supabase storage, so demo changes persist across restarts and instances. **Reset demo data** in *Modules & tuning* wipes and reseeds it.

## Layout

```
lib/
  connectors/   florida.ts (tax roll + messy daily filings), chicago.ts (live Socrata)
  pipeline/     match.ts, score.ts, skiptrace.ts, run.ts (orchestrator)
  agent/        nlu.ts (rules + safety intents), claude.ts, qualify.ts (flow, scoring, booking)
  compliance.ts geo.ts (state rules)  underwriting.ts  dispositions.ts  markets.ts  kpi.ts
  store.ts (memory | Supabase-synced)  seed.ts  registry.ts  templates.ts (approved scripts)
app/            pages + one API route (app/api/[...path])
tests/          engine.test.ts
```

*State legal flags are research notes for attorney review, not legal advice.*
