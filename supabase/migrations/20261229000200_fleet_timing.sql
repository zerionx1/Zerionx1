-- Bound storage by route count. No request details, user IDs or market payloads.
create table zerion_internal.route_stats(
 route text primary key check(route ~ '^[a-z./-]{1,64}$'),
 samples integer[] not null,
 last_seen timestamptz not null,
 failures bigint not null default 0,
 requests bigint not null default 1
);
alter table zerion_internal.route_stats enable row level security;
revoke all on zerion_internal.route_stats from public,anon,authenticated;
grant select,insert,update on zerion_internal.route_stats to service_role;
create function public.zerion_timing(path_key text,elapsed_ms integer,failed boolean)
returns void language sql security invoker set search_path='' as $$
 insert into zerion_internal.route_stats as s(route,samples,last_seen,failures)
 values(path_key,array[greatest(0,least(elapsed_ms,600000))],now(),failed::integer)
 on conflict(route) do update set samples=excluded.samples||s.samples[1:199],
 last_seen=clock_timestamp(),failures=s.failures+excluded.failures,requests=s.requests+1
$$;
revoke all on function public.zerion_timing(text,integer,boolean) from public,anon,authenticated;
grant execute on function public.zerion_timing(text,integer,boolean) to service_role;
create view zerion_internal.route_summary with (security_invoker=true) as
 select s.route,s.requests,s.failures,s.last_seen,cardinality(s.samples) as window_size,
 (select percentile_disc(0.95) within group (order by x) from unnest(s.samples) x) as p95_ms
 from zerion_internal.route_stats s;
revoke all on zerion_internal.route_summary from public,anon,authenticated;
grant select on zerion_internal.route_summary to service_role;
