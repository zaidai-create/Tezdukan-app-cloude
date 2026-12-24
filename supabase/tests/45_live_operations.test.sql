-- Orders while they happen: the clock of each step, reminders, telling the team, orders nobody
-- answered, dukans that close by themselves, the live board and the end of a rush hour.
begin;
\ir helpers/setup.psql
select plan(71);

select tests.make_admin('boss');
select tests.create_user('owner', '+923110005511', 'Dukan Owner');
select tests.create_user('helper', '+923110005522', 'Dukan Helper');
select tests.create_user('shopper', '+923110005533', 'Shopper One');
select tests.create_user('clerk', '+923110005544', 'Clerk Sahib');
select tests.create_user('agent', '+923110005555', 'Support Sahiba');
select tests.create_user('promoter', '+923110005566', 'Promoter Bhai');
select tests.make_area('kohsar');
select tests.make_shop('kiryana', 'owner');
select tests.make_shop('zone_mart', null, 'approved', tests.id('kohsar'));
select tests.add_shop_staff('kiryana', 'helper', 'staff', array['inventory']);
insert into public.user_roles (user_id, role, desks) values
  (tests.id('clerk'), 'support', array['orders']),
  (tests.id('agent'), 'support', array['support']),
  (tests.id('promoter'), 'support', array['growth']);
insert into public.storefront_settings (shop_id, is_live, min_order_paisa, delivery_fee_paisa, free_delivery_above_paisa, eta_minutes)
values (tests.id('kiryana'), true, 0, 3000, 100000, 25), (tests.id('zone_mart'), true, 0, 2000, 100000, 25);
-- Another person's work must not leak into this file.
update public.platform_settings set value = '{}'::jsonb;
update public.team_settings set value = '{}'::jsonb;
update public.customer_orders set deleted_at = now() where deleted_at is null;
update public.orders set deleted_at = now() where deleted_at is null;

create function tests.put_order(p_alias text, p_shop text, p_minutes integer, p_status text default 'placed', p_step_minutes integer default 0)
returns uuid language sql security definer as $$
  insert into public.customer_orders (
    order_number, shop_id, customer_id, shop_name, customer_name, customer_phone, status, created_at,
    accepted_at, packed_at, subtotal_paisa, total_paisa, delivery_address
  )
  select 'T-' || p_alias, s.id, tests.id('shopper'), s.name, 'Shopper One', '+923110005533', p_status::public.customer_order_status,
         now() - make_interval(mins => p_minutes),
         case when p_status = 'accepted' then now() - make_interval(mins => p_step_minutes) end,
         case when p_status = 'packed' then now() - make_interval(mins => p_step_minutes) end,
         50000, 50000, '{"text": "House 5, Kohsar", "lat": 25.40, "lng": 68.35}'
    from public.shops s where s.id = tests.id(p_shop)
  returning tests.remember(p_alias, id)
$$;
create function tests.told(p_user text, p_event text) returns integer language sql security definer as $$
  select count(*)::integer from public.notifications n where n.user_id = tests.id(p_user) and n.data ->> 'event' = p_event
$$;
-- What a person was told about one order; the time is the same for everything in this file.
create function tests.words(p_user text, p_event text, p_order text default null) returns jsonb language sql security definer as $$
  select n.data || jsonb_build_object('link', n.link) from public.notifications n
   where n.user_id = tests.id(p_user) and n.data ->> 'event' = p_event
     and (p_order is null or n.data ->> 'order_number' = 'T-' || p_order)
$$;
create function tests.state(p_order text) returns text language sql security definer as $$
  select concat_ws('/', o.status, o.cancel_reason, o.cancelled_by) from public.customer_orders o where o.id = tests.id(p_order)
$$;
create function tests.alert(p_order text, p_step text) returns text language sql security definer as $$
  select concat_ws('/', a.reminders, case when a.late_at is null then 'in time' else 'late' end)
    from public.order_alerts a where a.customer_order_id = tests.id(p_order) and a.step = p_step
$$;
create function tests.live(p_shop text) returns boolean language sql security definer as $$
  select ss.is_live from public.storefront_settings ss where ss.shop_id = tests.id(p_shop)
