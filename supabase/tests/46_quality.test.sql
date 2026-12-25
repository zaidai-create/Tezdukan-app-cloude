-- How well a dukan serves: its score and the parts of it, who may see it, the settings behind it,
-- and customers who cancel often or have limits of their own.
begin;
\ir helpers/setup.psql
select plan(52);

select tests.make_admin('boss');
select tests.create_user('owner', '+923110006611', 'Dukan Owner');
select tests.create_user('helper', '+923110006622', 'Dukan Helper');
select tests.create_user('shopper', '+923110006633', 'Shopper One');
select tests.create_user('joker', '+923110006644', 'Joker Sahib');
select tests.create_user('clerk', '+923110006655', 'Clerk Sahib');
select tests.create_user('keeper', '+923110006666', 'Keeper Sahiba');
select tests.create_user('promoter', '+923110006677', 'Promoter Bhai');
select tests.make_area('kohsar');
select tests.make_area('qasim');
select tests.make_shop('good', 'owner', 'approved', tests.id('kohsar'));
select tests.make_shop('bad', null, 'approved', tests.id('qasim'));
select tests.make_shop('fresh', null, 'approved', tests.id('kohsar'));
select tests.add_shop_staff('good', 'helper', 'staff', array['inventory']);
insert into public.user_roles (user_id, role, desks) values
  (tests.id('clerk'), 'support', array['orders']),
  (tests.id('keeper'), 'support', array['crm']),
  (tests.id('promoter'), 'support', array['growth']);
insert into public.storefront_settings (shop_id, is_live, timings)
values (tests.id('good'), true, '{}'), (tests.id('bad'), false, '{}'), (tests.id('fresh'), true, '{}');
-- Another person's work must not leak into this file.
update public.platform_settings set value = '{}'::jsonb;
update public.team_settings set value = '{}'::jsonb;
update public.customer_orders set deleted_at = now() where deleted_at is null;

create sequence tests.numbers;
-- An order some days ago: minutes until the yes, minutes until the door.
create function tests.put(p_shop text, p_status text, p_days numeric, p_yes integer default null, p_door integer default null,
                          p_buyer text default 'shopper', p_by text default null, p_reason text default null, p_left integer default null)
returns uuid language sql security definer as $$
  insert into public.customer_orders (
    order_number, shop_id, customer_id, shop_name, customer_name, customer_phone, status, created_at, accepted_at, out_for_delivery_at,
    delivered_at, cancelled_at, cancelled_by, cancel_reason, subtotal_paisa, total_paisa, delivery_address
  )
  select 'Q-' || nextval('tests.numbers'), s.id, tests.id(p_buyer), s.name, 'Buyer', '+923110006633', p_status::public.customer_order_status, x.at,
         x.at + make_interval(mins => p_yes), x.at + make_interval(mins => p_left), x.at + make_interval(mins => p_door),
         case when p_status = 'cancelled' then x.at + interval '20 minutes' end,
         case when p_by is not null then tests.id(p_by) end, p_reason, 50000, 50000, '{"text": "House 5"}'
    from public.shops s, (select now() - make_interval(mins => (p_days * 1440)::integer) as at) x where s.id = tests.id(p_shop)
  returning id
$$;
create function tests.star(p_shop text, p_rating integer) returns void language sql security definer as $$
  insert into public.reviews (target_type, shop_id, reviewer_id, rating, customer_order_id, created_at)
  select 'shop', tests.id(p_shop), o.customer_id, p_rating, o.id, now() - interval '1 day'
    from public.customer_orders o where o.shop_id = tests.id(p_shop) and o.status = 'delivered'
     and not exists (select 1 from public.reviews r where r.customer_order_id = o.id)
   order by o.order_number limit 1
$$;
create function tests.card(p_shop text) returns jsonb language sql stable as $$ select public.admin_scorecard(tests.id(p_shop)) -> 'now' $$;
create function tests.cards(p_area text default null) returns jsonb language sql stable as $$
  select public.admin_scorecards((private.pkt_today() - 29), private.pkt_today(), case when p_area is not null then tests.id(p_area) end)
$$;
create function tests.named(p_rows jsonb, p_shop text) returns jsonb language sql stable security definer as $$
  select r.value from jsonb_array_elements(p_rows -> 'rows') r where r.value ->> 'id' = tests.id(p_shop)::text
$$;
grant usage on schema tests to authenticated;
grant execute on all functions in schema tests to authenticated;

