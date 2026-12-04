-- Track record counts every signal the Telegram bot actually posted (tg_message_id set), whatever its mode.
-- Before: only scalp / intraday / swing and modes flagged feat.beta, so posted modes such as m5 were left out.
-- The old rule stays in the filter (nothing that was counted before drops out); shadow research is still excluded.
-- R per mode now follows each mode's plan (engine MODES rr): 1R/2R for scalp, m5, intraday_srb; 2R/2R for intraday_lbo,
-- intraday_ictc, swing_pdb (market exit at TP); 1.5R/3R other intraday; 2R/4R other swing. Before spread and fees.

create or replace function public.sig_rr(p_mode text, p_k int)
returns numeric language sql immutable set search_path = public as $$
  select case
    when p_mode in ('intraday_lbo', 'intraday_ictc', 'swing_pdb') then 2
    when p_mode in ('scalp', 'm5', 'intraday_srb', 'btcx', 'sweep') then p_k
    when p_mode like 'intraday%' then 1.5 * p_k
    when p_mode like 'swing%' then 2 * p_k
    else p_k end::numeric
$$;

create or replace function public.signal_track_record(p_days int default 30)
returns json language sql stable security definer set search_path = public as $$
  with base as (
    select symbol, mode, side, t, result, coalesce(hits, 0) as hits, sig_rr(mode, 1) as rr1, sig_rr(mode, 2) as rr2
    from ai_signals
    where (mode in ('scalp', 'intraday', 'swing') or coalesce((feat->>'beta')::boolean, false) or tg_message_id is not null)
      and status = 'closed' and coalesce((feat->>'shadow')::boolean, false) = false
      and to_timestamp(t) >= now() - make_interval(days => least(greatest(coalesce(p_days, 30), 1), 365))
  ), r as (
    select *, case when result = 'sl' then -1.0
                   when result in ('expired', 'unknown', 'withdrawn') or result is null then 0.0
                   when hits >= 2 then (rr1 + rr2) / 2.0
                   when hits = 1 then rr1 / 2.0 else 0.0 end as rv
    from base
  ), g as (
    select symbol, mode, count(*) as n, count(*) filter (where rv > 0) as wins, count(*) filter (where rv < 0) as losses,
      round(avg(rv)::numeric, 2) as avg_r, round(sum(rv)::numeric, 1) as total_r
    from r group by symbol, mode
  )
  select json_build_object(
    'days', least(greatest(coalesce(p_days, 30), 1), 365),
    'since', (select min(to_timestamp(t)) from r),
    'generated_at', now(),
    'total', (select json_build_object('n', count(*), 'wins', count(*) filter (where rv > 0), 'losses', count(*) filter (where rv < 0),
                                        'avg_r', round(avg(rv)::numeric, 2), 'total_r', round(sum(rv)::numeric, 1)) from r),
    'rows', coalesce((select json_agg(g order by g.mode, g.symbol) from g), '[]'::json),
    'recent', coalesce((select json_agg(x) from (select symbol, mode, side, t, result, round(rv::numeric, 2) as r from r order by t desc limit 12) x), '[]'::json),
    'open', (select count(*) from ai_signals where (mode in ('scalp', 'intraday', 'swing') or coalesce((feat->>'beta')::boolean, false) or tg_message_id is not null)
               and status = 'open' and coalesce((feat->>'shadow')::boolean, false) = false)
  );
$$;

create or replace function public.signal_track_record2(p_days integer default 90, p_symbol text default 'XAUUSD')
returns json language sql stable security definer set search_path = public as $$
  with base as (
    select symbol, mode, side, t, result, coalesce(hits, 0) as hits, sig_rr(mode, 1) as rr1, sig_rr(mode, 2) as rr2
    from ai_signals
    where (mode in ('scalp', 'intraday', 'swing') or coalesce((feat->>'beta')::boolean, false) or tg_message_id is not null)
      and coalesce((feat->>'shadow')::boolean, false) = false and status = 'closed'
      and (p_symbol is null or symbol = p_symbol)
      and to_timestamp(t) >= now() - make_interval(days => least(greatest(coalesce(p_days, 90), 1), 365))
  ), r as (
    select *, case when result = 'sl' then -1.0
                   when result in ('expired', 'unknown', 'withdrawn') or result is null then 0.0
                   when hits >= 2 then (rr1 + rr2) / 2.0
                   when hits = 1 then rr1 / 2.0 else 0.0 end as rv
    from base
  ), seq as (
    select *, sum(rv) over (order by t, mode) as eq, row_number() over (order by t, mode) as k from r
  ), runs as (
    select sign(rv) as s, count(*) as len from (
      select rv, k - row_number() over (partition by sign(rv) order by k) as grp from seq) x
    group by sign(rv), grp
  )
  select json_build_object(
    'days', least(greatest(coalesce(p_days, 90), 1), 365), 'symbol', p_symbol,
    'since', (select min(to_timestamp(t)) from r), 'generated_at', now(),
    'total', (select json_build_object('n', count(*), 'wins', count(*) filter (where rv > 0), 'losses', count(*) filter (where rv < 0),
                'avg_r', round(coalesce(avg(rv), 0)::numeric, 2), 'total_r', round(coalesce(sum(rv), 0)::numeric, 1),
                'pf', case when sum(-rv) filter (where rv < 0) > 0 then round((sum(rv) filter (where rv > 0) / sum(-rv) filter (where rv < 0))::numeric, 2) end,
                'best', round(coalesce(max(rv), 0)::numeric, 2)) from r),
    'streak', json_build_object('win', coalesce((select max(len) from runs where s > 0), 0), 'loss', coalesce((select max(len) from runs where s < 0), 0)),
    'max_dd', (select round(coalesce(max(peak - eq), 0)::numeric, 1) from (select eq, greatest(0, max(eq) over (order by k)) as peak from seq) d),
    'rows', coalesce((select json_agg(g order by g.total_r desc) from (
        select symbol, mode, count(*) as n, count(*) filter (where rv > 0) as wins, count(*) filter (where rv < 0) as losses,
          round(avg(rv)::numeric, 2) as avg_r, round(sum(rv)::numeric, 1) as total_r from r group by symbol, mode) g), '[]'::json),
    'months', coalesce((select json_agg(m order by m.month) from (
        select to_char(to_timestamp(t) at time zone 'Asia/Phnom_Penh', 'YYYY-MM') as month, count(*) as n, count(*) filter (where rv > 0) as wins,
          round(sum(rv)::numeric, 1) as total_r from r group by 1) m), '[]'::json),
    'curve', coalesce((select json_agg(json_build_array(t, round(eq::numeric, 2)) order by k) from seq), '[]'::json),
    'recent', coalesce((select json_agg(x) from (select symbol, mode, side, t, result, round(rv::numeric, 2) as r from r order by t desc limit 15) x), '[]'::json),
    'open', (select count(*) from ai_signals where (mode in ('scalp', 'intraday', 'swing') or coalesce((feat->>'beta')::boolean, false) or tg_message_id is not null)
               and coalesce((feat->>'shadow')::boolean, false) = false and status = 'open' and (p_symbol is null or symbol = p_symbol))
  );
$$;
