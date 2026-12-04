-- Send the cron key in the x-cron-key header instead of ?key= in the URL (URLs are stored in the function / request logs).
-- Apply AFTER the functions and /api endpoints that read the header are deployed. They still accept ?key= for old callers.
-- Old URL form, if a rollback is needed: url := '<endpoint>?key=' || (select value from public.ai_bot_config where key = 'cron_secret')

do $$
declare j record; k text := '(select value from public.ai_bot_config where key = ''cron_secret'')';
begin
  for j in select * from (values
    ('arom-ai-scan',       'https://sksvwikfyrdhgjngekqp.supabase.co/functions/v1/ai-telegram', 25000),
    ('arom-news-alerts',   'https://sksvwikfyrdhgjngekqp.supabase.co/functions/v1/news-alerts', 25000),
    ('arom-push-tick',     'https://sksvwikfyrdhgjngekqp.supabase.co/functions/v1/push-send?run=tick', 25000),
    ('arom-launch-watch',  'https://sksvwikfyrdhgjngekqp.supabase.co/functions/v1/launch-claim?run=watch', 5000),
    ('broker-metaapi-poll','https://sksvwikfyrdhgjngekqp.supabase.co/functions/v1/broker-sync?run=poll', 120000),
    ('arom-spot-refresh',  'https://aromx.trade/api/spot-refresh', 10000),
    ('arom-glem-signal',   'https://aromx.trade/api/glem-signal', 30000)
  ) as v(name, url, ms) loop
    perform cron.alter_job(job_id := (select jobid from cron.job where jobname = j.name),
      command := format('select net.http_get(url := %L, headers := jsonb_build_object(''x-cron-key'', %s), timeout_milliseconds := %s)', j.url, k, j.ms));
  end loop;
end $$;

create or replace function public.notify_payment_paid()
returns trigger language plpgsql security definer set search_path to 'public' as $function$
declare k text;
begin
  select value into k from public.ai_bot_config where key = 'cron_secret';
  if k is null then return new; end if;
  perform net.http_post(
    url := 'https://sksvwikfyrdhgjngekqp.supabase.co/functions/v1/pay-notify',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-key', k),
    body := jsonb_build_object('id', new.id),
    timeout_milliseconds := 8000);
  return new;
exception when others then
  return new;   -- a notification problem must never block a payment
end $function$;

create or replace function public.notify_signal_dm()
returns trigger language plpgsql security definer set search_path to 'public' as $function$
declare k text; kind text;
begin
  select value into k from public.ai_bot_config where key = 'cron_secret';
  if k is null then return new; end if;
  if old.tg_message_id is null and new.tg_message_id is not null then kind := 'new';
  elsif new.tg_message_id is not null and (new.hits is distinct from old.hits or new.status is distinct from old.status) then kind := 'update';
  else return new; end if;
  perform net.http_post(
    url := 'https://sksvwikfyrdhgjngekqp.supabase.co/functions/v1/signal-dm',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-key', k),
    body := jsonb_build_object('id', new.id, 'kind', kind, 'old_hits', coalesce(old.hits, 0), 'old_status', old.status),
    timeout_milliseconds := 8000);
  return new;
exception when others then
  return new;   -- a notification problem must never block the bot
end $function$;

create or replace function public.notify_ib_profile()
returns trigger language plpgsql security definer set search_path to 'public' as $function$
declare k text; ev text;
begin
  if tg_op = 'INSERT' or (new.status = 'pending' and new.updated_at is distinct from old.updated_at) then
    ev := case when new.status = 'pending' then 'submitted' end;
  elsif new.status is distinct from old.status and new.status in ('approved', 'rejected', 'hidden') then
    ev := new.status;
  elsif new.status in ('rejected', 'hidden') and new.admin_note is distinct from old.admin_note then
    ev := new.status;
  end if;
  if ev is null then return new; end if;
  select value into k from public.ai_bot_config where key = 'cron_secret';
  if k is null then return new; end if;
  perform net.http_post(
    url := 'https://sksvwikfyrdhgjngekqp.supabase.co/functions/v1/ib-notify',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-key', k),
    body := jsonb_build_object('user_id', new.user_id, 'event', ev),
    timeout_milliseconds := 8000);
  return new;
exception when others then
  return new;
end $function$;
