-- Files for Excel are on record, and the support desk's own list.
begin;
create extension if not exists pgtap with schema extensions;
\ir helpers/setup.psql

select plan(40);

-- Files are for owners until they say otherwise (48_panel_security); here the desks may take them.
select tests.security_rule('{"files": "desks"}');

select tests.create_user('owner', '+923411110001', 'Owner One');
select tests.create_user('clerk', '+923411110002', 'Clerk Two');
select tests.create_user('writer', '+923411110003', 'Writer Three');
select tests.create_user('helper', '+923411110004', 'Helper Four');
select tests.create_user('keeper', '+923411110005', 'Keeper Five');
select tests.create_user('buyer', '+923411110006', 'Buyer Six');
select tests.create_user('friend', '+923411110007', 'Friend Seven');
select tests.make_admin('owner');
insert into public.user_roles (user_id, role, desks) values
  (tests.id('clerk'), 'support', array['money']),
  (tests.id('writer'), 'support', array['catalog']),
  (tests.id('helper'), 'support', array['support']);
select tests.make_shop('corner_mart', 'keeper');

-- ---------------------------------------------------------------------------------------------
-- 1. Files
-- ---------------------------------------------------------------------------------------------
select tests.authenticate_as('owner');
select lives_ok($$select public.admin_file_taken('people', 120)$$, 'an owner may take the customers');
select is(
  (select x ->> 'action' from jsonb_array_elements(public.admin_activity('people', null, tests.id('owner'))) x limit 1),
  'file.taken', 'and it is in the log'
);
select is(
  (select x -> 'after' from jsonb_array_elements(public.admin_activity('people', null, tests.id('owner'))) x limit 1),
  '{"file": "people", "rows": 120}'::jsonb, 'with the list and how many lines it had'
);
select is(
  (select x ->> 'undo' from jsonb_array_elements(public.admin_activity('people', null, tests.id('owner'))) x limit 1),
  'no', 'a file that was taken cannot be un-taken'
);
select throws_ok($$select public.admin_file_taken('everything', 1)$$, '22023', 'invalid_input', 'only the known lists');
select throws_ok($$select public.admin_file_taken('orders', -1)$$, '22023', 'invalid_input', 'a number of lines, not less than none');
select throws_ok($$select public.admin_file_taken('orders', null)$$, '22023', 'invalid_input', 'and never without one');

select tests.authenticate_as('clerk');
select lives_ok($$select public.admin_file_taken('money', 3)$$, 'the money desk may take the money');
select lives_ok(format('select public.admin_file_taken(%L, 9, %L)', 'dues', tests.id('corner_mart')), 'and the book of one dukan');
select is(
  (select x ->> 'shop_name' from jsonb_array_elements(public.admin_activity('money', tests.id('corner_mart'))) x limit 1),
  'Corner Mart', 'whose name is in the log'
);
select lives_ok($$select public.admin_file_taken('days', 31)$$, 'and a report');
select throws_ok($$select public.admin_file_taken('people', 1)$$, '42501', 'not_allowed', 'but not the customers');

select tests.authenticate_as('writer');
select lives_ok($$select public.admin_file_taken('products', 53)$$, 'the catalog desk may take the products');
select throws_ok($$select public.admin_file_taken('money', 1)$$, '42501', 'not_allowed', 'but not the money');

select tests.authenticate_as('buyer');
select throws_ok($$select public.admin_file_taken('products', 1)$$, '42501', 'not_allowed', 'a customer may take nothing');

-- ---------------------------------------------------------------------------------------------
-- 2. The support desk
-- ---------------------------------------------------------------------------------------------
select public.send_chat_message(public.open_conversation('support'), 'Where is my order?');
select tests.authenticate_as('friend');
select public.send_chat_message(public.open_conversation('support'), 'I want my money back');
select tests.authenticate_as('keeper');
select public.send_chat_message(public.open_conversation('support', tests.id('corner_mart')), 'My printer does not work');

select tests.clear_authentication();
select tests.remember('buyer_chat', c.id) from public.conversations c where c.user_id = tests.id('buyer');
select tests.remember('friend_chat', c.id) from public.conversations c where c.user_id = tests.id('friend');
select tests.remember('keeper_chat', c.id) from public.conversations c where c.shop_id = tests.id('corner_mart');
-- Two of them asked for a person, the dukan first.
update public.conversations set support_mode = 'team', last_message_at = now() - interval '3 hours' where id = tests.id('keeper_chat');
update public.conversations set support_mode = 'team', last_message_at = now() - interval '1 hour' where id = tests.id('friend_chat');
insert into public.support_cases (conversation_id, waiting_since) values
  (tests.id('keeper_chat'), now() - interval '3 hours'), (tests.id('friend_chat'), now() - interval '1 hour');

