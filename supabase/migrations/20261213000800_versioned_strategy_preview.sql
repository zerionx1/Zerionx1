-- Bind supported spot deployments to exact provider identity and attest the evaluated definition.
begin;
alter table public.algo_deployments add column if not exists instrument_id text;
alter table public.strategy_signal_jobs add column if not exists last_strategy_checksum text;
create or replace function public.bind_strategy_instrument()
returns trigger language plpgsql security invoker set search_path='' as $$
declare candidate text;
begin
 candidate:=case when new.market='crypto' then
 case upper(regexp_replace(trim(new.symbol),'^coindcx:','','i'))
 when 'BTC/USDT' then 'coindcx:B-BTC_USDT' when 'B-BTC_USDT' then 'coindcx:B-BTC_USDT'
 when 'ETH/USDT' then 'coindcx:B-ETH_USDT' when 'B-ETH_USDT' then 'coindcx:B-ETH_USDT'
 when 'SOL/USDT' then 'coindcx:B-SOL_USDT' when 'B-SOL_USDT' then 'coindcx:B-SOL_USDT' end end;
 if new.instrument_id is not null and new.instrument_id is distinct from candidate then
  raise exception 'Unsupported or mismatched strategy instrument';
 end if;
 new.instrument_id:=candidate;
 return new;
end $$;
drop trigger if exists bind_strategy_instrument on public.algo_deployments;
create trigger bind_strategy_instrument before insert or update of market,symbol,instrument_id on public.algo_deployments for each row execute function public.bind_strategy_instrument();
update public.algo_deployments set instrument_id=null where instrument_id is null and market='crypto';
revoke all on function public.bind_strategy_instrument() from public,anon,authenticated;

create or replace function public.finish_versioned_strategy_signal(p_deployment_id uuid,p_owner_id uuid,p_token uuid,p_strategy_revision timestamptz,p_strategy_version integer,p_definition jsonb,p_checksum text,p_candle_at timestamptz,p_signal text,p_price numeric,p_state text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare d public.algo_deployments%rowtype; recorded boolean;
begin
 select * into d from public.algo_deployments where id=p_deployment_id and owner_id=p_owner_id for update;
 if not found then return false;end if;
 if p_state='evaluated' then
  if d.instrument_id is null or p_checksum is null or p_checksum !~ '^[0-9a-f]{64}$' then p_state:='unsupported';
  else
   perform 1 from public.strategies s where s.id=d.strategy_id and s.owner_id=p_owner_id and s.updated_at=p_strategy_revision and s.version=p_strategy_version and s.definition=p_definition and s.status in ('validated','paper-ready') for share;
   if not found then p_state:='changed';end if;
  end if;
 end if;
 recorded:=public.finish_strategy_signal(p_deployment_id,p_owner_id,p_token,p_strategy_revision,p_candle_at,p_signal,p_price,p_state);
 if recorded and p_state='evaluated' and exists(select 1 from public.algo_deployments where id=d.id and last_action='signal-preview-only') then
  update public.strategy_signal_jobs set last_strategy_checksum=p_checksum where deployment_id=d.id;
 end if;
 return recorded;
end $$;
revoke all on function public.finish_versioned_strategy_signal(uuid,uuid,uuid,timestamptz,integer,jsonb,text,timestamptz,text,numeric,text) from public,anon,authenticated;
grant execute on function public.finish_versioned_strategy_signal(uuid,uuid,uuid,timestamptz,integer,jsonb,text,timestamptz,text,numeric,text) to service_role;
commit;
