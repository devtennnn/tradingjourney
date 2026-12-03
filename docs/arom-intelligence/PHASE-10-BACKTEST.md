# Phase 10 · Backtest, walk-forward and performance

## Tools

`tools/intel/backtest.js` runs the live code on M1 history:

- data → structure / SMC / CRT → agents → score / gates / decision;
- risk engine (Phase 8) → paper fill and management (Phase 9) → metrics.

Each moment uses only bars that had closed before it. One pass evaluates a grid of parameter sets (default `aPlus` 80/85/90 × `minRR` 2/2.5/3). The live default is `aPlus85_rr2`.

```
node tools/intel/backtest.js <m1.csv: unix_s,o,h,l,c> [--from 2026-06-01] [--to 2026-12-03] [--step 15] [--spread 0.3]
     [--balance 10000] [--contract 100] [--tick 0.01] [--leverage 100] [--fee 0] [--grid "aPlus=80,85,90;minRR=2,2.5,3"] [--out report.json]
```

`_shared/intel/performance.mjs` provides:

- **`metrics()`**: trades, win rate with a Wilson 95 % interval, expectancy (R), total R, profit factor, max drawdown (R, money, %), longest losing streak, and breakdowns by month, side, setup source and exit reason. It labels samples under 30 / 100 trades.
- **`walkForward()`**: anchored, with monthly folds. Each month uses the parameter set with the best expectancy on **all earlier months** (at least 10 trades), and only that month's trades are counted.

The member view `?latest` now also returns `paper.performance`, computed with the same `metrics()` on the real paper trades.

## Run of 3 Dec 2026

### Inputs and assumptions

- **Data:** Binance **XAUT/USDT** M1 bars from 1 Jun to 2 Dec 2026 (266,359 bars; 39 gaps in the source).
  - Source: an export from the TextToQuant market data tool; the sha256 of both parts was verified. The file is not stored in the repo.
  - Bars inside CME closed hours were removed, the same filter the live feed applies.
  - This gave 11,652 decision moments, one every 15 minutes, from 7 Jun.
- **Quote:** bid/ask = M1 close ∓ 0.15, a fixed 0.30 spread.
- **News:** not replayed (the gate is off).
- **AI reviewer:** off. It never changes decisions.
- **Contract:** 100 oz, tick 0.01 (tick value 1 USD per lot), leverage 1:100, no commission.
- **Account and risk:** balance 10,000. All Phase 8 limits apply.

### Default set (`aPlus85_rr2`)

| | |
|---|---|
| Trades | **35** (indicative only: fewer than 100) |
| Win rate | 20 % (95 % interval 10 – 36 %) |
| Expectancy | **−0.01 R** per trade |
| Total | −0.28 R (−76 USD) |
| Profit factor | 0.98 |
| Max drawdown | 6.7 R (3.0 %) |
| Longest losing streak | 5 |
| Exits | 16 stop, 6 target, 12 break-even, 1 time |

By month (total R): Jun +1.82, Jul +0.64, Aug +3.73, Sep −2.77, Oct −1.70, Nov −1.00, Dec −1.00.

- **By side:** BUY 11 trades, +2.02 R. SELL 24 trades, −2.30 R.
- **By setup:** CRT H1/M5 25 trades, −4.17 R. CRT H4/M15 5 trades, +2.66 R. SWEEP_MSS M15 3 trades, +1.23 R. FVG_RETEST M15 2 trades, 0 R.

### Walk-forward (out of sample)

| Month | Chosen | Trades | R |
|---|---|---|---|
| Jul | default (not enough history) | 4 | +0.64 |
| Aug | aPlus80_rr3 | 12 | −1.00 |
| Sep | aPlus90_rr2 | 3 | −2.00 |
| Oct | aPlus85_rr3 | 6 | −0.97 |
| Nov | aPlus85_rr3 | 3 | −1.00 |
| Dec (2 days) | aPlus80_rr3 | 3 | −2.00 |
| **Total** | | **31** | **−6.33 R, expectancy −0.20 R, win rate 12.9 %** |

The in-sample grid ranged from −0.13 R to +0.06 R expectancy per trade. Every set is within noise of zero, given at most 73 trades each.

### What this shows

- **No edge was found.** The default set is break-even before real costs (−0.01 R). Picking parameters from past months made the result **worse** out of sample (−0.20 R). That is a sign that the differences between sets are noise, not a reason to change the settings.
- **The live settings stay as they are** (aPlus 85, RR 2). Nothing was tuned on this data.
- **Several weaknesses are visible**, all within small samples:
  - SELL setups were weaker than BUY;
  - CRT H1/M5 produced most of the losses;
  - Jun–Aug were positive and Sep–Dec negative.
- **A bug was found and fixed** (`crt.mjs`). CRT read its timeframe from the first two bars, so a missing bar (for example the daily 17:00 NY break) turned "H1" into "3900s". That changed the signal key and the reclaim/confirmation windows. The numbers above are from the run **after** the fix.

### Limits

- **The data is XAUT/USDT, not spot gold.** It is a token with a premium; R results move less than prices but are not identical.
- **Fixed spread, no slippage except stop gaps, no news, no commission.** Real results would be worse.
- **Decisions every 15 minutes** in the backtest, against every 5 minutes live.
- **35 trades in 6 months is a small sample.** Wide intervals are reported on purpose.
- **Past results do not predict future results.**
