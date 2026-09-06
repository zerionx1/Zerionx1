begin;

alter table if exists public.paper_positions add column if not exists instrument_id text;
alter table if exists public.trade_proposals
  add column if not exists external_order_key text,
  add column if not exists provider_status text,
  add column if not exists reconciled_at timestamptz;
create index if not exists trade_proposals_provider_status_idx on public.trade_proposals(owner_id, broker_key, provider_status, created_at desc);
create index if not exists paper_positions_open_instrument_idx on public.paper_positions(instrument_id) where quantity <> 0;

drop function if exists public.settle_paper_position(uuid,numeric,text);
create function public.settle_paper_position(p_position_id uuid,p_exit_price numeric,p_reason text default 'automatic')
returns table(settled boolean,owner_id uuid,symbol text,realized_pnl numeric,closed_at timestamptz)
language plpgsql security definer set search_path=public as $$
declare p public.paper_positions%rowtype; a public.paper_accounts%rowtype; realized numeric; cash_after numeric; eq_after numeric; closed_time timestamptz:=now();
begin
  select * into p from public.paper_positions where id=p_position_id and quantity<>0 for update;
  if not found then return query select false,null::uuid,null::text,0::numeric,closed_time; return; end if;
  if p_exit_price is null or p_exit_price<=0 then raise exception 'exit price must be positive'; end if;
  select * into a from public.paper_accounts where id=p.account_id and owner_id=p.owner_id for update;
  if not found then raise exception 'paper account not found'; end if;
  realized := (p_exit_price-p.average_price)*p.quantity;
  cash_after := a.cash_balance + p_exit_price*p.quantity;
  insert into public.paper_trade_closures(owner_id,account_id,position_id,symbol,market,quantity,average_price,exit_price,realized_pnl,closed_at)
  values(p.owner_id,p.account_id,p.id,p.symbol,p.market,p.quantity,p.average_price,p_exit_price,realized,closed_time);
  update public.paper_positions set quantity=0,mark_price=p_exit_price,unrealized_pnl=0,realized_pnl=coalesce(realized_pnl,0)+realized,updated_at=closed_time where id=p.id;
  select cash_after + coalesce(sum(quantity*mark_price),0) into eq_after from public.paper_positions where account_id=p.account_id and owner_id=p.owner_id and id<>p.id and quantity<>0;
  update public.paper_accounts set cash_balance=cash_after,buying_power=greatest(0,cash_after),equity=eq_after,daily_pnl=coalesce(daily_pnl,0)+realized,total_pnl=coalesce(total_pnl,0)+realized,updated_at=closed_time where id=p.account_id;
  return query select true,p.owner_id,p.symbol,realized,closed_time;
end $$;
revoke all on function public.settle_paper_position(uuid,numeric,text) from public,anon,authenticated;
grant execute on function public.settle_paper_position(uuid,numeric,text) to service_role;

commit;
