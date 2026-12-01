-- Admin → Strategies tab: switch each XAUUSD strategy of the ai-telegram bot between OFF / SHADOW / LIVE from the dashboard.
-- It edits the same ai_bot_config keys the bot reads every minute (modes, publish_pairs, shadow_pairs), keeps the previous values in
-- ai_bot_config.strategy_backup_last, and writes audit_log ('strategy_set'). Admin only (admin_guard). Safe to re-run.
--   research modes (engine flag shadow:true):  OFF = not in modes · SHADOW = in modes · LIVE = in modes + publish_pairs (posts as BETA)
--   public modes (scalp, m5, intraday, swing):  OFF = not in modes · SHADOW = in modes + shadow_pairs · LIVE = in modes
-- A strategy with open signals cannot be switched OFF (the bot only follows up the modes it runs): use SHADOW until they close.

create or replace function public.admin_strategy_get(p_days int default 30)
returns json language plpgsql stable security definer set search_path = public as $f$
declare since timestamptz := now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 365)));
begin
  perform public.admin_guard();
  return json_build_object(
    'modes', (select value from ai_bot_config where key = 'modes'),
    'publish_pairs', (select value from ai_bot_config where key = 'publish_pairs'),
    'shadow_pairs', (select value from ai_bot_config where key = 'shadow_pairs'),
    'symbols', (select value from ai_bot_config where key = 'symbols'),
    'since', since,
    'stats', coalesce((select json_object_agg(mode, st) from (
        select coalesce(mode, 'scalp') as mode, json_build_object(
          'signals', count(*),
          'posted', count(*) filter (where tg_message_id is not null),
          'closed', count(*) filter (where r_result is not null),
          'wins', count(*) filter (where r_result::numeric > 0),
          'net_r', round(coalesce(sum(r_result::numeric), 0), 2),
          'posted_net_r', round(coalesce(sum(r_result::numeric) filter (where tg_message_id is not null), 0), 2),
          'open', count(*) filter (where status = 'open'),
          'last_at', max(created_at),
          'beta_paused', bool_or((feat->>'beta_paused')::boolean) filter (where created_at > now() - interval '3 days')) as st
        from ai_signals where symbol = 'XAUUSD' and created_at >= since group by 1) z), '{}'::json),
    'open', coalesce((select json_object_agg(mode, n) from (select coalesce(mode, 'scalp') as mode, count(*) n from ai_signals where symbol = 'XAUUSD' and status = 'open' group by 1) o), '{}'::json));
end $f$;

create or replace function public.admin_strategy_set(p_mode text, p_state text, p_public boolean)
returns json language plpgsql security definer set search_path = public as $f$
declare
  m text := lower(trim(coalesce(p_mode, ''))); pk text := 'XAUUSD:' || lower(trim(coalesce(p_mode, '')));
  modes text[]; pubs text[]; shs text[]; before json; n_open int;
  norm constant text := '^[a-z0-9_]{2,30}$';
begin
  perform public.admin_guard();
  if m !~ norm then raise exception 'bad_mode'; end if;
  if p_state not in ('off', 'shadow', 'live') then raise exception 'bad_state'; end if;
  select coalesce(array_remove(string_to_array(replace(value, ' ', ''), ','), ''), '{}') into modes from ai_bot_config where key = 'modes';
  select coalesce(array_remove(string_to_array(replace(value, ' ', ''), ','), ''), '{}') into pubs from ai_bot_config where key = 'publish_pairs';
  select coalesce(array_remove(string_to_array(replace(value, ' ', ''), ','), ''), '{}') into shs from ai_bot_config where key = 'shadow_pairs';
  modes := coalesce(modes, '{}'); pubs := coalesce(pubs, '{}'); shs := coalesce(shs, '{}');
  before := json_build_object('modes', array_to_string(modes, ','), 'publish_pairs', array_to_string(pubs, ','), 'shadow_pairs', array_to_string(shs, ','), 'at', now());
  if p_state = 'off' then
    select count(*) into n_open from ai_signals where symbol = 'XAUUSD' and coalesce(mode, 'scalp') = m and status = 'open';
    if n_open > 0 then raise exception 'open_signals:%', n_open; end if;
  end if;
  -- the bot compares pairs case-insensitively; other symbols' entries are kept untouched
  modes := array(select e from unnest(modes) e where lower(e) <> m);
  pubs := array(select e from unnest(pubs) e where upper(e) <> upper(pk));
  shs := array(select e from unnest(shs) e where upper(e) <> upper(pk));
  if p_state in ('shadow', 'live') then modes := modes || m; end if;
  if p_state = 'shadow' and p_public then shs := shs || pk; end if;
  if p_state = 'live' and not p_public then pubs := pubs || pk; end if;
  if cardinality(modes) = 0 then raise exception 'at_least_one_mode'; end if;
  insert into ai_bot_config (key, value) values ('strategy_backup_last', before::text) on conflict (key) do update set value = excluded.value;
  insert into ai_bot_config (key, value) values ('modes', array_to_string(modes, ',')) on conflict (key) do update set value = excluded.value;
  insert into ai_bot_config (key, value) values ('publish_pairs', array_to_string(pubs, ',')) on conflict (key) do update set value = excluded.value;
  insert into ai_bot_config (key, value) values ('shadow_pairs', array_to_string(shs, ',')) on conflict (key) do update set value = excluded.value;
  insert into audit_log (user_id, actor_id, action, detail)
    values (auth.uid(), auth.uid(), 'strategy_set', jsonb_build_object('mode', m, 'state', p_state, 'public_mode', p_public, 'before', before::jsonb));
  return json_build_object('mode', m, 'state', p_state, 'modes', array_to_string(modes, ','), 'publish_pairs', array_to_string(pubs, ','), 'shadow_pairs', array_to_string(shs, ','));
end $f$;

revoke all on function public.admin_strategy_get(int), public.admin_strategy_set(text, text, boolean) from public;
grant execute on function public.admin_strategy_get(int), public.admin_strategy_set(text, text, boolean) to authenticated;
