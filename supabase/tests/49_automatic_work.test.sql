-- What the panel does by itself: coupons for the new, the gone and the loyal; follow-ups for silent
-- dukans and unhappy customers; a word to a dukan that owes; and what came of it.
begin;
\ir helpers/setup.psql
select plan(48);

select tests.make_admin('boss');
select tests.create_user('growth', '+923110002233', 'Growth Sahib');
select tests.create_user('clerk', '+923110002255', 'Clerk Sahib');
select tests.create_user('grocer', '+923110003311', 'Grocer Bhai');
select tests.create_user('grocer2', '+923110003322', 'Second Grocer');
select tests.create_user('newbie', '+923110004411', 'New Person');
select tests.create_user('nameless', '+923110004412', '');
select tests.create_user('regular', '+923110004422', 'Regular Two');
select tests.create_user('quiet', '+923110004433', 'Quiet Three');
select tests.create_user('gone', '+923110004444', 'Gone Four');
select tests.make_area('kohsar');
select tests.make_shop('kiryana', 'grocer');
select tests.make_shop('mart', 'grocer2');
insert into public.user_roles (user_id, role, desks) values
  (tests.id('growth'), 'support', array['growth']),
  (tests.id('clerk'), 'support', array['orders']);
update public.team_settings set value = '{}'::jsonb;
-- Whatever stands in this database already is old news.
update public.profiles set full_name = '' where id not in (select id from tests.refs);
update public.customer_orders set deleted_at = now();
update public.reviews set rating = 5;
update public.shops set approved_at = now() - interval '1 year' where id not in (tests.id('kiryana'), tests.id('mart'));
update public.shop_dues set deleted_at = now();

create function tests.bought(p_who text, p_days integer, p_status text default 'delivered', p_shop text default 'kiryana') returns uuid
language sql security definer as $$
  insert into public.customer_orders (order_number, shop_id, customer_id, shop_name, status, items_count, subtotal_paisa, total_paisa, created_at, delivered_at)
  values ('T-' || left(gen_random_uuid()::text, 8), tests.id(p_shop), tests.id(p_who), 'Test', p_status::public.customer_order_status, 1, 60000, 60000,
          now() - make_interval(days => p_days) - interval '1 hour',
          case when p_status = 'delivered' then now() - make_interval(days => p_days) end)
  returning id
$$;
create function tests.told(p_user text, p_event text) returns integer language sql security definer as $$
  select count(*)::integer from public.notifications n where n.user_id = tests.id(p_user) and n.data ->> 'event' = p_event
$$;
create function tests.rule(p_patch jsonb) returns void language sql security definer as $$
  insert into public.team_settings (key, value) values ('rules', p_patch)
  on conflict (key) do update set value = public.team_settings.value || excluded.value
$$;
create function tests.tasks(p_rule text, p_shop text) returns integer language sql security definer as $$
  select count(*)::integer from public.crm_tasks k where k.rule = p_rule and k.shop_id = tests.id(p_shop)
$$;
grant execute on all functions in schema tests to authenticated, anon;

-- Settings ----------------------------------------------------------------------------------------
select ok(not (private.setting('rules') ->> 'welcome_on')::boolean and not (private.setting('rules') ->> 'back_on')::boolean
          and not (private.setting('rules') ->> 'thanks_on')::boolean and not (private.setting('rules') ->> 'dues_on')::boolean,
          'whatever costs money or speaks to people starts switched off');
select is(private.setting('rules') -> 'dues_every_days', '7'::jsonb, 'reminders of dues are a week apart');
select tests.authenticate_as('growth');
select lives_ok($$ select public.admin_change('setting', '{"key": "rules"}', '{"dues_on": true, "dues_over_paisa": 100000}') $$, 'the growth desk sets the rules');
select throws_ok($$ select public.admin_change('setting', '{"key": "rules"}', '{"dues_every_days": 0}') $$, '22023', null, 'never is not a number of days');
select tests.authenticate_as('clerk');
select throws_ok($$ select public.admin_change('setting', '{"key": "rules"}', '{"dues_on": true}') $$, '42501', null, 'the orders desk does not');
select throws_ok('select public.admin_rules()', '42501', null, 'nor does it see the results');
select tests.clear_authentication();

