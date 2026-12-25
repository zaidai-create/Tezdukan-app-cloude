-- The Team page said "Not seen yet" about people who were using the panel at that moment: only the
-- app's own visits counted. Time spent in the control panel counts now as well.
create or replace function public.admin_team()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_desk('team');
  return (
    select coalesce(jsonb_agg(x order by x.is_owner desc, x.created_at), '[]'::jsonb)
      from (
        select ur.user_id as id, p.full_name, p.phone,
               greatest(p.last_seen_at, (select max(s.seen_at) from private.panel_sessions s where s.user_id = ur.user_id)) as last_seen_at,
               ur.created_at,
               ur.role = 'admin' as is_owner,
               to_jsonb(case when ur.role = 'admin' then private.all_desks() else coalesce(ur.desks, array['orders', 'support']) end) as desks,
               g.full_name as granted_by,
               ur.user_id = (select auth.uid()) as is_me,
               (select count(*)::integer from public.audit_logs l
                 where l.actor_id = ur.user_id and l.metadata ? 'desk' and l.created_at > now() - interval '30 days') as changes_30d
          from public.user_roles ur
          join public.profiles p on p.id = ur.user_id
          left join public.profiles g on g.id = ur.granted_by
         where ur.revoked_at is null
           and not (ur.role = 'support' and exists (
             select 1 from public.user_roles o where o.user_id = ur.user_id and o.role = 'admin' and o.revoked_at is null))
      ) x
  );
end;
$$;
