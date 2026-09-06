begin;
create table if not exists public.market_candles(
  instrument_id text not null,
  timeframe text not null,
  open_time timestamptz not null,
  open numeric not null,
  high numeric not null,
  low numeric not null,
  close numeric not null,
  volume numeric,
  provider text,
  updated_at timestamptz not null default now(),
  primary key(instrument_id,timeframe,open_time)
);
create index if not exists market_candles_lookup_idx on public.market_candles(instrument_id,timeframe,open_time desc);
alter table public.market_candles enable row level security;

alter table if exists public.signal_outcomes
  add column if not exists market text,
  add column if not exists instrument_id text,
  add column if not exists timeframe text not null default '5m',
  add column if not exists setup_key text not null default 'structure-momentum',
  add column if not exists regime text not null default 'unknown',
  add column if not exists raw_score numeric,
  add column if not exists first_touch text,
  add column if not exists resolved_price numeric;
alter table if exists public.signal_outcomes drop constraint if exists signal_outcomes_outcome_check;
alter table if exists public.signal_outcomes add constraint signal_outcomes_outcome_check check(outcome in('open','win','loss','expired','ambiguous'));
create index if not exists signal_outcomes_calibration_idx on public.signal_outcomes(market,timeframe,side,setup_key,regime,outcome,resolved_at desc);
commit;
