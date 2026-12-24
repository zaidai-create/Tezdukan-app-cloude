-- The master list is the one list: what the catalog desk changes shows on every shelf, unless a
-- dukan reworded its copy; what it takes off is gone from the app; and its photos and words.
begin;
\ir helpers/setup.psql
select plan(39);

select tests.make_admin('boss');
select tests.create_user('writer');
select tests.create_user('owner');
select tests.create_user('trader');
select tests.create_user('shopper');
select tests.make_area('kohsar');
select tests.make_shop('kiryana', 'owner', 'approved', tests.id('kohsar'));
select tests.make_shop('store', 'owner', 'approved', tests.id('kohsar'));
select tests.make_org('traders', 'trader');
select tests.make_address('home', 'shopper');
insert into public.user_roles (user_id, role, desks) values (tests.id('writer'), 'support', array['catalog']);
insert into public.storefront_settings (shop_id, is_live, min_order_paisa, delivery_fee_paisa) values
  (tests.id('kiryana'), true, 0, 0), (tests.id('store'), true, 0, 0);
update public.platform_settings set value = '{}'::jsonb;

insert into public.categories (name, slug) values ('Testo Aisle', 'testo-aisle') returning tests.remember('aisle', id);
insert into public.categories (name, slug) values ('Testo Other', 'testo-other') returning tests.remember('other', id);
insert into public.categories (name, slug, parent_id) values ('Testo Inner', 'testo-inner', tests.id('aisle')) returning tests.remember('inner', id);
insert into public.brands (name, slug) values ('Testo Brand', 'testo-brand') returning tests.remember('testo', id);
insert into public.master_products (name, name_ur, category_id, brand_id, pack_size_label, mrp_paisa, barcode) values
  ('Testo Kadak', 'کڑک', tests.id('aisle'), tests.id('testo'), '95 g', 30000, '8961234500011')
  returning tests.remember('kadak', id);

-- One copy as it was added, one with the pack in its name, one the dukandar reworded.
insert into public.shop_inventory (shop_id, master_product_id, name, name_ur, category_id, brand_id, pack_size_label, mrp_paisa, barcode, selling_price_paisa, qty_on_hand)
values (tests.id('kiryana'), tests.id('kadak'), 'Testo Kadak', 'کڑک', tests.id('aisle'), tests.id('testo'), '95 g', 30000, '8961234500011', 29000, 50)
returning tests.remember('copy', id);
insert into public.shop_inventory (shop_id, master_product_id, name, name_ur, category_id, brand_id, pack_size_label, mrp_paisa, selling_price_paisa, qty_on_hand)
values (tests.id('store'), tests.id('kadak'), 'Meri Khas Chai', 'میری خاص چائے', tests.id('other'), tests.id('testo'), '95 g', 31000, 29000, 50)
returning tests.remember('own', id);
insert into public.shop_inventory (shop_id, name, barcode, selling_price_paisa, qty_on_hand)
values (tests.id('kiryana'), 'Testo Dusri', '8961234500099', 1000, 5);
insert into public.distributor_products (org_id, master_product_id, name, name_ur, category_id, brand_id, pack_size_label, mrp_paisa, sku, trade_price_paisa)
values (tests.id('traders'), tests.id('kadak'), 'Testo Kadak 95 g', 'کڑک', tests.id('aisle'), tests.id('testo'), '95 g', 30000, 'TK-95', 25000)
returning tests.remember('trade', id);
insert into public.pack_units (distributor_product_id, unit, label, base_qty, is_default) values (tests.id('trade'), 'piece', 'Piece', 1, true);

create function tests.shelf(p_alias text) returns jsonb language sql stable security definer as $$
  select jsonb_build_object('name', i.name, 'ur', i.name_ur, 'pack', i.pack_size_label, 'mrp', i.mrp_paisa, 'photo', i.image_path, 'barcode', i.barcode)
    from public.shop_inventory i where i.id = tests.id(p_alias)
$$;
create function tests.trade_name() returns text language sql stable security definer as $$
  select d.name || ' / ' || d.pack_size_label from public.distributor_products d where d.id = tests.id('trade')
$$;
-- What a shopper finds: how many of the test product, in one aisle or in all of them.
create function tests.found(p_category uuid default null, p_query text default null) returns integer language sql stable as $$
  select count(*)::integer from jsonb_array_elements(public.storefront_products(p_category, p_query, null, 200)) x
   where x ->> 'id' in (tests.id('copy')::text, tests.id('own')::text)
$$;
create function tests.wholesale() returns integer language sql stable as $$
  select count(*)::integer from public.browse_catalog(tests.id('kiryana'), p_org_id => tests.id('traders'))
$$;
grant execute on all functions in schema tests to authenticated;

-- One change, every shelf ------------------------------------------------------------------------
select tests.authenticate_as('writer');
select lives_ok($$ select public.admin_save('product', tests.id('kadak'), '{"name": "Testo Karak", "name_ur": "کڑک چائے", "pack_size_label": "100 g", "mrp_paisa": 32000, "image_path": "master/karak.webp"}') $$, 'the catalog desk edits a product');
select is(tests.shelf('copy') ->> 'name', 'Testo Karak', 'a dukan''s copy takes the new name');
select is(tests.shelf('copy') ->> 'ur', 'کڑک چائے', 'the Urdu one too');
select is(tests.shelf('copy') ->> 'pack', '100 g', 'and the pack');
select is(tests.shelf('copy') ->> 'mrp', '32000', 'and the printed price');
select is(tests.shelf('copy') ->> 'photo', 'master/karak.webp', 'and the photo');
select is(tests.trade_name(), 'Testo Karak 100 g / 100 g', 'a distributor''s copy too, with the pack in its name');
select is(tests.shelf('own') ->> 'name', 'Meri Khas Chai', 'a name the dukandar chose stays');
select is(tests.shelf('own') ->> 'ur', 'میری خاص چائے', 'in Urdu as well');
select is(tests.shelf('own') ->> 'mrp', '31000', 'and their own printed price');
select is(tests.shelf('own') ->> 'pack', '100 g', 'but what they left as it was follows');

