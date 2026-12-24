-- Coupons, the book between TezDukan and each dukan, and whether the reports add up.
begin;
\ir helpers/setup.psql
select plan(58);

select tests.make_admin('boss');
select tests.create_user('owner');
select tests.create_user('shopper');
select tests.create_user('friend');
select tests.create_user('accountant');
select tests.create_user('marketer');
select tests.make_area('kohsar');
select tests.make_area('garikhata');
select tests.make_shop('kiryana', 'owner', 'approved', tests.id('kohsar'));
select tests.make_shop('mart', 'owner', 'approved', tests.id('garikhata'));
select tests.make_address('home', 'shopper');
select tests.make_address('friend_home', 'friend');
insert into public.user_roles (user_id, role, desks) values
  (tests.id('accountant'), 'support', array['money']),
  (tests.id('marketer'), 'support', array['growth']);
insert into public.storefront_settings (shop_id, is_live, min_order_paisa, delivery_fee_paisa) values
  (tests.id('kiryana'), true, 0, 2000), (tests.id('mart'), true, 0, 2000);
insert into public.shop_inventory (shop_id, name, selling_price_paisa, qty_on_hand, is_visible_online) values
  (tests.id('kiryana'), 'Testo Chai 95 g', 50050, 500, true) returning tests.remember('chai', id);
insert into public.shop_inventory (shop_id, name, selling_price_paisa, qty_on_hand, is_visible_online) values
  (tests.id('kiryana'), 'Testo Cheeni 1 kg', 20000, 500, true) returning tests.remember('cheeni', id);
insert into public.shop_inventory (shop_id, name, selling_price_paisa, qty_on_hand, is_visible_online) values
  (tests.id('mart'), 'Testo Chai 95 g', 50000, 500, true) returning tests.remember('mart_chai', id);
update public.platform_settings set value = '{}'::jsonb;
grant insert, update on tests.refs to authenticated;

-- One chai (and maybe one sugar) from the first dukan, with a coupon.
create function tests.buy(p_alias text, p_coupon text, p_address text default 'home', p_qty integer default 2, p_sugar boolean default false)
returns public.customer_orders language plpgsql security definer as $$
declare v_id uuid; v_items jsonb := jsonb_build_array(jsonb_build_object('inventory_id', tests.id('chai'), 'qty', p_qty)); v_row public.customer_orders;
begin
  if p_sugar then v_items := v_items || jsonb_build_object('inventory_id', tests.id('cheeni'), 'qty', 1); end if;
  v_id := (public.place_order_with_coupon(tests.id('kiryana'), v_items, tests.id(p_address), p_coupon) ->> 'id')::uuid;
  perform tests.remember(p_alias, v_id);
  select * into v_row from public.customer_orders where id = v_id;
  return v_row;
end;
$$;
create function tests.today() returns date language sql stable as $$ select (now() at time zone 'Asia/Karachi')::date $$;
grant execute on function tests.buy(text, text, text, integer, boolean), tests.today() to authenticated;

