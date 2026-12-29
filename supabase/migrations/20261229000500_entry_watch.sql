-- No broker credentials and no live orders. All mutations are server-side.
create table public.paper_windows(
 owner_id uuid primary key references auth.users(id) on delete cascade,
 account_id uuid not null references public.paper_accounts(id) on delete cascade,
 id uuid unique not null default gen_random_uuid(),
 instrument text not null, starts_at timestamptz not null, ends_at timestamptz not null,
 capital numeric not null check(capital>0), loss_cap numeric not null check(loss_cap>0 and loss_cap<=capital),
 profit_cap numeric not null check(profit_cap>0), trades int not null check(trades between 1 and 100),
 active boolean not null default true, created_at timestamptz not null default now(),
 check(ends_at>starts_at and ends_at-starts_at<=interval '24 hours')
);
create table public.paper_retests(
 id uuid primary key default gen_random_uuid(),owner_id uuid not null references auth.users(id) on delete cascade,
 account_id uuid not null references public.paper_accounts(id) on delete cascade,
 idea_id uuid not null, window_id uuid,symbol text not null,instrument text not null,market text not null,
 side text not null check(side in ('buy','sell')),qty numeric not null check(qty>0),
 entry numeric not null check(entry>0),sl numeric not null check(sl>0),tp numeric not null check(tp>0),
 last_price numeric not null check(last_price>0), last_at timestamptz not null,
 created_at timestamptz not null default now(),expires_at timestamptz not null,
 state text not null default 'waiting' check(state in ('waiting','filled','cancelled','expired','blocked')),
 unique(owner_id,idea_id),check((side='buy' and sl<entry and entry<tp) or (side='sell' and tp<entry and entry<sl)),
 check(expires_at<=created_at+interval '10 minutes')
);
create unique index paper_one_wait on public.paper_retests(owner_id,instrument) where state='waiting';
create index paper_history_by_time on public.paper_retests(owner_id,created_at desc);
alter table public.paper_windows enable row level security;
alter table public.paper_retests enable row level security;
revoke all on public.paper_windows, public.paper_retests from public,anon,authenticated;
grant select,insert,update on public.paper_windows, public.paper_retests to service_role;

alter table public.paper_positions add column trail_origin timestamptz,add column trail_risk numeric,
 add column trail_best numeric,add column trail_time timestamptz,add column trail_entry numeric,
 add column trail_warned boolean default false;

create function public.zx_retest(watch_id uuid,px numeric,observed timestamptz,fx numeric)
returns text language plpgsql security invoker set search_path='' as $$
declare
 w public.paper_retests; a public.paper_accounts; cfg public.paper_windows; n numeric; fee numeric; ts timestamptz;
 s text:='waiting'; day_start timestamptz; realized numeric; used int; open_risk numeric; exposure numeric;
