-- The control panel, part 3: what its screens read.
--
-- Every list answers with the rows of one page, how many there are in all, and the count behind
-- each filter chip, so a screen is one call. Every detail answers with the whole thing.

-- ---------------------------------------------------------------------------------------------
-- What customers see changes a little
-- ---------------------------------------------------------------------------------------------
-- Dukans the team features come first among those that are open and near.
create or replace function public.nearby_dukans(
  p_lat numeric default null,
  p_lng numeric default null,
  p_limit integer default 20
)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(to_jsonb(x) order by x.is_live desc, x.is_featured desc, x.distance_m nulls last, x.name), '[]'::jsonb)
    from (
      select s.id, s.name, s.slug, s.kind, s.address_line, s.phone, s.whatsapp, s.photo_path,
             a.name as area_name, a.name_ur as area_name_ur,
             coalesce(ss.is_live, false) as is_live, ss.tagline, ss.eta_minutes,
             coalesce(ss.min_order_paisa, 0) as min_order_paisa,
             coalesce(ss.delivery_fee_paisa, 0) as delivery_fee_paisa,
             ss.free_delivery_above_paisa,
             coalesce(ss.delivery_radius_m, 3000) as delivery_radius_m,
             coalesce(o.is_featured, false) as is_featured,
             private.hours_now(ss.timings) || jsonb_build_object('accepts', ss.accept_orders_when_closed) as hours,
             r.rating, r.rating_count,
             case
               when p_lat is null or p_lng is null or s.location is null then null
               else round(extensions.st_distance(s.location, private.make_point(p_lat, p_lng)))::integer
             end as distance_m
        from public.shops s
        left join public.service_areas a on a.id = s.area_id
        left join public.storefront_settings ss on ss.shop_id = s.id
        left join public.shop_overrides o on o.shop_id = s.id
        cross join lateral (
          select round(avg(rv.rating), 1) as rating, count(*)::integer as rating_count
            from public.reviews rv
           where rv.target_type = 'shop' and rv.shop_id = s.id and rv.is_published
        ) r
       where s.status = 'approved'
         and (
           p_lat is null or p_lng is null
           or private.delivers_to(s.location, ss.delivery_radius_m, ss.serves_all_city, p_lat, p_lng)
         )
       order by coalesce(ss.is_live, false) desc, coalesce(o.is_featured, false) desc, distance_m nulls last, s.name
       limit least(greatest(coalesce(p_limit, 20), 1), 50)
    ) x
$$;

-- One dukan's page, now with whether it is open.
create or replace function public.storefront_shop(p_slug text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
           'id', s.id, 'name', s.name, 'slug', s.slug, 'description', s.description,
           'address_line', s.address_line, 'phone', s.phone, 'whatsapp', s.whatsapp,
           'photo_path', s.photo_path, 'cover_path', s.cover_path,
           'area_name', a.name, 'area_name_ur', a.name_ur,
           'is_live', coalesce(ss.is_live, false), 'tagline', ss.tagline,
           'eta_minutes', ss.eta_minutes, 'min_order_paisa', coalesce(ss.min_order_paisa, 0),
           'delivery_fee_paisa', coalesce(ss.delivery_fee_paisa, 0),
           'free_delivery_above_paisa', ss.free_delivery_above_paisa,
           'pickup_enabled', coalesce(ss.pickup_enabled, false),
           'hours', private.hours_now(ss.timings) || jsonb_build_object('accepts', ss.accept_orders_when_closed),
           'rating', r.rating, 'rating_count', r.rating_count,
           'reviews', (
             select coalesce(jsonb_agg(v order by v.created_at desc), '[]'::jsonb)
               from (
                 select rv.id, rv.rating, rv.comment, rv.created_at
                   from public.reviews rv
                  where rv.target_type = 'shop' and rv.shop_id = s.id and rv.is_published
                    and rv.comment is not null
                  order by rv.created_at desc
                  limit 5
               ) v
           ),
           'products', public.storefront_products(null, null, s.id, 200)
         )
    from public.shops s
    left join public.service_areas a on a.id = s.area_id
    left join public.storefront_settings ss on ss.shop_id = s.id
    cross join lateral (
      select round(avg(rv.rating), 1) as rating, count(*)::integer as rating_count
        from public.reviews rv
       where rv.target_type = 'shop' and rv.shop_id = s.id and rv.is_published
    ) r
   where s.slug = p_slug and s.status = 'approved'
$$;

-- Areas to pick from; a paused one says so instead of disappearing.
create or replace function public.delivery_zones()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', a.id, 'name', a.name, 'name_ur', a.name_ur, 'lat', a.center_lat, 'lng', a.center_lng,
           'paused', a.delivery_paused or coalesce(c.delivery_paused, false),
           'reason', coalesce(case when a.delivery_paused then a.pause_reason end,
                              case when c.delivery_paused then c.pause_reason end)
         ) order by a.sort_order, a.name), '[]'::jsonb)
    from public.service_areas a
    left join public.service_areas c on c.id = a.parent_id
   where a.is_active and a.kind = 'zone' and a.center_lat is not null
$$;

