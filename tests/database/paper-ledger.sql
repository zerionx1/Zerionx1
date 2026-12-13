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

-- Verify reset privileges, account locking preconditions and owner isolation.
do $$
declare owner_a uuid:=gen_random_uuid();owner_b uuid:=gen_random_uuid();a public.paper_accounts%rowtype;
 other_account public.paper_accounts%rowtype;order_a jsonb;stamp timestamptz;
begin
 insert into auth.users(id) values(owner_a),(owner_b);
 select * into a from public.paper_accounts where owner_id=owner_a;
 select * into other_account from public.paper_accounts where owner_id=owner_b;
 order_a:=jsonb_build_object('id',gen_random_uuid(),'accountId',a.id,'clientOrderId','reset-fill-1','symbol','TEST','market','indian-equity','instrumentId','upstox:NSE_EQ|TEST','side','buy','status','filled','type','market','filledQuantity',10,'averageFillPrice',100,'stopLoss',95,'targetPrice',110);
 perform public.record_paper_fill(owner_a,order_a,1,a.updated_at);
 select updated_at into stamp from public.paper_accounts where id=a.id;
 begin
  perform public.reset_paper_ledger(owner_a,a.id,25000,false,stamp);
  raise exception 'open position capital change accepted';
 exception when others then if sqlerrm='open position capital change accepted' then raise;end if;end;
 begin
  perform public.reset_paper_ledger(owner_b,a.id,25000,true,stamp);
  raise exception 'cross-owner reset accepted';
 exception when others then if sqlerrm='cross-owner reset accepted' then raise;end if;end;
 begin
  perform public.reset_paper_ledger(owner_a,a.id,25000,true,a.updated_at);
  raise exception 'stale reset accepted';
 exception when others then if sqlerrm='stale reset accepted' then raise;end if;end;
 if (select count(*) from public.paper_orders where account_id=a.id)<>1 then raise exception 'failed reset modified ledger';end if;
 perform public.reset_paper_ledger(owner_a,a.id,25000,true,stamp);
 if exists(select 1 from public.paper_orders where account_id=a.id) or exists(select 1 from public.paper_positions where account_id=a.id) then raise exception 'reset left ledger rows';end if;
 if not exists(select 1 from public.paper_accounts where id=a.id and cash_balance=25000 and equity=25000 and daily_pnl=0) then raise exception 'reset capital wrong';end if;
 if not exists(select 1 from public.paper_accounts where id=other_account.id and cash_balance=other_account.cash_balance) then raise exception 'other account modified';end if;
 if has_function_privilege('authenticated','public.reset_paper_ledger(uuid,uuid,numeric,boolean,timestamptz)','EXECUTE') then raise exception 'Public reset privilege';end if;
end $$;

-- Mark and equity move together; stale versions, other owners and wrong instruments are ignored.
do $$
declare owner_a uuid:=gen_random_uuid();owner_b uuid:=gen_random_uuid();a public.paper_accounts%rowtype;b public.paper_accounts%rowtype;
 p public.paper_positions%rowtype; order_a jsonb; marks jsonb; eq numeric; pnl numeric;
