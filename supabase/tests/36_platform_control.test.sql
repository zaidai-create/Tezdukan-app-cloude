-- The switches in the control panel are obeyed by the database itself: ordering, hours,
-- maintenance, paused areas, who sets delivery charges, blocked people, and the team's desks.
begin;
\ir helpers/setup.psql
select plan(51);

select tests.make_admin('boss');
select tests.create_user('owner');
select tests.create_user('shopper');
select tests.create_user('helper');
select tests.create_user('editor');
select tests.make_area('kohsar');
update public.service_areas set center_lat = 25.395, center_lng = 68.365 where id = tests.id('kohsar');
select tests.make_shop('kiryana', 'owner');
select tests.make_shop('zone_mart', 'owner', 'approved', tests.id('kohsar'));
select tests.make_address('home', 'shopper');
grant insert, update on tests.refs to authenticated;
-- Another person's work must not leak into this file.
update public.platform_settings set value = '{}'::jsonb;
insert into public.storefront_settings (shop_id, is_live, min_order_paisa, delivery_fee_paisa, free_delivery_above_paisa, eta_minutes)
values (tests.id('kiryana'), true, 0, 2000, 100000, 25), (tests.id('zone_mart'), true, 0, 2000, 100000, 25);
insert into public.shop_inventory (shop_id, name, selling_price_paisa, qty_on_hand, is_visible_online)
values (tests.id('kiryana'), 'Testo Chai 95 g', 50000, 50, true) returning tests.remember('chai', id);

create function tests.order_one() returns text language sql as $$
  select case when public.place_customer_order(
    tests.id('kiryana'), jsonb_build_array(jsonb_build_object('inventory_id', tests.id('chai'), 'qty', 1)), tests.id('home')
  ) ->> 'id' is not null then 'placed' end
$$;
grant execute on function tests.order_one() to authenticated;

-- Reading and writing the settings themselves -------------------------------------------------
select tests.authenticate_anon();
select is((select count(*)::integer from public.platform_settings where key = 'ordering'), 1, 'a visitor can read the settings the app shows');
select is((select count(*)::integer from public.platform_settings where key = 'money'), 0, 'but not the commission');
select throws_ok(
  $$ update public.platform_settings set value = '{"customer_orders": false}' where key = 'ordering' $$,
  '42501', null, 'a visitor cannot write them'
);
select tests.authenticate_as('boss');
select throws_ok(
  $$ update public.platform_settings set value = '{"customer_orders": false}' where key = 'ordering' $$,
  '42501', null, 'not even an owner writes them directly, so every change is checked and logged'
);
select is((select count(*)::integer from public.platform_settings where key = 'money'), 1, 'an owner reads the commission');

-- Ordering ------------------------------------------------------------------------------------
select tests.authenticate_as('shopper');
select is(tests.order_one(), 'placed', 'with nothing changed, orders work as always');

select tests.clear_authentication();
update public.platform_settings set value = '{"customer_orders": false}' where key = 'ordering';
select tests.authenticate_as('shopper');
select throws_ok('select tests.order_one()', '55000', 'ordering_paused', 'no order while ordering is off');

select tests.clear_authentication();
update public.platform_settings set value = jsonb_build_object(
  'opens_at', to_char((now() at time zone 'Asia/Karachi') + interval '1 hour', 'HH24:MI'),
  'closes_at', to_char((now() at time zone 'Asia/Karachi') + interval '2 hours', 'HH24:MI')
) where key = 'ordering';
select tests.authenticate_as('shopper');
select throws_ok('select tests.order_one()', '55000', 'outside_hours', 'no order outside the order hours');

select tests.clear_authentication();
update public.platform_settings set value = '{"opens_at": "09:00", "closes_at": "02:00"}' where key = 'ordering';
select is(private.within_order_hours('2026-12-01 23:30+05'), true, 'hours may run past midnight');
select is(private.within_order_hours('2026-12-01 02:00+05'), false, 'and stop at the closing minute');
select is(private.within_order_hours('2026-12-01 09:00+05'), true, 'and open on the minute');
update public.platform_settings set value = '{}' where key = 'ordering';

