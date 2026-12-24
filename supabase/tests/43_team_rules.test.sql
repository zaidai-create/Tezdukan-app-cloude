-- How the team works: the crm desk, settings only the team reads, rush hour and order limits.
begin;
\ir helpers/setup.psql
select plan(52);

select tests.make_admin('boss');
select tests.create_user('owner');
select tests.create_user('shopper');
select tests.create_user('seller', '+923110002233', 'Seller Sahib');
select tests.create_user('clerk');
select tests.create_user('runner');
select tests.create_user('promoter');
select tests.make_area('kohsar');
select tests.make_shop('kiryana', 'owner');
select tests.make_shop('zone_mart', 'owner', 'approved', tests.id('kohsar'));
select tests.make_address('home', 'shopper');
insert into public.user_roles (user_id, role, desks) values
  (tests.id('clerk'), 'support', array['orders']),
  (tests.id('runner'), 'support', array['delivery']),
  (tests.id('promoter'), 'support', array['growth']);
insert into public.storefront_settings (shop_id, is_live, min_order_paisa, delivery_fee_paisa, free_delivery_above_paisa, eta_minutes)
values (tests.id('kiryana'), true, 0, 3000, 100000, 25), (tests.id('zone_mart'), true, 0, 2000, 100000, 25);
insert into public.shop_inventory (shop_id, name, selling_price_paisa, qty_on_hand, is_visible_online)
values (tests.id('kiryana'), 'Testo Chai 95 g', 50000, 50, true) returning tests.remember('chai', id);
-- Another person's work must not leak into this file.
update public.platform_settings set value = '{}'::jsonb;
update public.team_settings set value = '{}'::jsonb;

create function tests.order_some(p_qty integer) returns text language sql as $$
  select case when public.place_customer_order(
    tests.id('kiryana'), jsonb_build_array(jsonb_build_object('inventory_id', tests.id('chai'), 'qty', p_qty)), tests.id('home')
  ) ->> 'id' is not null then 'placed' end
$$;
grant execute on function tests.order_some(integer) to authenticated;
create function tests.fee(p_shop text) returns text language sql security definer as $$
  select concat_ws('/', ss.delivery_fee_paisa, ss.rush_fee_paisa, ss.eta_minutes, ss.rush_minutes, ss.own_terms ->> 'fee', ss.own_terms ->> 'eta')
    from public.storefront_settings ss where ss.shop_id = tests.id(p_shop)
$$;
grant execute on function tests.fee(text) to authenticated;
create function tests.slug_of(p_shop text) returns text language sql security definer as $$
  select s.slug from public.shops s where s.id = tests.id(p_shop)
$$;
grant execute on function tests.slug_of(text) to authenticated;

-- The crm desk -----------------------------------------------------------------------------------
select tests.authenticate_as('boss');
select is(public.admin_set_team('+923110002233', 'staff', array['crm']) -> 'desks', '["crm"]'::jsonb, 'someone can be given only the crm desk');
select is(
  (select m -> 'desks' from jsonb_array_elements(public.admin_team()) m where m ->> 'id' = tests.id('seller')::text), '["crm"]'::jsonb,
  'the team list shows it'
);
select is(public.my_access() -> 'desks' ? 'crm', true, 'an owner has it too');
select tests.authenticate_as('seller');
select is(public.my_access() -> 'desks', '["crm"]'::jsonb, 'they have that desk and no other');
select throws_ok(
  $$ select public.admin_set_block(tests.id('shopper'), true, 'Joke orders') $$, '42501', 'not_allowed',
  'so they may look a customer up, but not block one'
);
select tests.clear_authentication();
select throws_ok(
  $$ update public.user_roles set desks = array['kitchen'] where user_id = tests.id('seller') $$,
  '23514', null, 'a desk that does not exist cannot be stored'
);
select is(
  (select count(*)::integer from public.user_roles where desks_before_crm is not null), 0,
  'nothing is left in the retired column'
);

