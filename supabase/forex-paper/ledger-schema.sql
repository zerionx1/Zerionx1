-- Staging-only schema candidate. Generate a formal migration with Supabase CLI
-- and verify Data API grants on an isolated project before enabling the feature.
create table public.zerion_forex_paper_ledgers (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  revision integer not null default 0 check (revision >= 0),
  ledger jsonb not null check (
    jsonb_typeof(ledger) = 'object'
    and (ledger->>'currency') is not distinct from 'INR'
    and (ledger->>'version') is not distinct from '2'
    and jsonb_typeof(ledger->'positions') is not distinct from 'array'
    and jsonb_typeof(ledger->'history') is not distinct from 'array'
    and jsonb_typeof(ledger->'requests') is not distinct from 'object'
    and jsonb_typeof(ledger->'balancePaise') is not distinct from 'number'
  ),
  updated_at timestamptz not null default now()
);
alter table public.zerion_forex_paper_ledgers enable row level security;
revoke all on public.zerion_forex_paper_ledgers from public, anon, authenticated, service_role;
grant select, insert, update on public.zerion_forex_paper_ledgers to service_role;
