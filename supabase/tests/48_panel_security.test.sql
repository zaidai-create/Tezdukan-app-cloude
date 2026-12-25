-- The control panel's own lock: password, then PIN, for one sign-in and for a while. While it is
-- closed the database treats the team like customers.
begin;
\ir helpers/setup.psql
select plan(109);

create function tests.pin_row(p_alias text) returns private.panel_pins language sql security definer set search_path = '' as $$
  select p from private.panel_pins p where p.user_id = tests.id(p_alias) $$;
create function tests.lock_row(p_alias text) returns private.panel_sessions language sql security definer set search_path = '' as $$
  select s from private.panel_sessions s where s.id = tests.id(p_alias) $$;
-- As if some time had passed since.
create function tests.age(p_alias text, p_by interval) returns void language sql security definer set search_path = '' as $$
  update private.panel_sessions set password_at = password_at - p_by, open_until = open_until - p_by, fresh_until = fresh_until - p_by
   where id = tests.id(p_alias) $$;
-- A token whose password was typed long ago.
create function tests.old_token(p_alias text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_set(current_setting('request.jwt.claims')::jsonb, '{amr,0,timestamp}',
    to_jsonb(floor(extract(epoch from now() - interval '30 days'))))::text, true) $$;
grant execute on all functions in schema tests to authenticated;

select tests.make_admin('owner');
select tests.make_admin('partner');
select tests.create_user('helper', '+923331114455', 'Helper');
select tests.create_user('buyer');
insert into public.user_roles (user_id, role, desks) values (tests.id('helper'), 'support', array['people', 'money']);
update auth.users set encrypted_password = extensions.crypt('Dukan-Pass-9', extensions.gen_salt('bf', 6))
 where id in (tests.id('owner'), tests.id('partner'), tests.id('helper'));
select tests.make_shop('mart', 'buyer');

-- 1. Locked: on the team, but nothing to see.
select tests.authenticate_as('owner', false);
select is(public.admin_lock() ->> 'step', 'new_pin', 'an owner without a PIN is asked to choose one');
select is(public.my_access() -> 'desks', '[]'::jsonb, 'no desk while the panel is locked');
select is(public.my_access() -> 'team', 'true'::jsonb, 'but still known as team');
select is(public.my_access() -> 'open', 'false'::jsonb, 'and the app knows it is locked');
select ok(exists (select 1 from public.my_role_contexts() c where c.role = 'admin' and c.member_role = 'admin'), 'the role stays in the menu');
select lives_ok($$ select public.switch_active_context('admin') $$, 'and may be chosen');
select throws_ok($$ select public.admin_overview('today') $$, '42501', 'panel_locked', 'the overview says it is locked');
select throws_ok($$ select public.admin_people() $$, '42501', 'panel_locked', 'and so do the customers');
select throws_ok($$ select public.admin_team() $$, '42501', 'panel_locked', 'and the team');
select throws_ok($$ select public.admin_change('setting', '{"key": "ordering"}', '{"customer_orders": false}') $$, '42501', 'panel_locked', 'nothing changes');
select throws_ok($$ select public.admin_touch(); select public.admin_security() $$, '42501', 'panel_locked', 'asking for more time does not open it');
select is_empty($$ select 1 from public.profiles where id <> tests.id('owner') $$, 'the tables show nobody else');
select is_empty($$ select 1 from public.user_roles where user_id <> tests.id('owner') $$, 'nor who else is on the team');
select throws_ok(format('insert into public.user_roles (user_id, role) values (%L, %L)', tests.id('buyer'), 'admin'), '42501', null, 'and nobody is made an owner');

