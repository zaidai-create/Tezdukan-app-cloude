-- The control panel, part 2: one way to change anything, on record and with an undo.
--
-- 1. admin_save_setting(): a group of platform settings, checked field by field.
-- 2. admin_save(): brands, categories, products, areas, banners, dukans, distributors, people,
--    pages, reviews, plans and more. One list says which columns may change and which desk may
--    change them; everything goes through it, so everything is checked and logged the same way.
-- 3. Blocking people, the app's words, the team and its desks, orders moved by the team.
-- 4. run_change(): the one door for a change that is not made by hand right now. admin_undo(),
--    the schedule and the assistant's proposals all go through it, with the permissions of the
--    person behind them.
-- 5. What the panel reads on every screen: activity, menu badges, search across everything.

-- ---------------------------------------------------------------------------------------------
-- The record of changes
-- ---------------------------------------------------------------------------------------------
create index if not exists audit_logs_desk_idx on public.audit_logs ((metadata ->> 'desk'), created_at desc)
  where metadata ? 'desk';
create index if not exists audit_logs_undo_of_idx on public.audit_logs ((metadata ->> 'undo_of'))
  where metadata ? 'undo_of';
create index if not exists audit_logs_run_idx on public.audit_logs ((metadata ->> 'run'))
  where metadata ? 'run';

-- Log lines written before desks existed, and functions that do not name one.
create or replace function private.audit_desk(p_action text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_action ~ '^(shop|organization)\.(approved|rejected|suspended|reactivated|reinstated|delivery_area)$' then 'people'
    when p_action = 'broadcast.sent' then 'growth'
  end
$$;

-- tezdukan.audit_meta carries what the whole transaction is about (an undo, a scheduled change,
-- something the assistant proposed), so every line it writes says so.
create or replace function private.audit(
  p_action text,
  p_entity_type text,
  p_entity_id uuid,
  p_org_id uuid default null,
  p_shop_id uuid default null,
  p_before jsonb default null,
  p_after jsonb default null,
  p_metadata jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_meta jsonb := coalesce(p_metadata, '{}'::jsonb)
    || coalesce(nullif(current_setting('tezdukan.audit_meta', true), '')::jsonb, '{}'::jsonb);
  v_id uuid;
begin
  if not v_meta ? 'desk' and private.audit_desk(p_action) is not null then
    v_meta := v_meta || jsonb_build_object('desk', private.audit_desk(p_action));
  end if;
  if not v_meta ? 'undo' and p_action in ('shop.suspended', 'organization.suspended') then
    v_meta := v_meta || jsonb_build_object('undo', 'status');
  end if;
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, org_id, shop_id, before, after, metadata)
  values (auth.uid(), p_action, p_entity_type, p_entity_id, p_org_id, p_shop_id, p_before, p_after, v_meta)
  returning id into v_id;
  -- admin_change() hands this to the panel, for the Undo beside "Saved".
  if v_meta ? 'undo' then
    perform set_config('tezdukan.last_undo', v_id::text, true);
  end if;
end;
$$;

-- save_entity() writes its own log line, with an undo. The generic trigger on the same tables
-- stays quiet for it, so a change is recorded once.
create or replace function private.tg_audit_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_before jsonb;
  v_after jsonb;
  v_row jsonb;
begin
  if coalesce(current_setting('tezdukan.logged', true), '') = 'on' then
    return null;
  end if;
  if tg_op <> 'INSERT' then
    v_before := to_jsonb(old) - 'secret' - 'key_hash' - 'updated_at' - 'search_text';
  end if;
  if tg_op <> 'DELETE' then
    v_after := to_jsonb(new) - 'secret' - 'key_hash' - 'updated_at' - 'search_text';
  end if;
  if tg_op = 'UPDATE' and v_before = v_after then
    return null;
  end if;
  v_row := coalesce(v_after, v_before);
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, org_id, shop_id, before, after)
  values (
    auth.uid(),
    tg_table_name || '.' || lower(tg_op),
    tg_table_name,
    private.try_uuid(v_row ->> 'id'),
    private.try_uuid(v_row ->> 'org_id'),
    private.try_uuid(v_row ->> 'shop_id'),
    v_before,
    v_after
  );
  return null;
end;
$$;

create trigger audit_change after insert or update or delete on public.product_aliases
  for each row execute function private.tg_audit_change();
-- Extra photos of a master product; a distributor's own ones are their business.
create trigger audit_change after delete on public.product_images
  for each row when (old.master_product_id is not null) execute function private.tg_audit_change();

-- ---------------------------------------------------------------------------------------------
-- 1. Settings
-- ---------------------------------------------------------------------------------------------
create or replace function private.save_setting(p_key text, p_patch jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_before jsonb;
  v_after jsonb;
  v_bad text;
begin
  if private.setting_spec(p_key) is null then
    raise exception 'unknown_setting' using errcode = '22023', detail = coalesce(p_key, '');
  end if;
  perform private.require_desk(private.setting_desk(p_key));
  if jsonb_typeof(p_patch) is distinct from 'object' then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  select k into v_bad from jsonb_object_keys(p_patch) k where not private.setting_spec(p_key) ? k limit 1;
  if v_bad is not null then
    raise exception 'unknown_field' using errcode = '22023', detail = v_bad;
  end if;

  select s.id into v_id from public.platform_settings s where s.key = p_key for update;
  v_before := private.setting(p_key);
  v_after := private.clean_setting(p_key, v_before || p_patch);
  if private.changed_keys(v_before, v_after) = '{}'::jsonb then
    return v_after;
  end if;
  insert into public.platform_settings as s (key, value) values (p_key, v_after)
  on conflict (key) do update set value = excluded.value
  returning s.id into v_id;

  perform private.audit(
    'setting.saved', 'setting', v_id, null, null,
    private.changed_keys(v_after, v_before), private.changed_keys(v_before, v_after),
    jsonb_build_object('desk', private.setting_desk(p_key), 'undo', 'setting', 'key', p_key)
  );
  if p_key = 'delivery' then
    perform private.sync_delivery_terms();
  end if;
  return v_after;
end;
$$;

create or replace function public.admin_save_setting(p_key text, p_patch jsonb)
returns jsonb
language sql
volatile
security definer
set search_path = ''
as $$
  select private.save_setting(p_key, p_patch)
$$;

-- Every group the caller may see, with its rules and when it last changed.
create or replace function public.admin_settings()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_desk('control', 'delivery', 'money', 'growth', 'support');
  return (
    select jsonb_object_agg(d.key, jsonb_build_object(
             'value', private.setting(d.key), 'spec', private.setting_spec(d.key),
             'can_edit', private.has_desk(private.setting_desk(d.key)), 'updated_at', s.updated_at
           ))
      from jsonb_object_keys(private.platform_defaults()) as d(key)
      left join public.platform_settings s on s.key = d.key and s.value <> '{}'::jsonb
     where d.key <> 'money' or private.has_desk('money')
  );
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 2. Everything else that can be edited
-- ---------------------------------------------------------------------------------------------
create or replace function private.unique_slug(p_table text, p_name text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_base text;
  v_slug text;
  v_taken boolean;
  v_try integer := 1;
begin
  if p_table not in ('shops', 'organizations', 'brands', 'categories', 'service_areas') then
    raise exception 'invalid_table' using errcode = '22023';
  end if;
  v_base := rtrim(left(private.slugify(coalesce(p_name, '')), 48), '-');
  v_slug := v_base;
  loop
    execute format('select exists (select 1 from public.%I where slug = $1)', p_table) into v_taken using v_slug;
    exit when not v_taken;
    v_try := v_try + 1;
    if v_try <= 20 then
      v_slug := v_base || '-' || v_try;
    else
      v_slug := v_base || '-' || substr(md5(gen_random_uuid()::text), 1, 6);
    end if;
  end loop;
  return v_slug;
end;
$$;

-- The one list: table, desk, the columns that may change, and what a new row needs. `key` is
-- the column the id refers to (settings of a dukan are found by the dukan).
create or replace function private.admin_entity(p_entity text)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case p_entity
    when 'brand' then '{"table":"brands","desk":"catalog","create":true,"need":["name"],
      "cols":["name","name_ur","manufacturer","logo_path","is_active","sort_order"]}'::jsonb
    when 'category' then '{"table":"categories","desk":"catalog","create":true,"need":["name"],
      "cols":["parent_id","name","name_ur","image_path","tint","sort_order","is_active"]}'::jsonb
    when 'product' then '{"table":"master_products","desk":"catalog","create":true,"need":["name","category_id"],
      "cols":["name","name_ur","brand_id","category_id","barcode","sku","pack_size_label","net_quantity","net_unit",
              "units_per_carton","mrp_paisa","description","image_path","is_active"]}'::jsonb
    when 'alias' then '{"table":"product_aliases","desk":"catalog","create":true,"need":["alias"],
      "cols":["master_product_id","brand_id","category_id","alias","language","kind"]}'::jsonb
    when 'photo' then '{"table":"product_images","desk":"catalog","create":true,"need":["master_product_id","path"],
      "cols":["master_product_id","path","sort_order"]}'::jsonb
    when 'area' then '{"table":"service_areas","desk":"delivery","create":true,"need":["name"],
      "cols":["parent_id","name","name_ur","center_lat","center_lng","radius_m","is_active","sort_order",
              "delivery_fee_paisa","free_delivery_above_paisa","min_order_paisa","eta_minutes",
              "delivery_paused","pause_reason"]}'::jsonb
    when 'banner' then '{"table":"banners","desk":"growth","create":true,"need":["title","image_path"],
      "cols":["title","title_ur","subtitle","image_path","link","placement","area_ids","segments",
              "starts_at","ends_at","is_active","sort_order"]}'::jsonb
    when 'coupon' then '{"table":"coupons","desk":"growth","create":true,"need":["code","title","kind"],
      "cols":["code","title","title_ur","kind","percent","amount_paisa","max_discount_paisa","min_order_paisa",
              "total_limit","per_person_limit","first_order_only","shop_ids","area_ids","paid_by","is_listed",
              "is_active","starts_at","ends_at"]}'::jsonb
    when 'scheme' then '{"table":"schemes","desk":"growth","cols":["is_active","ends_at"]}'::jsonb
    when 'review' then '{"table":"reviews","desk":"growth","cols":["is_published"]}'::jsonb
    when 'shop' then '{"table":"shops","desk":"people","create":true,
      "need":["name","phone","address_line","area_id","lat","lng"],
      "cols":["name","kind","phone","whatsapp","address_line","area_id","lat","lng","description","tier",
              "photo_path","cover_path","ntn","strn"]}'::jsonb
    when 'storefront' then '{"table":"storefront_settings","key":"shop_id","desk":"people",
      "cols":["is_live","tagline","announcement","theme","gallery_paths","delivery_radius_m","serves_all_city",
              "accept_orders_when_closed","timings"]}'::jsonb
    when 'terms' then '{"table":"shop_overrides","key":"shop_id","desk":"people",
      "cols":["delivery_fee_paisa","free_delivery_above_paisa","min_order_paisa","eta_minutes",
              "commission_bps","is_featured","note"]}'::jsonb
    -- The same row, for the desk that decides what is shown first.
    when 'featured' then '{"table":"shop_overrides","key":"shop_id","desk":"growth","cols":["is_featured"]}'::jsonb
    when 'shop_product' then '{"table":"shop_inventory","desk":"people",
      "cols":["name","name_ur","selling_price_paisa","mrp_paisa","is_visible_online","is_active","image_path",
              "category_id","brand_id","pack_size_label","qty_on_hand"]}'::jsonb
    when 'org' then '{"table":"organizations","desk":"people","create":true,
      "need":["name","phone","address_line","area_id","lat","lng"],
      "cols":["name","legal_name","description","phone","email","address_line","area_id","lat","lng",
              "min_order_paisa","delivery_fee_paisa","free_delivery_above_paisa","served_area_ids",
              "logo_path","cover_path","ntn","strn","theme"]}'::jsonb
    when 'org_product' then '{"table":"distributor_products","desk":"people",
      "cols":["name","name_ur","trade_price_paisa","mrp_paisa","is_active","image_path","category_id","brand_id",
              "pack_size_label","description"]}'::jsonb
    when 'person' then '{"table":"profiles","desk":"people","cols":["full_name","locale"]}'::jsonb
    when 'page' then '{"table":"content_pages","desk":"control","create":true,"need":["slug","locale","title","body_md"],
      "cols":["slug","locale","title","body_md","is_published"]}'::jsonb
    when 'plan' then '{"table":"plans","desk":"money",
      "cols":["name","name_ur","description","price_paisa","trial_days","is_active","sort_order"]}'::jsonb
  end