begin
 select * into w from public.paper_retests where id=watch_id;
 if not found then return 'missing';end if;
 perform pg_advisory_xact_lock(hashtextextended(w.owner_id::text,71025));
 select * into w from public.paper_retests where id=watch_id for update;
 if w.state<>'waiting' then return w.state;end if;
 if w.window_id is not null then
  select * into cfg from public.paper_windows where id=w.window_id and owner_id=w.owner_id and account_id=w.account_id for update;
  if not found or not cfg.active or clock_timestamp() not between cfg.starts_at and cfg.ends_at then s:='cancelled';end if;
 end if;
 select * into a from public.paper_accounts where owner_id=w.owner_id and id=w.account_id for update;
 ts:=clock_timestamp();
 if not found or a.currency<>'INR' or a.reset_at>w.created_at or exists(select 1 from public.trading_kill_switches where owner_id=w.owner_id and enabled)
 or exists(select 1 from public.paper_positions where owner_id=w.owner_id and quantity<>0 and (instrument_id=w.instrument or symbol=w.symbol)) then s:='blocked';
 elsif w.expires_at<=ts then s:='expired';
 elsif not exists(select 1 from public.agent_opportunities o where o.id=w.idea_id and o.status='active' and o.expires_at>ts and o.generated_at>ts-interval '10 minutes') then s:='cancelled';
 end if;
 if s='waiting' then
  if px is null or px<=0 or observed is null or observed<=greatest(w.created_at,w.last_at) or observed>ts+interval '1 second' or observed<ts-interval '20 seconds' then return s;end if;
  if px<=least(w.sl,w.tp) or px>=greatest(w.sl,w.tp) or observed-w.last_at>interval '100 seconds' then s:='cancelled';
  elsif px<>w.entry and (w.last_price-w.entry)*(px-w.entry)>=0 then
   update public.paper_retests set last_price=px,last_at=observed where id=w.id;
   return s;
  elsif fx is null or fx<=0 then s:='blocked';
  else
   n:=w.qty*w.entry*fx;fee:=n*0.0002;
   if n>least(a.equity*0.20,a.buying_power-fee) then s:='blocked';end if;
   if cfg.id is not null then
    day_start:=date_trunc('day',ts at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata';
    select count(*),-coalesce(sum((order_data->>'fees')::numeric),0) into used,realized from public.paper_orders where account_id=a.id and created_at>=day_start and status='filled';
    select realized+coalesce(sum(realized_pnl),0) into realized from public.paper_trade_closures where account_id=a.id and closed_at>=day_start;
    select coalesce(sum(abs(quantity*average_price)),0),coalesce(sum(case when stop_loss is null then cfg.capital else greatest(0,(average_price-stop_loss)*quantity) end),0)
     into exposure,open_risk from public.paper_positions where account_id=a.id and quantity<>0;
    if used>=cfg.trades or realized>=cfg.profit_cap or exposure+n>cfg.capital or open_risk+abs(w.entry-w.sl)*fx*w.qty+fee-realized>cfg.loss_cap then s:='blocked';end if;
   end if;
   if s='waiting' then
    begin
     perform public.refresh_paper_trading_day(w.owner_id,a.id);
     select * into a from public.paper_accounts where id=w.account_id;
     ts:=clock_timestamp();
     if ts>=w.expires_at or ts>=cfg.ends_at or ts-observed>interval '20 seconds' then raise exception 'expired';end if;
     perform public.record_paper_fill(w.owner_id,jsonb_build_object(
       'id',w.id,'accountId',a.id,'clientOrderId','retest:'||w.id,'instrumentId',w.instrument,'symbol',w.symbol,'market',w.market,'side',w.side,
       'quantity',w.qty,'filledQuantity',w.qty,'type','market','executionType','retest','status','filled','fees',fee,'price',w.entry*fx,
       'averageFillPrice',w.entry*fx,'stopLoss',w.sl*fx,'targetPrice',w.tp*fx,'paperRate',fx,'createdAt',ts,'updatedAt',ts),fee,a.updated_at);
     s:='filled';
    exception when raise_exception then s:='blocked';end;
   end if;
  end if;
 end if;
 update public.paper_retests set state=s where id=w.id;
 insert into public.user_notifications(owner_id,kind,title,body,priority,event_key)
 values(w.owner_id,case when s='filled' then 'paper-order-filled' else 'market-alert' end,w.symbol||' · Paper '||s,
  upper(w.side)||' × '||w.qty||' · Entry '||w.entry||' · SL '||w.sl||' · Target '||w.tp,'normal','retest:'||w.id);
 return s;
end $$;

create function public.zx_guard(pos_id uuid,opened timestamptz,px numeric,observed timestamptz)
returns text language plpgsql security invoker set search_path='' as $$
declare p public.paper_positions; direction int; mark numeric; progress numeric; r numeric; best numeric; newstop numeric; warn boolean; hit text; done record;
begin
 select * into p from public.paper_positions where id=pos_id and quantity<>0;
 if not found then return 'closed';end if;
 perform pg_advisory_xact_lock(hashtextextended(p.owner_id::text,71025));
 perform 1 from public.paper_accounts where id=p.account_id for update;
 select * into p from public.paper_positions where id=pos_id and opened_at=opened and quantity<>0 for update;
 if not found or px is null or px<=0 or observed is null or observed<=greatest(p.opened_at,p.trail_time)
  or observed not between clock_timestamp()-interval '20 seconds' and clock_timestamp()+interval '1 second' then return 'ignored'; end if;
 direction:=sign(p.quantity);mark:=px*p.paper_rate;
 if direction*(mark-p.stop_loss)<=0 then hit:='stop-loss';
 elsif direction*(mark-p.target_price)>=0 then hit:='target';end if;
 if hit is not null then
  perform public.refresh_paper_trading_day(p.owner_id,p.account_id);
  select * into done from public.settle_paper_position(p.id,mark,hit);
  if done.settled then
   insert into public.user_notifications(owner_id,kind,title,body,priority,event_key)
   values(p.owner_id,case when hit='target' then 'target-reached' else 'stop-loss-triggered' end,
    p.symbol||' · Paper '||hit,'Entry '||round(p.average_price/p.paper_rate,5)||' · Exit '||px||' · P&L ₹'||round(done.realized_pnl,2),'high','close:'||p.id||':'||p.opened_at);
  end if;
  return hit;
 end if;
 if p.stop_loss is null then return 'no-stop';end if;
 if p.trail_origin is distinct from p.opened_at or p.trail_entry is distinct from p.average_price then
  r:=(p.average_price-p.stop_loss)*direction;best:=0;warn:=false;
 else r:=p.trail_risk;best:=p.trail_best;warn:=p.trail_warned;end if;
 if r is null or r<=0 then return 'protected';end if;
 progress:=(mark-p.average_price)*direction/r;best:=greatest(best,progress);
 newstop:=p.stop_loss;
 if best>=1 then newstop:=direction*greatest(direction*newstop,direction*p.average_price+(floor(best)-1)*r);end if;
 if not warn and best>=0.5 and best-progress>=0.5 then
  insert into public.user_notifications(owner_id,kind,title,body,priority,event_key)
  values(p.owner_id,'trailing-stop-suggestion',p.symbol||' · High risk',
   'Gave back '||round(best-progress,2)||'R from peak. Price '||px||' · Stop '||round(newstop/p.paper_rate,5)||' · Review exit.','high','risk:'||p.id||':'||p.opened_at) on conflict do nothing;
  warn:=true;
 end if;
 update public.paper_positions set trail_risk=r,trail_entry=p.average_price,trail_origin=opened,trail_best=best,trail_warned=warn,trail_time=observed,
  stop_loss=newstop,mark_price=mark,unrealized_pnl=(mark-average_price)*quantity,updated_at=clock_timestamp() where id=p.id;
 return 'tracked';
end $$;
revoke all on function public.zx_retest(uuid,numeric,timestamptz,numeric),public.zx_guard(uuid,timestamptz,numeric,timestamptz) from public,anon,authenticated;
grant execute on function public.zx_retest(uuid,numeric,timestamptz,numeric),public.zx_guard(uuid,timestamptz,numeric,timestamptz) to service_role;
