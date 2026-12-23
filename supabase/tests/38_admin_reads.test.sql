-- What the control panel reads: who may look, and whether the lists and counts tell the truth.
begin;
\ir helpers/setup.psql
select plan(55);

select tests.make_admin('boss');
select tests.create_user('owner', '+923110000001', 'Aslam Kiryana');
select tests.create_user('shopper', '+923110000002', 'Bisma Ali');
select tests.create_user('leaver', '+923110000003', 'Chand Bibi');
select tests.create_user('clerk');
select tests.create_user('writer');
select tests.make_area('kohsar');
select tests.make_area('garikhata');
select tests.make_shop('kiryana', 'owner', 'approved', tests.id('kohsar'));
select tests.make_shop('new_mart', 'owner', 'pending', tests.id('garikhata'));
select tests.make_org('traders', 'owner');
select tests.make_address('home', 'shopper');
insert into public.user_roles (user_id, role, desks) values
  (tests.id('clerk'), 'support', array['support']),
  (tests.id('writer'), 'support', array['catalog']);
insert into public.storefront_settings (shop_id, is_live, min_order_paisa, delivery_fee_paisa) values (tests.id('kiryana'), true, 0, 2000);
insert into public.shop_overrides (shop_id, is_featured) values (tests.id('kiryana'), true);
update public.platform_settings set value = '{}'::jsonb;

insert into public.categories (name, slug) values ('Testo Chai', 'testo-chai') returning tests.remember('chai_shelf', id);
insert into public.brands (name, slug) values ('Testo Brand', 'testo-brand') returning tests.remember('testo', id);
insert into public.master_products (name, name_ur, category_id, brand_id, mrp_paisa) values
  ('Testo Kadak 95 g', null, tests.id('chai_shelf'), tests.id('testo'), 30000) returning tests.remember('kadak', id);
insert into public.master_products (name, name_ur, category_id, brand_id, is_active) values
  ('Testo Purani 95 g', 'پرانی', tests.id('chai_shelf'), tests.id('testo'), false);
insert into public.product_aliases (target_type, master_product_id, alias, language, kind) values ('product', tests.id('kadak'), 'zorawar patti', 'ur-Latn', 'name');
insert into public.shop_inventory (shop_id, master_product_id, name, selling_price_paisa, qty_on_hand, is_visible_online) values
  (tests.id('kiryana'), tests.id('kadak'), 'Testo Kadak 95 g', 50000, 50, true) returning tests.remember('chai', id);
insert into public.shop_inventory (shop_id, name, selling_price_paisa, qty_on_hand, is_visible_online) values
  (tests.id('kiryana'), 'Testo Khatam 1 kg', 50000, 0, true), (tests.id('kiryana'), 'Testo Chupa 1 kg', 50000, 5, false);

create function tests.order_one(p_alias text) returns uuid language plpgsql security definer as $$
declare v_id uuid;
begin
  v_id := (public.place_customer_order(
    tests.id('kiryana'), jsonb_build_array(jsonb_build_object('inventory_id', tests.id('chai'), 'qty', 2)), tests.id('home')
  ) ->> 'id')::uuid;
  perform tests.remember(p_alias, v_id);
  return v_id;
end;
$$;
grant execute on function tests.order_one(text) to authenticated;
select tests.authenticate_as('shopper');
select isnt(tests.order_one('first'), null, 'an order to look at');
select isnt(tests.order_one('second'), null, 'and another');
select tests.clear_authentication();
-- The row trigger never lets a time be moved, so it steps aside for one line.
set local session_replication_role = replica;
update public.customer_orders set created_at = now() - interval '40 minutes' where id = tests.id('second');
set local session_replication_role = origin;

