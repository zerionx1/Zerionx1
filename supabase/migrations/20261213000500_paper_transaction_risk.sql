-- Serialize policy changes and entry fills per owner.
-- Exit settlement deliberately remains available during an emergency stop.
begin;
create or replace function public.serialize_paper_policy_change()
returns trigger language plpgsql security invoker set search_path='' as $$
declare owner_ref uuid;
begin
 if tg_op='DELETE' then owner_ref:=old.owner_id;
 else
  owner_ref:=new.owner_id;
  if tg_op='UPDATE' and new.owner_id is distinct from old.owner_id then raise exception 'Policy owner cannot change';end if;
 end if;
 perform pg_advisory_xact_lock(hashtextextended(owner_ref::text,71025));
 if tg_op='DELETE' then return old;end if;
 return new;
end $$;
revoke all on function public.serialize_paper_policy_change() from public,anon,authenticated;
drop trigger if exists serialize_paper_kill_switch on public.trading_kill_switches;
create trigger serialize_paper_kill_switch before insert or update or delete on public.trading_kill_switches
 for each row execute function public.serialize_paper_policy_change();
drop trigger if exists serialize_paper_risk_controls on public.trading_risk_controls;
create trigger serialize_paper_risk_controls before insert or update or delete on public.trading_risk_controls
 for each row execute function public.serialize_paper_policy_change();

create or replace function public.assert_paper_fill_risk(a public.paper_accounts,p_position_id uuid,p_old_qty numeric,p_new_qty numeric,p_order_qty numeric,p_price numeric,p_fees numeric,p_stop numeric,p_target numeric)
returns void language plpgsql security invoker set search_path='' as $$
declare policy public.trading_risk_controls%rowtype;
 open_count integer; trade_count integer; exposure numeric; budget numeric; position_risk numeric;
 increases_risk boolean; day_start timestamptz;
begin
 select * into policy from public.trading_risk_controls where owner_id=a.owner_id and mode='paper';
 if not found then
  policy.risk_per_trade_pct:=1;policy.max_open_positions:=3;policy.max_trades_per_day:=20;
  policy.stop_after_daily_loss:=true;policy.stop_after_daily_target:=false;policy.min_risk_reward:=1.5;
 end if;
 if a.equity<=0 or a.equity::text in ('NaN','Infinity','-Infinity') or a.daily_pnl::text in ('NaN','Infinity','-Infinity')
  or policy.risk_per_trade_pct is null or policy.risk_per_trade_pct<=0 or policy.risk_per_trade_pct>100
  or policy.risk_per_trade_pct::text in ('NaN','Infinity','-Infinity')
  or policy.max_open_positions is null or policy.max_open_positions<1
  or policy.max_trades_per_day is null or policy.max_trades_per_day<1
  or policy.min_risk_reward is null or policy.min_risk_reward<=0 or policy.min_risk_reward::text in ('NaN','Infinity','-Infinity')
  or exists(select 1 from unnest(array[policy.daily_max_loss,policy.daily_profit_target,policy.max_loss_per_trade,policy.max_total_exposure]) v where v is not null and (v<=0 or v::text in ('NaN','Infinity','-Infinity'))) then
  raise exception 'Unable to verify paper risk settings';
 end if;
 if policy.stop_after_daily_loss and policy.daily_max_loss is not null and a.daily_pnl-p_fees<=-policy.daily_max_loss then
  raise exception 'Daily paper loss limit reached';end if;
 if policy.stop_after_daily_target and policy.daily_profit_target is not null and a.daily_pnl>=policy.daily_profit_target then
  raise exception 'Daily paper profit target reached';end if;
 day_start:=date_trunc('day',clock_timestamp() at time zone 'UTC') at time zone 'UTC';
 select count(*) into trade_count from public.paper_orders po where po.owner_id=a.owner_id and po.account_id=a.id
  and po.created_at>=day_start and po.status in ('filled','partially-filled','pending');
 if trade_count>=policy.max_trades_per_day then raise exception 'Daily paper trade limit reached';end if;
 select count(*),coalesce(sum(abs(pp.quantity*pp.mark_price)),0) into open_count,exposure
 from public.paper_positions pp where pp.owner_id=a.owner_id and pp.account_id=a.id and pp.quantity<>0 and pp.id is distinct from p_position_id;
 if p_new_qty<>0 then open_count:=open_count+1;exposure:=exposure+abs(p_new_qty*p_price);end if;
 if open_count>policy.max_open_positions then raise exception 'Paper position limit reached';end if;
 if exposure::text in ('NaN','Infinity','-Infinity') then raise exception 'Unable to verify paper exposure';end if;
 if policy.max_total_exposure is not null and exposure>policy.max_total_exposure then raise exception 'Paper exposure limit reached';end if;
 increases_risk:=p_new_qty<>0 and (p_old_qty=0 or sign(p_old_qty)<>sign(p_new_qty) or abs(p_new_qty)>abs(p_old_qty));
 if increases_risk then
  if p_stop is null or p_stop<=0 or p_stop::text in ('NaN','Infinity','-Infinity') or (case when p_new_qty>0 then p_stop>=p_price else p_stop<=p_price end) then
   raise exception 'Valid paper stop loss required';end if;
  if p_target is not null and (p_target<=0 or p_target::text in ('NaN','Infinity','-Infinity') or (case when p_new_qty>0 then p_target<=p_price else p_target>=p_price end)) then
   raise exception 'Invalid paper target';end if;
  budget:=least(a.equity*policy.risk_per_trade_pct/100,coalesce(policy.max_loss_per_trade,a.equity));
  position_risk:=abs(p_price-p_stop)*greatest(abs(p_new_qty),p_order_qty)+p_fees;
  if position_risk>budget then raise exception 'Paper risk budget exceeded';end if;
  if p_target is not null and abs(p_target-p_price)/abs(p_price-p_stop)<policy.min_risk_reward then raise exception 'Paper reward-to-risk limit not met';end if;
 end if;