-- Making coupons ---------------------------------------------------------------------------------
select tests.authenticate_as('shopper');
select throws_ok($$ select public.admin_save('coupon', null, '{"code": "FREE", "title": "Free", "kind": "free_delivery"}') $$, '42501', 'not_allowed', 'a customer cannot make a coupon');
select throws_ok($$ select public.admin_coupons() $$, '42501', 'not_allowed', 'or see the list');
select is(tests.row_count('select * from public.coupons'), 0, 'or read the table');
select tests.authenticate_as('marketer');
select tests.remember('ten', (public.admin_save('coupon', null, '{"code": " tez 10 ", "title": "10% off", "kind": "percent", "percent": 10, "max_discount_paisa": 15000, "min_order_paisa": 50000, "per_person_limit": 2}') ->> 'id')::uuid);
select is(public.admin_coupons() -> 0 ->> 'code', 'TEZ10', 'a code is stored in one shape');
select throws_ok($$ select public.admin_save('coupon', null, '{"code": "TEZ10", "title": "Again", "kind": "free_delivery"}') $$, '23505', 'already_exists', 'and is used once');
select throws_ok($$ select public.admin_save('coupon', null, '{"code": "HALF", "title": "Half", "kind": "percent"}') $$, '22023', 'invalid_input', 'a percentage needs its number');
select throws_ok($$ select public.admin_save('coupon', null, '{"code": "HALF", "title": "Half", "kind": "percent", "percent": 150}') $$, '22023', 'invalid_input', 'and not more than all of it');
select tests.remember('fifty', (public.admin_save('coupon', null, '{"code": "FLAT50", "title": "Rs 50 off", "kind": "amount", "amount_paisa": 5000, "paid_by": "dukan", "total_limit": 1}') ->> 'id')::uuid);
select tests.remember('ship', (public.admin_save('coupon', null, '{"code": "SHIP", "title": "Free delivery", "kind": "free_delivery", "first_order_only": true, "is_listed": false}') ->> 'id')::uuid);
select tests.remember('martly', (public.admin_save('coupon', null, jsonb_build_object('code', 'MART', 'title', 'Only the mart', 'kind', 'amount', 'amount_paisa', 1000, 'shop_ids', jsonb_build_array(tests.id('mart')))) ->> 'id')::uuid);

-- Using them -----------------------------------------------------------------------------------------
select tests.authenticate_anon();
select throws_ok($$ select public.check_coupon('TEZ10', tests.id('kiryana'), 100000) $$, '42501', null, 'a visitor cannot try codes');
select tests.authenticate_as('shopper');
select is(public.check_coupon('tez10', tests.id('kiryana'), 100100) ->> 'discount_paisa', '10000', 'ten percent, in whole rupees');
select is(public.check_coupon('TEZ10', tests.id('kiryana'), 900000) ->> 'discount_paisa', '15000', 'up to its limit');
select is(public.check_coupon('TEZ10', tests.id('kiryana'), 40000) ->> 'error', 'coupon_minimum', 'not under the minimum');
select is(public.check_coupon('NOPE', tests.id('kiryana'), 100000), '{"error": "coupon_not_found"}'::jsonb, 'an unknown code says only that');
select is(public.check_coupon('MART', tests.id('kiryana'), 100000) ->> 'error', 'coupon_other_dukan', 'a coupon for one dukan stays there');
select is(public.check_coupon('MART', tests.id('mart'), 100000) ->> 'error', null, 'and works there');
select is(public.check_coupon('SHIP', tests.id('kiryana'), 100000) ->> 'discount_paisa', '2000', 'free delivery is worth the fee');
select is(
  (select array_agg(o ->> 'code') from jsonb_array_elements(public.my_coupons(tests.id('kiryana'), 40000)) o), array['FLAT50', 'TEZ10'],
  'checkout offers what can be used here, now or with a bigger basket, but no secret codes'
);

