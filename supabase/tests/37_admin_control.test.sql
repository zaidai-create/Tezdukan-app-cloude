-- Changing things from the control panel: who may, what is checked, what is written down, and
-- how it is undone, scheduled, or proposed by the assistant.
begin;
\ir helpers/setup.psql
select plan(94);

select tests.make_admin('boss');
select tests.create_user('owner');
select tests.create_user('shopper');
select tests.create_user('clerk', '+923110001122', 'Clerk Sahib');
select tests.create_user('writer');
select tests.create_user('runner');
select tests.create_user('promoter');
select tests.make_area('kohsar');
select tests.make_shop('kiryana', 'owner', 'approved', tests.id('kohsar'));
select tests.make_shop('new_mart', 'owner', 'pending');
select tests.make_org('traders', 'owner');
select tests.make_address('home', 'shopper');
grant insert, update on tests.refs to authenticated;
insert into public.user_roles (user_id, role, desks) values
  (tests.id('writer'), 'support', array['catalog']),
  (tests.id('runner'), 'support', array['orders', 'delivery']),
  (tests.id('promoter'), 'support', array['growth']);
insert into public.storefront_settings (shop_id, is_live, min_order_paisa, delivery_fee_paisa) values (tests.id('kiryana'), true, 0, 2000);
insert into public.shop_inventory (shop_id, name, selling_price_paisa, qty_on_hand, is_visible_online)
values (tests.id('kiryana'), 'Testo Chai 95 g', 50000, 50, true) returning tests.remember('chai', id);
update public.platform_settings set value = '{}'::jsonb;

-- The newest line the panel wrote about something. (One transaction: created_at never moves.)
create function tests.log_id(p_action text, p_entity uuid default null) returns uuid language sql security definer as $$
  select l.id from public.audit_logs l
   where l.action = p_action and l.metadata ? 'desk' and (p_entity is null or l.entity_id = p_entity)
     and not l.metadata ? 'undo_of' and l.created_at = now()
   order by l.cmin::text::bigint desc limit 1
$$;
create function tests.log(p_action text, p_entity uuid default null) returns public.audit_logs language sql security definer as $$
  select l from public.audit_logs l where l.id = tests.log_id(p_action, p_entity)
$$;
create function tests.told(p_user text, p_event text) returns integer language sql security definer as $$
  select count(*)::integer from public.notifications where user_id = tests.id(p_user) and data ->> 'event' = p_event
$$;
grant execute on function tests.log_id(text, uuid), tests.log(text, uuid), tests.told(text, text) to authenticated;

-- Settings ---------------------------------------------------------------------------------------
select tests.authenticate_as('shopper');
select throws_ok($$ select public.admin_save_setting('ordering', '{"customer_orders": false}') $$, '42501', 'not_allowed', 'a customer cannot change a setting');
select throws_ok($$ select public.admin_settings() $$, '42501', 'not_allowed', 'or list them for editing');
select tests.authenticate_as('runner');
select throws_ok($$ select public.admin_save_setting('ordering', '{"customer_orders": false}') $$, '42501', 'not_allowed', 'the delivery desk cannot switch ordering off');
select is(public.admin_save_setting('delivery', '{"fee_paisa": 6000}') ->> 'fee_paisa', '6000', 'but sets the delivery fee');
select is((public.admin_settings() -> 'ordering' ->> 'can_edit')::boolean, false, 'the panel knows which boxes to lock');
select is(public.admin_settings() ? 'money', false, 'and hides the commission from them');

