-- TezDukan's own riders. Switched off until the team wants them (settings group "riders").
--
-- A dukan goes on delivering by itself, as before. When riders are on, it can ask for one, the team
-- picks somebody or the nearest free rider gets it, and the rider's phone says where to go. Cash
-- taken at the door is on the rider's account until it is handed in, and on the dukan's account
-- with TezDukan the moment the order is delivered.

-- ---------------------------------------------------------------------------------------------
-- 1. Settings: three more boxes
-- ---------------------------------------------------------------------------------------------
do $$
declare
  v_def text;
  v_old text;
  v_new text;
begin
  v_def := pg_get_functiondef('private.team_defaults()'::regprocedure);
  v_old := '''on'', false, ''assign'', ''team'', ''reach_m'', 5000,';
  v_new := '''on'', false, ''assign'', ''team'', ''which'', ''asked'', ''accept_minutes'', 3, ''jobs'', 2, ''reach_m'', 5000,';
  if (length(v_def) - length(replace(v_def, v_old, ''))) <> length(v_old) then raise exception 'team_defaults changed'; end if;
  execute replace(v_def, v_old, v_new);

  v_def := pg_get_functiondef('private.team_setting_spec(text)'::regprocedure);
  v_old := '"assign": {"type": "choice", "options": ["team", "auto"], "required": true},';
  v_new := v_old || '
      "which": {"type": "choice", "options": ["asked", "all"], "required": true},
      "accept_minutes": {"type": "int", "min": 1, "max": 30, "required": true},
      "jobs": {"type": "int", "min": 1, "max": 6, "required": true},';
  if (length(v_def) - length(replace(v_def, v_old, ''))) <> length(v_old) then raise exception 'team_setting_spec changed'; end if;
  execute replace(v_def, v_old, v_new);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 2. Tables
-- ---------------------------------------------------------------------------------------------
create table public.fleet_riders (
  id uuid primary key default gen_random_uuid(),
  -- Empty until the person signs up with this number; empty again when the account is closed.
  user_id uuid unique references public.profiles (id) on delete set null,
  name text not null check (char_length(name) between 2 and 80),
  phone public.phone_e164 not null unique,
  vehicle text not null default 'bike' check (vehicle in ('bike', 'cycle', 'car', 'foot')),
  plate text check (char_length(plate) <= 20),
  area_id uuid references public.service_areas (id) on delete set null,
  -- Null: what the settings say for everybody.
  pay_paisa integer check (pay_paisa between 0 and 1000000),
  note text check (char_length(note) <= 300),
  is_active boolean not null default true,
  on_duty boolean not null default false,
  duty_since timestamptz,
  -- The last place only, and only while on duty: no trail of anybody's day is kept.
  lat numeric(9, 6),
  lng numeric(9, 6),
  location extensions.geography (point, 4326) generated always as (private.make_point(lat, lng)) stored,
  seen_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.profiles (id) on delete set null default auth.uid()
);
comment on table public.fleet_riders is 'Riders who work for TezDukan itself (not for a distributor).';
create index fleet_riders_area_id_idx on public.fleet_riders (area_id);
create index fleet_riders_created_by_idx on public.fleet_riders (created_by);
create index fleet_riders_duty_idx on public.fleet_riders (on_duty) where on_duty;

-- wanted: nobody has it. given: a rider was told. going: on the way to the dukan. picked: has the goods.
create type public.rider_job_status as enum ('wanted', 'given', 'going', 'picked', 'delivered', 'cancelled');

create table public.rider_jobs (
  id uuid primary key default gen_random_uuid(),
  customer_order_id uuid not null unique references public.customer_orders (id) on delete cascade,
  shop_id uuid not null references public.shops (id) on delete cascade,
  rider_id uuid references public.fleet_riders (id) on delete set null,
  status public.rider_job_status not null default 'wanted',
  -- Riders who said no or did not answer: not asked again by themselves.
  refused uuid[] not null default '{}',
  asked_at timestamptz not null default now(),
  given_at timestamptz,
  given_by uuid references public.profiles (id) on delete set null,
  going_at timestamptz,
  picked_at timestamptz,
  done_at timestamptz,
  -- The team heard that nobody has it.
  told_at timestamptz,
  problem text check (char_length(problem) <= 200),
  problem_at timestamptz,
  pay_paisa integer,
  cash_paisa bigint,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.profiles (id) on delete set null default auth.uid()
);
create index rider_jobs_shop_id_idx on public.rider_jobs (shop_id);
create index rider_jobs_rider_id_idx on public.rider_jobs (rider_id, status);
create index rider_jobs_given_by_idx on public.rider_jobs (given_by);
create index rider_jobs_created_by_idx on public.rider_jobs (created_by);
create index rider_jobs_open_idx on public.rider_jobs (asked_at) where status in ('wanted', 'given', 'going', 'picked');

create table public.rider_ledger (
  id uuid primary key default gen_random_uuid(),
  rider_id uuid not null references public.fleet_riders (id) on delete restrict,
  -- Cash on the rider: took (+) at a door, handed (−) to the team, cash_fix (±).
  -- Pay owed to the rider: earned (+) for an order, paid (−) by the team, pay_fix (±).
  kind text not null check (kind in ('took', 'handed', 'cash_fix', 'earned', 'paid', 'pay_fix')),
  amount_paisa bigint not null check (amount_paisa <> 0),
  job_id uuid references public.rider_jobs (id) on delete set null,
  note text check (char_length(note) <= 300),
  happened_on date not null default private.pkt_today(),
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.profiles (id) on delete set null default auth.uid(),
  constraint rider_ledger_sign_check check (
    case when kind in ('took', 'earned') then amount_paisa > 0 when kind in ('handed', 'paid') then amount_paisa < 0 else true end)
);
create index rider_ledger_rider_id_idx on public.rider_ledger (rider_id, happened_on);
create index rider_ledger_job_id_idx on public.rider_ledger (job_id);
create index rider_ledger_created_by_idx on public.rider_ledger (created_by);
create unique index rider_ledger_once_idx on public.rider_ledger (job_id, kind) where job_id is not null and deleted_at is null;

