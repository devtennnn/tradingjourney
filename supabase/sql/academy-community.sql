-- AROM Academy is free for members of the AROM COMMUNITY Telegram group.
-- The edge function academy-join asks Telegram (getChatMember) and writes academy_members; only the service role writes it.
-- has_course() now also opens the course for a member whose row says 'in'. Buyers (course_until) and admins keep access as before.

create table if not exists public.academy_members (
  user_id        uuid primary key references auth.users(id) on delete cascade,
  tg_user_id     bigint not null unique,          -- one Telegram account unlocks one website account
  status         text not null default 'in' check (status in ('in', 'out')),
  unlocked_at    timestamptz not null default now(),
  last_check_at  timestamptz,
  check_note     text
);
alter table public.academy_members enable row level security;
drop policy if exists "academy member read own" on public.academy_members;
create policy "academy member read own" on public.academy_members for select using (auth.uid() = user_id);
revoke insert, update, delete on public.academy_members from anon, authenticated;

create or replace function public.has_course(u uuid default auth.uid()) returns boolean
language sql stable security definer set search_path = public as $$
  select public.tier_peek_ok(u) and (
    exists (select 1 from public.profiles where id = u and (is_admin or coalesce(course_until, 'epoch') > now()))
    or exists (select 1 from public.academy_members m where m.user_id = u and m.status = 'in'));
$$;

-- re-check members every 10 minutes (offset from the launch-claim watch)
select cron.unschedule('arom-academy-watch') where exists (select 1 from cron.job where jobname = 'arom-academy-watch');
select cron.schedule('arom-academy-watch', '5-59/10 * * * *', $$select net.http_get(url := 'https://sksvwikfyrdhgjngekqp.supabase.co/functions/v1/academy-join?run=watch', headers := jsonb_build_object('x-cron-key', (select value from public.ai_bot_config where key = 'cron_secret')), timeout_milliseconds := 5000)$$);