select tests.authenticate_as('boss');
select throws_ok($$ select public.admin_save_setting('ordering', '{"nonsense": 1}') $$, '22023', 'unknown_field', 'a field that does not exist is refused');
select throws_ok($$ select public.admin_save_setting('nonsense', '{}') $$, '22023', 'unknown_setting', 'so is a group that does not exist');
select throws_ok($$ select public.admin_save_setting('delivery', '{"fee_paisa": 100001}') $$, '22023', 'invalid_setting', 'a fee over the limit is refused');
select throws_ok($$ select public.admin_save_setting('delivery', '{"fee_paisa": "50"}') $$, '22023', 'invalid_setting', 'so is text where a number belongs');
select throws_ok($$ select public.admin_save_setting('ordering', '{"opens_at": "09:00"}') $$, '22023', 'invalid_setting', 'opening needs a closing time');
select throws_ok($$ select public.admin_save_setting('announcement', '{"on": true}') $$, '22023', 'invalid_setting', 'an announcement needs words');
select throws_ok($$ select public.admin_save_setting('announcement', '{"link": "javascript:alert(1)"}') $$, '22023', 'invalid_setting', 'a link stays in the app or on https');
select throws_ok($$ select public.admin_save_setting('announcement', '{"audiences": ["customer", "martians"]}') $$, '22023', 'invalid_setting', 'only audiences that exist');
select throws_ok($$ select public.admin_save_setting('android', '{"latest_code": 9, "min_code": 10}') $$, '22023', 'invalid_setting', 'the oldest allowed app cannot be newer than the latest');
select is(public.admin_save_setting('support', '{"whatsapp": "0300 1234567"}') ->> 'whatsapp', '+923001234567', 'a phone is stored in one shape');
select is(
  public.admin_save_setting('home', '{"sections": [{"id": "deals", "on": true}, {"id": "banners", "on": false}]}') -> 'sections' -> 1,
  '{"id": "banners", "on": false}'::jsonb, 'home sections keep the order given'
);
select is(
  jsonb_array_length((select value -> 'sections' from public.platform_settings where key = 'home')), 11,
  'and the ones left out follow, so none is lost'
);
select public.admin_save_setting('ordering', '{"customer_orders": false, "message_en": "Back at 6"}');
select is((tests.log('setting.saved')).after, '{"customer_orders": false, "message_en": "Back at 6"}'::jsonb, 'the log keeps only what changed');
select is((tests.log('setting.saved')).before, '{"customer_orders": true, "message_en": null}'::jsonb, 'and what it was before');

-- Undo ---------------------------------------------------------------------------------------------
select tests.remember('ordering_off', tests.log_id('setting.saved'));
select tests.authenticate_as('runner');
select throws_ok(format('select public.admin_undo(%L)', tests.id('ordering_off')), '42501', 'not_allowed', 'undo needs the same desk as the change');
select tests.authenticate_as('boss');
select lives_ok(format('select public.admin_undo(%L)', tests.id('ordering_off')), 'an owner undoes it');
select is((select value ->> 'customer_orders' from public.platform_settings where key = 'ordering'), 'true', 'and the old value is back');
select throws_ok(format('select public.admin_undo(%L)', tests.id('ordering_off')), '55000', 'already_undone', 'once');

-- Everything that can be edited ----------------------------------------------------------------------
select tests.authenticate_as('writer');
select tests.remember('testo', (public.admin_save('brand', null, '{"name": " Testo ", "name_ur": ""}') ->> 'id')::uuid);
select is((select name || '/' || slug || '/' || coalesce(name_ur, '-') from public.brands where id = tests.id('testo')), 'Testo/testo/-', 'the catalog desk adds a brand, trimmed and with its address');
select tests.remember('testo2', (public.admin_save('brand', null, '{"name": "Testo"}') ->> 'id')::uuid);
select is((select slug from public.brands where id = tests.id('testo2')), 'testo-2', 'a second one with the same name gets its own');
select throws_ok($$ select public.admin_save('brand', null, '{"name_ur": "x"}') $$, '22023', 'invalid_input', 'a brand needs a name');
select throws_ok(format($$ select public.admin_save('brand', %L, '{"slug": "hack"}') $$, tests.id('testo')), '22023', 'unknown_field', 'only listed columns may change');
select throws_ok(format($$ select public.admin_save('brand', %L, '{"logo_path": "../../secret"}') $$, tests.id('testo')), '22023', 'invalid_input', 'a picture is a path in our storage');
select throws_ok($$ select public.admin_save('brand', gen_random_uuid(), '{"name": "Ghost"}') $$, 'P0002', 'not_found', 'nothing is made by editing something that is not there');
select throws_ok(format($$ select public.admin_save('shop', %L, '{"name": "Mine now"}') $$, tests.id('kiryana')), '42501', 'not_allowed', 'the catalog desk cannot edit a dukan');
select is((tests.log('brand.added', tests.id('testo'))).actor_id, tests.id('writer'), 'the log says who');
select public.admin_undo(tests.log_id('brand.added', tests.id('testo')));
select tests.clear_authentication();
select is((select is_active from public.brands where id = tests.id('testo')), false, 'undoing an addition hides it');