-- good: eight carried out (one slow to answer, two too late at the door), one said no; five more do not count.
select tests.put('good', 'delivered', 2, 4, 40) from generate_series(1, 5);
select tests.put('good', 'delivered', 3, 20, 60);
select tests.put('good', 'delivered', 4, 6, 120) from generate_series(1, 2);
select tests.put('good', 'rejected', 5);
select tests.put('good', 'cancelled', 6, null, null, 'shopper', 'shopper', 'Changed my mind') from generate_series(1, 3);
select tests.put('good', 'cancelled', 6, null, null, 'shopper', 'boss', 'By the team');
select tests.put('good', 'placed', 0.001);
-- bad: one carried out late, two nobody answered, two refused.
select tests.put('bad', 'delivered', 2, 30, 200);
select tests.put('bad', 'cancelled', 3, null, null, 'shopper', null, 'no_answer') from generate_series(1, 2);
select tests.put('bad', 'rejected', 4) from generate_series(1, 2);
-- fresh: too few to judge.
select tests.put('fresh', 'delivered', 2, 5, 30) from generate_series(1, 2);
select tests.star('good', 5), tests.star('good', 4), tests.star('bad', 1);
insert into public.shop_closings (shop_id, missed_orders, created_at) values (tests.id('bad'), 2, now() - interval '3 days');

-- ---------------------------------------------------------------------------------------------
-- The score of one dukan
-- ---------------------------------------------------------------------------------------------
select tests.authenticate_as('clerk');
select is(tests.card('good') ->> 'orders', '14', 'every order of the last thirty days is counted');
select is(tests.card('good') ->> 'delivered', '8', 'eight carried out');
select is((tests.card('good') ->> 'kept_share')::numeric, 0.8889, 'eight of nine: what the customer or the team cancelled does not count');
select is(tests.card('good') ->> 'answer_minutes', '4', 'the middle answer, not the average');
select is((tests.card('good') ->> 'answer_share')::numeric, 0.875, 'one of eight answers took longer than ten minutes');
select is((tests.card('good') ->> 'time_share')::numeric, 0.75, 'two of eight came after 85 minutes');
select is((tests.card('good') ->> 'rating')::numeric, 4.5, 'stars of the same days');
-- 40 × 0.8889 + 25 × 0.75 + 15 × 0.875 + 20 × 0.875 = 84.93
select is(tests.card('good') ->> 'score', '85', 'the four parts make the score');
select is(tests.card('good') ->> 'band', 'good', 'from 80 it is good');
-- 40 × 0.2 + 0 + 0 + 0 = 8
select is(tests.card('bad') ->> 'score', '8', 'orders nobody answered, late ones and one star');
select is(tests.card('bad') ->> 'missed', '2', 'orders nobody answered');
select is(tests.card('bad') ->> 'band', 'poor', 'below 60 it is poor');
select is(public.admin_scorecard(tests.id('bad')) ->> 'closings', '1', 'it closed by itself once');
select is(tests.card('fresh') ->> 'score', null, 'two orders make no score');
select is(tests.card('fresh') ->> 'band', 'few', 'and are called too few');
select is(
  (select r -> 'score' from jsonb_array_elements(public.admin_scorecards(private.pkt_today() - 29, private.pkt_today()) -> 'rows') r
    where r ->> 'id' = tests.id('bad')::text),
  tests.card('bad') -> 'score', 'the list and the dukan page show the same score');