select lives_ok($$ select public.admin_save('product', tests.id('kadak'), '{"barcode": "8961234500099"}') $$, 'a barcode another product of the dukan has');
select is(tests.shelf('copy') ->> 'barcode', '8961234500011', 'is not forced on that dukan');
select lives_ok($$ select public.admin_save('product', tests.id('kadak'), '{"barcode": "8961234500028"}') $$, 'a free barcode');
select is(tests.shelf('own') ->> 'barcode', null, 'goes only where the old one was the same');

select tests.authenticate_as('shopper');
select is(tests.found(tests.id('aisle')), 1, 'a shopper finds it in its aisle');
select is(tests.found(tests.id('other')), 1, 'and the reworded one where its dukandar put it');
select tests.authenticate_as('writer');
select lives_ok($$ select public.admin_save('product', tests.id('kadak'), jsonb_build_object('category_id', tests.id('inner'))) $$, 'moved to a category inside the aisle');
select tests.authenticate_as('shopper');
select is(tests.found(tests.id('aisle')), 1, 'shoppers still find it in the main aisle');

-- Other names ---------------------------------------------------------------------------------------
select is(tests.found(null, 'zorawar'), 0, 'nobody finds it by a word nobody knows');
select tests.authenticate_as('writer');
select lives_ok($$ select public.admin_save('alias', null, jsonb_build_object('category_id', tests.id('inner'), 'alias', 'zorawar')) $$, 'a word for the inner category');
select tests.authenticate_as('shopper');
select is(tests.found(null, 'zorawar'), 1, 'finds what is in it');

-- Off means off ------------------------------------------------------------------------------------
select tests.authenticate_as('owner');
select is(tests.wholesale(), 1, 'a dukandar can order it');
select is(public.catalog_facets(tests.id('kiryana'), tests.id('aisle')) -> 'brands' -> 0 ->> 'name', 'Testo Brand', 'and filter by its brand');
select tests.authenticate_as('writer');
select lives_ok($$ select public.admin_save('brand', tests.id('testo'), '{"is_active": false}') $$, 'a brand is switched off');
select lives_ok($$ select public.admin_save('product', tests.id('kadak'), '{"name": "Testo Zabardast"}') $$, 'one more name');
select tests.authenticate_as('owner');
select is(public.catalog_facets(tests.id('kiryana'), tests.id('aisle')) -> 'brands', '[]'::jsonb, 'the brand leaves the filters');
select is(tests.wholesale(), 1, 'its product stays');
select tests.authenticate_as('writer');
select lives_ok($$ select public.admin_save('product', tests.id('kadak'), '{"is_active": false}') $$, 'a product is switched off');
select tests.authenticate_as('owner');
select is(tests.wholesale(), 0, 'a dukandar cannot order it any more');
select tests.authenticate_as('shopper');
select is(tests.found(), 0, 'and no shopper sees it');
select throws_ok(
  $$ select public.place_customer_order(tests.id('kiryana'), jsonb_build_array(jsonb_build_object('inventory_id', tests.id('copy'), 'qty', 1)), tests.id('home')) $$,
  '55000', 'item_unavailable', 'or orders it from an old cart'
);

-- More photos -------------------------------------------------------------------------------------
select tests.authenticate_as('writer');
select lives_ok($$ select public.admin_change('entity', '{"entity": "photo", "id": null}', jsonb_build_object('master_product_id', tests.id('kadak'), 'path', 'master/back.webp')) $$, 'the desk adds a second photo');
select is(public.admin_product(tests.id('kadak')) -> 'photos' -> 0 ->> 'path', 'master/back.webp', 'the product shows it');
select throws_ok($$ select public.admin_save('photo', null, jsonb_build_object('master_product_id', tests.id('kadak'), 'path', 'https://example.com/a.webp')) $$, '22023', 'invalid_input', 'only our own pictures');
select tests.authenticate_as('shopper');
delete from public.product_images where master_product_id = tests.id('kadak');
select is(tests.row_count(format('select 1 from public.product_images where master_product_id = %L', tests.id('kadak'))), 1, 'a shopper cannot take it away');
select tests.authenticate_as('writer');
delete from public.product_images where master_product_id = tests.id('kadak');
select is(tests.row_count(format('select 1 from public.product_images where master_product_id = %L', tests.id('kadak'))), 0, 'the desk can');
select tests.clear_authentication();
select is((select count(*) from public.audit_logs where action in ('photo.added', 'product_images.delete') and actor_id = tests.id('writer')), 2::bigint, 'and both are in the log');
select is((select metadata ->> 'name' from public.audit_logs where action = 'photo.added' and actor_id = tests.id('writer')), 'Testo Zabardast', 'under the product''s name');

select * from finish();
rollback;