-- Someone new -------------------------------------------------------------------------------------
select set_eq($$ select id from private.rule_due('welcome') $$, $$ values (tests.id('newbie')), (tests.id('regular')), (tests.id('quiet')), (tests.id('gone')) $$,
  'new customers without an order, not the team, dukandars or people without a name');
select tests.bought('regular', 0);
select tests.bought('quiet', 25);
select tests.bought('gone', 80);
select set_eq($$ select id from private.rule_due('welcome') $$, $$ values (tests.id('newbie')) $$, 'whoever ordered is not new any more');
insert into public.account_blocks (user_id, reason) values (tests.id('newbie'), 'test');
select is_empty($$ select id from private.rule_due('welcome') $$, 'nothing for somebody who is blocked');
update public.account_blocks set ended_at = now() where user_id = tests.id('newbie');
select is(private.run_rule('welcome'), 1, 'the welcome coupon goes out');
select is(private.run_rule('welcome'), 0, 'once');
select is(tests.told('newbie', 'coupon.welcome'), 1, 'they hear of it');
select results_eq(
  $$ select c.only_chosen, c.first_order_only, c.amount_paisa, c.min_order_paisa, c.per_person_limit, c.paid_by, c.code like 'SALAM%' from public.coupons c
      join public.coupon_people cp on cp.coupon_id = c.id where cp.user_id = tests.id('newbie') $$,
  $$ values (true, true, 10000::bigint, 50000::bigint, 1, 'platform', true) $$, 'for them alone, for a first order, with the amount of the rule');
select is((select count(*) from public.crm_notes n where n.person_id = tests.id('newbie') and n.data ->> 'rule' = 'welcome'), 1::bigint, 'it stands in their story');
select is((select count(*) from public.audit_logs l where l.action = 'coupon.by_rule' and l.after ->> 'made_for' = 'welcome' and l.actor_id is null), 1::bigint,
  'and in the log, by nobody');
select tests.create_user('newbie2', '+923110004499', 'Next Person');
select is(private.run_rule('welcome'), 1, 'the next new person');
select is((select count(distinct cp.coupon_id) from public.coupon_people cp where cp.user_id in (tests.id('newbie'), tests.id('newbie2'))), 1::bigint,
  'gets the code of the same day');
select tests.create_user('newbie3', '+923110004498', 'Third Person');
select tests.rule('{"welcome_paisa": 20000}');
select private.run_rule('welcome');
select is((select c.amount_paisa from public.coupons c join public.coupon_people cp on cp.coupon_id = c.id where cp.user_id = tests.id('newbie3')), 20000::bigint,
  'a new amount makes a new code');

-- Someone who stopped -------------------------------------------------------------------------------
select set_eq($$ select id from private.rule_due('back') $$, $$ values (tests.id('quiet')) $$, 'gone for a while, but not for ages');
select is(private.run_rule('back'), 1, 'they are asked back');
select is(private.run_rule('back'), 0, 'once');
select tests.bought('quiet', 0);
select is_empty($$ select id from private.rule_due('back') $$, 'and not while they are ordering');

-- A regular -----------------------------------------------------------------------------------------
select is_empty($$ select id from private.rule_due('thanks') where id = tests.id('regular') $$, 'one order is no reason yet');
select tests.bought('regular', 3), tests.bought('regular', 4), tests.bought('regular', 5), tests.bought('regular', 1, 'cancelled');
select is_empty($$ select id from private.rule_due('thanks') where id = tests.id('regular') $$, 'nor are four and a cancelled one');
select tests.bought('regular', 6);
select results_eq($$ select (facts ->> 'orders')::integer from private.rule_due('thanks') where id = tests.id('regular') $$, $$ values (5) $$, 'five are');
select is(private.run_rule('thanks'), 1, 'a thank-you');
select is(private.run_rule('thanks'), 0, 'once');

