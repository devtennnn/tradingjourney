# Layer C · ICT / SMC + CRT (Phase 4)

| Part | File |
|---|---|
| Zones, liquidity, setup candidates | `supabase/functions/_shared/intel/smc.mjs` |
| Candle Range Theory | `supabase/functions/_shared/intel/crt.mjs` |
| Tests | `tools/intel/smc-crt.test.js` |
| Runs every minute inside | `intel-data` → `market_sessions.snapshot.smc` / `.crt` |

Every finding has: tf, kind, side, price or top / bottom, bar time `t`, `detected_at` (when it became known — no look-ahead),
`confirmed`, supporting `candles`, `evidence` and `invalidation`. Zones also carry `state` FRESH / TESTED / INVALIDATED.

## Zones (rules ported from the production AiEng engine)
| Kind | Rule |
|---|---|
| FVG | 3-bar gap ≥ 0.15 ATR between bar 1 and bar 3 |
| IFVG | an FVG closed through; becomes a zone of the other side |
| VOLUME_IMBALANCE | consecutive bodies do not overlap (≥ 0.05 ATR) while wicks do |
| ORDER_BLOCK | last opposite candle before a move that closes beyond the 10-bar range within 3 bars and spans ≥ 1.5 ATR |
| BREAKER | an order block closed through; flips side |
| MITIGATION_BLOCK | failure swing: lower high then the prior low broken (bearish), or higher low then the prior high broken (bullish) |

## Liquidity
- BSL / SSL: confirmed swing highs / lows (internal k = 2, external k = 5) not traded through by more than 0.1 ATR.
- EQH / EQL: two or more of those within 0.1 ATR.
- SWEEP: traded > 0.1 ATR beyond a level and CLOSED back within 2 bars. STOP_HUNT: the same with the wick ≥ 0.3 ATR beyond.
- INDUCEMENT: an internal sweep within 1 ATR of a live zone of the same side.

## Setup candidates (scored and gated later, in Phase 7)
TURTLE_SOUP (20-bar high / low swept, close back inside), SWEEP_MSS (sweep then MSS / CHoCH the other way within 10 bars),
FVG_RETEST and OB_RETEST (price inside a live zone of the side of the last structure break), `pd_ok` = long only in DISCOUNT, short only in PREMIUM.

## CRT
Reference candle (H1 or H4) → SWEEP beyond one side by ≥ 0.1 ATR → RECLAIM (close back inside within 1 bar) →
CONFIRMED (MSS / CHoCH on the entry TF in the reversal direction within 12 entry bars) → EXPANSION (range mid reached) → COMPLETED (opposite end).
INVALIDATED = close beyond the sweep extreme first. A close outside without a reclaim is a breakout and is not reported.
Plan: entry at the confirmation close, stop beyond the sweep extreme + 0.1 ATR, TP1 range mid, TP2 opposite end;
`plan.valid = false` when the confirmation arrives after price already passed the midpoint.
All parameters are configurable (`CRT_DEFAULT`).

## Checked on real data
`data/xauusd_m1.csv` (closed-market bars removed): SMC on M15 + H1 33 ms, CRT on H1→M5 + H4→M15 22 ms.
These counts describe what the detector finds; they are not performance results.