begin
 insert into auth.users(id) values(owner_a),(owner_b);
 select * into a from public.paper_accounts where owner_id=owner_a;
 select * into b from public.paper_accounts where owner_id=owner_b;
 order_a:=jsonb_build_object('id',gen_random_uuid(),'accountId',a.id,'clientOrderId','mark-fill-1','symbol','TEST','market','indian-equity','instrumentId','upstox:NSE_EQ|TEST','side','buy','status','filled','type','market','filledQuantity',10,'averageFillPrice',100,'stopLoss',95,'targetPrice',110);
 perform public.record_paper_fill(owner_a,order_a,1,a.updated_at);
 select * into p from public.paper_positions where account_id=a.id and quantity=10;
 marks:=jsonb_build_array(jsonb_build_object('id',p.id,'instrumentId',p.instrument_id,'price',105,'observedAt',clock_timestamp(),'expectedUpdatedAt',p.updated_at));
 select m.equity,m.unrealized into eq,pnl from public.mark_paper_ledger(owner_a,a.id,marks) m;
 if eq<>1000049 or pnl<>50 then raise exception 'Unexpected marked equity % / pnl %',eq,pnl;end if;
 perform public.mark_paper_ledger(owner_a,a.id,jsonb_build_array((marks->0)||jsonb_build_object('price',999)));
 if not exists(select 1 from public.paper_positions where id=p.id and mark_price=105) then raise exception 'Stale position mark accepted';end if;
 select * into p from public.paper_positions where id=p.id;
 marks:=jsonb_build_array(jsonb_build_object('id',p.id,'instrumentId','wrong','price',999,'observedAt',clock_timestamp(),'expectedUpdatedAt',p.updated_at));
 perform public.mark_paper_ledger(owner_a,a.id,marks);
 perform public.mark_paper_ledger(owner_b,b.id,marks);
 if not exists(select 1 from public.paper_positions where id=p.id and mark_price=105) then raise exception 'Wrong instrument mark accepted';end if;
 if has_function_privilege('authenticated','public.mark_paper_ledger(uuid,uuid,jsonb)','EXECUTE') then raise exception 'Public mark privilege';end if;
end $$;

-- Simulate midnight in an isolated test database; production never disables the trigger.
do $$
declare owner_a uuid:=gen_random_uuid();owner_b uuid:=gen_random_uuid();a public.paper_accounts%rowtype;
 b public.paper_accounts%rowtype;order_a jsonb;position_id uuid;result boolean;today date:=(clock_timestamp() at time zone 'UTC')::date;
begin
 insert into auth.users(id) values(owner_a),(owner_b);
 select * into a from public.paper_accounts where owner_id=owner_a;
 select * into b from public.paper_accounts where owner_id=owner_b;
 order_a:=jsonb_build_object('id',gen_random_uuid(),'accountId',a.id,'clientOrderId','day-fill-1','symbol','TEST','market','indian-equity','instrumentId','upstox:NSE_EQ|TEST','side','buy','status','filled','type','market','filledQuantity',10,'averageFillPrice',100,'stopLoss',95,'targetPrice',110);
 perform public.record_paper_fill(owner_a,order_a,1,a.updated_at);
 select * into a from public.paper_accounts where id=a.id;
 if a.daily_pnl<>-1 or a.total_pnl<>-1 or a.daily_pnl_day<>today then raise exception 'Fee daily accounting wrong';end if;
 alter table public.paper_accounts disable trigger paper_daily_pnl_update;
 update public.paper_accounts set daily_pnl_day=today-1 where id=a.id;
 alter table public.paper_accounts enable trigger paper_daily_pnl_update;
 begin
  perform public.record_paper_fill(owner_a,order_a||jsonb_build_object('id',gen_random_uuid(),'clientOrderId','day-fill-2'),1,a.updated_at);
  raise exception 'old trading-day entry accepted';
 exception when others then if sqlerrm='old trading-day entry accepted' then raise;end if;end;
 if exists(select 1 from public.refresh_paper_trading_day(owner_b,a.id)) then raise exception 'cross-owner refresh accepted';end if;
 select * into a from public.refresh_paper_trading_day(owner_a,a.id);
 if a.daily_pnl<>0 or a.total_pnl<>-1 or a.cash_balance<>998999 or a.daily_pnl_day<>today then raise exception 'Rollover modified total or cash';end if;
 select id into position_id from public.paper_positions where account_id=a.id and quantity=10;
 if position_id is null then raise exception 'Rollover removed position';end if;
 alter table public.paper_accounts disable trigger paper_daily_pnl_update;
 update public.paper_accounts set daily_pnl_day=today-1,daily_pnl=-1 where id=a.id;
 alter table public.paper_accounts enable trigger paper_daily_pnl_update;
 select settled into result from public.settle_paper_position(position_id,90,'stop-loss');
 if result is distinct from true then raise exception 'Exit across midnight failed';end if;
 select * into a from public.paper_accounts where id=a.id;
 if a.daily_pnl<>-100 or a.total_pnl<>-101 or a.daily_pnl_day<>today then raise exception 'New-day settlement accounting wrong';end if;
 perform public.refresh_paper_trading_day(owner_a,a.id);
 if not exists(select 1 from public.paper_accounts where id=a.id and daily_pnl=-100 and total_pnl=-101) then raise exception 'Repeated refresh cleared current day';end if;
 if not exists(select 1 from public.paper_accounts where id=b.id and daily_pnl=0) then raise exception 'Other owner changed';end if;
 if has_function_privilege('authenticated','public.refresh_paper_trading_day(uuid,uuid)','EXECUTE') then raise exception 'Public rollover privilege';end if;
