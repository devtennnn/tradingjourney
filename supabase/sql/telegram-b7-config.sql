-- Telegram bot posting set "B7" + stacking guard (6-month gold backtest: docs/arom-intelligence/TELEGRAM-MODES-BACKTEST-2026-12.md).
-- Apply only after ai-telegram with side_guard_max is deployed. Every mode in ai_bot_config.modes keeps running and logging its results.
--   posts:   m5 (core) + BETA intraday_lbo, intraday_srb, intraday_pat, intraday_ictc, swing_smc, swing_brt
--   logs only: swing, intraday (core, via shadow_pairs) and every other research mode
--   guard:   at most 2 posted XAUUSD signals in the same direction open at once; the next one is logged only (feat.side_guard)
-- Previous values, for a rollback:
--   publish_pairs = 'XAUUSD:swing_brt,XAUUSD:swing_v2,XAUUSD:swing_smc,XAUUSD:intraday_pat,XAUUSD:intraday_srb,XAUUSD:intraday_smc,XAUUSD:intraday_msnr'
--   shadow_pairs = ''   side_guard / side_guard_max: not set (guard off)
insert into public.ai_bot_config (key, value) values
  ('publish_pairs', 'XAUUSD:intraday_lbo,XAUUSD:intraday_srb,XAUUSD:intraday_pat,XAUUSD:intraday_ictc,XAUUSD:swing_smc,XAUUSD:swing_brt'),
  ('shadow_pairs', 'XAUUSD:swing,XAUUSD:intraday'),
  ('side_guard', 'on'),
  ('side_guard_max', '2')
on conflict (key) do update set value = excluded.value;
