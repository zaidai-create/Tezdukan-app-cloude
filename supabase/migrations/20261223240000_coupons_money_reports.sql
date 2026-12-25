-- The control panel, part 4: coupons, what each dukan and TezDukan owe each other, and reports.

-- ---------------------------------------------------------------------------------------------
-- Coupons
-- ---------------------------------------------------------------------------------------------
create type public.coupon_kind as enum ('percent', 'amount', 'free_delivery');

create table public.coupons (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  title text not null,
  title_ur text,
  kind public.coupon_kind not null,
  percent integer,
  amount_paisa bigint,
  -- The most a percentage can take off.
  max_discount_paisa bigint,
  min_order_paisa bigint not null default 0,
  total_limit integer,
  per_person_limit integer not null default 1,
  first_order_only boolean not null default false,
  -- Empty means every dukan, every area.
  shop_ids uuid[],
  area_ids uuid[],
  -- Who gives the money away. The dukan collects the reduced bill, so a coupon paid by
  -- TezDukan is owed back to the dukan (see shop_dues).
  paid_by text not null default 'platform',
  -- Shown to customers at checkout; otherwise only people who know the code can use it.
  is_listed boolean not null default true,
  is_active boolean not null default true,
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  constraint coupons_code_check check (code ~ '^[A-Z0-9]{3,20}$'),
  constraint coupons_title_check check (char_length(title) between 2 and 80),
  constraint coupons_title_ur_check check (char_length(title_ur) between 2 and 80),
  constraint coupons_percent_check check (percent between 1 and 100),
  constraint coupons_amount_paisa_check check (amount_paisa between 100 and 10000000),
  constraint coupons_max_discount_paisa_check check (max_discount_paisa between 100 and 10000000),
  constraint coupons_min_order_paisa_check check (min_order_paisa between 0 and 100000000),
  constraint coupons_total_limit_check check (total_limit between 1 and 1000000),
  constraint coupons_per_person_limit_check check (per_person_limit between 1 and 1000),
  constraint coupons_paid_by_check check (paid_by in ('platform', 'dukan')),
  constraint coupons_ends_at_check check (ends_at > starts_at),
  -- The kind says which number it needs.
  constraint coupons_value_check check (case kind
    when 'percent' then percent is not null
    when 'amount' then amount_paisa is not null
    else true
  end)
);
comment on table public.coupons is 'Discount codes for customers, made in the control panel. Checked by private.coupon_problem.';
create index coupons_created_by_idx on public.coupons (created_by);
create index coupons_listed_idx on public.coupons (starts_at) where is_active and is_listed;

