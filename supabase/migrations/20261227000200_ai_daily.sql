create table public.trading_ai_daily (
 owner_id uuid references auth.users(id) on delete cascade,
 day date not null, used int not null check (used between 1 and 30),
 primary key(owner_id,day)
);
alter table public.trading_ai_daily enable row level security;
revoke all on public.trading_ai_daily from public,anon,authenticated;
grant select,insert,update on public.trading_ai_daily to service_role;
create function public.reserve_trading_ai(uid uuid) returns int language sql security invoker set search_path='' as $$
 with reservation as (
 insert into public.trading_ai_daily as d values(uid,(now() at time zone 'Asia/Kolkata')::date,1)
 on conflict(owner_id, day) do update set used=d.used+1 where d.used<30 returning used
 ) select coalesce((select used from reservation),0)
$$;
revoke all on function public.reserve_trading_ai(uuid) from public,anon,authenticated;
grant execute on function public.reserve_trading_ai(uuid) to service_role;