-- Dukans --------------------------------------------------------------------------------------------
update public.shops set approved_at = now() - interval '4 days' where id in (tests.id('kiryana'), tests.id('mart'));
select set_eq($$ select id from private.rule_due('dukan_new') $$, $$ values (tests.id('mart')) $$, 'approved four days ago and not one order');
select is(private.run_rule('dukan_new'), 1, 'somebody should call');
select is(private.run_rule('dukan_new'), 0, 'once');
select results_eq($$ select k.kind, k.data, k.due_at <= now(), k.assigned_to from public.crm_tasks k where k.rule = 'dukan_new' and k.shop_id = tests.id('mart') $$,
  $$ values ('call', '{"days": 4}'::jsonb, true, null::uuid) $$, 'with how long it is');
select is((select count(*) from private.rule_due('dukan_quiet') where id = tests.id('kiryana')), 0::bigint, 'a dukan with orders is not quiet');
select tests.bought('gone', 9, 'delivered', 'mart');
select is(private.run_rule('dukan_quiet'), 1, 'one without for nine days is');
select is(private.run_rule('dukan_quiet'), 0, 'once');
update public.crm_tasks set done_at = now() where rule = 'dukan_quiet';
select is(private.run_rule('dukan_quiet'), 0, 'also after the call, until there was an order again');

-- An unhappy customer --------------------------------------------------------------------------------
select tests.remember('order', tests.bought('regular', 0));
insert into public.reviews (target_type, shop_id, reviewer_id, customer_order_id, rating) values ('shop', tests.id('kiryana'), tests.id('regular'), tests.id('order'), 3);
select is(private.run_rule('review_bad'), 0, 'three stars are fine');
update public.reviews set rating = 2 where customer_order_id = tests.id('order');
select is(private.run_rule('review_bad'), 1, 'two are not');
select is(private.run_rule('review_bad'), 0, 'one call for one review');

-- Dues ------------------------------------------------------------------------------------------------
insert into public.shop_dues (shop_id, kind, amount_paisa) values (tests.id('kiryana'), 'adjustment', 99900);
select is(private.run_rule('dues'), 0, 'a small amount can wait');
insert into public.shop_dues (shop_id, kind, amount_paisa) values (tests.id('kiryana'), 'adjustment', 50000);
select is(private.run_rule('dues'), 1, 'a bigger one is mentioned');
select is(tests.told('grocer', 'dues.reminder'), 1, 'to the dukandar');
select is(private.run_rule('dues'), 0, 'not twice in one week');
update public.crm_notes set happened_at = now() - interval '8 days' where event = 'dues_reminder';
insert into public.shop_dues (shop_id, kind, amount_paisa) values (tests.id('kiryana'), 'payment', -40000);
select is(private.run_rule('dues'), 0, 'and not right after a payment');

-- By itself -------------------------------------------------------------------------------------------
select is(private.run_rule('nothing'), 0, 'an unknown rule does nothing');
select tests.rule('{"dukan_new_on": false, "dukan_quiet_on": false, "review_on": false, "dues_on": false, "welcome_on": false}');
select is(private.run_rules(), '{}'::jsonb, 'everything off: nothing runs');
select ok(exists (select 1 from cron.job where jobname = 'tezdukan-rules'), 'it runs by itself');

-- Results ---------------------------------------------------------------------------------------------
select tests.authenticate_as('growth');
select results_eq(
  $$ select (r #>> '{gifts,welcome,sent}')::integer, (r #>> '{gifts,back,sent}')::integer, (r #>> '{gifts,thanks,used}')::integer,
            (r #>> '{tasks,dukan_new,better}')::integer > 0, (r #>> '{dues,paid_paisa}')::bigint from public.admin_rules() r $$,
  $$ values (3, 1, 0, false, 40000::bigint) $$, 'the growth desk sees what came of it');
select tests.authenticate_as('newbie');
select throws_ok('select public.admin_rules()', '42501', null, 'a customer does not');

select * from finish();
rollback;