update public.platform_settings set value = '{"on": true}' where key = 'maintenance';
select tests.authenticate_as('shopper');
select throws_ok('select tests.order_one()', '55000', 'maintenance', 'no order during maintenance');
select tests.clear_authentication();
update public.platform_settings set value = '{}' where key = 'maintenance';

update public.service_areas set delivery_paused = true where id = tests.id('kohsar');
select tests.authenticate_as('shopper');
select throws_ok('select tests.order_one()', '55000', 'area_paused', 'no order to an area where delivery is paused');
select tests.clear_authentication();
update public.service_areas set delivery_paused = false where id = tests.id('kohsar');

-- New dukans ------------------------------------------------------------------------------------
update public.platform_settings set value = '{"new_dukans": false}' where key = 'features';
select set_config('request.jwt.claim.sub', tests.id('owner')::text, true);
select throws_ok(
  $$ insert into public.shops (name, slug, phone, address_line, status) values ('Late Mart', 'test-late-mart', '+923119999999', 'Road', 'pending') $$,
  '55000', 'registrations_closed', 'new dukans can be turned away for a while'
);
select set_config('request.jwt.claim.sub', '', true);
update public.platform_settings set value = '{}' where key = 'features';

-- Who sets the delivery charges -------------------------------------------------------------------
create function tests.terms(p_shop text) returns text language sql security definer as $$
  select concat_ws('/', delivery_fee_paisa, coalesce(free_delivery_above_paisa::text, 'never'), min_order_paisa, eta_minutes, terms_by)
    from public.storefront_settings where shop_id = tests.id(p_shop)
$$;
grant execute on function tests.terms(text) to authenticated;

select is(tests.terms('zone_mart'), '2000/100000/0/25/dukan', 'by default a dukan sets its own charges');
update public.platform_settings set value = '{"decided_by": "platform", "fee_paisa": 5000, "free_above_paisa": 150000, "min_order_paisa": 30000, "eta_minutes": 45}' where key = 'delivery';
select private.sync_delivery_terms();
select is(tests.terms('zone_mart'), '5000/150000/30000/45/platform', 'TezDukan can set them for everyone');
update public.service_areas set delivery_fee_paisa = 7000, free_delivery_above_paisa = 0 where id = tests.id('kohsar');
select private.sync_delivery_terms();
select is(tests.terms('zone_mart'), '7000/never/30000/45/platform', 'an area can have its own fee, and 0 means never free');
select is(tests.terms('kiryana'), '5000/150000/30000/45/platform', 'a dukan elsewhere keeps the general one');
update public.service_areas c set min_order_paisa = 40000 from public.service_areas z where z.id = tests.id('kohsar') and c.id = z.parent_id;
select private.sync_delivery_terms();
select is(tests.terms('zone_mart'), '7000/never/40000/45/platform', 'what the area leaves empty comes from its city');
insert into public.shop_overrides (shop_id, delivery_fee_paisa) values (tests.id('zone_mart'), 1000);
select private.sync_delivery_terms(array[tests.id('zone_mart')]);
select is(tests.terms('zone_mart'), '1000/never/40000/45/admin', 'a deal for one dukan wins over everything');

select tests.authenticate_as('owner');
select public.update_shop_storefront(tests.id('kiryana'), true, 30, 0, 3000, 90000);
select is(tests.terms('kiryana'), '5000/150000/30000/45/platform', 'the dukandar cannot get round TezDukan''s charges');
select is(
  public.shop_storefront(tests.id('kiryana')) -> 'locked_terms', '["fee", "free_above", "min_order", "eta"]'::jsonb,
  'their screen is told which boxes are locked'
);
update public.storefront_settings set delivery_fee_paisa = 1, own_terms = '{"fee": "broken"}', terms_by = 'dukan'
 where shop_id = tests.id('kiryana');