create table public.coupon_uses (
  id uuid primary key default gen_random_uuid(),
  coupon_id uuid not null references public.coupons (id) on delete restrict,
  customer_order_id uuid not null unique references public.customer_orders (id) on delete cascade,
  shop_id uuid not null references public.shops (id) on delete cascade,
  user_id uuid references public.profiles (id) on delete set null,
  -- A snapshot: the order keeps its words if the coupon changes later.
  code text not null,
  title text not null,
  paid_by text not null check (paid_by in ('platform', 'dukan')),
  discount_paisa bigint not null check (discount_paisa >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null
);
comment on table public.coupon_uses is 'Which order used which coupon. Written only while an order is placed or its items change.';
create index coupon_uses_coupon_id_idx on public.coupon_uses (coupon_id, user_id);
create index coupon_uses_user_id_idx on public.coupon_uses (user_id);
create index coupon_uses_shop_id_idx on public.coupon_uses (shop_id);
create index coupon_uses_created_by_idx on public.coupon_uses (created_by);

create trigger set_row_metadata before insert or update on public.coupons for each row execute function private.set_row_metadata();
create trigger set_row_metadata before insert or update on public.coupon_uses for each row execute function private.set_row_metadata();
alter table public.coupons enable row level security;
alter table public.coupon_uses enable row level security;
revoke all on public.coupons, public.coupon_uses from anon;
revoke insert, update, delete on public.coupons, public.coupon_uses from authenticated;
grant select on public.coupons, public.coupon_uses to authenticated;
grant all on public.coupons, public.coupon_uses to service_role;
create policy coupons_select on public.coupons for select to authenticated
  using ((select private.has_desk('growth', 'money', 'support')));
create policy coupon_uses_select on public.coupon_uses for select to authenticated
  using (
    user_id = (select auth.uid())
    or private.has_shop_permission(shop_id, 'customer_orders')
    or (select private.has_desk('growth', 'money', 'orders', 'support'))
  );

create or replace function private.coupon_code(p_code text)
returns text
language sql
immutable
set search_path = ''
as $$
  select nullif(upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g')), '')
$$;

-- What a coupon takes off a bill, in whole rupees and never more than the bill.
create or replace function private.coupon_discount(p_coupon public.coupons, p_subtotal bigint, p_fee bigint)
returns bigint
language sql
immutable
set search_path = ''
as $$
  select case (p_coupon).kind
    when 'free_delivery' then greatest(coalesce(p_fee, 0), 0)
    when 'amount' then least((p_coupon).amount_paisa, p_subtotal)
    else least(
      p_subtotal,
      coalesce((p_coupon).max_discount_paisa, p_subtotal),
      (p_subtotal * (p_coupon).percent / 100) / 100 * 100
    )
  end
$$;

-- Why this person cannot use this coupon at this dukan for this much; null when they can.
create or replace function private.coupon_problem(p_coupon public.coupons, p_user_id uuid, p_shop_id uuid, p_subtotal bigint)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_used integer;
begin
  if (p_coupon).id is null or not (p_coupon).is_active then
    return 'coupon_not_found';
  elsif (p_coupon).starts_at > now() then
    return 'coupon_not_started';
  elsif (p_coupon).ends_at <= now() then
    return 'coupon_ended';
  end if;
  if cardinality(coalesce((p_coupon).shop_ids, '{}')) > 0 and not p_shop_id = any ((p_coupon).shop_ids) then
    return 'coupon_other_dukan';
  end if;
  if cardinality(coalesce((p_coupon).area_ids, '{}')) > 0 and not exists (
    select 1 from public.shops s join public.service_areas a on a.id = s.area_id
     where s.id = p_shop_id and (a.id = any ((p_coupon).area_ids) or a.parent_id = any ((p_coupon).area_ids))
  ) then
    return 'coupon_other_dukan';
  end if;
  if (p_coupon).first_order_only and exists (
    select 1 from public.customer_orders o
     where o.customer_id = p_user_id and o.deleted_at is null and o.status not in ('cancelled', 'rejected')
  ) then
    return 'coupon_first_order';
  end if;
  -- An order that was cancelled gives its coupon back.
  select count(*) into v_used from public.coupon_uses u join public.customer_orders o on o.id = u.customer_order_id
   where u.coupon_id = (p_coupon).id and u.user_id = p_user_id and o.status not in ('cancelled', 'rejected');
  if v_used >= (p_coupon).per_person_limit then
    return 'coupon_used';
  end if;
  if (p_coupon).total_limit is not null then
    select count(*) into v_used from public.coupon_uses u join public.customer_orders o on o.id = u.customer_order_id
     where u.coupon_id = (p_coupon).id and o.status not in ('cancelled', 'rejected');
    if v_used >= (p_coupon).total_limit then
      return 'coupon_used_up';
    end if;
  end if;
  if p_subtotal < (p_coupon).min_order_paisa then
    return 'coupon_minimum';
  end if;
  return null;
end;
$$;

-- The delivery fee this dukan charges for a basket of this size.
create or replace function private.delivery_fee_for(p_shop_id uuid, p_subtotal bigint)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when ss.free_delivery_above_paisa is not null and p_subtotal >= ss.free_delivery_above_paisa then 0
    else coalesce(ss.delivery_fee_paisa, 0)
  end
    from public.storefront_settings ss where ss.shop_id = p_shop_id
$$;

create or replace function private.coupon_offer(p_coupon public.coupons, p_user_id uuid, p_shop_id uuid, p_subtotal bigint)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_problem text := private.coupon_problem(p_coupon, p_user_id, p_shop_id, p_subtotal);
  v_discount bigint;
begin
  if v_problem = 'coupon_not_found' then
    return jsonb_build_object('error', v_problem);
  end if;
  v_discount := coalesce(private.coupon_discount(p_coupon, p_subtotal, private.delivery_fee_for(p_shop_id, p_subtotal)), 0);
  return jsonb_build_object(
    'code', (p_coupon).code, 'title', (p_coupon).title, 'title_ur', (p_coupon).title_ur, 'kind', (p_coupon).kind,
    'percent', (p_coupon).percent, 'amount_paisa', (p_coupon).amount_paisa,
    'max_discount_paisa', (p_coupon).max_discount_paisa,
    'min_order_paisa', (p_coupon).min_order_paisa, 'ends_at', (p_coupon).ends_at,
    'discount_paisa', case when v_problem is null then v_discount else 0 end,
    'error', coalesce(v_problem, case when v_discount = 0 then 'coupon_nothing_off' end)
  );
end;
$$;

-- A code typed at checkout: what it takes off, or why it does not work.
create or replace function public.check_coupon(p_code text, p_shop_id uuid, p_subtotal_paisa bigint)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_coupon public.coupons%rowtype;
begin
  -- Enough for honest typing, too few for guessing codes.
  if not public.check_rate_limit('coupon:' || v_uid, 30, 600) then
    raise exception 'too_many_requests' using errcode = '55000';
  end if;
  select * into v_coupon from public.coupons where code = private.coupon_code(p_code);
  return private.coupon_offer(v_coupon, v_uid, p_shop_id, greatest(coalesce(p_subtotal_paisa, 0), 0));
end;
$$;

-- Offers to show at checkout: ones this person can use here now, or will once the basket is bigger.
create or replace function public.my_coupons(p_shop_id uuid, p_subtotal_paisa bigint)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
begin
  return (
    select coalesce(jsonb_agg(x.offer order by (x.offer ->> 'discount_paisa')::bigint desc, x.offer ->> 'code'), '[]'::jsonb)
      from (
        select private.coupon_offer(c, v_uid, p_shop_id, greatest(coalesce(p_subtotal_paisa, 0), 0)) as offer
          from public.coupons c
         where c.is_active and c.is_listed and c.starts_at <= now() and (c.ends_at is null or c.ends_at > now())
         order by c.created_at desc
         limit 50
      ) x
     where x.offer ->> 'error' is null or x.offer ->> 'error' = 'coupon_minimum'
  );
end;
$$;

-- The coupon named for this transaction comes off the bill as the order is written, so the
-- order, its notification and its total never disagree.
create or replace function private.tg_apply_coupon()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code text := private.coupon_code(current_setting('tezdukan.coupon', true));
  v_coupon public.coupons%rowtype;
  v_problem text;
begin
  if v_code is null then
    return new;
  end if;
  -- Locked, so the last use of a limited coupon goes to one order only.
  select * into v_coupon from public.coupons where code = v_code for update;
  v_problem := private.coupon_problem(v_coupon, new.customer_id, new.shop_id, new.subtotal_paisa);
  if v_problem is null then
    new.discount_paisa := coalesce(private.coupon_discount(v_coupon, new.subtotal_paisa, new.delivery_fee_paisa), 0);
    if new.discount_paisa = 0 then
      v_problem := 'coupon_nothing_off';
    end if;
  end if;
  if v_problem is not null then
    raise exception '%', v_problem using errcode = '55000';
  end if;
  new.total_paisa := new.subtotal_paisa - new.discount_paisa + new.delivery_fee_paisa;
  return new;
end;
$$;
create trigger apply_coupon before insert on public.customer_orders for each row execute function private.tg_apply_coupon();

create or replace function public.place_order_with_coupon(
  p_shop_id uuid,
  p_items jsonb,
  p_address_id uuid,
  p_coupon text,
  p_note text default null,
  p_request_id uuid default null,
  p_if_unavailable public.unavailable_choice default 'call_me'
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_placed jsonb;
begin
  if private.coupon_code(p_coupon) is null then
    raise exception 'coupon_not_found' using errcode = '55000';
  end if;
  perform set_config('tezdukan.coupon', p_coupon, true);
  v_placed := public.place_customer_order(p_shop_id, p_items, p_address_id, p_note, p_request_id, p_if_unavailable);
  perform set_config('tezdukan.coupon', '', true);
  -- Only an order written just now: a repeated request gets its first answer again.
  insert into public.coupon_uses (coupon_id, customer_order_id, shop_id, user_id, code, title, paid_by, discount_paisa)
  select c.id, o.id, o.shop_id, v_uid, c.code, c.title, c.paid_by, o.discount_paisa
    from public.customer_orders o
    join public.coupons c on c.code = private.coupon_code(p_coupon)
   where o.id = (v_placed ->> 'id')::uuid and o.customer_id = v_uid and o.created_at = now() and o.discount_paisa > 0
  on conflict (customer_order_id) do nothing;
  return v_placed;
end;
$$;

-- An item that was not available changes the bill, so the coupon is worked out again on what is
-- left. It is not taken away for falling under the minimum: that was not the customer's doing.
create or replace function private.recount_customer_order(p_order_id uuid)
returns public.customer_orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.customer_orders%rowtype;
  v_coupon public.coupons%rowtype;
  v_subtotal bigint;
  v_items integer;
  v_discount bigint;
begin
  select * into v_order from public.customer_orders where id = p_order_id for update;
  select coalesce(sum(line_total_paisa), 0), coalesce(ceil(sum(qty)), 0)::integer
    into v_subtotal, v_items
    from public.customer_order_items
   where customer_order_id = p_order_id;
  v_discount := least(v_order.discount_paisa, v_subtotal + v_order.delivery_fee_paisa);
  select c.* into v_coupon from public.coupon_uses u join public.coupons c on c.id = u.coupon_id
   where u.customer_order_id = p_order_id;
  if v_coupon.id is not null then
    -- Never more than was promised, even if the coupon was made bigger since.
    v_discount := least(v_order.discount_paisa, private.coupon_discount(v_coupon, v_subtotal, v_order.delivery_fee_paisa));
    update public.coupon_uses set discount_paisa = v_discount where customer_order_id = p_order_id;
  end if;
  update public.customer_orders o
     set subtotal_paisa = v_subtotal,
         items_count = v_items,
         discount_paisa = v_discount,
         -- The delivery fee stays as agreed: a missing item never makes delivery dearer.
         total_paisa = v_subtotal - v_discount + o.delivery_fee_paisa
   where o.id = p_order_id
  returning o.* into v_order;
  return v_order;
end;
$$;

create or replace function public.admin_coupons()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_desk('growth', 'money');
  return (
    select coalesce(jsonb_agg(to_jsonb(c) - 'created_by' || jsonb_build_object(
             'shop_ids', to_jsonb(coalesce(c.shop_ids, '{}'::uuid[])), 'area_ids', to_jsonb(coalesce(c.area_ids, '{}'::uuid[])),
             'state', case when not c.is_active then 'off' when c.starts_at > now() then 'later'
                           when c.ends_at <= now() then 'ended'
                           when c.total_limit is not null and u.uses >= c.total_limit then 'used_up' else 'on' end,
             'uses', u.uses, 'given_paisa', u.given,
             'shops', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name) order by s.name), '[]'::jsonb)
                         from public.shops s where s.id = any (c.shop_ids))
           ) order by c.is_active desc, c.created_at desc), '[]'::jsonb)
      from public.coupons c
      cross join lateral (
        select count(*)::integer as uses, coalesce(sum(cu.discount_paisa), 0)::bigint as given
          from public.coupon_uses cu join public.customer_orders o on o.id = cu.customer_order_id
         where cu.coupon_id = c.id and o.status not in ('cancelled', 'rejected')
      ) u
  );
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- What each dukan and TezDukan owe each other
-- ---------------------------------------------------------------------------------------------
-- The dukan collects the cash from its customers, so TezDukan's commission is owed by the dukan,
-- and a discount TezDukan promised is owed to the dukan. One signed book per dukan:
-- plus = the dukan owes TezDukan, minus = TezDukan owes the dukan or the dukan has paid.
create type public.due_kind as enum ('commission', 'coupon', 'payment', 'payout', 'adjustment');

