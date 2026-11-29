-- Udhaar khata: the dukandar keeps what each customer owes; balances add up, a mistaken line is
-- removed but stays in the book, and nobody outside the shop can read or write it.
begin;
\ir helpers/setup.psql
select plan(12);

select tests.create_user('owner');
select tests.create_user('stranger');
select tests.make_shop('kiryana', 'owner');
select tests.create_user('distributor');
select tests.make_org('indus', 'distributor');
grant insert, update on tests.refs to authenticated;

select tests.authenticate_as('owner');
select tests.remember('asif', public.khata_add_customer(tests.id('kiryana'), 'Asif Bhai', '+923001112233'));
select is(
  public.khata_add_customer(tests.id('kiryana'), 'Asif', '+923001112233'), tests.id('asif'),
  'the same phone is the same customer'
);
select tests.remember('bilal', public.khata_add_customer(tests.id('kiryana'), 'Bilal', null));
select throws_ok(
  format($$ select public.khata_add_customer(%L, '  ', null) $$, tests.id('kiryana')),
  '22023', 'name_required', 'a customer needs a name'
);

select is((public.khata_add_entry(tests.id('asif'), 'gave', 150000, 'Atta aur cheeni') ->> 'balance_paisa')::bigint,
  150000::bigint, 'goods on udhaar: the customer owes');
select is((public.khata_add_entry(tests.id('asif'), 'got', 50000) ->> 'balance_paisa')::bigint,
  100000::bigint, 'a payment brings the balance down');
select tests.remember('advance', (public.khata_add_entry(tests.id('bilal'), 'got', 20000) ->> 'id')::uuid);
select throws_ok(
  format($$ select public.khata_add_entry(%L, 'gave', 0) $$, tests.id('asif')),
  '22023', 'invalid_amount', 'an amount must be more than zero'
);

select is(
  (select jsonb_build_array(b ->> 'to_get_paisa', b ->> 'to_give_paisa', b -> 'customers' -> 0 ->> 'name')
     from public.khata_book(tests.id('kiryana')) b),
  '["100000", "20000", "Asif Bhai"]'::jsonb,
  'the book totals what to get and what to give, who owes most first'
);

select is(public.khata_remove_entry(tests.id('advance')), 0::bigint, 'a removed line leaves the balance');
select ok(
  (select (e ->> 'deleted_at') is not null
     from jsonb_array_elements(public.khata_customer(tests.id('bilal')) -> 'entries') e),
  'and stays in the book, marked removed'
);

select tests.authenticate_as('stranger');
select throws_ok(
  format($$ select public.khata_add_entry(%L, 'gave', 1000) $$, tests.id('asif')),
  'P0002', 'customer_not_found', 'nobody else can write in the khata'
);
select is((select count(*)::integer from public.shop_khata_entries), 0, 'or read it');

-- The distributor's list of dukans: its own team only.
select throws_ok(
  format($$ select public.org_retailers(%L) $$, tests.id('indus')),
  '42501', 'not_allowed', 'only the distributor''s team sees its dukans'
);
select tests.authenticate_as('distributor');
select is(public.org_retailers(tests.id('indus')), '[]'::jsonb, 'no orders yet, no dukans');

select * from finish();
rollback;
