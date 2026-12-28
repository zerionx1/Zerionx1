-- Accept only idea notices for active setups. Only return newly created rows.
create or replace function public.zerion_idea_notices(items jsonb)
returns table(owner_id uuid, opportunity_id uuid)
language sql volatile security invoker set search_path='' as $$
 insert into public.user_notifications as n
 (owner_id, opportunity_id, kind, title, body, priority, event_data)
 select i.owner_id, i.opportunity_id, 'agent-opportunity', i.title, i.body, i.priority, i.event_data
 from jsonb_to_recordset(items) as i(owner_id uuid, opportunity_id uuid, title text, body text, priority text, event_data jsonb)
 join public.agent_opportunities a on a.id=i.opportunity_id
 where a.status='active' and a.expires_at>now()
 on conflict do nothing
 returning n.owner_id, n.opportunity_id
$$;
revoke all on function public.zerion_idea_notices(jsonb) from public,anon,authenticated;
grant execute on function public.zerion_idea_notices(jsonb) to service_role;
