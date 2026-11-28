-- Saved items: a shopper saves and unsaves their own products, sees them newest first (also when
-- they run out, marked so), and nobody else can see or change them.
begin;
\ir helpers/setup.psql
select plan(9);

select tests.create_user('owner');
select tests.create_user('shopper');
select tests.create_user('stranger');
select tests.make_shop('kiryana', 'owner');
grant insert, update on tests.refs to authenticated;
insert into public.storefront_settings (shop_id, is_live, min_order_paisa) values (tests.id('kiryana'), true, 0);
insert into public.shop_inventory (shop_id, name, selling_price_paisa, qty_on_hand, is_visible_online)
values (tests.id('kiryana'), 'Testo Chai 95 g', 50000, 10, true) returning tests.remember('chai', id);
insert into public.shop_inventory (shop_id, name, selling_price_paisa, qty_on_hand, is_visible_online)
values (tests.id('kiryana'), 'Testo Dahi 400 g', 30000, 10, true) returning tests.remember('dahi', id);
insert into public.shop_inventory (shop_id, name, selling_price_paisa, qty_on_hand, is_visible_online)
values (tests.id('kiryana'), 'Hidden item', 30000, 10, false) returning tests.remember('hidden', id);

select tests.authenticate_as('shopper');
select ok(public.toggle_saved_product(tests.id('chai')), 'tapping the heart saves a product');
select ok(public.toggle_saved_product(tests.id('dahi')), 'and another');
select is(
  (select jsonb_agg(p ->> 'name') from jsonb_array_elements(public.my_saved_products()) p),
  '["Testo Dahi 400 g", "Testo Chai 95 g"]'::jsonb,
  'saved items come newest first'
);
select ok(not public.toggle_saved_product(tests.id('chai')), 'tapping again unsaves it');
select is(
  (select jsonb_agg(p ->> 'name') from jsonb_array_elements(public.my_saved_products()) p),
  '["Testo Dahi 400 g"]'::jsonb,
  'an unsaved product leaves the list'
);
select throws_ok(
  format($$ select public.toggle_saved_product(%L) $$, tests.id('hidden')),
  'P0002', 'item_not_found', 'a product hidden from customers cannot be saved'
);

select tests.clear_authentication();
update public.shop_inventory set qty_on_hand = 0 where id = tests.id('dahi');
select tests.authenticate_as('shopper');
select is(
  public.my_saved_products() -> 0 ->> 'in_stock', 'false',
  'a saved product that ran out stays, marked out of stock'
);

select tests.authenticate_as('stranger');
select is(
  (select count(*)::integer from public.saved_products), 0,
  'nobody else sees a shopper''s saved items'
);
select is(public.my_saved_products(), '[]'::jsonb, 'and their own list is empty');

select * from finish();
rollback;