select is(tests.terms('kiryana'), '5000/150000/30000/45/platform', 'nor through the table itself');
select tests.clear_authentication();
select is(
  (select own_terms ->> 'fee' from public.storefront_settings where shop_id = tests.id('kiryana')), '1',
  'what they asked for is remembered as a number, never as what the client wrote in own_terms'
);
update public.platform_settings set value = '{}' where key = 'delivery';
update public.storefront_settings set delivery_fee_paisa = 3000 where shop_id = tests.id('kiryana');
select private.sync_delivery_terms();
select is(tests.terms('kiryana'), '3000/90000/0/30/dukan', 'handing control back restores what the dukan asked for');

-- Paused areas and suspended dukans ----------------------------------------------------------------
update public.service_areas set delivery_paused = true, pause_reason = 'Rain' where id = tests.id('kohsar');
select private.sync_delivery_terms();
select is(
  (select concat_ws('/', is_live, wants_live, paused_reason) from public.storefront_settings where shop_id = tests.id('zone_mart')),
  'f/t/Rain', 'a paused area takes its dukans offline and says why'
);
update public.service_areas set delivery_paused = false where id = tests.id('kohsar');
select private.sync_delivery_terms();
select is((select is_live from public.storefront_settings where shop_id = tests.id('zone_mart')), true, 'and puts them back on its own');
update public.shops set status = 'suspended' where id = tests.id('zone_mart');
select is((select is_live from public.storefront_settings where shop_id = tests.id('zone_mart')), false, 'a suspended dukan is offline');
update public.shops set status = 'approved' where id = tests.id('zone_mart');
select is((select is_live from public.storefront_settings where shop_id = tests.id('zone_mart')), true, 'and back online when let in again');

select tests.authenticate_as('owner');
select is((select count(*)::integer from public.shop_overrides), 0, 'a dukandar does not see the deals the team keeps');
select tests.authenticate_as('boss');
select throws_ok(
  format($$ insert into public.shop_overrides (shop_id) values (%L) $$, tests.id('kiryana')), '42501', null,
  'deals are written through the panel only'
);

-- Blocked people -----------------------------------------------------------------------------------
select tests.clear_authentication();
insert into public.account_blocks (user_id, reason) values (tests.id('shopper'), 'Fake orders');
select tests.authenticate_as('shopper');
select throws_ok('select tests.order_one()', '42501', 'account_blocked', 'a blocked person cannot order');
select is(public.my_access() ->> 'blocked', 'Fake orders', 'and is told why');
select throws_ok(
  $$ update public.account_blocks set ended_at = now() $$, '42501', null, 'and cannot lift it themselves'
);
select tests.clear_authentication();
update public.account_blocks set ended_at = now() where user_id = tests.id('shopper');
select tests.authenticate_as('shopper');
select is(tests.order_one(), 'placed', 'once let back in, they can order');

-- The team ------------------------------------------------------------------------------------------
select tests.clear_authentication();
insert into public.user_roles (user_id, role) values (tests.id('helper'), 'support');
insert into public.user_roles (user_id, role, desks) values (tests.id('editor'), 'support', array['catalog', 'growth']);

select tests.authenticate_as('boss');
select is(public.my_access() -> 'desks' ? 'team', true, 'an owner has every desk, and the team');
select tests.authenticate_as('helper');
select is(public.my_access() -> 'desks', '["orders", "support"]'::jsonb, 'staff from before desks have orders and support');
select ok((select count(*) from public.profiles) > 1, 'and read customers to help them');
select tests.authenticate_as('editor');
select is(public.my_access() -> 'desks', '["catalog", "growth"]'::jsonb, 'an editor has what they were given');
select is((select count(*)::integer from public.profiles), 1, 'an editor does not see anyone''s phone number');
select is((select count(*)::integer from public.customer_orders), 0, 'or anyone''s orders');
select ok(exists (select 1 from public.my_role_contexts() where role = 'admin'), 'but can open the panel');
select lives_ok($$ select public.switch_active_context('admin') $$, 'and switch to it');
select throws_ok($$ select public.admin_overview() $$, '42501', 'not_allowed', 'without the sales figures');

