-- Control panel, part 9: how well each dukan serves, and customers who cancel often.
--
-- A dukan gets a score out of 100 from four things its customers feel: orders it carried out (40),
-- orders at the door in time (25), its stars (20) and how fast it answered (15). A part without
-- numbers yet is left out and the others count for more. What a customer or the TezDukan team
-- cancelled never counts against the dukan. The time limits are the "speed" group of team_settings;
-- where "good" starts is the new group "quality".
--
-- Everything here is new or replaced in place with the same signature; nothing is removed.

-- ---------------------------------------------------------------------------------------------
-- 1. The settings group "quality"
-- ---------------------------------------------------------------------------------------------
do $$
declare
  v_def text;
  v_old text;
  v_new text;
begin
  v_def := pg_get_functiondef('private.team_defaults()'::regprocedure);
  v_old := '    ''riders'', jsonb_build_object(';
  v_new := '    -- From which score a dukan is good, below which it is poor, and how many orders make a score.
    ''quality'', jsonb_build_object(''good_score'', 80, ''poor_score'', 60, ''least_orders'', 5, ''show_dukan'', false),
' || v_old;
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'team_defaults has changed';
  end if;
  execute replace(v_def, v_old, v_new);

  v_def := pg_get_functiondef('private.team_setting_spec(text)'::regprocedure);
  v_old := '    when ''riders'' then ''{';
  v_new := '    when ''quality'' then ''{
      "good_score": {"type": "int", "min": 2, "max": 100, "required": true},
      "poor_score": {"type": "int", "min": 1, "max": 99, "required": true},
      "least_orders": {"type": "int", "min": 1, "max": 100, "required": true},
      "show_dukan": {"type": "bool", "required": true}
    }''::jsonb
' || v_old;
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'team_setting_spec has changed';
  end if;
  execute replace(v_def, v_old, v_new);

  v_def := pg_get_functiondef('private.setting_desk(text)'::regprocedure);
  v_old := 'p_key in (''speed'', ''limits'')';
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'setting_desk has changed';
  end if;
  execute replace(v_def, v_old, 'p_key in (''speed'', ''limits'', ''quality'')');

  v_def := pg_get_functiondef('private.clean_setting(text, jsonb)'::regprocedure);
  v_old := '  return v_out;
end;';
  v_new := '  if p_key = ''quality'' and (v_out ->> ''good_score'')::integer <= (v_out ->> ''poor_score'')::integer then
    raise exception ''invalid_setting'' using errcode = ''22023'', detail = ''good_score'';
  end if;
' || v_old;
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'clean_setting has changed';
  end if;
  execute replace(v_def, v_old, v_new);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 2. The scores
-- ---------------------------------------------------------------------------------------------
create index reviews_shop_created_idx on public.reviews (shop_id, created_at) where shop_id is not null;