select tests.authenticate_as('boss');
select is(public.admin_save('shop', tests.id('kiryana'), '{"phone": "0312 7654321", "name": "Kiryana One"}') -> 'changed' ->> 'phone', '+923127654321', 'a dukan is edited, its phone in one shape');
select throws_ok(format($$ select public.admin_save('shop', %L, '{"phone": "12"}') $$, tests.id('kiryana')), '22023', 'invalid_input', 'a phone that is not one is refused');
select throws_ok(format($$ select public.admin_save('shop', %L, '{"status": "approved"}') $$, tests.id('kiryana')), '22023', 'unknown_field', 'approval has its own door');
select throws_ok(format($$ select public.admin_save('person', %L, '{"phone": "+923000000000"}') $$, tests.id('shopper')), '22023', 'unknown_field', 'nobody''s login number is changed from here');
select public.admin_save('terms', tests.id('kiryana'), '{"delivery_fee_paisa": 0, "is_featured": true}');
select is((select delivery_fee_paisa || '/' || terms_by from public.storefront_settings where shop_id = tests.id('kiryana')), '0/admin', 'a deal for one dukan applies at once');
select is(tests.told('owner', 'shop.terms_changed'), 1, 'and the dukandar is told');
select public.admin_save('area', tests.id('kohsar'), '{"delivery_paused": true, "pause_reason": "Rain"}');
select is((select is_live from public.storefront_settings where shop_id = tests.id('kiryana')), false, 'pausing an area takes its dukans offline');
select is(tests.told('owner', 'area.paused'), 1, 'and tells them');
select public.admin_undo(tests.log_id('area.saved', tests.id('kohsar')));
select is((select is_live from public.storefront_settings where shop_id = tests.id('kiryana')), true, 'one undo brings them all back');

-- Words ------------------------------------------------------------------------------------------------
select public.admin_set_text('ur', 'nav.home', 'گھر');
select tests.authenticate_anon();
select is((select value from public.app_texts where locale = 'ur' and key = 'nav.home'), 'گھر', 'the app reads the new wording');
select tests.authenticate_as('boss');
select throws_ok($$ select public.admin_set_text('ur', 'not a key', 'x') $$, '22023', 'invalid_input', 'only real keys');
select public.admin_undo(tests.log_id('text.saved'));
select is((select value from public.app_texts where locale = 'ur' and key = 'nav.home'), null, 'undo gives the original words back');

-- Blocking -----------------------------------------------------------------------------------------------
select throws_ok(format('select public.admin_set_block(%L, true)', tests.id('shopper')), '22023', 'reason_required', 'blocking needs a reason');
select public.admin_set_block(tests.id('shopper'), true, 'Fake orders');
select is(private.is_blocked(tests.id('shopper')), true, 'the person is blocked');
select public.admin_undo(tests.log_id('person.blocked'));
select is(private.is_blocked(tests.id('shopper')), false, 'and let back in by undo');
select throws_ok(format($$ select public.admin_set_block(%L, true, 'Bad mood') $$, tests.id('writer')), '55000', 'on_the_team', 'the team is not blocked but removed');

-- The team -------------------------------------------------------------------------------------------------
select tests.authenticate_as('writer');
select throws_ok($$ select public.admin_set_team('0311 0001122', 'owner') $$, '42501', 'not_allowed', 'staff cannot make owners');
select tests.authenticate_as('boss');
select is(public.admin_set_team('0311 0001122', 'staff', array['money', 'people', 'nonsense']) -> 'desks', '["people", "money"]'::jsonb, 'an owner adds staff by phone, with real desks only');
select throws_ok($$ select public.admin_set_team('0311 0001122', 'staff', '{}') $$, '22023', 'invalid_input', 'staff need a desk');
select throws_ok($$ select public.admin_set_team('0311 9998877', 'staff', array['orders']) $$, 'P0002', 'person_not_found', 'only people with an account');
select throws_ok(
  format($$ select public.admin_set_team(%L, 'none') $$, (select phone from public.profiles where id = tests.id('boss'))),
  '55000', 'not_yourself', 'an owner cannot remove themselves'
);
select tests.authenticate_as('clerk');
select public.switch_active_context('admin');
select lives_ok(format('select public.approve_shop(%L)', tests.id('new_mart')), 'the people desk approves a dukan');
select tests.authenticate_as('boss');
select public.admin_set_team('0311 0001122', 'none');
select is((select active_role::text from public.profiles where id = tests.id('clerk')), 'customer', 'someone taken off the team is back to being a customer');
select is(jsonb_array_length(public.admin_team()) >= 3, true, 'the team list shows who is left');
select is((public.admin_team() @> jsonb_build_array(jsonb_build_object('id', tests.id('clerk')))), false, 'without them');

