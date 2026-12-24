-- Control panel, part 8: orders while they happen.
--
-- Until now the team saw an order that nobody had answered for twenty minutes and had to act on
-- it alone. This file gives every step of a customer's order a clock (the times are the "speed"
-- group of team_settings) and a job that looks once a minute: it reminds the dukan, tells the
-- team, cancels an order nobody answered (when the team wants that) and closes a dukan that keeps
-- missing orders. It also ends a rush hour whose time is over.
--
-- Everything here is new or replaced in place with the same signature; nothing is removed.

-- ---------------------------------------------------------------------------------------------
-- 1. What happened to a late order, and dukans that closed by themselves
-- ---------------------------------------------------------------------------------------------
create table public.order_alerts (
  id uuid primary key default gen_random_uuid(),
  customer_order_id uuid not null references public.customer_orders (id) on delete cascade,
  shop_id uuid not null references public.shops (id) on delete cascade,
  -- accept: waiting for a yes; pack: accepted, not packed; road: packed, not at the door.
  step text not null check (step in ('accept', 'pack', 'road')),
  reminders integer not null default 0 check (reminders >= 0),
  reminded_at timestamptz,
  -- When it was found to be late, and the team was told.
  late_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  constraint order_alerts_step_key unique (customer_order_id, step)
);
comment on table public.order_alerts is 'Reminders and lateness of customer orders, one line per step. Written by private.watch_orders().';
create index order_alerts_shop_id_idx on public.order_alerts (shop_id, created_at desc);
create index order_alerts_created_by_idx on public.order_alerts (created_by);