-- ---------------------------------------------------------------------------------------------
-- Dukans
-- ---------------------------------------------------------------------------------------------
create or replace function public.admin_shop_list(
  p_query text default null,
  p_view text default 'all',
  p_area uuid default null,
  p_sort text default 'new',
  p_limit integer default 40,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_like text := private.like_text(p_query);
  v_digits text := private.search_digits(p_query);
begin
  perform private.require_staff();
  return (
    with recent as (
      select co.shop_id,
             (count(*) filter (where co.status not in ('cancelled', 'rejected')))::integer as orders,
             coalesce(sum(co.total_paisa) filter (where co.status = 'delivered'), 0)::bigint as sales
        from public.customer_orders co
       where co.deleted_at is null and co.created_at >= now() - interval '30 days'
       group by co.shop_id
    ),
    base as (
      select s.id, s.name, s.slug, s.status::text as status, s.tier::text as tier, s.kind::text as kind,
             s.phone, s.photo_path, s.area_id, a.name as area, s.created_at, s.lat, s.lng,
             p.full_name as owner_name,
             coalesce(ss.is_live, false) as is_live, ss.paused_reason, coalesce(ss.terms_by, 'dukan') as terms_by,
             coalesce(o.is_featured, false) as is_featured,
             coalesce(r.orders, 0) as orders_30d, coalesce(r.sales, 0) as sales_30d
        from public.shops s
        left join public.service_areas a on a.id = s.area_id
        left join public.profiles p on p.id = s.owner_id
        left join public.storefront_settings ss on ss.shop_id = s.id
        left join public.shop_overrides o on o.shop_id = s.id
        left join recent r on r.shop_id = s.id
       where (p_area is null or s.area_id = p_area or a.parent_id = p_area)
         and (
           v_like is null or s.name ilike v_like or p.full_name ilike v_like or a.name ilike v_like
           or (v_digits is not null and (s.phone::text like '%' || v_digits || '%' or p.phone::text like '%' || v_digits || '%'))
         )
    ),
    seen as (
      select * from base b
       where case coalesce(p_view, 'all')
               when 'all' then true
               when 'live' then b.status = 'approved' and b.is_live
               when 'offline' then b.status = 'approved' and not b.is_live
               when 'featured' then b.is_featured
               else b.status = p_view
             end
    ),
    page as (
      select seen.*, row_number() over (
               order by case when p_sort = 'sales' then sales_30d end desc nulls last,
                        case when p_sort = 'name' then lower(name) end nulls last,
                        created_at desc, id
             ) as n
        from seen
       order by n
       limit least(greatest(coalesce(p_limit, 40), 1), 500) offset greatest(coalesce(p_offset, 0), 0)
    )
    select jsonb_build_object(
      'counts', (
        select jsonb_build_object(
          'all', count(*),
          'live', count(*) filter (where status = 'approved' and is_live),
          'offline', count(*) filter (where status = 'approved' and not is_live),
          'pending', count(*) filter (where status = 'pending'),
          'suspended', count(*) filter (where status = 'suspended'),
          'rejected', count(*) filter (where status = 'rejected'),
          'featured', count(*) filter (where is_featured)
        ) from base
      ),
      'total', (select count(*) from seen),
      'rows', coalesce((select jsonb_agg(to_jsonb(page) - 'n' order by page.n) from page), '[]'::jsonb)
    )
  );
end;
$$;

create or replace function public.admin_shop(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today date := private.pkt_today();
begin
  perform private.require_staff();
  return (
    select jsonb_build_object(
      'id', s.id, 'name', s.name, 'slug', s.slug, 'status', s.status, 'kind', s.kind, 'tier', s.tier,
      'phone', s.phone, 'whatsapp', s.whatsapp, 'description', s.description, 'address_line', s.address_line,
      'area_id', s.area_id, 'area', a.name, 'lat', s.lat, 'lng', s.lng,
      'photo_path', s.photo_path, 'cover_path', s.cover_path, 'ntn', s.ntn, 'strn', s.strn,
      'created_at', s.created_at, 'approved_at', s.approved_at, 'rejection_reason', s.rejection_reason,
      'has_documents', private.has_desk('people')
        and exists (select 1 from public.registration_documents d where d.shop_id = s.id),
      'owner', case when p.id is not null then jsonb_build_object(
        'id', p.id, 'name', p.full_name, 'phone', p.phone, 'last_seen_at', p.last_seen_at, 'blocked', private.is_blocked(p.id)
      ) end,
      'storefront', jsonb_build_object(
        'is_live', coalesce(ss.is_live, false), 'wants_live', coalesce(ss.wants_live, false),
        'paused_reason', ss.paused_reason, 'tagline', ss.tagline,
        'announcement', ss.announcement, 'theme', coalesce(ss.theme, 'green'),
        'gallery_paths', to_jsonb(coalesce(ss.gallery_paths, '{}'::text[])),
        'delivery_radius_m', coalesce(ss.delivery_radius_m, 3000), 'serves_all_city', coalesce(ss.serves_all_city, false),
        'accept_orders_when_closed', coalesce(ss.accept_orders_when_closed, true),
        'timings', coalesce(ss.timings, '{}'::jsonb), 'hours', private.hours_now(ss.timings)
      ),
      'terms', jsonb_build_object(
        'by', coalesce(ss.terms_by, 'dukan'),
        'now', jsonb_build_object(
          'delivery_fee_paisa', coalesce(ss.delivery_fee_paisa, 0),
          'free_delivery_above_paisa', coalesce(ss.free_delivery_above_paisa, 0),
          'min_order_paisa', coalesce(ss.min_order_paisa, 0), 'eta_minutes', coalesce(ss.eta_minutes, 45)
        ),
        'deal', jsonb_build_object(
          'delivery_fee_paisa', o.delivery_fee_paisa, 'free_delivery_above_paisa', o.free_delivery_above_paisa,
          'min_order_paisa', o.min_order_paisa, 'eta_minutes', o.eta_minutes, 'commission_bps', o.commission_bps
        ),
        'commission_bps', coalesce((private.setting('money') ->> 'commission_bps')::integer, 0),
        'is_featured', coalesce(o.is_featured, false), 'note', o.note
      ),
      'stats', (
        select jsonb_build_object(
                 'orders_30d', count(*) filter (where co.created_at >= now() - interval '30 days' and co.status not in ('cancelled', 'rejected')),
                 'sales_30d', coalesce(sum(co.total_paisa) filter (where co.created_at >= now() - interval '30 days' and co.status = 'delivered'), 0),
                 'orders', count(*) filter (where co.status not in ('cancelled', 'rejected')),
                 'sales', coalesce(sum(co.total_paisa) filter (where co.status = 'delivered'), 0),
                 'cancelled', count(*) filter (where co.status in ('cancelled', 'rejected')),
                 'customers', count(distinct co.customer_id) filter (where co.status = 'delivered'),
                 'accept_minutes', round((avg(extract(epoch from co.accepted_at - co.created_at)) filter (where co.accepted_at is not null) / 60)::numeric, 0)
               )
          from public.customer_orders co where co.shop_id = s.id and co.deleted_at is null
      ),
      'products', (
        select jsonb_build_object(
                 'all', count(*) filter (where i.is_active),
                 'visible', count(*) filter (where i.is_active and i.is_visible_online and i.qty_on_hand > 0),
                 'out', count(*) filter (where i.is_active and i.qty_on_hand <= 0)
               )
          from public.shop_inventory i where i.shop_id = s.id
      ),
      'rating', (
        select jsonb_build_object('average', round(avg(rv.rating), 1), 'count', count(*))
          from public.reviews rv where rv.target_type = 'shop' and rv.shop_id = s.id and rv.is_published
      ),
      'series', (
        select jsonb_agg(jsonb_build_object('day', d.day::date, 'orders', coalesce(x.orders, 0), 'sales_paisa', coalesce(x.sales, 0)) order by d.day)
          from generate_series(v_today - 29, v_today, interval '1 day') d(day)
          left join (
            select (co.created_at at time zone 'Asia/Karachi')::date as day,
                   count(*) filter (where co.status not in ('cancelled', 'rejected')) as orders,
                   sum(co.total_paisa) filter (where co.status = 'delivered') as sales
              from public.customer_orders co
             where co.shop_id = s.id and co.deleted_at is null and co.created_at >= now() - interval '31 days'
             group by 1
          ) x on x.day = d.day::date
      ),
      'staff', (
        select coalesce(jsonb_agg(jsonb_build_object(
                 'user_id', st.user_id, 'name', coalesce(nullif(sp.full_name, ''), st.display_name),
                 'phone', coalesce(sp.phone, st.phone), 'role', st.role, 'status', st.status
               ) order by st.role = 'owner' desc, st.created_at), '[]'::jsonb)
          from public.shop_staff st left join public.profiles sp on sp.id = st.user_id
         where st.shop_id = s.id
      )
    )
      from public.shops s
      left join public.service_areas a on a.id = s.area_id
      left join public.profiles p on p.id = s.owner_id
      left join public.storefront_settings ss on ss.shop_id = s.id
      left join public.shop_overrides o on o.shop_id = s.id
     where s.id = p_id
  );
end;
$$;

create or replace function public.admin_shop_products(
  p_shop_id uuid,
  p_query text default null,
  p_view text default 'all',
  p_limit integer default 40,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_like text := private.like_text(p_query);
begin
  perform private.require_staff();
  return (
    with base as (
      select i.id, i.name, i.name_ur, i.pack_size_label, i.selling_price_paisa, i.mrp_paisa, i.qty_on_hand,
             i.is_visible_online, i.is_active, i.category_id, c.name as category, i.brand_id, i.is_loose,
             i.master_product_id,
             coalesce(i.image_path, m.image_path) as image_path
        from public.shop_inventory i
        left join public.master_products m on m.id = i.master_product_id
        left join public.categories c on c.id = i.category_id
       where i.shop_id = p_shop_id
         and (v_like is null or i.name ilike v_like or i.name_ur ilike v_like or i.barcode = btrim(p_query))
    ),
    seen as (
      select * from base b
       where case coalesce(p_view, 'all')
               when 'visible' then b.is_active and b.is_visible_online and b.qty_on_hand > 0
               when 'hidden' then b.is_active and not b.is_visible_online
               when 'out' then b.is_active and b.qty_on_hand <= 0
               when 'removed' then not b.is_active
               else b.is_active
             end
    ),
    page as (
      select seen.*, row_number() over (order by lower(name), id) as n from seen
       order by n limit least(greatest(coalesce(p_limit, 40), 1), 200) offset greatest(coalesce(p_offset, 0), 0)
    )
    select jsonb_build_object(
      'counts', (
        select jsonb_build_object(
          'all', count(*) filter (where is_active),
          'visible', count(*) filter (where is_active and is_visible_online and qty_on_hand > 0),
          'hidden', count(*) filter (where is_active and not is_visible_online),
          'out', count(*) filter (where is_active and qty_on_hand <= 0),
          'removed', count(*) filter (where not is_active)
        ) from base
      ),
      'total', (select count(*) from seen),
      'rows', coalesce((select jsonb_agg(to_jsonb(page) - 'n' order by page.n) from page), '[]'::jsonb)
    )
  );
end;
$$;

-- What the master list has and this dukan does not, to fill its shelf from. A product that was
-- taken off the shelf counts as missing.
create or replace function public.admin_shelf_gaps(
  p_shop_id uuid,
  p_query text default null,
  p_category uuid default null,
  p_limit integer default 60,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_like text := private.like_text(p_query);
begin
  perform private.require_desk('people');
  return (
    with missing as (
      select m.id, m.name, m.name_ur, m.pack_size_label, m.image_path, m.mrp_paisa, b.name as brand, c.name as category,
             row_number() over (order by c.sort_order, (m.image_path is null), lower(m.name), m.id) as n
        from public.master_products m
        join public.categories c on c.id = m.category_id
        left join public.brands b on b.id = m.brand_id
       where m.is_active
         and (p_category is null or m.category_id = p_category or c.parent_id = p_category)
         and (v_like is null or m.name ilike v_like or m.name_ur ilike v_like or b.name ilike v_like or m.barcode = btrim(p_query))
         and not exists (
           select 1 from public.shop_inventory i
            where i.shop_id = p_shop_id and i.master_product_id = m.id and i.is_active
         )
    )
    select jsonb_build_object(
      'total', (select count(*) from missing),
      'rows', coalesce((
        select jsonb_agg(to_jsonb(x) - 'n' order by x.n)
          from (
            select * from missing order by n
             limit least(greatest(coalesce(p_limit, 60), 1), 200) offset greatest(coalesce(p_offset, 0), 0)
          ) x
      ), '[]'::jsonb)
    )
  );
end;
$$;

-- Puts products of the master list on a dukan's shelf: [{"id", "price_paisa", "qty"}]. Without a
-- price it is the printed one. Something the dukan sells already keeps its price and stock.
create or replace function public.admin_fill_shelf(p_shop_id uuid, p_items jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_name text;
  v_count integer;
begin
  perform private.require_desk('people');
  select s.name into v_name from public.shops s where s.id = p_shop_id;
  if v_name is null then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 200 then
    raise exception 'invalid_input' using errcode = '22023';
  end if;

  with asked as (
    select distinct on (e.value ->> 'id')
           private.try_uuid(e.value ->> 'id') as id,
           (e.value ->> 'price_paisa')::bigint as price,
           coalesce((e.value ->> 'qty')::integer, 0) as qty
      from jsonb_array_elements(p_items) e
  ),
  chosen as (
    select m.*, coalesce(a.price, m.mrp_paisa) as price, greatest(a.qty, 0) as qty
      from asked a
      join public.master_products m on m.id = a.id and m.is_active
     where coalesce(a.price, m.mrp_paisa) >= 0
  ),
  put as (
    insert into public.shop_inventory as i (
      shop_id, master_product_id, name, name_ur, category_id, brand_id, pack_size_label, barcode,
      mrp_paisa, selling_price_paisa, image_path, low_stock_threshold, qty_on_hand
    )
    select p_shop_id, c.id, c.name, c.name_ur, c.category_id, c.brand_id, c.pack_size_label,
           -- One barcode per dukan: another item may have it already.
           case when not exists (select 1 from public.shop_inventory x where x.shop_id = p_shop_id and x.barcode = c.barcode)
             then c.barcode end,
           c.mrp_paisa, c.price, c.image_path, 3, c.qty
      from chosen c
    on conflict (shop_id, master_product_id) where master_product_id is not null
    do update set is_active = true, is_visible_online = true, selling_price_paisa = excluded.selling_price_paisa,
                  qty_on_hand = excluded.qty_on_hand
            where not i.is_active
    returning i.id, i.qty_on_hand
  ),
  counted as (
    insert into public.shop_stock_movements (shop_id, inventory_id, movement_type, qty, balance_after, reason)
    select p_shop_id, p.id, 'opening', p.qty_on_hand, p.qty_on_hand, 'put on the shelf by TezDukan'
      from put p where p.qty_on_hand > 0
    returning 1
  )
  select count(*) into v_count from put;

  if v_count > 0 then
    perform private.audit(
      'shelf.filled', 'shop', p_shop_id, null, p_shop_id, null, jsonb_build_object('products', v_count),
      jsonb_build_object('desk', 'people', 'name', v_name)
    );
    perform private.notify_shop(
      p_shop_id, array['inventory', 'storefront'], 'stock', 'TezDukan put products on your shelf', v_count || ' products',
      jsonb_build_object('event', 'shop.shelf_filled', 'count', v_count), '/dukan/products'
    );
  end if;
  return jsonb_build_object('added', v_count);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Distributors
-- ---------------------------------------------------------------------------------------------
create or replace function public.admin_org_list(
  p_query text default null,
  p_view text default 'all',
  p_limit integer default 40,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_like text := private.like_text(p_query);
  v_digits text := private.search_digits(p_query);
begin
  perform private.require_staff();
  return (
    with recent as (
      select o.org_id, count(*)::integer as orders, count(distinct o.shop_id)::integer as dukans,
             coalesce(sum(o.total_paisa) filter (where o.status in ('delivered', 'partially_delivered')), 0)::bigint as sales
        from public.orders o
       where o.deleted_at is null and o.status <> 'cancelled' and o.created_at >= now() - interval '30 days'
       group by o.org_id
    ),
    base as (
      select g.id, g.name, g.slug, g.status::text as status, g.phone, g.logo_path, a.name as area, g.created_at,
             coalesce(r.orders, 0) as orders_30d, coalesce(r.sales, 0) as sales_30d, coalesce(r.dukans, 0) as dukans_30d
        from public.organizations g
        left join public.service_areas a on a.id = g.area_id
        left join recent r on r.org_id = g.id
       where v_like is null or g.name ilike v_like or a.name ilike v_like
          or (v_digits is not null and g.phone::text like '%' || v_digits || '%')
    ),
    seen as (
      select * from base b where coalesce(p_view, 'all') = 'all' or b.status = p_view
    ),
    page as (
      select seen.*, row_number() over (order by created_at desc, id) as n from seen
       order by n limit least(greatest(coalesce(p_limit, 40), 1), 500) offset greatest(coalesce(p_offset, 0), 0)
    )
    select jsonb_build_object(
      'counts', (
        select jsonb_build_object(
          'all', count(*),
          'approved', count(*) filter (where status = 'approved'),
          'pending', count(*) filter (where status = 'pending'),
          'suspended', count(*) filter (where status = 'suspended'),
          'rejected', count(*) filter (where status = 'rejected')
        ) from base
      ),
      'total', (select count(*) from seen),
      'rows', coalesce((select jsonb_agg(to_jsonb(page) - 'n' order by page.n) from page), '[]'::jsonb)
    )
  );
end;
$$;

create or replace function public.admin_org(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today date := private.pkt_today();
begin
  perform private.require_staff();
  return (
    select jsonb_build_object(
      'id', g.id, 'name', g.name, 'slug', g.slug, 'legal_name', g.legal_name, 'description', g.description,
      'status', g.status, 'phone', g.phone, 'email', g.email, 'address_line', g.address_line,
      'area_id', g.area_id, 'area', a.name, 'lat', g.lat, 'lng', g.lng,
      'served_area_ids', to_jsonb(coalesce(g.served_area_ids, '{}'::uuid[])),
      'logo_path', g.logo_path, 'cover_path', g.cover_path, 'ntn', g.ntn, 'strn', g.strn, 'theme', g.theme,
      'min_order_paisa', g.min_order_paisa, 'delivery_fee_paisa', g.delivery_fee_paisa,
      'free_delivery_above_paisa', coalesce(g.free_delivery_above_paisa, 0),
      'created_at', g.created_at, 'approved_at', g.approved_at, 'rejection_reason', g.rejection_reason,
      'has_documents', private.has_desk('people')
        and exists (select 1 from public.registration_documents d where d.org_id = g.id),
      'products', (
        select jsonb_build_object('all', count(*), 'active', count(*) filter (where dp.is_active))
          from public.distributor_products dp where dp.org_id = g.id
      ),
      'dukans', (select count(*) from public.retailer_accounts ra where ra.org_id = g.id),
      'stats', (
        select jsonb_build_object(
                 'orders_30d', count(*) filter (where o.created_at >= now() - interval '30 days' and o.status <> 'cancelled'),
                 'sales_30d', coalesce(sum(o.total_paisa) filter (where o.created_at >= now() - interval '30 days' and o.status in ('delivered', 'partially_delivered')), 0),
                 'orders', count(*) filter (where o.status <> 'cancelled'),
                 'sales', coalesce(sum(o.total_paisa) filter (where o.status in ('delivered', 'partially_delivered')), 0),
                 'cancelled', count(*) filter (where o.status = 'cancelled'),
                 'rating', round(avg(o.rating), 1)
               )
          from public.orders o where o.org_id = g.id and o.deleted_at is null
      ),
      'series', (
        select jsonb_agg(jsonb_build_object('day', d.day::date, 'orders', coalesce(x.orders, 0), 'sales_paisa', coalesce(x.sales, 0)) order by d.day)
          from generate_series(v_today - 29, v_today, interval '1 day') d(day)
          left join (
            select (o.created_at at time zone 'Asia/Karachi')::date as day,
                   count(*) filter (where o.status <> 'cancelled') as orders,
                   sum(o.total_paisa) filter (where o.status in ('delivered', 'partially_delivered')) as sales
              from public.orders o
             where o.org_id = g.id and o.deleted_at is null and o.created_at >= now() - interval '31 days'
             group by 1
          ) x on x.day = d.day::date
      ),
      'members', (
        select coalesce(jsonb_agg(jsonb_build_object(
                 'user_id', m.user_id, 'name', coalesce(nullif(mp.full_name, ''), m.display_name),
                 'phone', coalesce(mp.phone, m.phone), 'role', m.role, 'status', m.status
               ) order by m.role = 'owner' desc, m.created_at), '[]'::jsonb)
          from public.org_members m left join public.profiles mp on mp.id = m.user_id
         where m.org_id = g.id
      )
    )
      from public.organizations g
      left join public.service_areas a on a.id = g.area_id
     where g.id = p_id
  );
end;
$$;

create or replace function public.admin_org_products(
  p_org_id uuid,
  p_query text default null,
  p_view text default 'all',
  p_limit integer default 40,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_like text := private.like_text(p_query);
begin
  perform private.require_staff();
  return (
    with base as (
      select d.id, d.name, d.name_ur, d.pack_size_label, d.trade_price_paisa, d.mrp_paisa, d.is_active,
             d.category_id, c.name as category, d.brand_id, d.description, d.master_product_id,
             coalesce(d.image_path, m.image_path) as image_path
        from public.distributor_products d
        left join public.master_products m on m.id = d.master_product_id
        left join public.categories c on c.id = d.category_id
       where d.org_id = p_org_id
         and (v_like is null or d.name ilike v_like or d.name_ur ilike v_like or d.sku ilike v_like or d.barcode = btrim(p_query))
    ),
    seen as (
      select * from base b
       where case coalesce(p_view, 'all') when 'active' then b.is_active when 'off' then not b.is_active else true end
    ),
    page as (
      select seen.*, row_number() over (order by lower(name), id) as n from seen
       order by n limit least(greatest(coalesce(p_limit, 40), 1), 200) offset greatest(coalesce(p_offset, 0), 0)
    )
    select jsonb_build_object(
      'counts', (
        select jsonb_build_object('all', count(*), 'active', count(*) filter (where is_active), 'off', count(*) filter (where not is_active)) from base
      ),
      'total', (select count(*) from seen),
      'rows', coalesce((select jsonb_agg(to_jsonb(page) - 'n' order by page.n) from page), '[]'::jsonb)
    )
  );
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- People
-- ---------------------------------------------------------------------------------------------
create or replace function public.admin_people(
  p_query text default null,
  p_view text default 'all',
  p_limit integer default 40,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_like text := private.like_text(p_query);
  v_digits text := private.search_digits(p_query);
begin
  perform private.require_staff();
  return (
    with bought as (
      select co.customer_id, count(*)::integer as orders, max(co.created_at) as last_order_at,
             coalesce(sum(co.total_paisa) filter (where co.status = 'delivered'), 0)::bigint as spent
        from public.customer_orders co where co.deleted_at is null and co.customer_id is not null
       group by co.customer_id
    ),
    base as (
      select p.id, p.full_name, p.phone, p.avatar_path, p.created_at, p.last_seen_at,
             coalesce(b.orders, 0) as orders, coalesce(b.spent, 0) as spent_paisa, b.last_order_at,
             exists (select 1 from public.shop_staff st where st.user_id = p.id and st.status = 'active') as in_dukan,
             exists (select 1 from public.org_members m where m.user_id = p.id and m.status = 'active') as in_org,
             exists (select 1 from public.user_roles ur where ur.user_id = p.id and ur.revoked_at is null) as on_team,
             private.is_blocked(p.id) as blocked,
             exists (select 1 from public.data_deletion_requests r where r.user_id = p.id and r.status in ('requested', 'in_review')) as leaving
        from public.profiles p
        left join bought b on b.customer_id = p.id
       where p.deleted_at is null
         and (v_like is null or p.full_name ilike v_like or (v_digits is not null and p.phone::text like '%' || v_digits || '%'))
    ),
    seen as (
      select * from base b
       where case coalesce(p_view, 'all')
               when 'customers' then b.orders > 0
               when 'dukandars' then b.in_dukan
               when 'distributors' then b.in_org
               when 'team' then b.on_team
               when 'blocked' then b.blocked
               when 'leaving' then b.leaving
               else true
             end
    ),
    page as (
      select seen.*, row_number() over (order by created_at desc, id) as n from seen
       order by n limit least(greatest(coalesce(p_limit, 40), 1), 500) offset greatest(coalesce(p_offset, 0), 0)
    )
    select jsonb_build_object(
      'counts', (
        select jsonb_build_object(
          'all', count(*), 'customers', count(*) filter (where orders > 0),
          'dukandars', count(*) filter (where in_dukan), 'distributors', count(*) filter (where in_org),
          'team', count(*) filter (where on_team), 'blocked', count(*) filter (where blocked),
          'leaving', count(*) filter (where leaving)
        ) from base
      ),
      'total', (select count(*) from seen),
      'rows', coalesce((select jsonb_agg(to_jsonb(page) - 'n' order by page.n) from page), '[]'::jsonb)
    )
  );
end;
$$;

create or replace function public.admin_person(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_staff();
  return (
    select jsonb_build_object(
      'id', p.id, 'full_name', p.full_name, 'phone', p.phone, 'avatar_path', p.avatar_path, 'locale', p.locale,
      'created_at', p.created_at, 'last_seen_at', p.last_seen_at, 'active_role', p.active_role,
      'has_push', exists (select 1 from public.push_subscriptions ps where ps.user_id = p.id and ps.is_active),
      'block', (
        select jsonb_build_object('reason', b.reason, 'at', b.created_at, 'by', private.actor_name(b.created_by))
          from public.account_blocks b where b.user_id = p.id and b.ended_at is null
      ),
      'blocked_before', (select count(*) from public.account_blocks b where b.user_id = p.id and b.ended_at is not null),
      'team', (
        select jsonb_build_object('role', case when ur.role = 'admin' then 'owner' else 'staff' end,
                                  'desks', coalesce(ur.desks, array['orders', 'support']))
          from public.user_roles ur where ur.user_id = p.id and ur.revoked_at is null
         order by ur.role = 'admin' desc limit 1
      ),
      'shops', (
        select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'role', st.role, 'status', s.status) order by s.name), '[]'::jsonb)
          from public.shop_staff st join public.shops s on s.id = st.shop_id
         where st.user_id = p.id and st.status = 'active'
      ),
      'orgs', (
        select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'role', m.role, 'status', g.status) order by g.name), '[]'::jsonb)
          from public.org_members m join public.organizations g on g.id = m.org_id
         where m.user_id = p.id and m.status = 'active'
      ),
      'addresses', (
        select coalesce(jsonb_agg(jsonb_build_object(
                 'id', ad.id, 'label', ad.label, 'line1', ad.line1, 'line2', ad.line2, 'landmark', ad.landmark,
                 'lat', ad.lat, 'lng', ad.lng, 'is_default', ad.is_default
               ) order by ad.is_default desc, ad.created_at desc), '[]'::jsonb)
          from public.addresses ad where ad.user_id = p.id
      ),
      'stats', (
        select jsonb_build_object(
                 'orders', count(*), 'delivered', count(*) filter (where co.status = 'delivered'),
                 'cancelled', count(*) filter (where co.status = 'cancelled'),
                 'spent_paisa', coalesce(sum(co.total_paisa) filter (where co.status = 'delivered'), 0),
                 'first_order_at', min(co.created_at), 'last_order_at', max(co.created_at)
               )
          from public.customer_orders co where co.customer_id = p.id and co.deleted_at is null
      ),
      'deletion', (
        select jsonb_build_object('id', r.id, 'status', r.status, 'reason', r.reason, 'at', r.created_at)
          from public.data_deletion_requests r
         where r.user_id = p.id and r.status in ('requested', 'in_review')
         order by r.created_at desc limit 1
      ),
      'support_id', (
        select c.id from public.conversations c where c.user_id = p.id and c.kind = 'support'
         order by c.last_message_at desc nulls last limit 1
      )
    )
      from public.profiles p where p.id = p_id and p.deleted_at is null
  );
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Orders
-- ---------------------------------------------------------------------------------------------
-- The one word that matters about an order, whichever kind it is.
create or replace function private.order_stage(p_kind text, p_status text, p_created_at timestamptz)
returns text
language sql
stable
set search_path = ''
as $$
  select case
    when p_kind = 'customer' and p_status = 'placed' and p_created_at < now() - interval '20 minutes' then 'late'
    when p_kind = 'b2b' and p_status = 'new' and p_created_at < now() - interval '2 hours' then 'late'
    when p_status in ('placed', 'new') then 'waiting'
    when p_status in ('delivered', 'partially_delivered') then 'done'
    when p_status in ('cancelled', 'rejected', 'returned') then 'cancelled'
    else 'moving'
  end
$$;

create or replace function public.admin_order_list(
  p_kind text default 'all',
  p_view text default 'all',
  p_query text default null,
  p_shop_id uuid default null,
  p_org_id uuid default null,
  p_person_id uuid default null,
  p_limit integer default 40,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_like text := private.like_text(p_query);
  v_digits text := private.search_digits(p_query);
begin
  perform private.require_staff();
  return (
    with base as (
      select 'customer'::text as kind, o.id, o.order_number as number, o.status::text as status, o.total_paisa,
             o.items_count, o.created_at, o.shop_name as seller, o.customer_name as buyer, o.customer_phone::text as phone,
             private.order_stage('customer', o.status::text, o.created_at) as stage
        from public.customer_orders o
       where o.deleted_at is null and coalesce(p_kind, 'all') in ('all', 'customer') and p_org_id is null
         and (p_shop_id is null or o.shop_id = p_shop_id)
         and (p_person_id is null or o.customer_id = p_person_id)
         and (v_like is null or o.order_number ilike v_like or o.shop_name ilike v_like or o.customer_name ilike v_like
              or (v_digits is not null and o.customer_phone::text like '%' || v_digits || '%'))
      union all
      select 'b2b', o.id, o.order_number, o.status::text, o.total_paisa,
             (select count(*)::integer from public.order_items oi where oi.order_id = o.id),
             o.created_at, g.name, s.name, s.phone::text, private.order_stage('b2b', o.status::text, o.created_at)
        from public.orders o
        join public.organizations g on g.id = o.org_id
        join public.shops s on s.id = o.shop_id
       where o.deleted_at is null and coalesce(p_kind, 'all') in ('all', 'b2b') and p_person_id is null
         and (p_shop_id is null or o.shop_id = p_shop_id)
         and (p_org_id is null or o.org_id = p_org_id)
         and (v_like is null or o.order_number ilike v_like or g.name ilike v_like or s.name ilike v_like
              or (v_digits is not null and s.phone::text like '%' || v_digits || '%'))
    ),
    seen as (
      select * from base b
       where case coalesce(p_view, 'all')
               when 'all' then true
               when 'waiting' then b.stage in ('waiting', 'late')
               else b.stage = p_view
             end
    ),
    page as (
      select seen.*, row_number() over (order by created_at desc, id) as n from seen
       order by n limit least(greatest(coalesce(p_limit, 40), 1), 500) offset greatest(coalesce(p_offset, 0), 0)
    )
    select jsonb_build_object(
      'counts', (
        select jsonb_build_object(
          'all', count(*), 'waiting', count(*) filter (where stage in ('waiting', 'late')),
          'late', count(*) filter (where stage = 'late'), 'moving', count(*) filter (where stage = 'moving'),
          'done', count(*) filter (where stage = 'done'), 'cancelled', count(*) filter (where stage = 'cancelled')
        ) from base
      ),
      'total', (select count(*) from seen),
      'rows', coalesce((select jsonb_agg(to_jsonb(page) - 'n' order by page.n) from page), '[]'::jsonb)
    )
  );
end;
$$;

-- Both kinds of order in one shape, so there is one order screen.
create or replace function public.admin_order(p_kind text, p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_staff();
  if p_kind = 'customer' then
    return (
      select jsonb_build_object(
        'kind', 'customer', 'id', o.id, 'number', o.order_number, 'status', o.status,
        'stage', private.order_stage('customer', o.status::text, o.created_at), 'created_at', o.created_at,
        'notes', o.notes, 'if_unavailable', o.if_unavailable,
        'reason', coalesce(o.cancel_reason, o.rejected_reason),
        'cancelled_by', case when o.cancelled_by = o.customer_id then 'buyer'
                             when o.cancelled_by is not null then private.actor_name(o.cancelled_by) end,
        'seller', jsonb_build_object('kind', 'shop', 'id', s.id, 'name', o.shop_name, 'phone', s.phone, 'image_path', s.photo_path,
                                     'lat', s.lat, 'lng', s.lng),
        'buyer', jsonb_build_object(
          'kind', 'person', 'id', o.customer_id, 'name', o.customer_name, 'phone', o.customer_phone,
          'orders', (select count(*) from public.customer_orders x where x.customer_id = o.customer_id and x.status = 'delivered'),
          'cancelled', (select count(*) from public.customer_orders x where x.customer_id = o.customer_id and x.status = 'cancelled')
        ),
        'address', o.delivery_address,
        'payment', jsonb_build_object('method', o.payment_method, 'status', o.payment_status),
        'bill', jsonb_build_object(
          'subtotal', o.subtotal_paisa, 'discount', o.discount_paisa, 'delivery_fee', o.delivery_fee_paisa, 'total', o.total_paisa
        ),
        'items', (
          select coalesce(jsonb_agg(jsonb_build_object(
                   'id', i.id, 'name', i.name, 'name_ur', i.name_ur, 'image_path', i.image_path, 'qty', i.qty,
                   'unit', i.unit, 'unit_price_paisa', i.unit_price_paisa, 'line_total_paisa', i.line_total_paisa
                 ) order by i.created_at, i.name), '[]'::jsonb)
            from public.customer_order_items i where i.customer_order_id = o.id
        ),
        'changes', (
          select coalesce(jsonb_agg(jsonb_build_object(
                   'kind', c.kind, 'item', c.item_name, 'new_item', c.new_name, 'amount_paisa', c.line_total_paisa, 'at', c.created_at
                 ) order by c.created_at), '[]'::jsonb)
            from public.customer_order_changes c where c.customer_order_id = o.id
        ),
        'timeline', (
          select coalesce(jsonb_agg(jsonb_build_object('status', t.status, 'at', t.at) order by t.at, t.n), '[]'::jsonb)
            from (values
              (1, 'placed', o.created_at), (2, 'accepted', o.accepted_at), (3, 'packed', o.packed_at),
              (4, 'out_for_delivery', o.out_for_delivery_at), (5, 'delivered', o.delivered_at),
              (6, 'cancelled', o.cancelled_at), (7, 'rejected', case when o.status = 'rejected' then o.updated_at end)
            ) t(n, status, at) where t.at is not null
        ),
        'review', (
          select jsonb_build_object('rating', r.rating, 'comment', r.comment) from public.reviews r
           where r.customer_order_id = o.id limit 1
        )
      )
        from public.customer_orders o left join public.shops s on s.id = o.shop_id
       where o.id = p_id and o.deleted_at is null
    );
  elsif p_kind = 'b2b' then
    return (
      select jsonb_build_object(
        'kind', 'b2b', 'id', o.id, 'number', o.order_number, 'status', o.status,
        'stage', private.order_stage('b2b', o.status::text, o.created_at), 'created_at', o.created_at,
        'notes', o.notes, 'if_unavailable', null, 'reason', o.cancel_reason,
        'cancelled_by', case when o.cancelled_by is not null then private.actor_name(o.cancelled_by) end,
        'seller', jsonb_build_object('kind', 'org', 'id', g.id, 'name', g.name, 'phone', g.phone, 'image_path', g.logo_path,
                                     'lat', g.lat, 'lng', g.lng),
        'buyer', jsonb_build_object(
          'kind', 'shop', 'id', s.id, 'name', s.name, 'phone', s.phone,
          'orders', (select count(*) from public.orders x where x.shop_id = s.id and x.org_id = g.id and x.status in ('delivered', 'partially_delivered')),
          'cancelled', (select count(*) from public.orders x where x.shop_id = s.id and x.org_id = g.id and x.status = 'cancelled')
        ),
        'address', coalesce(o.delivery_address, jsonb_build_object('line1', s.address_line, 'lat', s.lat, 'lng', s.lng)),
        'payment', jsonb_build_object('method', o.payment_method, 'status', o.payment_status),
        'bill', jsonb_build_object(
          'subtotal', o.subtotal_paisa, 'discount', o.discount_paisa, 'delivery_fee', o.delivery_fee_paisa, 'total', o.total_paisa
        ),
        'items', (
          select coalesce(jsonb_agg(jsonb_build_object(
                   'id', i.id, 'name', i.name, 'name_ur', i.name_ur, 'image_path', i.image_path, 'qty', i.quantity,
                   'unit', coalesce(i.pack_label, i.pack_unit::text), 'unit_price_paisa', i.unit_price_paisa, 'line_total_paisa', i.line_total_paisa
                 ) order by i.created_at, i.name), '[]'::jsonb)
            from public.order_items i where i.order_id = o.id and i.deleted_at is null
        ),
        'changes', '[]'::jsonb,
        'timeline', (
          select coalesce(jsonb_agg(jsonb_build_object('status', h.to_status, 'at', h.created_at, 'by', h.changed_by_name, 'note', h.note)
                                    order by h.created_at), '[]'::jsonb)
            from public.order_status_history h where h.order_id = o.id
        ),
        'review', case when o.rating is not null then jsonb_build_object('rating', o.rating, 'comment', null) end
      )
        from public.orders o
        join public.organizations g on g.id = o.org_id
        join public.shops s on s.id = o.shop_id
       where o.id = p_id and o.deleted_at is null
    );
  end if;
  raise exception 'invalid_input' using errcode = '22023', detail = 'kind';
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Areas
-- ---------------------------------------------------------------------------------------------
create or replace function public.admin_areas()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_desk('delivery', 'people', 'growth', 'orders', 'catalog', 'control', 'support', 'money');
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', a.id, 'parent_id', a.parent_id, 'kind', a.kind, 'name', a.name, 'name_ur', a.name_ur, 'city', a.city,
             'center_lat', a.center_lat, 'center_lng', a.center_lng, 'radius_m', a.radius_m,
             'is_active', a.is_active, 'sort_order', a.sort_order,
             'delivery_fee_paisa', a.delivery_fee_paisa, 'free_delivery_above_paisa', a.free_delivery_above_paisa,
             'min_order_paisa', a.min_order_paisa, 'eta_minutes', a.eta_minutes,
             'delivery_paused', a.delivery_paused, 'pause_reason', a.pause_reason,
             'dukans', x.dukans, 'live', x.live
           ) order by a.kind, a.sort_order, a.name), '[]'::jsonb)
      from public.service_areas a
      cross join lateral (
        select count(*)::integer as dukans, (count(*) filter (where ss.is_live))::integer as live
          from public.shops s
          left join public.storefront_settings ss on ss.shop_id = s.id
          left join public.service_areas sa on sa.id = s.area_id
         where s.status = 'approved' and (s.area_id = a.id or sa.parent_id = a.id)
      ) x
  );
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Catalog
-- ---------------------------------------------------------------------------------------------
-- Dukans and distributors keep their own copy of a product's words. A copy that still says what
-- the master list said follows a change to it; one that was reworded stays as its owner left it.
create or replace function private.follow_name(p_copy text, p_old text, p_new text, p_old_pack text, p_new_pack text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_copy = p_old then p_new
    when p_copy = p_old || ' ' || p_old_pack then left(p_new || coalesce(' ' || p_new_pack, ''), 160)
    else p_copy
  end
$$;

create or replace function private.tg_master_reaches_shelves()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.shop_inventory i
     set name = private.follow_name(i.name, old.name, new.name, old.pack_size_label, new.pack_size_label),
         name_ur = case when i.name_ur is not distinct from old.name_ur then new.name_ur else i.name_ur end,
         category_id = case when i.category_id is not distinct from old.category_id then new.category_id else i.category_id end,
         brand_id = case when i.brand_id is not distinct from old.brand_id then new.brand_id else i.brand_id end,
         pack_size_label = case when i.pack_size_label is not distinct from old.pack_size_label then new.pack_size_label else i.pack_size_label end,
         mrp_paisa = case when i.mrp_paisa is not distinct from old.mrp_paisa then new.mrp_paisa else i.mrp_paisa end,
         image_path = case when i.image_path is not distinct from old.image_path then new.image_path else i.image_path end,
         -- One barcode, one product in a dukan: a number that is taken there already is left alone.
         barcode = case
           when i.barcode is not distinct from old.barcode
             and not exists (
               select 1 from public.shop_inventory o
                where o.shop_id = i.shop_id and o.barcode = new.barcode and o.id <> i.id
             ) then new.barcode
           else i.barcode
         end
   where i.master_product_id = new.id;

  update public.distributor_products d
     set name = private.follow_name(d.name, old.name, new.name, old.pack_size_label, new.pack_size_label),
         name_ur = case when d.name_ur is not distinct from old.name_ur then new.name_ur else d.name_ur end,
         category_id = case when d.category_id is not distinct from old.category_id then new.category_id else d.category_id end,
         brand_id = case when d.brand_id is not distinct from old.brand_id then new.brand_id else d.brand_id end,
         pack_size_label = case when d.pack_size_label is not distinct from old.pack_size_label then new.pack_size_label else d.pack_size_label end,
         mrp_paisa = case when d.mrp_paisa is not distinct from old.mrp_paisa then new.mrp_paisa else d.mrp_paisa end,
         image_path = case when d.image_path is not distinct from old.image_path then new.image_path else d.image_path end,
         barcode = case
           when d.barcode is not distinct from old.barcode
             and not exists (
               select 1 from public.distributor_products o
                where o.org_id = d.org_id and o.barcode = new.barcode and o.id <> d.id
             ) then new.barcode
           else d.barcode
         end
   where d.master_product_id = new.id;
  return null;
end;
$$;

create trigger master_reaches_shelves
  after update of name, name_ur, category_id, brand_id, pack_size_label, mrp_paisa, image_path, barcode on public.master_products
  for each row
  when (
    (old.name, old.name_ur, old.category_id, old.brand_id, old.pack_size_label, old.mrp_paisa, old.image_path, old.barcode)
    is distinct from
    (new.name, new.name_ur, new.category_id, new.brand_id, new.pack_size_label, new.mrp_paisa, new.image_path, new.barcode)
  )
  execute function private.tg_master_reaches_shelves();

-- What shoppers can see. New: a product taken off the master list is gone from every dukan, and
-- one in a sub-category stands in the main category's aisle (shoppers only see main ones).
create or replace view private.storefront_items as
select i.id, i.shop_id, s.name as shop_name, s.slug as shop_slug, i.name, i.name_ur, i.pack_size_label,
       i.unit::text as unit, i.is_loose, i.selling_price_paisa, i.mrp_paisa,
       coalesce(c.parent_id, i.category_id) as category_id,
       i.is_favourite,
       i.qty_on_hand > 0 as in_stock,
       i.qty_on_hand > 0 and i.qty_on_hand <= i.low_stock_threshold as low_stock,
       coalesce(i.image_path, mp.image_path, (
         select pi.path from public.product_images pi
          where pi.master_product_id = i.master_product_id
          order by pi.sort_order limit 1
       )) as image_path,
       coalesce(i.brand_id, mp.brand_id) as brand_id,
       b.name as brand_name,
       case when rs.rating_count > 0 then round(rs.rating_sum::numeric / rs.rating_count, 1) end as rating,
       coalesce(rs.rating_count, 0) as rating_count,
       (count(*) filter (where i.qty_on_hand > 0) over (
         partition by i.shop_id, private.variant_key(i.name, coalesce(i.brand_id, mp.brand_id))
       ))::integer as sizes,
       i.master_product_id, i.search_text, mp.description,
       private.variant_key(i.name, coalesce(i.brand_id, mp.brand_id)) as variant_key,
       s.location, ss.delivery_radius_m, ss.serves_all_city, ss.eta_minutes,
       coalesce(top.slug, c.slug) as category_slug,
       i.category_id as shelf_category_id
  from public.shop_inventory i
  join public.shops s on s.id = i.shop_id and s.status = 'approved'
  join public.storefront_settings ss on ss.shop_id = s.id and ss.is_live
  left join public.master_products mp on mp.id = i.master_product_id
  left join public.categories c on c.id = i.category_id
  left join public.categories top on top.id = c.parent_id
  left join public.brands b on b.id = coalesce(i.brand_id, mp.brand_id)
  left join public.product_rating_stats rs on rs.id = coalesce(i.master_product_id, i.id)
 where i.is_active and i.is_visible_online and coalesce(mp.is_active, true);

-- A cart from before the product was taken off must not order it.
create or replace function private.tg_item_still_listed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.shop_inventory i
      join public.master_products m on m.id = i.master_product_id
     where i.id = new.inventory_id and not m.is_active
  ) then
    raise exception 'item_unavailable' using errcode = '55000';
  end if;
  return new;
end;
$$;
create trigger item_still_listed before insert on public.customer_order_items
  for each row execute function private.tg_item_still_listed();

-- The same for wholesale, where a brand that is switched off leaves the filters too. Search still
-- knows the other names of a sub-category.
do $$
declare
  v_fix text[];
  v_def text;
begin
  foreach v_fix slice 1 in array array[
    ['private.catalog_rows(uuid, uuid, uuid[])', 'where dp.is_active', 'where dp.is_active and coalesce(mp.is_active, true)'],
    ['private.storefront_match(private.storefront_items, text)', 'where a.category_id = it.category_id', 'where a.category_id in (it.category_id, it.shelf_category_id)'],
    ['public.catalog_facets(uuid, uuid)', 'join public.brands b on b.id = x.brand_id', 'join public.brands b on b.id = x.brand_id and b.is_active'],
    ['public.reorder_customer_order(uuid)', 'and i.is_active and i.is_visible_online', 'and coalesce(mp.is_active, true) and i.is_active and i.is_visible_online']
  ] loop
    v_def := pg_get_functiondef(v_fix[1]::regprocedure);
    if position(v_fix[2] in v_def) = 0 then
      raise exception 'Expected "%" not found in %', v_fix[2], v_fix[1];
    end if;
    execute replace(v_def, v_fix[2], v_fix[3]);
  end loop;
end;
$$;

create or replace function public.admin_products(
  p_query text default null,
  p_view text default 'all',
  p_category uuid default null,
  p_brand uuid default null,
  p_limit integer default 40,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_like text := private.like_text(p_query);
begin
  perform private.require_desk('catalog');
  return (
    with base as (
      select m.id, m.name, m.name_ur, m.pack_size_label, m.mrp_paisa, m.barcode, m.image_path, m.is_active,
             m.category_id, c.name as category, m.brand_id, b.name as brand,
             (select count(*)::integer from public.shop_inventory i where i.master_product_id = m.id and i.is_active) as dukans
        from public.master_products m
        left join public.categories c on c.id = m.category_id
        left join public.brands b on b.id = m.brand_id
       where (p_category is null or m.category_id = p_category or c.parent_id = p_category)
         and (p_brand is null or m.brand_id = p_brand)
         and (
           v_like is null or m.name ilike v_like or m.name_ur ilike v_like or b.name ilike v_like
           or m.barcode = btrim(p_query) or m.sku ilike v_like
           or exists (select 1 from public.product_aliases pa where pa.master_product_id = m.id and pa.alias ilike v_like)
         )
    ),
    seen as (
      select * from base b
       where case coalesce(p_view, 'all')
               when 'no_photo' then b.is_active and b.image_path is null
               when 'no_urdu' then b.is_active and b.name_ur is null
               when 'no_price' then b.is_active and b.mrp_paisa is null
               when 'hidden' then not b.is_active
               else true
             end
    ),
    page as (
      select seen.*, row_number() over (order by lower(name), id) as n from seen
       order by n limit least(greatest(coalesce(p_limit, 40), 1), 1000) offset greatest(coalesce(p_offset, 0), 0)
    )
    select jsonb_build_object(
      'counts', (
        select jsonb_build_object(
          'all', count(*), 'no_photo', count(*) filter (where is_active and image_path is null),
          'no_urdu', count(*) filter (where is_active and name_ur is null),
          'no_price', count(*) filter (where is_active and mrp_paisa is null), 'hidden', count(*) filter (where not is_active)
        ) from base
      ),
      'total', (select count(*) from seen),
      'rows', coalesce((select jsonb_agg(to_jsonb(page) - 'n' order by page.n) from page), '[]'::jsonb)
    )
  );
end;
$$;

create or replace function public.admin_product(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_desk('catalog');
  return (
    select (to_jsonb(m) - 'search_text' - 'created_by') || jsonb_build_object(
      'category', c.name, 'brand', b.name,
      'photos', (
        select coalesce(jsonb_agg(jsonb_build_object('id', pi.id, 'path', pi.path) order by pi.sort_order, pi.created_at), '[]'::jsonb)
          from public.product_images pi where pi.master_product_id = m.id
      ),
      'aliases', (
        select coalesce(jsonb_agg(jsonb_build_object('id', pa.id, 'alias', pa.alias) order by pa.alias), '[]'::jsonb)
          from public.product_aliases pa where pa.master_product_id = m.id
      ),
      'dukans', (
        select jsonb_build_object('count', count(*), 'lowest_paisa', min(i.selling_price_paisa), 'highest_paisa', max(i.selling_price_paisa))
          from public.shop_inventory i where i.master_product_id = m.id and i.is_active
      ),
      'distributors', (select count(*) from public.distributor_products d where d.master_product_id = m.id and d.is_active)
    )
      from public.master_products m
      left join public.categories c on c.id = m.category_id
      left join public.brands b on b.id = m.brand_id
     where m.id = p_id
  );
end;
$$;

-- Categories and brands are small enough to send whole: the panel filters and picks from them.
create or replace function public.admin_shelves()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_desk('catalog', 'people', 'growth');
  return jsonb_build_object(
    'categories', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', c.id, 'parent_id', c.parent_id, 'name', c.name, 'name_ur', c.name_ur, 'slug', c.slug,
               'image_path', c.image_path, 'tint', c.tint, 'sort_order', c.sort_order, 'is_active', c.is_active,
               'products', (select count(*) from public.master_products m where m.category_id = c.id and m.is_active),
               'aliases', (select coalesce(jsonb_agg(jsonb_build_object('id', pa.id, 'alias', pa.alias) order by pa.alias), '[]'::jsonb)
                             from public.product_aliases pa where pa.category_id = c.id)
             ) order by c.sort_order, c.name), '[]'::jsonb)
        from public.categories c
    ),
    'brands', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', b.id, 'name', b.name, 'name_ur', b.name_ur, 'slug', b.slug, 'manufacturer', b.manufacturer,
               'logo_path', b.logo_path, 'sort_order', b.sort_order, 'is_active', b.is_active,
               'products', (select count(*) from public.master_products m where m.brand_id = b.id and m.is_active),
               'aliases', (select coalesce(jsonb_agg(jsonb_build_object('id', pa.id, 'alias', pa.alias) order by pa.alias), '[]'::jsonb)
                             from public.product_aliases pa where pa.brand_id = b.id)
             ) order by lower(b.name)), '[]'::jsonb)
        from public.brands b
    )
  );
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Growth and content
-- ---------------------------------------------------------------------------------------------
create or replace function public.admin_promotions()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_desk('growth');
  return jsonb_build_object(
    'banners', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', b.id, 'title', b.title, 'title_ur', b.title_ur, 'subtitle', b.subtitle, 'image_path', b.image_path,
               'link', b.link, 'placement', b.placement, 'area_ids', to_jsonb(coalesce(b.area_ids, '{}'::uuid[])),
               'segments', to_jsonb(coalesce(b.segments, '{}'::public.shop_tier[])),
               'starts_at', b.starts_at, 'ends_at', b.ends_at, 'is_active', b.is_active, 'sort_order', b.sort_order,
               'state', case when not b.is_active then 'off' when b.starts_at > now() then 'later'
                             when b.ends_at <= now() then 'ended' else 'on' end
             ) order by b.placement, b.sort_order, b.created_at desc), '[]'::jsonb)
        from public.banners b where b.owner_type = 'platform'
    ),
    'featured', (
      select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'photo_path', s.photo_path, 'area', a.name) order by s.name), '[]'::jsonb)
        from public.shop_overrides o join public.shops s on s.id = o.shop_id left join public.service_areas a on a.id = s.area_id
       where o.is_featured
    ),
    'schemes', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', x.id, 'name', x.name, 'name_ur', x.name_ur, 'description', x.description, 'kind', x.kind,
               'org', g.name, 'org_id', g.id, 'is_active', x.is_active, 'starts_at', x.starts_at, 'ends_at', x.ends_at,
               'state', case when not x.is_active then 'off' when x.starts_at > now() then 'later'
                             when x.ends_at <= now() then 'ended' else 'on' end
             ) order by x.is_active desc, x.created_at desc), '[]'::jsonb)
        from public.schemes x join public.organizations g on g.id = x.org_id
    ),
    -- To choose from: which dukan a coupon is for, which one is shown first.
    'dukans', (
      select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'slug', s.slug, 'area', a.name) order by s.name), '[]'::jsonb)
        from public.shops s left join public.service_areas a on a.id = s.area_id
       where s.status = 'approved'
    ),
    'orgs', (
      select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name) order by g.name), '[]'::jsonb)
        from public.organizations g where g.status = 'approved'
    )
  );
