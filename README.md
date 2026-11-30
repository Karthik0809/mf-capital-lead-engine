# BrightPath Lead Engine

A working, end-to-end prototype of the **MF Capital Ventures AI Automation & Data Technology Plan**: only qualified, motivated sellers reach Reed's calendar.

County distress records → USPS-standardized match & list stacking → property score → skip trace (score-ordered, daily cap) → **compliance gate** → outreach → **AI seller qualification** → booking → underwriting (MAO) → Reed's approval → dispositions → KPIs.

**Stack:** Next.js 15 · React 19 · TypeScript · Vercel. The domain engine in `lib/` is framework-free and unit-tested (68 tests).

---

## Access

The live demo is password-protected (the password is shared separately; only its SHA-256 hash is stored, in the database). A **Guided tour** opens on first visit and can be reopened from the sidebar.

## What to try (5 minutes)

1. **Command center** (`/`): click **Run morning pipeline** (with *live Chicago feed* on). It runs the 6:00 → 8:00 AM schedule: pulls, matching, scoring, skip tracing, the gate and routing, with a log for every module.
2. **AI seller inbox** (`/inbox`): click **New inbound Meta lead**, then reply as the seller. Try `yes that's me` → `I'm behind on the mortgage` → `ASAP` → `roof leaks` → `vacant` → `around 140k` → `owe 80k` → `tomorrow at 10am`. The agent asks one question at a time, scores 25/20/25/15/15, marks the seller **HOT**, books Reed around his existing commitments, and runs offer prep. Also try `STOP`, `how did you get my number?`, or `I'm calling my lawyer`.
3. **VA call queue** (`/calls`): cold calls are made by a person. Each dial is re-checked by the gate at that moment (try it after 8 PM Eastern: Florida numbers lock). Log *No answer*, *Left voicemail*, *Call back later*, *Interested* (continues in the AI inbox) or *Wrong number* (suppressed everywhere). The 3-calls-in-24h rule counts these logged calls.
4. **Offers & dispositions** (`/deals`): read the MAO waterfall, weighted comps, repair estimate and novation option. **Approve** to match cash buyers and draft the deal sheet, then record a deposit and close.
5. **Compliance gate** (`/compliance`): use the rule-tester presets: cold text without consent, a Seattle 206 number, an 8:15 PM call, a 4th call in 24h, National DNC, an Illinois property, probate day 12.
6. **County data pipeline** (`/sources`): the registry refuses a source whose terms haven't been checked and flags request-only offices yellow. Click **Confirm terms** / **File arrived** and re-run.
7. **Market tracker** (`/markets`): ranks metros by the median-of-3 rule. Click **Check for new release** to see revisions and rank moves, or **Simulate format change** to see the job stop and keep the last good data.
8. **Modules & tuning** (`/settings`): turn module 5 off and every touch is blocked (it fails closed). The HOT-threshold recalibration curve is there too.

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
- **Not built:** modules 9–11 (geo farming, ads, 5-5-5), which are Phase 5 in the roadmap.

## Run locally

```bash
npm install
npm run dev        # http://localhost:3000
npm test           # 68 unit and integration tests (node:test)
npm run build
```

Environment (all optional, see `.env.example`):

- `ANTHROPIC_API_KEY`: enables Claude structured extraction in the seller agent.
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
