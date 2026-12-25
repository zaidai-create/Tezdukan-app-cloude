-- Files of products and leads: what a file would do, saving it, wrong rows, and taking it back.
begin;
\ir helpers/setup.psql
select plan(54);

select tests.make_admin('boss');
select tests.create_user('shelf', '+923120006611', 'Shelf Sahib');
select tests.create_user('hunter', '+923120006622', 'Hunter Sahib');
select tests.create_user('scout', '+923120006633', 'Scout Sahib');
select tests.create_user('grocer', '+923120006644', 'Grocer Bhai');
select tests.make_shop('kiryana', 'grocer');
update public.shops set phone = '+923120006644' where id = tests.id('kiryana');
insert into public.user_roles (user_id, role, desks) values
  (tests.id('shelf'), 'support', array['catalog']), (tests.id('hunter'), 'support', array['crm']), (tests.id('scout'), 'support', array['crm']);
insert into public.categories (name, slug) values ('Test Chai & Coffee', 'test-chai');
insert into public.brands (name, slug) values ('Testdal', 'testdal');
insert into public.service_areas (name, slug, kind, city) values ('Testabad', 'testabad', 'city', 'Testabad');
insert into public.master_products (name, category_id, barcode, mrp_paisa, pack_size_label)
  select 'Old Tea', id, '9988776600100', 10000, '100 g' from public.categories where slug = 'test-chai';

create function tests.rows(variadic p_rows text[]) returns jsonb language sql as $$
  select jsonb_agg(r::jsonb || jsonb_build_object('n', n)) from unnest(p_rows) with ordinality as x(r, n)
$$;
create function tests.product(p_name text) returns public.master_products language sql security definer as $$
  select m from public.master_products m where m.name = p_name limit 1
$$;
create function tests.lead(p_name text) returns public.crm_leads language sql security definer as $$
  select l from public.crm_leads l where l.name = p_name limit 1
$$;
create function tests.the_upload(p_id text) returns public.uploads language sql security definer as $$
  select u from public.uploads u where u.id = p_id::uuid
$$;
create function tests.told(p_who text) returns text language sql security definer as $$
  select string_agg(n.data ->> 'event', ',') from public.notifications n where n.user_id = tests.id(p_who) and n.data ->> 'event' like 'crm.%'
$$;
create function tests.pin(p_minutes integer) returns void language sql security definer as $$
  update private.panel_sessions set fresh_until = now() + make_interval(mins => p_minutes) where true
$$;
-- A test is one moment for the clock: this makes what was logged so far older.
create function tests.later() returns void language plpgsql security definer as $$
begin
  alter table public.audit_logs disable trigger user;
  update public.audit_logs set created_at = created_at - interval '1 minute' where true;
  alter table public.audit_logs enable trigger user;
end;
$$;
create temporary table answers (name text primary key, a jsonb);
grant all on answers to authenticated;
create function tests.state(p_name text, p_n integer, p_key text default 'state') returns text language sql as $$
  select a -> (p_n - 1) ->> p_key from pg_temp.answers where name = p_name
$$;
grant usage on schema tests to authenticated;
grant execute on all functions in schema tests to authenticated;


-- ---------------------------------------------------------------------------------------------
-- 1. Who may
-- ---------------------------------------------------------------------------------------------
select tests.authenticate_as('shelf', false);
select throws_ok($$ select public.admin_upload('product', '[{"n":1,"patch":{"name":"X Y"}}]') $$, '42501', null, 'a locked panel reads no files');
select tests.authenticate_as('grocer');
select throws_ok($$ select public.admin_upload('product', '[{"n":1,"patch":{"name":"X Y"}}]') $$, '42501', null, 'a dukandar brings in no files');
select throws_ok($$ select public.admin_uploads('product') $$, '42501', null, 'and sees none');
select is((select count(*)::integer from public.uploads), 0, 'nor their table');
select tests.authenticate_as('hunter');
select throws_ok($$ select public.admin_upload('product', '[{"n":1,"patch":{"name":"X Y"}}]') $$, '42501', null, 'the CRM desk brings in no products');
select tests.authenticate_as('shelf');
select throws_ok($$ select public.admin_upload('lead', '[{"n":1,"patch":{"name":"X Y"}}]') $$, '42501', null, 'the catalog desk brings in no leads');
select throws_ok($$ select public.admin_upload('shop', '[{"n":1,"patch":{"name":"X Y"}}]') $$, '22023', 'unknown_entity', 'and nothing else comes as a file');