create table public.shop_dues (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops (id) on delete cascade,
  kind public.due_kind not null,
  amount_paisa bigint not null check (amount_paisa <> 0),
  customer_order_id uuid references public.customer_orders (id) on delete cascade,
  base_paisa bigint,
  rate_bps integer,
  method public.payment_method,
  reference text check (char_length(reference) <= 60),
  note text check (char_length(note) <= 300),
  happened_on date not null default private.pkt_today(),
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  constraint shop_dues_sign_check check (case kind
    when 'commission' then amount_paisa > 0 when 'payout' then amount_paisa > 0
    when 'coupon' then amount_paisa < 0 when 'payment' then amount_paisa < 0
    else true end)
);
comment on table public.shop_dues is 'Commission, coupon money and payments between TezDukan and each dukan. Plus: the dukan owes. Never edited; a mistake is voided (deleted_at).';
create unique index shop_dues_order_once_idx on public.shop_dues (customer_order_id, kind) where customer_order_id is not null;
create index shop_dues_shop_id_idx on public.shop_dues (shop_id, happened_on desc);
create index shop_dues_created_by_idx on public.shop_dues (created_by);
create trigger set_row_metadata before insert or update on public.shop_dues for each row execute function private.set_row_metadata();
create trigger prevent_hard_delete before delete on public.shop_dues for each row execute function private.prevent_hard_delete();
alter table public.shop_dues enable row level security;
revoke all on public.shop_dues from anon;
revoke insert, update, delete on public.shop_dues from authenticated;
grant select on public.shop_dues to authenticated;
grant all on public.shop_dues to service_role;
create policy shop_dues_select on public.shop_dues for select to authenticated
  using ((select private.has_desk('money')) or private.has_shop_permission(shop_id, 'settings'));

