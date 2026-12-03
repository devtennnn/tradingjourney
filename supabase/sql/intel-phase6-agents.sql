-- AROM INTELLIGENCE · Phase 6 · agents + orchestrator records.
-- Server-only tables (RLS on, no policies, revoked from anon / authenticated): members read them through intel-orchestrator.

create table if not exists public.ai_agents (                 -- registry: which agents exist and whether they run
  id          text primary key,
  name        text not null,
  role        text not null,
  kind        text not null check (kind in ('deterministic', 'llm')),
  enabled     boolean not null default true,
  timeout_ms  integer not null default 5000,
  updated_at  timestamptz not null default now()
);

create table if not exists public.market_analyses (           -- one orchestrator session (id = correlation id)
  id              uuid primary key default gen_random_uuid(),
  symbol          text not null,
  at              timestamptz not null default now(),
  snapshot_at     timestamptz,
  status          text not null check (status in ('COMPLETE', 'PARTIAL', 'DATA_UNAVAILABLE', 'SYSTEM_ERROR')),
  data_status     text,
  news_state      text,
  price           numeric,
  agreement       jsonb,
  blocking        jsonb,
  candidates      integer not null default 0,
  review          jsonb,                                        -- the AI reviewer's validated reading, null when it did not run
  cost_usd        numeric,                                      -- sum of costs the gateway reported (null = none reported)
  ms              integer
);
create index if not exists market_analyses_recent on public.market_analyses (symbol, at desc);

create table if not exists public.agent_runs (
  id           uuid primary key default gen_random_uuid(),
  analysis_id  uuid not null references public.market_analyses (id) on delete cascade,
  agent        text not null,
  kind         text not null check (kind in ('deterministic', 'llm')),
  model        text,                                          -- internal only, never shown to members
  status       text not null check (status in ('OK', 'DEGRADED', 'NO_DATA', 'SKIPPED', 'TIMEOUT', 'ERROR', 'SCHEMA_REJECTED')),
  started_at   timestamptz not null default now(),
  ms           integer,
  tokens_in    integer,
  tokens_out   integer,
  cost_usd     numeric,
  error        text,
  output       jsonb
);
create index if not exists agent_runs_analysis on public.agent_runs (analysis_id);
create index if not exists agent_runs_agent on public.agent_runs (agent, started_at desc);

create table if not exists public.agent_findings (
  id           uuid primary key default gen_random_uuid(),
  analysis_id  uuid not null references public.market_analyses (id) on delete cascade,
  run_id       uuid references public.agent_runs (id) on delete cascade,
  agent        text not null,
  kind         text not null,
  side         text,
  tf           text,
  level        numeric,
  t            timestamptz,
  evidence     text,
  invalidation jsonb,
  candidate    boolean not null default false
);
create index if not exists agent_findings_analysis on public.agent_findings (analysis_id);

alter table public.ai_agents       enable row level security;
alter table public.market_analyses enable row level security;
alter table public.agent_runs      enable row level security;
alter table public.agent_findings  enable row level security;
revoke all on public.ai_agents, public.market_analyses, public.agent_runs, public.agent_findings from anon, authenticated;

insert into public.ai_agents (id, name, role, kind, enabled, timeout_ms) values
  ('market_data', 'Market data',     'is the data usable (gate)',                         'deterministic', true,  2000),
  ('structure',   'Market structure','top-down H4 → H1 → M15 → M5 trend and breaks',     'deterministic', true,  2000),
  ('quant',       'Quant',           'EMA stack, RSI, volatility, candle patterns',       'deterministic', true,  2000),
  ('smc',         'ICT / SMC',       'setup candidates, zones near price, sweeps',        'deterministic', true,  2000),
  ('crt',         'CRT',             'Candle Range Theory plans',                         'deterministic', true,  2000),
  ('news',        'News',            'economic calendar and headline gate',               'deterministic', true,  2000),
  ('reviewer',    'AI reviewer',     'interprets the findings; schema-checked; no orders', 'llm',          false, 30000)
on conflict (id) do nothing;

-- reviewer limits (owner can change): models (internal), cooldown, daily caps
insert into public.ai_bot_config (key, value) values
  ('intel_review_models', 'deepseek/deepseek-v4.1-flash-1017,google/gemini-3.8-flash'),
  ('intel_review_cooldown_min', '15'),
  ('intel_review_daily_max', '40'),
  ('intel_review_daily_usd', '1.00')
on conflict (key) do nothing;

-- retention: 30 days of analyses (runs and findings cascade)
select cron.schedule('intel_analyses_retention', '50 3 * * *', $$ delete from public.market_analyses where at < now() - interval '30 days'; $$);

-- after intel-orchestrator is deployed (verify_jwt = false): one analysis session every 5 minutes
-- select cron.schedule('intel-orchestrator-run', '*/5 * * * *', $$
--   select net.http_get(url := 'https://sksvwikfyrdhgjngekqp.supabase.co/functions/v1/intel-orchestrator?run=1',
--     headers := jsonb_build_object('x-cron-key', (select value from public.ai_bot_config where key = 'cron_secret')), timeout_milliseconds := 60000);
-- $$);