-- 2. The first PIN.
select is(public.admin_unlock('4826') ->> 'error', 'new_pin', 'there is no PIN to open it with yet');
select is(public.admin_set_pin('12a4') ->> 'error', 'weak_pin', 'four digits');
select is(public.admin_set_pin('48261') ->> 'error', 'weak_pin', 'and not five');
select is(public.admin_set_pin('0000') ->> 'error', 'weak_pin', 'not 0000');
select is(public.admin_set_pin('1234') ->> 'error', 'weak_pin', 'not 1234');
select is(public.admin_set_pin('8765') ->> 'error', 'weak_pin', 'not backwards either');
select is(public.admin_set_pin('4848') ->> 'error', 'weak_pin', 'no pairs');
select is(public.admin_set_pin('1998') ->> 'error', 'weak_pin', 'no year');
select tests.old_token('owner');
select is(public.admin_lock() ->> 'step', 'password', 'with an old sign-in the password comes first');
select is(public.admin_set_pin('4826') ->> 'error', 'password', 'and no PIN is taken without it');
select is(public.admin_password('wrong') ->> 'error', 'wrong_password', 'a wrong password');
select is(public.admin_password('Dukan-Pass-9') ->> 'step', 'new_pin', 'the right one leads to the PIN');
create temporary table answers (name text primary key, answer jsonb) on commit drop;
grant all on answers to authenticated;
insert into answers values ('first', public.admin_set_pin('4826', null, null, repeat('a', 32), 'Chrome on Windows', '10.0.0.1'));
select is((select answer ->> 'step' from answers where name = 'first'), 'open', 'the first PIN opens the panel');
select matches((select answer ->> 'code' from answers where name = 'first'), '^[2-9A-Z]{4}-[2-9A-Z]{4}-[2-9A-Z]{4}$', 'and hands out a paper code');
select isnt((tests.pin_row('owner')).pin_hash, '4826', 'the PIN itself is kept nowhere');
select lives_ok($$ select public.admin_overview('today') $$, 'the overview opens');
select ok((public.my_access() ->> 'open')::boolean and jsonb_array_length(public.my_access() -> 'desks') = 10, 'with every desk of an owner');
select throws_ok($$ select * from private.panel_pins $$, '42501', null, 'nobody reads the hashes');
select tests.clear_authentication();
set local role service_role;
select throws_ok($$ select * from private.panel_pins $$, '42501', null, 'not even with the secret key');
reset role;
select is((select count(*)::integer from public.notifications where user_id = tests.id('partner') and data ->> 'event' = 'security.pin_set'), 1, 'the other owner hears of a first PIN');
select is((select count(*)::integer from public.notifications where user_id = tests.id('owner') and data ->> 'event' = 'security.pin_set_mine'), 1, 'and so does the person');
select ok(exists (select 1 from public.audit_logs where action = 'security.pin_set' and entity_id = tests.id('owner')), 'it is in the log');
select ok(not exists (select 1 from public.audit_logs where action like 'security.%' and coalesce(after, '{}')::text || metadata::text like '%4826%'), 'without the PIN');

-- 3. It closes by itself.
select tests.authenticate_as('owner');
select tests.age('owner', interval '10 minutes');
select is(public.admin_touch() ->> 'step', 'open', 'someone who is still there keeps it open');
select is((tests.lock_row('owner')).open_until, now() + interval '15 minutes', 'for another quarter of an hour');
select tests.age('owner', interval '16 minutes');
select is(public.admin_lock() ->> 'step', 'pin', 'left alone, it asks for the PIN');
select is(public.admin_touch() ->> 'step', 'pin', 'and a late tap does not open it again');
select throws_ok($$ select public.admin_overview('today') $$, '42501', 'panel_locked', 'the data is behind the lock again');
select is(public.admin_unlock('4827') ->> 'error', 'wrong_pin', 'a wrong PIN');
select is(public.admin_unlock('4826', repeat('a', 32)) ->> 'step', 'open', 'the right one opens it');
select is((tests.pin_row('owner')).fails, 0, 'and wrong tries are forgotten');
select tests.old_token('owner');
select tests.age('owner', interval '11 hours 55 minutes');
select is(public.admin_unlock('4826', repeat('a', 32)) ->> 'step', 'open', 'within twelve hours the PIN is enough');
select is((tests.lock_row('owner')).open_until, (tests.lock_row('owner')).password_at + interval '12 hours', 'but never longer than the password lasts');
select tests.age('owner', interval '10 minutes');
select is(public.admin_lock() ->> 'step', 'password', 'then the password again');
select is(public.admin_unlock('4826') ->> 'error', 'password', 'the PIN alone does not do');
select is(public.admin_password('Dukan-Pass-9') ->> 'step', 'pin', 'password first');
select is(public.admin_unlock('4826', repeat('a', 32)) ->> 'step', 'open', 'then the PIN');
select is(public.admin_lock_now() ->> 'step', 'pin', 'locked by hand');
select is(public.my_access() -> 'desks', '[]'::jsonb, 'nothing is left open');

