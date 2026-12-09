-- AURUM ENGINE · migration 0001 · foundation schema.
-- Everything lives in its own schema `aurum`, so nothing collides with the AROM TRADE tables in `public`.
-- Reused from `public` (not duplicated): profiles (plans, is_admin), payments (KHQR billing), trades (journal),
-- notifications, audit_log, market_candles / market_ticks / market_sessions / economic_events (collected every minute
-- by the existing intel-data job). See aurum/docs/ARCHITECTURE.md §4.
--
-- Access model: the schema is NOT exposed through the Supabase REST API; only the AURUM API (server-side role)
-- reads and writes it. RLS is still enabled on every table (defence in depth); member-owned rows get owner policies.
-- Idempotent: safe to run twice.

create schema if not exists aurum;
revoke all on schema aurum from public, anon, authenticated;

-- ---------------------------------------------------------------- plans → limits (admin-editable)
create table if not exists aurum.plan_entitlements (
  plan                   text primary key check (plan in ('free', 'premium', 'elite', 'ultra')),
  daily_analyses         integer not null check (daily_analyses >= 0),
  daily_backtests        integer not null check (daily_backtests >= 0),
  signal_history_days    integer not null check (signal_history_days >= 0),
  news_intelligence      boolean not null default false,
  performance_analytics  boolean not null default false,
  strategy_lab           boolean not null default false,
  advanced_risk          boolean not null default false,
  priority               integer not null default 0,
  updated_at             timestamptz not null default now()
);
insert into aurum.plan_entitlements values
  ('free',    3,   0,  7,   false, false, false, false, 0, now()),
  ('premium', 10,  0,  30,  true,  true,  false, false, 1, now()),
  ('elite',   50,  10, 365, true,  true,  true,  true,  2, now()),
  ('ultra',   200, 50, 365, true,  true,  true,  true,  3, now())
on conflict (plan) do nothing;

-- ---------------------------------------------------------------- engine configuration
create table if not exists aurum.engine_config (               -- key / value, e.g. decision weights, hard-rule thresholds
  key         text primary key,
  value       jsonb not null,
  updated_at  timestamptz not null default now(),
  updated_by  uuid
);
insert into aurum.engine_config (key, value) values
  ('decision_weights', '{"market_structure":20,"liquidity":20,"entry_confirmation":20,"mtf_alignment":15,"risk_reward":15,"news_session":10}'),
  ('hard_rules', '{"min_risk_reward":1.5,"max_spread_usd":0.60,"max_data_lag_s":{"M5":420,"M15":1200,"H1":4200,"H4":15000,"D1":90000},"news_lock_minutes":30,"min_score":70}')
on conflict (key) do nothing;

create table if not exists aurum.agent_configs (
  id          text primary key,                                -- chief, structure, ict_smc, technical, fundamental, session, strategy, risk, validation
  name        text not null,
  kind        text not null check (kind in ('deterministic', 'llm')),
  enabled     boolean not null default true,
  timeout_ms  integer not null default 5000 check (timeout_ms between 100 and 60000),
  params      jsonb not null default '{}',
  updated_at  timestamptz not null default now()
);
insert into aurum.agent_configs (id, name, kind) values
  ('chief', 'Chief Decision Agent', 'deterministic'),
  ('structure', 'Market Structure Agent', 'deterministic'),
  ('ict_smc', 'ICT / SMC Agent', 'deterministic'),
  ('technical', 'Technical Analysis Agent', 'deterministic'),
  ('fundamental', 'Fundamental Agent', 'deterministic'),
  ('session', 'Session Agent', 'deterministic'),
  ('strategy', 'Strategy Agent', 'deterministic'),
  ('risk', 'Risk Agent', 'deterministic'),
  ('validation', 'Validation Agent', 'deterministic')
on conflict (id) do nothing;

create table if not exists aurum.strategies (
  id          text not null,
  version     integer not null default 1,
  name        text not null,
  family      text not null check (family in ('ict', 'smc', 'trend', 'reversal')),
  params      jsonb not null default '{}',
  enabled     boolean not null default false,                  -- nothing is live until its backtest is reviewed
  notes       text,
  created_at  timestamptz not null default now(),
  primary key (id, version)
);

-- ---------------------------------------------------------------- analysis runs and agent outputs
create table if not exists aurum.analysis_runs (
  id             uuid primary key default gen_random_uuid(),
  requested_by   uuid,                                          -- null = scheduled system run
  instrument     text not null default 'XAUUSD' check (instrument = 'XAUUSD'),
  status         text not null check (status in ('QUEUED', 'RUNNING', 'COMPLETE', 'PARTIAL', 'DATA_UNAVAILABLE', 'ERROR')),
  data_quality   text check (data_quality in ('VERIFIED', 'DEGRADED', 'STALE', 'UNAVAILABLE')),
  input_data_at  timestamptz,                                   -- newest candle the run used
  started_at     timestamptz not null default now(),
  finished_at    timestamptz,
  error          text
);
create index if not exists analysis_runs_recent on aurum.analysis_runs (started_at desc);
create index if not exists analysis_runs_user on aurum.analysis_runs (requested_by, started_at desc);