end;
$$;

-- What was sent before, and how many have opened it. The index finds one message's notifications.
create index notifications_broadcast_idx on public.notifications ((data ->> 'broadcast_id'))
  where data ? 'broadcast_id';

create or replace function public.admin_broadcasts()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_desk('growth');
  return (
    select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]'::jsonb)
      from (
        select b.id, b.audience, b.title, b.body, b.link, b.sent_count, b.push_count, b.created_at,
               coalesce(nullif(p.full_name, ''), p.phone::text) as to_name,
               private.actor_name(b.created_by) as by_name,
               (select count(*) from public.notifications n
                 where n.data ? 'broadcast_id' and n.data ->> 'broadcast_id' = b.id::text
                   and n.read_at is not null) as opened
          from public.broadcasts b
          left join public.profiles p on p.id = b.to_user_id
         order by b.created_at desc
         limit 50
      ) x
  );
end;
$$;

create or replace function public.admin_reviews(
  p_query text default null,
  p_view text default 'all',
  p_shop_id uuid default null,
  p_limit integer default 40,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_like text := private.like_text(p_query);
begin
  perform private.require_desk('growth', 'support', 'people');
  return (
    with base as (
      select r.id, r.rating, r.comment, r.is_published, r.response, r.responded_at, r.created_at,
             r.shop_id, r.org_id, coalesce(s.name, g.name) as target, r.customer_order_id,
             coalesce(nullif(p.full_name, ''), rs.name) as reviewer
        from public.reviews r
        left join public.shops s on s.id = r.shop_id
        left join public.organizations g on g.id = r.org_id
        left join public.profiles p on p.id = r.reviewer_id
        left join public.shops rs on rs.id = r.reviewer_shop_id
       where (p_shop_id is null or r.shop_id = p_shop_id)
         and (v_like is null or r.comment ilike v_like or s.name ilike v_like or g.name ilike v_like or p.full_name ilike v_like)
    ),
    seen as (
      select * from base b
       where case coalesce(p_view, 'all')
               when 'low' then b.rating <= 2 when 'words' then b.comment is not null
               when 'hidden' then not b.is_published else true end
    ),
    page as (
      select seen.*, row_number() over (order by created_at desc, id) as n from seen
       order by n limit least(greatest(coalesce(p_limit, 40), 1), 500) offset greatest(coalesce(p_offset, 0), 0)
    )
    select jsonb_build_object(
      'counts', (
        select jsonb_build_object('all', count(*), 'low', count(*) filter (where rating <= 2),
                                  'words', count(*) filter (where comment is not null), 'hidden', count(*) filter (where not is_published)) from base
      ),
      'average', (select round(avg(rating), 1) from base where is_published),
      'total', (select count(*) from seen),
      'rows', coalesce((select jsonb_agg(to_jsonb(page) - 'n' order by page.n) from page), '[]'::jsonb)
    )
  );
end;
$$;

create or replace function public.admin_content()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_desk('control');
  return jsonb_build_object(
    'pages', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', p.id, 'slug', p.slug, 'locale', p.locale, 'title', p.title, 'body_md', p.body_md,
               'version', p.version, 'is_published', p.is_published, 'updated_at', p.updated_at
             ) order by p.slug, p.locale), '[]'::jsonb)
        from public.content_pages p
    ),
    'texts', (
      select coalesce(jsonb_agg(jsonb_build_object('locale', t.locale, 'key', t.key, 'value', t.value, 'updated_at', t.updated_at)
                                order by t.updated_at desc), '[]'::jsonb)
        from public.app_texts t where t.value is not null
    )
  );
