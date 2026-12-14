-- Chart Analyst (/chart "AI analysis" button): daily uses per member, a cache per closed candle, and a usage log for cost.
create table if not exists public.ca_usage (user_id uuid not null references auth.users(id) on delete cascade, day date not null default current_date, n int not null default 0, primary key (user_id, day));
create table if not exists public.ca_cache (key text primary key, result jsonb not null, created_at timestamptz not null default now());
create table if not exists public.ca_log (id bigint generated always as identity primary key, user_id uuid references auth.users(id) on delete cascade, tf int, lang text, via text,
  model text, tokens_in int, tokens_out int, cost numeric, note text, created_at timestamptz not null default now());
alter table public.ca_usage enable row level security; alter table public.ca_cache enable row level security; alter table public.ca_log enable row level security;
revoke all on public.ca_usage, public.ca_cache, public.ca_log from anon, authenticated;
create or replace function public.ca_take(p_user uuid, p_limit int) returns int language plpgsql security definer set search_path = public as $$
declare v int;
begin
  insert into ca_usage (user_id, day, n) values (p_user, current_date, 1)
  on conflict (user_id, day) do update set n = ca_usage.n + 1 where ca_usage.n < p_limit
  returning n into v;
  if v is null then return -1; end if;
  return p_limit - v;
end $$;
create or replace function public.ca_refund(p_user uuid) returns void language sql security definer set search_path = public as $$
  update ca_usage set n = greatest(0, n - 1) where user_id = p_user and day = current_date; $$;
create or replace function public.ca_left(p_user uuid, p_limit int) returns int language sql stable security definer set search_path = public as $$
  select greatest(0, p_limit - coalesce((select n from ca_usage where user_id = p_user and day = current_date), 0)); $$;
revoke execute on function public.ca_take(uuid, int), public.ca_refund(uuid), public.ca_left(uuid, int) from public, anon, authenticated;
