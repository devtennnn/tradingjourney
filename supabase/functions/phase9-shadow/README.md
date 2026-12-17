# Phase 9 · MT5 demo forward shadow

Scope is Exness-MT5Trial17 in demo mode and XAUUSDm only. No login parameters, execution calls, account data uploads or Telegram. The local reader needs the Mac awake and online with MT5 connected. Closing the AI Desk tab is fine. The panel is restricted to admin sessions.

## Data and scoring

- Each 15 s the Mac sends 75 s of overlapping time-ordered bid/ask ticks over HTTPS. On a new M5 boundary it also sends recent M5 and M15 rates. The function discards forming bars. H4 is built from M15. It reuses Phase 8's lagged macro observations, decision logic (including its original minimum stop filter) and X/Z/AA/T scheduling only. No proxy prices and no backfilled signals.
- Entry uses the latest validated quote of the first qualifying batch within 60 s after close. Reject quotes older than 15 s, replayed timestamps, nonpositive prices, inverted markets, entry drift over 15% of reference risk or spread over 12%. The dashboard shows the last quote and flags interruptions after 45 s.
- Long enters Ask and exits Bid. Short enters Bid and exits Ask. Simulated targets are capped at the signal level, stops at the observed executable side, time exits at the first quote at or after expiry. AA scales half at TP1. R uses actual entry to original stop. No additional flat cost, fees, swaps, queue or latency simulation.
- A missing prior tick watermark invalidates open outcomes. Overlap cannot detect every broker-side omission. Excluded trades carry no R. Only completed positions contribute to win rate, cumulative R, profit factor and closed-trade drawdown. A dash indicates an undefined statistic.
- Only the latest heartbeat, scan state, paper signals and fill evidence are retained. The versioned transaction prevents concurrent duplicate processing.

## Operations

Apply supabase/sql/phase9-forward.sql once. Provision a random 32-byte lowercase hex key in a mode 0600 feed.key under ~/Library/Application Support/TradingJourney/Phase9 and set only its SHA-256 digest (hex of hash of the ASCII string) in phase9_monitor.key_hash via a trusted admin session. Never commit the key. The phase9-shadow function authenticates that scoped key internally. Deploy with platform JWT verification off and include the imported phase8-shadow modules.

Local runtime under Phase9/win is Windows embeddable CPython 3.11.9 x64 with numpy 1.26.4 and MetaTrader5 5.0.6231 cp311 win_amd64 wheels extracted beside python.exe. Run python3 tools/phase9/install.py after provisioning or changing the reader. Check last-status in the same Phase9 folder. To pause the agent for this login run:

    launchctl bootout "gui/$(id -u)" "$HOME/Library/LaunchAgents/trade.arom.phase9.plist"

To revoke ingestion set key_hash to null. To resume a stopped agent with an active key use launchctl bootstrap with the same arguments. Run node supabase/functions/phase9-shadow/test.mjs and node tools/phase9-ui-test.cjs (requires Playwright with Chrome).
