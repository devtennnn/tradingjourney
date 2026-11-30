-- Central spot price from SiftingIO. ONE caller only: the cron job below asks the Vercel route /api/spot-refresh (which holds the
-- SiftingIO key in its env) every 5 minutes; that route writes the answer here through spot_put(). /api/live and /api/candles only READ
-- this table, so the number of SiftingIO calls no longer depends on visitors, panels or server instances:
-- 12 calls an hour for gold, none while the gold market is closed (about 6,500 a month, under the Free plan's 10,000).
-- To go faster after upgrading the plan, change the cron schedule only. Safe to re-run.
create table if not exists public.spot_prices (
  sym text primary key,
  price numeric not null,
  price_at timestamptz not null,           -- trade time from the provider
  source text not null default 'SiftingIO',
  fetched_at timestamptz not null default now(),
  quota_limit int, quota_remaining int,    -- from the provider's response headers
  status text
);
alter table public.spot_prices enable row level security;
drop policy if exists spot_prices_read on public.spot_prices;
create policy spot_prices_read on public.spot_prices for select to anon, authenticated using (true);

-- the route proves it was called by our cron with the same secret the other jobs use
create or replace function public.spot_secret_ok(p_key text) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(p_key, '') <> '' and p_key = (select value from ai_bot_config where key = 'cron_secret');
$$;
create or replace function public.spot_put(p_key text, p_sym text, p_price numeric, p_at timestamptz, p_limit int, p_remaining int, p_status text)
returns json language plpgsql security definer set search_path = public as $$
begin
  if not spot_secret_ok(p_key) then raise exception 'unauthorized'; end if;
  if p_sym !~ '^[A-Z]{6}$' then raise exception 'bad symbol'; end if;
  if p_price is null then   -- failed call: keep the last good price, record the status / quota only
    update spot_prices set status = left(p_status, 80), fetched_at = now(), quota_limit = coalesce(p_limit, quota_limit), quota_remaining = coalesce(p_remaining, quota_remaining) where sym = p_sym;
    return json_build_object('ok', true, 'stored', false);
  end if;
  if p_price <= 0 then raise exception 'bad price'; end if;
  insert into spot_prices (sym, price, price_at, fetched_at, quota_limit, quota_remaining, status)
  values (p_sym, p_price, p_at, now(), p_limit, p_remaining, left(p_status, 80))
  on conflict (sym) do update set price = excluded.price, price_at = excluded.price_at, fetched_at = now(),
    quota_limit = excluded.quota_limit, quota_remaining = excluded.quota_remaining, status = excluded.status;
  return json_build_object('ok', true, 'stored', true);
end $$;
revoke all on function public.spot_secret_ok(text), public.spot_put(text, text, numeric, timestamptz, int, int, text) from public;
grant execute on function public.spot_secret_ok(text), public.spot_put(text, text, numeric, timestamptz, int, int, text) to anon, authenticated;

-- every 5 minutes (the route itself skips the call while the gold market is closed)
select cron.unschedule('arom-spot-refresh') where exists (select 1 from cron.job where jobname = 'arom-spot-refresh');
select cron.schedule('arom-spot-refresh', '*/5 * * * *', $c$ select net.http_get(url := 'https://aromx.trade/api/spot-refresh?key=' || (select value from public.ai_bot_config where key = 'cron_secret'), timeout_milliseconds := 10000) $c$);