-- ---------------------------------------------------------------------------------------------
-- 2. What a file would do
-- ---------------------------------------------------------------------------------------------
select tests.authenticate_as('shelf');
insert into answers select 'look', public.admin_upload('product', tests.rows(
  '{"category":"test chai  &  coffee","brand":"TESTDAL","patch":{"name":"New Tea","pack_size_label":"200 g","mrp_paisa":25000,"barcode":"99887766002"}}',
  '{"category":"Test Chai & Coffee","patch":{"name":"Old Tea","barcode":"9988776600100","mrp_paisa":12000}}',
  '{"patch":{"name":"Old Tea","barcode":"9988776600100","mrp_paisa":10000}}',
  '{"category":"No Such Shelf","patch":{"name":"Lost Tea"}}',
  '{"patch":{"name":"Homeless Tea"}}',
  '{"category":"Test Chai & Coffee","brand":"Brandnew","patch":{"name":"Brand Tea"}}',
  '{"category":"Test Chai & Coffee","patch":{"name":"Bad Code","barcode":"12"}}',
  '{"patch":{"name":"old tea","pack_size_label":"100 G"}}'
));
select is(tests.state('look', 1), 'new', 'a product nobody has is new');
select is(tests.state('look', 2), 'change', 'a known barcode is a change');
select is((select a -> 1 -> 'before' from answers where name = 'look'), '{"mrp_paisa": 10000}'::jsonb, 'with what it was');
select is((select a -> 1 -> 'after' from answers where name = 'look'), '{"mrp_paisa": 12000}'::jsonb, 'and what it will be');
select is(tests.state('look', 3), 'change', 'rows are read one after the other');
select is(tests.state('look', 4, 'error'), 'no_such_category', 'a category nobody knows is said');
select is(tests.state('look', 5, 'detail'), 'category_id', 'a new product needs a category');
select is(tests.state('look', 6, 'made'), 'Brandnew', 'a new brand is announced');
select is(tests.state('look', 7), 'bad', 'a wrong barcode is a wrong row');
select is(tests.state('look', 8), 'change', 'without a barcode, name and pack find it');
select is(
  (select jsonb_agg(coalesce(x ->> 'error', x ->> 'state')) from jsonb_array_elements(public.admin_upload('product', tests.rows(
    '{"patch":{"name":"OLD TEA","mrp_paisa":11000}}', '{"category":"Test Chai & Coffee","patch":{"name":"Old Tea","pack_size_label":"50 g"}}',
    '{"patch":{"name":"Old Tea","mrp_paisa":11500}}'))) x),
  '["change", "new", "which_pack"]'::jsonb, 'a name alone finds a product, unless two have it'
);
select ok(tests.product('New Tea') is null and (tests.product('Old Tea')).mrp_paisa = 10000, 'and nothing was saved');
select is((select count(*)::integer from public.brands where name = 'Brandnew'), 0, 'no brand either');
select is((select count(*)::integer from public.uploads), 0, 'and no upload is noted');

-- ---------------------------------------------------------------------------------------------
-- 3. Saving it
-- ---------------------------------------------------------------------------------------------
select tests.pin(-1);
select throws_ok(
  $$ select public.admin_upload('product', '[{"n":1,"patch":{"name":"X Y"}}]', '10000000-0000-4000-8000-000000000001', 'a.csv', 1) $$,
  '42501', 'pin_needed', 'saving asks for the PIN again'
);
select tests.pin(5);
insert into answers select 'saved', public.admin_upload('product', tests.rows(
  '{"category":"Test Chai & Coffee","brand":"Testdal","patch":{"name":"New Tea","pack_size_label":"200 g","mrp_paisa":25000,"barcode":"99887766002"}}',
  '{"patch":{"name":"Old Tea","barcode":"9988776600100","mrp_paisa":12000}}',
  '{"category":"No Such Shelf","patch":{"name":"Lost Tea"}}',
  '{"category":"Test Chai & Coffee","brand":"Brandnew","patch":{"name":"Brand Tea"}}'
), '10000000-0000-4000-8000-000000000001', 'prices.csv', 5, true, null, 2);
select is(tests.state('saved', 3), 'bad', 'a wrong row is left out');
select ok((tests.product('New Tea')).is_active and (tests.product('New Tea')).mrp_paisa = 25000, 'the others go in');
select is((tests.product('Old Tea')).mrp_paisa, 12000::bigint, 'and prices change');
select is((select b.name from public.brands b where b.id = (tests.product('Brand Tea')).brand_id), 'Brandnew', 'the new brand was made');
select is(
  public.admin_upload('product', '[{"n":5,"brand":"Unknown One","patch":{"name":"Old Tea","pack_size_label":"100 g"}}]', '10000000-0000-4000-8000-000000000001', 'x', 5, false) -> 0 ->> 'error',
  'no_such_brand', 'without the leave to make brands, an unknown one is said'
);
select is(
  (select array[u.added, u.changed, u.left_out] from tests.the_upload('10000000-0000-4000-8000-000000000001') u), array[2, 1, 4],
  'the upload counts its rows over both parts'
);
select is(public.admin_uploads('product') -> 0 ->> 'file', 'prices.csv', 'and is in the list');
select is(
  (select count(*)::integer from jsonb_array_elements(public.admin_activity('catalog')) x where x ->> 'action' like 'product.%'), 1,
  'one file is one line in the activity list'
);
select is(public.admin_activity('catalog', (tests.product('Old Tea')).id) -> 0 ->> 'action', 'product.saved', 'the change is on the product itself');
select tests.authenticate_as('boss');
select throws_ok(
  $$ select public.admin_upload('product', '[{"n":1,"patch":{"name":"X Y"}}]', '10000000-0000-4000-8000-000000000001', 'x', 5) $$,
  '42501', 'not_allowed', 'nobody adds rows to the upload of somebody else'
);