end $$;
revoke all on function public.assert_paper_fill_risk(public.paper_accounts,uuid,numeric,numeric,numeric,numeric,numeric,numeric,numeric) from public,anon,authenticated;
grant execute on function public.assert_paper_fill_risk(public.paper_accounts,uuid,numeric,numeric,numeric,numeric,numeric,numeric,numeric) to service_role;

create or replace function public.record_paper_fill(p_owner_id uuid,p_order jsonb,p_fees numeric,p_expected_updated_at timestamptz)
returns void language plpgsql security invoker set search_path='' as $$
declare a public.paper_accounts%rowtype; p public.paper_positions%rowtype;
 q numeric; signed_q numeric; price numeric; old_q numeric; old_avg numeric; new_q numeric; avg_after numeric;
 realized numeric:=0; cash_after numeric; equity_after numeric; stop_after numeric; target_after numeric;
 sym text:=p_order->>'symbol'; mkt text:=p_order->>'market'; inst text:=p_order->>'instrumentId'; direction text:=p_order->>'side';
 at_time timestamptz:=clock_timestamp();
begin
 perform pg_advisory_xact_lock(hashtextextended(p_owner_id::text,71025));
 select * into a from public.paper_accounts where id=(p_order->>'accountId')::uuid and owner_id=p_owner_id for update;
 if not found then raise exception 'Paper account unavailable'; end if;
 if a.daily_pnl_day is distinct from (clock_timestamp() at time zone 'UTC')::date then
   raise exception 'Trading day changed; refresh account before retrying';
 end if;
 if exists(select 1 from public.paper_orders where owner_id=p_owner_id and client_order_id=p_order->>'clientOrderId') then
   raise exception 'Paper order already recorded';
 end if;
 if p_expected_updated_at is null or a.updated_at is distinct from p_expected_updated_at then
   raise exception 'Paper account changed; review before retrying';
 end if;
 if exists(select 1 from public.trading_kill_switches where owner_id=p_owner_id and enabled) then
   raise exception 'New entries paused';
 end if;
 q:=(p_order->>'filledQuantity')::numeric;price:=(p_order->>'averageFillPrice')::numeric;
 if q is null or q<=0 or q>1000000 or q::text in ('NaN','Infinity','-Infinity') or price is null or price<=0 or price::text in ('NaN','Infinity','-Infinity')
    or p_fees is null or p_fees<0 or p_fees::text in ('NaN','Infinity','-Infinity')
    or direction is null or direction not in ('buy','sell') or p_order->>'status' is distinct from 'filled'
    or p_order->>'type' is distinct from 'market' or sym is null or mkt is null or inst is null then
   raise exception 'Invalid paper fill';
 end if;
 signed_q:=case when direction='buy' then q else -q end;
 select * into p from public.paper_positions where account_id=a.id and owner_id=p_owner_id and symbol=sym and market=mkt for update;
 if p.id is not null and p.quantity<>0 and p.instrument_id is distinct from inst then raise exception 'Paper instrument mismatch';end if;
 old_q:=coalesce(p.quantity,0);old_avg:=coalesce(p.average_price,0);new_q:=old_q+signed_q;
 if old_q<>0 and sign(old_q)<>sign(signed_q) then realized:=(price-old_avg)*least(abs(old_q),abs(signed_q))*sign(old_q);end if;
 avg_after:=case when new_q=0 then 0 when old_q=0 or sign(old_q)=sign(signed_q) then (abs(old_q)*old_avg+q*price)/abs(new_q)
  when abs(signed_q)>abs(old_q) then price else old_avg end;
 if new_q=0 then stop_after:=null;target_after:=null;
 elsif old_q<>0 and sign(old_q)<>sign(signed_q) and sign(new_q)=sign(old_q) then stop_after:=p.stop_loss;target_after:=p.target_price;
 else stop_after:=(p_order->>'stopLoss')::numeric;target_after:=(p_order->>'targetPrice')::numeric;end if;
 perform public.assert_paper_fill_risk(a,p.id,old_q,new_q,q,price,p_fees,stop_after,target_after);
 cash_after:=a.cash_balance-signed_q*price-p_fees;
 if cash_after<0 then raise exception 'Insufficient paper buying power';end if;
 if p.id is null then
  insert into public.paper_positions(owner_id,account_id,symbol,market,instrument_id,quantity,average_price,mark_price,unrealized_pnl,realized_pnl,stop_loss,target_price,opened_at,updated_at)
   values(p_owner_id,a.id,sym,mkt,inst,new_q,avg_after,price,(price-avg_after)*new_q,realized,stop_after,target_after,at_time,at_time);
 else
  update public.paper_positions set instrument_id=inst,quantity=new_q,average_price=avg_after,mark_price=price,unrealized_pnl=(price-avg_after)*new_q,
   realized_pnl=coalesce(p.realized_pnl,0)+realized,stop_loss=stop_after,target_price=target_after,
   opened_at=case when old_q=0 or sign(old_q)<>sign(new_q) then at_time else p.opened_at end,updated_at=at_time where id=p.id;
 end if;
 insert into public.paper_orders(id,owner_id,account_id,client_order_id,status,order_data,created_at,updated_at)
  values((p_order->>'id')::uuid,p_owner_id,a.id,p_order->>'clientOrderId','filled',p_order,at_time,at_time);
 select cash_after+coalesce(sum(quantity*mark_price),0) into equity_after from public.paper_positions where account_id=a.id and owner_id=p_owner_id;
 update public.paper_accounts set cash_balance=cash_after,buying_power=greatest(0,cash_after),equity=equity_after,daily_pnl=coalesce(daily_pnl,0)+realized-p_fees,total_pnl=coalesce(total_pnl,0)+realized-p_fees,updated_at=at_time where id=a.id;
end $$;
revoke all on function public.record_paper_fill(uuid,jsonb,numeric,timestamptz) from public,anon,authenticated;
grant execute on function public.record_paper_fill(uuid,jsonb,numeric,timestamptz) to service_role;
commit;
