-- "Often bought together": what other baskets had with a product, from the same dukan only, then
-- that dukan's best sellers from other aisles. Never its other sizes, the same aisle unless
-- baskets say so, what has run out, or anything when the dukan does not deliver to the shopper.
begin;
\ir helpers/setup.psql
select plan(9);

select tests.create_user('owner');
select tests.create_user('owner_two');
select tests.create_user('shopper');
select tests.make_shop('kiryana', 'owner');
select tests.make_shop('other', 'owner_two');
select tests.make_address('home', 'shopper');
grant insert, update on tests.refs to authenticated;
insert into public.storefront_settings (shop_id, is_live, min_order_paisa)
values (tests.id('kiryana'), true, 0), (tests.id('other'), true, 0);

insert into public.categories (name, slug) values ('BT Tea', 'bt-tea') returning tests.remember('tea', id);
insert into public.categories (name, slug) values ('BT Dairy', 'bt-dairy') returning tests.remember('dairy', id);
insert into public.categories (name, slug) values ('BT Sugar', 'bt-sugar') returning tests.remember('sugar', id);
insert into public.categories (name, slug) values ('BT Snacks', 'bt-snacks') returning tests.remember('snacks', id);
insert into public.master_products (name, category_id) values ('Testo Chai 95 g', tests.id('tea'))
returning tests.remember('m_chai', id);
insert into public.master_products (name, category_id) values ('Testo Cheeni 1 kg', tests.id('sugar'))
returning tests.remember('m_sugar', id);

-- kiryana
insert into public.shop_inventory (shop_id, name, selling_price_paisa, qty_on_hand, is_visible_online, category_id, master_product_id)
values (tests.id('kiryana'), 'Testo Chai 95 g', 50000, 50, true, tests.id('tea'), tests.id('m_chai'))
returning tests.remember('chai', id);
insert into public.shop_inventory (shop_id, name, selling_price_paisa, qty_on_hand, is_visible_online, category_id)
values (tests.id('kiryana'), 'Testo Chai 190 g', 95000, 50, true, tests.id('tea')) returning tests.remember('chai_big', id);
insert into public.shop_inventory (shop_id, name, selling_price_paisa, qty_on_hand, is_visible_online, category_id)
values (tests.id('kiryana'), 'Green Tea 25 bags', 40000, 50, true, tests.id('tea')) returning tests.remember('green', id);
insert into public.shop_inventory (shop_id, name, selling_price_paisa, qty_on_hand, is_visible_online, category_id)
values (tests.id('kiryana'), 'Testo Doodh 1 l', 30000, 50, true, tests.id('dairy')) returning tests.remember('milk', id);
insert into public.shop_inventory (shop_id, name, selling_price_paisa, qty_on_hand, is_visible_online, category_id, master_product_id)
values (tests.id('kiryana'), 'Testo Cheeni 1 kg', 20000, 50, true, tests.id('sugar'), tests.id('m_sugar'))
returning tests.remember('sugar_k', id);
insert into public.shop_inventory (shop_id, name, selling_price_paisa, qty_on_hand, is_visible_online, category_id)
values (tests.id('kiryana'), 'Testo Biscuit', 5000, 50, true, tests.id('snacks')) returning tests.remember('biscuit', id);
insert into public.shop_inventory (shop_id, name, selling_price_paisa, qty_on_hand, is_visible_online, category_id)
values (tests.id('kiryana'), 'Testo Rusk', 9000, 0, true, tests.id('snacks')) returning tests.remember('rusk', id);
insert into public.shop_inventory (shop_id, name, selling_price_paisa, qty_on_hand, is_visible_online, category_id)
values (tests.id('kiryana'), 'Back room item', 9000, 5, false, tests.id('snacks')) returning tests.remember('hidden', id);
-- the other dukan, with the same catalogue chai and sugar
insert into public.shop_inventory (shop_id, name, selling_price_paisa, qty_on_hand, is_visible_online, category_id, master_product_id)
values (tests.id('other'), 'Testo Chai 95 g', 52000, 50, true, tests.id('tea'), tests.id('m_chai'))
returning tests.remember('chai_o', id);
insert into public.shop_inventory (shop_id, name, selling_price_paisa, qty_on_hand, is_visible_online, category_id, master_product_id)
values (tests.id('other'), 'Testo Cheeni 1 kg', 21000, 50, true, tests.id('sugar'), tests.id('m_sugar'))
returning tests.remember('sugar_o', id);

-- Baskets: chai with milk twice and with a biscuit once at kiryana; chai with sugar twice at the
-- other dukan.
select tests.authenticate_as('shopper');
select public.place_customer_order(
  tests.id(shop), jsonb_build_array(
    jsonb_build_object('inventory_id', tests.id(a), 'qty', 1),
    jsonb_build_object('inventory_id', tests.id(b), 'qty', 1)
  ), tests.id('home')
)
  from (values ('kiryana', 'chai', 'milk'), ('kiryana', 'chai', 'milk'), ('kiryana', 'chai', 'biscuit'),
               ('other', 'chai_o', 'sugar_o'), ('other', 'chai_o', 'sugar_o')) baskets (shop, a, b);

create temporary table together as select public.storefront_bought_together(tests.id('chai')) as r;
grant select on together to authenticated;

select ok(
  (select (r -> 'items' -> 0 ->> 'name') in ('Testo Doodh 1 l', 'Testo Cheeni 1 kg') from together)
  and (select (r -> 'items' -> 1 ->> 'name') in ('Testo Doodh 1 l', 'Testo Cheeni 1 kg') from together),
  'what two or more baskets had with it comes first'
);
select is(
  (select (r ->> 'from_baskets')::integer from together), 2,
  'counted across dukans by catalogue product, so the other dukan''s baskets count too'
);
select ok(
  (select bool_and(i ->> 'shop_id' = tests.id('kiryana')::text) from together, jsonb_array_elements(r -> 'items') i),
  'only this dukan''s items are offered, for one delivery'
);
select ok(
  (select exists (select 1 from jsonb_array_elements(r -> 'items') i where i ->> 'name' = 'Testo Biscuit') from together),
  'a single basket is not a habit, but the biscuit still fills the row from another aisle'
);
select ok(
  (select not exists (
     select 1 from jsonb_array_elements(r -> 'items') i
      where i ->> 'name' in ('Testo Chai 95 g', 'Testo Chai 190 g')
   ) from together),
  'never the product itself or its other sizes'
);
select ok(
  (select not exists (select 1 from jsonb_array_elements(r -> 'items') i where i ->> 'name' = 'Green Tea 25 bags') from together),
  'the same aisle only when baskets say so: that is what Similar products is for'
);
select ok(
  (select not exists (select 1 from jsonb_array_elements(r -> 'items') i where i ->> 'name' = 'Testo Rusk') from together),
  'what has run out is not offered'
);
select is(
  public.storefront_bought_together(tests.id('chai'), 24.86, 67.0) -> 'items', '[]'::jsonb,
  'nothing when the dukan does not deliver to the shopper'
);
select is(
  (public.storefront_bought_together(tests.id('hidden')) -> 'items'), '[]'::jsonb,
  'nothing for a product hidden from customers'
);

select * from finish();
rollback;
