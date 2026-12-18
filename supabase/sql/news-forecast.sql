-- News Forecast (/news, Forecast tab): what prediction markets expect for the next NFP, CPI and Fed decision.
-- Filled every 15 minutes by the news-forecast edge function (service role). One row per series.
create table if not exists public.news_forecast (
  series     text primary key,          -- KXPAYROLLS | KXCPI | KXFEDDECISION
  event      text not null,             -- Kalshi event ticker
  title      text not null default '',
  release_at timestamptz not null,
  payload    jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.news_forecast enable row level security;   -- no policies: only the service role and the RPC below read it
revoke all on public.news_forecast from anon, authenticated;

-- Everyone sees which events are coming and when; the numbers are for paid members (PRO, Elite, ULTRA, admin).
create or replace function public.news_forecast()
returns jsonb language sql stable security definer set search_path to 'public' as $$
  select jsonb_build_object(
    'unlocked', coalesce(public.is_premium(auth.uid()), false),
    'events', coalesce(jsonb_agg(
      jsonb_build_object('series', f.series, 'event', f.event, 'release_at', f.release_at, 'updated_at', f.updated_at)
      || case when coalesce(public.is_premium(auth.uid()), false) then jsonb_build_object('data', f.payload) else '{}'::jsonb end
      order by f.release_at), '[]'::jsonb))
  from public.news_forecast f
  where f.release_at > now() - interval '2 hours';
$$;
revoke all on function public.news_forecast() from public;
grant execute on function public.news_forecast() to anon, authenticated;

-- cron (every 15 minutes):
-- select cron.schedule('arom-news-forecast', '*/15 * * * *', $c$select net.http_get(url := 'https://sksvwikfyrdhgjngekqp.supabase.co/functions/v1/news-forecast', headers := jsonb_build_object('x-cron-key', (select value from public.ai_bot_config where key = 'cron_secret')), timeout_milliseconds := 25000)$c$);