select is((tests.buy('first', 'SHIP')).total_paisa, 100100::bigint, 'the order is written with the discount');
select is((select discount_paisa from public.coupon_uses where customer_order_id = tests.id('first')), 2000::bigint, 'and remembers the coupon');
select throws_ok($$ select tests.buy('again', 'SHIP') $$, '55000', 'coupon_first_order', 'a first-order coupon works once');
select throws_ok($$ select tests.buy('small', 'TEZ10', 'home', 0) $$, '22023', 'invalid_quantity', 'the usual checks still run');
select is((tests.buy('second', 'TEZ10', 'home', 2, true)).discount_paisa, 12000::bigint, 'ten percent of tea and sugar');
select is((tests.buy('third', 'TEZ10')).discount_paisa, 10000::bigint, 'twice is allowed');
select throws_ok($$ select tests.buy('fourth', 'TEZ10') $$, '55000', 'coupon_used', 'three times is not');
select is((select count(*)::integer from public.customer_orders where customer_id = tests.id('shopper')), 3, 'and a refused coupon leaves no order behind');
select public.update_customer_order_status(tests.id('third'), 'cancelled');
select is((tests.buy('fourth', 'TEZ10')).discount_paisa, 10000::bigint, 'a cancelled order gives its coupon back');
select is(
  public.place_order_with_coupon(tests.id('kiryana'), jsonb_build_array(jsonb_build_object('inventory_id', tests.id('chai'), 'qty', 2)), tests.id('home'), 'FLAT50', null, '11111111-1111-4111-8111-111111111111') ->> 'id',
  public.place_order_with_coupon(tests.id('kiryana'), jsonb_build_array(jsonb_build_object('inventory_id', tests.id('chai'), 'qty', 2)), tests.id('home'), 'FLAT50', null, '11111111-1111-4111-8111-111111111111') ->> 'id',
  'a repeated request is one order'
);
select tests.authenticate_as('friend');
select is(public.check_coupon('FLAT50', tests.id('kiryana'), 100000) ->> 'error', 'coupon_used_up', 'the last one is gone');
select throws_ok($$ select tests.buy('late', 'FLAT50', 'friend_home') $$, '55000', 'coupon_used_up', 'for the order too');
select is(tests.row_count('select * from public.coupon_uses'), 0, 'nobody sees what others used');
select throws_ok($$ insert into public.coupon_uses (coupon_id, customer_order_id, shop_id, code, title, paid_by, discount_paisa) select tests.id('ten'), tests.id('first'), tests.id('kiryana'), 'X', 'X', 'platform', 1 $$, '42501', null, 'or writes one by hand');

-- An item that was not there -------------------------------------------------------------------------------
select tests.authenticate_as('owner');
select is(tests.row_count('select * from public.coupon_uses'), 5, 'the dukan sees the coupons on its orders');
select public.update_customer_order_status(tests.id('second'), 'accepted');
select is(
  (public.remove_order_item((select id from public.customer_order_items where customer_order_id = tests.id('second') and name = 'Testo Cheeni 1 kg'))).total_paisa,
  92100::bigint, 'without the sugar the discount is worked out again'
);
select is((select discount_paisa from public.coupon_uses where customer_order_id = tests.id('second')), 10000::bigint, 'in both places');

-- The book ---------------------------------------------------------------------------------------------------
select tests.clear_authentication();
insert into public.shop_overrides (shop_id, commission_bps) values (tests.id('kiryana'), 250);
select tests.authenticate_as('owner');
select public.update_customer_order_status(tests.id('second'), 'delivered');
select is(public.my_dues(tests.id('kiryana')) ->> 'balance_paisa', '-7498', 'commission on the goods, less the discount TezDukan promised');
select is(
  (select jsonb_object_agg(r ->> 'kind', r ->> 'amount_paisa') from jsonb_array_elements(public.my_dues(tests.id('kiryana')) -> 'rows') r),
  '{"commission": "2502", "coupon": "-10000"}'::jsonb, 'each on its own line'
);
select throws_ok($$ select public.admin_money('2026-01-01', '2026-01-31') $$, '42501', 'not_allowed', 'a dukan sees only its own book');
select throws_ok($$ select public.admin_record_due(tests.id('kiryana'), 'payment', 5000) $$, '42501', 'not_allowed', 'and cannot write in it');
select tests.authenticate_as('friend');
select throws_ok($$ select public.my_dues(tests.id('kiryana')) $$, '42501', 'not_allowed', 'others cannot look');
select tests.authenticate_as('marketer');
select throws_ok($$ select public.admin_dues(tests.id('kiryana')) $$, '42501', 'not_allowed', 'nor can the growth desk');

