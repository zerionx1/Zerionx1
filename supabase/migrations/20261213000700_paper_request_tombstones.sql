-- Keep only the used order reference, not deleted order payload or trade history.
begin;
create table if not exists public.paper_used_order_refs(
 owner_id uuid not null references auth.users(id) on delete cascade,
 client_order_id text not null,
 primary key(owner_id,client_order_id)
);
alter table public.paper_used_order_refs enable row level security;
revoke all on public.paper_used_order_refs from public,anon,authenticated;
grant select on public.paper_used_order_refs to service_role;
-- Lock out concurrent inserts while backfilling and installing the trigger.
lock table public.paper_orders in share row exclusive mode;
insert into public.paper_used_order_refs(owner_id,client_order_id)
 select owner_id,client_order_id from public.paper_orders where client_order_id is not null on conflict do nothing;
create or replace function public.reserve_paper_order_ref()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='UPDATE' then
  if new.owner_id is distinct from old.owner_id or new.client_order_id is distinct from old.client_order_id then
   raise exception 'Paper order reference cannot change';
  end if;
  return new;
 end if;
 if new.client_order_id is null or length(new.client_order_id) not between 1 and 256 then raise exception 'Invalid paper order reference';end if;
 insert into public.paper_used_order_refs(owner_id,client_order_id) values(new.owner_id,new.client_order_id);
 return new;
end $$;
revoke all on function public.reserve_paper_order_ref() from public,anon,authenticated;
drop trigger if exists reserve_paper_order_ref on public.paper_orders;
create trigger reserve_paper_order_ref before insert or update on public.paper_orders
 for each row execute function public.reserve_paper_order_ref();
commit;
