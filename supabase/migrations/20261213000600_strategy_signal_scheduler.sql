-- Persistent paper signal scheduling, not automatic order execution.
begin;
create table if not exists public.strategy_signal_jobs (
 deployment_id uuid primary key references public.algo_deployments(id) on delete cascade,
 owner_id uuid not null references auth.users(id) on delete cascade,
 next_run_at timestamptz not null default now(),
 lease_token uuid,
 lease_until timestamptz,
 deployment_revision timestamptz not null,
 last_candle_at timestamptz
);
alter table public.strategy_signal_jobs enable row level security;
revoke all on public.strategy_signal_jobs from public,anon,authenticated;
grant select,insert,update,delete on public.strategy_signal_jobs to service_role;
create index if not exists strategy_signal_jobs_due on public.strategy_signal_jobs(next_run_at);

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
 on conflict(deployment_id) do update set next_run_at=excluded.next_run_at,lease_token=t,lease_until=excluded.lease_until,deployment_revision=d.updated_at;
 return query select to_jsonb(d),t;
end $$;
revoke all on function public.claim_strategy_signal(uuid,uuid) from public,anon,authenticated;
grant execute on function public.claim_strategy_signal(uuid,uuid) to service_role;

create or replace function public.finish_strategy_signal(p_deployment_id uuid,p_owner_id uuid,p_token uuid,p_strategy_revision timestamptz,p_candle_at timestamptz,p_signal text,p_price numeric,p_state text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare d public.algo_deployments%rowtype; j public.strategy_signal_jobs%rowtype; stamp timestamptz:=clock_timestamp();
begin
 select * into d from public.algo_deployments where id=p_deployment_id and owner_id=p_owner_id for update;
 if not found then return false;end if;
 select * into j from public.strategy_signal_jobs where deployment_id=d.id and owner_id=p_owner_id for update;
 if not found or j.lease_token is distinct from p_token or j.lease_until<=stamp then return false;end if;
 update public.strategy_signal_jobs set lease_token=null,lease_until=null,next_run_at=stamp+interval '60 seconds' where deployment_id=d.id;
 if d.status<>'active' or d.mode<>'paper' or d.updated_at is distinct from j.deployment_revision then return false;end if;
 if p_state='evaluated' then
  if exists(select 1 from public.trading_kill_switches where owner_id=p_owner_id and enabled) then p_state:='paused';
  elsif not exists(select 1 from public.strategies s where s.id=d.strategy_id and s.owner_id=p_owner_id and s.updated_at=p_strategy_revision) then p_state:='changed';
  elsif p_candle_at is null or p_candle_at>stamp or p_signal is null or p_signal not in ('long','short','flat') or p_price is null or p_price<=0 or p_price::text in ('NaN','Infinity','-Infinity') then p_state:='unavailable';
  elsif j.last_candle_at is not null and p_candle_at<=j.last_candle_at then return false;
  end if;
 end if;
 if p_state='evaluated' then
  update public.strategy_signal_jobs set last_candle_at=p_candle_at where deployment_id=d.id;
  update public.algo_deployments set last_evaluation_at=stamp,last_signal=p_signal,last_price=p_price,last_action='signal-preview-only',runtime_health='evaluated',runtime_error=null,evaluation_count=evaluation_count+1,updated_at=stamp where id=d.id;
 else
  update public.algo_deployments set last_evaluation_at=stamp,last_signal=null,last_action='no-order',runtime_health='waiting',runtime_error=case p_state when 'paused' then 'New entries are paused.' when 'unsupported' then 'This strategy or market is not supported by the background preview.' when 'changed' then 'Strategy changed; waiting for next evaluation.' else 'Recent completed provider candles are unavailable.' end,updated_at=stamp where id=d.id;
 end if;
 return true;
end $$;
revoke all on function public.finish_strategy_signal(uuid,uuid,uuid,timestamptz,timestamptz,text,numeric,text) from public,anon,authenticated;
grant execute on function public.finish_strategy_signal(uuid,uuid,uuid,timestamptz,timestamptz,text,numeric,text) to service_role;
commit;
