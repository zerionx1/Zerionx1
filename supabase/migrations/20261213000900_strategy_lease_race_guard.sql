-- Recheck due state during upsert, not just the initial snapshot.
begin;
create or replace function public.claim_strategy_signal(p_owner_id uuid default null,p_deployment_id uuid default null)
returns table(deployment jsonb,token uuid) language plpgsql security invoker set search_path='' as $$
declare d public.algo_deployments%rowtype; stamp timestamptz:=clock_timestamp(); t uuid:=gen_random_uuid();
begin
 if p_deployment_id is not null and p_owner_id is null then raise exception 'Owner required';end if;
 select ad.* into d from public.algo_deployments ad
 left join public.strategy_signal_jobs j on j.deployment_id=ad.id
 where ad.status='active' and ad.mode='paper'
 and (p_owner_id is null or ad.owner_id=p_owner_id)
 and (p_deployment_id is null or ad.id=p_deployment_id)
 and (j.deployment_id is null or (coalesce(j.lease_until,'-infinity'::timestamptz)<=stamp and j.next_run_at<=stamp))
 order by coalesce(j.next_run_at,ad.created_at),ad.id
 for update of ad skip locked limit 1;
 if not found then return;end if;
 insert into public.strategy_signal_jobs(deployment_id,owner_id,next_run_at,lease_token,lease_until,deployment_revision)
 values(d.id,d.owner_id,stamp+interval '90 seconds',t,stamp+interval '90 seconds',d.updated_at)
 on conflict(deployment_id) do update set next_run_at=excluded.next_run_at,lease_token=t,lease_until=excluded.lease_until,deployment_revision=d.updated_at
 where coalesce(public.strategy_signal_jobs.lease_until,'-infinity'::timestamptz)<=stamp and public.strategy_signal_jobs.next_run_at<=stamp;
 if not found then return;end if;
 return query select to_jsonb(d),t;
end $$;
revoke all on function public.claim_strategy_signal(uuid,uuid) from public,anon,authenticated;
grant execute on function public.claim_strategy_signal(uuid,uuid) to service_role;


-- Direct edits to execution-relevant fields invalidate an outstanding claim.
create or replace function public.invalidate_strategy_revision()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if (new.owner_id,new.strategy_id,new.mode,new.status,new.market,new.symbol,new.instrument_id,new.capital,new.risk_config)
 is distinct from (old.owner_id,old.strategy_id,old.mode,old.status,old.market,old.symbol,old.instrument_id,old.capital,old.risk_config) then
  new.updated_at:=clock_timestamp();
 end if;
 return new;
end $$;
revoke all on function public.invalidate_strategy_revision() from public,anon,authenticated;
drop trigger if exists invalidate_strategy_revision on public.algo_deployments;
create trigger invalidate_strategy_revision before update on public.algo_deployments for each row execute function public.invalidate_strategy_revision();
commit;
