-- AROM INTELLIGENCE · Phase 8 · risk engine records.
-- Server-only (RLS on, no policies, revoked from anon / authenticated). Nothing here places an order.

-- broker contract specification cache (from mt-price ?spec=1; refreshed when older than 24 h)
create table if not exists public.intel_symbol_specs (
  symbol        text primary key,
  broker        text,
  spec          jsonb not null,
  fetched_at    timestamptz not null default now()
);

-- trades (written by Phase 9 paper execution; read here for open positions, today's loss and the losing streak)
create table if not exists public.intel_trades (
  id            uuid primary key default gen_random_uuid(),
  signal_id     uuid references public.intel_signals (id) on delete set null,
  dedupe_key    text,
  mode          text not null check (mode in ('PAPER_TRADING', 'LIVE_TRADING')),
  symbol        text not null,
  side          text not null check (side in ('BUY', 'SELL')),
  lots          numeric not null,
  entry         numeric not null,
  stop          numeric not null,
  tp            numeric,
  status        text not null check (status in ('OPEN', 'CLOSED', 'CANCELLED')),
  opened_at     timestamptz not null default now(),
  closed_at     timestamptz,
  close_price   numeric,
  close_reason  text,
  pnl           numeric
);
create index if not exists intel_trades_state on public.intel_trades (mode, status, closed_at desc);

-- one row per risk assessment of a signal
create table if not exists public.intel_risk_assessments (
  id            uuid primary key default gen_random_uuid(),
  signal_id     uuid not null references public.intel_signals (id) on delete cascade,
  at            timestamptz not null default now(),
  mode          text not null,
  status        text not null check (status in ('APPROVED', 'REJECTED')),
  failed        jsonb not null default '[]'::jsonb,
  checks        jsonb not null,
  size          jsonb,
  exec          jsonb,
  inputs        jsonb                                   -- spec / quote / account / state used (no secrets)
);
create index if not exists intel_risk_signal on public.intel_risk_assessments (signal_id, at desc);

alter table public.intel_symbol_specs      enable row level security;
alter table public.intel_trades            enable row level security;
alter table public.intel_risk_assessments  enable row level security;
revoke all on public.intel_symbol_specs, public.intel_trades, public.intel_risk_assessments from anon, authenticated;

-- signals gain two risk outcomes
alter table public.intel_signals drop constraint if exists intel_signals_status_check;
alter table public.intel_signals add constraint intel_signals_status_check check (status in
  ('PENDING_RISK', 'WATCHLIST', 'BLOCKED', 'RISK_APPROVED', 'RISK_REJECTED', 'INVALIDATED', 'TARGET_PASSED', 'EXPIRED', 'CANCELLED'));

-- risk settings (owner can change; the code clamps them to the master limits: risk ≤ 1 %, daily loss ≤ 2 %, 1 position, RR ≥ 2)
insert into public.ai_bot_config (key, value) values
  ('intel_trading_mode', 'PAPER_TRADING'),
  ('intel_kill_switch', 'off'),
  ('intel_risk_pct', '0.5'),
  ('intel_max_risk_pct', '1.0'),
  ('intel_daily_loss_pct', '2.0'),
  ('intel_max_positions', '1'),
  ('intel_min_rr', '2'),
  ('intel_max_consec_losses', '3'),
  ('intel_commission_per_lot', '0'),
  ('intel_paper_balance', '10000'),
  ('intel_broker_symbol', 'XAUUSD')
on conflict (key) do nothing;

select cron.schedule('intel_risk_retention', '57 3 * * *', $$ delete from public.intel_risk_assessments where at < now() - interval '180 days'; $$);
