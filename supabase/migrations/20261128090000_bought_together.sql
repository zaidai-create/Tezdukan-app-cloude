-- "Often bought together" on a product page: what other shoppers put in the same basket, offered
-- from the same dukan so it comes in the same delivery. Baskets count across dukans by catalogue
-- product (a new dukan has no orders yet), and a pair counts only once two baskets have it, so
-- one shopper's order never shows up as a habit. When baskets say too little, the dukan's best
-- sellers from other aisles fill the row: things that go with it, not instead of it (the
-- "Similar products" row covers those).

create or replace function public.storefront_bought_together(
  p_id uuid,
  p_lat numeric default null,
  p_lng numeric default null
)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with base as (
    select it.id, it.shop_id, it.master_product_id, it.variant_key, it.category_id
      from private.storefront_items it
     where it.id = p_id
       and (
         p_lat is null or p_lng is null
         or private.delivers_to(it.location, it.delivery_radius_m, it.serves_all_city, p_lat, p_lng)
       )
  ),
  -- The latest baskets, at any dukan, that had this product.
  baskets as (
    select co.id
      from base b
      join public.shop_inventory si
        on si.id = b.id or (b.master_product_id is not null and si.master_product_id = b.master_product_id)
      join public.customer_order_items coi on coi.inventory_id = si.id
      join public.customer_orders co on co.id = coi.customer_order_id
     where co.deleted_at is null and co.status not in ('cancelled', 'rejected')
     group by co.id
     order by max(co.created_at) desc
     limit 500
  ),
  -- What else was in them, as the item this dukan sells for it.
  partners as (
    select mine.id, count(distinct coi.customer_order_id) as times
      from baskets bk
      join public.customer_order_items coi on coi.customer_order_id = bk.id
      join public.shop_inventory si on si.id = coi.inventory_id
      cross join base b
      join public.shop_inventory mine
        on mine.shop_id = b.shop_id
       and (mine.id = si.id or (si.master_product_id is not null and mine.master_product_id = si.master_product_id))
     group by mine.id
    having count(distinct coi.customer_order_id) >= 2
  ),
  best_sellers as (
    select coi.inventory_id as id, count(distinct coi.customer_order_id) as sold
      from base b
      join public.customer_order_items coi on coi.shop_id = b.shop_id
      join public.customer_orders co on co.id = coi.customer_order_id
     where co.deleted_at is null and co.status not in ('cancelled', 'rejected')
       and co.created_at > now() - interval '90 days'
     group by coi.inventory_id
  ),
  ranked as (
    select it, p.times is not null as together,
           row_number() over (
             order by coalesce(p.times, 0) desc, coalesce(bs.sold, 0) desc, it.is_favourite desc,
                      it.rating desc nulls last, it.name
           ) as position
      from base b
      join private.storefront_items it on it.shop_id = b.shop_id
      left join partners p on p.id = it.id
      left join best_sellers bs on bs.id = it.id
     where it.id <> b.id
       and it.in_stock
       and it.variant_key is distinct from b.variant_key
       and (p.times is not null or it.category_id is distinct from b.category_id)
  )
  select jsonb_build_object(
           'items', coalesce(jsonb_agg(private.storefront_item_json(r.it) order by r.position), '[]'::jsonb),
           'from_baskets', count(*) filter (where r.together)
         )
    from ranked r
   where r.position <= 10
$$;
comment on function public.storefront_bought_together(uuid, numeric, numeric) is
  'Up to 10 in-stock items from the same dukan that go with a product: those other shoppers bought with it (two baskets or more, counted across dukans by catalogue product) first, then the dukan''s best sellers from other categories. from_baskets says how many of them come from baskets.';
revoke all on function public.storefront_bought_together(uuid, numeric, numeric) from public, anon;
grant execute on function public.storefront_bought_together(uuid, numeric, numeric) to authenticated;
