-- Saved items (a wishlist): a shopper taps the heart on a product to keep it for later, and finds
-- it again in Account > Saved items, even if it has run out or the dukan does not deliver to
-- where they are now (both are shown, not hidden). One row per person and product; unsaving
-- clears saved_at and keeps the row, so saving again is the same row.

create table public.saved_products (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  inventory_id uuid not null references public.shop_inventory (id) on delete cascade,
  saved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  unique (user_id, inventory_id)
);
comment on table public.saved_products is
  'A shopper''s saved products. saved_at is null once unsaved. Written only by toggle_saved_product.';
create index saved_products_user_saved_idx on public.saved_products (user_id, saved_at desc)
  where saved_at is not null;
create index saved_products_inventory_id_idx on public.saved_products (inventory_id);
create index saved_products_created_by_idx on public.saved_products (created_by);

create trigger set_row_metadata before insert or update on public.saved_products
  for each row execute function private.set_row_metadata();

alter table public.saved_products enable row level security;
create policy saved_products_select on public.saved_products for select to authenticated
  using (user_id = (select auth.uid()));
grant select on public.saved_products to authenticated;
grant all on public.saved_products to service_role;

-- Save or unsave one product; returns whether it is saved now. Clock time (not the
-- transaction's) so two saves in one transaction still keep their order.
create or replace function public.toggle_saved_product(p_inventory_id uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_saved timestamptz;
begin
  if not exists (
    select 1 from public.shop_inventory i
     where i.id = p_inventory_id and i.is_active and i.is_visible_online
  ) then
    raise exception 'item_not_found' using errcode = 'P0002';
  end if;
  if not public.check_rate_limit('save:' || v_uid::text, 60, 60) then
    raise exception 'rate_limited' using errcode = '54000';
  end if;
  insert into public.saved_products (user_id, inventory_id, saved_at)
  values (v_uid, p_inventory_id, clock_timestamp())
  on conflict (user_id, inventory_id) do update
    set saved_at = case when public.saved_products.saved_at is null then clock_timestamp() end
  returning saved_at into v_saved;
  return v_saved is not null;
end;
$$;
revoke all on function public.toggle_saved_product(uuid) from public, anon;
grant execute on function public.toggle_saved_product(uuid) to authenticated;

-- The shopper's saved products, newest first, shaped like every other product list. Products
-- that ran out stay (in_stock false); `delivers_here` says whether the dukan delivers to the
-- given point (true when no point is given).
create or replace function public.my_saved_products(p_lat numeric default null, p_lng numeric default null)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    jsonb_agg(
      private.storefront_item_json(x.it) || jsonb_build_object('delivers_here', x.delivers)
      order by x.saved_at desc
    ),
    '[]'::jsonb
  )
    from (
      select it, sp.saved_at,
             (p_lat is null or p_lng is null
              or private.delivers_to(it.location, it.delivery_radius_m, it.serves_all_city, p_lat, p_lng)) as delivers
        from public.saved_products sp
        join private.storefront_items it on it.id = sp.inventory_id
       where sp.user_id = (select auth.uid()) and sp.saved_at is not null
       order by sp.saved_at desc
       limit 200
    ) x
$$;
revoke all on function public.my_saved_products(numeric, numeric) from public, anon;
grant execute on function public.my_saved_products(numeric, numeric) to authenticated;
