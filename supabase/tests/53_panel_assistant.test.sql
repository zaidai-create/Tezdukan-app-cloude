-- Tez in the control panel: it writes a change down, only the person's tap makes it.
begin;
\ir helpers/setup.psql
select plan(36);

select tests.make_admin('boss');
select tests.create_user('runner', '+923120007711', 'Runner Sahib');
select tests.create_user('grocer', '+923120007722', 'Grocer Bhai');
select tests.make_shop('kiryana', 'grocer');
insert into public.user_roles (user_id, role, desks) values (tests.id('runner'), 'support', array['delivery', 'growth']);

grant insert, update on tests.refs to authenticated;

create function tests.fee() returns text language sql security definer as $$
  select private.setting('delivery') ->> 'fee_paisa'
$$;
create function tests.pin_old(p_name text) returns void language sql security definer as $$
  update private.panel_sessions set fresh_until = now() - interval '1 minute' where user_id = tests.id(p_name)
$$;
create function tests.pin_new(p_name text) returns void language sql security definer as $$
  update private.panel_sessions set fresh_until = now() + interval '5 minutes' where user_id = tests.id(p_name)
$$;
create function tests.idea(p_name text) returns public.ai_actions language sql security definer as $$
  select a from public.ai_actions a where a.id = tests.id(p_name)
$$;

grant execute on all functions in schema tests to authenticated;

-- Who may talk to it ---------------------------------------------------------------------------------------------
select tests.authenticate_anon();
select throws_ok($$ select public.admin_assistant() $$, '42501', null, 'a visitor has no assistant here');
select tests.authenticate_as('grocer');
select throws_ok($$ select public.admin_assistant() $$, '42501', 'not_allowed', 'and neither has a dukandar');
select throws_ok($$ select public.admin_prepare('setting', '{"key": "delivery"}', '{"fee_paisa": 4000}') $$, '42501', 'not_allowed', 'who cannot write anything down');
select tests.authenticate_as('runner', false);
select throws_ok($$ select public.admin_assistant() $$, '42501', 'panel_locked', 'a locked panel has none');
select throws_ok($$ select public.admin_prepare('setting', '{"key": "delivery"}', '{"fee_paisa": 4000}') $$, '42501', 'panel_locked', 'and takes no ideas');
select tests.authenticate_as('runner');
select is(public.admin_assistant() ->> 'on', 'true', 'the team has');
select is(public.admin_assistant('block grocer  bhai') -> 'named', '[]'::jsonb, 'a desk that may not look people up is not told who they are');
select tests.authenticate_as('boss');
select is(
  public.admin_assistant('Please block GROCER bhai now') -> 'named', jsonb_build_array(jsonb_build_object('id', tests.id('grocer'), 'name', 'Grocer Bhai')),
  'a person named in the message is found, so the name need not leave'
);
select is(public.admin_assistant('how many orders today?') -> 'named', '[]'::jsonb, 'nobody is named here');
select tests.authenticate_as('runner');

-- Writing down, confirming, cancelling ---------------------------------------------------------------------------
select tests.remember('fee', (public.admin_prepare('setting', '{"key": "delivery"}', '{"fee_paisa": 4000}', null, 'fee 40 kar do') ->> 'id')::uuid);
select isnt(tests.fee(), '4000', 'an idea changes nothing');
select is((tests.idea('fee')).result -> 'after' ->> 'fee_paisa', '4000', 'it says what would be');
select is((tests.idea('fee')).transcript, 'fee 40 kar do', 'and keeps what was asked for');
select tests.authenticate_as('boss');
select throws_ok(format('select public.admin_confirm(%L)', tests.id('fee')), 'P0002', 'not_found', 'nobody can confirm the idea of somebody else');
select tests.authenticate_as('runner');
select is(
  (select jsonb_build_array(c -> 'status', c -> 'kind', c -> 'target' -> 'key', (c ->> 'undo') is not null) from public.admin_confirm(tests.id('fee')) c),
  '["executed", "setting", "delivery", true]'::jsonb, 'their own tap makes it, and says what it was and how to undo it'
);
select is(tests.fee(), '4000', 'and it is done');
select tests.remember('no', (public.admin_prepare('setting', '{"key": "delivery"}', '{"fee_paisa": 5000}') ->> 'id')::uuid);
select is(public.admin_confirm(tests.id('no'), false) ->> 'status', 'cancelled', 'no is no');
select throws_ok(format('select public.admin_confirm(%L)', tests.id('no')), '55000', 'already_decided', 'for good');
select throws_ok($$ select public.admin_prepare('setting', '{"key": "delivery"}', '{"fee_paisa": 4000}') $$, '22023', 'nothing_to_change', 'what is so already needs no card');
select throws_ok($$ select public.admin_prepare('setting', '{"key": "ordering"}', '{"customer_orders": false}') $$, '42501', 'not_allowed', 'only what their desk may do');

