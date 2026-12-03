-- AROM INTELLIGENCE · Phase 2 · Market Data Engine tables
-- Written only by the intel-data edge function (service role). No client can read or write them directly:
-- RLS is on with NO policies; the dashboard reads through authenticated edge functions. Times are UTC (timestamptz).

create table if not exists public.market_candles (
  id          uuid primary key default gen_random_uuid(),
  symbol      text        not null,
  tf          integer     not null check (tf in (60, 300, 900, 3600, 14400)),   -- seconds
  t           timestamptz not null,                                              -- bar open time
  o numeric not null, h numeric not null, l numeric not null, c numeric not null,
  v           numeric,                                                           -- tick volume when the source has it
  source      text        not null,
  fetched_at  timestamptz not null default now(),
  constraint market_candles_ohlc check (l <= h and h >= greatest(o, c) and l <= least(o, c) and l > 0),
  unique (symbol, tf, source, t)
);
create index if not exists market_candles_lookup on public.market_candles (symbol, tf, t desc);

create table if not exists public.market_ticks (            -- sampled broker quotes (one per collection run), not every tick
  id          uuid primary key default gen_random_uuid(),
  symbol      text        not null,
  source      text        not null,
  t           timestamptz not null,                          -- quote time from the source
  bid numeric not null, ask numeric not null,
  spread      numeric generated always as (ask - bid) stored,
  lag_s       integer,
  received_at timestamptz not null default now(),
  unique (symbol, source, t)
);
create index if not exists market_ticks_lookup on public.market_ticks (symbol, t desc);

create table if not exists public.market_sessions (          -- one validated snapshot per run: status, issues, per-timeframe freshness
  id          uuid primary key default gen_random_uuid(),
  symbol      text        not null,
  checked_at  timestamptz not null default now(),
  status      text        not null check (status in ('OK', 'DEGRADED', 'MARKET_CLOSED', 'DATA_UNAVAILABLE')),
  session     text,
  price numeric, bid numeric, ask numeric, spread numeric,
  price_source text,
  snapshot    jsonb       not null
);
create index if not exists market_sessions_lookup on public.market_sessions (symbol, checked_at desc);

create table if not exists public.economic_events (          -- filled in Phase 5 (news engine)
  id           uuid primary key default gen_random_uuid(),
  source       text        not null,
  event_key    text        not null,
  title        text        not null,
  country      text, currency text,
  impact       text check (impact in ('low', 'medium', 'high')),
  scheduled_at timestamptz not null,
  actual text, forecast text, previous text,
  updated_at   timestamptz not null default now(),
  unique (source, event_key)
);
create index if not exists economic_events_time on public.economic_events (scheduled_at);

create table if not exists public.system_events (            -- audit / health log for every engine
  id             uuid primary key default gen_random_uuid(),
  at             timestamptz not null default now(),
  component      text        not null,                        -- e.g. market_data, orchestrator, risk, execution
  level          text        not null check (level in ('info', 'warn', 'error', 'critical')),
  code           text        not null,
  message        text,
  detail         jsonb,
  correlation_id uuid
);
create index if not exists system_events_recent on public.system_events (component, code, at desc);

alter table public.market_candles  enable row level security;
alter table public.market_ticks    enable row level security;
alter table public.market_sessions enable row level security;
alter table public.economic_events enable row level security;
alter table public.system_events   enable row level security;
revoke all on public.market_candles, public.market_ticks, public.market_sessions, public.economic_events, public.system_events from anon, authenticated;

-- retention: ticks and run snapshots 14 days, M1 candles 90 days (higher timeframes are kept)
select cron.schedule('intel_data_retention', '40 3 * * *', $$
  delete from public.market_ticks    where t < now() - interval '14 days';
  delete from public.market_sessions where checked_at < now() - interval '14 days';
  delete from public.market_candles  where tf = 60 and t < now() - interval '90 days';
  delete from public.system_events   where level = 'info' and at < now() - interval '30 days';
$$);

-- collection every minute (the function itself is deployed with verify_jwt = false and checks the cron key)
select cron.schedule('intel-data-collect', '* * * * *', $$
  select net.http_get(url := 'https://sksvwikfyrdhgjngekqp.supabase.co/functions/v1/intel-data?run=collect',
    headers := jsonb_build_object('x-cron-key', (select value from public.ai_bot_config where key = 'cron_secret')), timeout_milliseconds := 50000);
$$);
