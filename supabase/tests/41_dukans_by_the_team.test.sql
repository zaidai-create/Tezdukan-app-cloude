-- The people desk adds dukans and distributors, fills their shelves, counts their stock, and
-- sets the hours a dukan is open.
begin;
\ir helpers/setup.psql
select plan(56);

select tests.make_admin('boss');
select tests.create_user('bashir', '+923330000101', 'Bashir Ahmed');
select tests.create_user('shopper');
select tests.create_user('runner');
select tests.create_user('gone', '+923330000109', 'Gone Sahib');
select tests.make_area('kohsar');
insert into public.user_roles (user_id, role, desks) values (tests.id('runner'), 'support', array['orders']);
insert into public.account_blocks (user_id, reason) values (tests.id('gone'), 'fake orders');
grant insert, update on tests.refs to authenticated;
create function tests.told(p_user text, p_event text) returns integer language sql security definer as $$
  select count(*)::integer from public.notifications where user_id = tests.id(p_user) and data ->> 'event' = p_event
$$;
create function tests.dukan(p_phone text) returns jsonb language sql as $$
  select jsonb_build_object('name', 'Bashir Kiryana', 'phone', p_phone, 'address_line', 'Main road, Kohsar',
                            'area_id', tests.id('kohsar'), 'lat', 25.3801, 'lng', 68.3701)
$$;
create function tests.slug(p_shop text) returns text language sql security definer as $$
  select slug from public.shops where id = tests.id(p_shop)
$$;
grant execute on function tests.told(text, text), tests.dukan(text), tests.slug(text) to authenticated;

-- A new dukan ------------------------------------------------------------------------------------
select tests.authenticate_as('runner');
select throws_ok($$ select public.admin_save('shop', null, tests.dukan('03330000101')) $$, '42501', 'not_allowed', 'the orders desk cannot add a dukan');
select tests.authenticate_as('boss');
select throws_ok($$ select public.admin_save('shop', null, tests.dukan('0333') ) $$, '22023', 'invalid_input', 'a dukan needs a real number');
select throws_ok($$ select public.admin_save('shop', null, tests.dukan('03330000101') - 'lat') $$, '22023', 'invalid_input', 'and a place on the map');
select throws_ok($$ select public.admin_save('shop', null, tests.dukan('03330000109')) $$, '55000', 'person_blocked', 'a blocked person gets no new dukan');
select tests.remember('bashirs', (public.admin_save('shop', null, tests.dukan('03330000101')) ->> 'id')::uuid);
select is(public.admin_shop(tests.id('bashirs')) ->> 'status', 'approved', 'it is active at once');
select is(public.admin_shop(tests.id('bashirs')) -> 'owner' ->> 'id', tests.id('bashir')::text, 'and belongs to the account with that number');
select is(public.admin_shop(tests.id('bashirs')) -> 'staff' -> 0 ->> 'role', 'owner', 'who can open it');
select is(tests.told('bashir', 'shop.approved'), 1, 'and is told');
select tests.remember('waiting', (public.admin_save('shop', null, tests.dukan('03330000202')) ->> 'id')::uuid);
select is(public.admin_shop(tests.id('waiting')) -> 'owner', 'null'::jsonb, 'a number without an account waits');
select tests.clear_authentication();
select is((select count(*)::integer from public.storefront_settings where shop_id in (tests.id('bashirs'), tests.id('waiting'))), 2, 'each has its online dukan, still closed');
select tests.create_user('late', '+923330000202', 'Late Sahib');
select is((select owner_id from public.shops where id = tests.id('waiting')), tests.id('late'), 'and becomes theirs when they sign up');

-- A new distributor ------------------------------------------------------------------------------
select tests.authenticate_as('boss');
select tests.remember('traders', (public.admin_save('org', null, tests.dukan('03330000303') || '{"name": "Kohsar Traders"}') ->> 'id')::uuid);
select is(public.admin_org(tests.id('traders')) ->> 'status', 'approved', 'a distributor is added the same way');
select is(public.admin_org(tests.id('traders')) -> 'members' -> 0 ->> 'status', 'invited', 'its owner is invited by number');
select tests.clear_authentication();
select is((select count(*)::integer from public.warehouses where org_id = tests.id('traders') and is_default), 1, 'and it has a warehouse');
select tests.create_user('trader', '+923330000303', 'Trader Sahib');
select is((select m.status::text from public.org_members m where m.org_id = tests.id('traders') and m.user_id = tests.id('trader')), 'active', 'the invite opens when they sign up');

