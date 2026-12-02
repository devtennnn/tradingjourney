-- Admin → GLEM Forward Test tab: signals stored by /api/glem-signal (cron arom-glem-signal), their lifecycle events,
-- a summary and the health of the cron / calendar. Admin only (admin_guard). Safe to re-run.
-- p_strategy: 'AROM_GLEM' (default) or 'AROM_APLUS_M15CRT' (A+ ICT + CRT shadow forward test)
drop function if exists public.admin_glem_list(int);
create or replace function public.admin_glem_list(p_days int default 30, p_strategy text default 'AROM_GLEM')
returns json language plpgsql stable security definer set search_path = public as $f$
declare out json; since timestamptz := now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 365)));
begin
  perform public.admin_guard();
  select json_build_object(
    'since', since,
    'signals', coalesce((select json_agg(x order by x.created_at desc) from (
        select s.signal_id, s.direction, s.status, s.score, s.entry, s.stop_loss, s.take_profit_1, s.take_profit_2, s.rr_tp2,
               s.rejection_reasons, s.result, s.created_at, s.updated_at, s.closed_at,
               s.snapshot->'sweep' as sweep, s.snapshot->'fvg' as fvg, s.snapshot->'mss' as mss, s.snapshot->>'bias' as bias,
               s.snapshot->'score_breakdown' as score_breakdown, s.snapshot->'opposing_liquidity' as opposing_liquidity,
               coalesce((select json_agg(json_build_object('status', e.status, 'at', e.at, 'price', e.price, 'note', e.note) order by e.at, e.id)
                         from glem_signal_events e where e.signal_id = s.signal_id), '[]'::json) as events
        from glem_signals s where s.created_at >= since and s.strategy = coalesce(p_strategy, 'AROM_GLEM') order by s.created_at desc limit 300) x), '[]'::json),
    'summary', (select json_build_object(
        'total', count(*),
        'wins', count(*) filter (where status = 'TARGET_HIT'),
        'losses', count(*) filter (where status = 'STOP_LOSS_HIT'),
        'active', count(*) filter (where status = 'SIGNAL_ACTIVE'),
        'waiting', count(*) filter (where status in ('ENTRY_READY', 'WAITING_CONFIRMATION', 'SETUP_DETECTED')),
        'expired', count(*) filter (where status = 'EXPIRED'),
        'invalidated', count(*) filter (where status = 'INVALIDATED'),
        'other_exits', count(*) filter (where status in ('BREAKEVEN_EXIT', 'TIME_EXIT')),
        'tp1_hit', count(*) filter (where (result->>'tp1_hit')::boolean is true),
        'net_r', round(coalesce(sum((result->>'r')::numeric), 0), 2))
      from glem_signals where created_at >= since and strategy = coalesce(p_strategy, 'AROM_GLEM')),
    'cron', (select json_build_object('last_run', max(d.start_time), 'ok_24h', count(*) filter (where d.status = 'succeeded' and d.start_time > now() - interval '24 hours'),
                                      'failed_24h', count(*) filter (where d.status <> 'succeeded' and d.start_time > now() - interval '24 hours'))
             from cron.job j join cron.job_run_details d on d.jobid = j.jobid where j.jobname = 'arom-glem-signal'),
    'calendar', (select json_build_object('fetched_at', fetched_at, 'events', jsonb_array_length(events)) from glem_calendar where id = 1)
  ) into out;
  return out;
end $f$;
revoke all on function public.admin_glem_list(int, text) from public;
grant execute on function public.admin_glem_list(int, text) to authenticated;
