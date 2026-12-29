begin;
do $$
declare u uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); i uuid:=gen_random_uuid();w uuid:=gen_random_uuid();p public.paper_positions; result text;
begin
insert into auth.users(id,email,raw_user_meta_data) values(u,u::text||'@example.invalid',jsonb_build_object('full_name','Rollback Test'));
update public.paper_accounts set cash_balance=1000000,equity=1000000,buying_power=1000000,currency='INR' where owner_id=u returning id into a;
insert into public.agent_opportunities(id,symbol,market,price,direction,confidence,reason,source,mode,analysis,status,generated_at,expires_at,fingerprint)
values(i,'TEST','crypto',100,'long-watch',90,'test','test','deterministic-fallback','{}','active',now()-interval '1 minute',now()+interval '9 minutes',i::text);
insert into public.paper_retests(id,owner_id,account_id,idea_id,symbol,instrument,market,side,qty,entry,sl,tp,last_price,last_at,created_at,expires_at)
 values(w,u,a,i,'TEST','coindcx:B-TEST_USDT','crypto','buy',1,100,95,115,103,now()-interval '11 seconds',now()-interval '10 seconds',now()+interval '9 minutes');
insert into public.paper_windows(owner_id,account_id,instrument,starts_at,ends_at,capital,loss_cap,profit_cap,trades) values(u,a,'coindcx:B-TEST_USDT',now()-interval '1 minute',now()+interval '1 hour',15000,500,1500,1);
update public.paper_retests set window_id=(select id from public.paper_windows where owner_id=u) where id=w returning id into w;
if public.zx_retest(w,102,clock_timestamp()-interval '3 seconds',80)<>'waiting' then raise exception 'chased';end if;
result:=public.zx_retest(w,99,clock_timestamp(),80);
if result<>'filled' then raise exception 'unexpected %',result;end if;
perform public.zx_retest(w,101,clock_timestamp(),80);
if (select count(*) from public.paper_orders where account_id=a)<>1 then raise exception 'duplicate';end if;
select * into strict p from public.paper_positions where account_id=a;
if p.average_price<>8000 then raise exception 'fx';end if;
perform public.zx_guard(p.id,p.opened_at,105,clock_timestamp());
if (select stop_loss from public.paper_positions where id=p.id)<>8000 then raise exception '1R';end if;
perform public.zx_guard(p.id,p.opened_at,110,clock_timestamp());
perform public.zx_guard(p.id,p.opened_at,107,clock_timestamp());
if (select stop_loss from public.paper_positions where id=p.id)<>8400 then raise exception '2R';end if;
perform public.zx_guard(p.id,p.opened_at,104,clock_timestamp());
if not exists(select from public.paper_trade_closures where account_id=a and realized_pnl=320) then raise exception 'pnl';end if;
update public.paper_retests set id=gen_random_uuid(),state='waiting' where id=w returning id into w;
if public.zx_retest(w,99,clock_timestamp(),80)<>'blocked' then raise exception 'cap failed';end if;
update public.paper_retests set id=gen_random_uuid(),state='waiting', expires_at=now()-interval '1 second' where id=w returning id into w;
if public.zx_retest(w,99,clock_timestamp(),80)<>'expired' then raise exception 'expiry failed';end if;
end $$;
select 'retest and trailing passed' as result;
rollback;