create or replace function private.commission_bps(p_shop_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select o.commission_bps from public.shop_overrides o where o.shop_id = p_shop_id),
    (private.setting('money') ->> 'commission_bps')::integer, 0
  )
$$;

-- The rate is fixed on the day the order is delivered: changing it later never rewrites old bills.
create or replace function private.tg_shop_dues()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_use public.coupon_uses%rowtype;
  v_rate integer;
  v_base bigint;
begin
  if new.status <> 'delivered' or old.status = 'delivered' then
    return new;
  end if;
  select * into v_use from public.coupon_uses where customer_order_id = new.id;
  if v_use.id is not null and v_use.paid_by = 'platform' and new.discount_paisa > 0 then
    insert into public.shop_dues (shop_id, kind, amount_paisa, customer_order_id, note)
    values (new.shop_id, 'coupon', -new.discount_paisa, new.id, v_use.code)
    on conflict do nothing;
  end if;
  v_rate := private.commission_bps(new.shop_id);
  -- On the goods only, less any discount the dukan gave itself. Delivery money is the dukan's.
  v_base := new.subtotal_paisa - case when v_use.paid_by = 'platform' then 0 else new.discount_paisa end;
  if v_rate > 0 and v_base * v_rate / 10000 > 0 then
    insert into public.shop_dues (shop_id, kind, amount_paisa, customer_order_id, base_paisa, rate_bps)
    values (new.shop_id, 'commission', v_base * v_rate / 10000, new.id, v_base, v_rate)
    on conflict do nothing;
  end if;
  return new;
end;
$$;
create trigger shop_dues after update of status on public.customer_orders for each row execute function private.tg_shop_dues();

create or replace function private.dues_balance(p_shop_id uuid)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(d.amount_paisa), 0)::bigint from public.shop_dues d where d.shop_id = p_shop_id and d.deleted_at is null
$$;