end;
$$;

create or replace function public.admin_schedule_list()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_desk('people', 'delivery', 'catalog', 'growth', 'control', 'money', 'team');
  return (
    select coalesce(jsonb_agg(to_jsonb(x) order by x.status = 'waiting' desc, x.sort_at), '[]'::jsonb)
      from (
        select s.id, s.kind, s.target, s.patch, s.preview, s.run_at, s.status::text as status, s.ran_at, s.error,
               private.actor_name(s.created_by) as by_name,
               s.created_by = (select auth.uid()) or private.is_admin() as can_cancel,
               case when s.status = 'waiting' then extract(epoch from s.run_at) else -extract(epoch from s.updated_at) end as sort_at
          from public.platform_schedule s
         where s.status = 'waiting' or s.updated_at > now() - interval '30 days'
         limit 200
      ) x
  );
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- People who asked for their account to be deleted
-- ---------------------------------------------------------------------------------------------
create or replace function public.admin_deletions()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_desk('people');
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', r.id, 'user_id', r.user_id,
             'phone', case when r.status <> 'completed' then coalesce(p.phone, r.phone) end,
             'full_name', case when r.status <> 'completed' then coalesce(nullif(p.full_name, ''), r.full_name) end,
             'reason', r.reason, 'status', r.status, 'created_at', r.created_at, 'handled_at', r.handled_at,
             'handled_by', private.actor_name(r.handled_by), 'notes', r.resolution_notes,
             -- What has to be settled before the account can go.
             'open_orders', (select count(*) from public.customer_orders co where co.customer_id = r.user_id and co.deleted_at is null
                              and co.status in ('placed', 'accepted', 'packed', 'out_for_delivery')),
             'owns', (select coalesce(jsonb_agg(s.name order by s.name), '[]'::jsonb) from public.shops s where s.owner_id = r.user_id and s.status <> 'rejected'),
             'on_team', exists (select 1 from public.user_roles ur where ur.user_id = r.user_id and ur.revoked_at is null)
           ) order by r.status in ('requested', 'in_review') desc, r.created_at desc), '[]'::jsonb)
      from public.data_deletion_requests r left join public.profiles p on p.id = r.user_id
  );
