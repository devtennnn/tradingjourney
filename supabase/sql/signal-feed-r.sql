-- my_signal_feed: add the closed result in R (r) to each item, so AI Desk can show "SL −1R", "TP2 +1.5R", "TP1 → BE +0.5R".
-- Only change vs the live function: the line "s.r_result as r". r is null while a signal is open.
CREATE OR REPLACE FUNCTION public.my_signal_feed()
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare uid uuid := auth.uid(); el boolean;
begin
  if uid is null then return json_build_object('error', 'not_authenticated'); end if;
  el := public.is_elite(uid);
  return json_build_object('elite', el, 'left', coalesce((select bonus_signals from public.profiles where id = uid), 0),
    'items', coalesce((select json_agg(x order by x.t desc) from (
      select s.id, s.symbol, coalesce(s.mode, 'scalp') as mode, s.t, s.status, s.result,
        case when s.status = 'closed' then round(s.r_result::numeric, 2) end as r,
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