create trigger set_row_metadata before insert or update on public.fleet_riders for each row execute function private.set_row_metadata();
create trigger set_row_metadata before insert or update on public.rider_jobs for each row execute function private.set_row_metadata();
create trigger set_row_metadata before insert or update on public.rider_ledger for each row execute function private.set_row_metadata();
create trigger prevent_hard_delete before delete on public.rider_ledger for each row execute function private.prevent_hard_delete();

alter table public.fleet_riders enable row level security;
alter table public.rider_jobs enable row level security;
alter table public.rider_ledger enable row level security;
-- Riders, dukans and customers go through functions that say no more than each of them needs.
create policy fleet_riders_select on public.fleet_riders for select to authenticated using ((select private.has_desk('delivery', 'orders', 'money')));
create policy rider_jobs_select on public.rider_jobs for select to authenticated using ((select private.has_desk('delivery', 'orders', 'money')));
create policy rider_ledger_select on public.rider_ledger for select to authenticated using ((select private.has_desk('delivery', 'money')));
grant select on public.fleet_riders, public.rider_jobs, public.rider_ledger to authenticated;
grant all on public.fleet_riders, public.rider_jobs, public.rider_ledger to service_role;

-- ---------------------------------------------------------------------------------------------
-- 3. A rider is a person with an account
-- ---------------------------------------------------------------------------------------------
create function private.tg_fleet_rider() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or new.phone is distinct from old.phone then
    new.user_id := private.profile_id_by_phone(new.phone);
  end if;
  if not new.is_active or new.user_id is null then
    new.on_duty := false;
  end if;
  if not new.on_duty then
    new.duty_since := null;
    new.lat := null;
    new.lng := null;
  end if;
  return new;
end;
$$;
create trigger fleet_rider before insert or update on public.fleet_riders for each row execute function private.tg_fleet_rider();

create function private.tg_fleet_rider_told() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.user_id is not null and new.is_active and (tg_op = 'INSERT' or old.user_id is null) then
    perform private.notify(new.user_id, 'delivery', 'You are a TezDukan rider', 'Change your role to Rider and go on duty.',
                           jsonb_build_object('event', 'rider.welcome'), '/rider');
  end if;
  return null;
end;
$$;
create trigger fleet_rider_told after insert or update of user_id on public.fleet_riders for each row execute function private.tg_fleet_rider_told();

do $$
declare
  v_def text;
  v_old text;
  v_new text;
  v_fix record;