-- Orders moved by the team ------------------------------------------------------------------------------------
select tests.authenticate_as('shopper');
select tests.remember('order', (public.place_customer_order(
  tests.id('kiryana'), jsonb_build_array(jsonb_build_object('inventory_id', tests.id('chai'), 'qty', 2)), tests.id('home')) ->> 'id')::uuid);
select tests.authenticate_as('runner');
select throws_ok(format($$ select public.update_customer_order_status(%L, 'accepted') $$, tests.id('order')), '42501', 'not_allowed', 'the orders desk is not dukan staff');
select is(public.admin_move_order('customer', tests.id('order'), 'accepted') ->> 'status', 'accepted', 'but moves an order from the panel');
select public.admin_move_order('customer', tests.id('order'), 'out_for_delivery');
select throws_ok(format($$ select public.admin_move_order('customer', %L, 'cancelled') $$, tests.id('order')), '22023', 'reason_required', 'cancelling needs a reason');
select throws_ok(format($$ select public.admin_move_order('customer', %L, 'placed') $$, tests.id('order')), '55000', 'invalid_transition', 'an order never goes back');
select is(public.admin_move_order('customer', tests.id('order'), 'cancelled', 'Customer not home') ->> 'status', 'cancelled', 'the team can close an order that is stuck on the way');
select tests.clear_authentication();
select is(tests.told('owner', 'customer_order.moved_by_team'), 3, 'the dukan hears about every step');
select is(tests.told('shopper', 'customer_order.cancelled'), 1, 'and so does the customer');
insert into public.orders (order_number, shop_id, org_id, source, status, payment_method, subtotal_paisa, total_paisa, ordered_total_paisa)
select 'T-900001', tests.id('kiryana'), tests.id('traders'), 'app', 'new', 'cod', 10000, 10000, 10000 returning tests.remember('b2b', id);
insert into public.order_status_history (order_id, org_id, shop_id, to_status) values (tests.id('b2b'), tests.id('traders'), tests.id('kiryana'), 'new');
select tests.authenticate_as('runner');
select is(public.admin_move_order('b2b', tests.id('b2b'), 'confirmed') ->> 'status', 'confirmed', 'stock orders move too');
select is(public.admin_move_order('b2b', tests.id('b2b'), 'cancelled', 'Out of stock') ->> 'status', 'cancelled', 'and can be cancelled');

-- The panel's own door -------------------------------------------------------------------------------------------
select tests.clear_authentication();
create temporary table made (answer jsonb) on commit drop;
grant all on made to public;
select tests.authenticate_as('boss');
insert into made select public.admin_change('entity', jsonb_build_object('entity', 'shop', 'id', tests.id('kiryana')), '{"tier": "gold"}');
select is((select public.admin_undo((answer ->> 'undo')::uuid) ->> 'undone' from made), 'true', 'a change made in the panel says how to undo it');
select is((public.admin_change('entity', jsonb_build_object('entity', 'shop', 'id', tests.id('kiryana')), '{"name": "Kiryana One"}') ->> 'undo'), null, 'nothing changed: nothing to undo');
select tests.authenticate_as('shopper');
select throws_ok($$ select public.admin_change('setting', '{"key": "ordering"}', '{"customer_orders": false}') $$, '42501', 'not_allowed', 'and the door is for the team');

