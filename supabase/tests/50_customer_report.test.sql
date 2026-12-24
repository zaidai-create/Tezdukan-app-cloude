-- Who opens the app, who comes back, and when people order.
begin;
\ir helpers/setup.psql
select plan(27);

select tests.make_admin('boss');
select tests.create_user('growth', '+923110002233', 'Growth Sahib');
select tests.create_user('clerk', '+923110002255', 'Clerk Sahib');
select tests.create_user('grocer', '+923110003311', 'Grocer Bhai');
select tests.create_user('ali', '+923110004411', 'Ali');
select tests.create_user('bina', '+923110004422', 'Bina');
select tests.create_user('chand', '+923110004433', 'Chand');
select tests.make_shop('kiryana', 'grocer');
insert into public.user_roles (user_id, role, desks) values
  (tests.id('growth'), 'support', array['growth']), (tests.id('clerk'), 'support', array['orders']);
update public.customer_orders set deleted_at = now();
update public.app_visits set day = '2020-01-01';

create function tests.bought(p_who text, p_at timestamptz, p_status text default 'delivered') returns uuid
language sql security definer as $$
  insert into public.customer_orders (order_number, shop_id, customer_id, shop_name, status, items_count, subtotal_paisa, total_paisa, created_at)
  values ('T-' || left(gen_random_uuid()::text, 8), tests.id('kiryana'), tests.id(p_who), 'Test', p_status::public.customer_order_status, 1, 60000, 60000, p_at)
  returning id
$$;
create function tests.month(p_back integer) returns timestamptz language sql stable as $$
  select (date_trunc('month', private.pkt_today()) - make_interval(months => p_back))::date::timestamp at time zone 'Asia/Karachi' + interval '15 hours'
$$;
create function tests.report() returns jsonb language sql as $$
  select public.admin_customer_report(private.pkt_today() - 29, private.pkt_today())
$$;
grant execute on all functions in schema tests to authenticated, anon;

-- A visit ---------------------------------------------------------------------------------------
select tests.authenticate_as('ali');
select lives_ok($$ select public.note_visit('android', 9) $$, 'the app says hello');
select isnt((select last_seen_at from public.profiles where id = tests.id('ali')), null, 'and the person was seen');
select lives_ok($$ select public.note_visit('android', 10) $$, 'again a moment later');
select results_eq($$ select platform, app_version, role::text from public.app_visits $$, $$ values ('android', 9, 'customer') $$, 'counts once');
select tests.clear_authentication();
update public.profiles set last_seen_at = now() - interval '1 hour' where id = tests.id('ali');
select tests.authenticate_as('ali');
select public.note_visit('android', 10);
select public.note_visit('web', 10);
select results_eq($$ select platform, app_version from public.app_visits $$, $$ values ('android', 10) $$, 'later that day the version is the new one');
select throws_ok($$ select public.note_visit('toaster') $$, '22023', null, 'nobody shops on a toaster');
select tests.authenticate_as('bina');
select is_empty($$ select * from public.app_visits $$, 'nobody sees the visits of somebody else');
select throws_ok($$ insert into public.app_visits (user_id, role, platform) values (tests.id('ali'), 'customer', 'web') $$, '42501', null, 'or writes one');
select public.note_visit('web', 10);
select is((select app_version from public.app_visits), null, 'a browser has no app version');
select tests.authenticate_as('growth');
select public.note_visit('web');
select is((select count(*) from public.app_visits where day = private.pkt_today()), 3::bigint, 'the growth desk sees them');

-- The report --------------------------------------------------------------------------------------
select tests.clear_authentication();
select tests.bought('ali', tests.month(2)), tests.bought('bina', tests.month(2)), tests.bought('ali', tests.month(1)), tests.bought('chand', tests.month(1), 'cancelled');
select tests.bought('ali', now() - interval '3 days'), tests.bought('ali', now() - interval '1 day'), tests.bought('chand', now() - interval '1 day');
select tests.authenticate_as('clerk');
select throws_ok('select tests.report()', '42501', null, 'the orders desk has no report');
select tests.authenticate_as('ali');
select throws_ok('select tests.report()', '42501', null, 'nor has a customer');
select tests.authenticate_as('growth');
select throws_ok($$ select public.admin_customer_report('2026-12-31', '2026-01-01') $$, '22023', null, 'the end is not before the start');
select tests.remember('x', gen_random_uuid()) where false;
select results_eq(
  $$ select (r #>> '{previous,customers}') is not null, (r #>> '{totals,customers}')::integer, (r #>> '{totals,again}')::integer from tests.report() r $$,
  $$ values (true, 2, 1) $$, 'two bought, and one of them came back');
select is(tests.report() #>> '{totals,fresh}', '1', 'Chand is new: a cancelled order is no order');
select cmp_ok((tests.report() #>> '{totals,gap_days}')::numeric, '>=', 2::numeric, 'with the days between two orders');
select is(jsonb_array_length(tests.report() -> 'grid'), 7, 'seven days');
select is(jsonb_array_length(tests.report() #> '{grid,0}'), 24, 'of 24 hours');
select is(
  (select sum(h::integer) from jsonb_array_elements(tests.report() -> 'grid') d, jsonb_array_elements_text(d) h),
  (select sum((x ->> 'orders')::integer) from jsonb_array_elements(public.admin_report(private.pkt_today() - 29, private.pkt_today()) -> 'days') x),
  'as many orders as in the report of sales');
select is(tests.report() #> '{months,0,back,0}', '2'::jsonb, 'two people began two months ago');
select is(tests.report() #> '{months,0,back,1}', '1'::jsonb, 'one of them ordered in the month after');
select is(jsonb_array_length(tests.report() #> '{months,0,back}'), 3, 'and every month until now has its number');
select is(tests.report() #>> '{opened,people}', '2', 'two people opened the app; the team is not counted');
select is(tests.report() #> '{opened,versions}', '[{"people": 1, "version": 10}]'::jsonb, 'one phone, with the newest app');
select is(tests.report() #>> '{days,29,customers}', '2', 'today');
select is(jsonb_array_length(tests.report() -> 'days'), 30, 'one line a day');
select is(public.admin_customer_report(private.pkt_today() - 29, private.pkt_today(), gen_random_uuid()) #>> '{totals,customers}', '0', 'another area has none');

select * from finish();
rollback;
