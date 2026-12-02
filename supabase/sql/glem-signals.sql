-- AROM AI Signal Engine (Stage 2) history. New tables only: nothing existing is changed. Safe to re-run.
-- Writer: /api/glem-signal?key=<cron_secret>, called every 5 minutes (1 minute after each M5 close) by the cron job below.
-- The first snapshot of a signal is never overwritten; status, result and lifecycle events are appended / updated.
create table if not exists public.glem_signals (
  signal_id        text primary key,
  strategy         text not null default 'AROM_GLEM',
  strategy_version text not null,
  symbol           text not null default 'XAUUSD',
  direction        text not null check (direction in ('BUY', 'SELL')),
  status           text not null,
  score            int,
  entry            numeric,
  stop_loss        numeric,
  take_profit_1    numeric,
  take_profit_2    numeric,
  rr_tp2           numeric,
  confirmations    jsonb,
  rejection_reasons jsonb,
  snapshot         jsonb not null,          -- original setup snapshot (first time seen), never updated
  data_ref         jsonb,                   -- market data reference: as-of candle close, data status, sources
  result           jsonb,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  closed_at        timestamptz
);
create index if not exists glem_signals_created_idx on public.glem_signals (created_at desc);
create index if not exists glem_signals_status_idx on public.glem_signals (status, closed_at);

create table if not exists public.glem_signal_events (
  id          bigserial primary key,
  signal_id   text not null references public.glem_signals (signal_id) on delete cascade,
  status      text not null,
  at          timestamptz not null,         -- close time of the candle that caused the transition
  price       numeric,
  note        text,
  recorded_at timestamptz not null default now(),
  unique (signal_id, status, at)
);
create index if not exists glem_signal_events_sig_idx on public.glem_signal_events (signal_id, at);

alter table public.glem_signals enable row level security;
alter table public.glem_signal_events enable row level security;
-- no public policies: rows are written by the RPC below and read by admins (service role / SQL)

-- write one batch of setups (array of engine summaries); requires the cron secret
create or replace function public.glem_signal_put(p_key text, p_rows jsonb, p_data_ref jsonb)
returns json language plpgsql security definer set search_path = public as $$
declare r jsonb; e jsonb; n_new int := 0; n_ev int := 0; ins int;
begin
  if not spot_secret_ok(p_key) then raise exception 'unauthorized'; end if;
  for r in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    insert into glem_signals (signal_id, strategy, strategy_version, direction, status, score, entry, stop_loss, take_profit_1, take_profit_2, rr_tp2,
                              confirmations, rejection_reasons, snapshot, data_ref, result, closed_at)
    values (r->>'signal_id', coalesce(r->>'strategy', 'AROM_GLEM'), coalesce(r->>'strategy_version', '?'), r->>'direction', r->>'status', (r->>'score')::int,
            (r->>'entry')::numeric, (r->>'stop_loss')::numeric, (r->>'take_profit_1')::numeric, (r->>'take_profit_2')::numeric, (r->>'rr_tp2')::numeric,
            r->'confirmations', r->'reasons', r, p_data_ref, r->'result',
            case when r->'result' is not null and r->'result' <> 'null'::jsonb then to_timestamp((r->'result'->>'closed_at')::bigint) end)
    on conflict (signal_id) do nothing;
    get diagnostics ins = row_count; n_new := n_new + ins;
    update glem_signals set status = r->>'status', rejection_reasons = r->'reasons', result = r->'result', updated_at = now(),
           closed_at = case when r->'result' is not null and r->'result' <> 'null'::jsonb then to_timestamp((r->'result'->>'closed_at')::bigint) else closed_at end
     where signal_id = r->>'signal_id' and status is distinct from r->>'status';
    for e in select * from jsonb_array_elements(coalesce(r->'events', '[]'::jsonb)) loop
      insert into glem_signal_events (signal_id, status, at, price, note)
      values (r->>'signal_id', e->>'status', to_timestamp((e->>'at')::bigint), (e->>'price')::numeric, e->>'note')
      on conflict (signal_id, status, at) do nothing;
      get diagnostics ins = row_count; n_ev := n_ev + ins;
    end loop;
  end loop;
  return json_build_object('new_signals', n_new, 'new_events', n_ev);
end $$;

-- daily risk limit: stop-losses since the start of the trading day (no other data exposed)
create or replace function public.glem_losses_since(p_since timestamptz)
returns int language sql stable security definer set search_path = public as $$
  select count(*)::int from glem_signals where strategy = 'AROM_GLEM' and status = 'STOP_LOSS_HIT' and closed_at >= p_since;
$$;
-- same for the A+ M15-CRT shadow forward test (its own daily-loss lock)
create or replace function public.aplus_losses_since(p_since timestamptz)
returns int language sql stable security definer set search_path = public as $$
  select count(*)::int from glem_signals where strategy = 'AROM_APLUS_M15CRT' and status = 'STOP_LOSS_HIT' and closed_at >= p_since;
$$;

-- the levels recorded when a signal first reached ENTRY_READY (shown by /api/glem-signal instead of a recalculation)
create or replace function public.glem_snapshot(p_id text)
returns json language sql stable security definer set search_path = public as $$
  select json_build_object('signal_id', signal_id, 'entry', entry, 'stop_loss', stop_loss, 'take_profit_1', take_profit_1, 'take_profit_2', take_profit_2, 'created_at', created_at)
  from glem_signals where signal_id = p_id;
$$;
revoke all on function public.glem_snapshot(text) from public;
grant execute on function public.glem_snapshot(text) to anon, authenticated;

revoke all on function public.glem_signal_put(text, jsonb, jsonb), public.glem_losses_since(timestamptz), public.aplus_losses_since(timestamptz) from public;
grant execute on function public.glem_signal_put(text, jsonb, jsonb), public.glem_losses_since(timestamptz), public.aplus_losses_since(timestamptz) to anon, authenticated;

-- last good weekly economic calendar (Forex Factory rate-limits the feed); written by the cron run, read when the feed fails
create table if not exists public.glem_calendar (
  id int primary key default 1 check (id = 1),
  events jsonb not null,
  fetched_at timestamptz not null default now()
);
alter table public.glem_calendar enable row level security;
create or replace function public.glem_calendar_put(p_key text, p_events jsonb)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if not spot_secret_ok(p_key) then raise exception 'unauthorized'; end if;
  if jsonb_typeof(p_events) <> 'array' or jsonb_array_length(p_events) = 0 then return false; end if;
  insert into glem_calendar (id, events, fetched_at) values (1, p_events, now())
  on conflict (id) do update set events = excluded.events, fetched_at = excluded.fetched_at;
  return true;
end $$;
create or replace function public.glem_calendar_get()
returns json language sql stable security definer set search_path = public as $$
  select json_build_object('events', events, 'fetched_at', fetched_at) from glem_calendar where id = 1;
$$;
revoke all on function public.glem_calendar_put(text, jsonb), public.glem_calendar_get() from public;
grant execute on function public.glem_calendar_put(text, jsonb), public.glem_calendar_get() to anon, authenticated;

-- every 5 minutes, 1 minute after each M5 candle closes
select cron.unschedule('arom-glem-signal') where exists (select 1 from cron.job where jobname = 'arom-glem-signal');
select cron.schedule('arom-glem-signal', '1-59/5 * * * *', $c$ select net.http_get(url := 'https://aromx.trade/api/glem-signal?key=' || (select value from public.ai_bot_config where key = 'cron_secret'), timeout_milliseconds := 30000) $c$);