$$;
create function tests.set_speed(p_patch jsonb) returns void language sql security definer as $$
  insert into public.team_settings as s (key, value) values ('speed', p_patch)
  on conflict (key) do update set value = s.value || excluded.value
$$;
create function tests.card(p_board jsonb, p_order text) returns jsonb language sql security definer as $$
  select r from jsonb_array_elements(p_board -> 'rows') r where r ->> 'id' = tests.id(p_order)::text
$$;
grant execute on all functions in schema tests to authenticated, anon;

-- The clock ---------------------------------------------------------------------------------------
select is(private.opens_after(null, now()), now(), 'without opening hours the clock starts at once');
select is(private.opens_after('{}'::jsonb, now()), now(), 'nor with empty ones');
select is(
  private.opens_after(
    '{"mon": [{"open": "08:00", "close": "23:00"}], "tue": [{"open": "08:00", "close": "23:00"}]}'::jsonb,
    '2026-12-21 14:00+05'::timestamptz
  ), '2026-12-21 14:00+05'::timestamptz, 'an open dukan has to answer from the first minute'
);
select is(
  private.opens_after(
    '{"mon": [{"open": "08:00", "close": "23:00"}], "tue": [{"open": "09:30", "close": "23:00"}]}'::jsonb,
    '2026-12-21 23:40+05'::timestamptz
  ), '2026-12-22 09:30+05'::timestamptz, 'an order at night waits for the morning'
);
select is(
  private.opens_after('{"fri": [{"open": "10:00", "close": "12:00"}]}'::jsonb, '2026-12-21 10:00+05'::timestamptz),
  '2026-12-25 10:00+05'::timestamptz, 'or for the next open day'
);

-- Reminders ---------------------------------------------------------------------------------------
select tests.put_order('fresh', 'kiryana', 3);
select is(private.watch_orders(), '{"late": 0, "missed": 0, "reminded": 0}'::jsonb, 'three minutes are nothing');
select tests.put_order('half', 'kiryana', 6);
select is(private.watch_orders() ->> 'reminded', '1', 'half the time is over: the dukan is reminded');
select is(tests.told('owner', 'customer_order.remind'), 1, 'its owner hears it');
select is(tests.told('helper', 'customer_order.remind'), 0, 'someone there who may not touch orders does not');
select is(tests.told('clerk', 'order.late'), 0, 'and the team is left in peace');
select is(tests.alert('half', 'accept'), '1/in time', 'the reminder is written down');
select is(private.watch_orders(), '{"late": 0, "missed": 0, "reminded": 0}'::jsonb, 'a minute later nothing is said twice');
select tests.put_order('slow', 'kiryana', 12);
select is(private.watch_orders(), '{"late": 1, "missed": 0, "reminded": 1}'::jsonb, 'ten minutes are over: late');
select is(tests.alert('slow', 'accept'), '2/late', 'both reminders count as given, in one message');
select is(
  tests.words('owner', 'customer_order.remind', 'slow') - 'customer_order_id' - 'link',
  '{"event": "customer_order.remind", "order_number": "T-slow", "step": "accept", "minutes": 12}'::jsonb,
  'the dukan reads which order and how long it waits'
);
select is(tests.told('clerk', 'order.late'), 1, 'the orders desk hears it');
select is(tests.told('boss', 'order.late'), 1, 'and so does the owner of the panel');
select is(tests.told('promoter', 'order.late'), 0, 'other desks do not');
select is(tests.words('clerk', 'order.late') ->> 'link', '/admin/orders/customer/' || tests.id('slow'), 'the message opens that order');
select is(private.watch_orders(), '{"late": 0, "missed": 0, "reminded": 0}'::jsonb, 'and it is told once');

select tests.put_order('packing', 'kiryana', 60, 'accepted', 35);
select tests.put_order('road', 'zone_mart', 90, 'packed', 50);
select is(private.watch_orders(), '{"late": 2, "missed": 0, "reminded": 2}'::jsonb, 'packing and the road have their own time');
select is(tests.words('clerk', 'orders.late') ->> 'count', '2', 'two late in one minute make one message');
select is(tests.told('clerk', 'order.late'), 1, 'not one each');
select is(tests.alert('packing', 'pack') || ' ' || tests.alert('road', 'road'), '1/late 1/late', 'each with the step it is late in');
select tests.put_order('ancient', 'kiryana', 4320);
select is(private.watch_orders() ->> 'late', '0', 'an order from days ago wakes nobody');

