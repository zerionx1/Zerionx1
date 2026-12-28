-- Core index ideas use a conservative regular-session window. Never touch orders.
create or replace function public.zerion_guard_index_idea()
returns trigger language plpgsql security invoker set search_path='' as $$
declare
 local_at timestamp := current_timestamp at time zone 'Asia/Kolkata';
begin
 if new.market='india' and new.status='active' and new.symbol in ('NIFTY 50','NIFTY','BANKNIFTY','NIFTY BANK') then
  if extract(isodow from local_at)>5 or local_at::time < time '09:15' or local_at::time >= time '15:30' then
   return null;
  end if;
  new.expires_at=least(new.expires_at,(local_at::date+time '15:30') at time zone 'Asia/Kolkata');
 end if;
 return new;
end $$;
revoke all on function public.zerion_guard_index_idea() from public,anon,authenticated;
create trigger zerion_index_hours before insert on public.agent_opportunities
for each row execute function public.zerion_guard_index_idea();

-- Withdraw only the off-hours index ideas from the first recovered scanner runs.
with withdrawn as (
 update public.agent_opportunities set status='expired'
 where status='active' and market='india' and symbol in ('BANKNIFTY','NIFTY 50','NIFTY','NIFTY BANK')
 and generated_at >= timestamptz '2026-12-28 18:41:00+00' and generated_at < timestamptz '2026-12-28 19:30:00+00'
 returning id
)
update public.signal_outcomes set outcome='expired',resolved_at=now()
where outcome='open' and opportunity_id in (select id from withdrawn);