select is(public.admin_scorecard(tests.id('good')) -> 'before', 'null'::jsonb, 'nothing in the thirty days before');
select is(public.admin_scorecard(tests.id('good')) #>> '{rule,door_minutes}', '85', 'ten, thirty and forty-five minutes to the door');

-- A dukan without stars is judged by the other three parts.
select tests.clear_authentication();
select tests.put('fresh', 'delivered', 2, 5, 30) from generate_series(1, 3);
select tests.authenticate_as('clerk');
select is(tests.card('fresh') ->> 'score', '100', 'five perfect orders without stars make 100');

-- ---------------------------------------------------------------------------------------------
-- All dukans
-- ---------------------------------------------------------------------------------------------
select is(jsonb_array_length(tests.cards() -> 'rows'), 3, 'every dukan with orders');
select is(tests.cards() #>> '{rows,0,id}', tests.id('bad')::text, 'the weakest comes first');
select is(tests.named(tests.cards(), 'bad') ->> 'closings', '1', 'with how often it closed by itself');
select is((tests.named(tests.cards(), 'bad') ->> 'is_live')::boolean, false, 'and whether it is open in the app');
select is(tests.cards() #>> '{totals,delivered}', '14', 'one line for all of them');
select is(tests.cards() #>> '{totals,rating}', '3.3', 'with all their stars');
select is(jsonb_array_length(tests.cards('kohsar') -> 'rows'), 2, 'one area');
select is(tests.cards('kohsar') #>> '{totals,missed}', '0', 'counts only that area');
select throws_ok('select public.admin_scorecards(''2026-02-01'', ''2026-01-01'')', '22023', 'invalid_range', 'dates the wrong way round');

-- An order placed at night is answered in the morning.
select tests.clear_authentication();
create temp table seen (note text, score jsonb);
update public.storefront_settings set timings = jsonb_build_object(
  'mon', x.day, 'tue', x.day, 'wed', x.day, 'thu', x.day, 'fri', x.day, 'sat', x.day, 'sun', x.day
) from (select '[{"open": "09:00", "close": "21:00"}]'::jsonb as day) x where shop_id = tests.id('fresh');
update public.customer_orders o set deleted_at = now() where o.shop_id = tests.id('fresh');
insert into public.customer_orders (order_number, shop_id, customer_id, shop_name, customer_name, customer_phone, status, created_at,
                                    accepted_at, delivered_at, subtotal_paisa, total_paisa)
select 'N-' || n, tests.id('fresh'), tests.id('shopper'), 'Fresh', 'Buyer', '+923110006633', 'delivered', d.night,
       d.night + interval '9 hours 5 minutes', d.night + interval '9 hours 40 minutes', 50000, 50000
  from generate_series(1, 5) n, (select private.day_start(private.pkt_today() - 3) as night) d;
select tests.authenticate_as('clerk');
select is(tests.card('fresh') ->> 'answer_minutes', '5', 'an order at midnight waits for the morning');
select is(tests.card('fresh') ->> 'score', '100', 'and costs the dukan nothing');

-- ---------------------------------------------------------------------------------------------
-- The settings behind it
-- ---------------------------------------------------------------------------------------------
select lives_ok($$ select public.admin_save_setting('quality', '{"good_score": 90, "poor_score": 85, "least_orders": 3}') $$, 'the orders desk sets where good begins');
select is(tests.card('good') ->> 'band', 'watch', '85 is between the two now');
select throws_ok($$ select public.admin_save_setting('quality', '{"good_score": 50, "poor_score": 60}') $$, '22023', 'invalid_setting', 'good cannot start below poor');
select tests.authenticate_as('keeper');
select throws_ok($$ select public.admin_save_setting('quality', '{"good_score": 95}') $$, '42501', 'not_allowed', 'another desk cannot');
select lives_ok($$ select public.admin_scorecard(tests.id('good')) $$, 'but the CRM desk may look');
select throws_ok($$ select public.admin_risky() $$, '42501', 'not_allowed', 'not at the customers who cancel');
select tests.authenticate_as('promoter');
select throws_ok($$ select public.admin_scorecards(current_date - 5, current_date) $$, '42501', 'not_allowed', 'the growth desk may not look');

-- ---------------------------------------------------------------------------------------------
-- What the dukan itself sees
-- ---------------------------------------------------------------------------------------------
select tests.authenticate_as('owner');
select is(public.my_shop_score(tests.id('good')), null, 'nothing until the team shares it');
select tests.authenticate_as('boss');
select lives_ok($$ select public.admin_save_setting('quality', '{"show_dukan": true}') $$, 'the owner of the panel shares it');
select tests.authenticate_as('owner');
select is(public.my_shop_score(tests.id('good')) #>> '{now,score}', '85', 'the dukandar sees the same score');
select throws_ok($$ select public.my_shop_score(tests.id('bad')) $$, '42501', 'not_allowed', 'not of another dukan');
select tests.authenticate_as('helper');
select throws_ok($$ select public.my_shop_score(tests.id('good')) $$, '42501', 'not_allowed', 'a helper without reports does not');

-- ---------------------------------------------------------------------------------------------
-- Customers who cancel often
-- ---------------------------------------------------------------------------------------------
select tests.clear_authentication();
select tests.put('good', 'cancelled', 1, 5, null, 'joker', 'boss', 'Nobody at the door', 15) from generate_series(1, 2);
insert into public.crm_cards (person_id, limits) values (tests.id('keeper'), 'trusted');
select tests.authenticate_as('clerk');
select is(public.admin_risky() ->> 'total', '2', 'both who cancelled more than once');
select is(public.admin_risky() #>> '{rows,0,id}', tests.id('joker')::text, 'food that nobody took weighs double');
select is(public.admin_risky() #>> '{rows,0,not_taken}', '2', 'how often nobody took it');
select is(public.admin_risky() #>> '{rows,0,lost_paisa}', '100000', 'and what it was worth');
select is(public.admin_risky() #>> '{rows,1,cancelled}', '3', 'the other changed their mind three times');
select is(public.admin_risky('own') #>> '{rows,0,limits}', 'trusted', 'people with a rule of their own');
select throws_ok($$ select public.admin_risky('all') $$, '22023', 'invalid_input', 'an unknown view');

-- Both lists as files.
-- Files are for owners until they say otherwise (48_panel_security); here the desks may take them.
select tests.security_rule('{"files": "desks"}');
select lives_ok($$ select public.admin_file_taken('scores', 3) $$, 'the scores as a file');
select lives_ok($$ select public.admin_file_taken('risky', 2) $$, 'the customers as a file');
select tests.authenticate_as('keeper');
select throws_ok($$ select public.admin_file_taken('risky', 2) $$, '42501', 'not_allowed', 'not for the CRM desk');

select * from finish();
rollback;
