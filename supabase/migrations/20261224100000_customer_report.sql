-- Do customers come back? Who opens the app, on what, and when do people order?

-- ---------------------------------------------------------------------------------------------
-- 1. Who opened the app, one line a day
-- ---------------------------------------------------------------------------------------------

create table public.app_visits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  day date not null default private.pkt_today(),
  role public.app_role not null,
  -- web: a browser. installed: the site on the home screen. android: the TezDukan app.
  platform text not null check (platform in ('web', 'installed', 'android')),
  app_version integer check (app_version between 1 and 9999),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.profiles (id) on delete set null default auth.uid(),
  unique (user_id, day, platform)
);
comment on table public.app_visits is 'That somebody opened the app on a day, and on what. No pages and no places.';
create index app_visits_day_idx on public.app_visits (day, user_id);
create index app_visits_created_by_idx on public.app_visits (created_by);
create trigger set_row_metadata before insert or update on public.app_visits
  for each row execute function private.set_row_metadata();
alter table public.app_visits enable row level security;
create policy app_visits_select on public.app_visits for select to authenticated
  using (user_id = (select auth.uid()) or (select private.has_desk('growth', 'people')));
grant select on public.app_visits to authenticated;
grant all on public.app_visits to service_role;

-- The app says hello when it opens and when somebody comes back to it.
create function public.note_visit(p_platform text, p_app_version integer default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_role public.app_role;
begin
  if v_user is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  if coalesce(p_platform, '') not in ('web', 'installed', 'android') then
    raise exception 'invalid_input' using errcode = '22023', detail = 'platform';
  end if;
  update public.profiles set last_seen_at = now()
   where id = v_user and deleted_at is null and (last_seen_at is null or last_seen_at < now() - interval '5 minutes')
  returning active_role into v_role;
  if v_role is null then
    return;
  end if;
  -- A colleague trying things out as a customer is no customer.
  if cardinality(private.team_desks(v_user)) > 0 then
    v_role := 'admin';
  end if;
  insert into public.app_visits as v (user_id, role, platform, app_version)
  values (v_user, v_role, p_platform, case when p_platform = 'android' and p_app_version between 1 and 9999 then p_app_version end)
  on conflict (user_id, day, platform) do update
     set role = excluded.role, app_version = coalesce(excluded.app_version, v.app_version);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 2. The report
-- ---------------------------------------------------------------------------------------------

create function private.customer_totals(p_from timestamptz, p_to timestamptz, p_area uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with o as (
    select co.customer_id, co.total_paisa, co.created_at
      from public.customer_orders co
      join public.shops s on s.id = co.shop_id
      left join public.service_areas a on a.id = s.area_id
     where co.deleted_at is null and co.customer_id is not null and co.status not in ('cancelled', 'rejected')
       and co.created_at >= p_from and co.created_at < p_to
       and (p_area is null or s.area_id = p_area or a.parent_id = p_area)
  ),
  b as (
    select o.customer_id, count(*) as orders, sum(o.total_paisa) as spent,
           exists (
             select 1 from public.customer_orders e
              where e.customer_id = o.customer_id and e.deleted_at is null and e.created_at < p_from
                and e.status not in ('cancelled', 'rejected')) as before
      from o group by o.customer_id
  )
  select jsonb_build_object(
    'customers', count(*),
    'fresh', count(*) filter (where not b.before),
    'again', count(*) filter (where b.before or b.orders > 1),
    'orders', coalesce(sum(b.orders), 0),
    'spent_paisa', coalesce(sum(b.spent), 0)::bigint,
    -- Days between two orders of the same person: the middle one, so one long break changes nothing.
    'gap_days', (
      select round((percentile_cont(0.5) within group (order by extract(epoch from g.gap)) / 86400)::numeric, 1)
        from (select o.created_at - lag(o.created_at) over (partition by o.customer_id order by o.created_at) as gap from o) g
       where g.gap is not null)
  ) from b
$$;

create function public.admin_customer_report(p_from date, p_to date, p_area uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_from timestamptz := private.day_start(p_from);
  v_to timestamptz := private.day_start(p_to + 1);
  v_month date := date_trunc('month', private.pkt_today())::date;
begin
  perform private.require_desk('money', 'growth', 'people');
  perform private.check_period(p_from, p_to);
  return jsonb_build_object(
    'totals', private.customer_totals(v_from, v_to, p_area),
    'previous', private.customer_totals(v_from - (v_to - v_from), v_from, p_area),
    -- Monday first; every hour of every day of the week.
    'grid', (
      select jsonb_agg(d.hours order by d.weekday)
        from (
          select w.weekday, jsonb_agg(coalesce(x.orders, 0) order by h.hour) as hours
            from generate_series(1, 7) w(weekday)
           cross join generate_series(0, 23) h(hour)
            left join (
              select extract(isodow from co.created_at at time zone 'Asia/Karachi')::integer as weekday,
                     extract(hour from co.created_at at time zone 'Asia/Karachi')::integer as hour, count(*)::integer as orders
                from public.customer_orders co
                join public.shops s on s.id = co.shop_id
                left join public.service_areas a on a.id = s.area_id
               where co.deleted_at is null and co.created_at >= v_from and co.created_at < v_to
                 and (p_area is null or s.area_id = p_area or a.parent_id = p_area)
               group by 1, 2
            ) x on x.weekday = w.weekday and x.hour = h.hour
           group by w.weekday
        ) d
    ),
    -- Everybody by the month of their first order, and how many of them ordered in each month since.
    -- The last six months, whatever dates were picked.
    'months', (
      with o as (
        select distinct co.customer_id, date_trunc('month', co.created_at at time zone 'Asia/Karachi')::date as month
          from public.customer_orders co
          join public.shops s on s.id = co.shop_id
          left join public.service_areas a on a.id = s.area_id
         where co.deleted_at is null and co.customer_id is not null and co.status not in ('cancelled', 'rejected')
           and (p_area is null or s.area_id = p_area or a.parent_id = p_area)
      ),
      f as (select o.customer_id, min(o.month) as first from o group by o.customer_id),
      c as (
        select f.first, o.month, count(*)::integer as people
          from f join o on o.customer_id = f.customer_id
         where f.first >= (v_month - interval '5 months')::date
         group by f.first, o.month
      )
      select coalesce(jsonb_agg(jsonb_build_object('month', m.first, 'back', m.back) order by m.first), '[]'::jsonb)
        from (
          select s.first, jsonb_agg(coalesce(c.people, 0) order by k.month) as back
            from (select distinct c.first from c) s
           cross join lateral (select g::date as month from generate_series(s.first, v_month, interval '1 month') g) k
            left join c on c.first = s.first and c.month = k.month
           group by s.first
        ) m
    ),
    'days', (
      select jsonb_agg(jsonb_build_object('day', d.day::date, 'customers', coalesce(x.customers, 0), 'partners', coalesce(x.partners, 0)) order by d.day)
        from generate_series(p_from, p_to, interval '1 day') d(day)
        left join (
          select v.day, count(distinct v.user_id) filter (where v.role = 'customer') as customers,
                 count(distinct v.user_id) filter (where v.role not in ('customer', 'admin')) as partners
            from public.app_visits v where v.day between p_from and p_to group by v.day
        ) x on x.day = d.day::date
    ),
    'opened', (
      select jsonb_build_object(
        'people', count(distinct v.user_id),
        'week', count(distinct v.user_id) filter (where v.day > p_to - 7),
        'day', count(distinct v.user_id) filter (where v.day = p_to),
        'platforms', (
          select coalesce(jsonb_agg(jsonb_build_object('platform', x.platform, 'people', x.people) order by x.people desc), '[]'::jsonb)
            from (select v2.platform, count(distinct v2.user_id) as people from public.app_visits v2
                   where v2.day between p_from and p_to and v2.role <> 'admin' group by v2.platform) x),
        'versions', (
          -- The version each phone had last.
          select coalesce(jsonb_agg(jsonb_build_object('version', x.app_version, 'people', x.people) order by x.app_version desc nulls last), '[]'::jsonb)
            from (
              select l.app_version, count(*) as people
                from (select distinct on (v3.user_id) v3.user_id, v3.app_version from public.app_visits v3
                       where v3.platform = 'android' and v3.day between p_from and p_to and v3.role <> 'admin'
                       order by v3.user_id, v3.day desc) l
               group by l.app_version) x)
      ) from public.app_visits v where v.day between p_from and p_to and v.role <> 'admin'
    ),
    -- null: nobody was counted before this day.
    'counted_from', (select min(v.day) from public.app_visits v)
  );
end;
$$;

do $$
declare
  v_fn regprocedure;
begin
  foreach v_fn in array array[
    'public.note_visit(text, integer)'::regprocedure, 'public.admin_customer_report(date, date, uuid)'::regprocedure
  ] loop
    execute format('revoke all on function %s from public, anon', v_fn);
    execute format('grant execute on function %s to authenticated, service_role', v_fn);
  end loop;
  revoke all on function private.customer_totals(timestamptz, timestamptz, uuid) from public, anon, authenticated;
end;
$$;