-- 4. The PIN once more before what hurts most.
select is(public.admin_unlock('4826', repeat('a', 32)) ->> 'fresh', 'true', 'just typed');
select tests.age('owner', interval '6 minutes');
select is(public.admin_lock() ->> 'fresh', 'false', 'six minutes later it is not fresh');
select lives_ok($$ select public.admin_overview('today') $$, 'reading goes on');
select throws_ok($$ select public.admin_file_taken('people', 3) $$, '42501', 'pin_needed', 'a file wants the PIN');
select throws_ok($$ select public.admin_set_team('+923331114455', 'owner') $$, '42501', 'pin_needed', 'so does the team');
select throws_ok(format('insert into public.user_roles (user_id, role) values (%L, %L)', tests.id('buyer'), 'admin'), '42501', null, 'also straight into the table');
select throws_ok(format('select public.admin_record_due(%L, %L, 50000)', tests.id('mart'), 'payout'), '42501', 'pin_needed', 'money going out');
select throws_ok($$ select public.admin_change('setting', '{"key": "money"}', '{"commission_bps": 900}') $$, '42501', 'pin_needed', 'the commission');
select throws_ok($$ select public.admin_change('setting', '{"key": "security"}', '{"lock_minutes": 240}') $$, '42501', 'pin_needed', 'and the lock itself');
select throws_ok(format('select public.admin_new_password(%L)', tests.id('buyer')), '42501', 'pin_needed', 'a new password for somebody');
select throws_ok(format('select public.admin_reset_pin(%L)', tests.id('helper')), '42501', 'pin_needed', 'a colleague''s PIN');
select is(public.admin_unlock('4826', repeat('a', 32)) ->> 'fresh', 'true', 'typed again');
select lives_ok($$ select public.admin_file_taken('people', 3) $$, 'and the file is taken');
select lives_ok($$ select public.admin_change('setting', '{"key": "security"}', '{"lock_minutes": 10}') $$, 'and the rule saved');

-- 5. Guessing.
select tests.authenticate_as('owner');
select public.admin_unlock('1111'), public.admin_unlock('1112'), public.admin_unlock('1113');
select is(public.admin_unlock('1114') ->> 'left', '1', 'one try left');
select is(public.admin_unlock('1115') ->> 'error', 'too_many', 'the fifth closes the door');
select is(public.admin_unlock('4826') ->> 'error', 'too_many', 'even for the right PIN');
select is(public.admin_password('Dukan-Pass-9') ->> 'error', 'too_many', 'and the password');
select is(public.admin_set_pin('7391', '4826') ->> 'error', 'too_many', 'and a new PIN');
select is((tests.pin_row('owner')).locked_until, now() + interval '15 minutes', 'for a quarter of an hour');
select tests.clear_authentication();
select is((select count(*)::integer from public.notifications where user_id = tests.id('partner') and data ->> 'event' = 'security.too_many'), 1, 'the other owner is told');
update private.panel_pins set locked_until = now() where user_id = tests.id('owner');
select tests.authenticate_as('owner');
select public.admin_unlock('1111'), public.admin_unlock('1112'), public.admin_unlock('1113'), public.admin_unlock('1114'), public.admin_unlock('1115');
select is((tests.pin_row('owner')).locked_until, now() + interval '1 hour', 'the second time an hour');
select tests.clear_authentication();
update private.panel_pins set locked_until = null, fails = 0 where user_id = tests.id('owner');

-- 6. Another PIN, and a forgotten one.
select tests.authenticate_as('owner');
select is(public.admin_set_pin('7391', '1119') ->> 'error', 'wrong_pin', 'the old PIN has to be right');
select is(public.admin_set_pin('4826', '4826') ->> 'error', 'same_pin', 'the new one has to be new');
insert into answers values ('second', public.admin_set_pin('7391', '4826', null, repeat('a', 32)));
select is((select answer ->> 'ok' from answers where name = 'second'), 'true', 'changed');
select is(public.admin_set_pin('5937', null, (select answer ->> 'code' from answers where name = 'first')) ->> 'error', 'wrong_code', 'the first paper code is worth nothing now');
select is(public.admin_set_pin('5937', null, lower((select answer ->> 'code' from answers where name = 'second')), repeat('a', 32)) ->> 'ok', 'true', 'the newest one makes a new PIN');
select is(public.admin_unlock('5937', repeat('a', 32)) ->> 'ok', 'true', 'which opens the panel');
select tests.old_token('owner');
select tests.age('owner', interval '20 minutes');
select is(public.admin_set_pin('6048', null, 'AAAA-AAAA-AAAA') ->> 'error', 'password', 'paper goes with the password');

