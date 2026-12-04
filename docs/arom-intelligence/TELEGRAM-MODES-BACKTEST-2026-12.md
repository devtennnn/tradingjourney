# Telegram bot modes: 6-month gold backtest (Dec 2026)

Tool: `node tools/tg-modes-backtest.mjs <m1.csv> 0.40 1`. It runs the real `supabase/functions/ai-telegram/engine.ts` over every closed candle, the way the live bot does.

## Data and assumptions
- M1 XAUT/USDT, 1 Jun to 2 Dec 2026. Gold market hours only, as `/api/candles` filters them: 183,439 M1 candles.
  - XAUT is a gold token, not spot XAUUSD, so its price differs by a premium. Results in R are less affected than prices are.
- Over this window gold fell from about 4,520 to about 3,635 (about −20 %). Sells had a strong tailwind.
- Each trade pays a $0.40 spread, charged as 0.40 / risk in R. At $0.60 the results barely move.
- R is computed the same way the bot stores `r_result`:
  - half the position closes at TP1, then the stop moves to entry;
  - an expired trade counts 0R;
  - for `mktExit` modes, an expired trade closes at the close of the time-stop candle.
- The bot rule that a mode takes a new signal only when none is running (`one:true`) is kept.
- Not replayed:
  - **the high-impact news gate**, treated as clear;
  - the AI jury filter;
  - the side guard.
- Look-ahead check: every signal was re-evaluated using only the last 1,000 / 1,500 / 2,400 candles the live bot would have had. 16 of 1,042 signals differed (1.5 %), all in the indicator modes. The likely cause is shorter warm-up for the EMA and ATR, not future data.

## Results after spread
Thirds are about 2 months each, oldest first.

| Mode | n | avg R | total R | PF | 95 % CI of avg | thirds (R) | buys / sells (R) |
|---|---|---|---|---|---|---|---|
| intraday_lbo | 75 | +0.30 | +22.5 | 1.87 | +0.03 … +0.56 | +8.4 / +8.2 / +5.9 | +2.2 / +20.3 |
| swing_smc | 35 | +0.52 | +18.2 | 1.94 | −0.05 … +1.09 | +1.0 / +1.6 / +15.6 | +3.8 / +14.4 |
| intraday_pat | 66 | +0.27 | +18.0 | 1.57 | −0.01 … +0.60 | +3.1 / +4.5 / +10.3 | +2.7 / +15.2 |
| intraday_srb | 61 | +0.23 | +13.8 | 1.79 | +0.01 … +0.46 | +5.1 / +7.6 / +1.1 | +3.1 / +10.7 |
| swing_brt | 15 | +0.84 | +12.6 | 2.76 | −0.10 … +1.77 | −1.0 / +4.8 / +8.9 | +2.9 / +9.8 |
| swing_v2 | 89 | +0.14 | +12.7 | 1.21 | −0.19 … +0.50 | −5.1 / −24.6 / +42.3 | −14.4 / +27.1 |
| intraday_ictc | 69 | +0.16 | +10.7 | 1.27 | −0.18 … +0.49 | +7.6 / −1.0 / +4.1 | −0.8 / +11.5 |
| m5 | 189 | +0.05 | +10.1 | 1.11 | −0.11 … +0.23 | −0.1 / −0.4 / +10.5 | −7.3 / +17.5 |
| intraday_v2 | 79 | +0.05 | +4.1 | 1.09 | −0.24 … +0.31 | −2.7 / +4.6 / +2.1 | −8.6 / +12.7 |
| swing | 12 | +0.31 | +3.8 | 1.46 | −0.69 … +1.32 | −1.0 / −1.1 / +5.9 | +1.0 / +2.8 |
| intraday | 45 | +0.08 | +3.4 | 1.13 | −0.31 … +0.50 | +3.3 / −2.0 / +2.1 | −6.9 / +10.4 |
| swing_pdb | 35 | +0.08 | +2.8 | 1.13 | −0.40 … +0.56 | −0.1 / −3.2 / +6.2 | −2.2 / +5.0 |
| swing_v2h | 39 | +0.06 | +2.4 | 1.09 | −0.45 … +0.63 | −1.1 / −12.2 / +15.7 | −8.1 / +10.5 |
| intraday_smc | 175 | −0.06 | −10.7 | 0.90 | −0.23 … +0.12 | −11.6 / −2.4 / +3.4 | −22.5 / +11.9 |
| intraday_judas | 49 | −0.39 | −18.9 | 0.48 | −0.67 … −0.02 | −7.6 / −3.5 / −7.7 | −21.0 / +2.1 |

## What this does and does not show
- **No mode is proven.**
  - 15 modes were tested on one market over one falling half-year.
  - With 15 tests, about one would clear a 95 % interval by chance alone.
  - Only intraday_lbo and intraday_srb have intervals above 0, and both only barely.
  - intraday_lbo was designed on Dukascopy data from Dec 2025 to Nov 2026, which covers this window, so its result is in-sample.
- **Most gains come from sells in a falling market.**
  - Several modes lose on buys: intraday_smc, intraday_judas, swing_v2, intraday, intraday_v2 and m5.
- **Candidates**, positive in every or most thirds and on both sides:
  - intraday_lbo, intraday_srb, intraday_pat, swing_smc, swing_brt.
  - Of these, swing_brt (n 15) and swing_smc (n 35) have small samples.
- **Clear losers here:**
  - intraday_judas: negative in every third; its interval is below 0.
  - intraday_smc: −10.7R over 175 signals.
- **Live posts, 16 Nov – 3 Dec, were weaker than this backtest:** swing_v2 −3R and swing_smc −3R on posted signals. A backtest is an upper bound, not an expectation.

## Side finding
When the news calendar fetch fails, `newsFn()` returns `() => null`. The engine then fails the news check, so every new signal from every mode is blocked until the calendar works again. The replay shows this: with `() => null`, all 15 modes gave 0 signals.

This is safe, but silent. A short outage looks like "no setups".

Not investigated further. No change was made.

Not financial advice.
