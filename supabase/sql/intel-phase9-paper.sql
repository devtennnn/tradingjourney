-- AROM INTELLIGENCE · Phase 9 · paper execution and trade management. Nothing here reaches a broker.

alter table public.intel_trades
  add column if not exists initial_stop    numeric,
  add column if not exists risk_amount     numeric,
  add column if not exists tick_size       numeric,
  add column if not exists tick_value      numeric,
  add column if not exists commission      numeric not null default 0,
  add column if not exists spread          numeric,
  add column if not exists be_moved        boolean not null default false,
  add column if not exists last_checked_at timestamptz,
  add column if not exists r_multiple      numeric,
  add column if not exists bars_source     text;

-- the database itself allows at most one open trade per mode (the risk engine also checks it)
create unique index if not exists intel_trades_one_open on public.intel_trades (mode) where status = 'OPEN';

-- a signal that became a paper trade
alter table public.intel_signals drop constraint if exists intel_signals_status_check;
alter table public.intel_signals add constraint intel_signals_status_check check (status in
  ('PENDING_RISK', 'WATCHLIST', 'BLOCKED', 'RISK_APPROVED', 'RISK_REJECTED', 'EXECUTED', 'INVALIDATED', 'TARGET_PASSED', 'EXPIRED', 'CANCELLED'));