begin
  for v_fix in select * from (values
    ('public.my_role_contexts()',
     '      union all
      select ''admin''::public.app_role',
     '      union all
      select ''rider''::public.app_role, null::uuid, ''TezDukan''::text, ''rider''::text,
             case when f.is_active then ''approved'' else ''suspended'' end, null::text
        from public.fleet_riders f where f.user_id = (select auth.uid())
      union all
      select ''admin''::public.app_role'),
    ('public.switch_active_context(public.app_role, uuid)',
     '  elsif p_role = ''dukandar'' then',
     '  elsif p_role = ''rider'' and p_context_id is null then
    v_allowed := exists (select 1 from public.fleet_riders f where f.user_id = v_uid and f.is_active);
  elsif p_role = ''dukandar'' then'),
    ('private.link_pending_memberships(uuid, text)',
     '  insert into public.shop_staff (shop_id, user_id, role, status, phone, joined_at)',
     '  update public.fleet_riders set user_id = p_user_id where user_id is null and phone = p_phone;

  insert into public.shop_staff (shop_id, user_id, role, status, phone, joined_at)'),
    -- A rider moves the one order that was given to them, the way the dukan would.
    ('public.update_customer_order_status(uuid, public.customer_order_status, text)',
     '  v_is_staff := private.acting_for_team() or',
     '  v_is_staff := private.acting_for_team() or private.acting_as_rider(p_order_id) or'),
    ('public.admin_live(uuid)',
     '                 ''is_first'', not exists (',
     '                 ''rider'', (
                   select jsonb_build_object(''status'', j.status, ''id'', r.id, ''name'', r.name, ''phone'', r.phone, ''problem'', j.problem,
                                             ''lat'', r.lat, ''lng'', r.lng)
                     from public.rider_jobs j left join public.fleet_riders r on r.id = j.rider_id
                    where j.customer_order_id = g.id and j.status <> ''cancelled''
                 ),
                 ''is_first'', not exists (')
  ) as f(fn, old, new) loop
    v_def := pg_get_functiondef(v_fix.fn::regprocedure);
    v_old := v_fix.old;
    v_new := v_fix.new;
    if (length(v_def) - length(replace(v_def, v_old, ''))) <> length(v_old) then
      raise exception '% changed', v_fix.fn;
    end if;
    -- The rider's own check comes first: the function below it asks for it by name.
    if v_fix.fn like '%update_customer_order_status%' then
      execute $fn$
        create function private.acting_as_rider(p_order_id uuid) returns boolean language sql stable security definer set search_path = '' as $body$
          select case when coalesce(current_setting('tezdukan.as_rider', true), '') = 'on' then exists (
            select 1 from public.rider_jobs j join public.fleet_riders r on r.id = j.rider_id
             where j.customer_order_id = p_order_id and r.user_id = auth.uid() and r.is_active and j.status = 'picked'
          ) else false end
        $body$
      $fn$;
    end if;
    execute replace(v_def, v_old, v_new);
  end loop;
end;
$$;

create function private.fleet_entity(p_entity text) returns jsonb language sql immutable set search_path = '' as $$
  select case p_entity
    when 'rider' then '{"table":"fleet_riders","desk":"delivery","create":true,"need":["name","phone"],
      "cols":["name","phone","vehicle","plate","area_id","pay_paisa","note","is_active"]}'::jsonb
  end
$$;
create or replace function private.admin_entity(p_entity text) returns jsonb language sql immutable set search_path = '' as $$
  select coalesce(private.fleet_entity(p_entity), private.care_entity(p_entity), private.crm_entity(p_entity), private.admin_entity_base(p_entity))
$$;

-- ---------------------------------------------------------------------------------------------
-- 4. Who gets an order
-- ---------------------------------------------------------------------------------------------
create function private.rider_cash(p_rider uuid) returns bigint language sql stable security definer set search_path = '' as $$
  select coalesce(sum(l.amount_paisa), 0)::bigint from public.rider_ledger l
   where l.rider_id = p_rider and l.deleted_at is null and l.kind in ('took', 'handed', 'cash_fix')
$$;
create function private.rider_pay(p_rider uuid) returns bigint language sql stable security definer set search_path = '' as $$
  select coalesce(sum(l.amount_paisa), 0)::bigint from public.rider_ledger l
   where l.rider_id = p_rider and l.deleted_at is null and l.kind in ('earned', 'paid', 'pay_fix')
$$;

-- Cash still to be taken on orders the rider has now counts too: it will be in the same pocket.
create function private.rider_load(p_rider uuid) returns table (jobs integer, cash_paisa bigint) language sql stable security definer set search_path = '' as $$
  select count(*)::integer, coalesce(sum(o.total_paisa) filter (where o.payment_method = 'cod'), 0)::bigint
    from public.rider_jobs j join public.customer_orders o on o.id = j.customer_order_id
   where j.rider_id = p_rider and j.status in ('given', 'going', 'picked')
$$;

create function private.nearest_rider(p_job public.rider_jobs) returns uuid language sql stable security definer set search_path = '' as $$
  select r.id
    from public.fleet_riders r
    join public.shops s on s.id = (p_job).shop_id
    join public.customer_orders o on o.id = (p_job).customer_order_id
   cross join lateral private.rider_load(r.id) l
   cross join (select private.setting('riders') as rule) q
   where r.is_active and r.on_duty and r.user_id is not null and not private.is_blocked(r.user_id)
     and not r.id = any ((p_job).refused)
     -- Nobody is sent by a place that is half an hour old.
     and r.seen_at > now() - interval '30 minutes' and r.location is not null and s.location is not null
     and l.jobs < (q.rule ->> 'jobs')::integer
     and extensions.st_dwithin(r.location, s.location, (q.rule ->> 'reach_m')::integer)
     and (o.payment_method <> 'cod'
          or private.rider_cash(r.id) + l.cash_paisa + o.total_paisa <= (q.rule ->> 'cash_limit_paisa')::bigint)
   order by l.jobs, extensions.st_distance(r.location, s.location) limit 1
$$;

create function private.tell_desks(p_title text, p_body text, p_data jsonb, p_link text) returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_count integer;
begin
  insert into public.notifications (user_id, kind, title, body, data, link)
  select u.id, 'delivery', p_title, p_body, p_data, p_link
    from (select d.id from private.desk_people('delivery') d(id) union select o.id from private.desk_people('orders') o(id)) u;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

create function private.give_job(p_job uuid, p_rider uuid, p_by uuid) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_job public.rider_jobs%rowtype;
begin
  update public.rider_jobs set rider_id = p_rider, status = 'given', given_at = now(), given_by = p_by, going_at = null, picked_at = null,
         told_at = null, problem = null, problem_at = null
   where id = p_job returning * into v_job;
  perform private.notify(
    (select r.user_id from public.fleet_riders r where r.id = p_rider), 'delivery', 'New delivery', o.shop_name,
    jsonb_build_object('event', 'rider.job', 'order_number', o.order_number, 'shop_name', o.shop_name), '/rider'
  ) from public.customer_orders o where o.id = v_job.customer_order_id;
end;
$$;

-- Every minute, and whenever an order starts to wait: no answer in time means the next rider.
create function private.send_riders() returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_rule jsonb := private.setting('riders');
  v_auto boolean := v_rule ->> 'assign' = 'auto';
  v_job public.rider_jobs%rowtype;
  v_rider uuid;
  v_count integer := 0;
begin
  if not (v_rule ->> 'on')::boolean then
    return 0;
  end if;
  for v_job in
    select j.* from public.rider_jobs j
     where j.status = 'wanted' or (j.status = 'given' and j.given_by is null and j.given_at < now() - make_interval(mins => (v_rule ->> 'accept_minutes')::integer))
     order by j.asked_at limit 100 for update of j skip locked
  loop
    if v_job.status = 'given' then
      perform private.notify((select r.user_id from public.fleet_riders r where r.id = v_job.rider_id), 'delivery', 'The delivery went to somebody else', null,
                             jsonb_build_object('event', 'rider.gone'), '/rider');
      update public.rider_jobs set status = 'wanted', refused = refused || v_job.rider_id, rider_id = null, given_at = null
       where id = v_job.id returning * into v_job;
    end if;
    v_rider := case when v_auto then private.nearest_rider(v_job) end;
    if v_rider is not null then
      perform private.give_job(v_job.id, v_rider, null);
      v_count := v_count + 1;
    elsif v_job.told_at is null then
      perform private.tell_desks('An order needs a rider', o.shop_name,
        jsonb_build_object('event', 'rider.needed', 'customer_order_id', o.id, 'order_number', o.order_number, 'shop_name', o.shop_name), '/admin/riders')
        from public.customer_orders o where o.id = v_job.customer_order_id;
      update public.rider_jobs set told_at = now() where id = v_job.id;
    end if;
  end loop;
  -- Somebody who went home without saying so.
  update public.fleet_riders r set on_duty = false
   where r.on_duty and coalesce(r.seen_at, r.duty_since) < now() - interval '3 hours'
     and not exists (select 1 from public.rider_jobs j where j.rider_id = r.id and j.status in ('given', 'going', 'picked'));
  return v_count;
end;
$$;
select cron.schedule('tezdukan-riders', '* * * * *', 'select private.send_riders()');

create function private.want_rider(p_order public.customer_orders) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  insert into public.rider_jobs as j (customer_order_id, shop_id) values ((p_order).id, (p_order).shop_id)
  on conflict (customer_order_id) do update set status = 'wanted', rider_id = null, asked_at = now(), given_at = null, given_by = null, told_at = null,
     going_at = null, picked_at = null, done_at = null, problem = null, problem_at = null
   where j.status = 'cancelled'
  returning j.id into v_id;
  return v_id;
end;
$$;

-- The order moved: by the rider, the dukan, the team or the customer. The job follows.
create function private.tg_rider_job() returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_job public.rider_jobs%rowtype;
  v_rule jsonb;
  v_pay integer;
  v_cash bigint;
  v_due bigint;
begin
  if new.status = old.status then
    return null;
  end if;
  if new.status = 'accepted' then
    v_rule := private.setting('riders');
    if (v_rule ->> 'on')::boolean and v_rule ->> 'which' = 'all' and new.fulfilment = 'delivery' then
      if private.want_rider(new) is not null then
        perform private.send_riders();
      end if;
    end if;
    return null;
  end if;
  select * into v_job from public.rider_jobs where customer_order_id = new.id and status in ('wanted', 'given', 'going', 'picked') for update;
  if v_job.id is null then
    return null;
  end if;

  if new.status = 'out_for_delivery' and v_job.status in ('going', 'picked') then
    update public.rider_jobs set status = 'picked', picked_at = coalesce(picked_at, now()) where id = v_job.id;
  elsif new.status = 'delivered' and v_job.status = 'picked' then
    v_rule := private.setting('riders');
    select coalesce(r.pay_paisa, (v_rule ->> 'pay_paisa')::integer) into v_pay from public.fleet_riders r where r.id = v_job.rider_id;
    v_cash := case when new.payment_method = 'cod' then new.total_paisa else 0 end;
    update public.rider_jobs set status = 'delivered', done_at = now(), pay_paisa = v_pay, cash_paisa = v_cash where id = v_job.id;
    if v_cash > 0 then
      insert into public.rider_ledger (rider_id, kind, amount_paisa, job_id) values (v_job.rider_id, 'took', v_cash, v_job.id) on conflict do nothing;
    end if;
    if v_pay > 0 then
      insert into public.rider_ledger (rider_id, kind, amount_paisa, job_id) values (v_job.rider_id, 'earned', v_pay, v_job.id) on conflict do nothing;
    end if;
    -- The dukan gets its goods' money; the delivery fee is for whoever delivers, and that was us.
    v_due := new.delivery_fee_paisa - v_cash;
    if v_due <> 0 then
      insert into public.shop_dues (shop_id, kind, amount_paisa, customer_order_id, note)
      values (new.shop_id, 'rider', v_due, new.id,
              (select r.name from public.fleet_riders r where r.id = v_job.rider_id))
      on conflict do nothing;
    end if;
  elsif new.status in ('out_for_delivery', 'delivered', 'cancelled', 'rejected') then
    -- The dukan took it itself, or there is nothing to take any more.
    update public.rider_jobs set status = 'cancelled', done_at = now() where id = v_job.id;
    if v_job.rider_id is not null then
      perform private.notify(
        (select r.user_id from public.fleet_riders r where r.id = v_job.rider_id), 'delivery',
        format('Order %s is off', new.order_number),
        case when v_job.status = 'picked' then 'Take the goods back to ' || new.shop_name end,
        jsonb_build_object('event', case when v_job.status = 'picked' then 'rider.take_back' else 'rider.off' end,
                           'order_number', new.order_number, 'shop_name', new.shop_name), '/rider');
    end if;
  end if;
  return null;
end;
$$;
create trigger rider_job after update of status on public.customer_orders for each row execute function private.tg_rider_job();

-- ---------------------------------------------------------------------------------------------
-- 5. The dukan and the customer
-- ---------------------------------------------------------------------------------------------
create function public.ask_rider(p_order_id uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_order public.customer_orders%rowtype;
begin
  perform private.require_user();
  select * into v_order from public.customer_orders where id = p_order_id and deleted_at is null;
  if v_order.id is null or not private.has_shop_permission(v_order.shop_id, 'customer_orders') then
    raise exception 'order_not_found' using errcode = 'P0002';
  end if;
  if not (private.setting('riders') ->> 'on')::boolean or v_order.fulfilment <> 'delivery' then
    raise exception 'riders_off' using errcode = '55000';
  end if;
  if v_order.status not in ('accepted', 'packed') then
    raise exception 'invalid_transition' using errcode = '55000';
  end if;
  if private.want_rider(v_order) is not null then
    perform private.send_riders();
  end if;
  return public.order_rider(p_order_id);
end;
$$;

create function public.unask_rider(p_order_id uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_job public.rider_jobs%rowtype;
begin
  perform private.require_user();
  select * into v_job from public.rider_jobs where customer_order_id = p_order_id for update;
  if v_job.id is null or not private.has_shop_permission(v_job.shop_id, 'customer_orders') then
    raise exception 'order_not_found' using errcode = 'P0002';
  end if;
  if v_job.status not in ('wanted', 'given', 'going') then
    raise exception 'rider_has_it' using errcode = '55000';
  end if;
  update public.rider_jobs set status = 'cancelled', done_at = now() where id = v_job.id;
  if v_job.rider_id is not null then
    perform private.notify((select r.user_id from public.fleet_riders r where r.id = v_job.rider_id), 'delivery',
      format('Order %s is off', o.order_number), o.shop_name,
      jsonb_build_object('event', 'rider.off', 'order_number', o.order_number, 'shop_name', o.shop_name), '/rider')
      from public.customer_orders o where o.id = p_order_id;
  end if;
  return public.order_rider(p_order_id);
end;
$$;

-- Who brings it, and where they are. The customer hears of a rider who said yes, and sees the place
-- only while the goods are on the road to them.
create function public.order_rider(p_order_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_order public.customer_orders%rowtype;
  v_job public.rider_jobs%rowtype;
  v_dukan boolean;
  v_rider public.fleet_riders%rowtype;
  v_shows boolean;
  v_place boolean;
begin
  perform private.require_user();
  select * into v_order from public.customer_orders where id = p_order_id and deleted_at is null;
  v_dukan := v_order.id is not null and (private.has_shop_permission(v_order.shop_id, 'customer_orders') or private.has_desk('orders', 'delivery', 'support'));
  if v_order.id is null or not (v_dukan or v_order.customer_id = auth.uid()) then
    raise exception 'order_not_found' using errcode = 'P0002';
  end if;
  select * into v_job from public.rider_jobs where customer_order_id = p_order_id and status <> 'cancelled';
  select * into v_rider from public.fleet_riders where id = v_job.rider_id;
  v_shows := v_rider.id is not null and (v_dukan or v_job.status in ('going', 'picked', 'delivered'));
  v_place := v_shows and v_rider.lat is not null and (v_job.status = 'picked' or (v_dukan and v_job.status = 'going'));
  return jsonb_build_object(
    'on', (private.setting('riders') ->> 'on')::boolean and v_order.fulfilment = 'delivery',
    'can_ask', v_dukan and v_order.status in ('accepted', 'packed') and v_job.id is null,
    'can_unask', v_dukan and v_job.status in ('wanted', 'given', 'going'),
    'status', case when v_dukan or v_job.status in ('going', 'picked', 'delivered') then v_job.status end,
    'asked_at', v_job.asked_at,
    'problem', case when private.has_desk('orders', 'delivery', 'support') then v_job.problem end,
    'rider', case when v_shows then jsonb_build_object(
      'id', case when private.has_desk('orders', 'delivery', 'support') then v_rider.id end,
      'name', v_rider.name, 'vehicle', v_rider.vehicle, 'plate', v_rider.plate,
      -- Afterwards the number is nobody's business any more.
      'phone', case when v_job.status <> 'delivered' then v_rider.phone end) end,
    'spot', case when v_place then jsonb_build_object('lat', v_rider.lat, 'lng', v_rider.lng, 'at', v_rider.seen_at) end,
    'shop', (select jsonb_build_object('lat', s.lat, 'lng', s.lng) from public.shops s where s.id = v_order.shop_id),
    'door', jsonb_build_object('lat', (v_order.delivery_address ->> 'lat')::numeric, 'lng', (v_order.delivery_address ->> 'lng')::numeric)
  );
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 6. The rider's phone
-- ---------------------------------------------------------------------------------------------
create function private.require_rider() returns public.fleet_riders language plpgsql stable security definer set search_path = '' as $$
declare
  v_rider public.fleet_riders%rowtype;
begin
  perform private.require_user();
  select * into v_rider from public.fleet_riders where user_id = auth.uid();
  if v_rider.id is null or not v_rider.is_active then
    raise exception 'not_a_rider' using errcode = '42501';
  end if;
  return v_rider;
end;
$$;

create function public.rider_home() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_rider public.fleet_riders%rowtype;
begin
  perform private.require_user();
  select * into v_rider from public.fleet_riders where user_id = auth.uid();
  if v_rider.id is null then
    return null;
  end if;
  return jsonb_build_object(
    'name', v_rider.name, 'is_active', v_rider.is_active, 'on_duty', v_rider.on_duty, 'duty_since', v_rider.duty_since,
    'cash_paisa', private.rider_cash(v_rider.id), 'pay_paisa', private.rider_pay(v_rider.id),
    'cash_limit_paisa', (private.setting('riders') ->> 'cash_limit_paisa')::bigint,
    'accept_minutes', (private.setting('riders') ->> 'accept_minutes')::integer,
    'jobs', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', j.id, 'status', j.status, 'given_at', j.given_at, 'by_team', j.given_by is not null, 'number', o.order_number,
               'items', o.items_count, 'packed', o.status in ('packed', 'out_for_delivery'),
               'cash_paisa', case when o.payment_method = 'cod' then o.total_paisa else 0 end,
               'pay_paisa', coalesce(v_rider.pay_paisa, (private.setting('riders') ->> 'pay_paisa')::integer),
               'away_m', round(extensions.st_distance(v_rider.location, s.location)),
               'trip_m', round(extensions.st_distance(s.location, private.make_point((o.delivery_address ->> 'lat')::numeric, (o.delivery_address ->> 'lng')::numeric))),
               'problem', j.problem,
               'shop', jsonb_build_object('name', o.shop_name, 'phone', s.phone, 'text', s.address_line, 'lat', s.lat, 'lng', s.lng, 'area', a.name, 'area_ur', a.name_ur),
               -- Whose door it is, once the rider has said yes.
               'to', case when j.status in ('going', 'picked') then jsonb_build_object(
                 'name', o.customer_name, 'phone', o.customer_phone, 'text', o.delivery_address ->> 'text', 'notes', o.notes,
                 'lat', (o.delivery_address ->> 'lat')::numeric, 'lng', (o.delivery_address ->> 'lng')::numeric) end
             ) order by j.status desc, j.given_at)
        from public.rider_jobs j
        join public.customer_orders o on o.id = j.customer_order_id
        join public.shops s on s.id = j.shop_id
        left join public.service_areas a on a.id = s.area_id
       where j.rider_id = v_rider.id and j.status in ('given', 'going', 'picked')), '[]'::jsonb),
    'today', (
      select jsonb_build_object('done', count(*), 'pay_paisa', coalesce(sum(j.pay_paisa), 0), 'cash_paisa', coalesce(sum(j.cash_paisa), 0))
        from public.rider_jobs j where j.rider_id = v_rider.id and j.status = 'delivered' and j.done_at >= private.day_start(private.pkt_today())),
    'done', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.at desc) from (
        select j.id, o.order_number as number, o.shop_name as shop, j.done_at as at, j.pay_paisa, j.cash_paisa
          from public.rider_jobs j join public.customer_orders o on o.id = j.customer_order_id
         where j.rider_id = v_rider.id and j.status = 'delivered' order by j.done_at desc limit 30) x), '[]'::jsonb),
    'entries', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.at desc) from (
        select l.id, l.kind, l.amount_paisa, l.note, l.created_at as at from public.rider_ledger l
         where l.rider_id = v_rider.id and l.deleted_at is null and l.kind not in ('took', 'earned') order by l.created_at desc limit 20) x), '[]'::jsonb)
  );
