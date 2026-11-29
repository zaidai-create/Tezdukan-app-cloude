-- Store design: the dukan picks a theme, an announcement, gallery photos and its picks; shoppers
-- see them; only the dukan's own photos and team count. Distributors set their brand the same way.
begin;
\ir helpers/setup.psql
select plan(9);

select tests.create_user('owner');
select tests.create_user('stranger');
select tests.create_user('distributor');
select tests.make_shop('kiryana', 'owner');
select tests.make_org('indus', 'distributor');
grant insert, update on tests.refs to authenticated;
insert into public.storefront_settings (shop_id, is_live, min_order_paisa) values (tests.id('kiryana'), true, 0);
insert into public.shop_inventory (shop_id, name, selling_price_paisa, qty_on_hand, is_visible_online, image_path)
values (tests.id('kiryana'), 'Testo Chai 95 g', 50000, 10, true, 'master/real/tapal.webp') returning tests.remember('chai', id);

select tests.authenticate_as('owner');
select lives_ok(
  format($$ select public.update_shop_design(%L, 'plum', 'Eid sale: 10%% off', array[%L], array[%L]::uuid[]) $$,
         tests.id('kiryana'), 'shop/' || tests.id('kiryana') || '/gallery/a.webp', tests.id('chai')),
  'the dukan saves its design'
);
select is(public.shop_design(tests.id('kiryana')) ->> 'theme', 'plum', 'the theme is kept');
select ok((public.shop_design(tests.id('kiryana')) -> 'products' -> 0 ->> 'featured')::boolean, 'its pick is marked');
select throws_ok(
  format($$ select public.update_shop_design(%L, 'green', null, array['shop/someone-else/x.webp'], '{}') $$, tests.id('kiryana')),
  '22023', 'invalid_photo', 'only the dukan''s own photos go in its gallery'
);

select s.slug as kiryana_slug from public.shops s where s.id = tests.id('kiryana') \gset
select tests.authenticate_as('stranger');
select is(
  public.storefront_shop_design(:'kiryana_slug') ->> 'announcement',
  'Eid sale: 10% off', 'shoppers see the announcement'
);
select throws_ok(
  format($$ select public.update_shop_design(%L, 'green', null, '{}', '{}') $$, tests.id('kiryana')),
  '42501', 'not_allowed', 'nobody else can change it'
);
select throws_ok(
  format($$ select public.update_org_brand(%L, 'teal', 'x') $$, tests.id('indus')),
  '42501', 'not_allowed', 'nor a distributor''s brand'
);

select tests.authenticate_as('distributor');
select public.update_org_brand(tests.id('indus'), 'teal', 'Wholesale for Hyderabad', 'org/' || tests.id('indus') || '/logo.webp', null);
select is(
  (select jsonb_build_array(b ->> 'theme', b ->> 'description', b ->> 'can_edit') from public.org_brand(tests.id('indus')) b),
  '["teal", "Wholesale for Hyderabad", "true"]'::jsonb,
  'a distributor sets its brand'
);
select throws_ok(
  format($$ select public.update_org_brand(%L, 'teal', 'x', 'shop/elsewhere/logo.webp') $$, tests.id('indus')),
  '22023', 'invalid_photo', 'with its own photos only'
);

select * from finish();
rollback;
