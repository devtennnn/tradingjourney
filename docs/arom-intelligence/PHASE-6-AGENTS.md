# Phase 6 · Agents + orchestrator

Code:
- `supabase/functions/_shared/intel/agents.mjs` (pure)
- `_shared/intel/llm.mjs` (one gateway call)
- `supabase/functions/intel-orchestrator`
- SQL `supabase/sql/intel-phase6-agents.sql`
- tests `tools/intel/agents.test.js`, which use a real snapshot fixture from 2026-12-03 11:44 UTC

## How a session runs (every 5 minutes)

1. The orchestrator reads the latest stored market snapshot from intel-data. If the snapshot is older than 180 s, the session status is `DATA_UNAVAILABLE` and every agent is `SKIPPED`.
2. Six deterministic agents read the same snapshot. Each returns `{status, bias, blocking, findings[], summary}`. A finding keeps its level, timeframe, time, evidence and invalidation.

   | Agent | Reports | Gate? |
   |---|---|---|
   | market_data | data status, issues, executable, price source | blocks when the data is unavailable or the market is closed |
   | structure | H4 → H1 → M15 → M5 alignment, last external breaks, dealing ranges, nearest unswept reference levels | — |
   | quant | EMA stack (H1 + M15), RSI extremes, HIGH / EXTREME volatility, candle patterns | — |
   | smc | recent confirmed setup candidates (counted only when they respect premium / discount), live zones within 2 ATR, recent sweeps | — |
   | crt | CRT reads; only a fresh `CONFIRMED` plan with `valid: true` is a candidate | — |
   | news | news state, next high-impact event, flagged headlines | blocks unless `trade_allowed` (missing news counts as blocking) |

3. If an agent crashes, its run is recorded as `ERROR`. The other agents still run, and the session status becomes `PARTIAL`.
4. Agreement is recorded as it is: which directional agents read BULLISH, BEARISH or NEUTRAL. Phase 6 makes no BUY / SELL decision; that is Phase 7 (score, gates, decision).
5. The AI reviewer is optional and is **off by default**: `ai_agents.reviewer.enabled = false`. When it is on, it runs only if all of these hold:
   - no gate is blocking;
   - there is at least one setup candidate;
   - the cooldown has passed (`intel_review_cooldown_min`, 15 by default);
   - today's caps are not reached (`intel_review_daily_max` 40 calls, `intel_review_daily_usd` $1, using only the costs the gateway reports).

   How the reviewer works:
   - It reads only the agents' outputs.
   - Its answer must be one JSON object with bias, agrees_with_engine, key_levels, conflicts, risks and summary.
   - The answer is **rejected** (`SCHEMA_REJECTED`, never repaired) if it has an order field (entry, sl, tp, lot …), a bad enum, or any key level that is not one of the prices the agents reported.
6. Everything is logged in:
   - `market_analyses` (one row per session);
   - `agent_runs` (status, ms, tokens, cost when the gateway reports it, error, output);
   - `agent_findings`;
   - `system_events` for agent errors and rejected reviewer answers.

Model names exist only in `agent_runs.model`, which is server-side. `?latest=1` never returns them.

## Endpoints

- `GET ?run=1`: cron key only.
- `GET ?test=review`: cron key only. Forces one reviewer call; the daily caps still apply.
- `GET ?latest=1`: Ultra / admin JWT. Returns the latest analysis, its runs and its findings. `stale` is true when the analysis is older than 15 minutes.