-- The shelf --------------------------------------------------------------------------------------
insert into public.categories (name, slug, sort_order) values ('Test Aisle', 'test-aisle', 900) returning tests.remember('aisle', id);
insert into public.master_products (name, category_id, mrp_paisa, barcode) values ('Test Chai', tests.id('aisle'), 50000, '90000001') returning tests.remember('chai', id);
insert into public.master_products (name, category_id, mrp_paisa) values ('Test Doodh', tests.id('aisle'), 22000) returning tests.remember('doodh', id);
insert into public.master_products (name, category_id) values ('Test Anday', tests.id('aisle')) returning tests.remember('anday', id);
insert into public.shop_inventory (shop_id, name, selling_price_paisa, barcode) values (tests.id('bashirs'), 'Own chai', 45000, '90000001');
select tests.authenticate_as('runner');
select throws_ok(format('select public.admin_shelf_gaps(%L)', tests.id('bashirs')), '42501', 'not_allowed', 'only the people desk fills shelves');
select throws_ok(format($$ select public.admin_fill_shelf(%L, '[]') $$, tests.id('bashirs')), '42501', 'not_allowed', 'in both ways');
select tests.authenticate_as('boss');
select is((public.admin_shelf_gaps(tests.id('bashirs'), null, tests.id('aisle')) ->> 'total')::integer, 3, 'the dukan has none of these yet');
select is((public.admin_fill_shelf(tests.id('bashirs'), jsonb_build_array(
  jsonb_build_object('id', tests.id('chai'), 'qty', 12),
  jsonb_build_object('id', tests.id('doodh'), 'price_paisa', 21000),
  jsonb_build_object('id', tests.id('anday'), 'qty', 5)
)) ->> 'added')::integer, 2, 'a product without any price is left out');
select is((public.admin_shelf_gaps(tests.id('bashirs'), null, tests.id('aisle')) ->> 'total')::integer, 1, 'and stays on the list of what is missing');
select tests.clear_authentication();
select is((select selling_price_paisa from public.shop_inventory where shop_id = tests.id('bashirs') and master_product_id = tests.id('chai')), 50000::bigint, 'no price given: the printed one');
select is((select barcode from public.shop_inventory where shop_id = tests.id('bashirs') and master_product_id = tests.id('chai')), null, 'the barcode stays with the item that had it');
select is((select selling_price_paisa from public.shop_inventory where shop_id = tests.id('bashirs') and master_product_id = tests.id('doodh')), 21000::bigint, 'a price given is the price');
select is((select count(*)::integer from public.shop_stock_movements where shop_id = tests.id('bashirs') and movement_type = 'opening'), 1, 'stock that came with it is in the stock history');
update public.shop_inventory set selling_price_paisa = 48000 where shop_id = tests.id('bashirs') and master_product_id = tests.id('chai') returning tests.remember('on_shelf', id);
update public.shop_inventory set is_active = false where shop_id = tests.id('bashirs') and master_product_id = tests.id('doodh');
select tests.authenticate_as('boss');
select is((public.admin_fill_shelf(tests.id('bashirs'), jsonb_build_array(
  jsonb_build_object('id', tests.id('chai'), 'price_paisa', 1, 'qty', 1),
  jsonb_build_object('id', tests.id('doodh'), 'qty', 3)
)) ->> 'added')::integer, 1, 'what the dukan sells already is left alone; what it took off comes back');
select is((select x ->> 'selling_price_paisa' from jsonb_array_elements(public.admin_shop_products(tests.id('bashirs'), 'Test Chai') -> 'rows') x), '48000', 'with its own price');

-- Counting stock ---------------------------------------------------------------------------------
select throws_ok(format($$ select public.admin_save('shop_product', %L, '{"qty_on_hand": -1}') $$, tests.id('on_shelf')), '22023', 'invalid_input', 'less than nothing is refused');
select lives_ok(format($$ select public.admin_change('entity', '{"entity": "shop_product", "id": "%s"}', '{"qty_on_hand": 40}') $$, tests.id('on_shelf')), 'the team counts the stock');
select tests.clear_authentication();
select is((select qty::integer || '/' || balance_after::integer || '/' || movement_type from public.shop_stock_movements where inventory_id = tests.id('on_shelf') and movement_type = 'count'), '28/40/count', 'and the stock history says by how much');
select tests.remember('count_line', (select l.id from public.audit_logs l where l.entity_id = tests.id('on_shelf') and l.action = 'shop_product.saved'));
select tests.authenticate_as('boss');
select lives_ok(format('select public.admin_undo(%L)', tests.id('count_line')), 'and can take it back');
select tests.clear_authentication();
select is((select qty_on_hand::integer from public.shop_inventory where id = tests.id('on_shelf')), 12, 'to what it was');

-- Hours ------------------------------------------------------------------------------------------
-- 21/12/2026 is a Monday; times are written on a Pakistani clock.
select is(private.hours_now('{}'), null, 'no hours set: nothing to say');
select is(private.hours_now('{"mon": [{"open": "08:00", "close": "23:00"}]}', '2026-12-21 10:00+05'), '{"open": true, "until": "23:00"}', 'open, and until when');
select is(private.hours_now('{"mon": [{"open": "08:00", "close": "23:00"}]}', '2026-12-21 07:59+05'), '{"open": false, "opens": "08:00", "day": "mon", "in_days": 0}', 'not yet open today');
select is(private.hours_now('{"mon": [{"open": "08:00", "close": "23:00"}]}', '2026-12-21 23:00+05'), '{"open": false, "opens": "08:00", "day": "mon", "in_days": 7}', 'closed until the same day next week');
select is(private.hours_now('{"mon": [{"open": "18:00", "close": "02:00"}]}', '2026-12-22 01:30+05'), '{"open": true, "until": "02:00"}', 'a night that began yesterday');
select is(private.hours_now('{"mon": [{"open": "00:00", "close": "00:00"}], "tue": [{"open": "00:00", "close": "00:00"}]}', '2026-12-21 10:00+05'), '{"open": true, "until": null}', 'a whole day runs into the next');
select is(private.hours_now('{"mon": []}', '2026-12-21 10:00+05'), '{"open": false}', 'closed every day');