-- The growth desk -----------------------------------------------------------------------------------------------
select tests.authenticate_as('promoter');
select throws_ok($$ select public.admin_save('terms', tests.id('kiryana'), '{"commission_bps": 0}') $$, '42501', 'not_allowed', 'promotions cannot touch the terms of a dukan');
select throws_ok($$ select public.admin_save('featured', tests.id('kiryana'), '{"commission_bps": 0}') $$, '22023', 'unknown_field', 'not by another name either');
select lives_ok($$ select public.admin_save('featured', tests.id('new_mart'), '{"is_featured": true}') $$, 'but they put a dukan first');
select is((select l.metadata ->> 'name' || '/' || (l.metadata ->> 'desk') from tests.log('featured.saved', tests.id('new_mart')) l), 'New Mart/growth', 'the log says which dukan, and whose work it was');
select lives_ok($$ insert into storage.objects (bucket_id, name) values ('product-images', 'banners/eid.webp') $$, 'they upload the picture of a banner');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('product-images', 'master/x/front.webp') $$, '42501', null, 'and none of the catalog');
select tests.clear_authentication();
select ok((select is_featured from public.shop_overrides where shop_id = tests.id('new_mart')), 'and it is first');

-- Later --------------------------------------------------------------------------------------------------------
select tests.authenticate_as('boss');
select throws_ok($$ select public.admin_schedule('setting', '{"key": "delivery"}', '{"fee_paisa": 9000}', now() - interval '1 day') $$, '22023', 'invalid_input', 'later means later');
select throws_ok($$ select public.admin_schedule('setting', '{"key": "delivery"}', '{"fee_paisa": -1}', now() + interval '1 day') $$, '22023', 'invalid_setting', 'a bad change is refused now, not at midnight');
select tests.remember('later', (public.admin_schedule('setting', '{"key": "delivery"}', '{"fee_paisa": 9000}', now() + interval '1 day') ->> 'id')::uuid);
select is((select value ->> 'fee_paisa' from public.platform_settings where key = 'delivery'), '6000', 'nothing changes yet');
select tests.clear_authentication();
select is(private.run_schedule(), 0, 'and nothing runs before its time');
update public.platform_schedule set run_at = now() - interval '1 minute' where id = tests.id('later');
select is(private.run_schedule(), 1, 'when it is time, it runs');
select is((select value ->> 'fee_paisa' from public.platform_settings where key = 'delivery'), '9000', 'as saved');
select is((tests.log('setting.saved')).actor_id, tests.id('boss'), 'in the name of the person who saved it');

-- The assistant ------------------------------------------------------------------------------------------------
select tests.authenticate_as('runner');
select throws_ok($$ select public.admin_propose('setting', '{"key": "ordering"}', '{"customer_orders": false}') $$, '42501', 'not_allowed', 'the assistant can only propose what the person may do');
select tests.remember('idea', (public.admin_propose('setting', '{"key": "delivery"}', '{"fee_paisa": 4000}', 'fee 40 kar do') ->> 'id')::uuid);
select is((select result -> 'before' ->> 'fee_paisa' || '>' || (result -> 'after' ->> 'fee_paisa') from public.ai_actions where id = tests.id('idea')), '9000>4000', 'a proposal shows before and after');
select is((select value ->> 'fee_paisa' from public.platform_settings where key = 'delivery'), '9000', 'and changes nothing');
select tests.authenticate_as('boss');
select throws_ok(format('select public.admin_confirm(%L)', tests.id('idea')), 'P0002', 'not_found', 'nobody else can confirm it');
select tests.authenticate_as('runner');
select is(public.admin_confirm(tests.id('idea')) ->> 'status', 'executed', 'the person confirms it');
select is((select value ->> 'fee_paisa' from public.platform_settings where key = 'delivery'), '4000', 'and it is done');
select throws_ok(format('select public.admin_confirm(%L)', tests.id('idea')), '55000', 'already_decided', 'once');

-- Reading it back ------------------------------------------------------------------------------------------------
select tests.authenticate_as('writer');
select is((select count(*)::integer from jsonb_array_elements(public.admin_activity()) e where e ->> 'desk' <> 'catalog'), 0, 'staff see the activity of their own desks');
select ok(public.admin_find('Testo') @> '[{"kind": "brand", "title": "Testo"}]' and not public.admin_find('Kiryana One') @> '[{"kind": "shop"}]', 'and find only what their desk works with');
select tests.authenticate_as('boss');
select ok(public.admin_find('Kiryana One') @> jsonb_build_array(jsonb_build_object('kind', 'shop', 'id', tests.id('kiryana'))), 'an owner finds a dukan by name');

select * from finish();
rollback;
