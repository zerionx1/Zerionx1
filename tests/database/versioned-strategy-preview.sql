do $$
declare u uuid:=gen_random_uuid();sid uuid;did uuid;rev timestamptz;t uuid;bar timestamptz:=clock_timestamp()-interval '1 minute';definition jsonb:='{"nodes":[]}'::jsonb;
begin
 insert into auth.users(id) values(u);
 insert into public.strategies(owner_id,name,status,definition) values(u,'Versioned','paper-ready',definition) returning id,updated_at into sid,rev;
 insert into public.algo_deployments(owner_id,name,strategy_id,mode,market,symbol,capital,status) values(u,'Preview',sid,'paper','crypto','BTC/USDT',1000,'active') returning id into did;
 if not exists(select 1 from public.algo_deployments where id=did and instrument_id='coindcx:B-BTC_USDT') then raise exception 'Missing canonical instrument';end if;
 begin
  update public.algo_deployments set instrument_id='coindcx:B-ETH_USDT' where id=did;
  raise exception 'Wrong instrument accepted';
 exception when others then if sqlerrm='Wrong instrument accepted' then raise;end if;end;
 select token into t from public.claim_strategy_signal(u,did);
 -- A version change without a timestamp change must still invalidate the result.
 update public.strategies set version=2 where id=sid;
 perform public.finish_versioned_strategy_signal(did,u,t,rev,1,definition,repeat('a',64),bar,'long',100,'evaluated');
 if exists(select 1 from public.algo_deployments where id=did and last_action='signal-preview-only') then raise exception 'Old definition accepted';end if;
 update public.strategy_signal_jobs set next_run_at=clock_timestamp()-interval '1 second' where deployment_id=did;
 select token into t from public.claim_strategy_signal(u,did);
 if not public.finish_versioned_strategy_signal(did,u,t,rev,2,definition,repeat('b',64),bar,'long',100,'evaluated') then raise exception 'Valid preview not recorded';end if;
 if not exists(select 1 from public.strategy_signal_jobs where deployment_id=did and last_strategy_checksum=repeat('b',64)) then raise exception 'Missing checksum';end if;
 if exists(select 1 from public.paper_orders where owner_id=u) then raise exception 'Preview placed an order';end if;
end $$;

-- Changing execution-relevant settings directly must invalidate a leased result.
do $$
declare u uuid:=gen_random_uuid();sid uuid;did uuid;rev timestamptz;t uuid;bar timestamptz:=clock_timestamp()-interval '1 minute';snap jsonb:='{}';
begin
 insert into auth.users(id) values(u);
 insert into public.strategies(owner_id,name,status,definition) values(u,'Edit','paper-ready',snap) returning id,updated_at into sid,rev;
 insert into public.algo_deployments(owner_id,name,strategy_id,mode,market,symbol,capital,status) values(u,'Edit',sid,'paper','crypto','BTC/USDT',1000,'active') returning id into did;
 select token into t from public.claim_strategy_signal(u,did);
 update public.algo_deployments set capital=2000 where id=did;
 if public.finish_versioned_strategy_signal(did,u,t,rev,1,snap,repeat('a',64),bar,'long',100,'evaluated') then raise exception 'Edited deployment accepted old result';end if;
end $$;
