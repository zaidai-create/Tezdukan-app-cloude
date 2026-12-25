-- Customer care: who sees which chat, how a case follows its chat, duty, stars, the help centre.
begin;
create extension if not exists pgtap with schema extensions;
\ir helpers/setup.psql

select plan(93);

select tests.create_user('owner', '+923411170001', 'Owner One');
select tests.create_user('amna', '+923411170002', 'Amna Two');
select tests.create_user('bilal', '+923411170003', 'Bilal Three');
select tests.create_user('clerk', '+923411170004', 'Clerk Four');
select tests.create_user('editor', '+923411170005', 'Editor Five');
select tests.create_user('keeper', '+923411170006', 'Keeper Six');
select tests.create_user('buyer', '+923411170007', 'Buyer Seven');
select tests.create_user('friend', '+923411170008', 'Friend Eight');
select tests.create_user('third', '+923411170009', 'Third Nine');
select tests.make_admin('owner');
-- Only the people of this test are on the team.
update public.user_roles set revoked_at = now() where user_id not in (select tests.id('owner'));
insert into public.user_roles (user_id, role, desks) values
  (tests.id('amna'), 'support', array['support']),
  (tests.id('bilal'), 'support', array['support']),
  (tests.id('clerk'), 'support', array['money']),
  (tests.id('editor'), 'support', array['control']);
select tests.make_shop('corner_mart', 'keeper');

-- Reads for the test itself, past row security.
create function tests.the_case(p_chat text) returns public.support_cases
language sql stable security definer set search_path = '' as $$
  select k from public.support_cases k where k.conversation_id = tests.id(p_chat)
   order by (k.closed_at is null) desc, k.closed_at desc, k.created_at desc limit 1
$$;
create function tests.told(p_user text, p_event text) returns integer
language sql stable security definer set search_path = '' as $$
  select count(*)::integer from public.notifications n where n.user_id = tests.id(p_user) and n.data ->> 'event' = p_event
$$;
create function tests.seen(p_view text) returns text
language sql stable set search_path = '' as $$
  select coalesce(string_agg(x -> 'counterpart' ->> 'name', ', '), '')
    from jsonb_array_elements(public.admin_care_chats(p_view) -> 'rows') x
$$;
grant usage on schema tests to authenticated;
grant execute on all functions in schema tests to authenticated;

-- ---------------------------------------------------------------------------------------------
-- 1. The help centre
-- ---------------------------------------------------------------------------------------------
select tests.authenticate_anon();
select ok((select count(*) from public.help_questions) >= 40, 'visitors can read the help questions');
select ok((select count(*) from public.care_topics) >= 8, 'and their topics');
select tests.clear_authentication();
select is(
  (select count(*)::integer from public.help_questions
    where question_ur is null or question_roman is null or answer_ur is null or answer_roman is null),
  0, 'every first answer is there in Urdu and Roman Urdu too'
);
select tests.remember('question', q.id) from public.help_questions q where q.question = 'How do I place an order?';

