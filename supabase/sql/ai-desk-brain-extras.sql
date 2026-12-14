-- AI Desk prototype extras (NOT applied yet; needs the owner's approval).
-- 1) my_signal_feed: the Brain's one-line reason ("why") next to the vote: the most confident reason on the majority side.
-- 2) brain_record(): 30-day live results of posted signals the Brain voted on, Brain agrees (3/5+) vs the rest. Real closed signals only.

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
          (select json_build_object('takes', b.takes, 'of', b.answered,
             'why', (select left(v->>'reason', 160) from jsonb_each(b.votes) e(k, v)
                     where v->>'verdict' = case when b.takes >= 3 then 'take' else 'skip' end and coalesce(v->>'reason', '') <> ''
                     order by case when b.takes >= 3 then (v->>'p')::numeric else -(v->>'p')::numeric end desc nulls last limit 1))
           from public.ai_brain_live b where b.signal_id = s.id and b.answered >= 3) end as ai
      from public.ai_signals s left join public.signal_unlocks u on u.user_id = uid and u.signal_key = s.id::text
      where to_timestamp(s.t) > now() - interval '48 hours' and s.tg_message_id is not null order by s.t desc limit 30) x), '[]'::json));
end $function$;

create or replace function public.brain_record()
 returns json
 language sql
 stable
 security definer
 set search_path to 'public'
as $function$
  with r as (
    select b.takes >= 3 as yes, s.r_result::numeric as r
    from public.ai_brain_live b join public.ai_signals s on s.id = b.signal_id
    where b.answered >= 3 and s.status = 'closed' and s.r_result is not null and s.tg_message_id is not null
      and to_timestamp(s.t) > now() - interval '30 days')
  select json_build_object(
    'yes', (select json_build_object('n', count(*), 'w', count(*) filter (where r > 0), 'r', round(coalesce(avg(r), 0), 2)) from r where yes),
    'no',  (select json_build_object('n', count(*), 'w', count(*) filter (where r > 0), 'r', round(coalesce(avg(r), 0), 2)) from r where not yes));
$function$;
revoke all on function public.brain_record() from public, anon;
grant execute on function public.brain_record() to authenticated;
