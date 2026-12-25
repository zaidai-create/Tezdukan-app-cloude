-- TezDukan's own riders: who gets an order, what each side sees, and whose money it is.
begin;
\ir helpers/setup.psql
select plan(70);

select tests.make_admin('boss');
select tests.create_user('mover', '+923120002211', 'Mover Sahib');
select tests.create_user('growth', '+923120002222', 'Growth Sahib');
select tests.create_user('grocer', '+923120003311', 'Grocer Bhai');
select tests.create_user('other', '+923120003322', 'Other Grocer');
select tests.create_user('ali', '+923120004411', 'Ali');
select tests.create_user('bina', '+923120004422', 'Bina');
select tests.create_user('near', '+923120005511', 'Near Rider');
select tests.create_user('far', '+923120005522', 'Far Rider');
select tests.make_shop('kiryana', 'grocer');
select tests.make_shop('mart', 'other');
update public.shops set lat = 33.60, lng = 73.05 where id = tests.id('kiryana');
insert into public.user_roles (user_id, role, desks) values
  (tests.id('mover'), 'support', array['delivery']), (tests.id('growth'), 'support', array['growth']);
update public.fleet_riders set is_active = false;

create function tests.bought(p_who text, p_pay text default 'cod') returns uuid language sql security definer as $$
  insert into public.customer_orders (order_number, shop_id, customer_id, customer_name, customer_phone, shop_name, status, payment_method, items_count,
                                      subtotal_paisa, delivery_fee_paisa, total_paisa, delivery_address)
  values ('T-' || left(gen_random_uuid()::text, 8), tests.id('kiryana'), tests.id(p_who), 'Ali', '+923120004411', 'Kiryana', 'accepted',
          p_pay::public.customer_payment_method, 1, 60000, 5000, 65000, '{"text":"House 5","lat":33.61,"lng":73.06}')
  returning id
$$;
create function tests.rule(p_patch jsonb) returns void language plpgsql security definer as $$
begin
  insert into public.team_settings (key, value) values ('riders', p_patch)
  on conflict (key) do update set value = public.team_settings.value || excluded.value;
end;
$$;
create function tests.job(p_order text) returns public.rider_jobs language sql security definer as $$
  select * from public.rider_jobs where customer_order_id = tests.id(p_order)
$$;
create function tests.rider(p_who text) returns public.fleet_riders language sql security definer as $$
  select * from public.fleet_riders where user_id = tests.id(p_who)
$$;
create function tests.told(p_who text, p_event text) returns bigint language sql security definer as $$
  select count(*) from public.notifications where user_id = tests.id(p_who) and data ->> 'event' = p_event
$$;
create function tests.open_job(p_who text) returns uuid language sql security definer as $$
  select j.id from public.rider_jobs j where j.rider_id = (tests.rider(p_who)).id and j.status in ('given', 'going', 'picked') order by j.given_at desc limit 1
$$;
grant execute on all functions in schema tests to authenticated, anon;

-- The team adds riders ----------------------------------------------------------------------------
select tests.authenticate_as('growth');
select throws_ok($$ select public.admin_save('rider', null, '{"name":"X Rider","phone":"03120005511"}') $$, '42501', null, 'the growth desk hires nobody');
select throws_ok($$ select public.admin_riders() $$, '42501', null, 'or sees where riders are');
select tests.authenticate_as('mover');
select lives_ok($$ select public.admin_save('rider', null, '{"name":"Near Rider","phone":"03120005511"}') $$, 'the delivery desk adds a rider by number');
select lives_ok($$ select public.admin_save('rider', null, '{"name":"Far Rider","phone":"03120005522","pay_paisa":9000}') $$, 'and another with their own pay');
select throws_ok($$ select public.admin_save('rider', null, '{"name":"Twin","phone":"03120005522"}') $$, '23505', null, 'a number is one rider');
select lives_ok($$ select public.admin_save('rider', null, '{"name":"New One","phone":"03120005599"}') $$, 'somebody without an account can wait');
select tests.clear_authentication();
select is((tests.rider('near')).name, 'Near Rider', 'the rider is the person with that number');
select is(tests.told('near', 'rider.welcome'), 1::bigint, 'who hears about it');
select tests.create_user('late', '+923120005599', 'Late Comer');
select private.link_pending_memberships(tests.id('late'), '+923120005599');
select is((tests.rider('late')).name, 'New One', 'the one who waited is linked at sign-up');

select tests.authenticate_as('near');
select ok(exists (select 1 from public.my_role_contexts() where role = 'rider' and context_id is null and status = 'approved'), 'Rider is one of their roles');
select lives_ok($$ select public.switch_active_context('rider') $$, 'they can act as a rider');
select is_empty($$ select * from public.fleet_riders $$, 'the table itself is closed to them');
select tests.authenticate_as('ali');
select throws_ok($$ select public.switch_active_context('rider') $$, '42501', null, 'a customer cannot');
select is(public.rider_home(), null, 'and has no rider page');
select throws_ok($$ select public.rider_duty(true, 33.6, 73.05) $$, '42501', null, 'or duty');