-- 7. Employees: devices, files and hours.
select tests.security_rule('{"approve_devices": true}');
select tests.authenticate_as('helper', false);
insert into answers values ('helper', public.admin_set_pin('6048', null, null, repeat('b', 32), 'Phone', '10.0.0.2'));
select is((select answer ->> 'error' from answers where name = 'helper'), 'device_waiting', 'a new device waits for an owner');
select is(public.my_access() -> 'desks', '[]'::jsonb, 'and sees nothing until then');
select tests.authenticate_as('owner');
select is(public.admin_unlock('5937', repeat('a', 32)) ->> 'ok', 'true', 'the owner opens the panel');
create temporary table helper_device as
  select (d ->> 'id')::uuid as id, d ->> 'state' as state from jsonb_array_elements(public.admin_security() -> 'team') t, jsonb_array_elements(t -> 'devices') d where t ->> 'id' = tests.id('helper')::text;
grant select on helper_device to authenticated;
select is((select state from helper_device), 'waiting', 'finds the device');
select lives_ok($$ select public.admin_set_device((select id from helper_device), 'approve') $$, 'and says yes');
select tests.authenticate_as('helper', false);
select is(public.admin_unlock('6048', repeat('b', 32)) ->> 'step', 'open', 'now it opens');
select throws_ok($$ select public.admin_file_taken('people', 3) $$, '42501', 'files_for_owners', 'files are for owners');
select is(public.admin_security() -> 'team', 'null'::jsonb, 'an employee sees only their own devices');
select is(jsonb_array_length(public.admin_security() -> 'devices'), 1, 'theirs');
select throws_ok($$ select public.admin_settings() -> 'security'; select public.admin_change('setting', '{"key": "security"}', '{"files": "desks"}') $$, '42501', 'not_allowed', 'and does not change the rules');
select tests.security_rule('{"files": "desks"}');
select lives_ok($$ select public.admin_file_taken('people', 3) $$, 'unless the owner opens files to the desks');
select tests.security_rule(jsonb_build_object('hours_on', true,
  'hours_from', to_char(now() at time zone 'Asia/Karachi' + interval '2 hours', 'HH24:MI'), 'hours_to', to_char(now() at time zone 'Asia/Karachi' + interval '3 hours', 'HH24:MI')));
select is(public.admin_touch() ->> 'step', 'hours', 'outside the working hours it closes');
select is(public.admin_unlock('6048', repeat('b', 32)) ->> 'error', 'hours', 'and stays closed');
select tests.security_rule('{"hours_on": false}');
select is(public.admin_unlock('6048', repeat('b', 32)) ->> 'step', 'open', 'within them it opens');

-- 8. A lost phone.
select tests.authenticate_as('owner');
select lives_ok($$ select public.admin_set_device((select id from helper_device), 'refuse') $$, 'the owner shuts a device out');
select tests.authenticate_as('helper', false);
select is(public.admin_lock() ->> 'step', 'ended', 'it is signed out at once');
select is(public.admin_unlock('6048', repeat('b', 32)) ->> 'error', 'ended', 'and the PIN does not bring it back');
select tests.clear_authentication();
select ok((select not_after <= now() from auth.sessions where id = tests.id('helper')), 'the sign-in behind it is over');

-- 9. A colleague who forgot, and a planned change.
select tests.authenticate_as('owner');
select lives_ok(format('select public.admin_reset_pin(%L)', tests.id('partner')), 'an owner clears a colleague''s PIN');
select throws_ok(format('select public.admin_reset_pin(%L)', tests.id('owner')), '55000', 'not_yourself', 'not their own');
select throws_ok(format('select public.admin_reset_pin(%L)', tests.id('buyer')), 'P0002', 'person_not_found', 'and only on the team');
select lives_ok($$ select public.admin_schedule('setting', '{"key": "ordering"}', '{"customer_orders": false}', now() + interval '2 hours') $$, 'a change for later');
select tests.clear_authentication();
update public.platform_schedule set run_at = now() - interval '1 minute' where status = 'waiting';
update private.panel_sessions set open_until = now();
select private.run_schedule();
select is((private.setting('ordering') ->> 'customer_orders')::boolean, false, 'happens with every panel locked');
select ok(not private.panel_open(), 'and leaves nothing open behind it');

-- 10. A customer has no lock to open.
select tests.authenticate_as('buyer');
select is(public.admin_lock() ->> 'step', 'none', 'no panel for a customer');
select throws_ok($$ select public.admin_unlock('5937') $$, '42501', 'not_allowed', 'and no PIN to try');
select throws_ok($$ select public.admin_people() $$, '42501', 'not_allowed', 'a customer hears "not allowed", not "locked"');

select * from finish();
rollback;