-- ---------------------------------------------------------------------------------------------
-- 4. Taking it back
-- ---------------------------------------------------------------------------------------------
select tests.authenticate_as('hunter');
select throws_ok($$ select public.admin_undo_upload('10000000-0000-4000-8000-000000000001') $$, '42501', null, 'another desk takes nothing back');
select tests.authenticate_as('shelf');
select tests.later();
insert into answers select 'back', public.admin_undo_upload('10000000-0000-4000-8000-000000000001');
select is((select a from answers where name = 'back'), '{"kept": 0, "more": false, "undone": 4}'::jsonb, 'three products and a brand go back');
select is((tests.product('Old Tea')).mrp_paisa, 10000::bigint, 'the price is as before');
select ok(not (tests.product('New Tea')).is_active, 'what was added is switched off');
select throws_ok(
  $$ select public.admin_upload('product', '[{"n":1,"patch":{"name":"X Y"}}]', '10000000-0000-4000-8000-000000000001', 'x', 5) $$,
  '42501', 'not_allowed', 'an upload that was taken back takes no more rows'
);
select tests.later();
insert into answers select 'again', public.admin_upload('product', tests.rows(
  '{"category":"Test Chai & Coffee","patch":{"name":"New Tea","barcode":"99887766002","mrp_paisa":25000}}'
), '10000000-0000-4000-8000-000000000002', 'prices.csv', 1);
select ok((tests.product('New Tea')).is_active, 'the same file again brings it back');
select tests.later();
select lives_ok($$ select public.admin_save('product', (tests.product('New Tea')).id, '{"is_active": false}') $$, 'switched off by hand');
select tests.later();
insert into answers select 'off', public.admin_upload('product', tests.rows('{"patch":{"name":"New Tea","barcode":"99887766002","mrp_paisa":26000}}'));
select is((select a -> 0 -> 'after' from answers where name = 'off'), '{"mrp_paisa": 26000}'::jsonb, 'a price list does not switch it on again');

-- ---------------------------------------------------------------------------------------------
-- 5. Leads
-- ---------------------------------------------------------------------------------------------
select tests.authenticate_as('hunter');
select throws_ok(
  format($$ select public.admin_upload('lead', '[{"n":1,"patch":{"name":"X Y"}}]', null, null, null, true, %L) $$, tests.id('grocer')),
  '22023', 'invalid_input', 'leads go to the CRM desk alone'
);
insert into answers select 'leads', public.admin_upload('lead', tests.rows(
  '{"area":"testabad","patch":{"name":"Bismillah Store","phone":"0300 7654321","tags":["Big"],"source":"field_visit"}}',
  '{"patch":{"name":"Madina Store","phone":"3007654322"}}',
  '{"patch":{"name":"Bad Number","phone":"12345"}}',
  '{"area":"Nowhere","patch":{"name":"Far Store"}}',
  '{"patch":{"name":"Already Here","phone":"+923120006644"}}'
), '20000000-0000-4000-8000-000000000001', 'dukans.xlsx', 5, true, tests.id('scout'));
select is(tests.state('leads', 1), 'new', 'a new lead');
select is((tests.lead('Bismillah Store')).phone::text, '+923007654321', 'with its number in one shape');
select is((tests.lead('Madina Store')).phone::text, '+923007654322', 'also when Excel dropped the zero');
select is((tests.lead('Bismillah Store')).assigned_to, tests.id('scout'), 'given to a colleague');
select is(tests.told('scout'), 'crm.assigned_many', 'who hears of it once');
select is(tests.state('leads', 3, 'detail'), 'phone', 'a wrong number is said');
select is(tests.state('leads', 4, 'error'), 'no_such_area', 'an unknown area too');
select is(tests.state('leads', 5, 'error'), 'on_tezdukan', 'a dukan that is here already is no lead');
select tests.later();
insert into answers select 'more', public.admin_upload('lead', tests.rows(
  '{"patch":{"name":"Bismillah Store","phone":"03007654321","tags":["Near"]}}', '{"patch":{"name":"Madina Store","phone":"03007654322"}}'
), '20000000-0000-4000-8000-000000000002', 'dukans2.xlsx', 2, true, tests.id('hunter'));
select is((tests.lead('Bismillah Store')).tags, array['Big', 'Near'], 'tags of a file are added');
select is((tests.lead('Bismillah Store')).assigned_to, tests.id('scout'), 'and nobody loses their lead');
select is(tests.state('more', 2), 'same', 'a row that changes nothing is said to');
select tests.later();
insert into answers select 'leads_back', public.admin_undo_upload('20000000-0000-4000-8000-000000000001');
select is((select a ->> 'kept' from answers where name = 'leads_back'), '1', 'a lead changed since stays');
select ok((tests.lead('Bismillah Store')).is_active and not (tests.lead('Madina Store')).is_active, 'the other goes');

select * from finish();
rollback;
