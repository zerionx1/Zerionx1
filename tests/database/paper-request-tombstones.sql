do $$
declare u uuid:=gen_random_uuid();v uuid:=gen_random_uuid();a public.paper_accounts%rowtype;b public.paper_accounts%rowtype;o jsonb;blocked boolean:=false;
begin
 insert into auth.users(id) values(u),(v);
 select * into a from public.paper_accounts where owner_id=u;
 select * into b from public.paper_accounts where owner_id=v;
 o:=jsonb_build_object('id',gen_random_uuid(),'accountId',a.id,'clientOrderId','retry-after-reset','symbol','TEST','market','indian-equity','instrumentId','upstox:NSE_EQ|TEST','side','buy','status','filled','type','market','filledQuantity',2,'averageFillPrice',100,'stopLoss',95,'targetPrice',110);
 perform public.record_paper_fill(u,o,1,a.updated_at);
 select * into a from public.paper_accounts where id=a.id;
 perform public.reset_paper_ledger(u,a.id,25000,true,a.updated_at);
 select * into a from public.paper_accounts where id=a.id;
 if not exists(select 1 from public.paper_used_order_refs where owner_id=u and client_order_id='retry-after-reset') then raise exception 'Used reference lost after reset';end if;
 begin
  perform public.record_paper_fill(u,o||jsonb_build_object('id',gen_random_uuid()),1,a.updated_at);
 exception when unique_violation then blocked:=true;end;
 if not blocked then raise exception 'Old reference replayed after reset';end if;
 if exists(select 1 from public.paper_orders where account_id=a.id) or exists(select 1 from public.paper_positions where account_id=a.id) or (select cash_balance from public.paper_accounts where id=a.id)<>25000 then raise exception 'Duplicate retry mutated reset ledger';end if;
 perform public.record_paper_fill(v,o||jsonb_build_object('id',gen_random_uuid(),'accountId',b.id),1,b.updated_at);
 if not exists(select 1 from public.paper_orders where owner_id=v and client_order_id='retry-after-reset') then raise exception 'Reference not owner scoped';end if;
 if has_table_privilege('authenticated','public.paper_used_order_refs','INSERT') or has_table_privilege('anon','public.paper_used_order_refs','SELECT') then raise exception 'Public reference table access';end if;
end $$;
