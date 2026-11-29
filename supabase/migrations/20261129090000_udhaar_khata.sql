-- Udhaar khata: the dukandar's book of what each customer owes, the way Pakistani shops keep it
-- on paper. Two kinds of entry: "gave" (goods on udhaar, the customer now owes more) and "got"
-- (the customer paid back). A customer's balance is gave minus got: positive means the dukan
-- will get money back. Entries are never deleted: a mistaken one is marked removed (deleted_at)
-- and stays visible, struck through, so the book can always be checked.

create type public.khata_entry_kind as enum ('gave', 'got');

create table public.shop_khata_entries (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops (id) on delete restrict,
  customer_id uuid not null references public.shop_customers (id) on delete restrict,
  kind public.khata_entry_kind not null,
  amount_paisa bigint not null check (amount_paisa > 0 and amount_paisa <= 10000000000),
  note text check (char_length(note) <= 200),
  entry_date date not null default private.pkt_today(),
  deleted_at timestamptz,
  removed_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null
);
comment on table public.shop_khata_entries is
  'Udhaar khata lines. Written only by khata_* functions; removed lines keep deleted_at.';
create index shop_khata_entries_shop_id_idx on public.shop_khata_entries (shop_id, entry_date desc);
create index shop_khata_entries_customer_id_idx on public.shop_khata_entries (customer_id, created_at desc);
create index shop_khata_entries_created_by_idx on public.shop_khata_entries (created_by);
create index shop_khata_entries_removed_by_idx on public.shop_khata_entries (removed_by);

create trigger set_row_metadata before insert or update on public.shop_khata_entries
  for each row execute function private.set_row_metadata();

alter table public.shop_khata_entries enable row level security;
create policy shop_khata_entries_select on public.shop_khata_entries for select to authenticated
  using (shop_id in (select private.shop_ids_with_permission('khata')));
grant select on public.shop_khata_entries to authenticated;
grant all on public.shop_khata_entries to service_role;