-- Who may look -----------------------------------------------------------------------------------
select tests.authenticate_as('shopper');
select throws_ok($$ select public.admin_shop_list() $$, '42501', 'not_allowed', 'a customer cannot list dukans');
select throws_ok($$ select public.admin_shop(tests.id('kiryana')) $$, '42501', 'not_allowed', 'or open one');
select throws_ok($$ select public.admin_people() $$, '42501', 'not_allowed', 'or list people');
select throws_ok($$ select public.admin_person(tests.id('owner')) $$, '42501', 'not_allowed', 'or open a person');
select throws_ok($$ select public.admin_order_list() $$, '42501', 'not_allowed', 'or list orders');
select throws_ok($$ select public.admin_order('customer', tests.id('first')) $$, '42501', 'not_allowed', 'or open one, even their own');
select throws_ok($$ select public.admin_org_list() $$, '42501', 'not_allowed', 'or list distributors');
select throws_ok($$ select public.admin_products() $$, '42501', 'not_allowed', 'or the catalog');
select throws_ok($$ select public.admin_areas() $$, '42501', 'not_allowed', 'or the areas');
select throws_ok($$ select public.admin_promotions() $$, '42501', 'not_allowed', 'or the banners');
select throws_ok($$ select public.admin_reviews() $$, '42501', 'not_allowed', 'or the reviews');
select throws_ok($$ select public.admin_content() $$, '42501', 'not_allowed', 'or the pages');
select throws_ok($$ select public.admin_schedule_list() $$, '42501', 'not_allowed', 'or what is scheduled');
select throws_ok($$ select public.admin_deletions() $$, '42501', 'not_allowed', 'or who is leaving');

select tests.authenticate_as('writer');
select throws_ok($$ select public.admin_people() $$, '42501', 'not_allowed', 'the catalog desk sees no customers');
select throws_ok($$ select public.admin_order_list() $$, '42501', 'not_allowed', 'and no orders');
select throws_ok($$ select public.admin_promotions() $$, '42501', 'not_allowed', 'and no banners');
select is(public.admin_products('zorawar') -> 'rows' -> 0 ->> 'id', tests.id('kadak')::text, 'but finds a product by the word people use for it');
select is(public.admin_products('Testo', 'all') -> 'counts', '{"all": 2, "hidden": 1, "no_photo": 1, "no_urdu": 1, "no_price": 0}'::jsonb, 'with what is missing counted');
select is(public.admin_products('Testo', 'hidden') ->> 'total', '1', 'a chip narrows the list');
select is(jsonb_array_length(public.admin_products('Testo', 'all', null, null, 1, 1) -> 'rows'), 1, 'and it comes a page at a time');
select is(public.admin_product(tests.id('kadak')) -> 'dukans' ->> 'count', '1', 'a product says how many dukans sell it');
select is(public.admin_product(tests.id('kadak')) -> 'aliases' -> 0 ->> 'alias', 'zorawar patti', 'and its other names');
select ok(public.admin_shelves() -> 'categories' @> jsonb_build_array(jsonb_build_object('name', 'Testo Chai', 'products', 1)), 'shelves count what is on them');
select is(public.admin_product(tests.id('kiryana')), null, 'a product that does not exist is nothing');

select tests.authenticate_as('clerk');
select is(public.admin_person(tests.id('shopper')) -> 'stats' ->> 'orders', '2', 'support can open a customer');
select throws_ok($$ select public.admin_content() $$, '42501', 'not_allowed', 'but not the pages');
select throws_ok($$ select public.admin_deletions() $$, '42501', 'not_allowed', 'nor the leavers');
select is((public.admin_shop(tests.id('kiryana')) ->> 'has_documents')::boolean, false, 'nor whether there are papers');

