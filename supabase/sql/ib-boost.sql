-- IB Boost: an approved IB partner pays $2.50 to put the listing at the top of /ib-partners for 7 days (plan 'ib_boost').
-- Days stack: a second boost while one runs adds 7 days to the end. Boosted listings come first (in random order between them,
-- so no one keeps the very first place), then the rest by last update. Safe to re-run.
alter table public.profiles add column if not exists ib_boost_until timestamptz;
alter table public.payments drop constraint if exists payments_plan_check;
alter table public.payments add constraint payments_plan_check check (plan = any (array['premium','elite','ultra','course','ib','ib_boost']));

create or replace function public.plan_col(p text) returns text language sql immutable as $$
  select case p when 'ultra' then 'ultra_until' when 'elite' then 'elite_until' when 'course' then 'course_until' when 'ib' then 'ib_until' when 'ib_boost' then 'ib_boost_until' else 'premium_until' end;
$$;

create or replace function public.ib_boost_activate(p_user uuid, p_days int) returns timestamptz language plpgsql security definer set search_path = public as $$
declare nxt timestamptz;
begin
  update profiles set ib_boost_until = greatest(coalesce(ib_boost_until, now()), now()) + make_interval(days => p_days) where id = p_user returning ib_boost_until into nxt;
  return nxt;
end $$;
revoke all on function public.ib_boost_activate(uuid, int) from public, anon, authenticated;

create or replace function public.payments_ib_boost_paid() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.plan = 'ib_boost' and new.status = 'paid' and coalesce(old.status, '') <> 'paid' then perform ib_boost_activate(new.user_id, 7); end if;
  return new;
end $$;
revoke all on function public.payments_ib_boost_paid() from public, anon, authenticated;
drop trigger if exists payments_ib_boost_paid on public.payments;
create trigger payments_ib_boost_paid after update of status on public.payments for each row execute function public.payments_ib_boost_paid();

-- admin approval: the triggers do the IB and boost parts, so the generic 30-day column update is skipped for both
create or replace function public.admin_approve_payment(p_id uuid) returns json language plpgsql security definer set search_path to 'public' as $function$
declare r public.payments; col text; cur timestamptz; nxt timestamptz;
begin
  perform public.admin_guard();
  select * into r from public.payments where id = p_id for update;
  if r.id is null then raise exception 'not_found'; end if;
  if r.status = 'paid' then return json_build_object('ok', true, 'already', true); end if;
  if coalesce(r.plan, 'premium') not in ('ib', 'ib_boost') then
    col := public.plan_col(coalesce(r.plan, 'premium'));
    execute format('select %I from public.profiles where id = $1', col) into cur using r.user_id;
    nxt := greatest(coalesce(cur, now()), now()) + interval '30 days';
    execute format('update public.profiles set %I = $1 where id = $2', col) using nxt, r.user_id;
  end if;
  update public.payments set status = 'paid', paid_at = now(), approved_by = auth.uid() where id = r.id;
  if r.plan = 'ib' then select ib_until into nxt from public.profiles where id = r.user_id; end if;
  if r.plan = 'ib_boost' then select ib_boost_until into nxt from public.profiles where id = r.user_id; end if;
  perform public.audit_write(r.user_id, 'plan_upgrade', jsonb_build_object('plan', coalesce(r.plan,'premium'), 'days', case when r.plan = 'ib_boost' then 7 else 30 end, 'until', nxt, 'amount', r.amount, 'bill', r.bill_number, 'via', 'admin approval', 'promo', r.promo_code));
  return json_build_object('ok', true, 'until', nxt);
end $function$;