-- Switched off -------------------------------------------------------------------------------------
select tests.clear_authentication();
select tests.remember('one', tests.bought('ali'));
select tests.authenticate_as('grocer');
select is(public.order_rider(tests.id('one')) ->> 'on', 'false', 'riders are off until the team wants them');
select throws_ok($$ select public.ask_rider(tests.id('one')) $$, '55000', null, 'nobody can ask for one');

-- The team picks -------------------------------------------------------------------------------------
select tests.clear_authentication();
select tests.rule('{"on": true, "assign": "team"}');
select tests.authenticate_as('other');
select throws_ok($$ select public.ask_rider(tests.id('one')) $$, 'P0002', null, 'another dukan cannot ask for this order');
select tests.authenticate_as('ali');
select throws_ok($$ select public.ask_rider(tests.id('one')) $$, 'P0002', null, 'nor can the customer');
select tests.authenticate_as('grocer');
select is(public.order_rider(tests.id('one')) ->> 'can_ask', 'true', 'the dukan may ask');
select is(public.ask_rider(tests.id('one')) ->> 'status', 'wanted', 'and does');
select is(public.ask_rider(tests.id('one')) ->> 'status', 'wanted', 'asking twice changes nothing');
select tests.clear_authentication();
select is(tests.told('mover', 'rider.needed'), 1::bigint, 'the delivery desk hears of it, once');
select tests.authenticate_as('near');
select is(public.rider_duty(true, 33.601, 73.051) ->> 'on_duty', 'true', 'a rider goes on duty');
select tests.authenticate_as('mover');
select is(public.admin_free_riders(tests.id('one')) #>> '{0,name}', 'Near Rider', 'who is on duty comes first');
select lives_ok($$ select public.admin_give_order(tests.id('one'), (tests.rider('near')).id) $$, 'the team gives it to a rider');
select is((tests.job('one')).status::text, 'given', 'who has to say yes');
select is(tests.told('near', 'rider.job'), 1::bigint, 'and hears of it');

-- What everybody sees ----------------------------------------------------------------------------------
select tests.authenticate_as('near');
select is(public.rider_home() #> '{jobs,0,to}', 'null'::jsonb, 'whose door it is stays hidden until yes');
select is(public.rider_home() #>> '{jobs,0,shop,name}', 'Kiryana', 'the dukan does not');
select tests.authenticate_as('ali');
select is(public.order_rider(tests.id('one')) -> 'rider', 'null'::jsonb, 'the customer hears of a rider who said yes, not before');
select tests.authenticate_as('bina');
select throws_ok($$ select public.order_rider(tests.id('one')) $$, 'P0002', null, 'another customer hears nothing');
select tests.authenticate_as('far');
select throws_ok($$ select public.rider_step(tests.open_job('near'), 'accept') $$, 'P0002', null, 'another rider cannot say yes');
select tests.authenticate_as('near');
select throws_ok($$ select public.rider_step(tests.open_job('near'), 'deliver') $$, '55000', null, 'nothing is delivered before it is picked up');
select is(public.rider_step(tests.open_job('near'), 'accept') #>> '{jobs,0,to,phone}', '+923120004411', 'yes: now the door and the number');
select tests.authenticate_as('ali');
select is(public.order_rider(tests.id('one')) #>> '{rider,name}', 'Near Rider', 'the customer sees who is coming');
select is(public.order_rider(tests.id('one')) -> 'spot', 'null'::jsonb, 'not yet where');
select tests.authenticate_as('near');
select is(public.rider_step(tests.open_job('near'), 'pick') #>> '{jobs,0,status}', 'picked', 'the goods are on the bike');
select throws_ok($$ select public.rider_duty(false) $$, '55000', null, 'nobody goes home with an order in the bag');
select lives_ok($$ select public.rider_spot(33.605, 73.055) $$, 'the phone says where they are');
select tests.clear_authentication();
select is((select status::text from public.customer_orders where id = tests.id('one')), 'out_for_delivery', 'the order is on its way');
select is(tests.told('ali', 'customer_order.out_for_delivery'), 1::bigint, 'and the customer knows');
select tests.authenticate_as('ali');
select is((public.order_rider(tests.id('one')) #>> '{spot,lat}')::numeric, 33.605, 'the customer sees the rider on the map');
select tests.authenticate_as('near');
select throws_ok($$ select public.update_customer_order_status(tests.id('one'), 'delivered') $$, '42501', null, 'only through the step, not by itself');
select lives_ok($$ select public.rider_step(tests.open_job('near'), 'problem', 'Nobody opens') $$, 'a problem is told to the team');
select tests.authenticate_as('mover');
select is(public.order_rider(tests.id('one')) ->> 'problem', 'Nobody opens', 'which sees it on the order');
select tests.authenticate_as('ali');
select is((public.order_rider(tests.id('one')) ->> 'problem') || (public.order_rider(tests.id('one')) #>> '{rider,id}'), null, 'and the customer does not');
select tests.authenticate_as('near');
select is(public.rider_step(tests.open_job('near'), 'deliver') #>> '{today,done}', '1', 'delivered');

-- Whose money it is ----------------------------------------------------------------------------------------
select is((public.rider_home() ->> 'cash_paisa')::bigint, 65000::bigint, 'the cash is on the rider');
select is((public.rider_home() ->> 'pay_paisa')::bigint, 6000::bigint, 'with the pay for one order');
select tests.clear_authentication();
select is((select amount_paisa from public.shop_dues where customer_order_id = tests.id('one') and kind = 'rider'), -60000::bigint, 'TezDukan owes the dukan the goods, not the delivery');
select tests.authenticate_as('ali');
select is(public.order_rider(tests.id('one')) #> '{rider,phone}', 'null'::jsonb, 'afterwards the number is gone');
select is(public.order_rider(tests.id('one')) -> 'spot', 'null'::jsonb, 'and the place');
select tests.authenticate_as('growth');
select throws_ok($$ select public.admin_rider_money((tests.rider('near')).id, 'handed', 1000) $$, '42501', null, 'the growth desk takes no cash');
select tests.authenticate_as('mover');
select throws_ok($$ select public.admin_rider_money((tests.rider('near')).id, 'handed', 70000) $$, '22023', null, 'nobody hands in more than they have');
select is((public.admin_rider_money((tests.rider('near')).id, 'handed', 50000) ->> 'cash_paisa')::bigint, 15000::bigint, 'most of the cash is handed in');
select is((public.admin_rider_money((tests.rider('near')).id, 'paid', 6000) ->> 'owed_paisa')::bigint, 0::bigint, 'and the rider is paid');
select throws_ok($$ select public.admin_void_rider_money((select id from public.rider_ledger where kind = 'took'), 'a mistake') $$, '42501', null, 'what an order wrote stays');
select is((public.admin_void_rider_money((select id from public.rider_ledger where kind = 'handed'), 'a mistake') ->> 'cash_paisa')::bigint, 65000::bigint, 'an entry by hand can be taken back');

-- By itself ---------------------------------------------------------------------------------------------------
select tests.clear_authentication();
select tests.rule('{"assign": "auto", "cash_limit_paisa": 100000}');
select tests.authenticate_as('far');
select public.rider_duty(true, 33.62, 73.07);
select tests.clear_authentication();
select tests.remember('two', tests.bought('ali'));
select tests.authenticate_as('grocer');
select is(public.ask_rider(tests.id('two')) #>> '{rider,name}', 'Far Rider', 'the near one has too much cash in the pocket');
select tests.clear_authentication();
update public.rider_jobs set given_at = now() - interval '5 minutes' where customer_order_id = tests.id('two');
select tests.rule('{"cash_limit_paisa": 1000000}');
select private.send_riders();
select is((tests.job('two')).rider_id, (tests.rider('near')).id, 'no answer in time: the next one');
select is((tests.job('two')).refused, array[(tests.rider('far')).id], 'and the first is not asked again');
select tests.authenticate_as('near');
select public.rider_step(tests.open_job('near'), 'refuse');
select tests.clear_authentication();
select is((tests.job('two')).status::text, 'wanted', 'nobody left: it waits');
select is(tests.told('mover', 'rider.needed'), 2::bigint, 'and the team hears of it');
select tests.authenticate_as('grocer');
select is(public.unask_rider(tests.id('two')) ->> 'can_ask', 'true', 'the dukan can still take it itself');

-- An order that ends takes the job with it, and an online payment leaves no cash -----------------------------------
select tests.clear_authentication();
select tests.rule('{"which": "all"}');
select tests.remember('three', tests.bought('ali', 'jazzcash'));
update public.customer_orders set status = 'placed' where id = tests.id('three');
update public.customer_orders set status = 'accepted' where id = tests.id('three');
select is((tests.job('three')).status::text, 'given', 'every order gets a rider by itself when the team wants that');
select tests.authenticate_as('far');
select public.rider_step(tests.open_job('far'), 'accept') where tests.open_job('far') is not null;
select tests.authenticate_as('near');
select public.rider_step(tests.open_job('near'), 'accept') where tests.open_job('near') is not null;
select tests.clear_authentication();
update public.customer_orders set status = 'out_for_delivery' where id = tests.id('three');
select is((tests.job('three')).status::text, 'picked', 'the dukan says it left: the rider has it');
update public.customer_orders set status = 'delivered' where id = tests.id('three');
select is((tests.job('three')).cash_paisa, 0::bigint, 'paid online: no cash on the rider');
select is((select amount_paisa from public.shop_dues where customer_order_id = tests.id('three') and kind = 'rider'), 5000::bigint, 'the dukan owes the delivery');
select tests.remember('four', tests.bought('bina'));
select private.want_rider(o) from public.customer_orders o where o.id = tests.id('four');
select private.send_riders();
update public.customer_orders set status = 'cancelled' where id = tests.id('four');
select is((tests.job('four')).status::text, 'cancelled', 'a cancelled order needs no rider');

select * from finish();
rollback;