select tests.authenticate_as('helper');
select is(public.admin_badges() ->> 'support', '2', 'the menu counts chats that wait for a person, not those the assistant answers');
select is(
  (select jsonb_agg(x -> 'counterpart' ->> 'name') from jsonb_array_elements(public.admin_chats() -> 'rows') x),
  '["Corner Mart", "Friend Seven"]'::jsonb, 'who waits longest comes first'
);
select is(public.admin_chats() -> 'counts', '{"all": 3, "tez": 1, "done": 0, "waiting": 2, "answered": 0}'::jsonb, 'each list with its number');
select is(
  public.admin_chats(null, 'tez') -> 'rows' -> 0 ->> 'id', tests.id('buyer_chat')::text, 'the assistant has the third'
);
select is(public.admin_chats('printer', 'all') -> 'total', '1'::jsonb, 'found by its words');
select is(public.admin_chats('0341 1110007', 'all') -> 'rows' -> 0 ->> 'id', tests.id('friend_chat')::text, 'or by a phone number');
select is(public.admin_chats('Corner', 'all') -> 'total', '1'::jsonb, 'or by the name of a dukan');

select public.send_chat_message(tests.id('friend_chat'), 'Let me look', p_as => 'staff');
select is(public.admin_chats(null, 'answered') -> 'rows' -> 0 ->> 'id', tests.id('friend_chat')::text, 'an answer moves it');

select lives_ok(format('select public.admin_finish_chat(%L)', tests.id('friend_chat')), 'the desk can finish a chat');
select is(public.admin_chats() -> 'counts' ->> 'done', '1', 'it is done');
select is(
  (select x ->> 'name' from jsonb_array_elements(public.admin_activity('support')) x where x ->> 'action' = 'chat.finished'),
  'Friend Seven', 'and in the log'
);
select tests.authenticate_as('friend');
select public.send_chat_message(tests.id('friend_chat'), 'One more thing');
select tests.authenticate_as('helper');
select is(
  public.admin_chats(null, 'tez') -> 'counts' ->> 'tez', '2', 'writing again opens it, with the assistant answering'
);
select throws_ok(format('select public.admin_finish_chat(%L)', gen_random_uuid()), 'P0002', 'not_found', 'only a chat that is there');

select tests.authenticate_as('clerk');
select throws_ok('select public.admin_chats()', '42501', 'not_allowed', 'the money desk does not read chats');
select throws_ok(format('select public.admin_finish_chat(%L)', tests.id('keeper_chat')), '42501', 'not_allowed', 'or finish them');
select is(public.admin_badges() ->> 'support', '0', 'and has no number for them');

-- ---------------------------------------------------------------------------------------------
-- 3. A new password
-- ---------------------------------------------------------------------------------------------
select throws_ok(format('select public.admin_new_password(%L)', tests.id('buyer')), '42501', 'not_allowed', 'the money desk may not give passwords');
select tests.authenticate_as('owner');
select lives_ok(format('select public.admin_new_password(%L)', tests.id('buyer')), 'an owner may');
select is(
  (select count(*)::integer from jsonb_array_elements(public.admin_activity('people')) x where x ->> 'action' = 'person.password'),
  0, 'asking whether it is allowed is not written down'
);
select lives_ok(format('select public.admin_new_password(%L, true)', tests.id('buyer')), 'doing it is');
select is(
  (select x ->> 'name' from jsonb_array_elements(public.admin_activity('people')) x where x ->> 'action' = 'person.password'),
  'Buyer Six', 'with the name'
);
select throws_ok(format('select public.admin_new_password(%L)', tests.id('clerk')), '55000', 'on_the_team', 'never for someone on the team');
select throws_ok(format('select public.admin_new_password(%L)', tests.id('owner')), '55000', 'on_the_team', 'nor for an owner');
select throws_ok(format('select public.admin_new_password(%L)', gen_random_uuid()), 'P0002', 'person_not_found', 'only for a person who is there');
select tests.authenticate_as('buyer');
select is(
  (select count(*)::integer from public.notifications n where n.data ->> 'event' = 'account.password'), 1, 'and the person is told'
);

select * from finish();
rollback;
