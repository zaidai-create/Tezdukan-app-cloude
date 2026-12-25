-- The CRM: leads and their stages, follow-ups and notes, customers in groups, coupons for chosen
-- people, reminders and results.
begin;
\ir helpers/setup.psql
select plan(125);

select tests.make_admin('boss');
select tests.create_user('seller', '+923110002233', 'Seller Sahib');
select tests.create_user('helper', '+923110002244', 'Helper Sahiba');
select tests.create_user('clerk', '+923110002255', 'Clerk Sahib');
select tests.create_user('grocer', '+923110003311', 'Grocer Bhai');
select tests.create_user('grocer2', '+923110003322', 'Second Grocer');
select tests.create_user('trader', '+923110003333', 'Trader Sahib');
select tests.create_user('shopper', '+923110004411', 'Shopper One');
select tests.create_user('regular', '+923110004422', 'Regular Two');
select tests.create_user('quiet', '+923110004433', 'Quiet Three');
select tests.create_user('gone', '+923110004444', 'Gone Four');
select tests.make_area('kohsar');
select tests.make_shop('kiryana');
insert into public.user_roles (user_id, role, desks) values
  (tests.id('seller'), 'support', array['crm']),
  (tests.id('helper'), 'support', array['support']),
  (tests.id('clerk'), 'support', array['growth']);
insert into public.storefront_settings (shop_id, is_live, min_order_paisa, delivery_fee_paisa, eta_minutes)
values (tests.id('kiryana'), true, 0, 3000, 25);
insert into public.shop_inventory (shop_id, name, selling_price_paisa, qty_on_hand, is_visible_online)
values (tests.id('kiryana'), 'Testo Chai 95 g', 50000, 90, true) returning tests.remember('chai', id);
select tests.make_address('home', 'shopper');
select tests.make_address('home2', 'regular');
update public.platform_settings set value = '{}'::jsonb;
update public.team_settings set value = '{}'::jsonb;
-- Another person's leads and follow-ups must not leak into this file.
update public.crm_leads set is_active = false;
update public.crm_tasks set is_active = false;

create function tests.lead(p_name text) returns public.crm_leads language sql security definer as $$
  select l.* from public.crm_leads l where l.name = p_name order by l.created_at desc limit 1
$$;
create function tests.moves(p_name text) returns text language sql security definer as $$
  select string_agg(n.data ->> 'to', ' ' order by array_position(array['contacted','visited','agreed','registered','live','lost'], n.data ->> 'to'))
    from public.crm_notes n join public.crm_leads l on l.id = n.lead_id where l.name = p_name and n.event = 'stage'
$$;
create function tests.told(p_user text, p_event text) returns integer language sql security definer as $$
  select count(*)::integer from public.notifications n where n.user_id = tests.id(p_user) and n.data ->> 'event' = p_event
$$;
create function tests.order_some(p_qty integer, p_address text) returns uuid language sql as $$
  select (public.place_customer_order(
    tests.id('kiryana'), jsonb_build_array(jsonb_build_object('inventory_id', tests.id('chai'), 'qty', p_qty)), tests.id(p_address)
  ) ->> 'id')::uuid
$$;
-- tests.remember() for someone who is signed in.
create function tests.keep(p_alias text, p_id uuid) returns uuid language sql security definer as $$ select tests.remember(p_alias, p_id) $$;
grant execute on all functions in schema tests to authenticated, anon;