select tests.authenticate_as('editor');
select lives_ok(
  format('select public.admin_change(%L, %L, %L)', 'entity', jsonb_build_object('entity', 'question', 'id', tests.id('question')), '{"is_published": false}'),
  'the control desk can take a question off'
);
select tests.authenticate_anon();
select is((select count(*)::integer from public.help_questions where id = tests.id('question')), 0, 'and visitors no longer see it');
select tests.authenticate_as('editor');
select is(
  (select x ->> 'name' from jsonb_array_elements(public.admin_activity('control')) x where x ->> 'action' = 'question.saved' limit 1),
  'How do I place an order?', 'the log says which one'
);
select lives_ok(
  format('select public.admin_change(%L, %L, %L)', 'entity', jsonb_build_object('entity', 'question', 'id', tests.id('question')), '{"is_published": true}'),
  'and put it back'
);
select throws_ok(
  $$select public.admin_change('entity', '{"entity": "question"}', '{"question": "Where are you?", "answer": "In Hyderabad."}')$$,
  '22023', 'invalid_input', 'a question needs its topic'
);
select lives_ok(
  $$select public.admin_change('entity', '{"entity": "topic"}', '{"name": "Ramzan timings", "icon": "help"}')$$, 'a new topic'
);
select throws_ok(
  $$select public.admin_change('entity', '{"entity": "topic"}', '{"name": "Party", "icon": "balloon"}')$$,
  '22023', 'invalid_input', 'with a picture we have'
);
select tests.authenticate_as('amna');
select throws_ok(
  format('select public.admin_change(%L, %L, %L)', 'entity', jsonb_build_object('entity', 'question', 'id', tests.id('question')), '{"is_published": false}'),
  '42501', 'not_allowed', 'the support desk reads the help questions but does not publish'
);
select lives_ok(
  $$select public.admin_change('entity', '{"entity": "reply"}', '{"title": "Eid greeting", "body": "Eid Mubarak!"}')$$,
  'it writes its own ready answers'
);
select is(jsonb_typeof(public.admin_help() -> 'replies'), 'array', 'and reads all of them');
select tests.authenticate_as('clerk');
select throws_ok('select public.admin_help()', '42501', 'not_allowed', 'the money desk has no part in it');

select tests.authenticate_as('buyer');
select lives_ok(format('select public.rate_help(%L, true)', tests.id('question')), 'a person can say an answer helped');
select lives_ok(format('select public.rate_help(%L, false)', tests.id('question')), 'and change their mind');
select throws_ok(format('select public.rate_help(%L, true)', gen_random_uuid()), 'P0002', 'not_found', 'only for a question that is there');
select is((select count(*)::integer from public.support_replies), 0, 'customers never see the ready answers');
select tests.authenticate_as('amna');
select is(
  (select jsonb_build_object('yes', x -> 'helped', 'no', x -> 'not_helped')
     from jsonb_array_elements(public.admin_help() -> 'questions') x where x ->> 'id' = tests.id('question')::text),
  '{"yes": 0, "no": 1}'::jsonb, 'one word per person counts'
);

-- ---------------------------------------------------------------------------------------------
-- 2. A case opens with the chat, and everybody free to take it sees it
-- ---------------------------------------------------------------------------------------------
select tests.authenticate_as('buyer');
select public.send_chat_message(public.open_conversation('support'), 'Where is my order?');
select tests.clear_authentication();
select tests.remember('buyer_chat', c.id) from public.conversations c where c.user_id = tests.id('buyer');
select is((tests.the_case('buyer_chat')).id, null, 'while the assistant answers there is no case');
select public.note_support_topic(tests.id('buyer_chat'), private.topic_of('delivery'));

select tests.authenticate_as('amna');
select is(tests.seen('tez'), 'Buyer Seven', 'the team can look at a chat the assistant has');
select tests.authenticate_as('buyer');
select public.request_support_team(tests.id('buyer_chat'));
select tests.clear_authentication();
select is(
  (select jsonb_build_object('about', t.key, 'who', k.assigned_to, 'waits', k.waiting_since is not null, 'by', k.opened_by)
     from tests.the_case('buyer_chat') k join public.care_topics t on t.id = k.topic_id),
  '{"about": "delivery", "who": null, "waits": true, "by": "person"}'::jsonb,
  'asking for the team opens a case, with the topic the assistant noted'
);
select is(
  tests.told('amna', 'support.team_requested') + tests.told('bilal', 'support.team_requested') + tests.told('owner', 'support.team_requested'),
  3, 'with nobody on duty the whole desk hears about it'
);
select is(tests.told('clerk', 'support.team_requested'), 0, 'but no other desk');