update public.storefront_settings
   set timings = (select jsonb_object_agg(d, jsonb_build_array(jsonb_build_object(
         'open', to_char((now() at time zone 'Asia/Karachi') + interval '1 hour', 'HH24:MI'),
         'close', to_char((now() at time zone 'Asia/Karachi') + interval '2 hours', 'HH24:MI'))))
                    from unnest(array['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']) d)
 where shop_id = tests.id('zone_mart');
select tests.put_order('night', 'zone_mart', 30);
select is(private.watch_orders() ->> 'late', '0', 'an order placed while the dukan sleeps is not late');
select is((select private.is_unanswered(o) from public.customer_orders o where o.id = tests.id('night')), false, 'nor does the panel call it late');
update public.storefront_settings set timings = '{}' where shop_id = tests.id('zone_mart');

select tests.set_speed('{"remind_dukan": false, "tell_team": false}');
select tests.put_order('quiet', 'kiryana', 14);
select is(private.watch_orders() ->> 'reminded', '0', 'reminders can be switched off');
select is(tests.told('clerk', 'orders.late') + tests.told('clerk', 'order.late'), 2, 'and so can the messages to the team');
select is(tests.alert('quiet', 'accept'), '0/late', 'the panel still knows it was late');
select tests.set_speed('{"remind_dukan": true, "tell_team": true}');

-- The live board ------------------------------------------------------------------------------------
select tests.authenticate_as('promoter');
select throws_ok($$ select public.admin_live() $$, '42501', 'not_allowed', 'the growth desk has no business on the live board');
select tests.authenticate_as('owner');
select throws_ok($$ select public.admin_live() $$, '42501', 'not_allowed', 'nor has a dukandar');
select is((select count(*) from public.order_alerts), 0::bigint, 'who cannot read the alerts either');
select tests.authenticate_as('agent');
select isnt((select count(*) from public.order_alerts), 0::bigint, 'support can');
select is(
  public.admin_live() -> 'counts', '{"placed": 6, "accepted": 1, "packed": 1, "out_for_delivery": 0, "late": 6}'::jsonb,
  'the board counts what is on the way and what is late'
);
select is(public.admin_live() -> 'rows' -> 0 ->> 'id', tests.id('ancient')::text, 'the longest over its time comes first');
select is(
  tests.card(public.admin_live(), 'packing') ->> 'step' || ' ' || (tests.card(public.admin_live(), 'packing') ->> 'reminders'),
  'pack 1', 'a card says its step and the reminders'
);
select is(tests.card(public.admin_live(), 'slow') -> 'to' ->> 'lat', '25.40', 'and where it goes');
select is(tests.card(public.admin_live(), 'slow') ->> 'is_first', 'true', 'a first order is marked');
select is(jsonb_array_length(public.admin_live(tests.id('kohsar')) -> 'rows'), 2, 'one area can be looked at alone');
select is(
  (public.admin_badges() ->> 'live')::integer, 6, 'the menu shows how many are late'
);

-- A nudge by hand -------------------------------------------------------------------------------------
select throws_ok(
  format($$ select public.admin_remind_shop('%s') $$, tests.id('slow')), '55000', 'rate_limited', 'not right after the last reminder'
);
select is(public.admin_remind_shop(tests.id('fresh')) ->> 'people', '1', 'the team can remind a dukan itself');
select is(tests.alert('fresh', 'accept'), '1/in time', 'which counts as a reminder');
select throws_ok(
  format($$ select public.admin_remind_shop('%s') $$, tests.id('night')), '55000', 'nobody_there', 'a dukan without people has to be called'
);
select tests.authenticate_as('promoter');
select throws_ok(
  format($$ select public.admin_remind_shop('%s') $$, tests.id('half')), '42501', 'not_allowed', 'only the orders and support desks may'
);
select tests.clear_authentication();
select is(
  (select l.action || ' ' || (l.metadata ->> 'name') from public.audit_logs l where l.entity_id = tests.id('fresh') and l.actor_id = tests.id('agent')),
  'order.reminded T-fresh', 'and it is in the log'
);