end;
$$;

create function private.valid_place(p_lat numeric, p_lng numeric) returns boolean language sql immutable set search_path = '' as $$
  select coalesce(p_lat between 20 and 40 and p_lng between 55 and 80, false)
$$;

create function public.rider_duty(p_on boolean, p_lat numeric default null, p_lng numeric default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_rider public.fleet_riders%rowtype := private.require_rider();
  v_here boolean := private.valid_place(p_lat, p_lng);
begin
  if not coalesce(p_on, false) and exists (select 1 from public.rider_jobs j where j.rider_id = v_rider.id and j.status in ('going', 'picked')) then
    raise exception 'rider_busy' using errcode = '55000';
  end if;
  update public.fleet_riders set on_duty = coalesce(p_on, false),
         duty_since = case when on_duty then duty_since else now() end, seen_at = now(),
         lat = case when v_here then p_lat else lat end, lng = case when v_here then p_lng else lng end
   where id = v_rider.id;
  if not coalesce(p_on, false) then
    update public.rider_jobs set status = 'wanted', refused = refused || v_rider.id, rider_id = null, given_at = null, given_by = null
     where rider_id = v_rider.id and status = 'given';
  end if;
  perform private.send_riders();
  return public.rider_home();
end;
$$;

create function public.rider_spot(p_lat numeric, p_lng numeric) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_rider public.fleet_riders%rowtype := private.require_rider();
begin
  if v_rider.on_duty and private.valid_place(p_lat, p_lng) then
    update public.fleet_riders set lat = p_lat, lng = p_lng, seen_at = now() where id = v_rider.id;
  end if;
end;
$$;

create function public.rider_step(p_job_id uuid, p_step text, p_reason text default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_rider public.fleet_riders%rowtype := private.require_rider();
  v_job public.rider_jobs%rowtype;
  v_order public.customer_orders%rowtype;
  v_reason text := nullif(left(btrim(coalesce(p_reason, '')), 200), '');
begin
  select * into v_job from public.rider_jobs where id = p_job_id and rider_id = v_rider.id for update;
  if v_job.id is null then
    raise exception 'job_gone' using errcode = 'P0002';
  end if;
  select * into v_order from public.customer_orders where id = v_job.customer_order_id;

  if p_step = 'accept' and v_job.status = 'given' then
    update public.rider_jobs set status = 'going', going_at = now() where id = v_job.id;
    perform private.notify_shop(v_order.shop_id, array['customer_orders'], 'delivery', v_rider.name || ' is coming for order ' || v_order.order_number, null,
      jsonb_build_object('event', 'rider.coming', 'customer_order_id', v_order.id, 'order_number', v_order.order_number, 'name', v_rider.name),
      '/dukan/customer-orders/' || v_order.id);
  elsif p_step = 'refuse' and v_job.status in ('given', 'going') then
    if v_job.status = 'going' and v_reason is null then
      raise exception 'reason_required' using errcode = '22023';
    end if;
    update public.rider_jobs set status = 'wanted', refused = refused || v_rider.id, rider_id = null, given_at = null, given_by = null, going_at = null, told_at = null
     where id = v_job.id;
    if v_job.status = 'going' or v_job.given_by is not null then
      perform private.tell_desks(v_rider.name || ' gave back order ' || v_order.order_number, v_reason,
        jsonb_build_object('event', 'rider.gave_back', 'customer_order_id', v_order.id, 'order_number', v_order.order_number, 'name', v_rider.name, 'reason', v_reason),
        '/admin/riders');
    end if;
    perform private.send_riders();
  elsif p_step = 'pick' and v_job.status = 'going' then
    if v_order.status not in ('accepted', 'packed') then
      raise exception 'invalid_transition' using errcode = '55000';
    end if;
    update public.rider_jobs set status = 'picked', picked_at = now() where id = v_job.id;
    perform set_config('tezdukan.as_rider', 'on', true);
    perform public.update_customer_order_status(v_order.id, 'out_for_delivery');
    perform set_config('tezdukan.as_rider', '', true);
  elsif p_step = 'deliver' and v_job.status = 'picked' then
    perform set_config('tezdukan.as_rider', 'on', true);
    perform public.update_customer_order_status(v_order.id, 'delivered');
    perform set_config('tezdukan.as_rider', '', true);
    perform private.notify_shop(v_order.shop_id, array['customer_orders'], 'delivery', format('Order %s was delivered', v_order.order_number), v_rider.name,
      jsonb_build_object('event', 'rider.delivered', 'customer_order_id', v_order.id, 'order_number', v_order.order_number, 'name', v_rider.name),
      '/dukan/customer-orders/' || v_order.id);
  elsif p_step = 'problem' and v_job.status in ('going', 'picked') then
    if v_reason is null then
      raise exception 'reason_required' using errcode = '22023';
    end if;
    update public.rider_jobs set problem = v_reason, problem_at = now() where id = v_job.id;
    perform private.tell_desks(format('Order %s: %s', v_order.order_number, v_reason), v_rider.name,
      jsonb_build_object('event', 'rider.problem', 'customer_order_id', v_order.id, 'order_number', v_order.order_number, 'name', v_rider.name, 'reason', v_reason),
      '/admin/riders');
  else
    raise exception 'invalid_transition' using errcode = '55000';
  end if;
  return public.rider_home();
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 7. The control panel
-- ---------------------------------------------------------------------------------------------
create function private.rider_json(r public.fleet_riders) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', (r).id, 'user_id', (r).user_id, 'name', (r).name, 'phone', (r).phone, 'vehicle', (r).vehicle, 'plate', (r).plate, 'area_id', (r).area_id,
    'area', (select a.name from public.service_areas a where a.id = (r).area_id), 'pay_paisa', (r).pay_paisa, 'note', (r).note,
    'is_active', (r).is_active, 'on_duty', (r).on_duty, 'duty_since', (r).duty_since, 'lat', (r).lat, 'lng', (r).lng, 'seen_at', (r).seen_at,
    'jobs', (select l.jobs from private.rider_load((r).id) l),
    'cash_paisa', private.rider_cash((r).id), 'owed_paisa', private.rider_pay((r).id),
    'month', (
      select jsonb_build_object(
               'done', count(*) filter (where j.status = 'delivered'),
               'minutes', round((avg(extract(epoch from j.done_at - j.given_at) / 60) filter (where j.status = 'delivered'))::numeric))
        from public.rider_jobs j where j.rider_id = (r).id and j.created_at > now() - interval '30 days'),
    'refused', (select count(*) from public.rider_jobs j where (r).id = any (j.refused) and j.created_at > now() - interval '30 days'))
$$;

create function private.job_json(j public.rider_jobs) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'order_id', o.id, 'number', o.order_number, 'status', (j).status, 'order_status', o.status, 'total_paisa', o.total_paisa, 'cod', o.payment_method = 'cod',
    'asked_at', (j).asked_at, 'given_at', (j).given_at, 'going_at', (j).going_at, 'picked_at', (j).picked_at, 'done_at', (j).done_at,
    'problem', (j).problem, 'refused', cardinality((j).refused), 'pay_paisa', (j).pay_paisa, 'cash_paisa', (j).cash_paisa,
    'rider', (select jsonb_build_object('id', r.id, 'name', r.name, 'phone', r.phone) from public.fleet_riders r where r.id = (j).rider_id),
    'shop', jsonb_build_object('id', s.id, 'name', s.name, 'phone', s.phone, 'lat', s.lat, 'lng', s.lng, 'area', a.name),
    'to', jsonb_build_object('name', o.customer_name, 'text', o.delivery_address ->> 'text',
                             'lat', (o.delivery_address ->> 'lat')::numeric, 'lng', (o.delivery_address ->> 'lng')::numeric))
    from public.customer_orders o
    join public.shops s on s.id = o.shop_id
    left join public.service_areas a on a.id = s.area_id
   where o.id = (j).customer_order_id
