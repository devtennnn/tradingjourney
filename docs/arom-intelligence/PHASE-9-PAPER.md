# Phase 9 · Paper execution and trade management

Pure module: `_shared/intel/paper.mjs`. It is wired into `intel-orchestrator ?run=1`, which runs every 5 minutes. **No order ever reaches a broker.**

## Opening a trade

When the risk engine (Phase 8) approves a signal in `PAPER_TRADING` mode, `openTrade()` builds the trade:

- It fills at the **executable price the risk engine used**: the SiftingIO ask for a BUY, the bid for a SELL.
- The trade keeps the approved lot size, the stop, the target, and the spread, tick size, tick value and commission at entry.

The orchestrator then:

1. Inserts the trade into `intel_trades` as `OPEN`.
2. Moves the signal to `EXECUTED`.
3. Logs `TRADE_OPENED`.

If the insert fails, the signal stays `RISK_APPROVED` with a note saying why it was not executed. A unique index allows **at most one OPEN trade per mode** at the database level, on top of the risk engine's own check.

## Managing an open trade

Every run, `manageTrades()` happens **before** the risk step, so closed trades count in the limits straight away. It reads the closed **M1 candles** that `intel-data` already stores in `market_candles`, so there are no extra SiftingIO calls. When the same minute was stored by several fetches, `pickBars()` keeps the newest feed's bar.

For each bar after the last check:

- **Exit side.** The candles are mid prices. A BUY exits on mid − spread/2 and a SELL on mid + spread/2, using the spread recorded at entry.
- **Stop first.** If one bar touches both the stop and the target, the trade counts as stopped (worst case). If the bar opens beyond the stop, it fills at that **open** (`STOP_GAP`).
- **Target.** The trade closes at the target price.
- **Break-even.** Once price moves +1R in favour, the stop moves to the entry price, starting from the **next** bar, because the order of high and low inside a bar is unknown. A later stop-out is reported as `BREAKEVEN`.
- **Time stop.** After 24 h the trade closes at the last bar's close. If there is no recent bar, it stays open and `TIME_STOP_NO_PRICE` is logged.
- **No bars.** If no candles arrive for 30 minutes on an open trade, `TRADE_NO_BARS` is logged.

P&L = price distance / tick size × tick value × lots − commission × lots. The R multiple is P&L divided by the money risked.

These events are written to `system_events`: TRADE_OPENED, STOP_TO_BREAKEVEN, TRADE_CLOSED, TIME_STOP_NO_PRICE, TRADE_NO_BARS, TRADE_MANAGE_FAILED.

## Member view

`?latest=1` also returns `paper`:

- the starting and current balance and the realized P&L;
- closed, wins, losses, win rate and average R;
- the number of open trades;
- the last 20 trades.

Below 30 closed trades, the result carries the note "no conclusion possible".

## Honest limits

- **The management prices are not the entry feed.**
  - Entries use the SiftingIO bid/ask. Management uses the Binance XAUT/USDT candles shifted to spot.
  - That shift moved between about +7 and +20 USD on 3 Dec 2026, so a stop or target can be judged a few dollars away from where a broker would hit it.
  - Paper results are therefore an approximation, not a broker fill record.
- **The spread is frozen.** It is the one recorded at entry, so news spikes in the spread are not modelled.
- **Slippage is modelled only on stop gaps.** There are no partial closes.
- **News does not close trades.** An open trade is not closed before a news release, and the kill switch stops new trades but does not close open ones.
- **No paper trade can open yet.** The contract settings (`intel_contract_size`, `intel_tick_size`, volume and leverage) are still empty, so every signal is rejected by the risk engine.
