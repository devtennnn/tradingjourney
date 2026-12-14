-- AROM Market Brain: signal GENERATION backtest (research only, never shown to members).
-- Filled by the ai-brain edge function (?genbuild / ?gen); read by ?genreport. Service role only.
create table if not exists public.ai_brain_gen (
  id bigint generated always as identity primary key,
  run text not null,
  t bigint not null,                 -- decision time (unix s, close of an M15 candle)
  prompt text not null,              -- anonymised market read the panel sees
  fut jsonb not null,                -- next 96 M15 candles [h,l,c] in ATR units from the entry (outcome only, never in the prompt)
  cost_atr numeric not null,         -- spread in ATR units
  part int,                          -- build slice (the edge function builds a run in parts)
  trend jsonb,                       -- H4 / H1 / M15 trend at t (for the baselines)
  votes jsonb not null default '{}', -- model -> {verdict buy|sell|none|error, sl_atr, tp_r, p, reason, cost}
  updated_at timestamptz default now()
);
create index if not exists ai_brain_gen_run_t on public.ai_brain_gen (run, t);
alter table public.ai_brain_gen enable row level security;
revoke all on public.ai_brain_gen from anon, authenticated;