end;
$$;

-- Until now an account could not really be removed: its rows have to let go of it (created_by
-- becomes empty), but the append-only log refused that and every other table quietly put it back.
create or replace function private.person_exists(p_id uuid)
returns boolean
language sql
volatile
security definer
set search_path = ''
as $$
  select exists (select 1 from public.profiles p where p.id = p_id)
$$;
revoke all on function private.person_exists(uuid) from public;
grant execute on function private.person_exists(uuid) to anon, authenticated, service_role;

create or replace function private.set_row_metadata()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null then
      new.created_by := auth.uid();
      new.created_at := now();
      new.updated_at := now();
    end if;
  else
    new.created_at := old.created_at;
    -- Nobody rewrites who made a row. Only a closed account lets go of it.
    if new.created_by is distinct from old.created_by
      and not (new.created_by is null and not private.person_exists(old.created_by)) then
      new.created_by := old.created_by;
    end if;
    new.updated_at := now();
  end if;
  return new;
end;
$$;

create or replace function private.prevent_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- A closed account: the line stays, without pointing at someone who is gone.
  if old.created_by is not null and new.created_by is null
    and to_jsonb(new) - 'created_by' = to_jsonb(old) - 'created_by'
    and not private.person_exists(old.created_by) then
    return new;
  end if;
  -- Their own name leaves the log just before that (admin_decide_deletion sets this).
  if tg_table_name = 'audit_logs' then
    if old.entity_id::text = nullif(current_setting('tezdukan.forget_person', true), '') then
      return new;
    end if;
  end if;
  raise exception 'append_only' using errcode = '55000', detail = format('%s rows cannot be changed.', tg_table_name);