-- Leads -------------------------------------------------------------------------------------------
select tests.authenticate_as('seller');
select lives_ok(
  format($$ select public.admin_save('lead', null, '{"name": "Bismillah General", "phone": "0311 0003311", "source": "field_visit",
    "area_id": "%s", "tags": ["  big  shop ", "Main Road", "BIG SHOP", ""], "expected_monthly_paisa": 5000000}') $$, tests.id('kohsar')),
  'the crm desk writes down a dukan it wants'
);
select is((tests.lead('Bismillah General')).phone::text, '+923110003311', 'the number is stored in one shape');
select is((tests.lead('Bismillah General')).tags, array['big shop', 'Main Road'], 'tags are tidied and have no doubles');
select is((tests.lead('Bismillah General')).stage, 'new', 'it starts as new');
select ok(public.admin_crm_tags('lead') @> '["big shop", "Main Road"]', 'its tags are offered to whoever types the next one');
select throws_ok($$ select public.admin_crm_tags('order') $$, '22023', 'invalid_input', 'only for what can have tags');
select throws_ok($$ select public.admin_save('lead', null, '{"name": "X"}') $$, '22023', 'invalid_input', 'a name of one letter is refused');
select throws_ok($$ select public.admin_save('lead', null, '{"name": "Wrong", "phone": "12345"}') $$, '22023', 'invalid_input', 'and a number that is none');
select throws_ok(
  $$ select public.admin_save('lead', null, '{"name": "Sneaky", "stage": "live"}') $$, '22023', 'invalid_input',
  'nobody can write a dukan into the last stage'
);
select lives_ok(
  $$ select public.admin_save('lead', (tests.lead('Bismillah General')).id, '{"stage": "agreed"}') $$, 'it is moved along the board'
);
select is((tests.lead('Bismillah General')).reached::integer, 4, 'the panel remembers how far it came');
select lives_ok(
  $$ select public.admin_save('lead', (tests.lead('Bismillah General')).id, '{"stage": "contacted"}') $$, 'dropped in the wrong column, put back at once'
);
select is((tests.lead('Bismillah General')).reached::integer, 2, 'which does not count as progress');
select throws_ok(
  $$ select public.admin_save('lead', (tests.lead('Bismillah General')).id, '{"stage": "registered"}') $$, '55000', 'invalid_transition',
  'only a registration makes it registered'
);
select throws_ok(
  $$ select public.admin_save('lead', (tests.lead('Bismillah General')).id, '{"stage": "lost"}') $$, '22023', 'invalid_input',
  'a lead that is given up needs a reason'
);
select lives_ok(
  $$ select public.admin_save('lead', (tests.lead('Bismillah General')).id, '{"stage": "lost", "lost_reason": "price"}') $$, 'with one it goes'
);
select is((tests.lead('Bismillah General')).reached::integer, 2, 'being given up is no progress either');
select is(
  (public.admin_undo((select l.id from public.admin_activity('crm', (tests.lead('Bismillah General')).id) a,
     jsonb_to_recordset(a) as l(id uuid, after jsonb) where l.after ->> 'stage' = 'lost')) ->> 'undone')::boolean,
  true, 'Undo brings it back'
);
select is((tests.lead('Bismillah General')).stage || ' ' || coalesce((tests.lead('Bismillah General')).lost_reason, '-'), 'contacted -', 'to where it was, without the reason');
select is(tests.told('helper', 'crm.assigned'), 0, 'nobody has been told anything yet');
select lives_ok(
  format($$ select public.admin_save('lead', (tests.lead('Bismillah General')).id, '{"assigned_to": "%s"}') $$, tests.id('helper')), 'it is given to a colleague'
);
select is(tests.told('helper', 'crm.assigned'), 1, 'who is told');

-- Who sees them -----------------------------------------------------------------------------------
select is(tests.row_count('select 1 from public.crm_leads where is_active'), 1, 'the crm desk reads leads');
select isnt(public.admin_areas(), null, 'and the areas they can be in');
select throws_ok($$ update public.crm_leads set stage = 'agreed' $$, '42501', null, 'but nobody writes them past the check and the log');
select tests.authenticate_as('helper');
select is(tests.row_count('select 1 from public.crm_leads'), 0, 'the support desk does not');
select throws_ok($$ select public.admin_leads() $$, '42501', 'not_allowed', 'the board is closed to it');
select throws_ok($$ select public.admin_save('lead', null, '{"name": "Mine"}') $$, '42501', 'not_allowed', 'and it adds none');
select tests.authenticate_as('shopper');
select is(
  tests.row_count('select 1 from public.crm_leads') + tests.row_count('select 1 from public.crm_tasks')
    + tests.row_count('select 1 from public.crm_notes') + tests.row_count('select 1 from public.crm_cards'), 0,
  'a customer sees nothing of the CRM'
);
select throws_ok($$ select public.admin_about('person', tests.id('shopper')) $$, '42501', 'not_allowed', 'not even what is written about them');
select tests.authenticate_anon();
select throws_ok($$ select 1 from public.crm_notes $$, '42501', null, 'a visitor cannot open the tables at all');

-- The pipeline moves by itself --------------------------------------------------------------------
select tests.authenticate_as('grocer');
select tests.keep('bismillah', (public.register_shop(
  'Bismillah General Store', '0311 0003311', 'Main Road, Kohsar', tests.id('kohsar'), 25.39, 68.36)).id);
select is((tests.lead('Bismillah General')).stage, 'registered', 'the dukan signs up with the same number and its lead follows');
select is((tests.lead('Bismillah General')).shop_id, tests.id('bismillah'), 'joined to it');
select tests.authenticate_as('boss');
select throws_ok(
  $$ select public.admin_save('lead', (tests.lead('Bismillah General')).id, '{"stage": "agreed"}') $$, '55000', 'invalid_transition',
  'from there it cannot be moved by hand'
);
select lives_ok($$ select public.admin_change('status', format('{"entity": "shop", "id": "%s"}', tests.id('bismillah'))::jsonb,
  '{"status": "rejected", "reason": "Photo is missing"}') $$, 'the registration is refused');
select is((tests.lead('Bismillah General')).stage, 'agreed', 'and the lead goes back a step');
select is((tests.lead('Bismillah General')).reached::integer, 5, 'though it did get as far as registering');
select is(
  (select n -> 'data' ->> 'why' from jsonb_array_elements(public.admin_about('lead', (tests.lead('Bismillah General')).id) -> 'notes') n
    where n -> 'data' ->> 'to' = 'agreed' and n -> 'data' ? 'why'),
  'Photo is missing', 'with the reason in its history'
);
select lives_ok($$ select public.admin_change('status', format('{"entity": "shop", "id": "%s"}', tests.id('bismillah'))::jsonb,
  '{"status": "approved"}') $$, 'the registration is approved after all');
select is((tests.lead('Bismillah General')).stage, 'live', 'so it is live');
select is(
  (select l ->> 'orders_30d' from jsonb_array_elements(public.admin_leads(p_stage => 'live') -> 'rows') l where l ->> 'name' = 'Bismillah General'),
  '0', 'the board says whether it is selling'
);

select tests.authenticate_as('grocer2');
select tests.keep('own', (public.register_shop(
  'Khud Aaya Store', '0311 0003322', 'Second Road, Kohsar', tests.id('kohsar'), 25.39, 68.36)).id);
select is(
  (select concat_ws(' ', l.stage, l.source, l.contact_name) from tests.lead('Khud Aaya Store') l), 'registered app Second Grocer',
  'a dukan that signs up in the app by itself is on the board too'
);
select tests.authenticate_as('trader');
select tests.keep('company', (public.register_organization(
  p_name => 'Naya Traders', p_phone => '0311 0003333', p_address_line => 'Market Road, Hyderabad', p_area_id => null, p_lat => 25.39, p_lng => 68.36)).id);
select is(
  (select concat_ws(' ', l.kind, l.stage) from tests.lead('Naya Traders') l), 'distributor registered', 'and so is a distributor'
);
select tests.authenticate_as('boss');
select lives_ok(
  format($$ select public.admin_save('shop', null, '{"name": "Team Mart", "phone": "0311 0009911", "address_line": "Third Road, Kohsar", "lat": 25.39, "lng": 68.36, "area_id": "%s"}') $$, tests.id('kohsar')),
  'a dukan the team adds itself'
);
select is((tests.lead('Team Mart')).id, null, 'does not become a lead');

-- What happened? ----------------------------------------------------------------------------------
select tests.authenticate_as('seller');
select lives_ok($$ select public.admin_save('lead', null, '{"name": "Madina Kiryana", "phone": "03110005566"}') $$, 'another lead');
select lives_ok(
  $$ select public.admin_crm_log('lead', (tests.lead('Madina Kiryana')).id, 'call', 'call_back', 'Busy, call after Asar',
       null, jsonb_build_object('kind', 'call', 'title', 'Call again', 'due_at', now() - interval '1 minute'), 'contacted') $$,
  'a call is written down with what comes next'
);
select is((tests.lead('Madina Kiryana')).stage, 'contacted', 'the lead moves in the same step');
select is(
  (select concat_ws('/', t ->> 'title', t ->> 'done_at') from jsonb_array_elements(public.admin_about('lead', (tests.lead('Madina Kiryana')).id) -> 'tasks') t),
  'Call again', 'the follow-up is waiting'
);
select is(
  (select l -> 'next' ->> 'title' from jsonb_array_elements(public.admin_leads() -> 'rows') l where l ->> 'name' = 'Madina Kiryana'),
  'Call again', 'its card on the board shows it'
);
select is((public.admin_leads() ->> 'late')::integer, 1, 'and that it is late');
select throws_ok($$ select public.admin_crm_log('lead', (tests.lead('Madina Kiryana')).id, 'note') $$, '22023', 'invalid_input', 'an empty note is refused');
select throws_ok(
  $$ select public.admin_crm_log('lead', (tests.lead('Madina Kiryana')).id, 'call', 'reached', null, null, '{"title": "Visit", "due_at": "tomorrow-ish"}') $$,
  '22023', 'invalid_input', 'and a follow-up without a real time'
);
select is(
  jsonb_array_length(public.admin_about('lead', (tests.lead('Madina Kiryana')).id) -> 'tasks'), 1, 'of which nothing stays behind'
);
select lives_ok(
  $$ select public.admin_crm_log('lead', (tests.lead('Madina Kiryana')).id, 'visit', 'interested', 'Wants to see the app',
       array(select (t ->> 'id')::uuid from jsonb_array_elements(public.admin_about('lead', (tests.lead('Madina Kiryana')).id) -> 'tasks') t),
       null, 'visited') $$,
  'the visit closes the follow-up'
);
select is(jsonb_array_length(public.admin_about('lead', (tests.lead('Madina Kiryana')).id) -> 'tasks'), 0, 'nothing is open any more');
select is(
  (select string_agg(coalesce(n ->> 'outcome', n ->> 'kind'), ' ' order by coalesce(n ->> 'outcome', n ->> 'kind'))
     from jsonb_array_elements(public.admin_about('lead', (tests.lead('Madina Kiryana')).id) -> 'notes') n),
  'call_back done interested system system system', 'the history has the calls, the follow-up done and the moves'
);

-- Follow-ups ---------------------------------------------------------------------------------------
select lives_ok(
  format($$ select public.admin_save('task', null, jsonb_build_object('person_id', '%s', 'title', 'Ask about the late order', 'due_at', now() - interval '2 hours')) $$, tests.id('shopper')),
  'a follow-up about a customer'
);
select lives_ok(
  format($$ select public.admin_save('task', null, jsonb_build_object('shop_id', '%s', 'title', 'Take new photos', 'kind', 'visit', 'due_at', now() + interval '3 days',
    'assigned_to', '%s')) $$, tests.id('kiryana'), tests.id('helper')),
  'and one about a dukan, for a colleague'
);
select throws_ok(
  $$ select public.admin_save('task', null, jsonb_build_object('title', 'About nobody', 'due_at', now())) $$, '22023', 'invalid_input',
  'a follow-up is always about someone'
);
select is((public.admin_followups('now') ->> 'total')::integer, 1, 'one is due');
select is(public.admin_followups('coming') -> 'rows' -> 0 -> 'about' ->> 'name', 'Kiryana', 'one is coming, with whom it is about');
select is((public.admin_followups('coming', true) ->> 'total')::integer, 0, 'but it is not mine');
select is((public.admin_badges() ->> 'crm')::integer, 1, 'the menu counts what is due and mine or nobody''s');
select tests.authenticate_as('helper');
select is((public.admin_followups('coming', true) ->> 'total')::integer, 1, 'the colleague finds it under theirs');
select is((public.admin_followups('done') ->> 'total')::integer, 0, 'and does not see follow-ups on leads');
select lives_ok(
  $$ select public.admin_save('task', (public.admin_followups('coming') -> 'rows' -> 0 ->> 'id')::uuid, jsonb_build_object('done_at', now())) $$, 'they tick it off'
);
select is(public.admin_followups('done') -> 'rows' -> 0 -> 'done_by' ->> 'name', 'Helper Sahiba', 'the list says who did it');
select tests.clear_authentication();
select is(tests.told('seller', 'crm.due'), 0, 'no reminder has gone out');
select is(private.crm_remind(), 1, 'the timed job finds the one that is due');
select is(tests.told('seller', 'crm.due'), 1, 'and reminds whoever wrote it down');
select is(private.crm_remind(), 0, 'once');

-- Tags, a keeper, notes about people ----------------------------------------------------------------
select tests.authenticate_as('helper');
select lives_ok($$ select public.admin_save('person_card', tests.id('shopper'), '{"tags": ["VIP", "vip ", "Kohsar"]}') $$, 'the support desk tags a customer');
select is(public.admin_about('person', tests.id('shopper')) -> 'tags', '["VIP", "Kohsar"]'::jsonb, 'the tags are there');
select is(public.admin_crm_tags('person'), '["Kohsar", "VIP"]'::jsonb, 'and offered for the next customer');
select is(public.admin_crm_tags('shop'), '[]'::jsonb, 'not for a dukan, which has words of its own');
select throws_ok($$ select public.admin_crm_tags('lead') $$, '42501', 'not_allowed', 'the tags of leads stay with the crm desk');
select lives_ok($$ select public.admin_crm_log('person', tests.id('shopper'), 'note', null, 'Prefers calls after 6') $$, 'and writes a note');
select tests.authenticate_as('clerk');
select throws_ok($$ select public.admin_about('person', tests.id('shopper')) $$, '42501', 'not_allowed', 'the promotions desk does not read notes about people');
select throws_ok($$ select public.admin_crm_tags('person') $$, '42501', 'not_allowed', 'nor the words the team keeps about them');
select tests.authenticate_as('seller');
select throws_ok(
  $$ select public.admin_crm_drop_note((public.admin_about('person', tests.id('shopper')) -> 'notes' -> 0 ->> 'id')::uuid) $$, '42501', 'not_allowed',
  'someone else''s note cannot be taken away'
);
select tests.authenticate_as('helper');
select lives_ok($$ select public.admin_crm_drop_note((public.admin_about('person', tests.id('shopper')) -> 'notes' -> 0 ->> 'id')::uuid) $$, 'your own can');
select is(jsonb_array_length(public.admin_about('person', tests.id('shopper')) -> 'notes'), 0, 'it is gone from the page');
select throws_ok(
  $$ select public.admin_save('person_limits', tests.id('shopper'), '{"limits": "trusted"}') $$, '42501', 'not_allowed',
  'their order limits belong to another desk'
);

-- A customer's own order limits ----------------------------------------------------------------------
select tests.clear_authentication();
insert into public.team_settings (key, value) values ('limits', '{"order_paisa": 60000}') on conflict (key) do update set value = excluded.value;
select tests.authenticate_as('shopper');
select throws_ok($$ select tests.order_some(2, 'home') $$, '55000', 'order_too_big', 'the general limit holds');
select tests.authenticate_as('boss');
select lives_ok($$ select public.admin_save('person_limits', tests.id('shopper'), '{"limits": "trusted"}') $$, 'the team trusts this customer');
select tests.authenticate_as('shopper');
select isnt(tests.order_some(2, 'home'), null, 'who may order more');
select tests.authenticate_as('boss');
select lives_ok($$ select public.admin_save('person_limits', tests.id('shopper'), '{"limits": "own", "order_paisa": 150000, "open_orders": 1}') $$, 'or has limits of their own');
select tests.authenticate_as('shopper');
select throws_ok($$ select tests.order_some(1, 'home') $$, '55000', 'too_many_open', 'which are kept');
select tests.clear_authentication();
update public.team_settings set value = '{"gift_paisa": 20000}' where key = 'limits';

-- Coupons for chosen people ----------------------------------------------------------------------------
select tests.authenticate_as('helper');
select throws_ok($$ select public.admin_give_coupon(tests.id('shopper'), 30000, 30, 'Order came late') $$, '55000', 'over_your_limit', 'the support desk may not give more than the limit');
select throws_ok($$ select public.admin_give_coupon(tests.id('shopper'), 10000, 30, ' ') $$, '22023', 'reason_required', 'nor without saying why');
select lives_ok($$ select public.admin_give_coupon(tests.id('shopper'), 10000, 30, 'Order came late') $$, 'money off for a late order');
select is(tests.told('shopper', 'coupon.sorry'), 1, 'the customer gets the code');
select tests.clear_authentication();
select tests.remember('sorry', (select id from public.coupons where made_for = 'sorry' order by created_at desc limit 1));
create function tests.code(p_alias text) returns text language sql security definer as $$ select c.code from public.coupons c where c.id = tests.id(p_alias) $$;
grant execute on function tests.code(text) to authenticated;
select matches(tests.code('sorry'), '^MAAFI[A-Z0-9]{4}$', 'which is easy to read out');
select tests.authenticate_as('shopper');
select is(
  (select count(*)::integer from jsonb_array_elements(public.my_coupons(tests.id('kiryana'), 50000)) c where c ->> 'code' = tests.code('sorry')), 1,
  'they see it at checkout'
);
select is((public.check_coupon(tests.code('sorry'), tests.id('kiryana'), 50000) ->> 'discount_paisa')::integer, 10000, 'and it works');
select tests.authenticate_as('regular');
select is(
  (select count(*)::integer from jsonb_array_elements(public.my_coupons(tests.id('kiryana'), 50000)) c where c ->> 'code' = tests.code('sorry')), 0,
  'nobody else sees it'
);
select is(public.check_coupon(tests.code('sorry'), tests.id('kiryana'), 50000) ->> 'error', 'coupon_not_found', 'and for them it does not exist');
select is(tests.row_count('select 1 from public.coupon_people'), 0, 'nor do they see who has one');
select tests.authenticate_as('clerk');
select is(
  (select concat_ws('/', c ->> 'made_for', c ->> 'people', c -> 'person' ->> 'name') from jsonb_array_elements(public.admin_coupons()) c where c ->> 'code' = tests.code('sorry')),
  'sorry/1/Shopper One', 'the promotions desk sees whose it is'
);

-- Customers in groups --------------------------------------------------------------------------------------
select tests.clear_authentication();
create function tests.bought(p_user text, p_days integer, p_paisa bigint) returns void language sql security definer as $$
  insert into public.customer_orders (order_number, shop_id, customer_id, shop_name, customer_name, customer_phone, status, items_count, subtotal_paisa, total_paisa, delivery_address, created_at, delivered_at)
  select 'TEST-' || p_user || p_days, tests.id('kiryana'), tests.id(p_user), 'Kiryana', p_user, '+923110004499', 'delivered', 1, p_paisa, p_paisa, '{}'::jsonb,
         now() - make_interval(days => p_days), now() - make_interval(days => p_days)
$$;
update public.customer_orders set status = 'cancelled', cancelled_at = now() where customer_id = tests.id('shopper');
select tests.bought('shopper', 2, 50000);
select tests.bought('regular', d, 50000) from generate_series(1, 5) d;
select tests.bought('quiet', 20, 2000000);
select tests.bought('gone', 60, 50000);
create function tests.grp(p_user text) returns text language sql security definer as $$
  select f.grp from private.customer_facts() f where f.user_id = tests.id(p_user)
$$;
select is(
  concat_ws(' ', tests.grp('shopper'), tests.grp('regular'), tests.grp('quiet'), tests.grp('gone'), tests.grp('seller'), tests.grp('grocer')),
  'new regular quiet lost', 'everyone who shops is in one group; the team and dukandars are in none'
);
select tests.authenticate_as('boss');
select lives_ok($$ select public.admin_save_setting('customers', '{"vip_orders": 5}') $$, 'the team decides from when on someone is one of the best');
select is(
  (select g ->> 'people' from jsonb_array_elements(public.admin_groups() -> 'groups') g where g ->> 'group' = 'best')::integer >= 1, true,
  'and the groups follow at once'
);
select is(
  (select concat_ws('/', p ->> 'group', p ->> 'orders', p ->> 'spent_paisa', p -> 'shop' ->> 'name')
     from jsonb_array_elements(public.admin_group_people(p_query => 'Regular Two') -> 'rows') p),
  'best/5/250000/Kiryana', 'with what they bought and where'
);
select is((public.admin_group_people(p_tag => 'kohsar') ->> 'total')::integer, 1, 'a tag makes a group as well');

-- A message to a group ------------------------------------------------------------------------------------------
select tests.authenticate_as('seller');
select throws_ok(
  $$ select public.admin_message_group('quiet', null, 'Miss you', 'Come back', null, '{"amount_paisa": 10000, "days": 7}') $$, '42501', 'not_allowed',
  'the crm desk writes to customers but gives no money away'
);
select throws_ok($$ select public.admin_message_group(null, null, 'Hello', 'Everyone') $$, '22023', 'invalid_input', 'a group has to be chosen');
select throws_ok($$ select public.admin_message_group(null, 'no such tag', 'Hello', 'You') $$, '55000', 'nobody_there', 'with someone in it');
select tests.authenticate_as('boss');
select is(
  (public.admin_message_group(null, 'Kohsar', 'Shukriya', 'Rs 100 off today', '/', '{"amount_paisa": 10000, "days": 7, "min_order_paisa": 20000}') ->> 'sent')::integer,
  1, 'the owner sends one with a coupon'
);
select tests.clear_authentication();
select tests.remember('gift', (select id from public.coupons where made_for = 'group' order by created_at desc limit 1));
select is(
  (select n.body from public.notifications n where n.user_id = tests.id('shopper') and n.data ->> 'event' = 'broadcast' order by n.created_at desc limit 1),
  'Rs 100 off today · ' || tests.code('gift'), 'the code follows the words'
);
select tests.authenticate_as('regular');
select is(public.check_coupon(tests.code('gift'), tests.id('kiryana'), 50000) ->> 'error', 'coupon_not_found', 'and works only for the group');
select tests.authenticate_as('boss');
select is(
  (select concat_ws('/', b ->> 'tag', b ->> 'code', b ->> 'coupon_orders') from jsonb_array_elements(public.admin_broadcasts()) b where b ->> 'title' = 'Shukriya'),
  'Kohsar/' || tests.code('gift') || '/0', 'the message history shows the group, the code and the orders it brought'
);

-- Joining by hand, search, files, results ---------------------------------------------------------------------------
select tests.authenticate_as('seller');
select lives_ok($$ select public.admin_save('lead', null, '{"name": "Team Mart ka malik"}') $$, 'a lead without a number');
select tests.clear_authentication();
select tests.remember('team_mart', (select id from public.shops where name = 'Team Mart' order by created_at desc limit 1));
select tests.authenticate_as('seller');
select lives_ok($$ select public.admin_crm_join((tests.lead('Team Mart ka malik')).id, tests.id('team_mart')) $$, 'is joined to its dukan by hand');
select is((tests.lead('Team Mart ka malik')).stage, 'live', 'and is where the dukan is');
select throws_ok(
  $$ select public.admin_crm_join((tests.lead('Madina Kiryana')).id, tests.id('team_mart')) $$, '23505', 'already_exists', 'a dukan has one lead'
);
select is(
  (select r ->> 'status' from jsonb_array_elements(public.admin_find('Madina Kir')) r where r ->> 'kind' = 'lead'), 'visited',
  'the search box finds leads'
);
select is(
  (select r ->> 'title' from jsonb_array_elements(public.admin_find('Quiet Thr')) r where r ->> 'kind' = 'person'), 'Quiet Three',
  'and customers, whom the crm desk may look up before a call'
);
select is(public.admin_shop(tests.id('kiryana')) ->> 'id', tests.id('kiryana')::text, 'like the page of a dukan');
select is(
  (select count(*)::integer from public.profiles p where p.id = tests.id('quiet')), 0, 'while the tables themselves stay closed to it'
);
-- Files are for owners until they say otherwise (48_panel_security); here the desks may take them.
select tests.security_rule('{"files": "desks"}');
select lives_ok($$ select public.admin_file_taken('leads', 4) $$, 'taking the list as a file is noted');
select is(
  (select concat_ws('/', r ->> 'made', r ->> 'live', r ->> 'visits', r ->> 'calls')
     from public.admin_crm_results(private.pkt_today() - 6, private.pkt_today()) r),
  '5/2/1/1', 'the results count new leads, dukans that went live, visits and calls'
);
select is(
  (select string_agg(f ->> 'count', ' ') from jsonb_array_elements(public.admin_crm_results(private.pkt_today(), private.pkt_today()) -> 'funnel') f),
  '5 5 5 4 4 2', 'and how far they came'
);

-- An account that is deleted -------------------------------------------------------------------------------------------
select tests.clear_authentication();
insert into public.crm_notes (lead_id, kind, body) values ((tests.lead('Khud Aaya Store')).id, 'note', 'Second Grocer lives upstairs');
insert into public.crm_leads (name, contact_name, phone, note) values ('Purani Dukan', 'Gone Four', '+923110004444', 'Gone Four is the owner');
insert into public.crm_notes (lead_id, kind, body) values ((tests.lead('Purani Dukan')).id, 'note', 'Call Gone Four at night');
update public.customer_orders set customer_id = null where customer_id = tests.id('gone');
delete from auth.users where id = tests.id('gone');
select is(
  (select concat_ws('/', l.name, l.contact_name, l.phone::text, l.note) from tests.lead('Purani Dukan') l), 'Purani Dukan', 'leaves no name or number in a lead'
);
select is(
  (select string_agg(coalesce(n.body, n.event), ' ' order by n.event) from public.crm_notes n where n.lead_id = (tests.lead('Purani Dukan')).id and n.event <> 'made'),
  'forgotten', 'nor in the notes about it'
);

select * from finish();
rollback;
