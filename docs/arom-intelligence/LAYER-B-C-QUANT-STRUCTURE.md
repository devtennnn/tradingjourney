# Layer B · Quant + Layer C · Market Structure (Phase 3)

| Part | File |
|---|---|
| Indicators, volatility, Fibonacci, candle patterns | `supabase/functions/_shared/intel/quant.mjs` |
| Swings, BOS / CHoCH / MSS, dealing range, reference levels, top-down | `supabase/functions/_shared/intel/structure.mjs` |
| Tests | `tools/intel/quant-structure.test.js` |
| Runs every minute inside | `intel-data` → `market_sessions.snapshot.structure` |

All deterministic. EMA and ATR are imported from `arom-llm/ctx.mjs` (one implementation); `rsiSeries` is tested to end on the same value as the existing RSI.

## Quant (Layer B)
- EMA 20 / 50 / 200 stack → BULLISH / BEARISH / MIXED. RSI 14 (Wilder). MACD 12-26-9. Momentum 10. ATR 14.
- Volatility regime: percentile of the latest ATR among the last 100 → LOW (≤ 25), NORMAL, HIGH (≥ 75), EXTREME (≥ 95).
- Fibonacci retracements 0.382 / 0.5 / 0.618 / 0.705 / 0.786 of a given swing.
- Patterns (objective rules, each with evidence): ENGULFING, PIN_BAR (wick ≥ 2× body and ≥ 60 % of range, other wick ≤ 25 %),
  REJECTION (wick ≥ 50 %, close in the opposite half), DISPLACEMENT (body ≥ 1.5 ATR and ≥ 70 % of range).
  No pattern on a bar whose range is < 0.3 ATR (thin or closed market).

## Structure (Layer C, deterministic)
- Pivots: k-bar fractals (internal k = 2, external k = 5). A pivot is only known after bar i+k closes (`detected_at`), so nothing looks ahead.
- Labels: HH / LH for highs, HL / LL for lows.
- Breaks: a CLOSE beyond a known swing. BOS continues the direction, CHoCH flips it, MSS = CHoCH made by a displacement candle (body ≥ 1.2 ATR, ≥ 60 % of range).
  Each break: price, bar time, detected_at, supporting candles, evidence text, invalidation (close back beyond the extreme of the breaking leg).
- Dealing range: latest external swing high / low (extended by price since) → equilibrium, position 0–1, PREMIUM (> 0.55) / DISCOUNT (< 0.45) / EQUILIBRIUM.
- Reference levels: PDH / PDL (gold trading day starts 18:00 New York), PWH / PWL, today's Asia / London / New York session high and low, each with `swept`.
- Top-down: H4 macro trend, H1 bias, M15 structure, M5 internal (entry) trend → ALIGNED_BULLISH / ALIGNED_BEARISH / MOSTLY_* / CONFLICTED.

## Checked on real data
`data/xauusd_m1.csv` (15 000 gold M1 bars) aggregated to M5 / M15 / H1 / H4: full top-down in ~60 ms.