select tests.authenticate_as('friend');
select public.send_chat_message(public.open_conversation('support'), 'I want my money back');
select public.request_support_team(public.open_conversation('support'));
select tests.authenticate_as('keeper');
select public.send_chat_message(public.open_conversation('support', tests.id('corner_mart')), 'My printer does not work');
select public.request_support_team(public.open_conversation('support', tests.id('corner_mart')));
select tests.clear_authentication();
select tests.remember('friend_chat', c.id) from public.conversations c where c.user_id = tests.id('friend');
select tests.remember('keeper_chat', c.id) from public.conversations c where c.shop_id = tests.id('corner_mart') and c.kind = 'support';
update public.support_cases set waiting_since = now() - interval '9 minutes' where conversation_id = tests.id('buyer_chat');
update public.support_cases set waiting_since = now() - interval '5 minutes' where conversation_id = tests.id('friend_chat');
select tests.remember('buyer_case', (tests.the_case('buyer_chat')).id);
select tests.remember('friend_case', (tests.the_case('friend_chat')).id);
select tests.remember('keeper_case', (tests.the_case('keeper_chat')).id);

select tests.authenticate_as('amna');
select is(tests.seen('waiting'), 'Buyer Seven, Friend Eight, Corner Mart', 'who waits longest comes first');
select lives_ok(
  format('select public.admin_change(%L, %L, %L)', 'entity', jsonb_build_object('entity', 'case', 'id', tests.id('keeper_case')), '{"priority": "urgent"}'),
  'a chat can be marked urgent'
);
select is(tests.seen('waiting'), 'Corner Mart, Buyer Seven, Friend Eight', 'and goes to the top');
select is(tests.seen('free'), 'Corner Mart, Buyer Seven, Friend Eight', 'nobody has any of them yet');
select is(public.admin_badges() ->> 'support', '3', 'the menu counts them');

-- ---------------------------------------------------------------------------------------------
-- 3. The first to answer has the chat; colleagues no longer see it, owners do
-- ---------------------------------------------------------------------------------------------
select public.send_chat_message(tests.id('buyer_chat'), 'Let me look', p_as => 'staff');
select tests.clear_authentication();
select is(
  (select jsonb_build_object('who', k.assigned_to, 'first', k.answered_by, 'answered', k.answered_at is not null, 'waits', k.waiting_since)
     from tests.the_case('buyer_chat') k),
  jsonb_build_object('who', tests.id('amna'), 'first', tests.id('amna'), 'answered', true, 'waits', null),
  'whoever answers first has the case'
);
select is(tests.told('amna', 'support.assigned'), 0, 'and needs no message about it');
select tests.authenticate_as('amna');
select is(tests.seen('mine'), 'Buyer Seven', 'it is one of theirs');
select tests.authenticate_as('bilal');
select is(tests.seen('waiting') || '/' || (public.admin_care_chats('all') ->> 'total'), 'Corner Mart, Friend Eight/2', 'a colleague no longer has it in any list');
select is(public.admin_badges() ->> 'support', '2', 'nor in the number');
select is(tests.row_count(format('select 1 from public.chat_messages where conversation_id = %L', tests.id('buyer_chat'))), 0, 'and cannot read its messages');
select is(tests.row_count(format('select 1 from public.conversations where id = %L', tests.id('buyer_chat'))), 0, 'or the chat itself');
select is(tests.row_count(format('select 1 from public.support_cases where conversation_id = %L', tests.id('buyer_chat'))), 0, 'or its case');
select throws_ok(format('select public.conversation_detail(%L, p_as => %L)', tests.id('buyer_chat'), 'staff'), 'P0002', 'conversation_not_found', 'or open it');
select throws_ok(format('select public.send_chat_message(%L, %L, p_as => %L)', tests.id('buyer_chat'), 'Hello', 'staff'), 'P0002', 'conversation_not_found', 'or write in it');
select throws_ok(format('select public.admin_care_chat(%L)', tests.id('buyer_chat')), 'P0002', 'not_found', 'or see who has it');
select throws_ok(format('select public.admin_finish_chat(%L)', tests.id('buyer_chat')), 'P0002', 'not_found', 'or finish it');
select throws_ok(
  format('select public.admin_change(%L, %L, %L)', 'entity', jsonb_build_object('entity', 'case', 'id', tests.id('buyer_case')), jsonb_build_object('assigned_to', tests.id('bilal'))),
  'P0002', 'not_found', 'or take it away'
);
select is(public.admin_person(tests.id('buyer')) ->> 'support_id', null, 'the page of the person does not point to it either');
select tests.authenticate_as('owner');
select is(public.admin_care_chats('all') ->> 'total', '3', 'an owner sees every chat');
select isnt(public.conversation_detail(tests.id('buyer_chat'), p_as => 'staff'), null, 'and can open each');
select is(public.admin_care_chats('all', p_who => tests.id('amna')) ->> 'total', '1', 'or only those of one employee');
select is(public.admin_care_chats('all', p_topic => (select id from public.care_topics where key = 'delivery')) ->> 'total', '1', 'or of one topic');