create or replace function public.admin_record_due(
  p_shop_id uuid,
  p_kind text,
  p_amount_paisa bigint,
  p_method text default null,
  p_reference text default null,
  p_note text default null,
  p_on date default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_shop public.shops%rowtype;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_amount bigint;
  v_id uuid;
begin
  perform private.require_desk('money');
  select * into v_shop from public.shops where id = p_shop_id for update;
  if v_shop.id is null then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if coalesce(p_kind, '') not in ('payment', 'payout', 'adjustment') then
    raise exception 'invalid_input' using errcode = '22023', detail = 'kind';
  end if;
  if coalesce(abs(p_amount_paisa), 0) not between 100 and 10000000000 or (p_kind <> 'adjustment' and p_amount_paisa < 0) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'amount_paisa';
  end if;
  if p_method is not null and p_method <> all (enum_range(null::public.payment_method)::text[]) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'method';
  end if;
  if coalesce(p_on, private.pkt_today()) > private.pkt_today() or p_on < date '2025-01-01' then
    raise exception 'invalid_input' using errcode = '22023', detail = 'happened_on';
  end if;
  if p_kind = 'adjustment' and char_length(coalesce(v_note, '')) < 3 then
    raise exception 'reason_required' using errcode = '22023';
  end if;
  v_amount := case when p_kind = 'payment' then -p_amount_paisa else p_amount_paisa end;
  insert into public.shop_dues (shop_id, kind, amount_paisa, method, reference, note, happened_on)
  values (p_shop_id, p_kind::public.due_kind, v_amount, p_method::public.payment_method,
          nullif(left(btrim(coalesce(p_reference, '')), 60), ''), left(v_note, 300), coalesce(p_on, private.pkt_today()))
  returning id into v_id;
  perform private.audit(
    'dues.recorded', 'shop', p_shop_id, null, p_shop_id, null,
    jsonb_strip_nulls(jsonb_build_object('kind', p_kind, 'amount_paisa', v_amount, 'method', p_method, 'reference', p_reference, 'note', v_note)),
    jsonb_build_object('desk', 'money', 'name', v_shop.name)
  );
  perform private.notify_shop(
    p_shop_id, array['settings'], 'payment',
    case p_kind when 'payment' then 'TezDukan got your payment' when 'payout' then 'TezDukan paid you' else 'Your TezDukan account was corrected' end,
    format('Rs %s', abs(v_amount) / 100),
    jsonb_build_object('event', 'dues.' || p_kind, 'amount_paisa', abs(v_amount), 'balance_paisa', private.dues_balance(p_shop_id)),
    '/dukan/reports'
  );
  return jsonb_build_object('id', v_id, 'balance_paisa', private.dues_balance(p_shop_id));
end;
$$;

create or replace function public.admin_void_due(p_id uuid, p_reason text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_row public.shop_dues%rowtype;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  perform private.require_desk('money');
  select * into v_row from public.shop_dues where id = p_id for update;
  if v_row.id is null or v_row.deleted_at is not null then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  -- What an order earned stays; correct it with an adjustment, which says why.
  if v_row.kind in ('commission', 'coupon') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if char_length(coalesce(v_reason, '')) < 3 then
    raise exception 'reason_required' using errcode = '22023';
  end if;
  update public.shop_dues set deleted_at = now() where id = p_id;
  perform private.audit(
    'dues.voided', 'shop', v_row.shop_id, null, v_row.shop_id,
    jsonb_build_object('kind', v_row.kind, 'amount_paisa', v_row.amount_paisa), jsonb_build_object('reason', v_reason),
    jsonb_build_object('desk', 'money', 'name', (select s.name from public.shops s where s.id = v_row.shop_id))
  );
  -- The dukan was told when it was written down, so it also hears that it no longer counts.
  perform private.notify_shop(
    v_row.shop_id, array['settings'], 'payment', 'An entry in your TezDukan account was taken out',
    format('Rs %s: %s', abs(v_row.amount_paisa) / 100, v_reason),
    jsonb_build_object('event', 'dues.voided', 'amount_paisa', abs(v_row.amount_paisa), 'reason', v_reason,
                       'balance_paisa', private.dues_balance(v_row.shop_id)),
    '/dukan/reports'
  );
  return jsonb_build_object('id', p_id, 'balance_paisa', private.dues_balance(v_row.shop_id));
end;
$$;

create or replace function private.dues_rows(p_shop_id uuid, p_limit integer, p_offset integer)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(to_jsonb(x) order by x.happened_on desc, x.created_at desc), '[]'::jsonb)
    from (
      select d.id, d.kind, d.amount_paisa, d.base_paisa, d.rate_bps, d.method, d.reference, d.note, d.happened_on,
             d.created_at, d.deleted_at is not null as voided, d.customer_order_id, o.order_number,
             private.actor_name(d.created_by) as by_name
        from public.shop_dues d left join public.customer_orders o on o.id = d.customer_order_id
       where d.shop_id = p_shop_id
       order by d.happened_on desc, d.created_at desc
       limit least(greatest(coalesce(p_limit, 50), 1), 1000) offset greatest(coalesce(p_offset, 0), 0)
    ) x
$$;

create or replace function public.admin_dues(p_shop_id uuid, p_limit integer default 50, p_offset integer default 0)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_desk('money');
  return (
    select jsonb_build_object(
      'shop', jsonb_build_object('id', s.id, 'name', s.name, 'phone', s.phone, 'whatsapp', s.whatsapp),
      'rate_bps', private.commission_bps(s.id), 'balance_paisa', private.dues_balance(s.id),
      'total', (select count(*) from public.shop_dues d where d.shop_id = s.id),
      'rows', private.dues_rows(s.id, p_limit, p_offset)
    ) from public.shops s where s.id = p_shop_id
  );
end;
$$;

-- The same book, for the dukan itself.
create or replace function public.my_dues(p_shop_id uuid, p_limit integer default 50)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_user();
  if not private.has_shop_permission(p_shop_id, 'settings') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'rate_bps', private.commission_bps(p_shop_id), 'balance_paisa', private.dues_balance(p_shop_id),
    'rows', private.dues_rows(p_shop_id, p_limit, 0)
  );
