begin;
create table public.phase9_monitor (
 id integer primary key check(id=1), started_at timestamptz not null default clock_timestamp(),
 checked_at timestamptz, version bigint not null default 0, info jsonb not null default '{}',
 key_hash text check(length(key_hash)=64)
);
create table public.phase9_paper (
 model text not null check(model in ('X','Z','AA','T')), at bigint not null, recorded_at timestamptz not null default clock_timestamp(),
 trade jsonb not null, primary key(model,at)
);
create index phase9_time on public.phase9_paper(at desc);
alter table public.phase9_monitor enable row level security;
alter table public.phase9_paper enable row level security;
revoke all on public.phase9_monitor, public.phase9_paper from public,anon,authenticated;
grant select(id,started_at,checked_at,version,info) on public.phase9_monitor to authenticated;
grant select on public.phase9_paper to authenticated;
grant select,insert,update on public.phase9_monitor,public.phase9_paper to service_role;
create policy signed_monitor on public.phase9_monitor for select to authenticated using ((select public.is_admin(auth.uid())));
create policy signed_paper on public.phase9_paper for select to authenticated using ((select public.is_admin(auth.uid())));
insert into public.phase9_monitor(id) values (1);
create function public.phase9_save(ver bigint, snapshot jsonb, changes jsonb)
returns boolean language plpgsql security invoker set search_path='' as $$
declare start_ts timestamptz; item jsonb;
begin
 update public.phase9_monitor set checked_at=clock_timestamp(),version=version+1,info=snapshot
 where id=1 and version=ver returning started_at into start_ts;
 if not found then return false; end if;
 for item in select value from jsonb_array_elements(changes) loop
   if to_timestamp((item->>'at')::bigint)<start_ts or to_timestamp((item->>'at')::bigint)>clock_timestamp()
   then raise exception 'outside forward period'; end if;
   insert into public.phase9_paper(model,at,trade) values(item->>'model',(item->>'at')::bigint,item)
   on conflict(model,at) do update set trade=excluded.trade where phase9_paper.trade->>'status' in ('pending','open','partial');
 end loop;
 return true;
end $$;
revoke all on function public.phase9_save(bigint,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.phase9_save(bigint,jsonb,jsonb) to service_role;
notify pgrst,'reload schema';
commit;
