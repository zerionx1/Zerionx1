create table public.live_review_windows(
 owner_id uuid primary key references auth.users(id) on delete cascade,
 id uuid not null default gen_random_uuid(),instrument text not null,
 starts_at timestamptz not null,ends_at timestamptz not null,
 capital numeric not null check(capital>0),loss_cap numeric not null check(loss_cap>0 and loss_cap<=capital),
 profit_cap numeric not null check(profit_cap>0),trades int not null check(trades between 1 and 100),
 active boolean not null default true, sent_at timestamptz,
 check(ends_at>starts_at and ends_at-starts_at<=interval '24 hours')
);
alter table public.live_review_windows enable row level security;
revoke all on public.live_review_windows from public,anon,authenticated;
grant select,insert,update on public.live_review_windows to service_role;
create function public.notify_live_review() returns void language sql security invoker set search_path='' as $$
 with due as (update public.live_review_windows set sent_at=now() where active and sent_at is null and now()>=starts_at and now()<ends_at returning *)
 insert into public.user_notifications(owner_id,kind,title,body,priority,event_key)
 select owner_id,'market-alert',split_part(instrument,'|',2)||' · Real review',
 'Window open until '||to_char(ends_at at time zone 'Asia/Kolkata','DD Mon HH24:MI')||' IST. Planned capital ₹'||capital||' · Loss ₹'||loss_cap||' · Goal ₹'||profit_cap||' · '||trades||' trades. Review a contract. No order placed.',
 'high','live-window:'||id from due;
$$;
revoke all on function public.notify_live_review() from public,anon,authenticated;
grant execute on function public.notify_live_review() to service_role;
