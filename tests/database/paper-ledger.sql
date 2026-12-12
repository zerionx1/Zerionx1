-- Isolated regression test, never run against production.
do $$
declare owner_a uuid:=gen_random_uuid();owner_b uuid:=gen_random_uuid();a public.paper_accounts%rowtype;
 order_a jsonb;position_id uuid;result boolean;before_fill timestamptz;cash numeric;
begin
 insert into auth.users(id) values(owner_a),(owner_b);
 select * into a from public.paper_accounts where owner_id=owner_a;
 before_fill:=a.updated_at;
 order_a:=jsonb_build_object('id',gen_random_uuid(),'accountId',a.id,'clientOrderId','test-fill-1','symbol','TEST','market','indian-equity','instrumentId','upstox:NSE_EQ|TEST','side','buy','status','filled','type','market','filledQuantity',10,'averageFillPrice',100,'stopLoss',95,'targetPrice',110);
 perform public.record_paper_fill(owner_a,order_a,1,before_fill);
 select cash_balance into cash from public.paper_accounts where id=a.id;
 if cash<>998999 then raise exception 'Unexpected cash %',cash;end if;
 if (select count(*) from public.paper_orders where account_id=a.id)<>1 then raise exception 'Order missing';end if;
 select id into position_id from public.paper_positions where account_id=a.id and quantity=10;
 if position_id is null then raise exception 'Position missing';end if;
 begin
  perform public.record_paper_fill(owner_a,order_a,1,before_fill);
  raise exception 'duplicate fill accepted';
 exception when others then if sqlerrm='duplicate fill accepted' then raise;end if;end;
 begin
  perform public.record_paper_fill(owner_b,order_a,1,before_fill);
  raise exception 'cross-owner fill accepted';
 exception when others then if sqlerrm='cross-owner fill accepted' then raise;end if;end;
 begin
  perform public.record_paper_fill(owner_a,order_a||jsonb_build_object('id',gen_random_uuid(),'clientOrderId','test-fill-2'),1,before_fill);
  raise exception 'stale account accepted';
 exception when others then if sqlerrm='stale account accepted' then raise;end if;end;
 select settled into result from public.settle_paper_position(position_id,100,'stop-loss');
 if result is distinct from false then raise exception 'untriggered stop settled';end if;
 select settled into result from public.settle_paper_position(position_id,90,'stop-loss');
 if result is distinct from true then raise exception 'valid stop not settled';end if;
 select cash_balance into cash from public.paper_accounts where id=a.id;
 if cash<>999899 then raise exception 'Unexpected closing cash %',cash;end if;
 select settled into result from public.settle_paper_position(position_id,90,'stop-loss');
 if result is distinct from false then raise exception 'duplicate exit accepted';end if;
 if (select count(*) from public.paper_trade_closures where account_id=a.id)<>1 then raise exception 'Unexpected closure count';end if;
 if has_function_privilege('authenticated','public.record_paper_fill(uuid,jsonb,numeric,timestamptz)','EXECUTE') then raise exception 'Public fill privilege';end if;
 if has_function_privilege('anon','public.settle_paper_position(uuid,numeric,text)','EXECUTE') then raise exception 'Public exit privilege';end if;
end $$;