-- "Everyone sees everything" is a rule the owner can choose.
select public.admin_change('setting', '{"key": "care"}', '{"see_all": true}');
select tests.authenticate_as('bilal');
select is(tests.seen('mine') || '/' || (public.admin_care_chats('all') ->> 'total'), '/3', 'with the rule on, colleagues see each other''s chats');
select throws_ok(
  $$select public.admin_change('setting', '{"key": "care"}', '{"see_all": true}')$$, '42501', 'not_allowed', 'an employee cannot change that rule'
);
select tests.authenticate_as('owner');
select public.admin_change('setting', '{"key": "care"}', '{"see_all": false}');

-- ---------------------------------------------------------------------------------------------
-- 4. Handing a chat over
-- ---------------------------------------------------------------------------------------------
select tests.authenticate_as('amna');
select throws_ok(
  format('select public.admin_change(%L, %L, %L)', 'entity', jsonb_build_object('entity', 'case', 'id', tests.id('buyer_case')), jsonb_build_object('assigned_to', tests.id('clerk'))),
  '22023', 'invalid_input', 'only to someone of the support desk'
);
select tests.clear_authentication();
create temp table handed (undo uuid);
grant all on handed to authenticated;
select tests.authenticate_as('amna');
insert into handed select (public.admin_change(
  'entity', jsonb_build_object('entity', 'case', 'id', tests.id('buyer_case')),
  jsonb_build_object('assigned_to', tests.id('bilal'), 'note', 'She wants a call after 5')
) ->> 'undo')::uuid;
select tests.clear_authentication();
select is(tests.told('bilal', 'support.assigned'), 1, 'the one who gets it is told');
select is(
  (select jsonb_build_object('by', n.data ->> 'by', 'note', n.data ->> 'note', 'name', n.data ->> 'name')
     from public.notifications n where n.user_id = tests.id('bilal') and n.data ->> 'event' = 'support.assigned'),
  '{"by": "Amna Two", "note": "She wants a call after 5", "name": "Buyer Seven"}'::jsonb, 'by whom, about whom, and with the note'
);
select tests.authenticate_as('bilal');
select is(
  (select jsonb_build_object('note', x ->> 'note', 'by', x -> 'handed_by' ->> 'name') from (select public.admin_care_chat(tests.id('buyer_chat')) -> 'case' as x) y),
  '{"note": "She wants a call after 5", "by": "Amna Two"}'::jsonb, 'the note is beside the chat'
);
select tests.authenticate_as('amna');
select is(tests.seen('mine'), '', 'the one who gave it away no longer has it');
select lives_ok('select public.admin_undo((select undo from handed))', 'but can take that back right away');
select is(tests.seen('mine'), 'Buyer Seven', 'and has it again');
select tests.clear_authentication();
select is((tests.the_case('buyer_chat')).note, null, 'the note was for the other one');