create table if not exists aurum.agent_results (
  id                 uuid primary key default gen_random_uuid(),
  run_id             uuid not null references aurum.analysis_runs (id) on delete cascade,
  agent              text not null,
  analysis_at        timestamptz not null default now(),
  input_data_at      timestamptz,
  bias               text check (bias in ('BULLISH', 'BEARISH', 'NEUTRAL')),
  conditions         jsonb not null default '[]',
  supporting         jsonb not null default '[]',
  contradicting      jsonb not null default '[]',
  score              numeric check (score between 0 and 100),
  missing            jsonb not null default '[]',
  validation_status  text not null check (validation_status in ('VALID', 'INVALID', 'INSUFFICIENT_DATA', 'ERROR', 'SKIPPED')),
  model              text,                                      -- internal only, never shown to members
  ms                 integer
);
create index if not exists agent_results_run on aurum.agent_results (run_id);

create table if not exists aurum.decisions (                   -- every decision, WAIT included (spec §6 object)
  id           uuid primary key default gen_random_uuid(),
  run_id       uuid references aurum.analysis_runs (id) on delete set null,
  instrument   text not null default 'XAUUSD',
  decision     text not null check (decision in ('BUY', 'SELL', 'WAIT', 'DATA_UNAVAILABLE')),
  timeframe    text not null check (timeframe in ('M5', 'M15', 'H1', 'H4', 'D1')),
  setup_score  integer not null default 0 check (setup_score between 0 and 100),
  payload      jsonb not null,                                  -- the full validated decision object
  created_at   timestamptz not null default now(),
  expires_at   timestamptz
);
create index if not exists decisions_recent on aurum.decisions (created_at desc);

-- ---------------------------------------------------------------- signals: immutable snapshot + append-only updates
create table if not exists aurum.trading_signals (
  id                uuid primary key default gen_random_uuid(),
  decision_id       uuid references aurum.decisions (id) on delete set null,
  run_id            uuid references aurum.analysis_runs (id) on delete set null,
  instrument        text not null default 'XAUUSD',
  direction         text not null check (direction in ('BUY', 'SELL')),
  timeframe         text not null check (timeframe in ('M5', 'M15', 'H1', 'H4', 'D1')),
  entry_low         numeric not null,
  entry_high        numeric not null,
  stop_loss         numeric not null,
  take_profit       numeric[] not null check (cardinality(take_profit) between 1 and 5),
  strategy          text not null,
  setup_score       integer not null check (setup_score between 0 and 100),
  risk_reward       numeric not null check (risk_reward >= 0),
  evidence          jsonb not null,
  invalidation      jsonb not null,
  status            text not null default 'PENDING' check (status in ('PENDING', 'ACTIVE', 'PARTIAL_TP', 'TP_HIT', 'SL_HIT', 'EXPIRED', 'CANCELLED', 'INVALIDATED')),
  created_at        timestamptz not null default now(),
  expires_at        timestamptz not null,
  closed_at         timestamptz,
  result_r          numeric,
  check (entry_low <= entry_high),
  check (expires_at > created_at),
  check ((direction = 'BUY' and stop_loss < entry_low) or (direction = 'SELL' and stop_loss > entry_high))
);
create index if not exists trading_signals_recent on aurum.trading_signals (created_at desc);
create index if not exists trading_signals_open on aurum.trading_signals (status) where status in ('PENDING', 'ACTIVE', 'PARTIAL_TP');

-- the original parameters can never change; only status / close fields move
create or replace function aurum.signals_immutable() returns trigger language plpgsql set search_path = '' as $$
begin
  if (new.instrument, new.direction, new.timeframe, new.entry_low, new.entry_high, new.stop_loss, new.take_profit,
      new.strategy, new.setup_score, new.risk_reward, new.evidence, new.invalidation, new.created_at, new.expires_at,
      new.decision_id, new.run_id)
     is distinct from
     (old.instrument, old.direction, old.timeframe, old.entry_low, old.entry_high, old.stop_loss, old.take_profit,
      old.strategy, old.setup_score, old.risk_reward, old.evidence, old.invalidation, old.created_at, old.expires_at,
      old.decision_id, old.run_id) then
    raise exception 'trading_signals: original signal parameters are immutable';
  end if;
  if old.status in ('TP_HIT', 'SL_HIT', 'EXPIRED', 'CANCELLED', 'INVALIDATED') and new.status is distinct from old.status then
    raise exception 'trading_signals: a closed signal cannot change status';
  end if;
  return new;