$$;

create function public.admin_riders() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_desk('delivery', 'orders', 'money');
  return jsonb_build_object(
    'on', (private.setting('riders') ->> 'on')::boolean, 'assign', private.setting('riders') ->> 'assign',
    'cash_limit_paisa', (private.setting('riders') ->> 'cash_limit_paisa')::bigint,
    'today', (select count(*) from public.rider_jobs j where j.status = 'delivered' and j.done_at >= private.day_start(private.pkt_today())),
    'jobs', coalesce((select jsonb_agg(private.job_json(j) order by j.status, j.asked_at)
                        from (select * from public.rider_jobs x where x.status in ('wanted', 'given', 'going', 'picked') order by x.asked_at limit 200) j), '[]'::jsonb),
    'riders', coalesce((select jsonb_agg(private.rider_json(r) order by r.is_active desc, r.on_duty desc, r.name) from public.fleet_riders r), '[]'::jsonb)
  );
end;
$$;

create function public.admin_rider(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_rider public.fleet_riders%rowtype;
begin
  perform private.require_desk('delivery', 'orders', 'money');
  select * into v_rider from public.fleet_riders where id = p_id;
  if v_rider.id is null then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  return private.rider_json(v_rider) || jsonb_build_object(
    'list', coalesce((select jsonb_agg(private.job_json(j) order by j.asked_at desc)
                        from (select * from public.rider_jobs x where x.rider_id = p_id order by x.asked_at desc limit 50) j), '[]'::jsonb),
    'entries', coalesce((
      select jsonb_agg(jsonb_build_object('id', l.id, 'kind', l.kind, 'amount_paisa', l.amount_paisa, 'note', l.note, 'on', l.happened_on, 'at', l.created_at,
                                          'number', o.order_number, 'by', private.actor_name(l.created_by), 'voided', l.deleted_at is not null) order by l.created_at desc)
        from (select * from public.rider_ledger y where y.rider_id = p_id order by y.created_at desc limit 100) l
        left join public.rider_jobs j on j.id = l.job_id left join public.customer_orders o on o.id = j.customer_order_id), '[]'::jsonb));
end;
$$;

-- Everybody who could take this order, nearest first.
create function public.admin_free_riders(p_order_id uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_desk('delivery', 'orders');
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'phone', r.phone, 'on_duty', r.on_duty, 'jobs', l.jobs, 'signed_up', r.user_id is not null,
                                        'cash_paisa', private.rider_cash(r.id), 'away_m', round(extensions.st_distance(r.location, s.location)),
                                        'refused', exists (select 1 from public.rider_jobs j where j.customer_order_id = o.id and r.id = any (j.refused)))
                     order by r.on_duty desc, l.jobs, extensions.st_distance(r.location, s.location) nulls last, r.name)
      from public.customer_orders o join public.shops s on s.id = o.shop_id
     cross join public.fleet_riders r cross join lateral private.rider_load(r.id) l
     where o.id = p_order_id and r.is_active), '[]'::jsonb);