-- For later ------------------------------------------------------------------------------------------------------
select tests.remember('later', (public.admin_prepare('setting', '{"key": "delivery"}', '{"fee_paisa": 6000}', now() + interval '2 hours') ->> 'id')::uuid);
select is(public.admin_confirm(tests.id('later')) ->> 'status', 'planned', 'a change for later goes into the plan');
select is(tests.fee(), '4000', 'and waits there');
select is((select count(*)::integer from jsonb_array_elements(public.admin_schedule_list()) p where p -> 'patch' ->> 'fee_paisa' = '6000'), 1, 'where everybody of the desk sees it');
select throws_ok($$ select public.admin_prepare('setting', '{"key": "delivery"}', '{"fee_paisa": 7000}', now() - interval '1 hour') $$, '22023', 'invalid_input', 'later is not yesterday');
select throws_ok(
  format($$ select public.admin_prepare('status', '{"entity": "shop", "id": "%s"}', '{"status": "suspended", "reason": "x"}', now() + interval '1 day') $$, tests.id('kiryana')),
  '22023', 'only_now', 'a dukan is paused now or not at all'
);

-- The PIN ------------------------------------------------------------------------------------------------------------
select tests.authenticate_as('boss');
select tests.pin_old('boss');
select tests.remember('rate', (public.admin_prepare('setting', '{"key": "money"}', '{"commission_bps": 700}') ->> 'id')::uuid);
select throws_ok(format('select public.admin_confirm(%L)', tests.id('rate')), '42501', 'pin_needed', 'a card about money may be shown, but Confirm wants the PIN');
select isnt(private.setting('money') ->> 'commission_bps', '700', 'without it nothing happens');
select throws_ok($$ select public.admin_change('setting', '{"key": "money"}', '{"commission_bps": 700}') $$, '42501', 'pin_needed', 'and trying things out opened no other door');

select throws_ok(format($$ select public.admin_save('terms', %L, '{"commission_bps": 100}') $$, tests.id('kiryana')), '42501', 'pin_needed', 'one dukan''s own commission is money too');
select lives_ok(format($$ select public.admin_save('terms', %L, '{"delivery_fee_paisa": 3000}') $$, tests.id('kiryana')), 'its delivery fee is not');
select tests.pin_new('boss');
select lives_ok(format($$ select public.admin_save('terms', %L, '{"commission_bps": 100}') $$, tests.id('kiryana')), 'and with the PIN it goes');

-- What it never touches ------------------------------------------------------------------------------------------
select tests.authenticate_as('boss');
select throws_ok($$ select public.admin_prepare('setting', '{"key": "security"}', '{"lock_minutes": 240}') $$, '42501', 'not_by_assistant', 'the lock is not for an assistant');
select throws_ok(format($$ select public.admin_prepare('team', '{"id": "%s"}', '{"role": "owner"}') $$, tests.id('runner')), '42501', 'not_by_assistant', 'and neither is the team');
select throws_ok(format($$ select public.admin_propose('team', '{"id": "%s"}', '{"role": "owner"}') $$, tests.id('runner')), '42501', 'not_by_assistant', 'by the older door too');

-- The owners' switch ---------------------------------------------------------------------------------------------
select tests.security_rule('{"assistant": false}');
select throws_ok($$ select public.admin_assistant() $$, '42501', 'assistant_off', 'switched off it hears nothing');
select throws_ok($$ select public.admin_prepare('setting', '{"key": "delivery"}', '{"fee_paisa": 8000}') $$, '42501', 'assistant_off', 'and writes nothing down');
select tests.security_rule('{"assistant": true}');
select is(public.admin_assistant() ->> 'on', 'true', 'and on again');

select * from finish();
rollback;