$$;

create or replace function private.save_entity(p_entity text, p_id uuid, p_patch jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_def jsonb := private.admin_entity(p_entity);
  v_table text := v_def ->> 'table';
  v_key text := coalesce(v_def ->> 'key', 'id');
  v_patch jsonb;
  v_before jsonb;
  v_after jsonb;
  v_from jsonb;
  v_to jsonb;
  v_cols text;
  v_picked text;
  v_bad text;
  v_id uuid;
  v_shop uuid;
  v_org uuid;
  v_name text;
  v_created boolean := p_id is null;
  v_owner uuid;
  v_column text;
  v_constraint text;
begin
  if v_def is null then
    raise exception 'unknown_entity' using errcode = '22023', detail = coalesce(p_entity, '');
  end if;
  perform private.require_desk(v_def ->> 'desk');
  if jsonb_typeof(p_patch) is distinct from 'object' or p_patch = '{}'::jsonb then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  select k into v_bad from jsonb_object_keys(p_patch) k where not (v_def -> 'cols') ? k limit 1;
  if v_bad is not null then
    raise exception 'unknown_field' using errcode = '22023', detail = v_bad;
  end if;

  -- Trim text; an empty box means "nothing here". Phones are stored in one shape.
  select jsonb_object_agg(e.key, case
           when jsonb_typeof(e.value) <> 'string' then e.value
           when btrim(e.value #>> '{}') = '' then 'null'::jsonb
           when e.key in ('phone', 'whatsapp') then coalesce(to_jsonb(private.normalize_phone(e.value #>> '{}')), '"?"'::jsonb)
           when e.key = 'code' then to_jsonb(upper(regexp_replace(e.value #>> '{}', '[^A-Za-z0-9]', '', 'g')))
           else to_jsonb(btrim(e.value #>> '{}'))
         end)
    into v_patch
    from jsonb_each(p_patch) e;
  select k into v_bad from unnest(array['phone', 'whatsapp']) k where v_patch ->> k = '?' limit 1;
  if v_bad is null and v_patch ->> 'link' is not null and not private.valid_link(v_patch ->> 'link') then
    v_bad := 'link';
  end if;
  if v_bad is null then
    select k into v_bad from unnest(array['image_path', 'logo_path', 'photo_path', 'cover_path', 'path']) k
     where v_patch ->> k is not null
       and (v_patch ->> k !~ '^[A-Za-z0-9][A-Za-z0-9/_-]*[.][A-Za-z0-9]+$' or char_length(v_patch ->> k) > 300) limit 1;
  end if;
  if v_bad is null and jsonb_typeof(v_patch -> 'gallery_paths') = 'array' and (
    jsonb_array_length(v_patch -> 'gallery_paths') > 8 or exists (
      select 1 from jsonb_array_elements_text(v_patch -> 'gallery_paths') g
       where g !~ '^[A-Za-z0-9][A-Za-z0-9/_-]*[.][A-Za-z0-9]+$' or char_length(g) > 300
    )
  ) then
    v_bad := 'gallery_paths';
  end if;
  if v_bad is null and jsonb_typeof(v_patch -> 'qty_on_hand') = 'number' and (v_patch ->> 'qty_on_hand')::numeric < 0 then
    v_bad := 'qty_on_hand';
  end if;
  if v_bad is not null then
    raise exception 'invalid_input' using errcode = '22023', detail = v_bad;
  end if;

  perform set_config('tezdukan.logged', 'on', true);
  begin
    if v_created then
      if not coalesce((v_def ->> 'create')::boolean, false) then
        raise exception 'not_found' using errcode = 'P0002';
      end if;
      select n.value into v_bad from jsonb_array_elements_text(v_def -> 'need') n where v_patch ->> n.value is null limit 1;
      if v_bad is not null then
        raise exception 'invalid_input' using errcode = '22023', detail = v_bad;
      end if;
      -- A dukan or distributor belongs to the account with its number. Without one it waits, and
      -- becomes theirs the moment they sign up (private.link_pending_memberships).
      if p_entity in ('shop', 'org') then
        v_owner := private.profile_id_by_phone(v_patch ->> 'phone');
        if private.is_blocked(v_owner) then
          raise exception 'person_blocked' using errcode = '55000';
        end if;
      end if;
      v_patch := jsonb_strip_nulls(v_patch) || case p_entity
        when 'shop' then jsonb_build_object(
          'slug', private.unique_slug('shops', v_patch ->> 'name'), 'status', 'approved', 'owner_id', v_owner,
          'submitted_at', now(), 'approved_at', now(), 'approved_by', auth.uid())
        when 'org' then jsonb_build_object(
          'slug', private.unique_slug('organizations', v_patch ->> 'name'), 'status', 'approved',
          'submitted_at', now(), 'approved_at', now(), 'approved_by', auth.uid())
        when 'brand' then jsonb_build_object('slug', private.unique_slug('brands', v_patch ->> 'name'))
        when 'category' then jsonb_build_object('slug', private.unique_slug('categories', v_patch ->> 'name'))
        when 'banner' then jsonb_build_object('owner_type', 'platform')
        when 'alias' then jsonb_build_object('target_type', case
          when v_patch ->> 'master_product_id' is not null then 'product'
          when v_patch ->> 'brand_id' is not null then 'brand'
          else 'category' end)
        when 'page' then jsonb_build_object('published_at', now())
        when 'area' then (
          select jsonb_build_object(
                   'slug', private.unique_slug('service_areas', v_patch ->> 'name'),
                   'kind', case when v_patch ->> 'parent_id' is null then 'city' else 'zone' end,
                   'city', coalesce(c.name, v_patch ->> 'name')
                 )
            from (select 1) one
            left join public.service_areas c on c.id = private.try_uuid(v_patch ->> 'parent_id')
        )
        else '{}'::jsonb
      end;
      select string_agg(format('%I', k), ', ' order by k), string_agg(format('r.%I', k), ', ' order by k)
        into v_cols, v_picked from jsonb_object_keys(v_patch) k;
      execute format(
        'insert into public.%1$I as t (%2$s) select %3$s from jsonb_populate_record(null::public.%1$I, $1) r returning to_jsonb(t)',
        v_table, v_cols, v_picked
      ) into v_after using v_patch;
    else
      if p_entity in ('terms', 'featured') then
        insert into public.shop_overrides (shop_id) values (p_id) on conflict (shop_id) do nothing;
      elsif p_entity = 'storefront' then
        insert into public.storefront_settings (shop_id) values (p_id) on conflict (shop_id) do nothing;
      end if;
      execute format('select to_jsonb(t) from public.%I t where t.%I = $1 for update', v_table, v_key)
        into v_before using p_id;
      if v_before is null then
        raise exception 'not_found' using errcode = 'P0002';
      end if;
      if p_entity = 'page' then
        v_patch := v_patch || jsonb_build_object('version', (v_before ->> 'version')::integer + 1, 'published_at', now());
      end if;
      select string_agg(format('%I', k), ', ' order by k), string_agg(format('r.%I', k), ', ' order by k)
        into v_cols, v_picked from jsonb_object_keys(v_patch) k;
      execute format(
        'update public.%1$I t set (%2$s) = (select %3$s from jsonb_populate_record(t, $2) r) where t.%4$I = $1 returning to_jsonb(t)',
        v_table, v_cols, v_picked, v_key
      ) into v_after using p_id, v_patch;
    end if;
  exception
    when unique_violation then
      raise exception 'already_exists' using errcode = '23505';
    when check_violation or not_null_violation or foreign_key_violation or invalid_text_representation
      or numeric_value_out_of_range or invalid_datetime_format or datetime_field_overflow then
      get stacked diagnostics v_column = column_name, v_constraint = constraint_name;
      raise exception 'invalid_input' using errcode = '22023',
        detail = coalesce(nullif(v_column, ''), nullif(v_constraint, ''), sqlerrm);
  end;
  perform set_config('tezdukan.logged', '', true);

  v_id := (v_after ->> v_key)::uuid;
  -- Only what the caller asked to change; version numbers and timestamps are not news.
  select coalesce(jsonb_object_agg(k, v_before -> k), '{}'::jsonb), coalesce(jsonb_object_agg(k, v_after -> k), '{}'::jsonb)
    into v_from, v_to
    from jsonb_object_keys(p_patch) k
   where v_created or (v_before -> k) is distinct from (v_after -> k);
  if v_to = '{}'::jsonb then
    return jsonb_build_object('id', v_id, 'changed', '{}'::jsonb);
  end if;

  v_shop := case when p_entity in ('shop', 'storefront', 'terms', 'featured') then v_id
                 when p_entity in ('shop_product', 'review') then private.try_uuid(v_after ->> 'shop_id') end;
  v_org := case when p_entity = 'org' then v_id
                when p_entity in ('scheme', 'org_product') then private.try_uuid(v_after ->> 'org_id') end;
  v_name := coalesce(
    v_after ->> 'name', v_after ->> 'title', v_after ->> 'full_name', v_after ->> 'alias',
    (select s.name from public.shops s where s.id = v_shop),
    (select m.name from public.master_products m where m.id = private.try_uuid(v_after ->> 'master_product_id'))
  );
  perform private.audit(
    p_entity || case when v_created then '.added' else '.saved' end, p_entity, v_id, v_org, v_shop,
    case when not v_created then v_from end, v_to,
    jsonb_strip_nulls(jsonb_build_object(
      'desk', v_def ->> 'desk', 'name', v_name,
      'undo', case when not v_created then 'entity' when (v_def -> 'cols') ?| array['is_active', 'is_published'] then 'added' end
    ))
  );

  -- What else follows from the change.
  if v_created and p_entity = 'shop' then
    insert into public.storefront_settings (shop_id) values (v_id);
    if v_owner is not null then
      insert into public.shop_staff (shop_id, user_id, role, status, phone, joined_at)
      values (v_id, v_owner, 'owner', 'active', v_after ->> 'phone', now());
      perform private.notify_shop(
        v_id, array['settings'], 'approval', 'Your dukan is on TezDukan', v_name,
        jsonb_build_object('event', 'shop.approved', 'shop_id', v_id), '/dukan'
      );
    end if;
  elsif v_created and p_entity = 'org' then
    insert into public.org_members (org_id, user_id, role, status, phone, joined_at)
    values (v_id, v_owner, 'owner', (case when v_owner is null then 'invited' else 'active' end)::public.member_status,
            v_after ->> 'phone', case when v_owner is not null then now() end);
    insert into public.warehouses (org_id, name, code, address_line, area_id, lat, lng, is_default)
    select g.id, 'Main warehouse', 'MAIN', g.address_line, g.area_id, g.lat, g.lng, true
      from public.organizations g where g.id = v_id;
    perform private.notify_org(
      v_id, array['settings.manage'], 'approval', 'Your company is on TezDukan', v_name,
      jsonb_build_object('event', 'organization.approved', 'org_id', v_id), '/distributor'
    );
  elsif p_entity = 'area' then
    perform private.sync_delivery_terms(array(
      select s.id from public.shops s
        join public.service_areas a on a.id = s.area_id
       where a.id = v_id or a.parent_id = v_id
    ));
    if not v_created and v_to ? 'delivery_paused' then
      perform private.notify_shop(
        s.id, array['settings', 'storefront', 'customer_orders'], 'delivery',
        case when (v_to ->> 'delivery_paused')::boolean then 'Delivery is paused in ' || v_name else 'Delivery is on again in ' || v_name end,
        v_after ->> 'pause_reason',
        jsonb_build_object(
          'event', case when (v_to ->> 'delivery_paused')::boolean then 'area.paused' else 'area.resumed' end,
          'area', v_name, 'area_ur', v_after ->> 'name_ur', 'reason', v_after ->> 'pause_reason'
        ),
        '/dukan/store'
      )
        from public.shops s
        join public.service_areas a on a.id = s.area_id
       where s.status = 'approved' and (a.id = v_id or a.parent_id = v_id);
    end if;
  elsif p_entity = 'terms' then
    perform private.sync_delivery_terms(array[v_id]);
  end if;
  if p_entity = 'terms' and v_to ?| array['delivery_fee_paisa', 'free_delivery_above_paisa', 'min_order_paisa', 'eta_minutes', 'commission_bps'] then
    perform private.notify_shop(
      v_id, array['settings', 'storefront'], 'system', 'TezDukan changed your terms', v_name,
      jsonb_build_object('event', 'shop.terms_changed', 'shop_id', v_id), '/dukan/store'
    );
  elsif p_entity = 'shop_product' then
    if v_to ? 'qty_on_hand' then
      insert into public.shop_stock_movements (shop_id, inventory_id, movement_type, qty, balance_after, unit_cost_paisa, reason)
      values (v_shop, v_id, 'count', (v_to ->> 'qty_on_hand')::numeric - (v_from ->> 'qty_on_hand')::numeric,
              (v_to ->> 'qty_on_hand')::numeric, coalesce((v_after ->> 'cost_price_paisa')::bigint, 0), 'counted by TezDukan');
    end if;
    perform private.notify_shop(
      v_shop, array['settings', 'storefront'], 'stock', 'TezDukan updated ' || v_name, null,
      jsonb_build_object('event', 'shop.product_changed', 'inventory_id', v_id, 'product', v_name), '/dukan/products'
    );
  end if;
  if p_entity in ('area', 'banner', 'shop', 'storefront', 'terms', 'featured', 'category', 'brand', 'scheme') then
    perform private.pulse();
  end if;

  return jsonb_build_object('id', v_id, 'changed', v_to);
end;
$$;

create or replace function public.admin_save(p_entity text, p_id uuid, p_patch jsonb)
returns jsonb
language sql
volatile
security definer
set search_path = ''
as $$
  select private.save_entity(p_entity, p_id, p_patch)
$$;

-- ---------------------------------------------------------------------------------------------
-- 3a. Blocking a person
-- ---------------------------------------------------------------------------------------------
create or replace function private.set_block(p_user_id uuid, p_blocked boolean, p_reason text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_person public.profiles%rowtype;
  v_open public.account_blocks%rowtype;
begin
  perform private.require_desk('people');
  select * into v_person from public.profiles where id = p_user_id and deleted_at is null;
  if v_person.id is null then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  -- Someone on the team is taken off it first (by an owner), so nobody locks the panel's keeper out.
  if exists (select 1 from public.user_roles ur where ur.user_id = p_user_id and ur.revoked_at is null) then
    raise exception 'on_the_team' using errcode = '55000';
  end if;
  select * into v_open from public.account_blocks where user_id = p_user_id and ended_at is null for update;
  if p_blocked then
    if char_length(coalesce(v_reason, '')) < 3 then
      raise exception 'reason_required' using errcode = '22023';
    end if;
    if v_open.id is not null then
      return jsonb_build_object('id', p_user_id, 'blocked', true);
    end if;
    insert into public.account_blocks (user_id, reason) values (p_user_id, left(v_reason, 300));
  else
    if v_open.id is null then
      return jsonb_build_object('id', p_user_id, 'blocked', false);
    end if;
    update public.account_blocks set ended_at = now(), ended_by = auth.uid() where id = v_open.id;
  end if;
  perform private.audit(
    case when p_blocked then 'person.blocked' else 'person.unblocked' end, 'person', p_user_id, null, null,
    jsonb_build_object('blocked', not p_blocked, 'reason', v_open.reason),
    jsonb_build_object('blocked', p_blocked, 'reason', case when p_blocked then v_reason end),
    jsonb_build_object('desk', 'people', 'undo', 'block', 'name', coalesce(nullif(v_person.full_name, ''), v_person.phone::text))
  );
  return jsonb_build_object('id', p_user_id, 'blocked', p_blocked);
end;
$$;

create or replace function public.admin_set_block(p_user_id uuid, p_blocked boolean, p_reason text default null)
returns jsonb
language sql
volatile
security definer
set search_path = ''
as $$
  select private.set_block(p_user_id, coalesce(p_blocked, false), p_reason)
$$;

-- ---------------------------------------------------------------------------------------------
-- 3b. The app's words
-- ---------------------------------------------------------------------------------------------
create or replace function private.save_text(p_locale public.app_locale, p_key text, p_value text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_value text := nullif(btrim(coalesce(p_value, '')), '');
  v_before text;
  v_id uuid;
begin
  perform private.require_desk('control');
  select t.value into v_before from public.app_texts t where t.locale = p_locale and t.key = p_key for update;
  if v_before is not distinct from v_value then
    return jsonb_build_object('locale', p_locale, 'key', p_key, 'value', v_value);
  end if;
  insert into public.app_texts as t (locale, key, value) values (p_locale, p_key, v_value)
  on conflict (locale, key) do update set value = excluded.value
  returning t.id into v_id;
  perform private.audit(
    'text.saved', 'text', v_id, null, null,
    jsonb_build_object('value', v_before), jsonb_build_object('value', v_value),
    jsonb_build_object('desk', 'control', 'undo', 'text', 'locale', p_locale, 'key', p_key, 'name', p_key)
  );
  perform private.pulse();
  return jsonb_build_object('locale', p_locale, 'key', p_key, 'value', v_value);
exception
  when check_violation then
    raise exception 'invalid_input' using errcode = '22023', detail = p_key;
end;
$$;

create or replace function public.admin_set_text(p_locale public.app_locale, p_key text, p_value text)
returns jsonb
language sql
volatile
security definer
set search_path = ''
as $$
  select private.save_text(p_locale, p_key, p_value)
$$;

-- ---------------------------------------------------------------------------------------------
-- 3c. The team
-- ---------------------------------------------------------------------------------------------
create or replace function public.admin_team()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_desk('team');
  return (
    select coalesce(jsonb_agg(x order by x.is_owner desc, x.created_at), '[]'::jsonb)
      from (
        select ur.user_id as id, p.full_name, p.phone, p.last_seen_at, ur.created_at,
               ur.role = 'admin' as is_owner,
               to_jsonb(case when ur.role = 'admin' then private.all_desks() else coalesce(ur.desks, array['orders', 'support']) end) as desks,
               g.full_name as granted_by,
               ur.user_id = (select auth.uid()) as is_me,
               (select count(*)::integer from public.audit_logs l
                 where l.actor_id = ur.user_id and l.metadata ? 'desk' and l.created_at > now() - interval '30 days') as changes_30d
          from public.user_roles ur
          join public.profiles p on p.id = ur.user_id
          left join public.profiles g on g.id = ur.granted_by
         where ur.revoked_at is null
           and not (ur.role = 'support' and exists (
             select 1 from public.user_roles o where o.user_id = ur.user_id and o.role = 'admin' and o.revoked_at is null))
      ) x
  );
end;
$$;

-- p_role: `owner`, `staff` (with p_desks) or `none` (off the team).
create or replace function private.set_team(p_user_id uuid, p_role text, p_desks text[])
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_person public.profiles%rowtype;
  v_before jsonb;
  v_after jsonb;
  v_desks text[];
  v_keep public.platform_role := (case when p_role = 'owner' then 'admin' else 'support' end)::public.platform_role;
begin
  perform private.require_desk('team');
  if coalesce(p_role, '') not in ('owner', 'staff', 'none') then
    raise exception 'invalid_input' using errcode = '22023', detail = 'role';
  end if;
  select * into v_person from public.profiles where id = p_user_id and deleted_at is null;
  if v_person.id is null then
    raise exception 'person_not_found' using errcode = 'P0002';
  end if;
  -- An owner cannot demote or remove themselves, so the panel always keeps one.
  if v_person.id = auth.uid() then
    raise exception 'not_yourself' using errcode = '55000';
  end if;
  if p_role <> 'none' and private.is_blocked(v_person.id) then
    raise exception 'person_blocked' using errcode = '55000';
  end if;
  if p_role = 'staff' then
    select array_agg(d order by array_position(private.all_desks(), d)) into v_desks
      from unnest(private.all_desks()) d where d = any (coalesce(p_desks, '{}'));
    if v_desks is null then
      raise exception 'invalid_input' using errcode = '22023', detail = 'desks';
    end if;
  end if;

  select jsonb_build_object('role', case when ur.role = 'admin' then 'owner' else 'staff' end,
                            'desks', case when ur.role = 'support' then coalesce(ur.desks, array['orders', 'support']) end)
    into v_before
    from public.user_roles ur where ur.user_id = v_person.id and ur.revoked_at is null
   order by ur.role = 'admin' desc limit 1;
  v_before := coalesce(v_before, jsonb_build_object('role', 'none', 'desks', null));
  v_after := jsonb_build_object('role', p_role, 'desks', v_desks);
  if v_before = v_after then
    return v_after || jsonb_build_object('id', v_person.id);
  end if;

  perform set_config('tezdukan.logged', 'on', true);
  update public.user_roles set revoked_at = now()
   where user_id = v_person.id and revoked_at is null and (p_role = 'none' or role <> v_keep);
  if p_role = 'none' then
    update public.profiles set active_role = 'customer' where id = v_person.id and active_role = 'admin';
  else
    insert into public.user_roles (user_id, role, desks, granted_by)
    values (v_person.id, v_keep, v_desks, auth.uid())
    on conflict (user_id, role) do update
       set desks = excluded.desks, revoked_at = null, granted_by = excluded.granted_by;
  end if;
  perform set_config('tezdukan.logged', '', true);

  perform private.audit(
    'team.changed', 'team', v_person.id, null, null, v_before, v_after,
    jsonb_build_object('desk', 'team', 'undo', 'team', 'name', coalesce(nullif(v_person.full_name, ''), v_person.phone::text))
  );
  if v_before ->> 'role' = 'none' then
    perform private.notify(
      v_person.id, 'system', 'You are on the TezDukan team', 'Open the control panel from your roles.',
      jsonb_build_object('event', 'team.added'), '/admin'
    );
  end if;
  return v_after || jsonb_build_object('id', v_person.id);
end;
$$;

create or replace function public.admin_set_team(p_phone text, p_role text, p_desks text[] default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform private.require_desk('team');
  select p.id into v_id from public.profiles p
   where p.phone::text = private.normalize_phone(p_phone) and p.deleted_at is null;
  return private.set_team(v_id, p_role, p_desks);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 3d. Who may do what the older admin functions do
-- ---------------------------------------------------------------------------------------------
do $$
declare
  v_row record;
  v_def text;
  v_new text;
begin
  for v_row in
    select * from (values
      ('public.admin_approvals()', 'private.require_staff()', 'private.require_desk(''people'')'),
      ('public.admin_flags()', 'private.require_staff()', 'private.require_desk(''control'', ''people'')'),
      ('public.admin_set_shop_status(uuid, text, text)', 'private.require_admin()', 'private.require_desk(''people'')'),
      ('public.admin_set_org_status(uuid, text, text)', 'private.require_admin()', 'private.require_desk(''people'')'),
      ('public.admin_set_shop_delivery(uuid, integer, boolean)', 'private.require_admin()', 'private.require_desk(''people'', ''delivery'')'),
      ('public.admin_broadcast(public.broadcast_audience, text, text, text, text)', 'private.require_admin()', 'private.require_desk(''growth'')'),
      ('public.admin_broadcast_reach(public.broadcast_audience)', 'private.require_admin()', 'private.require_desk(''growth'')'),
      ('public.approve_shop(uuid)', 'private.is_admin()', 'private.has_desk(''people'')'),
      ('public.reject_shop(uuid, text)', 'private.is_admin()', 'private.has_desk(''people'')'),
      ('public.set_shop_status(uuid, public.approval_status, text)', 'private.is_admin()', 'private.has_desk(''people'')'),
      ('public.approve_organization(uuid)', 'private.is_admin()', 'private.has_desk(''people'')'),
      ('public.reject_organization(uuid, text)', 'private.is_admin()', 'private.has_desk(''people'')'),
      ('public.set_organization_status(uuid, public.approval_status, text)', 'private.is_admin()', 'private.has_desk(''people'')'),
      -- Suspending keeps what the dukan wanted (see tg_delivery_terms), instead of switching it off.
      ('public.admin_set_shop_status(uuid, text, text)',
       'update public.storefront_settings set is_live = false where shop_id = p_shop_id;',
       'perform private.sync_delivery_terms(array[p_shop_id]);'),
      ('public.admin_users(text, integer)', 'where ur.user_id = p.id)', 'where ur.user_id = p.id and ur.revoked_at is null)')
    ) as t(fn, old_text, new_text)
  loop
    v_def := pg_get_functiondef(v_row.fn::regprocedure);
    v_new := replace(v_def, v_row.old_text, v_row.new_text);
    if v_new = v_def then
      raise exception 'Nothing to change in %', v_row.fn;
    end if;
    execute v_new;
  end loop;
end;
$$;

create or replace function public.admin_set_flag(p_key text, p_enabled boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_flag public.feature_flags%rowtype;
begin
  if p_key = 'auto_approve_registrations' then
    perform private.require_desk('control', 'people');
  else
    perform private.require_desk('control');
  end if;
  if p_enabled is null then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  select * into v_flag from public.feature_flags where key = p_key for update;
  if v_flag.id is null then
    raise exception 'flag_not_found' using errcode = 'P0002';
  end if;
  if v_flag.enabled is distinct from p_enabled then
    perform set_config('tezdukan.logged', 'on', true);
    update public.feature_flags set enabled = p_enabled where id = v_flag.id;
    perform set_config('tezdukan.logged', '', true);
    perform private.audit(
      'flag.saved', 'flag', v_flag.id, null, null,
      jsonb_build_object('enabled', v_flag.enabled), jsonb_build_object('enabled', p_enabled),
      jsonb_build_object('desk', 'control', 'undo', 'flag', 'key', p_key, 'name', p_key)
    );
  end if;
  return jsonb_build_object('key', p_key, 'enabled', p_enabled);
end;
$$;

-- The catalog and promotion desks upload their own pictures, and tidy search words.
create policy product_images_insert_desk on storage.objects for insert to authenticated
  with check (
    bucket_id = 'product-images' and (
      ((storage.foldername(name))[1] in ('master', 'categories', 'brands') and (select private.has_desk('catalog')))
      -- One dukan's or distributor's own photo of a product.
      or ((storage.foldername(name))[1] = 'shelf' and (select private.has_desk('people')))
      or ((storage.foldername(name))[1] = 'banners' and (select private.has_desk('growth')))
    )
  );
create policy shop_media_insert_desk on storage.objects for insert to authenticated
  with check (
    bucket_id = 'shop-media' and (storage.foldername(name))[1] = 'platform' and (select private.has_desk('growth', 'control', 'people'))
  );
alter policy product_aliases_delete_admin on public.product_aliases using ((select private.has_desk('catalog')));
alter policy product_images_delete on public.product_images using (
  (master_product_id is not null and (select private.has_desk('catalog')))
  or org_id in (select private.org_ids_with_permission('catalog.manage'))
);

-- ---------------------------------------------------------------------------------------------
-- 3e. Orders moved by the team
-- ---------------------------------------------------------------------------------------------
-- True only inside private.move_order(), and only for someone with the orders desk. An admin who
-- orders for themselves is still an ordinary customer everywhere else.
create or replace function private.acting_for_team()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case when coalesce(current_setting('tezdukan.as_team', true), '') = 'on'
              then private.has_desk('orders') else false end
$$;
revoke all on function private.acting_for_team() from public, anon;
grant execute on function private.acting_for_team() to authenticated, service_role;

create or replace function private.can_manage_org_order(p_org_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_org_permission(p_org_id, 'orders.manage') or private.acting_for_team()
$$;

do $$
declare
  v_row record;
  v_def text;
  v_new text;
begin
  for v_row in
    select * from (values
      ('private.can_view_org_orders(uuid)', E'  select exists (', E'  select private.acting_for_team() or exists ('),
      ('public.cancel_order(uuid, text)',
       'v_org_side := private.has_org_permission(v_order.org_id, ''orders.manage'');',
       'v_org_side := private.can_manage_org_order(v_order.org_id);'),
      ('public.update_customer_order_status(uuid, public.customer_order_status, text)',
       'v_is_staff := private.has_shop_permission(v_order.shop_id, ''customer_orders'');',
       'v_is_staff := private.acting_for_team() or private.has_shop_permission(v_order.shop_id, ''customer_orders'');'),
      -- The rider could not deliver and the dukan is not answering: the team can still close it.
      ('public.update_customer_order_status(uuid, public.customer_order_status, text)',
       'when ''out_for_delivery'' then p_to in (''delivered'')',
       'when ''out_for_delivery'' then p_to = ''delivered'' or (p_to = ''cancelled'' and private.acting_for_team())')
    ) as t(fn, old_text, new_text)
  loop
    v_def := pg_get_functiondef(v_row.fn::regprocedure);
    v_new := replace(v_def, v_row.old_text, v_row.new_text);
    if v_new = v_def then
      raise exception 'Nothing to change in %', v_row.fn;
    end if;
    execute v_new;
  end loop;
end;
$$;

-- p_kind: `customer` (a dukan's order) or `b2b` (a distributor's). Both sides are told.
create or replace function private.move_order(p_kind text, p_order_id uuid, p_to text, p_reason text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_from text;
  v_number text;
  v_shop uuid;
  v_org uuid;
begin
  perform private.require_desk('orders');
  if p_to in ('cancelled', 'rejected') and char_length(coalesce(v_reason, '')) < 3 then
    raise exception 'reason_required' using errcode = '22023';
  end if;
  if p_kind = 'customer' then
    select o.status::text, o.order_number, o.shop_id into v_from, v_number, v_shop
      from public.customer_orders o where o.id = p_order_id and o.deleted_at is null;
  elsif p_kind = 'b2b' then
    select o.status::text, o.order_number, o.shop_id, o.org_id into v_from, v_number, v_shop, v_org
      from public.orders o where o.id = p_order_id and o.deleted_at is null;
  else
    raise exception 'invalid_input' using errcode = '22023', detail = 'kind';
  end if;
  if v_from is null then
    raise exception 'order_not_found' using errcode = 'P0002';
  end if;

  perform set_config('tezdukan.as_team', 'on', true);
  if p_kind = 'customer' then
    perform public.update_customer_order_status(p_order_id, p_to::public.customer_order_status, v_reason);
    perform private.notify_shop(
      v_shop, array['customer_orders'], 'order', 'TezDukan changed order ' || v_number, v_reason,
      jsonb_build_object('event', 'customer_order.moved_by_team', 'customer_order_id', p_order_id,
                         'order_number', v_number, 'status', p_to, 'reason', v_reason),
      '/dukan/customer-orders/' || p_order_id
    );
  elsif p_to = 'cancelled' then
    perform public.cancel_order(p_order_id, v_reason);
    perform private.notify_org(
      v_org, array['orders.view', 'orders.manage'], 'order', 'Order ' || v_number || ' cancelled', v_reason,
      jsonb_build_object('event', 'order.cancelled', 'order_id', p_order_id, 'order_number', v_number),
      '/distributor/orders/' || p_order_id
    );
  else
    perform public.update_order_status(p_order_id, p_to::public.order_status, v_reason, true);
    perform private.notify_org(
      v_org, array['orders.view', 'orders.manage'], 'order', 'TezDukan changed order ' || v_number, v_reason,
      jsonb_build_object('event', 'order.moved_by_team', 'order_id', p_order_id, 'order_number', v_number, 'status', p_to),
      '/distributor/orders/' || p_order_id
    );
  end if;
  perform set_config('tezdukan.as_team', '', true);

  perform private.audit(
    'order.moved', case p_kind when 'customer' then 'customer_order' else 'order' end, p_order_id, v_org, v_shop,
    jsonb_build_object('status', v_from), jsonb_strip_nulls(jsonb_build_object('status', p_to, 'reason', v_reason)),
    jsonb_build_object('desk', 'orders', 'name', v_number)
  );
  return jsonb_build_object('id', p_order_id, 'status', p_to);
exception when invalid_text_representation then
  raise exception 'invalid_transition' using errcode = '55000', detail = p_to;
end;
$$;

create or replace function public.admin_move_order(p_kind text, p_order_id uuid, p_to text, p_reason text default null)
returns jsonb
language sql
volatile
security definer
set search_path = ''
as $$
  select private.move_order(p_kind, p_order_id, p_to, p_reason)
$$;

-- ---------------------------------------------------------------------------------------------
-- 4. One door for changes that are not made by hand right now
-- ---------------------------------------------------------------------------------------------
-- Every branch checks the desk of the person it runs as.
--   setting    target {key}              patch {field: value, …}
--   entity     target {entity, id}       patch {column: value, …}   (no id: add one)
--   text       target {locale, key}      patch {value}
--   status     target {entity: shop|org, id}   patch {status: approved|rejected|suspended, reason}
--   block      target {id}               patch {blocked, reason}
--   team       target {id}               patch {role, desks}
--   flag       target {key}              patch {enabled}
--   order      target {kind, id}         patch {status, reason}
--   broadcast  target {}                 patch {audience, title, body, link, phone}
create or replace function private.run_change(p_kind text, p_target jsonb, p_patch jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_id uuid := private.try_uuid(p_target ->> 'id');
  v_to text := p_patch ->> 'status';
  v_now text;
begin
  case p_kind
    when 'setting' then
      return private.save_setting(p_target ->> 'key', p_patch);
    when 'entity' then
      if p_target ->> 'id' is not null and v_id is null then
        raise exception 'not_found' using errcode = 'P0002';
      end if;
      return private.save_entity(p_target ->> 'entity', v_id, p_patch);
    when 'text' then
      return private.save_text((p_target ->> 'locale')::public.app_locale, p_target ->> 'key', p_patch ->> 'value');
    when 'status' then
      if p_target ->> 'entity' = 'shop' then
        select s.status::text into v_now from public.shops s where s.id = v_id;
        if v_now in ('pending', 'rejected') and v_to = 'approved' then
          -- approve_shop() takes only one that is waiting; the team may also change its mind.
          update public.shops set status = 'pending' where id = v_id and status = 'rejected';
          perform public.approve_shop(v_id);
        elsif v_now = 'pending' then
          perform public.reject_shop(v_id, p_patch ->> 'reason');
        else
          perform public.admin_set_shop_status(v_id, v_to, p_patch ->> 'reason');
        end if;
      elsif p_target ->> 'entity' = 'org' then
        select g.status::text into v_now from public.organizations g where g.id = v_id;
        if v_now in ('pending', 'rejected') and v_to = 'approved' then
          update public.organizations set status = 'pending' where id = v_id and status = 'rejected';
          perform public.approve_organization(v_id);
        elsif v_now = 'pending' then
          perform public.reject_organization(v_id, p_patch ->> 'reason');
        else
          perform public.admin_set_org_status(v_id, v_to, p_patch ->> 'reason');
        end if;
      else
        raise exception 'unknown_entity' using errcode = '22023';
      end if;
      return jsonb_build_object('id', v_id, 'status', v_to);
    when 'block' then
      return private.set_block(v_id, coalesce((p_patch ->> 'blocked')::boolean, false), p_patch ->> 'reason');
    when 'team' then
      return private.set_team(v_id, p_patch ->> 'role', array(
        select jsonb_array_elements_text(case when jsonb_typeof(p_patch -> 'desks') = 'array' then p_patch -> 'desks' else '[]'::jsonb end)
      ));
    when 'flag' then
      return public.admin_set_flag(p_target ->> 'key', (p_patch ->> 'enabled')::boolean);
    when 'order' then
      return private.move_order(p_target ->> 'kind', v_id, v_to, p_patch ->> 'reason');
    when 'broadcast' then
      return public.admin_broadcast(
        (p_patch ->> 'audience')::public.broadcast_audience, p_patch ->> 'title', p_patch ->> 'body',
        p_patch ->> 'link', p_patch ->> 'phone'
      );
    else
      raise exception 'unknown_change' using errcode = '22023', detail = coalesce(p_kind, '');
  end case;
end;
$$;

-- The panel's own door to all of them: does the change now and says which line of the log undoes it.
create or replace function public.admin_change(p_kind text, p_target jsonb, p_patch jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_out jsonb;
begin
  perform private.require_user();
  perform set_config('tezdukan.last_undo', '', true);
  v_out := private.run_change(p_kind, coalesce(p_target, '{}'::jsonb), coalesce(p_patch, '{}'::jsonb));
  return jsonb_build_object(
    'result', v_out, 'undo', private.try_uuid(nullif(current_setting('tezdukan.last_undo', true), ''))
  );
end;
$$;

-- Runs a change, notes what it would record, and takes everything back. This is how the
-- schedule refuses a bad change early and how the assistant shows before and after.
create or replace function private.rehearse(p_kind text, p_target jsonb, p_patch jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_run text := gen_random_uuid()::text;
  v_out jsonb;
begin
  begin
    perform set_config('tezdukan.audit_meta', jsonb_build_object('run', v_run)::text, true);
    perform private.run_change(p_kind, p_target, p_patch);
    select jsonb_build_object(
             'action', l.action, 'entity', l.entity_type, 'entity_id', l.entity_id, 'name', l.metadata ->> 'name',
             'key', l.metadata ->> 'key', 'before', l.before, 'after', l.after,
             'shop', (select s.name from public.shops s where s.id = l.shop_id),
             'org', (select g.name from public.organizations g where g.id = l.org_id)
           ) into v_out
      from public.audit_logs l where l.metadata ->> 'run' = v_run
     limit 1;
    raise exception 'rehearsal' using errcode = 'TZ000';
  exception when sqlstate 'TZ000' then
    null;
  end;
  return v_out;
end;
$$;

create or replace function public.admin_undo(p_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_log public.audit_logs%rowtype;
begin
  perform private.require_user();
  select * into v_log from public.audit_logs where id = p_id for update;
  if v_log.id is null or v_log.metadata ->> 'undo' is null then
    raise exception 'cannot_undo' using errcode = '55000';
  end if;
  if exists (select 1 from public.audit_logs l where l.metadata ->> 'undo_of' = p_id::text) then
    raise exception 'already_undone' using errcode = '55000';
  end if;
  perform set_config('tezdukan.audit_meta', jsonb_build_object('undo_of', p_id)::text, true);
  case v_log.metadata ->> 'undo'
    when 'setting' then
      perform private.run_change('setting', v_log.metadata, v_log.before);
    when 'entity' then
      perform private.run_change('entity', jsonb_build_object('entity', v_log.entity_type, 'id', v_log.entity_id), v_log.before);
    when 'added' then
      perform private.run_change(
        'entity', jsonb_build_object('entity', v_log.entity_type, 'id', v_log.entity_id),
        case v_log.entity_type when 'page' then '{"is_published": false}'::jsonb else '{"is_active": false}'::jsonb end
      );
    when 'text' then
      perform private.run_change('text', v_log.metadata, v_log.before);
    when 'block' then
      perform private.run_change('block', jsonb_build_object('id', v_log.entity_id), v_log.before);
    when 'team' then
      perform private.run_change('team', jsonb_build_object('id', v_log.entity_id), v_log.before);
    when 'flag' then
      perform private.run_change('flag', v_log.metadata, v_log.before);
    when 'status' then
      perform private.run_change(
        'status',
        jsonb_build_object('entity', case v_log.entity_type when 'organization' then 'org' else 'shop' end, 'id', v_log.entity_id),
        v_log.before
      );
    else
      raise exception 'cannot_undo' using errcode = '55000';
  end case;
  perform set_config('tezdukan.audit_meta', '', true);
  update public.ai_actions set status = 'undone', undone_at = now()
   where id = private.try_uuid(v_log.metadata ->> 'ai_action') and status = 'executed';
  return jsonb_build_object('id', p_id, 'undone', true);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 4a. Saved for later
-- ---------------------------------------------------------------------------------------------
create type public.schedule_status as enum ('waiting', 'done', 'failed', 'cancelled');
create table public.platform_schedule (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('setting', 'entity', 'broadcast', 'flag')),
  target jsonb not null default '{}'::jsonb check (jsonb_typeof(target) = 'object'),
  patch jsonb not null check (jsonb_typeof(patch) = 'object'),
  preview jsonb,
  run_at timestamptz not null,
  status public.schedule_status not null default 'waiting',
  ran_at timestamptz,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null
);
comment on table public.platform_schedule is
  'Changes and messages the team saved for later. private.run_schedule() applies them each minute as the person who saved them.';
create index platform_schedule_due_idx on public.platform_schedule (run_at) where status = 'waiting';
create index platform_schedule_created_by_idx on public.platform_schedule (created_by);
create trigger set_row_metadata before insert or update on public.platform_schedule
  for each row execute function private.set_row_metadata();
alter table public.platform_schedule enable row level security;
create policy platform_schedule_select on public.platform_schedule for select to authenticated
  using ((select private.has_desk('people', 'delivery', 'catalog', 'growth', 'control', 'money', 'team')));
revoke insert, update, delete on public.platform_schedule from authenticated;
grant select on public.platform_schedule to authenticated;
grant all on public.platform_schedule to service_role;

create or replace function public.admin_schedule(p_kind text, p_target jsonb, p_patch jsonb, p_run_at timestamptz)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_preview jsonb;
  v_id uuid;
begin
  perform private.require_user();
  if p_kind not in ('setting', 'entity', 'broadcast', 'flag') then
    raise exception 'unknown_change' using errcode = '22023';
  end if;
  if p_run_at is null or p_run_at < now() + interval '1 minute' or p_run_at > now() + interval '1 year' then
    raise exception 'invalid_input' using errcode = '22023', detail = 'run_at';
  end if;
  -- Refuses now what would fail then: a bad value, or a desk the person does not have.
  v_preview := private.rehearse(p_kind, coalesce(p_target, '{}'::jsonb), p_patch);
  if v_preview is null then
    raise exception 'nothing_to_change' using errcode = '22023';
  end if;
  insert into public.platform_schedule (kind, target, patch, preview, run_at)
  values (p_kind, coalesce(p_target, '{}'::jsonb), p_patch, v_preview, p_run_at)
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'run_at', p_run_at);
end;
$$;

create or replace function public.admin_unschedule(p_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform private.require_user();
  update public.platform_schedule set status = 'cancelled'
   where id = p_id and status = 'waiting' and (created_by = auth.uid() or private.is_admin());
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  return jsonb_build_object('id', p_id, 'status', 'cancelled');
end;
$$;

create or replace function private.run_schedule()
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_row public.platform_schedule%rowtype;
  v_count integer := 0;
begin
  for v_row in
    select * from public.platform_schedule s
     where s.status = 'waiting' and s.run_at <= now()
     order by s.run_at
       for update skip locked
  loop
    -- Run as the person who saved it: their desks decide, and the log names them.
    perform set_config('request.jwt.claim.sub', coalesce(v_row.created_by::text, ''), true);
    perform set_config('request.jwt.claims', jsonb_build_object('sub', v_row.created_by, 'role', 'authenticated')::text, true);
    begin
      perform set_config('tezdukan.audit_meta', jsonb_build_object('schedule', v_row.id)::text, true);
      perform private.run_change(v_row.kind, v_row.target, v_row.patch);
      update public.platform_schedule set status = 'done', ran_at = now() where id = v_row.id;
    exception when others then
      update public.platform_schedule set status = 'failed', ran_at = now(), error = left(sqlerrm, 300) where id = v_row.id;
      perform private.notify(
        v_row.created_by, 'system', 'A scheduled change did not run', left(sqlerrm, 300),
        jsonb_build_object('event', 'schedule.failed', 'schedule_id', v_row.id), '/admin/activity?tab=schedule'
      );
    end;
    v_count := v_count + 1;
  end loop;
  perform set_config('tezdukan.audit_meta', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
  return v_count;
end;
$$;
select cron.schedule('tezdukan-schedule', '* * * * *', 'select private.run_schedule()');

-- ---------------------------------------------------------------------------------------------
-- 4b. What the assistant proposes
-- ---------------------------------------------------------------------------------------------
-- The assistant can only call admin_propose(). The change is made by the person pressing
-- Confirm, with their own permissions, and lands in the activity log with an undo.
create or replace function public.admin_propose(p_kind text, p_target jsonb, p_patch jsonb, p_transcript text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_preview jsonb;
  v_id uuid;
begin
  perform private.require_user();
  v_preview := private.rehearse(p_kind, coalesce(p_target, '{}'::jsonb), p_patch);
  if v_preview is null then
    raise exception 'nothing_to_change' using errcode = '22023';
  end if;
  insert into public.ai_actions (user_id, role, transcript, tool, args, result, status)
  values (
    auth.uid(), 'admin', left(p_transcript, 1000), 'admin.' || p_kind,
    jsonb_build_object('kind', p_kind, 'target', coalesce(p_target, '{}'::jsonb), 'patch', p_patch),
    v_preview, 'proposed'
  )
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'kind', p_kind, 'preview', v_preview);
end;
$$;

create or replace function public.admin_confirm(p_id uuid, p_yes boolean default true)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_action public.ai_actions%rowtype;
  v_log uuid;
begin
  select * into v_action from public.ai_actions
   where id = p_id and user_id = v_uid and tool like 'admin.%' for update;
  if v_action.id is null then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if v_action.status <> 'proposed' then
    raise exception 'already_decided' using errcode = '55000';
  end if;
  if not coalesce(p_yes, false) then
    update public.ai_actions set status = 'cancelled' where id = p_id;
    return jsonb_build_object('id', p_id, 'status', 'cancelled');
  end if;
  -- An old card may no longer say what is true.
  if v_action.created_at < now() - interval '1 hour' then
    raise exception 'too_old' using errcode = '55000';
  end if;
  perform set_config('tezdukan.audit_meta', jsonb_build_object('ai_action', p_id)::text, true);
  perform private.run_change(v_action.args ->> 'kind', v_action.args -> 'target', v_action.args -> 'patch');
  perform set_config('tezdukan.audit_meta', '', true);
  select l.id into v_log from public.audit_logs l
   where l.metadata ->> 'ai_action' = p_id::text and l.metadata ? 'undo' limit 1;
  update public.ai_actions set status = 'executed', confirmed_at = now(), executed_at = now() where id = p_id;
  return jsonb_build_object('id', p_id, 'status', 'executed', 'undo', v_log);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 5. What the panel reads on every screen
-- ---------------------------------------------------------------------------------------------
-- Who changed what. Owners see every desk; staff see the desks they have.
create or replace function public.admin_activity(
  p_desk text default null,
  p_entity_id uuid default null,
  p_actor uuid default null,
  p_before timestamptz default null,
  p_limit integer default 40
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_desks text[] := private.my_desks();
begin
  perform private.require_user();
  if cardinality(v_desks) = 0 then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return (
    select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc, x.id), '[]'::jsonb)
      from (
        select l.id, l.action, l.entity_type, l.entity_id, l.created_at, l.before, l.after,
               l.metadata ->> 'desk' as desk, l.metadata ->> 'name' as name, l.metadata ->> 'key' as key,
               l.metadata ->> 'locale' as locale,
               l.metadata ? 'ai_action' as by_assistant, l.metadata ? 'schedule' as by_schedule,
               l.metadata ? 'undo_of' as is_undo,
               l.actor_id, coalesce(nullif(p.full_name, ''), p.phone::text) as actor_name,
               s.name as shop_name, g.name as org_name,
               case
                 when l.metadata ->> 'undo' is null then 'no'
                 when exists (select 1 from public.audit_logs u where u.metadata ->> 'undo_of' = l.id::text) then 'undone'
                 -- Changed again since: undoing this one would silently undo the newer change too.
                 when exists (
                   select 1 from public.audit_logs n
                    where n.entity_id = l.entity_id and n.entity_type = l.entity_type and n.created_at > l.created_at
                      and n.metadata ? 'desk' and n.after ?| array(select jsonb_object_keys(coalesce(l.after, '{}'::jsonb)))
                 ) then 'changed'
                 else 'yes'
               end as undo
          from public.audit_logs l
          left join public.profiles p on p.id = l.actor_id
          left join public.shops s on s.id = l.shop_id
          left join public.organizations g on g.id = l.org_id
         where l.metadata ? 'desk'
           and l.metadata ->> 'desk' = any (v_desks)
           and (p_desk is null or l.metadata ->> 'desk' = p_desk)
           and (p_entity_id is null or l.entity_id = p_entity_id or l.shop_id = p_entity_id or l.org_id = p_entity_id)
           and (p_actor is null or l.actor_id = p_actor)
           and (p_before is null or l.created_at < p_before)
         order by l.created_at desc, l.id
         limit least(greatest(coalesce(p_limit, 40), 1), 200)
      ) x
  );
end;
$$;

-- The numbers beside the menu.
create or replace function public.admin_badges()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_user();
  return jsonb_build_object(
    'approvals', case when private.has_desk('people') then
      (select count(*) from public.shops s where s.status = 'pending')
      + (select count(*) from public.organizations g where g.status = 'pending') else 0 end,
    'orders', case when private.has_desk('orders') then
      (select count(*) from public.customer_orders o
        where o.deleted_at is null and o.status = 'placed' and o.created_at < now() - interval '20 minutes')
      + (select count(*) from public.orders o
        where o.deleted_at is null and o.status = 'new' and o.created_at < now() - interval '2 hours') else 0 end,
    'support', case when private.has_desk('support') then
      (select count(*) from public.conversations c
        where c.kind = 'support' and c.status = 'open' and c.last_message_at is not null
          and c.last_sender_side is distinct from 'staff') else 0 end,
    'customers', case when private.has_desk('people') then
      (select count(*) from public.data_deletion_requests r where r.status in ('requested', 'in_review')) else 0 end
  );
end;
$$;

-- What someone typed, ready for ILIKE: "50%" looks for a percent sign, not for everything.
create or replace function private.like_text(p_query text)
returns text
language sql
immutable
set search_path = ''
as $$
  select '%' || regexp_replace(nullif(btrim(coalesce(p_query, '')), ''), '([\\%_])', '\\\1', 'g') || '%'
$$;

-- The digits of a phone number someone typed; null when there are too few to search by.
create or replace function private.search_digits(p_query text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when char_length(d.v) >= 4 then d.v end from (select private.phone_digits(p_query) as v) d
$$;

-- One box that finds a dukan, a distributor, a person, an order, a product, a brand or an area.
create or replace function public.admin_find(p_query text, p_each integer default 5)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_query text := btrim(coalesce(p_query, ''));
  v_like text := private.like_text(p_query);
  v_digits text := private.search_digits(p_query);
  v_each integer := least(greatest(coalesce(p_each, 5), 1), 20);
begin
  perform private.require_user();
  if cardinality(private.my_desks()) = 0 then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if char_length(v_query) < 2 then
    return '[]'::jsonb;
  end if;
  return (
    select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb)
      from (
        (select 'shop' as kind, s.id, s.name as title, concat_ws(' · ', a.name, s.phone::text) as subtitle, s.status::text as status
           from public.shops s left join public.service_areas a on a.id = s.area_id
          where private.is_platform_staff()
            and (s.name ilike v_like or s.slug ilike v_like or (v_digits is not null and s.phone::text like '%' || v_digits || '%'))
          order by s.name ilike v_query || '%' desc, s.name limit v_each)
        union all
        (select 'org', g.id, g.name, concat_ws(' · ', a.name, g.phone::text), g.status::text
           from public.organizations g left join public.service_areas a on a.id = g.area_id
          where private.is_platform_staff()
            and (g.name ilike v_like or g.slug ilike v_like or (v_digits is not null and g.phone::text like '%' || v_digits || '%'))
          order by g.name ilike v_query || '%' desc, g.name limit v_each)
        union all
        (select 'person', p.id, coalesce(nullif(p.full_name, ''), p.phone::text), p.phone::text,
                case when private.is_blocked(p.id) then 'blocked' end
           from public.profiles p
          where private.is_platform_staff() and p.deleted_at is null
            and (p.full_name ilike v_like or (v_digits is not null and p.phone::text like '%' || v_digits || '%'))
          order by p.last_seen_at desc nulls last limit v_each)
        union all
        (select 'customer_order', o.id, o.order_number, concat_ws(' · ', o.shop_name, o.customer_name), o.status::text
           from public.customer_orders o
          where private.is_platform_staff() and o.deleted_at is null
            and (o.order_number ilike v_like or (v_digits is not null and o.customer_phone::text like '%' || v_digits || '%'))
          order by o.created_at desc limit v_each)
        union all
        (select 'order', o.id, o.order_number, concat_ws(' · ', g.name, s.name), o.status::text
           from public.orders o join public.organizations g on g.id = o.org_id join public.shops s on s.id = o.shop_id
          where private.is_platform_staff() and o.deleted_at is null and o.order_number ilike v_like
          order by o.created_at desc limit v_each)
        union all
        (select 'product', m.id, m.name, concat_ws(' · ', b.name, m.pack_size_label), case when not m.is_active then 'hidden' end
           from public.master_products m left join public.brands b on b.id = m.brand_id
          where private.has_desk('catalog')
            and (m.name ilike v_like or m.name_ur ilike v_like or (v_digits is not null and m.barcode = v_digits))
          order by m.name ilike v_query || '%' desc, m.name limit v_each)
        union all
        (select 'brand', b.id, b.name, b.name_ur, case when not b.is_active then 'hidden' end
           from public.brands b where private.has_desk('catalog') and (b.name ilike v_like or b.name_ur ilike v_like)
          order by b.name limit v_each)
        union all
        (select 'area', a.id, a.name, coalesce(c.name, a.city), case when a.delivery_paused then 'paused' end
           from public.service_areas a left join public.service_areas c on c.id = a.parent_id
          where private.has_desk('delivery') and (a.name ilike v_like or a.name_ur ilike v_like)
          order by a.name limit v_each)
      ) r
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
    'public.admin_change(text, jsonb, jsonb)', 'public.admin_save_setting(text, jsonb)', 'public.admin_settings()',
    'public.admin_save(text, uuid, jsonb)', 'public.admin_set_block(uuid, boolean, text)',
    'public.admin_set_text(public.app_locale, text, text)', 'public.admin_team()',
    'public.admin_set_team(text, text, text[])', 'public.admin_move_order(text, uuid, text, text)',
    'public.admin_undo(uuid)', 'public.admin_schedule(text, jsonb, jsonb, timestamptz)',
    'public.admin_unschedule(uuid)', 'public.admin_propose(text, jsonb, jsonb, text)',
    'public.admin_confirm(uuid, boolean)', 'public.admin_activity(text, uuid, uuid, timestamptz, integer)',
    'public.admin_badges()', 'public.admin_find(text, integer)'
  ] loop
    execute format('revoke all on function %s from public, anon', v_fn);
    execute format('grant execute on function %s to authenticated, service_role', v_fn);
  end loop;
  foreach v_fn in array array[
    'private.audit_desk(text)', 'private.like_text(text)', 'private.search_digits(text)',
    'private.save_setting(text, jsonb)', 'private.admin_entity(text)',
    'private.save_entity(text, uuid, jsonb)', 'private.set_block(uuid, boolean, text)',
    'private.save_text(public.app_locale, text, text)', 'private.set_team(uuid, text, text[])',
    'private.move_order(text, uuid, text, text)', 'private.run_change(text, jsonb, jsonb)',
    'private.rehearse(text, jsonb, jsonb)', 'private.run_schedule()'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', v_fn);
  end loop;
end;
$$;