-- Who reads and writes the settings ----------------------------------------------------------------
select tests.authenticate_as('boss');
select is(public.admin_save_setting('limits', '{"open_orders": 5}') ->> 'open_orders', '5', 'an owner saves one of the new groups');
select tests.authenticate_anon();
select throws_ok($$ select count(*) from public.team_settings $$, '42501', null, 'a visitor cannot open the table');
select tests.authenticate_as('shopper');
select is(tests.row_count('select 1 from public.team_settings'), 0, 'a customer sees no row of it');
select throws_ok(
  $$ select public.admin_save_setting('limits', '{"open_orders": null}') $$, '42501', 'not_allowed', 'and cannot change one'
);
select tests.authenticate_as('clerk');
select is(tests.row_count('select 1 from public.team_settings'), 1, 'the team reads them');
select throws_ok(
  $$ update public.team_settings set value = '{}' $$, '42501', null, 'but nobody writes them past the check and the log'
);
select is(public.admin_save_setting('limits', '{"open_orders": null}') ->> 'open_orders', null, 'the orders desk sets the limits');
select throws_ok($$ select public.admin_save_setting('rush', '{"on": true}') $$, '42501', 'not_allowed', 'rush hour belongs to the delivery desk');
select throws_ok($$ select public.admin_save_setting('rules', '{"welcome_on": true}') $$, '42501', 'not_allowed', 'automatic coupons to promotions');
select is(public.admin_settings() -> 'speed' ->> 'can_edit', 'true', 'the panel knows what the orders desk may edit');
select is(public.admin_settings() -> 'rush' ->> 'can_edit', 'false', 'and what it only looks at');
select is(public.admin_settings() -> 'speed' -> 'value' ->> 'accept_minutes', '10', 'what was never changed comes from the defaults');
select tests.authenticate_as('seller');
select is(public.admin_save_setting('customers', '{"vip_orders": 12}') ->> 'vip_orders', '12', 'the crm desk decides who counts as a regular');

-- What is refused --------------------------------------------------------------------------------
select tests.authenticate_as('boss');
select throws_ok($$ select public.admin_save_setting('customers', '{"quiet_days": 60}') $$, '22023', 'invalid_setting', 'gone quiet comes before gone');
select throws_ok($$ select public.admin_save_setting('speed', '{"cancel_minutes": 10}') $$, '22023', 'invalid_setting', 'a dukan is reminded before its order is taken away');
select throws_ok(
  $$ select public.admin_save_setting('rush', '{"on": true, "ends_at": "2026-01-01T10:00:00+05:00"}') $$,
  '22023', 'invalid_setting', 'rush hour cannot end in the past'
);
select throws_ok($$ select public.admin_save_setting('rush', '{"area_ids": ["here"]}') $$, '22023', 'invalid_setting', 'areas are given by their id');
select throws_ok($$ select public.admin_save_setting('rush', '{"area_ids": "all"}') $$, '22023', 'invalid_setting', 'as a list');
select throws_ok($$ select public.admin_save_setting('riders', '{"assign": "nobody"}') $$, '22023', 'invalid_setting', 'a choice has to be one of its options');

-- Undo -------------------------------------------------------------------------------------------
select lives_ok($$ select public.admin_save_setting('speed', '{"accept_minutes": 7}') $$, 'a time limit is changed');
select lives_ok(
  $$ select public.admin_undo((
       select l.id from public.audit_logs l
        where l.action = 'setting.saved' and l.metadata ->> 'key' = 'speed' and l.after ->> 'accept_minutes' = '7'
     )) $$,
  'and taken back from the log'
);
select is(public.admin_settings() -> 'speed' -> 'value' ->> 'accept_minutes', '10', 'the old one is there again');

-- Rush hour ---------------------------------------------------------------------------------------
select is(tests.fee('kiryana'), '3000/0/25/0/3000/25', 'normally a dukan charges its own fee');
select tests.authenticate_as('runner');
select lives_ok($$ select public.admin_save_setting('rush', '{"on": true, "extra_fee_paisa": 2000, "extra_minutes": 15}') $$, 'rush hour is switched on');
select is(tests.fee('kiryana'), '5000/2000/40/15/3000/25', 'delivery costs more and takes longer, and the dukan''s own numbers are kept');

