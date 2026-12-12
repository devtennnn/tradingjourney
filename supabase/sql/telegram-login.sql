-- Log in with Telegram (functions tg-login + tg-webhook).
-- 1. The website asks tg-login for a one-time code and gets a deep link t.me/<bot>?start=login<code> plus a private poll secret.
-- 2. The member presses Start; the bot asks "Is this you logging in from <device>?" with Yes / No buttons.
-- 3. On Yes, the browser that holds the poll secret gets a one-time sign-in token. Codes live 10 minutes and work once.
-- Only hashes of the code and the poll secret are stored. Only the service role reads or writes this table.
create table if not exists public.tg_login_requests (
  id            uuid primary key default gen_random_uuid(),
  code_hash     text not null unique,
  poll_hash     text not null unique,
  device        text,
  status        text not null default 'pending' check (status in ('pending', 'asked', 'approved', 'denied', 'done')),
  tg_user_id    bigint,
  tg_username   text,
  tg_name       text,
  created_at    timestamptz not null default now(),
  expires_at    timestamptz not null default now() + interval '10 minutes',
  decided_at    timestamptz,
  used_at       timestamptz,
  user_id       uuid,
  new_user      boolean
);
alter table public.tg_login_requests enable row level security;
revoke all on public.tg_login_requests from anon, authenticated;
create index if not exists tg_login_requests_created on public.tg_login_requests (created_at);

-- old requests are removed after a day
select cron.unschedule('arom-tg-login-clean') where exists (select 1 from cron.job where jobname = 'arom-tg-login-clean');
select cron.schedule('arom-tg-login-clean', '17 * * * *', $$delete from public.tg_login_requests where created_at < now() - interval '1 day'$$);