-- The lists tell the truth -----------------------------------------------------------------------------
select tests.authenticate_as('boss');
select is(public.admin_shop_list(null, 'all', tests.id('kohsar')) ->> 'total', '1', 'dukans of one area');
select is(public.admin_shop_list(null, 'pending', tests.id('garikhata')) -> 'rows' -> 0 ->> 'id', tests.id('new_mart')::text, 'dukans by status');
select is(public.admin_shop_list('Aslam', 'live') -> 'rows' -> 0 ->> 'orders_30d', '2', 'found by the owner''s name, with the orders of the month');
select is(public.admin_shop_list('0311 0000001') ->> 'total', '2', 'or by phone, however it is typed');
select is(public.admin_shop_list('%') ->> 'total', '0', 'a percent sign is a percent sign');
select is(public.admin_shop_list(null, 'featured', tests.id('kohsar')) ->> 'total', '1', 'or only the featured');
select is(public.admin_shop(tests.id('kiryana')) -> 'products', '{"all": 3, "out": 1, "visible": 1}'::jsonb, 'a dukan counts its shelf');
select is(jsonb_array_length(public.admin_shop(tests.id('kiryana')) -> 'series'), 30, 'and has a month of days');
select is(public.admin_shop_products(tests.id('kiryana'), null, 'hidden') -> 'rows' -> 0 ->> 'name', 'Testo Chupa 1 kg', 'its hidden products');
select is(public.admin_order_list('customer', 'late', null, tests.id('kiryana')) -> 'rows' -> 0 ->> 'id', tests.id('second')::text, 'an order nobody took for 40 minutes is late');
select is(public.admin_order_list('customer', 'waiting', null, tests.id('kiryana')) ->> 'total', '2', 'and still waiting');
select is(public.admin_order_list('all', 'all', null, null, null, tests.id('shopper')) -> 'counts' ->> 'all', '2', 'orders of one person');
select is(public.admin_order('customer', tests.id('first')) -> 'bill', '{"total": 102000, "discount": 0, "subtotal": 100000, "delivery_fee": 2000}'::jsonb, 'an order adds up');
select is(public.admin_order('customer', tests.id('first')) -> 'timeline', jsonb_build_array(jsonb_build_object('status', 'placed', 'at', now())), 'and tells its story');
select throws_ok($$ select public.admin_order('nonsense', tests.id('first')) $$, '22023', 'invalid_input', 'there are two kinds of order');
select ok(public.admin_areas() @> jsonb_build_array(jsonb_build_object('id', tests.id('kohsar'), 'live', 1)), 'an area knows its open dukans');
select ok(public.admin_promotions() -> 'featured' @> jsonb_build_array(jsonb_build_object('id', tests.id('kiryana'))), 'the featured shelf');
select is(public.nearby_dukans(25.39, 68.36) -> 0 ->> 'id', tests.id('kiryana')::text, 'customers see the featured dukan first');

-- Leaving ----------------------------------------------------------------------------------------------
select tests.clear_authentication();
insert into public.data_deletion_requests (user_id, phone, full_name, status) values
  (tests.id('leaver'), '+923110000003', 'Chand Bibi', 'requested') returning tests.remember('leaving', id);
insert into public.data_deletion_requests (user_id, phone, status) values
  (tests.id('shopper'), '+923110000002', 'requested') returning tests.remember('leaving_busy', id);
select tests.authenticate_as('boss');
select is(public.admin_people(null, 'leaving') ->> 'total', '2', 'people who asked to leave');
select throws_ok($$ select public.admin_decide_deletion(tests.id('leaving_busy'), 'completed') $$, '55000', 'open_orders', 'not while an order is on its way');
select throws_ok($$ select public.admin_decide_deletion(tests.id('leaving_busy'), 'rejected', '') $$, '22023', 'reason_required', 'a refusal needs a reason');
select is(public.admin_decide_deletion(tests.id('leaving'), 'completed') ->> 'user_id', tests.id('leaver')::text, 'otherwise it is done');
select throws_ok($$ select public.admin_decide_deletion(tests.id('leaving'), 'rejected', 'changed my mind') $$, '55000', 'already_decided', 'once');
select tests.authenticate_as('clerk');
select throws_ok($$ select public.admin_decide_deletion(tests.id('leaving_busy'), 'in_review') $$, '42501', 'not_allowed', 'and only by the people desk');

select * from finish();
rollback;