select tests.authenticate_as('owner');
select is(
  (select concat_ws('/', s ->> 'delivery_fee_paisa', s ->> 'rush_fee_paisa', s ->> 'eta_minutes', s ->> 'rush_minutes')
     from public.shop_storefront(tests.id('kiryana')) s),
  '3000/2000/25/15', 'the dukandar sees their own charge and the extra apart'
);
select lives_ok($$ select public.update_shop_storefront(tests.id('kiryana'), true, 25, 0, 3000, 100000) $$, 'saving the form with nothing changed');
select is(tests.fee('kiryana'), '5000/2000/40/15/3000/25', 'does not make the extra theirs');
select lives_ok($$ select public.update_shop_storefront(tests.id('kiryana'), true, 30, 0, 5000, 100000) $$, 'a fee that happens to equal today''s total');
select is(tests.fee('kiryana'), '7000/2000/45/15/5000/30', 'is still taken as their own');

select tests.authenticate_as('shopper');
select is(
  (select d ->> 'rush_fee_paisa' from jsonb_array_elements(public.nearby_dukans()) d where d ->> 'id' = tests.id('kiryana')::text),
  '2000', 'shoppers are told how much of the fee is the rush hour''s'
);
select is(
  public.storefront_shop(tests.slug_of('kiryana')) ->> 'rush_fee_paisa', '2000',
  'on the dukan''s own page as well'
);

select tests.authenticate_as('runner');
select lives_ok(
  format($$ select public.admin_save_setting('rush', '{"area_ids": ["%s"]}') $$, tests.id('kohsar')), 'it can be for one area'
);
select is(tests.fee('zone_mart') || ' ' || tests.fee('kiryana'), '4000/2000/40/15/2000/25 5000/0/30/0/5000/30', 'then only dukans there charge more');
select lives_ok($$ select public.admin_save_setting('rush', '{"on": false, "area_ids": []}') $$, 'and it is switched off');
select is(tests.fee('zone_mart'), '2000/0/25/0/2000/25', 'everything is as before');
select tests.clear_authentication();
update public.team_settings set value = value || jsonb_build_object('on', true, 'ends_at', now() - interval '1 minute') where key = 'rush';
select is((select count(*)::integer from private.rush_here(tests.id('kiryana'))), 0, 'a rush hour that has run out adds nothing');
update public.team_settings set value = '{}' where key = 'rush';

-- Order limits -------------------------------------------------------------------------------------
select tests.authenticate_as('shopper');
select is(tests.order_some(1), 'placed', 'without limits an order goes through');
select tests.clear_authentication();
insert into public.team_settings (key, value) values ('limits', '{"order_paisa": 120000}')
on conflict (key) do update set value = excluded.value;
select tests.authenticate_as('shopper');
select throws_ok('select tests.order_some(3)', '55000', 'order_too_big', 'an order over the limit is refused');
select is(tests.order_some(2), 'placed', 'one under it is not');
select tests.clear_authentication();
update public.team_settings set value = '{"first_order_paisa": 60000}' where key = 'limits';
select tests.authenticate_as('shopper');
select throws_ok('select tests.order_some(2)', '55000', 'first_order_too_big', 'someone who never received an order starts small');
select tests.clear_authentication();
update public.customer_orders set status = 'delivered', delivered_at = now()
 where id = (select id from public.customer_orders where customer_id = tests.id('shopper') limit 1);
select tests.authenticate_as('shopper');
select is(tests.order_some(2), 'placed', 'and may order more once one has arrived');
select tests.clear_authentication();
update public.team_settings set value = '{"open_orders": 2}' where key = 'limits';
select tests.authenticate_as('shopper');
select throws_ok('select tests.order_some(1)', '55000', 'too_many_open', 'too many orders on the way at once');
select tests.clear_authentication();
update public.customer_orders set status = 'cancelled', cancelled_by = tests.id('shopper'), cancelled_at = now()
 where customer_id = tests.id('shopper') and status = 'placed';
update public.team_settings set value = '{"cancelled_orders": 3}' where key = 'limits';
select tests.authenticate_as('shopper');
select is(tests.order_some(1), 'placed', 'two cancelled orders are allowed when the limit is three');
select tests.clear_authentication();
update public.team_settings set value = '{"cancelled_orders": 2}' where key = 'limits';
select tests.authenticate_as('shopper');
select throws_ok('select tests.order_some(1)', '55000', 'too_many_cancelled', 'and not when it is two');

select * from finish();
rollback;
