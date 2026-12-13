-- Reprice only unchanged positions using recent provider observations.
-- Recalculate equity from committed rows under the same account lock.
begin;
create or replace function public.mark_paper_ledger(p_owner_id uuid,p_account_id uuid,p_marks jsonb)
returns table(equity numeric,unrealized numeric) language plpgsql security invoker set search_path='' as $$
declare a public.paper_accounts%rowtype; item jsonb; price numeric; observed timestamptz; version_at timestamptz;
 stamp timestamptz; next_equity numeric; next_unrealized numeric;
begin
 select * into a from public.paper_accounts where id=p_account_id and owner_id=p_owner_id for update;
 if not found then raise exception 'Paper account unavailable';end if;
 if p_marks is null or jsonb_typeof(p_marks)<>'array' or jsonb_array_length(p_marks)>1000 then raise exception 'Invalid marks';end if;
 stamp:=clock_timestamp();
 for item in select value from jsonb_array_elements(p_marks) loop
  price:=(item->>'price')::numeric; observed:=(item->>'observedAt')::timestamptz; version_at:=(item->>'expectedUpdatedAt')::timestamptz;
  if price is null or price<=0 or price::text in ('NaN','Infinity','-Infinity') or observed is null or version_at is null
   or observed<stamp-interval '20 seconds' or observed>stamp+interval '1 second' then continue;end if;
  update public.paper_positions pp set mark_price=price,unrealized_pnl=(price-pp.average_price)*pp.quantity,updated_at=stamp
   where pp.id=(item->>'id')::uuid and pp.owner_id=p_owner_id and pp.account_id=a.id and pp.quantity<>0
    and pp.updated_at=version_at and pp.instrument_id=item->>'instrumentId'
    and pp.mark_price is distinct from price;
 end loop;
 select a.cash_balance+coalesce(sum(pp.quantity*pp.mark_price),0),coalesce(sum(pp.unrealized_pnl) filter(where pp.quantity<>0),0)
 into next_equity,next_unrealized from public.paper_positions pp where pp.owner_id=p_owner_id and pp.account_id=a.id;
 update public.paper_accounts pa set equity=next_equity,buying_power=greatest(0,a.cash_balance),updated_at=stamp
 where pa.id=a.id and (pa.equity is distinct from next_equity or pa.buying_power is distinct from greatest(0,a.cash_balance));
 return query select next_equity,next_unrealized;
end $$;
revoke all on function public.mark_paper_ledger(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.mark_paper_ledger(uuid,uuid,jsonb) to service_role;
commit;