end $$;
drop trigger if exists signals_immutable on aurum.trading_signals;
create trigger signals_immutable before update on aurum.trading_signals for each row execute function aurum.signals_immutable();

create table if not exists aurum.signal_updates (
  id         bigint generated always as identity primary key,
  signal_id  uuid not null references aurum.trading_signals (id) on delete cascade,
  status     text not null,
  price      numeric,
  at         timestamptz not null default now(),
  note       text
);
create index if not exists signal_updates_signal on aurum.signal_updates (signal_id, at);

-- ---------------------------------------------------------------- backtests
create table if not exists aurum.backtest_runs (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid,                                           -- null = run by the system / admin research
  strategy_id   text not null,
  strategy_ver  integer not null,
  params        jsonb not null default '{}',
  timeframe     text not null,
  date_from     timestamptz not null,
  date_to       timestamptz not null,
  costs         jsonb not null,                                 -- spread, slippage, commission actually used
  sample        text not null default 'in_sample' check (sample in ('in_sample', 'out_of_sample', 'walk_forward')),
  status        text not null check (status in ('QUEUED', 'RUNNING', 'COMPLETE', 'ERROR')),
  metrics       jsonb,
  data_source   text,
  created_at    timestamptz not null default now(),
  finished_at   timestamptz,
  check (date_to > date_from)
);
create index if not exists backtest_runs_user on aurum.backtest_runs (user_id, created_at desc);

create table if not exists aurum.backtest_trades (
  id          bigint generated always as identity primary key,
  run_id      uuid not null references aurum.backtest_runs (id) on delete cascade,
  direction   text not null check (direction in ('BUY', 'SELL')),
  entry_at    timestamptz not null,
  entry       numeric not null,
  stop_loss   numeric not null,
  take_profit numeric not null,
  exit_at     timestamptz,
  exit        numeric,
  outcome     text check (outcome in ('TP', 'SL', 'TIMEOUT', 'BE')),
  r           numeric,
  costs_r     numeric
);
create index if not exists backtest_trades_run on aurum.backtest_trades (run_id, entry_at);

-- ---------------------------------------------------------------- per-member risk settings and usage
create table if not exists aurum.risk_profiles (
  user_id              uuid primary key,
  broker               text,
  account_currency     text not null default 'USD' check (account_currency ~ '^[A-Z]{3}$'),
  balance              numeric check (balance >= 0),
  risk_pct             numeric not null default 1 check (risk_pct > 0 and risk_pct <= 5),
  max_daily_loss_pct   numeric not null default 3 check (max_daily_loss_pct > 0 and max_daily_loss_pct <= 20),
  max_open_risk_pct    numeric not null default 3 check (max_open_risk_pct > 0 and max_open_risk_pct <= 20),
  max_drawdown_pct     numeric not null default 10 check (max_drawdown_pct > 0 and max_drawdown_pct <= 50),
  contract_size        numeric not null default 100 check (contract_size > 0),   -- broker-specific: oz per 1.00 lot
  tick_size            numeric not null default 0.01 check (tick_size > 0),
  tick_value           numeric not null default 1 check (tick_value > 0),       -- account currency per tick per lot
  digits               integer not null default 2 check (digits between 0 and 5),
  min_lot              numeric not null default 0.01 check (min_lot > 0),
  lot_step             numeric not null default 0.01 check (lot_step > 0),
  updated_at           timestamptz not null default now()
);

create table if not exists aurum.usage_logs (
  id        bigint generated always as identity primary key,
  user_id   uuid,
  kind      text not null check (kind in ('analysis', 'backtest', 'llm')),
  units     integer not null default 1 check (units > 0),
  cost_usd  numeric,
  at        timestamptz not null default now()
);
create index if not exists usage_logs_user_day on aurum.usage_logs (user_id, at desc);

-- ---------------------------------------------------------------- RLS (on everywhere; API role bypasses, members only their own rows)
do $$
declare t text;
begin
  foreach t in array array['plan_entitlements','engine_config','agent_configs','strategies','analysis_runs','agent_results',
                           'decisions','trading_signals','signal_updates','backtest_runs','backtest_trades','risk_profiles','usage_logs']
  loop
    execute format('alter table aurum.%I enable row level security', t);
    execute format('revoke all on aurum.%I from public, anon, authenticated', t);
  end loop;
end $$;

drop policy if exists risk_profiles_owner on aurum.risk_profiles;
create policy risk_profiles_owner on aurum.risk_profiles for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists usage_logs_owner on aurum.usage_logs;
create policy usage_logs_owner on aurum.usage_logs for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists backtest_runs_owner on aurum.backtest_runs;
create policy backtest_runs_owner on aurum.backtest_runs for select to authenticated using (user_id = (select auth.uid()));
