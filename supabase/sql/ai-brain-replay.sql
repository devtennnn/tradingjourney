-- AROM Market Brain: historical replay of engine signals through the 5-model AI panel (research only, members never see it).
-- One row per past signal: the brain's market read, the anonymised prompt, the realised R (spread charged) and each model's vote.
create table if not exists public.ai_brain_replay (
  id text primary key,
  run text not null,
  mode text, side text, t bigint, res text,
  r numeric, net numeric,
  read jsonb, prompt text not null,
  votes jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
create index if not exists ai_brain_replay_run_t on public.ai_brain_replay (run, t);
alter table public.ai_brain_replay enable row level security;   -- no policies: service role only
revoke all on public.ai_brain_replay from anon, authenticated;