-- no promo code on a boost
create or replace function public.promo_quote_internal(p_user uuid, p_code text, p_plan text, p_price numeric) returns json language plpgsql security definer set search_path to 'public' as $function$
declare c public.promo_codes; used int; mine int; disc numeric; fin numeric;
begin
  if p_plan = 'ib_boost' then return json_build_object('ok', false, 'error', 'plan_mismatch', 'plan', null); end if;
  select * into c from public.promo_codes where code = upper(trim(coalesce(p_code, '')));
  if c.id is null then return json_build_object('ok', false, 'error', 'not_found'); end if;
  if not c.active then return json_build_object('ok', false, 'error', 'inactive'); end if;
  if c.valid_from > now() then return json_build_object('ok', false, 'error', 'not_started'); end if;
  if c.valid_until is not null and c.valid_until < now() then return json_build_object('ok', false, 'error', 'expired'); end if;
  if c.owner_id is not null and (p_plan = 'ib' or p_plan = 'course') then return json_build_object('ok', false, 'error', 'plan_mismatch', 'plan', 'any'); end if;
  if c.owner_id is not null and c.owner_id = p_user then return json_build_object('ok', false, 'error', 'already_used'); end if;
  if c.plan <> 'any' and c.plan <> p_plan then return json_build_object('ok', false, 'error', 'plan_mismatch', 'plan', c.plan); end if;
  select count(*) into used from public.payments y where y.promo_code = c.code
    and (y.status in ('paid','claimed') or (y.status = 'pending' and y.expires_at > now()));
  if c.max_uses is not null and used >= c.max_uses then return json_build_object('ok', false, 'error', 'limit_reached'); end if;
  select count(*) into mine from public.payments y where y.promo_code = c.code and y.user_id = p_user
    and (y.status in ('paid','claimed') or (y.status = 'pending' and y.expires_at > now()));
  if mine >= c.per_user then return json_build_object('ok', false, 'error', 'already_used'); end if;
  if c.kind = 'percent' then disc := round(p_price * c.value / 100, 2); else disc := least(c.value, p_price - 0.01); end if;
  disc := greatest(disc, 0); fin := round(p_price - disc, 2);
  if fin < 0.01 then fin := 0.01; disc := round(p_price - fin, 2); end if;
  return json_build_object('ok', true, 'code', c.code, 'kind', c.kind, 'value', c.value, 'plan', c.plan, 'list_price', p_price, 'discount', disc, 'final', fin);
end $function$;

-- can this member buy a boost? (approved listing that is shown: active IB plan, or the admin)
create or replace function public.ib_boost_allowed(p_user uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from ib_profiles p join profiles f on f.id = p.user_id where p.user_id = p_user and p.status = 'approved' and (f.ib_until > now() or coalesce(f.is_admin, false)));
$$;
revoke all on function public.ib_boost_allowed(uuid) from public, anon, authenticated;

-- public list: boosted first (shuffled among themselves), then by last update
drop function if exists public.ib_directory();
create function public.ib_directory() returns table (ib_name text, ib_photo text, broker_name text, broker_logo text, ref_link text, rebate numeric, rebate_note text, description text, contact text, boosted boolean)
language sql volatile security definer set search_path = public as $$
  select p.ib_name, p.ib_photo, p.broker_name, p.broker_logo, p.ref_link, p.rebate, p.rebate_note, p.description, p.contact, coalesce(f.ib_boost_until > now(), false)
  from ib_profiles p join profiles f on f.id = p.user_id
  where p.status = 'approved' and (f.ib_until > now() or coalesce(f.is_admin, false))
  order by coalesce(f.ib_boost_until > now(), false) desc, case when f.ib_boost_until > now() then random() end, p.updated_at desc;
$$;
grant execute on function public.ib_directory() to anon, authenticated;

-- admin list: show the boost end too
create or replace function public.admin_ib_list() returns json language plpgsql security definer set search_path = public as $$
begin
  perform admin_guard();
  return json_build_object(
    'profiles', coalesce((select json_agg(x order by x.updated_at desc) from (select p.*, f.username, f.ib_until, f.ib_boost_until from ib_profiles p left join profiles f on f.id = p.user_id) x), '[]'),
    'requests', coalesce((select json_agg(x order by x.created_at desc) from (select r.*, f.username, p.ib_name from ib_requests r left join profiles f on f.id = r.user_id left join ib_profiles p on p.user_id = r.user_id) x), '[]'),
    'members',  coalesce((select json_agg(x) from (select id, username, ib_until, ib_boost_until from profiles where ib_until is not null order by ib_until desc) x), '[]'));
end $$;