-- ---------------------------------------------------------------------------------------------
-- 5. On duty
-- ---------------------------------------------------------------------------------------------
select tests.authenticate_as('buyer');
select throws_ok('select public.admin_duty(true)', '42501', 'not_allowed', 'a customer has no duty');
select tests.authenticate_as('amna');
select is(public.admin_duty(true) -> 'on', 'true'::jsonb, 'an employee goes on duty');
select lives_ok('select public.admin_duty(true)', 'twice is once');
select is(tests.row_count('select 1 from public.care_shifts where ended_at is null'), 1, 'one open shift');
select tests.authenticate_as('third');
select public.send_chat_message(public.open_conversation('support'), 'Hello?');
select public.request_support_team(public.open_conversation('support'));
select tests.clear_authentication();
select tests.remember('third_chat', c.id) from public.conversations c where c.user_id = tests.id('third');
select is(
  tests.told('amna', 'support.team_requested') || '/' || tests.told('bilal', 'support.team_requested'), '4/3',
  'a new chat rings only for those on duty'
);
select is((tests.the_case('third_chat')).assigned_to, null, 'with the rule "anyone" nobody gets it by themselves');

-- In turn: the one on duty with the fewest open chats.
select tests.authenticate_as('owner');
select public.admin_change('setting', '{"key": "care"}', '{"share": "turn"}');
select tests.authenticate_as('bilal');
select public.admin_duty(true);
select tests.clear_authentication();
select is(
  (select string_agg(distinct p.full_name, ', ') from public.support_cases k join public.profiles p on p.id = k.assigned_to where k.closed_at is null),
  'Amna Two, Bilal Three', 'going on duty in turn hands out what was waiting'
);
select is((select count(*)::integer from public.support_cases where closed_at is null and assigned_to is null), 0, 'nothing is left over');
select is(
  (select max(n) - min(n) from (select count(*)::integer as n from public.support_cases where closed_at is null group by assigned_to) x), 0,
  'and both have as many'
);

-- Going home gives back what waits, keeps what is answered.
select tests.authenticate_as('bilal');
select ok((public.admin_duty(false) ->> 'freed')::integer > 0, 'going off duty gives the waiting chats back');
select tests.clear_authentication();
select is(
  (select count(*)::integer from public.support_cases where closed_at is null and waiting_since is not null and assigned_to = tests.id('amna')), 3,
  'and the one still there gets them'
);
update public.care_shifts set started_at = now() - interval '13 hours' where user_id = tests.id('amna') and ended_at is null;
select private.watch_chats();
select is(
  (select jsonb_build_object('hours', extract(epoch from ended_at - started_at) / 3600, 'itself', ended_by_itself) from public.care_shifts
    where user_id = tests.id('amna')),
  '{"hours": 12.0000000000000000, "itself": true}'::jsonb, 'a duty someone forgot ends after twelve hours'
);
select is((tests.the_case('buyer_chat')).assigned_to, tests.id('amna'), 'an answered chat stays with its helper');

-- ---------------------------------------------------------------------------------------------
-- 6. Nobody is forgotten
-- ---------------------------------------------------------------------------------------------
update public.user_roles set revoked_at = now() where user_id = tests.id('amna');
select is((select count(*)::integer from public.support_cases where assigned_to = tests.id('amna') and closed_at is null), 0, 'someone who leaves the team leaves the chats behind');
update public.user_roles set revoked_at = null where user_id = tests.id('amna');
insert into public.care_shifts (user_id) values (tests.id('bilal'));
update public.support_cases set assigned_to = tests.id('bilal'), waiting_since = now() - interval '16 minutes' where conversation_id = tests.id('friend_chat');
update public.support_cases set assigned_to = tests.id('bilal'), waiting_since = now() - interval '3 minutes' where conversation_id in (tests.id('third_chat'), tests.id('keeper_chat'));
select private.watch_chats();
select private.watch_chats();
select is(tests.told('bilal', 'support.late') || '/' || tests.told('amna', 'support.late'), '1/0', 'after 15 minutes the helper is reminded, once');
select is(tests.told('owner', 'support.very_late'), 0, 'the owner is not told yet');
update public.support_cases set waiting_since = now() - interval '50 minutes' where conversation_id = tests.id('friend_chat');
select private.watch_chats();
select private.watch_chats();
select is(tests.told('owner', 'support.very_late'), 1, 'after three times as long the owner is, once');
select tests.authenticate_as('bilal');
select is(
  (select x -> 'case' -> 'late' from jsonb_array_elements(public.admin_care_chats('waiting') -> 'rows') x where x ->> 'id' = tests.id('friend_chat')::text),
  'true'::jsonb, 'and the list marks it'
);

