begin;
create table public.phase8_monitor (
 id integer primary key check(id=1), started_at timestamptz not null default clock_timestamp(),
 checked_at timestamptz, version bigint not null default 0, info jsonb not null default '{}',
 macro jsonb not null default '[]'
);
create table public.phase8_paper (
 model text not null check(model in ('X','Z','AA','T')), at bigint not null, recorded_at timestamptz not null default clock_timestamp(),
 trade jsonb not null, primary key(model,at)
);
create index phase8_time on public.phase8_paper(at desc);
alter table public.phase8_monitor enable row level security;
alter table public.phase8_paper enable row level security;
revoke all on public.phase8_monitor, public.phase8_paper from public,anon,authenticated;
grant select(id,started_at,checked_at,version,info) on public.phase8_monitor to authenticated;
grant select on public.phase8_paper to authenticated;
grant select,insert,update on public.phase8_monitor,public.phase8_paper to service_role;
create policy signed_monitor on public.phase8_monitor for select to authenticated using ((select public.is_admin(auth.uid())));
create policy signed_paper on public.phase8_paper for select to authenticated using ((select public.is_admin(auth.uid())));
insert into public.phase8_monitor(id,macro) values (1,'[["2026-11-03",101.83,4.95],["2026-11-04",101.61,4.9],["2026-11-05",101.44,4.84],["2026-11-06",102.15,4.86],["2026-11-09",101.82,4.88],["2026-11-10",102.35,4.98],["2026-11-12",103.14,5.1],["2026-11-13",103.36,5.15],["2026-11-16",103.57,5.12],["2026-11-17",103.42,5.1],["2026-11-18",103.83,5.07],["2026-11-19",103.82,5.04],["2026-11-20",103.75,4.92],["2026-11-23",104.43,4.92],["2026-11-24",103.83,4.91],["2026-11-25",103.65,4.85],["2026-11-27",103.99,4.94],["2026-11-30",104.56,4.93],["2026-12-01",104.65,5.06],["2026-12-02",104.88,5.07],["2026-12-03",105.02,5.08],["2026-12-04",104.8,5.01],["2026-12-07",104.67,5.01],["2026-12-08",104.71,5.01],["2026-12-09",104.71,4.92],["2026-12-10",105.34,4.93],["2026-12-11",105.44,4.88],["2026-12-14",105.81,4.86],["2026-12-15",106.04,4.84],["2026-12-16",106.31,4.9]]'::jsonb);
create function public.phase8_save(ver bigint, snapshot jsonb, observations jsonb, changes jsonb)
returns boolean language plpgsql security invoker set search_path='' as $$
declare start_ts timestamptz; item jsonb;
begin
 update public.phase8_monitor set checked_at=clock_timestamp(),version=version+1,info=snapshot,macro=observations
 where id=1 and version=ver returning started_at into start_ts;
 if not found then return false; end if;
 for item in select value from jsonb_array_elements(changes) loop
   if to_timestamp((item->>'at')::bigint)<start_ts or to_timestamp((item->>'at')::bigint)>clock_timestamp()
   then raise exception 'outside forward period'; end if;
   insert into public.phase8_paper(model,at,trade) values(item->>'model',(item->>'at')::bigint,item)
   on conflict(model,at) do update set trade=excluded.trade where phase8_paper.trade->>'status' in ('pending','open','partial');
 end loop;
 return true;
end $$;
revoke all on function public.phase8_save(bigint,jsonb,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.phase8_save(bigint,jsonb,jsonb,jsonb) to service_role;
notify pgrst,'reload schema';
commit;
begin;
update public.phase8_monitor set started_at=clock_timestamp() where version=0;
select cron.schedule('phase8-xau-forward','2-59/5 * * * *',$job$select net.http_post(url:='https://sksvwikfyrdhgjngekqp.supabase.co/functions/v1/phase8-shadow',headers:=jsonb_build_object('Content-Type','application/json','x-cron-key',(select value from public.ai_bot_config where key='cron_secret')),body:='{}'::jsonb,timeout_milliseconds:=30000) as request_id;$job$);
commit;
