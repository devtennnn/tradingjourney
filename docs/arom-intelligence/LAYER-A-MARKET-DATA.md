# Layer A · Market Data Engine (Phase 2)

| Part | File |
|---|---|
| Validation logic (pure, tested) | `supabase/functions/_shared/intel/data.mjs` |
| Collector + snapshot API | `supabase/functions/intel-data/index.ts` |
| Tables, RLS, cron | `supabase/sql/intel-phase2-market-data.sql` |
| Tests | `tools/intel/data.test.js` (`node --test tools/intel/*.test.js`) |

## Sources
- **Broker quote (primary for execution):** `mt-price` → real MT5 bid / ask of the AROM price account through MetaApi. Stored as `source = "MT5 broker · <server>"`.
- **Candles M1 / M5 / M15 / H1:** `/api/candles` (Binance XAUT shifted to spot, Twelve Data, Yahoo fallback; the response names the source). H4 is built from H1 (UTC 4-hour buckets) and labelled as such.
- Sources are never mixed silently: every candle row and the snapshot carry their `source`.

## Checks
Candles: invalid OHLC, duplicate bar, out of order, misaligned time, missing bars (closed-market hours excluded: CME gold rules in New York time), price spike (range > 12× median, warning), stale feed.
Quote: missing, invalid, crossed (bid > ask), stale (> 30 s, `ai_bot_config.intel_max_quote_lag`), wide spread (> $1.00, `intel_max_spread`), jump between ticks (> 0.5 % within 60 s), broker vs candle mismatch (> 0.3 %).

## Snapshot status
| Status | Meaning | Executable signal |
|---|---|---|
| `OK` | broker quote and all timeframes fresh, no recent warning | yes |
| `DEGRADED` | analysis possible, something off (no broker quote, gap, spike, wide spread, source mismatch) | no |
| `MARKET_CLOSED` | gold market closed | no |
| `DATA_UNAVAILABLE` | a timeframe empty / stale / recent invalid bar, or the collector itself is > 3 min old | no analysis |

## Events
`system_events` (component `market_data`): one row when the status changes, plus feed-down / quote-unavailable / store-failed / tick-jump problems at most once per 15 minutes.

## Retention
Ticks and snapshots 14 days, M1 candles 90 days, info events 30 days. Higher-timeframe candles are kept.