-- One line per dukan with orders or stars in that time, and one for all of them (shop_id is null).
create or replace function private.shop_scores(
  p_from timestamptz, p_to timestamptz, p_area uuid default null, p_shop uuid default null
)
returns table (
  shop_id uuid, orders integer, delivered integer, rejected integer, missed integer, dropped integer,
  answer_minutes integer, answer_share numeric, door_minutes integer, time_share numeric, kept_share numeric,
  rating numeric, ratings integer, score integer, band text
)
language sql
stable
security definer
set search_path = ''
as $$
  with rule as (
    select make_interval(mins => (s.v ->> 'accept_minutes')::integer) as answer,
           make_interval(mins => (s.v ->> 'accept_minutes')::integer + (s.v ->> 'pack_minutes')::integer
                                 + (s.v ->> 'road_minutes')::integer) as door,
           (q.v ->> 'good_score')::integer as good, (q.v ->> 'poor_score')::integer as poor,
           (q.v ->> 'least_orders')::integer as least
      from (select private.setting('speed') as v) s, (select private.setting('quality') as v) q
  ),
  places as materialized (
    select s.id, s.owner_id, ss.timings
      from public.shops s
      left join public.storefront_settings ss on ss.shop_id = s.id
      left join public.service_areas z on z.id = s.area_id
     where (p_shop is null or s.id = p_shop) and (p_area is null or z.id = p_area or z.parent_id = p_area)
  ),
  o as (
    select x.shop_id, x.status, x.accepted_at, x.delivered_at,
           x.status = 'cancelled' and x.cancelled_by is null and x.cancel_reason = 'no_answer' as is_missed,
           x.status = 'cancelled' and x.cancelled_by <> x.customer_id and (
             x.cancelled_by = p.owner_id or exists (
               select 1 from public.shop_staff st where st.shop_id = x.shop_id and st.user_id = x.cancelled_by
             )
           ) as is_dropped,
           -- An order placed at night waits for the morning. Asked only where it can change the answer.
           case when x.accepted_at - x.created_at > rule.answer or x.delivered_at - x.created_at > rule.door
                then private.opens_after(p.timings, x.created_at) else x.created_at end as since
      from public.customer_orders x
      join places p on p.id = x.shop_id
     cross join rule
     where x.deleted_at is null and x.created_at >= p_from and x.created_at < p_to
  ),
  counted as (
    select o.shop_id, count(*)::integer as orders,
           (count(*) filter (where o.status = 'delivered'))::integer as delivered,
           (count(*) filter (where o.status = 'rejected'))::integer as rejected,
           (count(*) filter (where o.is_missed))::integer as missed,
           (count(*) filter (where o.is_dropped))::integer as dropped,
           -- The middle one, so a single forgotten order does not spoil the picture.
           round((percentile_cont(0.5) within group (order by extract(epoch from o.accepted_at - o.since) / 60)
                  filter (where o.accepted_at is not null))::numeric)::integer as answer_minutes,
           (count(*) filter (where o.accepted_at - o.since <= rule.answer))::numeric
             / nullif(count(*) filter (where o.accepted_at is not null or o.is_missed), 0) as answer_share,
           round((percentile_cont(0.5) within group (order by extract(epoch from o.delivered_at - o.since) / 60)
                  filter (where o.status = 'delivered'))::numeric)::integer as door_minutes,
           (count(*) filter (where o.status = 'delivered' and o.delivered_at - o.since <= rule.door))::numeric
             / nullif(count(*) filter (where o.status = 'delivered'), 0) as time_share,
           (count(*) filter (where o.status = 'delivered'))::numeric
             / nullif(count(*) filter (where o.status in ('delivered', 'rejected') or o.is_missed or o.is_dropped), 0) as kept_share
      from o cross join rule
     group by grouping sets ((o.shop_id), ())
  ),
  stars as (
    select r.shop_id, avg(r.rating) as rating, count(*)::integer as ratings
      from public.reviews r join places p on p.id = r.shop_id
     where r.target_type = 'shop' and r.created_at >= p_from and r.created_at < p_to
     group by grouping sets ((r.shop_id), ())
  ),
  parts as (
    select c.*, s.rating, coalesce(s.ratings, 0) as ratings,
           (40 * coalesce(c.kept_share, 0) + 25 * coalesce(c.time_share, 0) + 15 * coalesce(c.answer_share, 0)
             + 20 * coalesce((s.rating - 1) / 4, 0))
           / nullif(case when c.kept_share is null then 0 else 40 end + case when c.time_share is null then 0 else 25 end
                    + case when c.answer_share is null then 0 else 15 end + case when s.rating is null then 0 else 20 end, 0) as part
      from counted c left join stars s on s.shop_id is not distinct from c.shop_id
  )
  select p.shop_id, p.orders, p.delivered, p.rejected, p.missed, p.dropped, p.answer_minutes, round(p.answer_share, 4),
         p.door_minutes, round(p.time_share, 4), round(p.kept_share, 4), round(p.rating, 1), p.ratings, x.score,
         case when x.score is null then 'few' when x.score >= rule.good then 'good'
              when x.score < rule.poor then 'poor' else 'watch' end
    from parts p
   cross join rule
   cross join lateral (
     select case when p.delivered + p.rejected + p.missed + p.dropped >= rule.least then round(100 * p.part)::integer end as score
   ) x