select tests.authenticate_as('accountant');
select is(public.admin_record_due(tests.id('kiryana'), 'payout', 7498, 'jazzcash', 'JC-77') ->> 'balance_paisa', '0', 'TezDukan pays the dukan back');
select is(public.admin_record_due(tests.id('kiryana'), 'payment', 500000, 'cash') ->> 'balance_paisa', '-500000', 'a payment typed with too many zeros');
select throws_ok($$ select public.admin_record_due(tests.id('kiryana'), 'payment', -5000) $$, '22023', 'invalid_input', 'a payment is never negative');
select throws_ok($$ select public.admin_record_due(tests.id('kiryana'), 'adjustment', -5000) $$, '22023', 'reason_required', 'a correction says why');
select throws_ok($$ select public.admin_record_due(tests.id('kiryana'), 'payment', 5000, 'cash', null, null, current_date + 5) $$, '22023', 'invalid_input', 'and nothing is paid tomorrow');
select tests.remember('wrong', (select (r ->> 'id')::uuid from jsonb_array_elements(public.admin_dues(tests.id('kiryana')) -> 'rows') r where r ->> 'kind' = 'payment'));
select is(public.admin_void_due(tests.id('wrong'), 'typed wrong') ->> 'balance_paisa', '0', 'a mistake is voided');
select is((select (r ->> 'voided')::boolean from jsonb_array_elements(public.admin_dues(tests.id('kiryana')) -> 'rows') r where r ->> 'kind' = 'payment'), true, 'and stays in the book, struck out');
select throws_ok($$ select public.admin_void_due((select (r ->> 'id')::uuid from jsonb_array_elements(public.admin_dues(tests.id('kiryana')) -> 'rows') r where r ->> 'kind' = 'commission'), 'be kind') $$, '42501', 'not_allowed', 'what an order earned is not voided');
select tests.clear_authentication();
select is(
  (select n.data ->> 'reason' from public.notifications n where n.user_id = tests.id('owner') and n.data ->> 'event' = 'dues.voided'),
  'typed wrong', 'and the dukan hears that it no longer counts'
);
select throws_ok($$ delete from public.shop_dues where shop_id = tests.id('kiryana') $$, '55000', 'hard_delete_not_allowed', 'nor deleted');

-- Money and reports ----------------------------------------------------------------------------------------------
select tests.authenticate_as('accountant');
select is(
  (select d - 'phone' - 'area' from jsonb_array_elements(public.admin_money(tests.today(), tests.today()) -> 'dukans') d where d ->> 'id' = tests.id('kiryana')::text),
  jsonb_build_object('id', tests.id('kiryana'), 'name', (select name from public.shops where id = tests.id('kiryana')), 'rate_bps', 250, 'orders', 1, 'sales_paisa', 92100,
    'cash_paisa', 92100, 'delivery_paisa', 2000, 'discount_paisa', 10000, 'commission_paisa', 2502, 'coupon_paisa', 10000,
    'received_paisa', 0, 'paid_out_paisa', 7498, 'balance_paisa', 0), 'the money page adds up'
);
select throws_ok($$ select public.admin_money('2026-02-01', '2026-01-01') $$, '22023', 'invalid_range', 'backwards dates are refused');
select throws_ok($$ select public.admin_report('2020-01-01', '2026-01-01') $$, '22023', 'invalid_range', 'and more than a year');
select is(public.admin_report(tests.today(), tests.today(), tests.id('kohsar')) -> 'totals' ->> 'orders', '5', 'the report counts the orders of an area');
select is(public.admin_report(tests.today(), tests.today(), tests.id('kohsar')) -> 'totals' ->> 'sales_paisa', '92100', 'and what was delivered');
select is(public.admin_report(tests.today(), tests.today(), tests.id('kohsar')) -> 'totals' ->> 'new_customers', '1', 'and who is new');
select is(public.admin_report(tests.today(), tests.today(), tests.id('kohsar')) -> 'products' -> 0 ->> 'name', 'Testo Chai 95 g', 'and what sells');
select is(public.admin_report(tests.today(), tests.today(), tests.id('garikhata')) -> 'totals' ->> 'orders', '0', 'a quiet area is quiet');
select tests.authenticate_as('shopper');
select throws_ok($$ select public.admin_report('2026-01-01', '2026-01-31') $$, '42501', 'not_allowed', 'customers see no reports');

select * from finish();
rollback;
