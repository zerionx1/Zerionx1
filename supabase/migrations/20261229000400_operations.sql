-- Capture the trading workspace in ONE statement, preserving numeric precision.
-- Exclude identities, broker credentials, payments, documents and private messages.
create function public.zx_workspace_snapshot() returns text
language sql stable security invoker set search_path='' set statement_timeout='8s' as $$
 select json_build_object(
   'version',1,'at',statement_timestamp(),'tables',json_build_object(
   'paper_accounts', (select coalesce(json_agg(t),'[]') from public.paper_accounts t),
   'paper_positions', (select coalesce(json_agg(t),'[]') from public.paper_positions t),
   'paper_orders', (select coalesce(json_agg(t),'[]') from public.paper_orders t),
   'paper_trade_closures', (select coalesce(json_agg(t),'[]') from public.paper_trade_closures t),
   'trading_risk_controls', (select coalesce(json_agg(t),'[]') from public.trading_risk_controls t),
   'trading_kill_switches', (select coalesce(json_agg(t),'[]') from public.trading_kill_switches t),
   'trade_journal', (select coalesce(json_agg(t),'[]') from public.trade_journal t),
   'strategies', (select coalesce(json_agg(t),'[]') from public.strategies t),
   'strategy_versions', (select coalesce(json_agg(t),'[]') from public.strategy_versions t),
   'watchlists', (select coalesce(json_agg(t),'[]') from public.watchlists t),
   'price_alerts', (select coalesce(json_agg(t),'[]') from public.price_alerts t),
   'chart_drawings', (select coalesce(json_agg(t),'[]') from public.chart_drawings t)
   ))::text
$$;
revoke all on function public.zx_workspace_snapshot() from public,anon,authenticated;
grant execute on function public.zx_workspace_snapshot() to service_role;

-- A fixed-size trace buffer with no URLs, headers, user or order data.
create table zerion_internal.span_slots(
 slot integer primary key check(slot between 0 and 2047),
 seen timestamptz not null default clock_timestamp(),
 payload jsonb not null check(octet_length(payload::text)<=1024)
);
alter table zerion_internal.span_slots enable row level security;
revoke all on zerion_internal.span_slots from public,anon,authenticated;
grant select,insert,update on zerion_internal.span_slots to service_role;
create sequence zerion_internal.next_slot minvalue 0 maxvalue 2047 cycle;
grant usage on sequence zerion_internal.next_slot to service_role;

create function public.zx_record_span(path_key text,elapsed_ms integer,failed boolean,span_data jsonb)
returns void language plpgsql security invoker set search_path='' as $$
begin
 perform public.zerion_timing(path_key,elapsed_ms,failed);
 insert into zerion_internal.span_slots(slot,payload)
 values(nextval('zerion_internal.next_slot')::int,span_data)
 on conflict(slot) do update set seen=clock_timestamp(),payload=excluded.payload;
end $$;
create function public.zx_trace_batch() returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(payload),'[]'::jsonb) from
 (select payload from zerion_internal.span_slots where seen>now()-interval '5 minutes' order by seen desc limit 180) q
$$;
revoke all on function public.zx_record_span(text,integer,boolean,jsonb),public.zx_trace_batch() from public,anon,authenticated;
grant execute on function public.zx_record_span(text,integer,boolean,jsonb),public.zx_trace_batch() to service_role;