select tests.clear_authentication();
update public.user_roles set revoked_at = now() where user_id in (tests.id('editor'), tests.id('helper'));
select tests.authenticate_as('helper');
select is(public.my_access() -> 'desks', '[]'::jsonb, 'off the team, no desk is left');
select throws_ok($$ select public.switch_active_context('admin') $$, '42501', 'context_not_allowed', 'and no panel');
select is((select count(*)::integer from public.profiles), 1, 'and no customers');

-- Banners on the shopping home: only the team's, only while on, and only for their areas.
select tests.clear_authentication();
insert into public.banners (title, image_path, placement, area_ids, is_active, starts_at) values
  ('Everywhere', 'platform/a.webp', 'customer_home', null, true, now() - interval '1 day'),
  ('Kohsar only', 'platform/b.webp', 'customer_home', array[tests.id('kohsar')], true, now() - interval '1 day'),
  ('Switched off', 'platform/c.webp', 'customer_home', null, false, now() - interval '1 day'),
  ('Tomorrow', 'platform/d.webp', 'customer_home', null, true, now() + interval '1 day'),
  ('For dukandars', 'platform/e.webp', 'dukan_home', null, true, now() - interval '1 day');
select tests.authenticate_as('shopper');
select is(
  (select array_agg(b ->> 'title' order by b ->> 'title') from jsonb_array_elements(public.home_banners(25.395, 68.365)) b),
  array['Everywhere', 'Kohsar only'], 'a shopper in the area sees both banners');
select is(
  (select array_agg(b ->> 'title') from jsonb_array_elements(public.home_banners()) b),
  array['Everywhere'], 'without a place, only the banners for everyone');
select tests.authenticate_anon();
select throws_ok($$ select public.home_banners() $$, '42501', null, 'visitors have no home to put banners on');
select tests.clear_authentication();

-- src/lib/platform/schema.test.ts reads this same text and compares it with the app's defaults.
select is(private.platform_defaults(), $json${
  "android": {"min_code": null, "latest_code": null, "latest_name": null, "download_url": null},
  "announcement": {"on": false, "link": null, "tone": "info", "ends_at": null, "text_en": null, "text_rl": null, "text_ur": null, "audiences": ["customer", "dukandar", "distributor"], "starts_at": null},
  "delivery": {"fee_paisa": 5000, "decided_by": "dukan", "eta_minutes": 45, "min_order_paisa": 30000, "free_above_paisa": 150000},
  "features": {"assistant": true, "launch_ad": true, "new_dukans": true, "google_sign_in": true, "new_distributors": true},
  "home": {"sections": [{"id": "banners", "on": true}, {"id": "categories", "on": true}, {"id": "spotlights", "on": true}, {"id": "moment", "on": true}, {"id": "buy_again", "on": true}, {"id": "deals", "on": true}, {"id": "aisles", "on": true}, {"id": "brands", "on": true}, {"id": "dukans", "on": true}, {"id": "more_aisles", "on": true}, {"id": "grow", "on": true}]},
  "maintenance": {"on": false, "back_at": null, "message_en": null, "message_rl": null, "message_ur": null},
  "money": {"commission_bps": 0},
  "ordering": {"opens_at": null, "closes_at": null, "message_en": null, "message_rl": null, "message_ur": null, "stock_orders": true, "customer_orders": true},
  "support": {"email": null, "hours": null, "phone": null, "whatsapp": null}
}$json$::jsonb, 'the built-in settings are the ones the app falls back to');

select * from finish();
rollback;
