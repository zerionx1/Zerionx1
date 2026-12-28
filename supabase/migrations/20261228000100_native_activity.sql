-- Read only the caller's own chats. Include legacy threads without a parent record.
create or replace function public.zerion_chat_menu(page_offset int default 0)
returns table(thread_id uuid,title text,questions bigint,updated_at timestamptz,total bigint)
language sql stable security invoker set search_path='' as $$
 with summary as (
  select m.thread_id,count(*) as questions,max(m.created_at) as updated_at
  from public.ai_messages m
  where m.owner_id=(select auth.uid()) and m.role='user'
  group by m.thread_id
 ), page as (
  select s.*,count(*) over() as total from summary s
  order by s.updated_at desc,s.thread_id limit 20 offset greatest(0,least(50000,page_offset))
 )
 select p.thread_id,(select left(m.content,72) from public.ai_messages m
  where m.owner_id=(select auth.uid()) and m.role='user' and m.thread_id=p.thread_id
  order by m.created_at,m.id limit 1),p.questions,p.updated_at,p.total
 from page p order by p.updated_at desc,p.thread_id
$$;
revoke all on function public.zerion_chat_menu(int) from public,anon;
grant execute on function public.zerion_chat_menu(int) to authenticated;
create table if not exists public.zerion_scan_health (
 source text primary key check(source in ('scheduled','manual')),
 scanned_at timestamptz not null, symbols int not null, quotes int not null, published int not null
);
alter table public.zerion_scan_health enable row level security;
revoke all on public.zerion_scan_health from public,anon,authenticated;
grant select,insert,update on public.zerion_scan_health to service_role;

-- Queue only alert delivery. No order credentials or execution jobs.
create table if not exists public.zerion_idea_queue (
 opportunity_id uuid primary key references public.agent_opportunities(id) on delete cascade,
 next_attempt timestamptz not null default now(), attempts int not null default 0
);
alter table public.zerion_idea_queue enable row level security;
revoke all on public.zerion_idea_queue from public,anon,authenticated;
grant select,insert,update,delete on public.zerion_idea_queue to service_role;
create or replace function public.take_idea_jobs()
returns setof uuid language sql volatile security invoker set search_path='' as $$
 with due as (
  select opportunity_id from public.zerion_idea_queue
  where next_attempt<=now() and attempts<5 order by next_attempt limit 12 for update skip locked
 )
 update public.zerion_idea_queue q set next_attempt=now()+interval '90 seconds',attempts=q.attempts+1
 from due where q.opportunity_id=due.opportunity_id returning q.opportunity_id
$$;
revoke all on function public.take_idea_jobs() from public,anon,authenticated;
grant execute on function public.take_idea_jobs() to service_role;
create or replace function public.queue_zerion_idea()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if new.status='active' then
 insert into public.zerion_idea_queue(opportunity_id) values(new.id) on conflict do nothing;
 end if;
 return new;
end $$;
revoke all on function public.queue_zerion_idea() from public,anon,authenticated;
grant execute on function public.queue_zerion_idea() to service_role;
create trigger zerion_idea_enqueued after insert on public.agent_opportunities
for each row execute function public.queue_zerion_idea();