end;
$$;

-- No rider: the order goes back to the dukan.
create function public.admin_give_order(p_order_id uuid, p_rider_id uuid default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_order public.customer_orders%rowtype;
  v_job public.rider_jobs%rowtype;
  v_rider public.fleet_riders%rowtype;
  v_old uuid;
begin
  perform private.require_desk('delivery', 'orders');
  select * into v_order from public.customer_orders where id = p_order_id and deleted_at is null for update;
  if v_order.id is null then
    raise exception 'order_not_found' using errcode = 'P0002';
  end if;
  select * into v_job from public.rider_jobs where customer_order_id = p_order_id for update;
  if v_job.status = 'picked' then
    raise exception 'rider_has_it' using errcode = '55000';
  end if;
  if p_rider_id is null and (v_job.id is null or v_job.status not in ('wanted', 'given', 'going')) then
    raise exception 'job_gone' using errcode = 'P0002';
  end if;
  if p_rider_id is not null then
    if v_order.status not in ('accepted', 'packed') or v_order.fulfilment <> 'delivery' then
      raise exception 'invalid_transition' using errcode = '55000';
    end if;
    select * into v_rider from public.fleet_riders where id = p_rider_id;
    if v_rider.id is null or not v_rider.is_active or v_rider.user_id is null or private.is_blocked(v_rider.user_id) then
      raise exception 'rider_not_ready' using errcode = '55000';
    end if;
  end if;
  v_old := case when v_job.status in ('given', 'going') then v_job.rider_id end;
  if v_old = p_rider_id then
    return jsonb_build_object('id', p_order_id);
  end if;
  if v_old is not null then
    perform private.notify((select r.user_id from public.fleet_riders r where r.id = v_old), 'delivery', format('Order %s is off', v_order.order_number), v_order.shop_name,
      jsonb_build_object('event', 'rider.off', 'order_number', v_order.order_number, 'shop_name', v_order.shop_name), '/rider');
  end if;
  if p_rider_id is null then
    update public.rider_jobs set status = 'cancelled', done_at = now() where id = v_job.id;
    perform private.notify_shop(v_order.shop_id, array['customer_orders'], 'delivery', format('No rider for order %s', v_order.order_number), 'Please deliver it yourself.',
      jsonb_build_object('event', 'rider.none', 'customer_order_id', v_order.id, 'order_number', v_order.order_number), '/dukan/customer-orders/' || v_order.id);
  else
    if v_job.id is null then
      insert into public.rider_jobs (customer_order_id, shop_id) values (v_order.id, v_order.shop_id) returning * into v_job;
    end if;
    perform private.give_job(v_job.id, p_rider_id, auth.uid());
  end if;
  perform private.audit('rider.' || case when p_rider_id is null then 'taken_off' else 'given' end, 'customer_order', v_order.id, null, v_order.shop_id, null,
    jsonb_strip_nulls(jsonb_build_object('rider', v_rider.name)), jsonb_build_object('desk', 'delivery', 'name', v_order.order_number));
  return jsonb_build_object('id', p_order_id);
end;
$$;

create function public.admin_rider_money(p_rider_id uuid, p_kind text, p_amount_paisa bigint, p_note text default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_rider public.fleet_riders%rowtype;
  v_note text := nullif(left(btrim(coalesce(p_note, '')), 300), '');
  v_amount bigint;
begin
  perform private.require_desk('money', 'delivery');
  perform private.require_fresh();
  select * into v_rider from public.fleet_riders where id = p_rider_id for update;
  if v_rider.id is null then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if coalesce(p_kind, '') not in ('handed', 'paid', 'cash_fix', 'pay_fix') then
    raise exception 'invalid_input' using errcode = '22023', detail = 'kind';
  end if;
  if coalesce(abs(p_amount_paisa), 0) not between 100 and 1000000000 or (p_kind in ('handed', 'paid') and p_amount_paisa < 0) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'amount_paisa';
  end if;
  -- More than there is on the account is a slip of the finger.
  if (p_kind = 'handed' and p_amount_paisa > private.rider_cash(p_rider_id)) or (p_kind = 'paid' and p_amount_paisa > private.rider_pay(p_rider_id)) then
    raise exception 'too_much' using errcode = '22023', detail = 'amount_paisa';
  end if;
  if p_kind in ('cash_fix', 'pay_fix') and char_length(coalesce(v_note, '')) < 3 then
    raise exception 'reason_required' using errcode = '22023';
  end if;
  v_amount := case when p_kind in ('handed', 'paid') then -p_amount_paisa else p_amount_paisa end;
  insert into public.rider_ledger (rider_id, kind, amount_paisa, note) values (p_rider_id, p_kind, v_amount, v_note);
  perform private.audit('rider.money', 'rider', p_rider_id, null, null, null,
    jsonb_strip_nulls(jsonb_build_object('kind', p_kind, 'amount_paisa', v_amount, 'note', v_note)), jsonb_build_object('desk', 'money', 'name', v_rider.name));
  perform private.notify(v_rider.user_id, 'payment', case p_kind when 'handed' then 'Cash received' when 'paid' then 'Your pay was paid' else 'Your account was corrected' end,
    format('Rs %s', abs(v_amount) / 100), jsonb_build_object('event', 'rider.' || p_kind, 'amount_paisa', abs(v_amount)), '/rider');
  return jsonb_build_object('cash_paisa', private.rider_cash(p_rider_id), 'owed_paisa', private.rider_pay(p_rider_id));
end;
$$;

create function public.admin_void_rider_money(p_id uuid, p_reason text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_row public.rider_ledger%rowtype;
  v_reason text := nullif(left(btrim(coalesce(p_reason, '')), 200), '');
begin
  perform private.require_desk('money', 'delivery');
  perform private.require_fresh();
  if char_length(coalesce(v_reason, '')) < 3 then
    raise exception 'reason_required' using errcode = '22023';
  end if;
  select * into v_row from public.rider_ledger where id = p_id and deleted_at is null for update;
  if v_row.id is null then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  -- What an order wrote follows the order; it is corrected with a line of its own.
  if v_row.job_id is not null then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  update public.rider_ledger set deleted_at = now() where id = p_id;
  perform private.audit('rider.money_voided', 'rider', v_row.rider_id, null, null, jsonb_build_object('kind', v_row.kind, 'amount_paisa', v_row.amount_paisa),
    jsonb_build_object('reason', v_reason),
    jsonb_build_object('desk', 'money', 'name', (select r.name from public.fleet_riders r where r.id = v_row.rider_id)));
  return jsonb_build_object('cash_paisa', private.rider_cash(v_row.rider_id), 'owed_paisa', private.rider_pay(v_row.rider_id));
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 8. Who may call what
-- ---------------------------------------------------------------------------------------------
do $$
declare
  v_fn regprocedure;
begin
  for v_fn in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in (
    'ask_rider', 'unask_rider', 'order_rider', 'rider_home', 'rider_duty', 'rider_spot', 'rider_step', 'admin_riders', 'admin_rider', 'admin_free_riders',
    'admin_give_order', 'admin_rider_money', 'admin_void_rider_money') loop
    execute format('revoke all on function %s from public, anon', v_fn);
    execute format('grant execute on function %s to authenticated, service_role', v_fn);
  end loop;
  for v_fn in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname in (
    'tg_fleet_rider', 'tg_fleet_rider_told', 'acting_as_rider', 'fleet_entity', 'rider_cash', 'rider_pay', 'rider_load', 'nearest_rider', 'tell_desks',
    'give_job', 'send_riders', 'want_rider', 'tg_rider_job', 'require_rider', 'valid_place', 'rider_json', 'job_json') loop
    execute format('revoke all on function %s from public, anon, authenticated', v_fn);
  end loop;
end;
$$;

-- An open panel shows a new job at once; places are read again every few seconds.
alter publication supabase_realtime add table public.rider_jobs;
