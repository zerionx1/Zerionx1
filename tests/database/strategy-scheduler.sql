-- Isolated PostgreSQL fixture; no real data or orders.
do $$
declare owner_a uuid:=gen_random_uuid();owner_b uuid:=gen_random_uuid();sid uuid;did uuid;live_id uuid;
 rev timestamptz;token_a uuid;token_b uuid;d jsonb;finished boolean;bar timestamptz:=clock_timestamp()-interval '1 minute';
begin
 insert into auth.users(id) values(owner_a),(owner_b);
 insert into public.strategies(owner_id,name,status,definition) values(owner_a,'Test','paper-ready','{}') returning id,updated_at into sid,rev;
 insert into public.algo_deployments(owner_id,name,strategy_id,mode,market,symbol,capital,status)
 values(owner_a,'Preview',sid,'paper','crypto','BTC/USDT',1000,'active') returning id into did;
 insert into public.algo_deployments(owner_id,name,strategy_id,mode,market,symbol,capital,status)
 values(owner_a,'Live',sid,'live','crypto','BTC/USDT',1000,'active') returning id into live_id;
 if exists(select 1 from public.claim_strategy_signal(owner_b,did)) then raise exception 'Cross-owner claim';end if;
 if exists(select 1 from public.claim_strategy_signal(owner_a,live_id)) then raise exception 'Live claim';end if;
 select deployment,token into d,token_a from public.claim_strategy_signal(owner_a,did);
 if token_a is null or d->>'id'<>did::text then raise exception 'Missing claim';end if;
 if exists(select 1 from public.claim_strategy_signal(owner_a,did)) then raise exception 'Double claim';end if;
 -- Simulate process death.
 update public.strategy_signal_jobs set lease_until=clock_timestamp()-interval '1 second',next_run_at=clock_timestamp()-interval '1 second' where deployment_id=did;
 select token into token_b from public.claim_strategy_signal(owner_a,did);
 if token_b is null or token_b=token_a then raise exception 'Lease recovery failed';end if;
 if public.finish_strategy_signal(did,owner_a,token_a,rev,bar,'long',100,'evaluated') then raise exception 'Expired claim completed';end if;
 if public.finish_strategy_signal(did,owner_b,token_b,rev,bar,'long',100,'evaluated') then raise exception 'Cross-owner finish';end if;
 finished:=public.finish_strategy_signal(did,owner_a,token_b,rev,bar,'long',100,'evaluated');
 if finished is distinct from true or not exists(select 1 from public.algo_deployments where id=did and last_action='signal-preview-only' and evaluation_count=1) then raise exception 'Preview not recorded';end if;
 update public.strategy_signal_jobs set next_run_at=clock_timestamp()-interval '1 second' where deployment_id=did;
 select token into token_b from public.claim_strategy_signal(owner_a,did);
 if public.finish_strategy_signal(did,owner_a,token_b,rev,bar,'long',100,'evaluated') then raise exception 'Same candle recorded twice';end if;
 update public.strategy_signal_jobs set next_run_at=clock_timestamp()-interval '1 second' where deployment_id=did;
 select token into token_b from public.claim_strategy_signal(owner_a,did);
 update public.algo_deployments set status='paused',updated_at=clock_timestamp() where id=did;
 if public.finish_strategy_signal(did,owner_a,token_b,rev,bar+interval '1 second','long',100,'evaluated') then raise exception 'Paused result recorded';end if;
 if exists(select 1 from public.claim_strategy_signal(owner_a,did)) then raise exception 'Paused job claimed';end if;
 if has_function_privilege('authenticated','public.claim_strategy_signal(uuid,uuid)','EXECUTE') or has_function_privilege('anon','public.finish_strategy_signal(uuid,uuid,uuid,timestamptz,timestamptz,text,numeric,text)','EXECUTE') then raise exception 'Public scheduler privilege';end if;
 if exists(select 1 from public.paper_orders where owner_id=owner_a) then raise exception 'Signal preview placed an order';end if;
end $$;