-- ---------------------------------------------------------------------------------------------
-- 7. The end, and the stars
-- ---------------------------------------------------------------------------------------------
select public.send_chat_message(tests.id('friend_chat'), 'We have called the dukan', p_as => 'staff');
select tests.authenticate_as('friend');
select throws_ok(format('select public.rate_support(%L, 5)', tests.id('friend_chat')), '55000', 'nothing_to_rate', 'no stars before it is finished');
select tests.authenticate_as('bilal');
select lives_ok(format('select public.admin_finish_chat(%L)', tests.id('friend_chat')), 'the helper finishes it');
select tests.authenticate_as('friend');
select is(public.conversation_detail(tests.id('friend_chat')) -> 'finished' ->> 'stars', null, 'the person is asked');
select isnt(public.conversation_detail(tests.id('friend_chat')) -> 'finished', 'null'::jsonb, 'in the chat');
select is((select count(*)::integer from public.support_cases), 0, 'without seeing the case behind it');
select throws_ok(format('select public.rate_support(%L, 6)', tests.id('friend_chat')), '22023', 'invalid_rating', 'one to five');
select lives_ok(format('select public.rate_support(%L, 4, %L)', tests.id('friend_chat'), ' Quick answer '), 'and gives four');
select tests.authenticate_as('buyer');
select throws_ok(format('select public.rate_support(%L, 1)', tests.id('friend_chat')), 'P0002', 'conversation_not_found', 'nobody else can');
select tests.clear_authentication();
select is(tests.told('friend', 'support.finished'), 1, 'they got one message about it');

-- Quiet for two days after an answer: it closes by itself, without a sound.
update public.support_cases set waiting_since = null, answered_at = now() where conversation_id = tests.id('buyer_chat');
update public.conversations set last_message_at = now() - interval '49 hours' where id = tests.id('buyer_chat');
select private.watch_chats();
select ok((tests.the_case('buyer_chat')).closed_at is not null, 'a chat gone quiet closes by itself');
select is(tests.told('buyer', 'support.finished'), 0, 'and nobody''s phone rings for that');

-- ---------------------------------------------------------------------------------------------
-- 8. How everyone did
-- ---------------------------------------------------------------------------------------------
select tests.authenticate_as('owner');
select is(
  (select jsonb_build_object('chats', x -> 'chats', 'stars', x -> 'stars', 'finished', x -> 'finished')
     from jsonb_array_elements(public.admin_care_team((now() at time zone 'Asia/Karachi')::date, (now() at time zone 'Asia/Karachi')::date) -> 'people') x
    where x ->> 'name' = 'Bilal Three'),
  '{"chats": 3, "stars": 4.00, "finished": 1}'::jsonb, 'the owner sees what each employee did'
);
select is(
  public.admin_care_team((now() at time zone 'Asia/Karachi')::date, (now() at time zone 'Asia/Karachi')::date) -> 'said' -> 0 ->> 'said',
  'Quick answer', 'and what people said'
);
select lives_ok($$select public.admin_file_taken('chats', 4)$$, 'and may take the file');
select is((public.admin_care_cases(current_date - 1, current_date + 1) ->> 'total')::integer, 4, 'with every case in it');
select tests.authenticate_as('amna');
select is(
  (select jsonb_agg(x ->> 'name') from jsonb_array_elements(public.admin_care_team((now() at time zone 'Asia/Karachi')::date, (now() at time zone 'Asia/Karachi')::date) -> 'people') x),
  '["Amna Two"]'::jsonb, 'an employee sees only their own line'
);
select throws_ok('select public.admin_care_cases(current_date, current_date)', '42501', 'not_allowed', 'and not the file');
select throws_ok('select public.admin_overview()', '42501', 'not_allowed', 'or the business in numbers');

select * from finish();
rollback;
