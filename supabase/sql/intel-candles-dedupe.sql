-- AROM INTELLIGENCE · AI Desk v2 Phase 1 · remove repeated candles from public.market_candles
-- Cause: intel-data stored the source label with the spot shift value inside it, e.g.
--   "Binance · XAUT/USDT shifted to spot (gold-api.com, +12.34)". The value changes every run, so the unique key
--   (symbol, tf, source, t) never matched and the same bar was stored again every minute (≈421k rows for ≈7.6k real bars).
-- Fix: intel-data now stores one stable label ("... shifted to spot"). This script keeps the FIRST stored copy of each bar
-- (earliest fetched_at = what the engine saw when the bar closed), deletes the later copies and rewrites the label.
-- Run once, AFTER the new intel-data is deployed. Safe to run again (the second run changes nothing).

begin;

with n as (
  select id, symbol, tf, t, fetched_at,
         regexp_replace(source, ' \((gold-api\.com|SiftingIO)[^)]*\)', '') as ns
  from public.market_candles
), r as (
  select id, row_number() over (partition by symbol, tf, t, ns order by fetched_at, id) as rn from n
)
delete from public.market_candles m using r where m.id = r.id and r.rn > 1;

update public.market_candles
   set source = regexp_replace(source, ' \((gold-api\.com|SiftingIO)[^)]*\)', '')
 where source ~ ' \((gold-api\.com|SiftingIO)';

commit;

-- check: every (symbol, tf, source, t) should now appear once
-- select tf, source, count(*) rows, count(distinct t) bars from public.market_candles group by 1, 2 order by 1, 2;
