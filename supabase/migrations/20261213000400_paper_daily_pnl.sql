-- UTC daily realized P&L, consistent with the existing UTC daily trade count.
-- Legacy accumulated daily values are preserved on migration day; history
-- cannot reliably reconstruct old commissions and partial closes.
begin;
alter table public.paper_accounts add column if not exists daily_pnl_day date not null default ((clock_timestamp() at time zone 'UTC')::date);

create or replace function public.paper_daily_pnl_on_update()
returns trigger language plpgsql security invoker set search_path='' as $$
declare current_day date:=(clock_timestamp() at time zone 'UTC')::date;
begin
 if new.reset_at is distinct from old.reset_at then
  new.daily_pnl:=0;
 elsif old.daily_pnl_day is distinct from current_day then
  new.daily_pnl:=new.total_pnl-old.total_pnl;
 else
  new.daily_pnl:=old.daily_pnl+new.total_pnl-old.total_pnl;
 end if;
 new.daily_pnl_day:=current_day;
 return new;
end $$;
drop trigger if exists paper_daily_pnl_update on public.paper_accounts;
create trigger paper_daily_pnl_update before update on public.paper_accounts
 for each row execute function public.paper_daily_pnl_on_update();
revoke all on function public.paper_daily_pnl_on_update() from public,anon,authenticated;

create or replace function public.refresh_paper_trading_day(p_owner_id uuid,p_account_id uuid)
returns setof public.paper_accounts language plpgsql security invoker set search_path='' as $$
begin
 update public.paper_accounts pa set updated_at=clock_timestamp()
 where pa.owner_id=p_owner_id and pa.id=p_account_id and pa.daily_pnl_day is distinct from (clock_timestamp() at time zone 'UTC')::date;
 return query select pa.* from public.paper_accounts pa where pa.owner_id=p_owner_id and pa.id=p_account_id;
end $$;
revoke all on function public.refresh_paper_trading_day(uuid,uuid) from public,anon,authenticated;
grant execute on function public.refresh_paper_trading_day(uuid,uuid) to service_role;

-- Entries must use the current trading-day snapshot, including at midnight.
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
