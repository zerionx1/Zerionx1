-- Serialize account reset and capital changes with fills and settlements.
begin;
create or replace function public.reset_paper_ledger(p_owner_id uuid,p_account_id uuid,p_capital numeric,p_clear_history boolean,p_expected_updated_at timestamptz)
returns void language plpgsql security invoker set search_path='' as $$
declare a public.paper_accounts%rowtype; capital numeric; stamp timestamptz;
begin
 select * into a from public.paper_accounts where id=p_account_id and owner_id=p_owner_id for update;
 if not found then raise exception 'Paper account unavailable'; end if;
 if p_expected_updated_at is null or a.updated_at is distinct from p_expected_updated_at then
  raise exception 'Paper account changed; refresh before retrying';
 end if;
 if p_clear_history is null then raise exception 'Invalid reset mode'; end if;
 capital:=coalesce(p_capital,a.starting_balance);
 if capital is null or capital::text in ('NaN','Infinity','-Infinity') or capital<1000 or capital>100000000 then
  raise exception 'Invalid paper capital';
 end if;
 if not p_clear_history and exists(select 1 from public.paper_positions where owner_id=p_owner_id and account_id=a.id and quantity<>0) then
  raise exception 'Close all paper positions first';
 end if;
 if p_clear_history then
  delete from public.paper_trade_closures where owner_id=p_owner_id and account_id=a.id;
  delete from public.paper_orders where owner_id=p_owner_id and account_id=a.id;
  delete from public.paper_positions where owner_id=p_owner_id and account_id=a.id;
 end if;
 stamp:=clock_timestamp();
 update public.paper_accounts set starting_balance=capital,cash_balance=capital,equity=capital,buying_power=capital,
  daily_pnl=0,total_pnl=0,reset_at=stamp,updated_at=stamp where id=a.id and owner_id=p_owner_id;
end $$;
revoke all on function public.reset_paper_ledger(uuid,uuid,numeric,boolean,timestamptz) from public,anon,authenticated;
grant execute on function public.reset_paper_ledger(uuid,uuid,numeric,boolean,timestamptz) to service_role;
commit;