create table public.shop_closings (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops (id) on delete cascade,
  missed_orders integer not null check (missed_orders > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null
);
comment on table public.shop_closings is 'Dukans taken offline by themselves after missing orders in a row. Missed orders before the last line do not count again.';
create index shop_closings_shop_id_idx on public.shop_closings (shop_id, created_at desc);
create index shop_closings_created_at_idx on public.shop_closings (created_at desc);
create index shop_closings_created_by_idx on public.shop_closings (created_by);

create trigger set_row_metadata before insert or update on public.order_alerts
  for each row execute function private.set_row_metadata();
create trigger set_row_metadata before insert or update on public.shop_closings
  for each row execute function private.set_row_metadata();

alter table public.order_alerts enable row level security;
alter table public.shop_closings enable row level security;
create policy order_alerts_select on public.order_alerts for select to authenticated
  using ((select private.has_desk('orders', 'support', 'delivery', 'people', 'crm')));
create policy shop_closings_select on public.shop_closings for select to authenticated
  using ((select private.has_desk('orders', 'support', 'delivery', 'people', 'crm')));
revoke all on public.order_alerts, public.shop_closings from anon;
revoke insert, update, delete, truncate on public.order_alerts, public.shop_closings from authenticated;
alter publication supabase_realtime add table public.order_alerts;

-- Orders on the way: few at a time, and asked for once a minute and on every page of the panel.
create index customer_orders_open_idx on public.customer_orders (status, created_at)
  where deleted_at is null and status in ('placed', 'accepted', 'packed', 'out_for_delivery');

-- ---------------------------------------------------------------------------------------------
-- 2. The clock of an order
-- ---------------------------------------------------------------------------------------------
-- The moment itself, or when the dukan opens next: an order placed at night waits for the morning.
create or replace function private.opens_after(p_timings jsonb, p_at timestamptz)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select case
    when (h.v ->> 'open')::boolean is distinct from false or h.v ->> 'opens' is null then p_at
    else ((p_at at time zone 'Asia/Karachi')::date + (h.v ->> 'in_days')::integer + (h.v ->> 'opens')::time)
         at time zone 'Asia/Karachi'
  end
    from (select private.hours_now(p_timings, p_at) as v) h
$$;

-- Which step an order is in, since when, and when that step should be over. "road" covers packed
-- and on the way: to the customer it is one wait.
create or replace function private.order_clock(o public.customer_orders, p_speed jsonb)
returns table (step text, since timestamptz, due timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select x.step, x.since, x.since + make_interval(mins => (p_speed ->> (x.step || '_minutes'))::integer)
    from (
      select case (o).status when 'placed' then 'accept' when 'accepted' then 'pack' else 'road' end as step,
             case (o).status
               when 'placed' then private.opens_after(
                 (select ss.timings from public.storefront_settings ss where ss.shop_id = (o).shop_id), (o).created_at
               )
               when 'accepted' then coalesce((o).accepted_at, (o).created_at)
               else coalesce((o).packed_at, (o).out_for_delivery_at, (o).created_at)
             end as since
    ) x
   where (o).status in ('placed', 'accepted', 'packed', 'out_for_delivery')
$$;

-- Nobody at the dukan has said yes or no in time.
create or replace function private.is_unanswered(o public.customer_orders)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case when (o).status = 'placed'
              then (select c.due < now() from private.order_clock(o, private.setting('speed')) c) else false end
$$;

-- ---------------------------------------------------------------------------------------------
-- 3. The job
-- ---------------------------------------------------------------------------------------------
-- Tells the dukan about one waiting order; how many people heard it.
create or replace function private.remind_shop(o public.customer_orders, p_step text, p_minutes integer)
returns integer
language sql
volatile
security definer
set search_path = ''
as $$
  select private.notify_shop(
    (o).shop_id, array['customer_orders'], 'order',
    case p_step
      when 'accept' then format('Order %s is waiting', (o).order_number)
      when 'pack' then format('Is order %s packed?', (o).order_number)
      else format('Is order %s delivered?', (o).order_number)
    end,
    case p_step
      when 'accept' then format('%s minutes without an answer. Accept it or say no.', p_minutes)
      when 'pack' then format('Accepted %s minutes ago.', p_minutes)
      else 'If it is, mark it as delivered.'
    end,
    jsonb_build_object('event', 'customer_order.remind', 'customer_order_id', (o).id, 'order_number', (o).order_number,
                       'step', p_step, 'minutes', p_minutes),
    '/dukan/customer-orders/' || (o).id
  )
$$;

-- An order nobody answered: it ends, both sides hear why, and a dukan that keeps doing this goes
-- offline until its owner switches it on again.
create or replace function private.miss_order(o public.customer_orders, p_minutes integer, p_pause_after integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_task uuid;
begin
  update public.customer_orders
     set status = 'cancelled', cancelled_at = now(), cancelled_by = null, cancel_reason = 'no_answer'
   where id = (o).id;
  insert into public.order_alerts (customer_order_id, shop_id, step, late_at)
  values ((o).id, (o).shop_id, 'accept', now())
  on conflict (customer_order_id, step) do update set late_at = coalesce(public.order_alerts.late_at, now());

  perform private.notify(
    (o).customer_id, 'order', format('%s did not answer', (o).shop_name),
    format('Order %s was cancelled. You pay nothing. Please try another dukan.', (o).order_number),
    jsonb_build_object('event', 'customer_order.no_answer', 'customer_order_id', (o).id,
                       'order_number', (o).order_number, 'shop_name', (o).shop_name),
    '/orders/' || (o).id
  );
  perform private.notify_shop(
    (o).shop_id, array['customer_orders'], 'order', format('You missed order %s', (o).order_number),
    format('Nobody answered for %s minutes, so it was cancelled.', p_minutes),
    jsonb_build_object('event', 'customer_order.missed', 'customer_order_id', (o).id,
                       'order_number', (o).order_number, 'minutes', p_minutes),
    '/dukan/customer-orders/' || (o).id
  );
  perform private.audit(
    'order.missed', 'customer_order', (o).id, null, (o).shop_id,
    jsonb_build_object('status', 'placed'), jsonb_build_object('status', 'cancelled', 'reason', 'no_answer'),
    jsonb_build_object('desk', 'orders', 'name', (o).order_number)
  );

  -- Missed in a row: the newest answers count, a customer who changed their mind does not, and
  -- what happened before the last closing is forgiven.
  if p_pause_after is null or not (
    select count(*) = p_pause_after and bool_and(x.missed)
      from (
        select x.status = 'cancelled' and x.cancelled_by is null and x.cancel_reason = 'no_answer' as missed
          from public.customer_orders x
         where x.shop_id = (o).shop_id and x.deleted_at is null and x.status <> 'placed'
           and not (x.status = 'cancelled' and x.cancelled_by is not distinct from x.customer_id)
           and x.created_at > coalesce(
             (select max(c.created_at) from public.shop_closings c where c.shop_id = (o).shop_id), '-infinity'::timestamptz
           )
         order by x.created_at desc, x.id limit p_pause_after
      ) x
  ) then
    return;
  end if;
  perform set_config('tezdukan.logged', 'on', true);
  update public.storefront_settings set is_live = false where shop_id = (o).shop_id and is_live;
  if not found then
    return;
  end if;
  insert into public.shop_closings (shop_id, missed_orders) values ((o).shop_id, p_pause_after);
  perform private.notify_shop(
    (o).shop_id, array['storefront', 'customer_orders'], 'system', 'Your dukan is closed in the app',
    format('%s orders in a row had no answer. Switch your dukan on when you can take orders again.', p_pause_after),
    jsonb_build_object('event', 'shop.closed_by_itself', 'orders', p_pause_after), '/dukan/store'
  );
  -- Somebody should ask what is wrong. The orders desk hears it here, so the reminder is spent.
  if not exists (
    select 1 from public.crm_tasks t
     where t.shop_id = (o).shop_id and t.rule = 'dukan_missed' and t.done_at is null and t.is_active
  ) then
    insert into public.crm_tasks (shop_id, kind, title, due_at, assigned_to, rule, data, reminded_at)
    select (o).shop_id, 'call', format('Missed %s orders in a row', p_pause_after), now(),
           (select k.keeper_id from public.crm_cards k where k.shop_id = (o).shop_id), 'dukan_missed',
           jsonb_build_object('orders', p_pause_after), now()
    returning id into v_task;
  end if;
  perform private.notify_admins(
    'order', format('%s is closed in the app', (o).shop_name),
    format('It missed %s orders in a row. Please call them.', p_pause_after),
    jsonb_build_object('event', 'shop.missed_orders', 'shop_name', (o).shop_name, 'orders', p_pause_after),
    '/admin/shops/' || (o).shop_id
  );
  perform private.audit(
    'shop.closed', 'shop', (o).shop_id, null, (o).shop_id,
    jsonb_build_object('is_live', true), jsonb_build_object('is_live', false),
    jsonb_build_object('desk', 'orders', 'name', (o).shop_name)
  );
end;
$$;

-- Rush hour ends by itself: the switch goes back, and every dukan's own fee and time return.
create or replace function private.end_rush()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.team_settings%rowtype;
begin
  select * into v_row from public.team_settings s
   where s.key = 'rush' and (s.value ->> 'on')::boolean and (s.value ->> 'ends_at')::timestamptz <= now()
     for update skip locked;
  if v_row.id is null then
    return false;
  end if;
  update public.team_settings set value = v_row.value || jsonb_build_object('on', false, 'ends_at', null) where id = v_row.id;
  perform private.sync_delivery_terms();
  perform private.pulse();
  perform private.audit(
    'setting.saved', 'setting', v_row.id, null, null,
    jsonb_build_object('on', true, 'ends_at', v_row.value -> 'ends_at'), jsonb_build_object('on', false, 'ends_at', null),
    jsonb_build_object('desk', 'delivery', 'key', 'rush')
  );
  return true;
end;
$$;

create or replace function private.watch_orders()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_speed jsonb := private.setting('speed');
  v_remind boolean := (v_speed ->> 'remind_dukan')::boolean;
  v_cancel interval := make_interval(mins => (v_speed ->> 'cancel_minutes')::integer);
  v_row record;
  v_order public.customer_orders%rowtype;
  v_minutes integer;
  v_is_late boolean;
  v_reminded integer := 0;
  v_missed integer := 0;
  v_late jsonb := '[]'::jsonb;
begin
  perform private.end_rush();

  -- Two days at most: what is older was forgotten long ago, and a message about it helps nobody.
  for v_row in
    select o.id, o.status, c.step, c.since, c.due, a.late_at, coalesce(a.reminders, 0) as reminders, w.wanted
      from public.customer_orders o
     cross join lateral private.order_clock(o, v_speed) c
     cross join lateral (
       -- One when half the time to answer is over (if there is time for that), one when it is late.
       select (now() >= c.due)::integer
              + (c.step = 'accept' and c.due - c.since >= interval '4 minutes'
                 and now() >= c.since + (c.due - c.since) / 2)::integer as wanted
     ) w
      left join public.order_alerts a on a.customer_order_id = o.id and a.step = c.step
     where o.deleted_at is null and o.status in ('placed', 'accepted', 'packed', 'out_for_delivery')
       and o.created_at > now() - interval '2 days'
       and ((a.late_at is null and c.due <= now())
            or (v_remind and coalesce(a.reminders, 0) < w.wanted)
            or (c.step = 'accept' and c.since + v_cancel <= now()))
     order by c.due limit 500
  loop
    -- Somebody may be answering this very moment: then it is not late any more.
    select * into v_order from public.customer_orders o
     where o.id = v_row.id and o.status = v_row.status for update skip locked;
    continue when v_order.id is null;
    v_minutes := floor(extract(epoch from now() - v_row.since) / 60)::integer;

    if v_row.step = 'accept' and v_row.since + v_cancel <= now() then
      perform private.miss_order(v_order, v_minutes, (v_speed ->> 'pause_after')::integer);
      v_missed := v_missed + 1;
      continue;
    end if;

    v_is_late := v_row.due <= now();
    if v_remind and v_row.reminders < v_row.wanted then
      perform private.remind_shop(v_order, v_row.step, v_minutes);
      v_reminded := v_reminded + 1;
    end if;
    insert into public.order_alerts as a (customer_order_id, shop_id, step, reminders, reminded_at, late_at)
    values (
      v_order.id, v_order.shop_id, v_row.step, case when v_remind then v_row.wanted else 0 end,
      case when v_remind and v_row.reminders < v_row.wanted then now() end, case when v_is_late then now() end
    )
    on conflict (customer_order_id, step) do update set
      reminders = greatest(a.reminders, excluded.reminders),
      reminded_at = coalesce(excluded.reminded_at, a.reminded_at),
      late_at = coalesce(a.late_at, excluded.late_at);
    if v_is_late and v_row.late_at is null then
      v_late := v_late || jsonb_build_object(
        'customer_order_id', v_order.id, 'order_number', v_order.order_number, 'shop_name', v_order.shop_name,
        'step', v_row.step, 'minutes', v_minutes
      );
    end if;
  end loop;

  -- One message a minute at most, however many are late.
  if (v_speed ->> 'tell_team')::boolean and jsonb_array_length(v_late) = 1 then
    perform private.notify_admins(
      'order', format('Order %s is late', v_late -> 0 ->> 'order_number'),
      format('%s, %s minutes', v_late -> 0 ->> 'shop_name', v_late -> 0 ->> 'minutes'),
      jsonb_build_object('event', 'order.late') || (v_late -> 0),
      '/admin/orders/customer/' || (v_late -> 0 ->> 'customer_order_id')
    );
  elsif (v_speed ->> 'tell_team')::boolean and jsonb_array_length(v_late) > 1 then
    perform private.notify_admins(
      'order', format('%s orders are late', jsonb_array_length(v_late)), null,
      jsonb_build_object('event', 'orders.late', 'count', jsonb_array_length(v_late)), '/admin/live'
    );
  end if;
  return jsonb_build_object('reminded', v_reminded, 'late', jsonb_array_length(v_late), 'missed', v_missed);
end;
$$;
select cron.schedule('tezdukan-orders', '* * * * *', 'select private.watch_orders()');

-- ---------------------------------------------------------------------------------------------
-- 4. What the panel reads and does
-- ---------------------------------------------------------------------------------------------
-- Everything on the way right now, the longest over its time first, with today's numbers.
create or replace function public.admin_live(p_area uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_speed jsonb := private.setting('speed');
  v_today timestamptz := private.day_start(private.pkt_today());
begin
  perform private.require_desk('orders', 'support', 'delivery');
  return (
    with places as materialized (
      select s.id, s.name, s.phone, s.whatsapp, s.photo_path, s.lat, s.lng, z.name as area, z.name_ur as area_ur
        from public.shops s left join public.service_areas z on z.id = s.area_id
       where p_area is null or z.id = p_area or z.parent_id = p_area
    ),
    going as materialized (
      select o.id, o.order_number as number, o.status, o.created_at, o.total_paisa, o.items_count, o.notes is not null as has_note,
             o.customer_id, o.customer_name, o.customer_phone, o.delivery_address,
             c.step, c.since, c.due, a.reminders, a.reminded_at,
             p.id as shop_id, p.name as shop_name, p.phone as shop_phone, p.whatsapp as shop_whatsapp, p.photo_path,
             p.lat as shop_lat, p.lng as shop_lng, p.area, p.area_ur
        from public.customer_orders o
        join places p on p.id = o.shop_id
       cross join lateral private.order_clock(o, v_speed) c
        left join public.order_alerts a on a.customer_order_id = o.id and a.step = c.step
       where o.deleted_at is null and o.status in ('placed', 'accepted', 'packed', 'out_for_delivery')
    ),
    today as (
      select o.status, o.total_paisa, o.created_at, o.accepted_at, o.delivered_at,
             o.status = 'cancelled' and o.cancelled_by is null and o.cancel_reason = 'no_answer' as missed
        from public.customer_orders o join places p on p.id = o.shop_id
       where o.deleted_at is null and o.created_at >= v_today
    )
    select jsonb_build_object(
      'counts', (
        select jsonb_build_object(
          'placed', count(*) filter (where g.status = 'placed'), 'accepted', count(*) filter (where g.status = 'accepted'),
          'packed', count(*) filter (where g.status = 'packed'),
          'out_for_delivery', count(*) filter (where g.status = 'out_for_delivery'),
          'late', count(*) filter (where g.due < now())
        ) from going g
      ),
      'today', (
        select jsonb_build_object(
          'orders', count(*), 'delivered', count(*) filter (where t.status = 'delivered'),
          'cancelled', count(*) filter (where t.status in ('cancelled', 'rejected')), 'missed', count(*) filter (where t.missed),
          'sales_paisa', coalesce(sum(t.total_paisa) filter (where t.status = 'delivered'), 0),
          -- The middle one, so a single forgotten order does not spoil the picture.
          'answer_minutes', round((percentile_cont(0.5) within group (order by extract(epoch from t.accepted_at - t.created_at) / 60)
                                   filter (where t.accepted_at is not null))::numeric),
          'door_minutes', round((percentile_cont(0.5) within group (order by extract(epoch from t.delivered_at - t.created_at) / 60)
                                 filter (where t.delivered_at is not null))::numeric)
        ) from today t
      ),
      'speed', v_speed - 'remind_dukan' - 'tell_team',
      'stock_waiting', (
        select count(*) from public.orders o join places p on p.id = o.shop_id where o.deleted_at is null and o.status = 'new'
      ),
      'rows', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'id', g.id, 'number', g.number, 'status', g.status, 'step', g.step, 'since', g.since, 'due', g.due,
                 'created_at', g.created_at, 'total_paisa', g.total_paisa, 'items', g.items_count, 'has_note', g.has_note,
                 'reminders', coalesce(g.reminders, 0), 'reminded_at', g.reminded_at,
                 'is_first', not exists (
                   select 1 from public.customer_orders x
                    where x.customer_id = g.customer_id and x.status = 'delivered' and x.deleted_at is null
                 ),
                 'shop', jsonb_build_object('id', g.shop_id, 'name', g.shop_name, 'phone', g.shop_phone, 'whatsapp', g.shop_whatsapp,
                                            'photo_path', g.photo_path, 'lat', g.shop_lat, 'lng', g.shop_lng,
                                            'area', g.area, 'area_ur', g.area_ur),
                 'buyer', jsonb_build_object('id', g.customer_id, 'name', g.customer_name, 'phone', g.customer_phone),
                 'to', jsonb_build_object('text', g.delivery_address ->> 'text', 'lat', (g.delivery_address ->> 'lat')::numeric,
                                          'lng', (g.delivery_address ->> 'lng')::numeric)
               ) order by g.due, g.created_at)
          from (select * from going order by due, created_at limit 300) g
      ), '[]'::jsonb),
      -- Dukans that closed by themselves and are still closed.
      'closed', coalesce((
        select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'phone', p.phone, 'whatsapp', p.whatsapp,
                                            'orders', c.missed_orders, 'at', c.created_at) order by c.created_at desc)
          from (
            select distinct on (x.shop_id) x.shop_id, x.missed_orders, x.created_at from public.shop_closings x
             where x.created_at > now() - interval '7 days' order by x.shop_id, x.created_at desc
          ) c
          join places p on p.id = c.shop_id
          join public.storefront_settings ss on ss.shop_id = c.shop_id and not ss.wants_live
      ), '[]'::jsonb)
    )
  );
