-- Active ideas can appear before a user's optional push subscription exists.
-- One private read receipt per account and idea, independent of notification delivery.
create table public.zerion_idea_receipts (
 owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 opportunity_id uuid not null references public.agent_opportunities(id) on delete cascade,
 read_at timestamptz not null default now(),
 primary key (owner_id,opportunity_id)
);
alter table public.zerion_idea_receipts enable row level security;
revoke all on public.zerion_idea_receipts from public,anon,authenticated;
grant select,insert on public.zerion_idea_receipts to authenticated;
create policy own_idea_read on public.zerion_idea_receipts for select to authenticated using(owner_id=(select auth.uid()));
create policy own_idea_mark on public.zerion_idea_receipts for insert to authenticated
with check(owner_id=(select auth.uid()) and exists(select 1 from public.agent_opportunities a where a.id=opportunity_id and a.status='active' and a.expires_at>now()));
create function public.zerion_mark_ideas(idea uuid default null)
returns void language sql security invoker set search_path='' as $$
 insert into public.zerion_idea_receipts(opportunity_id)
 select id from public.agent_opportunities
 where status='active' and expires_at>now() and (idea is null or id=idea)
 on conflict do nothing
$$;
revoke all on function public.zerion_mark_ideas(uuid) from public,anon;
grant execute on function public.zerion_mark_ideas(uuid) to authenticated;