end;
$$;

-- `completed` takes the name off everything that has to stay (orders are kept for the books, as
-- the data deletion page promises). The account itself is then removed by the app's server with
-- the auth admin API; until that has happened the request still points at the person.
create or replace function public.admin_decide_deletion(p_id uuid, p_status text, p_notes text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_row public.data_deletion_requests%rowtype;
  v_notes text := nullif(btrim(coalesce(p_notes, '')), '');
begin
  perform private.require_desk('people');
  if coalesce(p_status, '') not in ('in_review', 'completed', 'rejected') then
    raise exception 'invalid_status' using errcode = '22023';
  end if;
  select * into v_row from public.data_deletion_requests where id = p_id for update;
  if v_row.id is null then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if v_row.status not in ('requested', 'in_review') then
    raise exception 'already_decided' using errcode = '55000';
  end if;
  if p_status = 'rejected' and char_length(coalesce(v_notes, '')) < 3 then
    raise exception 'reason_required' using errcode = '22023';
  end if;
  if p_status = 'completed' then
    if exists (select 1 from public.user_roles ur where ur.user_id = v_row.user_id and ur.revoked_at is null) then
      raise exception 'on_the_team' using errcode = '55000';
    end if;
    if exists (
      select 1 from public.customer_orders co where co.customer_id = v_row.user_id and co.deleted_at is null
         and co.status in ('placed', 'accepted', 'packed', 'out_for_delivery')
    ) then
      raise exception 'open_orders' using errcode = '55000';
    end if;
    if exists (select 1 from public.shops s where s.owner_id = v_row.user_id and s.status in ('approved', 'pending')) then
      raise exception 'owns_dukan' using errcode = '55000';
    end if;
  end if;
  if p_status = 'completed' then
    update public.customer_orders
       set customer_name = null, customer_phone = null, delivery_address = null, notes = null
     where customer_id = v_row.user_id;
    update public.message_outbox
       set to_phone = null, body = null, payload = '{}'::jsonb
     where to_user_id = v_row.user_id or to_phone = (select p.phone from public.profiles p where p.id = v_row.user_id);
    perform set_config('tezdukan.forget_person', v_row.user_id::text, true);
    update public.audit_logs
       set before = null, after = null, metadata = metadata - 'name' - 'undo'
     where entity_id = v_row.user_id;
    perform set_config('tezdukan.forget_person', '', true);
  end if;
  update public.data_deletion_requests
     set status = p_status::public.deletion_request_status, handled_by = auth.uid(), handled_at = now(), resolution_notes = v_notes,
         -- The row has to point at a person or a number; once the person is gone this one says "nobody".
         full_name = case when p_status = 'completed' then null else full_name end,
         reason = case when p_status = 'completed' then null else reason end,
         phone = case when p_status = 'completed' then '+920000000000' else phone end
   where id = p_id;
  perform private.audit(
    'deletion.' || p_status, 'person', v_row.user_id, null, null,
    jsonb_build_object('status', v_row.status), jsonb_strip_nulls(jsonb_build_object('status', p_status, 'notes', v_notes)),
    jsonb_strip_nulls(jsonb_build_object(
      'desk', 'people',
      'name', case when p_status <> 'completed' then coalesce(nullif(v_row.full_name, ''), v_row.phone::text) end
    ))
  );
  return jsonb_build_object('id', p_id, 'user_id', v_row.user_id, 'status', p_status);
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
    'public.admin_shop_list(text, text, uuid, text, integer, integer)', 'public.admin_shop(uuid)',
    'public.admin_shop_products(uuid, text, text, integer, integer)',
    'public.admin_shelf_gaps(uuid, text, uuid, integer, integer)', 'public.admin_fill_shelf(uuid, jsonb)',
    'public.admin_org_list(text, text, integer, integer)', 'public.admin_org(uuid)',
    'public.admin_org_products(uuid, text, text, integer, integer)',
    'public.admin_people(text, text, integer, integer)', 'public.admin_person(uuid)',
    'public.admin_order_list(text, text, text, uuid, uuid, uuid, integer, integer)', 'public.admin_order(text, uuid)',
    'public.admin_areas()', 'public.admin_products(text, text, uuid, uuid, integer, integer)',
    'public.admin_product(uuid)', 'public.admin_shelves()', 'public.admin_promotions()', 'public.admin_broadcasts()',
    'public.admin_reviews(text, text, uuid, integer, integer)', 'public.admin_content()',
    'public.admin_schedule_list()', 'public.admin_deletions()', 'public.admin_decide_deletion(uuid, text, text)'
  ] loop
    execute format('revoke all on function %s from public, anon', v_fn);
    execute format('grant execute on function %s to authenticated, service_role', v_fn);
  end loop;
end;
$$;
revoke all on function private.order_stage(text, text, timestamptz) from public, anon, authenticated;
