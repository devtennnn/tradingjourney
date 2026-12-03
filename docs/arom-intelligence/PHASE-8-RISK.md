# Phase 8 · Risk engine

The risk engine takes a `PENDING_RISK` signal from Phase 7 and returns one of two answers:

- `RISK_APPROVED`, with a lot size.
- `RISK_REJECTED`, with every check that failed.

It places no orders; paper execution is Phase 9. No AI model takes part.

## Where it runs

`intel-orchestrator ?run=1` runs every 5 minutes. After `decision()`, `riskStep()` takes up to 3 open `PENDING_RISK` signals and does the following:

1. Reads the risk settings from `ai_bot_config` (keys below). In `ANALYSIS_ONLY` or `SIGNAL_ONLY` mode it sizes nothing and the signal stays `PENDING_RISK`.
2. Gets the **quote** from **SiftingIO** through `market-data` (`action: quote`), authenticated with the cron key.
   - The quote goes through the same cache (45 s), monthly quota guard and health record as every other SiftingIO call.
   - It is called **only when a signal waits**, so only a few calls a day.
   - It needs a real bid and ask with a timestamp. A quote served stale (quota guard, 429) or with a single price only is refused.
3. Takes the **contract specification** from the owner's settings, copied from the broker's XAUUSD contract sheet: contract size, tick size, min/max/step volume, stops level, leverage. The code fills nothing in, and while any field is empty SPECS fails.
   - Tick value per lot = tick size × contract size. This is exact for a USD-quoted contract on a USD account.
4. Reads `intel_trades`, which Phase 9 fills. From it, `tradeState()` works out:
   - open positions;
   - realized P&L today (UTC day);
   - the losing streak.
5. Builds the paper account: balance = `intel_paper_balance` + realized P&L of closed paper trades, in USD.
6. `assess()` (in `_shared/intel/risk.mjs`, a pure module) evaluates every check.
7. Writes a row to `intel_risk_assessments`. This holds the checks, the size, the executable prices and the inputs used.
8. Moves the signal to `RISK_APPROVED` or `RISK_REJECTED`.
   - A `RISK_APPROVED` signal still follows the lifecycle (it can be INVALIDATED, TARGET_PASSED or EXPIRED) until Phase 9 fills it.
   - If anything throws, a `RISK_FAILED` event is logged and the signal stays `PENDING_RISK`. It is never approved by default.

MetaApi is not used. Its terminal bills while deployed, so it is kept for LIVE (Phase 13) only.

**Phase 7 gate change:** in `PAPER_TRADING`, `decide()` runs without the `EXECUTABLE_QUOTE` gate, which needed a broker terminal. Instead, the risk engine checks QUOTE, SPREAD, PRICE_IN_RANGE and RR_AFTER_SPREAD on the SiftingIO bid/ask. In any other mode the gate stays.

## Checks (all reported, not only the first failure)

| Code | Passes when |
|---|---|
| KILL_SWITCH | `intel_kill_switch` is not `on` |
| MODE | `PAPER_TRADING`. `LIVE_TRADING` is hard-disabled in code (Phase 13, owner approval). |
| SIGNAL | open `PENDING_RISK` BUY/SELL with stop, target, and a validity time still in the future |
| SPECS | tick size, contract size, min/max volume and volume step are all set in the owner settings |
| QUOTE | SiftingIO bid/ask with a timestamp ≤ 60 s old, not served stale; tick value from the spec |
| ACCOUNT_DATA | balance and equity are present, and the account currency is USD |
| STATE | trade history was read |
| OPEN_POSITIONS | open < 1 |
| DUPLICATE | no open trade for the same setup (`dedupe_key`) |
| CONSECUTIVE_LOSSES | fewer than 3 losses in a row, or more than 24 h since the last loss |
| PRICE_IN_RANGE | the executable price is still between the stop and the target |
| STOPS_LEVEL | the stop and target distances are ≥ the broker's minimum distance |
| RR_AFTER_SPREAD | reward : risk ≥ 2, measured from the executable side (spread included) |
| SPREAD | spread ≤ 25 % of the stop distance |
| SIZE | a lot size exists within the limits (see Sizing) |
| DAILY_LOSS | realized loss today + this trade's risk ≤ 2 % of balance |
| MARGIN | lots × contract size × price / leverage ≤ 50 % of free margin; fails while `intel_leverage` is empty |

### Executable prices

- A BUY fills at the **ask**. Its stop and target trigger on the bid.
- A SELL fills at the **bid**. Its stop and target trigger on the ask.

### Sizing

- Loss per lot = stop distance / tick size × `lossTickValue` + commission per lot.
- Lots = (balance × 0.5 %) / loss per lot, floored to the volume step.
- Below the minimum volume, the minimum is used only if its risk is ≤ 1 %. Otherwise SIZE fails.
- The result is capped at the maximum volume.

## Settings (`ai_bot_config`)

The code clamps these settings to the master limits, whatever value is typed.

| Key | Default | Clamp |
|---|---|---|
| intel_trading_mode | PAPER_TRADING | LIVE disabled in code |
| intel_kill_switch | off | |
| intel_risk_pct | 0.5 | ≤ 1 |
| intel_max_risk_pct | 1.0 | ≤ 1 |
| intel_daily_loss_pct | 2.0 | ≤ 2 |
| intel_max_positions | 1 | ≤ 1 |
| intel_min_rr | 2 | ≥ 2 |
| intel_max_consec_losses | 3 | |
| intel_commission_per_lot | 0 | the owner sets the real broker figure; 0 means not configured |
| intel_paper_balance | 10000 | paper only |
| intel_contract_size | *(empty)* | from the broker's sheet (often 100) |
| intel_tick_size | *(empty)* | from the broker's sheet (often 0.01) |
| intel_volume_min / _max / _step | *(empty)* | from the broker's sheet |
| intel_stops_level | 0 | in points, from the broker's sheet |
| intel_leverage | *(empty)* | the account leverage you would trade with |

## Honest limits

- **Nothing is approved until the owner fills in the contract settings.** Until then, every signal is `RISK_REJECTED` (SPECS / MARGIN).
- **SiftingIO bid/ask for XAUUSD has not been verified yet.** `market_cache` holds no XAUUSD quote. If the provider gives only a single price, QUOTE fails rather than guessing a spread.
- **SiftingIO has been failing.** Its last success was 2026-12-01, and its last error was HTTP 429.
- **The SiftingIO spread is a data feed's spread, not the owner's broker's.** Real fills will differ.
- **The signal comes from the snapshot price, which is a different feed.** The risk engine re-checks price range and RR on the SiftingIO quote.
- **Slippage is not modelled.**
- **Commission is 0 until the owner sets it.**
- **The margin formula assumes the usual CFD calculation mode.**
- **The paper balance is an owner setting, not a real account.**
- **The tests check the arithmetic on example contract values only.**
