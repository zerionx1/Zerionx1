-- Zerion X1 Final FixPack v2 — private REST hardening

revoke all privileges on table public.user_notifications from anon;
revoke all privileges on table public.push_subscriptions from anon;
revoke all privileges on table public.broker_connections from anon;
revoke all privileges on table public.trade_proposals from anon;
revoke all privileges on table public.paper_positions from anon;

drop policy if exists user_notifications_owner_select on public.user_notifications;
drop policy if exists user_notifications_owner_insert on public.user_notifications;
drop policy if exists user_notifications_owner_update on public.user_notifications;
drop policy if exists user_notifications_owner_delete on public.user_notifications;

create policy user_notifications_owner_select
on public.user_notifications
for select
to authenticated
using ((select auth.uid()) = owner_id);

create policy user_notifications_owner_insert
on public.user_notifications
for insert
to authenticated
with check ((select auth.uid()) = owner_id);

create policy user_notifications_owner_update
on public.user_notifications
for update
to authenticated
using ((select auth.uid()) = owner_id)
with check ((select auth.uid()) = owner_id);

create policy user_notifications_owner_delete
on public.user_notifications
for delete
to authenticated
using ((select auth.uid()) = owner_id);

drop policy if exists push_subscriptions_owner_select on public.push_subscriptions;
drop policy if exists push_subscriptions_owner_insert on public.push_subscriptions;
drop policy if exists push_subscriptions_owner_update on public.push_subscriptions;
drop policy if exists push_subscriptions_owner_delete on public.push_subscriptions;

create policy push_subscriptions_owner_select
on public.push_subscriptions
for select
to authenticated
using ((select auth.uid()) = owner_id);

create policy push_subscriptions_owner_insert
on public.push_subscriptions
for insert
to authenticated
with check ((select auth.uid()) = owner_id);

create policy push_subscriptions_owner_update
on public.push_subscriptions
for update
to authenticated
using ((select auth.uid()) = owner_id)
with check ((select auth.uid()) = owner_id);

create policy push_subscriptions_owner_delete
on public.push_subscriptions
for delete
to authenticated
using ((select auth.uid()) = owner_id);
