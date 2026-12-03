-- AROM INTELLIGENCE · Phase 7 · decisions (one per orchestrator session) and signals (deduplicated setups with a lifecycle).
-- Server-only (RLS on, no policies, revoked from anon / authenticated). Nothing here is executed: PENDING_RISK waits for Phase 8.

create table if not exists public.intel_decisions (
  id              uuid primary key default gen_random_uuid(),
  analysis_id     uuid not null references public.market_analyses (id) on delete cascade,
  at              timestamptz not null default now(),
  symbol          text not null,
  decision        text not null check (decision in ('BUY', 'SELL', 'WAIT', 'REJECT', 'SYSTEM_ERROR')),
  setup_decision  text,
  side            text,
  score           integer,
  grade           text check (grade in ('A_PLUS', 'WATCHLIST', 'REJECT')),
  reason          text not null,
  gates           jsonb,
  sides           jsonb,
  plan            jsonb
);
create index if not exists intel_decisions_recent on public.intel_decisions (symbol, at desc);

create table if not exists public.intel_signals (
  id            uuid primary key default gen_random_uuid(),
  symbol        text not null,
  dedupe_key    text not null unique,                 -- symbol | side | setup kind | timeframe | setup time
  decision_id   uuid references public.intel_decisions (id) on delete set null,
  side          text not null check (side in ('BUY', 'SELL')),
  grade         text not null,
  score         integer not null,
  status        text not null check (status in ('PENDING_RISK', 'WATCHLIST', 'BLOCKED', 'INVALIDATED', 'TARGET_PASSED', 'EXPIRED', 'CANCELLED')),
  entry_type    text not null default 'MARKET',
  entry         numeric not null,
  stop          numeric not null,
  tp1           numeric,
  tp            numeric not null,
  rr            numeric not null,
  source        jsonb,
  reason        text,
  failed_gates  jsonb,
  valid_until   timestamptz not null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  closed_note   text
);
create index if not exists intel_signals_open on public.intel_signals (symbol, status, created_at desc);

alter table public.intel_decisions enable row level security;
alter table public.intel_signals   enable row level security;
revoke all on public.intel_decisions, public.intel_signals from anon, authenticated;

select cron.schedule('intel_signals_retention', '55 3 * * *', $$ delete from public.intel_signals where created_at < now() - interval '180 days'; $$);