end;
$$;

-- A nudge by hand, for an order that waits.
create or replace function public.admin_remind_shop(p_order_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_order public.customer_orders%rowtype;
  v_clock record;
  v_people integer;
  v_reminders integer;
begin
  perform private.require_desk('orders', 'support');
  select * into v_order from public.customer_orders o where o.id = p_order_id and o.deleted_at is null for update;
  if v_order.id is null then
    raise exception 'order_not_found' using errcode = 'P0002';
  end if;
  select * into v_clock from private.order_clock(v_order, private.setting('speed'));
  if v_clock.step is null then
    raise exception 'invalid_transition' using errcode = '55000', detail = v_order.status::text;
  end if;
  if exists (
    select 1 from public.order_alerts a
     where a.customer_order_id = p_order_id and a.reminded_at > now() - interval '2 minutes'
  ) then
    raise exception 'rate_limited' using errcode = '55000';
  end if;
  v_people := private.remind_shop(v_order, v_clock.step, greatest(floor(extract(epoch from now() - v_clock.since) / 60)::integer, 0));
  if v_people = 0 then
    raise exception 'nobody_there' using errcode = '55000';
  end if;
  insert into public.order_alerts as a (customer_order_id, shop_id, step, reminders, reminded_at)
  values (v_order.id, v_order.shop_id, v_clock.step, 1, now())
  on conflict (customer_order_id, step) do update set reminders = a.reminders + 1, reminded_at = now()
  returning a.reminders into v_reminders;
  perform private.audit(
    'order.reminded', 'customer_order', v_order.id, null, v_order.shop_id, null, null,
    jsonb_build_object('desk', 'orders', 'name', v_order.order_number)
  );
  return jsonb_build_object('people', v_people, 'reminders', v_reminders);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 5. "Late" means the same everywhere
-- ---------------------------------------------------------------------------------------------
create or replace function private.customer_order_stage(o public.customer_orders)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when (o).status = 'placed' then case when private.is_unanswered(o) then 'late' else 'waiting' end
    else private.order_stage('customer', (o).status::text, now())
  end
$$;

do $$
declare
  v_edit record;
  v_def text;
begin
  for v_edit in
    select * from (values
      ('public.admin_order_list(text, text, text, uuid, uuid, uuid, integer, integer)'::regprocedure,
       'private.order_stage(''customer'', o.status::text, o.created_at) as stage',
       'private.customer_order_stage(o) as stage'),
      -- The order page tells how long this step has taken, and who was reminded.
      ('public.admin_order(text, uuid)'::regprocedure,
       '''stage'', private.order_stage(''customer'', o.status::text, o.created_at), ''created_at'', o.created_at,',
       '''stage'', private.customer_order_stage(o), ''created_at'', o.created_at,
        ''clock'', (select to_jsonb(c) from private.order_clock(o, private.setting(''speed'')) c),
        ''alerts'', (
          select coalesce(jsonb_agg(jsonb_build_object(
                   ''step'', a.step, ''reminders'', a.reminders, ''reminded_at'', a.reminded_at, ''late_at'', a.late_at
                 ) order by a.created_at), ''[]''::jsonb)
            from public.order_alerts a where a.customer_order_id = o.id
        ),'),
      ('public.admin_overview(text)'::regprocedure,
       'where o.deleted_at is null and o.status = ''placed'' and o.created_at < v_now - interval ''20 minutes''',
       'where o.deleted_at is null and o.status = ''placed'' and private.is_unanswered(o)'),
      ('public.admin_badges()'::regprocedure,
       'where o.deleted_at is null and o.status = ''placed'' and o.created_at < now() - interval ''20 minutes'')',
       'where o.deleted_at is null and o.status = ''placed'' and private.is_unanswered(o))'),
      ('public.admin_badges()'::regprocedure,
       '''support'', case when private.has_desk(''support'') then',
       '''live'', case when private.has_desk(''orders'', ''support'', ''delivery'') then
      (select count(*) from public.customer_orders o
        cross join lateral private.order_clock(o, private.setting(''speed'')) c
        where o.deleted_at is null and o.status in (''placed'', ''accepted'', ''packed'', ''out_for_delivery'') and c.due < now()) else 0 end,
    ''support'', case when private.has_desk(''support'') then')
    ) as e (fn, old, new)
  loop
    v_def := pg_get_functiondef(v_edit.fn);
    if (length(v_def) - length(replace(v_def, v_edit.old, ''))) <> length(v_edit.old) then
      raise exception 'Expected text not found once in %: %', v_edit.fn, v_edit.old;
    end if;
    execute replace(v_def, v_edit.old, v_edit.new);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Who may call what
-- ---------------------------------------------------------------------------------------------
do $$
declare
  v_fn text;
begin
  foreach v_fn in array array['public.admin_live(uuid)', 'public.admin_remind_shop(uuid)'] loop
    execute format('revoke all on function %s from public, anon', v_fn);
    execute format('grant execute on function %s to authenticated, service_role', v_fn);
  end loop;
  foreach v_fn in array array[
    'private.opens_after(jsonb, timestamptz)', 'private.order_clock(public.customer_orders, jsonb)',
    'private.is_unanswered(public.customer_orders)', 'private.customer_order_stage(public.customer_orders)',
    'private.remind_shop(public.customer_orders, text, integer)', 'private.miss_order(public.customer_orders, integer, integer)',
    'private.end_rush()', 'private.watch_orders()'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', v_fn);
  end loop;
end;
$$;