$$;

-- What the numbers are measured against, for the words beside them.
create or replace function private.score_rule()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select private.setting('quality') || jsonb_build_object(
           'answer_minutes', (s.v ->> 'accept_minutes')::integer,
           'door_minutes', (s.v ->> 'accept_minutes')::integer + (s.v ->> 'pack_minutes')::integer + (s.v ->> 'road_minutes')::integer
         )
    from (select private.setting('speed') as v) s
$$;

create or replace function public.admin_scorecards(p_from date, p_to date, p_area uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_from timestamptz := private.day_start(p_from);
  v_to timestamptz := private.day_start(p_to + 1);
begin
  perform private.require_desk('people', 'orders', 'support', 'crm');
  perform private.check_period(p_from, p_to);
  return (
    with scores as materialized (select * from private.shop_scores(v_from, v_to, p_area)),
    earlier as materialized (select * from private.shop_scores(v_from - (v_to - v_from), v_from, p_area))
    select jsonb_build_object(
      'rule', private.score_rule(),
      'totals', (select to_jsonb(x) - 'shop_id' from scores x where x.shop_id is null),
      'previous', (select to_jsonb(x) - 'shop_id' from earlier x where x.shop_id is null),
      'rows', coalesce((
        select jsonb_agg(to_jsonb(r) - 'shop_id' order by r.score nulls last, r.orders desc, r.name)
          from (
            select x.*, x.shop_id as id, s.name, s.phone, s.whatsapp, s.photo_path, z.name as area, z.name_ur as area_ur,
                   coalesce(ss.is_live, false) as is_live, e.score as score_before,
                   (select count(*)::integer from public.shop_closings c
                     where c.shop_id = x.shop_id and c.created_at >= v_from and c.created_at < v_to) as closings
              from scores x
              join public.shops s on s.id = x.shop_id
              left join public.service_areas z on z.id = s.area_id
              left join public.storefront_settings ss on ss.shop_id = s.id
              left join earlier e on e.shop_id = x.shop_id
             order by x.score nulls last, x.orders desc limit 500
          ) r
      ), '[]'::jsonb)
    )
  );
end;
$$;

-- One dukan: the last thirty days, and the thirty before. Whole days, today included, as the
-- thirty days of the list: the same dukan never shows two different scores.
create or replace function private.shop_scorecard(p_shop_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with days as (
    select private.day_start(private.pkt_today() - 59) as before,
           private.day_start(private.pkt_today() - 29) as start,
           private.day_start(private.pkt_today() + 1) as stop
  )
  select jsonb_build_object(
    'rule', private.score_rule(),
    'now', (select to_jsonb(x) - 'shop_id' from private.shop_scores(d.start, d.stop, null, p_shop_id) x
             where x.shop_id = p_shop_id),
    'before', (select to_jsonb(x) - 'shop_id' from private.shop_scores(d.before, d.start, null, p_shop_id) x
                where x.shop_id = p_shop_id),
    'closings', (select count(*) from public.shop_closings c
                  where c.shop_id = p_shop_id and c.created_at >= d.start)
  ) from days d
$$;

create or replace function public.admin_scorecard(p_shop_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_desk('people', 'orders', 'support', 'crm');
  return private.shop_scorecard(p_shop_id);
end;
$$;

-- The dukan's own people see their score only when the team has switched that on.
create or replace function public.my_shop_score(p_shop_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_user();
  if not private.has_shop_permission(p_shop_id, 'reports') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if not (private.setting('quality') ->> 'show_dukan')::boolean then
    return null;
  end if;
  return private.shop_scorecard(p_shop_id);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 3. Customers who cancel often, and those with limits of their own
-- ---------------------------------------------------------------------------------------------
create or replace function public.admin_risky(p_view text default 'often', p_limit integer default 50, p_offset integer default 0)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_desk('orders', 'people', 'support');
  if p_view not in ('often', 'own') then
    raise exception 'invalid_input' using errcode = '22023', detail = 'view';
  end if;
  return (
    with facts as materialized (
      select o.customer_id, count(*)::integer as orders,
             (count(*) filter (where o.status = 'delivered'))::integer as delivered,
             (count(*) filter (where o.status = 'cancelled' and o.cancelled_by = o.customer_id))::integer as cancelled,
             -- Already on the way: only the team can cancel then, because nobody took it.
             (count(*) filter (where o.status = 'cancelled' and o.cancelled_by <> o.customer_id
                                 and o.out_for_delivery_at is not null))::integer as not_taken,
             coalesce(sum(o.total_paisa) filter (where o.status = 'cancelled' and (
               o.cancelled_by = o.customer_id or o.out_for_delivery_at is not null)), 0)::bigint as lost_paisa,
             max(o.created_at) as last_at
        from public.customer_orders o
       where o.deleted_at is null and o.created_at > now() - interval '90 days'
       group by o.customer_id
    ),
    people as materialized (
      select p.id, p.full_name as name, p.phone, coalesce(f.orders, 0) as orders, coalesce(f.delivered, 0) as delivered,
             coalesce(f.cancelled, 0) as cancelled, coalesce(f.not_taken, 0) as not_taken, coalesce(f.lost_paisa, 0) as lost_paisa,
             f.last_at, coalesce(c.limits, 'normal') as limits, c.order_paisa, c.open_orders, private.is_blocked(p.id) as blocked
        from public.profiles p
        left join facts f on f.customer_id = p.id
        left join public.crm_cards c on c.person_id = p.id
       where p.deleted_at is null
         and case p_view when 'often' then coalesce(f.cancelled, 0) + 2 * coalesce(f.not_taken, 0) >= 2
                         else coalesce(c.limits, 'normal') <> 'normal' end
    )
    select jsonb_build_object(
      'total', (select count(*) from people),
      'rows', coalesce((
        select jsonb_agg(to_jsonb(x) order by x.cancelled + 2 * x.not_taken desc, x.lost_paisa desc, x.name, x.id)
          from (
            select * from people p order by p.cancelled + 2 * p.not_taken desc, p.lost_paisa desc, p.name, p.id
             limit least(greatest(p_limit, 1), 500) offset greatest(p_offset, 0)
          ) x
      ), '[]'::jsonb)
    )
  );
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 4. Both lists as Excel files
-- ---------------------------------------------------------------------------------------------
do $$
declare
  v_def text := pg_get_functiondef('public.admin_file_taken(text, integer, uuid)'::regprocedure);
  v_edit record;
begin
  for v_edit in
    select * from (values
      ('    when p_what = ''leads'' then',
       '    when p_what = ''scores'' then perform private.require_desk(''people'', ''orders'', ''crm'');
    when p_what = ''risky'' then perform private.require_desk(''orders'', ''people'');
    when p_what = ''leads'' then'),
      ('    when p_what = ''orders'' then ''orders''', '    when p_what in (''orders'', ''scores'', ''risky'') then ''orders''')
    ) as e(old, new)
  loop
    if (length(v_def) - length(replace(v_def, v_edit.old, ''))) / length(v_edit.old) <> 1 then
      raise exception 'Expected text not found once in admin_file_taken: %', v_edit.old;
    end if;
    v_def := replace(v_def, v_edit.old, v_edit.new);
  end loop;
  execute v_def;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Who may call what
-- ---------------------------------------------------------------------------------------------
do $$
declare
  v_fn text;
begin
  foreach v_fn in array array[
    'public.admin_scorecards(date, date, uuid)', 'public.admin_scorecard(uuid)', 'public.my_shop_score(uuid)',
    'public.admin_risky(text, integer, integer)'
  ] loop
    execute format('revoke all on function %s from public, anon', v_fn);
    execute format('grant execute on function %s to authenticated, service_role', v_fn);
  end loop;
end;
$$;
revoke all on function private.shop_scores(timestamptz, timestamptz, uuid, uuid) from public, anon, authenticated;
revoke all on function private.shop_scorecard(uuid) from public, anon, authenticated;
revoke all on function private.score_rule() from public, anon, authenticated;