-- An order at a closed dukan ---------------------------------------------------------------------
select tests.make_address('home', 'shopper');
create function tests.order_chai() returns text language sql as $$
  select case when public.place_customer_order(
    tests.id('bashirs'), jsonb_build_array(jsonb_build_object('inventory_id', tests.id('on_shelf'), 'qty', 1)), tests.id('home')
  ) ->> 'id' is not null then 'placed' end
$$;
grant execute on function tests.order_chai() to authenticated;
update public.master_products set image_path = 'seed/x.webp' where id = tests.id('chai');
update public.storefront_settings set is_live = true, serves_all_city = true, timings = '{"mon": []}' where shop_id = tests.id('bashirs');
select tests.authenticate_as('shopper');
select is(tests.order_chai(), 'placed', 'a closed dukan still takes orders, as every dukan does today');
select is(public.storefront_shop(tests.slug('bashirs')) -> 'hours' ->> 'accepts', 'true', 'shoppers are told so');
select tests.authenticate_as('boss');
select lives_ok(format($$ select public.admin_change('entity', '{"entity": "storefront", "id": "%s"}', '{"accept_orders_when_closed": false}') $$, tests.id('bashirs')), 'until the team says it should not');
select tests.authenticate_as('shopper');
select throws_ok('select tests.order_chai()', '55000', 'dukan_closed', 'then an order waits until it opens');

-- A second look at a no --------------------------------------------------------------------------
select tests.clear_authentication();
select tests.create_user('hopeful');
select tests.make_shop('late_dukan', 'hopeful', 'pending', tests.id('kohsar'));
select tests.make_org('late_org', 'hopeful', 'pending');
select tests.authenticate_as('boss');
select lives_ok(format($$ select public.admin_change('status', '{"entity": "shop", "id": "%s"}', '{"status": "rejected", "reason": "Photo not clear"}') $$, tests.id('late_dukan')), 'a new dukan is turned down');
select is(public.admin_shop(tests.id('late_dukan')) ->> 'rejection_reason', 'Photo not clear', 'with the reason kept');
select lives_ok(format($$ select public.admin_change('status', '{"entity": "shop", "id": "%s"}', '{"status": "approved"}') $$, tests.id('late_dukan')), 'and can still be approved later');
select is(public.admin_shop(tests.id('late_dukan')) ->> 'status', 'approved', 'it is active then');
select is(tests.told('hopeful', 'shop.approved'), 1, 'and its owner is told');
select lives_ok(format($$ select public.admin_change('status', '{"entity": "org", "id": "%s"}', '{"status": "rejected", "reason": "Wrong number"}') $$, tests.id('late_org')), 'the same for a distributor');
select lives_ok(format($$ select public.admin_change('status', '{"entity": "org", "id": "%s"}', '{"status": "approved"}') $$, tests.id('late_org')), 'who can be approved later too');
select is(public.admin_org(tests.id('late_org')) ->> 'status', 'approved', 'and is active then');

-- Photos -----------------------------------------------------------------------------------------
select lives_ok(format($$ select public.admin_change('entity', '{"entity": "storefront", "id": "%s"}', '{"gallery_paths": ["platform/a.webp", "platform/b.webp"]}') $$, tests.id('bashirs')), 'the team sets the photos of a dukan');
select is(jsonb_array_length(public.admin_shop(tests.id('bashirs')) -> 'storefront' -> 'gallery_paths'), 2, 'and sees them');
select throws_ok(format($$ select public.admin_change('entity', '{"entity": "storefront", "id": "%s"}', '{"gallery_paths": ["../../other/secret.webp"]}') $$, tests.id('bashirs')), '22023', 'invalid_input', 'a strange path is refused');
select throws_ok(format($$ select public.admin_change('entity', '{"entity": "storefront", "id": "%s"}', '{"gallery_paths": ["a.webp","b.webp","c.webp","d.webp","e.webp","f.webp","g.webp","h.webp","i.webp"]}') $$, tests.id('bashirs')), '22023', 'invalid_input', 'and so is a ninth photo');
select lives_ok($$ insert into storage.objects (bucket_id, name) values ('product-images', 'shelf/own-photo.webp') $$, 'the people desk adds a photo of one dukan''s product');
select tests.authenticate_as('runner');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('product-images', 'shelf/other.webp') $$, '42501', null, 'the orders desk does not');

select * from finish();
rollback;
