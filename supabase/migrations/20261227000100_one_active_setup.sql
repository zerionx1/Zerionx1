-- Serialise overlapping browser and scheduler scans, including provider aliases.
create unique index if not exists zerion_one_active_setup
on public.agent_opportunities ((case regexp_replace(upper(symbol),'[ /_-]','','g')
 when 'NIFTY' then 'NIFTY50' when 'NIFTYBANK' then 'BANKNIFTY'
 else regexp_replace(upper(symbol),'[ /_-]','','g') end))
where status='active';

create or replace function public.zerion_finish_setup() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  update public.agent_opportunities set status='expired',updated_at=now()
   where id=new.opportunity_id and status='active';
  return new;
end;
$$;
revoke execute on function public.zerion_finish_setup() from public,anon,authenticated;
drop trigger if exists zerion_finish_setup on public.signal_outcomes;
create trigger zerion_finish_setup after update of outcome on public.signal_outcomes
 for each row when (old.outcome='open' and new.outcome in ('win','loss','ambiguous'))
 execute function public.zerion_finish_setup();

-- Release legacy rows already resolved before the trigger existed.
update public.agent_opportunities o set status='expired',updated_at=now()
where o.status='active' and exists (
 select 1 from public.signal_outcomes s where s.opportunity_id=o.id and s.outcome in ('win','loss','expired','ambiguous')
);