end;
$$;

create or replace function private.day_start(p_day date)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select p_day::timestamp at time zone 'Asia/Karachi'
$$;

create or replace function private.check_period(p_from date, p_to date)
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 366 then
    raise exception 'invalid_range' using errcode = '22023';
  end if;
end;
$$;

create or replace function public.admin_money(p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_from timestamptz := private.day_start(p_from);
  v_to timestamptz := private.day_start(p_to + 1);
begin
  perform private.require_desk('money');
  perform private.check_period(p_from, p_to);
  return (
    with sold as (
      select o.shop_id, count(*)::integer as orders, sum(o.total_paisa)::bigint as sales,
             (sum(o.total_paisa) filter (where o.payment_method = 'cod'))::bigint as cash,
             sum(o.delivery_fee_paisa)::bigint as delivery, sum(o.discount_paisa)::bigint as discount
        from public.customer_orders o
       where o.deleted_at is null and o.status = 'delivered' and o.delivered_at >= v_from and o.delivered_at < v_to
       group by o.shop_id
    ),
    book as (
      select d.shop_id, sum(d.amount_paisa)::bigint as balance,
             coalesce(sum(d.amount_paisa) filter (where d.kind = 'commission' and d.happened_on between p_from and p_to), 0)::bigint as commission,
             coalesce(-sum(d.amount_paisa) filter (where d.kind = 'coupon' and d.happened_on between p_from and p_to), 0)::bigint as coupons,
             coalesce(-sum(d.amount_paisa) filter (where d.kind = 'payment' and d.happened_on between p_from and p_to), 0)::bigint as received,
             coalesce(sum(d.amount_paisa) filter (where d.kind = 'payout' and d.happened_on between p_from and p_to), 0)::bigint as paid_out
        from public.shop_dues d where d.deleted_at is null
       group by d.shop_id
    ),
    dukans as (
      select s.id, s.name, s.phone, a.name as area, private.commission_bps(s.id) as rate_bps,
             coalesce(sold.orders, 0) as orders, coalesce(sold.sales, 0) as sales_paisa, coalesce(sold.cash, 0) as cash_paisa,
             coalesce(sold.delivery, 0) as delivery_paisa, coalesce(sold.discount, 0) as discount_paisa,
             coalesce(book.commission, 0) as commission_paisa, coalesce(book.coupons, 0) as coupon_paisa,
             coalesce(book.received, 0) as received_paisa, coalesce(book.paid_out, 0) as paid_out_paisa,
             coalesce(book.balance, 0) as balance_paisa
        from public.shops s
        left join public.service_areas a on a.id = s.area_id
        left join sold on sold.shop_id = s.id
        left join book on book.shop_id = s.id
       where sold.shop_id is not null or book.shop_id is not null or s.status = 'approved'
    )
    select jsonb_build_object(
      'from', p_from, 'to', p_to, 'commission_bps', coalesce((private.setting('money') ->> 'commission_bps')::integer, 0),
      'totals', (
        select jsonb_build_object(
          'orders', coalesce(sum(orders), 0), 'sales_paisa', coalesce(sum(sales_paisa), 0), 'cash_paisa', coalesce(sum(cash_paisa), 0),
          'delivery_paisa', coalesce(sum(delivery_paisa), 0), 'discount_paisa', coalesce(sum(discount_paisa), 0),
          'commission_paisa', coalesce(sum(commission_paisa), 0), 'coupon_paisa', coalesce(sum(coupon_paisa), 0),
          'received_paisa', coalesce(sum(received_paisa), 0), 'paid_out_paisa', coalesce(sum(paid_out_paisa), 0),
          'to_collect_paisa', coalesce(sum(greatest(balance_paisa, 0)), 0), 'to_pay_paisa', coalesce(sum(greatest(-balance_paisa, 0)), 0)
        ) from dukans
      ),
      'dukans', coalesce((select jsonb_agg(to_jsonb(d) order by d.balance_paisa desc, d.sales_paisa desc, d.name) from dukans d), '[]'::jsonb)
    )
  );
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Reports
-- ---------------------------------------------------------------------------------------------
create index customer_orders_created_at_idx on public.customer_orders (created_at desc) where deleted_at is null;
create index orders_created_at_idx on public.orders (created_at desc) where deleted_at is null;

-- The headline numbers of one stretch of days. An order counts on the day it was placed; sales
-- are what was delivered, the same way the home screen counts them.
create or replace function private.report_totals(p_from timestamptz, p_to timestamptz, p_area uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with o as (
    select co.* from public.customer_orders co
      join public.shops s on s.id = co.shop_id
      left join public.service_areas a on a.id = s.area_id
     where co.deleted_at is null and co.created_at >= p_from and co.created_at < p_to
       and (p_area is null or s.area_id = p_area or a.parent_id = p_area)
  ),
  buyers as (
    select o.customer_id, exists (
             select 1 from public.customer_orders e
              where e.customer_id = o.customer_id and e.deleted_at is null and e.created_at < p_from
                and e.status not in ('cancelled', 'rejected')
           ) as came_before
      from o where o.customer_id is not null and o.status not in ('cancelled', 'rejected')
     group by o.customer_id
  ),
  w as (
    select x.status, x.total_paisa from public.orders x
      join public.shops s on s.id = x.shop_id
      left join public.service_areas a on a.id = s.area_id
     where x.deleted_at is null and x.created_at >= p_from and x.created_at < p_to
       and (p_area is null or s.area_id = p_area or a.parent_id = p_area)
  )
  select jsonb_build_object(
    'orders', (select count(*) from o),
    'delivered', (select count(*) from o where status = 'delivered'),
    'cancelled', (select count(*) from o where status in ('cancelled', 'rejected')),
    'sales_paisa', (select coalesce(sum(total_paisa), 0) from o where status = 'delivered'),
    'average_paisa', (select coalesce(round(avg(total_paisa)), 0) from o where status = 'delivered'),
    'discount_paisa', (select coalesce(sum(discount_paisa), 0) from o where status = 'delivered'),
    'delivery_minutes', (select round((avg(extract(epoch from delivered_at - created_at)) / 60)::numeric) from o where delivered_at is not null),
    'customers', (select count(*) from buyers),
    'new_customers', (select count(*) from buyers where not came_before),
    'b2b_orders', (select count(*) from w),
    'b2b_sales_paisa', (select coalesce(sum(total_paisa), 0) from w where status in ('delivered', 'partially_delivered'))
  )
$$;

create or replace function public.admin_report(p_from date, p_to date, p_area uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_from timestamptz := private.day_start(p_from);
  v_to timestamptz := private.day_start(p_to + 1);
begin
  perform private.require_desk('money', 'growth', 'people');
  perform private.check_period(p_from, p_to);
  return (
    with o as materialized (
      select co.id, co.shop_id, s.name as shop, a.name as area, a.name_ur as area_ur, co.status::text as status, co.total_paisa,
             (co.created_at at time zone 'Asia/Karachi') as at,
             coalesce(co.cancel_reason, co.rejected_reason) as reason
        from public.customer_orders co
        join public.shops s on s.id = co.shop_id
        left join public.service_areas a on a.id = s.area_id
       where co.deleted_at is null and co.created_at >= v_from and co.created_at < v_to
         and (p_area is null or s.area_id = p_area or a.parent_id = p_area)
    ),
    w as materialized (
      select (x.created_at at time zone 'Asia/Karachi')::date as day, sum(x.total_paisa)::bigint as sales
        from public.orders x
        join public.shops s on s.id = x.shop_id
        left join public.service_areas a on a.id = s.area_id
       where x.deleted_at is null and x.status in ('delivered', 'partially_delivered')
         and x.created_at >= v_from and x.created_at < v_to
         and (p_area is null or s.area_id = p_area or a.parent_id = p_area)
       group by 1
    ),
    sold as materialized (
      select i.name, i.name_ur, i.qty, i.line_total_paisa, i.image_path, coalesce(inv.category_id, m.category_id) as category_id, o.shop_id
        from o
        join public.customer_order_items i on i.customer_order_id = o.id
        left join public.shop_inventory inv on inv.id = i.inventory_id
        left join public.master_products m on m.id = inv.master_product_id
       where o.status = 'delivered'
    )
    select jsonb_build_object(
      'from', p_from, 'to', p_to,
      'totals', private.report_totals(v_from, v_to, p_area),
      'previous', private.report_totals(v_from - (v_to - v_from), v_from, p_area),
      'days', (
        select jsonb_agg(jsonb_build_object('day', d.day::date, 'orders', coalesce(x.orders, 0),
                                            'sales_paisa', coalesce(x.sales, 0), 'b2b_paisa', coalesce(w.sales, 0)) order by d.day)
          from generate_series(p_from, p_to, interval '1 day') d(day)
          left join (
            select o.at::date as day, count(*) as orders, sum(o.total_paisa) filter (where o.status = 'delivered') as sales from o group by 1
          ) x on x.day = d.day::date
          left join w on w.day = d.day::date
      ),
      'hours', (
        select jsonb_agg(coalesce(x.orders, 0) order by h.hour)
          from generate_series(0, 23) h(hour)
          left join (select extract(hour from o.at)::integer as hour, count(*) as orders from o group by 1) x on x.hour = h.hour
      ),
      'dukans', (
        select coalesce(jsonb_agg(to_jsonb(x) order by x.sales_paisa desc, x.orders desc, x.name), '[]'::jsonb)
          from (
            select o.shop_id as id, min(o.shop) as name, min(o.area) as area, count(*)::integer as orders,
                   (count(*) filter (where o.status = 'delivered'))::integer as delivered,
                   (count(*) filter (where o.status in ('cancelled', 'rejected')))::integer as cancelled,
                   coalesce(sum(o.total_paisa) filter (where o.status = 'delivered'), 0)::bigint as sales_paisa
              from o group by o.shop_id order by 7 desc, 4 desc limit 500
          ) x
      ),
      'areas', (
        select coalesce(jsonb_agg(to_jsonb(x) order by x.sales_paisa desc, x.orders desc), '[]'::jsonb)
          from (
            select o.area as name, min(o.area_ur) as name_ur, count(*)::integer as orders,
                   coalesce(sum(o.total_paisa) filter (where o.status = 'delivered'), 0)::bigint as sales_paisa
              from o group by o.area
          ) x
      ),
      'categories', (
        select coalesce(jsonb_agg(to_jsonb(x) order by x.sales_paisa desc), '[]'::jsonb)
          from (
            select c.id, c.name, c.name_ur, sum(sold.qty) as qty, sum(sold.line_total_paisa)::bigint as sales_paisa
              from sold left join public.categories c on c.id = sold.category_id
             group by c.id, c.name, c.name_ur
          ) x
      ),
      'products', (
        select coalesce(jsonb_agg(to_jsonb(x) order by x.sales_paisa desc, x.name), '[]'::jsonb)
          from (
            select sold.name, min(sold.name_ur) as name_ur, min(sold.image_path) as image_path, sum(sold.qty) as qty,
                   sum(sold.line_total_paisa)::bigint as sales_paisa, count(distinct sold.shop_id)::integer as dukans
              from sold group by sold.name order by 5 desc limit 100
          ) x
      ),
      'reasons', (
        select coalesce(jsonb_agg(to_jsonb(x) order by x.orders desc, x.reason nulls last), '[]'::jsonb)
          from (
            select o.reason, count(*)::integer as orders from o where o.status in ('cancelled', 'rejected') group by o.reason order by 2 desc limit 10
          ) x
      )
    )
  );
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Is everything running?
-- ---------------------------------------------------------------------------------------------
create or replace function public.admin_health()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_desk('control', 'team');
  return jsonb_build_object(
    'database_time', now(),
    'jobs', (
      select coalesce(jsonb_agg(jsonb_build_object('name', j.jobname, 'last_at', r.start_time, 'ok', r.status = 'succeeded') order by j.jobname), '[]'::jsonb)
        from cron.job j
        left join lateral (
          select d.start_time, d.status from cron.job_run_details d where d.jobid = j.jobid order by d.start_time desc limit 1
        ) r on true
       where j.jobname like 'tezdukan-%'
    ),
    'phones_reachable', (select count(distinct p.user_id) from public.push_subscriptions p where p.is_active),
    'schedule_failed', (select count(*) from public.platform_schedule s where s.status = 'failed' and s.updated_at > now() - interval '7 days')
  );
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Who may call what
-- ---------------------------------------------------------------------------------------------
do $$
declare
  v_fn text;
begin
  foreach v_fn in array array[
    'public.check_coupon(text, uuid, bigint)', 'public.my_coupons(uuid, bigint)',
    'public.place_order_with_coupon(uuid, jsonb, uuid, text, text, uuid, public.unavailable_choice)',
    'public.admin_coupons()', 'public.admin_record_due(uuid, text, bigint, text, text, text, date)',
    'public.admin_void_due(uuid, text)', 'public.admin_dues(uuid, integer, integer)', 'public.my_dues(uuid, integer)',
    'public.admin_money(date, date)', 'public.admin_report(date, date, uuid)', 'public.admin_health()'
  ] loop
    execute format('revoke all on function %s from public, anon', v_fn);
    execute format('grant execute on function %s to authenticated, service_role', v_fn);
  end loop;
  foreach v_fn in array array[
    'private.coupon_code(text)', 'private.coupon_discount(public.coupons, bigint, bigint)',
    'private.coupon_problem(public.coupons, uuid, uuid, bigint)', 'private.delivery_fee_for(uuid, bigint)',
    'private.coupon_offer(public.coupons, uuid, uuid, bigint)', 'private.tg_apply_coupon()', 'private.commission_bps(uuid)',
    'private.tg_shop_dues()', 'private.dues_balance(uuid)', 'private.dues_rows(uuid, integer, integer)',
    'private.day_start(date)', 'private.check_period(date, date)', 'private.report_totals(timestamptz, timestamptz, uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', v_fn);
  end loop;
end;
$$;
