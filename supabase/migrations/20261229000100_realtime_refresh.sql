-- Never replicate broker_connections, tokens, orders or notification bodies.
create schema if not exists zerion_internal;
revoke all on schema zerion_internal from public,anon,authenticated;
create table public.zerion_refresh (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid references auth.users(id) on delete cascade,
 topic text not null check (topic in ('idea','broker','inbox')),
 changed_at timestamptz not null default clock_timestamp(),
 check ((owner_id is null) = (topic='idea')),
 unique nulls not distinct (owner_id,topic)
);
alter table public.zerion_refresh enable row level security;
revoke all on public.zerion_refresh from public,anon,authenticated;
grant select on public.zerion_refresh to authenticated;
create policy own_refresh on public.zerion_refresh for select to authenticated
using (owner_id=(select auth.uid()) or (owner_id is null and topic='idea'));
create function zerion_internal.bump_refresh() returns trigger
language plpgsql security definer set search_path='' as $$
declare uid uuid;
begin
 if tg_table_name='agent_opportunities' then
  if new.status is distinct from 'active' then return null; end if;
 else
  uid=new.owner_id;
  if uid is null then return null; end if;
 end if;
 insert into public.zerion_refresh(owner_id,topic) values(uid,tg_argv[0])
 on conflict(owner_id,topic) do update set changed_at=clock_timestamp();
 return null;
exception when others then
 -- A notification outage must not block a fill or a broker callback.
 raise warning 'zerion refresh unavailable (%)',sqlstate;
 return null;
end $$;
revoke all on function zerion_internal.bump_refresh() from public,anon,authenticated;
create trigger zx_new_idea after insert on public.agent_opportunities
for each row execute function zerion_internal.bump_refresh('idea');
create trigger zx_new_notice after insert on public.user_notifications
for each row execute function zerion_internal.bump_refresh('inbox');
create trigger zx_broker_change after insert or update of status on public.broker_connections
for each row execute function zerion_internal.bump_refresh('broker');
alter publication supabase_realtime add table public.zerion_refresh;

-- Keep the legacy daily reservation RPC usable during the rollout.
create table zerion_internal.ai_burst(
 owner_id uuid primary key references auth.users(id) on delete cascade,
 started timestamptz not null, used integer not null check (used between 1 and 8)
);
alter table zerion_internal.ai_burst enable row level security;
revoke all on zerion_internal.ai_burst from public,anon,authenticated;
grant usage on schema zerion_internal to service_role;
grant select,insert,update on zerion_internal.ai_burst to service_role;
create function public.zerion_ai_quota(uid uuid) returns integer
language plpgsql security invoker set search_path='' as $$
declare reserved int;
begin
 insert into zerion_internal.ai_burst as b values(uid,now(),1)
 on conflict(owner_id) do update set
 started=case when b.started<=now()-interval '1 minute' then now() else b.started end,
 used=case when b.started<=now()-interval '1 minute' then 1 else b.used+1 end
 where b.started<=now()-interval '1 minute' or b.used<8
 returning used into reserved;
 if reserved is null then return -1; end if;
 return public.reserve_trading_ai(uid);
end $$;
revoke all on function public.zerion_ai_quota(uuid) from public,anon,authenticated;
grant execute on function public.zerion_ai_quota(uuid) to service_role;
create index if not exists zx_chat_by_thread on public.ai_messages(owner_id,thread_id,created_at desc,id desc);
