-- Work the panel does by itself: a coupon for someone new, for someone who stopped ordering and for
-- a regular; a follow-up when a dukan gets no orders or a customer is unhappy; and a friendly word to
-- a dukan that owes TezDukan money. Every rule has its own switch and numbers (group "rules").

-- ---------------------------------------------------------------------------------------------
-- 1. Three more numbers: reminding dukans of what they owe
-- ---------------------------------------------------------------------------------------------

do $$
declare
  v_edit record;
  v_def text;
begin
  for v_edit in
    select * from (values
      ('private.team_defaults()', '''review_on'', true, ''review_stars'', 2',
       '''review_on'', true, ''review_stars'', 2,
      ''dues_on'', false, ''dues_over_paisa'', 200000, ''dues_every_days'', 7'),
      ('private.team_setting_spec(text)', '      "review_stars": {"type": "int", "min": 1, "max": 3, "required": true}',
       '      "review_stars": {"type": "int", "min": 1, "max": 3, "required": true},
      "dues_on": {"type": "bool", "required": true},
      "dues_over_paisa": {"type": "int", "min": 10000, "max": 1000000000, "required": true},
      "dues_every_days": {"type": "int", "min": 1, "max": 90, "required": true}')
    ) as e(fn, old, new)
  loop
    v_def := pg_get_functiondef(v_edit.fn::regprocedure);
    if (length(v_def) - length(replace(v_def, v_edit.old, ''))) / length(v_edit.old) <> 1 then
      raise exception 'Expected text not found once in %: %', v_edit.fn, v_edit.old;
    end if;
    execute replace(v_def, v_edit.old, v_edit.new);
  end loop;
end;
$$;

create index crm_tasks_rule_idx on public.crm_tasks (rule, created_at) where rule is not null;
create index coupons_made_for_idx on public.coupons (made_for, created_at) where made_for is not null;
create index crm_notes_dues_idx on public.crm_notes (shop_id, happened_at) where event = 'dues_reminder';

-- ---------------------------------------------------------------------------------------------
-- 2. Whom a rule is for at this moment
-- ---------------------------------------------------------------------------------------------

-- Every rule looks back a short while only. Switched on for the first time it must not write to
-- everybody who ever left, and it must not send the same person the same thing twice.
create function private.rule_due(p_rule text)
returns table (id uuid, facts jsonb)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_rules jsonb := private.setting('rules');
  v_days integer;
begin
  if p_rule = 'welcome' then
    return query
      select p.id, '{}'::jsonb from public.profiles p
       where p.created_at > now() - interval '3 days' and p.deleted_at is null and p.full_name <> ''
         and p.active_role = 'customer' and not private.is_blocked(p.id)
         and not exists (select 1 from public.shop_staff ss where ss.user_id = p.id and ss.status = 'active')
         and not exists (select 1 from public.org_members m where m.user_id = p.id and m.status = 'active')
         and not exists (select 1 from public.user_roles ur where ur.user_id = p.id and ur.revoked_at is null)
         and not exists (
           select 1 from public.customer_orders o
            where o.customer_id = p.id and o.deleted_at is null and o.status not in ('cancelled', 'rejected'))
         and not exists (
           select 1 from public.coupon_people cp join public.coupons c on c.id = cp.coupon_id
            where cp.user_id = p.id and c.made_for = 'welcome');

  elsif p_rule = 'back' then
    v_days := (v_rules ->> 'back_after_days')::integer;
    return query
      select l.customer_id, jsonb_build_object('days', extract(day from now() - l.last_at)::integer)
        from (
          select o.customer_id, max(o.created_at) as last_at, bool_or(o.status = 'delivered') as bought
            from public.customer_orders o
           where o.customer_id is not null and o.deleted_at is null and o.status not in ('cancelled', 'rejected')
             and o.created_at > now() - make_interval(days => v_days + 30)
           group by o.customer_id
        ) l
        join public.profiles p on p.id = l.customer_id and p.deleted_at is null
       where l.bought and l.last_at < now() - make_interval(days => v_days) and not private.is_blocked(l.customer_id)
         and not exists (
           select 1 from public.coupon_people cp join public.coupons c on c.id = cp.coupon_id
            where cp.user_id = l.customer_id and c.made_for = 'back' and cp.created_at > l.last_at);

  elsif p_rule = 'thanks' then
    return query
      select d.customer_id, jsonb_build_object('orders', d.orders)
        from (
          -- Only those who got something just now; then all of their orders are counted.
          select o.customer_id, count(*)::integer as orders, max(o.delivered_at) as last_at
            from public.customer_orders o
           where o.status = 'delivered' and o.deleted_at is null
             and o.customer_id in (
               select n.customer_id from public.customer_orders n
                where n.status = 'delivered' and n.deleted_at is null and n.delivered_at > now() - interval '2 days')
           group by o.customer_id
        ) d
        join public.profiles p on p.id = d.customer_id and p.deleted_at is null
       where d.orders % (v_rules ->> 'thanks_every')::integer = 0 and not private.is_blocked(d.customer_id)
         and not exists (
           select 1 from public.coupon_people cp join public.coupons c on c.id = cp.coupon_id
            where cp.user_id = d.customer_id and c.made_for = 'thanks' and cp.created_at >= d.last_at);

  elsif p_rule = 'dukan_new' then
    v_days := (v_rules ->> 'dukan_new_days')::integer;
    return query
      select s.id, jsonb_build_object('days', extract(day from now() - s.approved_at)::integer)
        from public.shops s
       where s.status = 'approved' and s.approved_at < now() - make_interval(days => v_days)
         and s.approved_at > now() - make_interval(days => v_days + 30)
         and not exists (select 1 from public.customer_orders o where o.shop_id = s.id and o.deleted_at is null)
         and not exists (select 1 from public.crm_tasks k where k.shop_id = s.id and k.rule = 'dukan_new');

  elsif p_rule = 'dukan_quiet' then
    v_days := (v_rules ->> 'dukan_quiet_days')::integer;
    return query
      select s.id, jsonb_build_object('days', extract(day from now() - l.last_at)::integer)
        from public.shops s
       cross join lateral (
         select max(o.created_at) as last_at from public.customer_orders o where o.shop_id = s.id and o.deleted_at is null
       ) l
       where s.status = 'approved' and l.last_at < now() - make_interval(days => v_days)
         and l.last_at > now() - make_interval(days => v_days + 60)
         -- Once for each silence, and not while somebody is calling them about something worse.
         and not exists (
           select 1 from public.crm_tasks k where k.shop_id = s.id and k.rule = 'dukan_quiet' and k.created_at > l.last_at)
         and not exists (
           select 1 from public.crm_tasks k
            where k.shop_id = s.id and k.rule in ('dukan_missed', 'dukan_quiet') and k.done_at is null and k.is_active);

  elsif p_rule = 'review_bad' then
    return query
      select r.reviewer_id, jsonb_build_object('stars', r.rating, 'review_id', r.id, 'order_id', r.customer_order_id)
        from public.reviews r
        join public.profiles p on p.id = r.reviewer_id and p.deleted_at is null
       where r.customer_order_id is not null and r.created_at > now() - interval '2 days'
         and r.rating <= (v_rules ->> 'review_stars')::integer
         and not exists (
           select 1 from public.crm_tasks k
            where k.person_id = r.reviewer_id and k.rule = 'review_bad' and k.data ->> 'review_id' = r.id::text);

  elsif p_rule = 'dues' then
    return query
      select s.id, jsonb_build_object('balance_paisa', b.owes)
        from public.shops s
        join (
          select d.shop_id, sum(d.amount_paisa)::bigint as owes from public.shop_dues d where d.deleted_at is null group by d.shop_id
        ) b on b.shop_id = s.id
       where s.status = 'approved' and b.owes >= (v_rules ->> 'dues_over_paisa')::bigint
         and not exists (
           select 1 from public.crm_notes n
            where n.shop_id = s.id and n.event = 'dues_reminder'
              and n.happened_at > now() - make_interval(days => (v_rules ->> 'dues_every_days')::integer))
         -- They paid something in the last two days: let them be.
         and not exists (
           select 1 from public.shop_dues d
            where d.shop_id = s.id and d.kind = 'payment' and d.deleted_at is null and d.created_at > now() - interval '2 days');
  end if;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 3. Doing it
-- ---------------------------------------------------------------------------------------------

-- One code a day for each rule, so that a thousand new people do not make a thousand coupons.
create function private.gift_by_rule(p_rule text, p_people uuid[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rules jsonb := private.setting('rules');
  v_amount bigint := (v_rules ->> (p_rule || '_paisa'))::bigint;
  v_min bigint := (v_rules ->> (p_rule || '_min_paisa'))::bigint;
  v_days integer := (v_rules ->> (p_rule || '_days'))::integer;
  v_rs text := (v_amount / 100)::text;
  v_coupon public.coupons%rowtype;
  v_id uuid;
  v_count integer := 0;
begin
  select * into v_coupon from public.coupons c
   where c.made_for = p_rule and c.only_chosen and c.is_active and c.created_at >= private.day_start(private.pkt_today())
     and c.amount_paisa = v_amount and c.min_order_paisa = v_min
     and c.ends_at = private.day_start(private.pkt_today() + v_days + 1)
   order by c.created_at desc limit 1;
  if v_coupon.id is null then
    v_coupon := private.make_gift(
      array[]::uuid[], p_rule,
      case p_rule when 'welcome' then 'SALAM' when 'back' then 'WAPSI' else 'SHUKRIYA' end,
      case p_rule
        when 'welcome' then format('Rs %s off your first order', v_rs)
        when 'back' then format('Rs %s off, we miss you', v_rs)
        else format('Rs %s off, to say thank you', v_rs) end,
      case p_rule
        when 'welcome' then format('پہلے آرڈر پر %s روپے کی رعایت', v_rs)
        when 'back' then format('واپس آئیں، %s روپے کی رعایت', v_rs)
        else format('شکریہ، %s روپے کی رعایت', v_rs) end,
      v_amount, v_min, v_days
    );
    if p_rule = 'welcome' then
      update public.coupons set first_order_only = true where id = v_coupon.id;
    end if;
    perform private.audit(
      'coupon.by_rule', 'coupon', v_coupon.id, null, null, null,
      jsonb_build_object('code', v_coupon.code, 'amount_paisa', v_amount, 'made_for', p_rule, 'is_active', true),
      jsonb_build_object('desk', 'growth', 'name', v_coupon.code)
    );
  end if;
  for v_id in
    insert into public.coupon_people (coupon_id, user_id) select v_coupon.id, unnest(p_people)
    on conflict (coupon_id, user_id) do nothing returning user_id
  loop
    perform private.notify(
      v_id, 'promotion', v_coupon.title, 'Code ' || v_coupon.code,
      jsonb_build_object('event', 'coupon.' || p_rule, 'code', v_coupon.code, 'amount_paisa', v_amount,
                         'min_paisa', v_min, 'ends_at', v_coupon.ends_at), '/'
    );
    insert into public.crm_notes (person_id, kind, event, data)
    values (v_id, 'system', 'coupon', jsonb_build_object('code', v_coupon.code, 'amount_paisa', v_amount, 'rule', p_rule));
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

create function private.run_rule(p_rule text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row record;
  v_people uuid[];
  v_count integer := 0;
begin
  if p_rule in ('welcome', 'back', 'thanks') then
    -- The rest of a long list has its turn a quarter of an hour later.
    select array_agg(d.id) into v_people from (select x.id from private.rule_due(p_rule) x limit 500) d;
    return case when v_people is null then 0 else private.gift_by_rule(p_rule, v_people) end;
  end if;

  for v_row in select d.id, d.facts from private.rule_due(p_rule) d limit 200 loop
    if p_rule = 'dues' then
      perform private.notify_shop(
        v_row.id, array['settings'], 'payment', format('Rs %s to pay to TezDukan', (v_row.facts ->> 'balance_paisa')::bigint / 100), null,
        jsonb_build_object('event', 'dues.reminder') || v_row.facts, '/dukan/reports'
      );
      insert into public.crm_notes (shop_id, kind, event, data) values (v_row.id, 'system', 'dues_reminder', v_row.facts);
    elsif p_rule = 'review_bad' then
      insert into public.crm_tasks (person_id, kind, title, due_at, assigned_to, rule, data)
      values (v_row.id, 'call', format('Gave %s of 5 stars', v_row.facts ->> 'stars'), now(),
              (select k.keeper_id from public.crm_cards k where k.person_id = v_row.id), p_rule, v_row.facts);
    else
      insert into public.crm_tasks (shop_id, kind, title, due_at, assigned_to, rule, data)
      values (v_row.id, 'call',
              format(case p_rule when 'dukan_new' then 'No order yet after %s days' else 'No orders for %s days' end, v_row.facts ->> 'days'),
              now(), (select k.keeper_id from public.crm_cards k where k.shop_id = v_row.id), p_rule, v_row.facts);
    end if;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- Every quarter of an hour. Nobody wants a coupon or a call about money at night, and a thank-you
-- that waits for the morning is still a thank-you.
create function private.run_rules()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rules jsonb := private.setting('rules');
  v_hour integer := extract(hour from now() at time zone 'Asia/Karachi');
  v_rule record;
  v_done jsonb := '{}'::jsonb;
begin
  if not pg_try_advisory_xact_lock(hashtext('tezdukan.rules')) then
    return v_done;
  end if;
  for v_rule in
    select * from (values
      ('welcome', 'welcome_on', 9, 21), ('back', 'back_on', 11, 20), ('thanks', 'thanks_on', 9, 21),
      ('dukan_new', 'dukan_new_on', 10, 17), ('dukan_quiet', 'dukan_quiet_on', 10, 17),
      ('review_bad', 'review_on', 9, 20), ('dues', 'dues_on', 11, 17)
    ) as r(rule, switch, from_hour, to_hour)
  loop
    continue when not (v_rules ->> v_rule.switch)::boolean or v_hour not between v_rule.from_hour and v_rule.to_hour;
    begin
      v_done := v_done || jsonb_build_object(v_rule.rule, private.run_rule(v_rule.rule));
    exception when others then
      -- One rule that trips must not stop the others.
      raise warning 'Rule % failed: %', v_rule.rule, sqlerrm;
    end;
  end loop;
  return v_done;
end;
$$;
select cron.schedule('tezdukan-rules', '*/15 * * * *', 'select private.run_rules()');

-- ---------------------------------------------------------------------------------------------
-- 4. What came of it
-- ---------------------------------------------------------------------------------------------

create function public.admin_rules()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_from timestamptz := now() - interval '30 days';
begin
  perform private.require_desk('growth');
  return jsonb_build_object(
    'gifts', (
      select jsonb_object_agg(r.rule, jsonb_build_object(
        'now', (select count(*) from private.rule_due(r.rule)),
        'sent', (select count(*) from public.coupon_people cp join public.coupons c on c.id = cp.coupon_id
                  where c.made_for = r.rule and cp.created_at > v_from),
        'used', u.used, 'off_paisa', u.off, 'sales_paisa', u.sales))
        from unnest(array['welcome', 'back', 'thanks']) as r(rule)
       cross join lateral (
         select count(*) as used, coalesce(sum(x.discount_paisa), 0)::bigint as off, coalesce(sum(o.total_paisa), 0)::bigint as sales
           from public.coupons c
           join public.coupon_uses x on x.coupon_id = c.id
           join public.customer_orders o on o.id = x.customer_order_id and o.status not in ('cancelled', 'rejected') and o.deleted_at is null
          where c.made_for = r.rule and x.created_at > v_from
       ) u
    ),
    'tasks', (
      select jsonb_object_agg(r.rule, jsonb_build_object(
        'now', (select count(*) from private.rule_due(r.rule)), 'made', m.made, 'done', m.done, 'better', m.better))
        from unnest(array['dukan_new', 'dukan_quiet', 'review_bad']) as r(rule)
       cross join lateral (
         -- Better: the dukan got an order after it, or the customer ordered again.
         select count(*) as made, count(k.done_at) as done,
                count(*) filter (where exists (
                  select 1 from public.customer_orders o
                   where (o.shop_id = k.shop_id or o.customer_id = k.person_id) and o.created_at > k.created_at
                     and o.deleted_at is null and o.status not in ('cancelled', 'rejected'))) as better
           from public.crm_tasks k
          where k.rule = r.rule and k.is_active and k.created_at > v_from
       ) m
    ),
    'dues', (
      select jsonb_build_object(
        'now', (select count(*) from private.rule_due('dues')), 'sent', count(*), 'dukans', count(distinct n.shop_id),
        'paid_paisa', coalesce((
          select -sum(d.amount_paisa) from public.shop_dues d
           where d.kind = 'payment' and d.deleted_at is null and exists (
             select 1 from public.crm_notes f
              where f.shop_id = d.shop_id and f.event = 'dues_reminder' and f.happened_at > v_from and f.happened_at < d.created_at)
        ), 0)::bigint)
        from public.crm_notes n where n.event = 'dues_reminder' and n.happened_at > v_from
    )
  );
end;
$$;

do $$
declare
  v_fn regprocedure;
begin
  revoke all on function public.admin_rules() from public, anon;
  grant execute on function public.admin_rules() to authenticated, service_role;
  foreach v_fn in array array[
    'private.rule_due(text)'::regprocedure, 'private.gift_by_rule(text, uuid[])'::regprocedure,
    'private.run_rule(text)'::regprocedure, 'private.run_rules()'::regprocedure
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', v_fn);
  end loop;
end;
$$;
