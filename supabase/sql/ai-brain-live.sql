-- AI vote badge on the AI Desk: the 5-model panel's vote on each POSTED gold signal.
-- Information only: it never blocks, changes or delays a signal. Written by ai-brain ?live=1 (cron arom-brain-live).
create table if not exists public.ai_brain_live (
  signal_id bigint primary key references public.ai_signals(id) on delete cascade,
  votes jsonb not null default '{}'::jsonb,   -- per model {verdict,p,reason,...}: server only, never sent to the browser
  takes int,
  answered int not null default 0,
  avg_p int,
  note text,
  created_at timestamptz not null default now()
);
alter table public.ai_brain_live enable row level security;
revoke all on public.ai_brain_live from anon, authenticated;

-- my_signal_feed: same as before + "ai" {takes, of} for signals the viewer can open (>= 3 models answered).
create or replace function public.my_signal_feed()
 returns json
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare uid uuid := auth.uid(); el boolean;
begin
  if uid is null then return json_build_object('error', 'not_authenticated'); end if;
  el := public.is_elite(uid);
  return json_build_object('elite', el, 'left', coalesce((select bonus_signals from public.profiles where id = uid), 0),
    'items', coalesce((select json_agg(x order by x.t desc) from (
      select s.id, s.symbol, coalesce(s.mode, 'scalp') as mode, s.t, s.status, s.result,
        (el or u.signal_key is not null) as open,
        case when el or u.signal_key is not null then s.side end as side,
        case when el or u.signal_key is not null then s.entry end as entry,
        case when el or u.signal_key is not null then s.sl end as sl,
        case when el or u.signal_key is not null then s.tp1 end as tp1,
        case when el or u.signal_key is not null then s.tp2 end as tp2,
        case when el or u.signal_key is not null then s.tp3 end as tp3,
        case when el or u.signal_key is not null then
          (select json_build_object('takes', b.takes, 'of', b.answered) from public.ai_brain_live b
            where b.signal_id = s.id and b.answered >= 3) end as ai
      from public.ai_signals s left join public.signal_unlocks u on u.user_id = uid and u.signal_key = s.id::text
      where to_timestamp(s.t) > now() - interval '48 hours' and s.tg_message_id is not null order by s.t desc limit 30) x), '[]'::json));
end $function$;

-- cron (after the ai-brain redeploy):
-- select cron.schedule('arom-brain-live', '*/2 * * * *', $$select net.http_get(
--   'https://sksvwikfyrdhgjngekqp.supabase.co/functions/v1/ai-brain?live=1',
--   headers := jsonb_build_object('x-cron-key', (select value from public.ai_bot_config where key = 'cron_secret')),
--   timeout_milliseconds := 60000)$$);
