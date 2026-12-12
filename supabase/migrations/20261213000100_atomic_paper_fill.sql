-- Service-only atomic paper ledger writes. User ownership is verified by the server.
begin;
create or replace function public.record_paper_fill(p_owner_id uuid,p_order jsonb,p_fees numeric,p_expected_updated_at timestamptz)
returns void language plpgsql security invoker set search_path='' as $$
declare a public.paper_accounts%rowtype; p public.paper_positions%rowtype;
 q numeric; signed_q numeric; price numeric; old_q numeric; old_avg numeric; new_q numeric; avg_after numeric;
 realized numeric:=0; cash_after numeric; equity_after numeric; stop_after numeric; target_after numeric;
 sym text:=p_order->>'symbol'; mkt text:=p_order->>'market'; inst text:=p_order->>'instrumentId'; direction text:=p_order->>'side';
 at_time timestamptz:=clock_timestamp();
begin
 select * into a from public.paper_accounts where id=(p_order->>'accountId')::uuid and owner_id=p_owner_id for update;
 if not found then raise exception 'Paper account unavailable'; end if;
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
-- Preserve existing cron RPC contract, but lock in the same order as entry
-- and recheck the latest protection level before closing automatically.
create or replace function public.settle_paper_position(p_position_id uuid,p_exit_price numeric,p_reason text default 'automatic')
returns table(settled boolean,owner_id uuid,symbol text,realized_pnl numeric,closed_at timestamptz)
language plpgsql security definer set search_path='' as $$
declare p public.paper_positions%rowtype; a public.paper_accounts%rowtype; realized numeric; cash_after numeric; eq_after numeric;
 closed_time timestamptz:=clock_timestamp(); account_ref uuid; owner_ref uuid; stop_hit boolean; target_hit boolean;
begin
 if p_exit_price is null or p_exit_price<=0 or p_exit_price::text in ('NaN','Infinity','-Infinity') then raise exception 'Invalid exit price';end if;
 select pp.account_id,pp.owner_id into account_ref,owner_ref from public.paper_positions pp where pp.id=p_position_id and pp.quantity<>0;
 if not found then return query select false,null::uuid,null::text,0::numeric,closed_time;return;end if;
 select * into a from public.paper_accounts pa where pa.id=account_ref and pa.owner_id=owner_ref for update;
 if not found then raise exception 'Paper account unavailable';end if;
 select * into p from public.paper_positions pp where pp.id=p_position_id and pp.account_id=account_ref and pp.owner_id=owner_ref and pp.quantity<>0 for update;
 if not found then return query select false,null::uuid,null::text,0::numeric,closed_time;return;end if;
 stop_hit:=coalesce(p.stop_loss>0 and (case when p.quantity>0 then p_exit_price<=p.stop_loss else p_exit_price>=p.stop_loss end),false);
 target_hit:=coalesce(p.target_price>0 and (case when p.quantity>0 then p_exit_price>=p.target_price else p_exit_price<=p.target_price end),false);
 if p_reason is null or not (p_reason='manual' or p_reason='stop-loss' and stop_hit or p_reason='target' and target_hit or p_reason='automatic' and (stop_hit or target_hit)) then
   return query select false,null::uuid,null::text,0::numeric,closed_time;return;
 end if;
 realized:=(p_exit_price-p.average_price)*p.quantity;
 cash_after:=a.cash_balance+p_exit_price*p.quantity;
 insert into public.paper_trade_closures(owner_id,account_id,position_id,symbol,market,quantity,average_price,exit_price,realized_pnl,closed_at)
 values(p.owner_id,p.account_id,p.id,p.symbol,p.market,p.quantity,p.average_price,p_exit_price,realized,closed_time);
 update public.paper_positions pp set quantity=0,mark_price=p_exit_price,unrealized_pnl=0,realized_pnl=coalesce(pp.realized_pnl,0)+realized,stop_loss=null,target_price=null,updated_at=closed_time where pp.id=p.id;
 select cash_after+coalesce(sum(pp.quantity*pp.mark_price),0) into eq_after from public.paper_positions pp where pp.account_id=p.account_id and pp.owner_id=p.owner_id;
 update public.paper_accounts pa set cash_balance=cash_after,buying_power=greatest(0,cash_after),equity=eq_after,daily_pnl=coalesce(pa.daily_pnl,0)+realized,total_pnl=coalesce(pa.total_pnl,0)+realized,updated_at=closed_time where pa.id=p.account_id;
 return query select true,p.owner_id,p.symbol,realized,closed_time;
end $$;
revoke all on function public.settle_paper_position(uuid,numeric,text) from public,anon,authenticated;
grant execute on function public.settle_paper_position(uuid,numeric,text) to service_role;
commit;