-- Late means the same everywhere ----------------------------------------------------------------------
select tests.authenticate_as('clerk');
select is(public.admin_order('customer', tests.id('slow')) ->> 'stage', 'late', 'the order page calls it late');
select is(public.admin_order('customer', tests.id('slow')) -> 'clock' ->> 'step', 'accept', 'and says which step');
select is(jsonb_array_length(public.admin_order('customer', tests.id('slow')) -> 'alerts'), 1, 'with its reminders');
select is(public.admin_order('customer', tests.id('fresh')) ->> 'stage', 'waiting', 'a fresh one only waits');
select is((public.admin_order_list('customer', 'late') ->> 'total')::integer, 4, 'the list agrees');
select is(public.admin_badges() -> 'orders', '4'::jsonb, 'and so does the number in the menu');
select tests.clear_authentication();
select tests.set_speed('{"accept_minutes": 60}');
select tests.authenticate_as('clerk');
select is((public.admin_order_list('customer', 'late') ->> 'total')::integer, 1, 'with more time to answer fewer are late');
select tests.clear_authentication();
select tests.set_speed('{"accept_minutes": 10}');

-- Nobody answers ----------------------------------------------------------------------------------------
select is(tests.state('slow'), 'placed', 'by itself nothing is cancelled');
select tests.set_speed('{"cancel_minutes": 20, "pause_after": 2}');
select tests.put_order('lost', 'kiryana', 25);
select is(private.watch_orders() ->> 'missed', '2', 'once the team wants it, an order without an answer ends');
select is(tests.state('lost'), 'cancelled/no_answer', 'with its reason and nobody to blame');
select is(tests.told('shopper', 'customer_order.no_answer'), 2, 'the customer hears it');
select is(tests.told('owner', 'customer_order.missed'), 1, 'and so does the dukan');
select is(tests.state('slow'), 'placed', 'one that still has time stays');
select is(tests.state('ancient'), 'placed', 'one from days ago is left to the team');
select is(tests.live('kiryana'), true, 'one missed order closes nobody');
select tests.put_order('lost2', 'kiryana', 21);
select private.watch_orders();
select is(tests.live('kiryana'), false, 'two in a row do');
select is(tests.told('owner', 'shop.closed_by_itself'), 1, 'the owner reads why');
select is(tests.told('clerk', 'shop.missed_orders'), 1, 'the team is asked to call');
select is(
  (select t.rule || ' ' || (t.data ->> 'orders') from public.crm_tasks t where t.shop_id = tests.id('kiryana')), 'dukan_missed 2',
  'and finds it among the follow-ups'
);
select tests.authenticate_as('clerk');
select is(public.admin_live() -> 'closed' -> 0 ->> 'orders', '2', 'the board shows the closed dukan');
select tests.authenticate_as('owner');
update public.storefront_settings set is_live = true where shop_id = tests.id('kiryana');
select tests.clear_authentication();
select tests.put_order('lost3', 'kiryana', 22);
select private.watch_orders();
select is(tests.live('kiryana'), true, 'switched on again, the count starts from nothing');

-- The end of a rush hour ----------------------------------------------------------------------------------
select tests.authenticate_as('boss');
select public.admin_save_setting('rush', jsonb_build_object('on', true, 'extra_fee_paisa', 2000, 'extra_minutes', 10, 'ends_at', now() + interval '1 hour'));
select tests.clear_authentication();
select private.watch_orders();
select is((private.setting('rush') ->> 'on')::boolean, true, 'a rush hour runs until its time');
update public.team_settings set value = value || jsonb_build_object('ends_at', now() - interval '1 minute') where key = 'rush';
select private.watch_orders();
select is(
  (select (private.setting('rush') ->> 'on') || '/' || ss.delivery_fee_paisa || '/' || ss.rush_fee_paisa
     from public.storefront_settings ss where ss.shop_id = tests.id('kiryana')), 'false/3000/0',
  'then it ends by itself and the dukan has its own fee again'
);
select is(
  (select count(*) from public.audit_logs l where l.metadata ->> 'key' = 'rush' and l.actor_id is null and l.created_at >= now()), 1::bigint,
  'which the log remembers'
);

select * from finish();
rollback;
