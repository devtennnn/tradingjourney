-- AURUM ENGINE · 0002 · least-privilege database role for the AURUM API (Vercel function).
-- The role is created WITHOUT a password here. The password is set once by the owner, outside git:
--   alter role aurum_api with password '<generated>';
-- and the API connects through the Supabase pooler as aurum_api.<project_ref>.
-- Idempotent: safe to run more than once.

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'aurum_api') then
    create role aurum_api login noinherit nocreatedb nocreaterole connection limit 20;
  end if;
end $$;
alter role aurum_api set statement_timeout = '15s';
alter role aurum_api set idle_in_transaction_session_timeout = '30s';

-- aurum schema: read everything, write only engine output and usage. Config tables stay read-only.
grant usage on schema aurum to aurum_api;
grant select on all tables in schema aurum to aurum_api;
grant insert, update on aurum.analysis_runs, aurum.agent_results, aurum.decisions, aurum.trading_signals,
  aurum.signal_updates, aurum.backtest_runs, aurum.backtest_trades, aurum.risk_profiles, aurum.usage_logs to aurum_api;
grant usage, select on all sequences in schema aurum to aurum_api;

-- public: read the member's plan and the stored market data. Nothing else.
grant usage on schema public to aurum_api;
grant select on public.profiles, public.market_candles, public.market_ticks to aurum_api;

-- RLS is on for all of these; the API is trusted server code that scopes queries by the verified user id itself.
do $$ declare t text; begin
  foreach t in array array['plan_entitlements','engine_config','agent_configs','strategies','analysis_runs','agent_results',
      'decisions','trading_signals','signal_updates','backtest_runs','backtest_trades','risk_profiles','usage_logs'] loop
    execute format('drop policy if exists aurum_api_all on aurum.%I', t);
    execute format('create policy aurum_api_all on aurum.%I for all to aurum_api using (true) with check (true)', t);
  end loop;
  foreach t in array array['profiles','market_candles','market_ticks'] loop
    execute format('drop policy if exists aurum_api_read on public.%I', t);
    execute format('create policy aurum_api_read on public.%I for select to aurum_api using (true)', t);
  end loop;
end $$;
