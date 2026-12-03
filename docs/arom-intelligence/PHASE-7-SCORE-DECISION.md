# Phase 7 · Score, hard gates, decision, signal

Code:

- `supabase/functions/_shared/intel/score.mjs` (pure, no AI)
- `_shared/intel/pipeline.mjs` (the shared live / replay read)
- `intel-orchestrator` (stores decisions and signals)
- SQL `supabase/sql/intel-phase7-decisions.sql`
- Tests: `tools/intel/score.test.js`
- Replay: `tools/intel/replay.js`

## Score (per side, 100 points, every point with evidence)

| Component | Max | Points |
|---|---|---|
| htf | 20 | H4 + H1 agree 20 · H1 agrees, H4 range 14 · H1 agrees, H4 opposite 8 · only H4 agrees 6 |
| sweep | 20 | recent external sweep / stop hunt, turtle soup or sweep + MSS 20 · internal sweep 12 |
| shift | 20 | recent M15 / M5 MSS 20 · CHoCH 16 (18 with displacement) · BOS 10 (14 with displacement) |
| poi | 15 | price inside a live FVG / IFVG / OB / breaker / mitigation block of the side 15 · within 0.5 ATR 10 · halved against M15 premium / discount |
| crt | 15 | fresh, confirmed, valid CRT plan 15 · CRT still forming 7 |
| context | 10 | news clear + executable broker quote 10 · news clear, no quote 5 |

Grades: ≥ 85 `A_PLUS`, 70–84 `WATCHLIST`, < 70 `REJECT`.

## Hard gates (override any score)

| Gate | Fails when |
|---|---|
| analysis | an agent errored → `SYSTEM_ERROR` · data unavailable / market closed → `WAIT` |
| HTF_NOT_OPPOSED | H1 trend is against the side |
| PLAN_VALID | no CRT plan or SMC setup · price already beyond the invalidation · stop > 3 ATR (M15) · no liquidity pool or unswept level at ≥ 2R |
| NO_CONFLICT | the opposite side scores ≥ 70 |
| NEWS_CLEAR | news state is not CLEAR (or unknown) |
| EXECUTABLE_QUOTE | no fresh broker bid / ask with an acceptable spread |
| VOLATILITY_OK | M15 volatility regime is EXTREME |

## Decision

- `BUY` / `SELL`: A+ and every gate passed. The signal status is `PENDING_RISK`, which waits for the Phase 8 risk engine. Nothing is executed.
- `WAIT`: the normal outcome. Examples: no setup, watchlist, A+ blocked by a gate, or no side leads.
- `REJECT`: a setup exists but scored < 70.
- `SYSTEM_ERROR`: the analysis is incomplete.

`setup_decision` is the same decision without the market gates (news, quote, volatility). The replay uses it.

The AI reviewer cannot change the decision.

## Plan and signal

- The entry is at the current price (MARKET). The stop comes from either:
  - the CRT plan stop, or
  - the SMC setup invalidation ± 0.1 ATR.
- The target is the nearest liquidity pool or unswept reference level at ≥ 2R. TP1 is a nearer level at ≥ 1R, if one exists.
- Spread is not included, because there is no broker quote in the price yet.
- Signals are deduplicated by `symbol | side | setup kind | timeframe | setup time`. When the same setup is seen again, its grade and status are updated; the entry, stop and target stay as first recorded.
- Lifecycle at each session:
  - `INVALIDATED`: the stop was touched.
  - `TARGET_PASSED`: the target was reached before any fill.
  - `EXPIRED`: 2 h passed.
  - Closed signals are never reopened.

## History replay (2026-12-03)

`node tools/intel/replay.js data/xauusd_m1.csv --days 5`

- Same pipeline as production.
- Only closed bars are used at each moment.
- The news and broker-quote gates are off: neither is stored for the past.
- Data: `data/xauusd_m1.csv`, 2026-11-09 23:33 → 11-14 03:33 UTC, every 15 min.

  **This file is flagged in data/README.md: 58 % of bars have an unreliable open / wick placement.** The replay therefore checks gate behaviour and how often each decision occurs. It is not a measure of edge.

| | Count |
|---|---|
| moments scored (market open) | 365 |
| WAIT | 232 (64 %) |
| REJECT | 127 (35 %) |
| BUY / SELL | 6 (2 %): consecutive moments of 3 setups |
| best-side grade A+ / WATCHLIST / REJECT | 6 / 37 / 317 |
| most frequent failed gates | PLAN_VALID 67 %, HTF_NOT_OPPOSED 30 %, VOLATILITY_OK 12 % |

- No profitability is claimed: outcomes are not measured here. Walk-forward and out-of-sample results per strategy version are Phase 10.
- A replay on the stored production candles (`market_candles`) becomes possible once enough history has accumulated.