-- The shop a customer belongs to, if the caller keeps its khata.
create or replace function private.khata_shop_of(p_customer_id uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_shop uuid;
begin
  perform private.require_user();
  select sc.shop_id into v_shop from public.shop_customers sc
   where sc.id = p_customer_id and sc.deleted_at is null;
  if v_shop is null or not private.has_shop_permission(v_shop, 'khata') then
    raise exception 'customer_not_found' using errcode = 'P0002';
  end if;
  return v_shop;
end;
$$;
revoke all on function private.khata_shop_of(uuid) from public, anon;
grant execute on function private.khata_shop_of(uuid) to authenticated;

create or replace function private.khata_balance(p_customer_id uuid)
returns bigint
language sql
stable
set search_path = ''
as $$
  select coalesce(sum(case when e.kind = 'gave' then e.amount_paisa else -e.amount_paisa end), 0)::bigint
    from public.shop_khata_entries e
   where e.customer_id = p_customer_id and e.deleted_at is null
$$;
revoke all on function private.khata_balance(uuid) from public, anon;
grant execute on function private.khata_balance(uuid) to authenticated;

-- A new customer in the khata (or the existing one with the same phone).
create or replace function public.khata_add_customer(p_shop_id uuid, p_name text, p_phone text default null)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_name text := left(btrim(coalesce(p_name, '')), 120);
  v_phone text := nullif(btrim(coalesce(p_phone, '')), '');
  v_id uuid;
begin
  if not private.has_shop_permission(p_shop_id, 'khata') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if char_length(v_name) < 1 then
    raise exception 'name_required' using errcode = '22023';
  end if;
  if v_phone is not null and v_phone !~ '^\+[1-9][0-9]{7,14}$' then
    raise exception 'invalid_phone' using errcode = '22023';
  end if;
  if not public.check_rate_limit('khata-customer:' || v_uid::text, 60, 3600) then
    raise exception 'rate_limited' using errcode = '54000';
  end if;
  if v_phone is not null then
    select sc.id into v_id from public.shop_customers sc
     where sc.shop_id = p_shop_id and sc.phone = v_phone and sc.deleted_at is null;
    if v_id is not null then
      return v_id;
    end if;
  end if;
  insert into public.shop_customers (shop_id, name, phone)
  values (p_shop_id, v_name, v_phone::public.phone_e164)
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.khata_add_customer(uuid, text, text) from public, anon;
grant execute on function public.khata_add_customer(uuid, text, text) to authenticated;

-- One line in a customer's khata; returns the line and the customer's new balance.
create or replace function public.khata_add_entry(
  p_customer_id uuid,
  p_kind public.khata_entry_kind,
  p_amount_paisa bigint,
  p_note text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_shop uuid := private.khata_shop_of(p_customer_id);
  v_id uuid;
begin
  if p_amount_paisa is null or p_amount_paisa <= 0 or p_amount_paisa > 10000000000 then
    raise exception 'invalid_amount' using errcode = '22023';
  end if;
  if not public.check_rate_limit('khata-entry:' || v_uid::text, 300, 3600) then
    raise exception 'rate_limited' using errcode = '54000';
  end if;
  insert into public.shop_khata_entries (shop_id, customer_id, kind, amount_paisa, note)
  values (v_shop, p_customer_id, p_kind, p_amount_paisa, nullif(left(btrim(coalesce(p_note, '')), 200), ''))
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'balance_paisa', private.khata_balance(p_customer_id));
end;
$$;
revoke all on function public.khata_add_entry(uuid, public.khata_entry_kind, bigint, text) from public, anon;
grant execute on function public.khata_add_entry(uuid, public.khata_entry_kind, bigint, text) to authenticated;

-- Take a mistaken line out of the balance. It stays in the book, marked removed.
create or replace function public.khata_remove_entry(p_entry_id uuid)
returns bigint
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_customer uuid;
begin
  select e.customer_id into v_customer from public.shop_khata_entries e
   where e.id = p_entry_id and e.deleted_at is null;
  if v_customer is null then
    raise exception 'entry_not_found' using errcode = 'P0002';
  end if;
  perform private.khata_shop_of(v_customer);
  update public.shop_khata_entries set deleted_at = now(), removed_by = v_uid
   where id = p_entry_id;
  return private.khata_balance(v_customer);
end;
$$;
revoke all on function public.khata_remove_entry(uuid) from public, anon;
grant execute on function public.khata_remove_entry(uuid) to authenticated;

-- The whole book: totals, then every customer with a balance or a line, who owes most first.
create or replace function public.khata_book(p_shop_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_user();
  if not private.has_shop_permission(p_shop_id, 'khata') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return (
    with c as (
      select sc.id, sc.name, sc.phone,
             coalesce(sum(case when e.kind = 'gave' then e.amount_paisa else -e.amount_paisa end)
                      filter (where e.deleted_at is null), 0)::bigint as balance_paisa,
             max(e.created_at) as last_entry_at,
             count(e.id) filter (where e.deleted_at is null)::integer as entries
        from public.shop_customers sc
        left join public.shop_khata_entries e on e.customer_id = sc.id
       where sc.shop_id = p_shop_id and sc.deleted_at is null
       group by sc.id
    )
    select jsonb_build_object(
      'to_get_paisa', coalesce(sum(balance_paisa) filter (where balance_paisa > 0), 0),
      'to_give_paisa', coalesce(-sum(balance_paisa) filter (where balance_paisa < 0), 0),
      'customers', coalesce(jsonb_agg(jsonb_build_object(
          'id', id, 'name', name, 'phone', phone, 'balance_paisa', balance_paisa,
          'last_entry_at', last_entry_at, 'entries', entries)
        order by balance_paisa desc, last_entry_at desc nulls last, name), '[]'::jsonb)
    )
      from c
  );
end;
$$;
revoke all on function public.khata_book(uuid) from public, anon;
grant execute on function public.khata_book(uuid) to authenticated;

-- One customer's page: their balance and every line, newest first, with the running balance.
create or replace function public.khata_customer(p_customer_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_shop uuid := private.khata_shop_of(p_customer_id);
begin
  return jsonb_build_object(
    'customer', (
      select jsonb_build_object('id', sc.id, 'name', sc.name, 'phone', sc.phone,
                                'balance_paisa', private.khata_balance(sc.id))
        from public.shop_customers sc where sc.id = p_customer_id
    ),
    'shop', (select jsonb_build_object('id', s.id, 'name', s.name) from public.shops s where s.id = v_shop),
    'entries', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.created_at desc)
        from (
          select * from (
            select e.id, e.kind, e.amount_paisa, e.note, e.entry_date, e.created_at, e.deleted_at,
                   sum(case when e.deleted_at is not null then 0
                            when e.kind = 'gave' then e.amount_paisa else -e.amount_paisa end)
                     over (order by e.created_at, e.id)::bigint as running_paisa
              from public.shop_khata_entries e
             where e.customer_id = p_customer_id
          ) all_lines
           order by created_at desc
           limit 300
        ) x
    ), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.khata_customer(uuid) from public, anon;
grant execute on function public.khata_customer(uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- The distributor's dukans: every shop that has ordered, with what it still owes on delivered
-- orders, its last order and its last 30 days, so the team knows whom to call and whom to visit.
-- ---------------------------------------------------------------------------------------------
create or replace function public.org_retailers(p_org_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_user();
  if not private.can_view_org_orders(p_org_id) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return (
    select coalesce(jsonb_agg(to_jsonb(x) order by x.due_paisa desc, x.last_order_at desc), '[]'::jsonb)
      from (
        select s.id, s.name, coalesce(s.whatsapp, s.phone) as phone, a.name as area_name,
               count(*)::integer as orders,
               max(o.created_at) as last_order_at,
               (private.pkt_today() - (max(o.created_at) at time zone 'Asia/Karachi')::date)::integer as days_quiet,
               coalesce(sum(o.ordered_total_paisa) filter (where o.created_at > now() - interval '30 days'), 0)::bigint as value_30d_paisa,
               coalesce(sum(greatest(o.total_paisa - o.paid_paisa, 0))
                        filter (where o.status in ('delivered', 'partially_delivered')), 0)::bigint as due_paisa
          from public.orders o
          join public.shops s on s.id = o.shop_id
          left join public.service_areas a on a.id = s.area_id
         where o.org_id = p_org_id and o.deleted_at is null and o.status <> 'cancelled'
         group by s.id, s.name, s.whatsapp, s.phone, a.name
         limit 500
      ) x
  );
end;
$$;
revoke all on function public.org_retailers(uuid) from public, anon;
grant execute on function public.org_retailers(uuid) to authenticated;
