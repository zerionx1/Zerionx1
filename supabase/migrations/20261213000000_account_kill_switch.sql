-- Per-account emergency entry block. No global/in-memory toggle.
create table if not exists public.trading_kill_switches (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null default false,
  enabled_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.trading_kill_switches enable row level security;
revoke all on public.trading_kill_switches from anon;
grant select, insert, update on public.trading_kill_switches to authenticated;
drop policy if exists account_kill_switch_owner on public.trading_kill_switches;
create policy account_kill_switch_owner on public.trading_kill_switches for all to authenticated
using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);