end $$;

-- Verify the actual fill transaction enforces current risk controls even without API guards.
do $$
declare owner_a uuid:=gen_random_uuid();a public.paper_accounts%rowtype;
 order_a jsonb;position_id uuid;result boolean;blocked boolean;
begin
 insert into auth.users(id) values(owner_a);
 select * into a from public.paper_accounts where owner_id=owner_a;
 insert into public.trading_risk_controls(owner_id,mode,max_loss_per_trade,max_trades_per_day,max_open_positions,max_total_exposure) values(owner_a,'paper',25,1,1,2000);
 order_a:=jsonb_build_object('id',gen_random_uuid(),'accountId',a.id,'clientOrderId','risk-fill-1','symbol','TEST','market','indian-equity','instrumentId','upstox:NSE_EQ|TEST','side','buy','status','filled','type','market','filledQuantity',10,'averageFillPrice',100,'stopLoss',95,'targetPrice',110);
 blocked:=false;
 begin
  perform public.record_paper_fill(owner_a,order_a,1,a.updated_at);
 exception when others then if sqlerrm<>'Paper risk budget exceeded' then raise;end if;blocked:=true;end;
 if not blocked then raise exception 'Risk budget bypassed';end if;
 if exists(select 1 from public.paper_orders where account_id=a.id) or exists(select 1 from public.paper_positions where account_id=a.id) then raise exception 'Rejected risk order changed ledger';end if;
 if not exists(select 1 from public.paper_accounts where id=a.id and cash_balance=a.cash_balance) then raise exception 'Rejected risk order changed cash';end if;
 order_a:=order_a||jsonb_build_object('filledQuantity',2);
 perform public.record_paper_fill(owner_a,order_a,1,a.updated_at);
 select * into a from public.paper_accounts where owner_id=owner_a;
 order_a:=order_a||jsonb_build_object('id',gen_random_uuid(),'clientOrderId','risk-fill-2');
 blocked:=false;
 begin
  perform public.record_paper_fill(owner_a,order_a,1,a.updated_at);
 exception when others then if sqlerrm<>'Daily paper trade limit reached' then raise;end if;blocked:=true;end;
 if not blocked then raise exception 'Trade count bypassed';end if;
 update public.trading_risk_controls set max_trades_per_day=20 where owner_id=owner_a and mode='paper';
 insert into public.trading_kill_switches(owner_id,enabled) values(owner_a,true);
 blocked:=false;
 begin
  perform public.record_paper_fill(owner_a,order_a,1,a.updated_at);
 exception when others then if sqlerrm<>'New entries paused' then raise;end if;blocked:=true;end;
 if not blocked then raise exception 'Kill switch bypassed';end if;
 select id into position_id from public.paper_positions where account_id=a.id and quantity=2;
 select settled into result from public.settle_paper_position(position_id,90,'manual');
 if result is distinct from true then raise exception 'Exit blocked by kill switch';end if;
 if (select count(*) from public.paper_orders where account_id=a.id)<>1 then raise exception 'Rejected order persisted';end if;
end $$;
