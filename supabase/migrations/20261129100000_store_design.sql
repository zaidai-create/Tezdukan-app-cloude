-- Store design, the way Shopify lets a shop dress its storefront: a theme colour, an announcement
-- strip, a photo gallery and the products the dukan wants to show first ("Our picks"). The
-- banner, logo, tagline and about text already exist. Distributors get the same for the page
-- dukandars see: a theme colour, a banner, a logo and an about line.

create type public.brand_theme as enum ('green', 'amber', 'ocean', 'brick', 'teal', 'plum');

alter table public.storefront_settings
  add column theme public.brand_theme not null default 'green';
alter table public.organizations
  add column theme public.brand_theme not null default 'ocean';

-- What the store editor shows: the design and the products with a photo, picks first.
create or replace function public.shop_design(p_shop_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_user();
  if not private.has_shop_permission(p_shop_id, 'storefront') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return (
    select jsonb_build_object(
      'theme', coalesce(ss.theme, 'green'),
      'announcement', ss.announcement,
      'gallery_paths', to_jsonb(coalesce(ss.gallery_paths, '{}')),
      'products', coalesce((
        select jsonb_agg(jsonb_build_object('id', it.id, 'name', it.name, 'image_path', it.image_path,
                                            'price_paisa', it.selling_price_paisa, 'featured', it.is_favourite)
                         order by it.is_favourite desc, it.name)
          from (
            select * from private.storefront_items v
             where v.shop_id = p_shop_id and v.image_path is not null
             order by v.is_favourite desc, v.name
             limit 300
          ) it
      ), '[]'::jsonb)
    )
      from public.shops s
      left join public.storefront_settings ss on ss.shop_id = s.id
     where s.id = p_shop_id
  );
end;
$$;
revoke all on function public.shop_design(uuid) from public, anon;
grant execute on function public.shop_design(uuid) to authenticated;

-- Save the design in one go. Gallery photos must be the dukan's own uploads; at most 8 photos
-- and 8 picks.
create or replace function public.update_shop_design(
  p_shop_id uuid,
  p_theme public.brand_theme,
  p_announcement text,
  p_gallery_paths text[],
  p_featured uuid[]
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_gallery text[] := coalesce(p_gallery_paths, '{}');
  v_featured uuid[] := coalesce(p_featured, '{}');
begin
  if not private.has_shop_permission(p_shop_id, 'storefront') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if cardinality(v_gallery) > 8 or cardinality(v_featured) > 8 then
    raise exception 'too_many' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(v_gallery) g where g not like 'shop/' || p_shop_id::text || '/%') then
    raise exception 'invalid_photo' using errcode = '22023';
  end if;
  if not public.check_rate_limit('shop-design:' || v_uid::text, 60, 3600) then
    raise exception 'rate_limited' using errcode = '54000';
  end if;
  insert into public.storefront_settings (shop_id, theme, announcement, gallery_paths)
  values (p_shop_id, p_theme, nullif(left(btrim(coalesce(p_announcement, '')), 280), ''), v_gallery)
  on conflict (shop_id) do update
    set theme = excluded.theme, announcement = excluded.announcement, gallery_paths = excluded.gallery_paths;
  update public.shop_inventory i
     set is_favourite = (i.id = any (v_featured))
   where i.shop_id = p_shop_id and (i.is_favourite or i.id = any (v_featured));
end;
$$;
revoke all on function public.update_shop_design(uuid, public.brand_theme, text, text[], uuid[]) from public, anon;
grant execute on function public.update_shop_design(uuid, public.brand_theme, text, text[], uuid[]) to authenticated;

-- What shoppers see of the design on the dukan's page.
create or replace function public.storefront_shop_design(p_slug text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
           'theme', coalesce(ss.theme, 'green'),
           'announcement', ss.announcement,
           'gallery_paths', to_jsonb(coalesce(ss.gallery_paths, '{}'))
         )
    from public.shops s
    left join public.storefront_settings ss on ss.shop_id = s.id
   where s.slug = p_slug and s.status = 'approved'
$$;
revoke all on function public.storefront_shop_design(text) from public, anon;
grant execute on function public.storefront_shop_design(text) to authenticated;

-- A distributor's brand, as dukandars see it; can_edit for its own team.
create or replace function public.org_brand(p_org_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_user();
  return (
    select jsonb_build_object(
      'id', o.id, 'name', o.name, 'theme', o.theme, 'description', o.description,
      'logo_path', o.logo_path, 'cover_path', o.cover_path,
      'can_edit', private.has_org_permission(o.id, 'settings.manage')
    )
      from public.organizations o
     where o.id = p_org_id and o.status = 'approved'
  );
end;
$$;
revoke all on function public.org_brand(uuid) from public, anon;
grant execute on function public.org_brand(uuid) to authenticated;

create or replace function public.update_org_brand(
  p_org_id uuid,
  p_theme public.brand_theme,
  p_description text,
  p_logo_path text default null,
  p_cover_path text default null
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
begin
  if not private.has_org_permission(p_org_id, 'settings.manage') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if (p_logo_path is not null and p_logo_path not like 'org/' || p_org_id::text || '/%')
     or (p_cover_path is not null and p_cover_path not like 'org/' || p_org_id::text || '/%') then
    raise exception 'invalid_photo' using errcode = '22023';
  end if;
  if not public.check_rate_limit('org-brand:' || v_uid::text, 60, 3600) then
    raise exception 'rate_limited' using errcode = '54000';
  end if;
  update public.organizations
     set theme = p_theme,
         description = nullif(left(btrim(coalesce(p_description, '')), 500), ''),
         logo_path = coalesce(p_logo_path, logo_path),
         cover_path = coalesce(p_cover_path, cover_path)
   where id = p_org_id;
end;
$$;
revoke all on function public.update_org_brand(uuid, public.brand_theme, text, text, text) from public, anon;
grant execute on function public.update_org_brand(uuid, public.brand_theme, text, text, text) to authenticated;
