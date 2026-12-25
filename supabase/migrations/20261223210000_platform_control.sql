-- The control panel, part 1: switches the whole app obeys, and a team to run them.
--
-- 1. Team: an owner (role `admin`) opens everything; staff (role `support`) open only the desks
--    they are given (orders, catalog, support, …). Leaving the team sets revoked_at.
-- 2. Blocked people: a person the team has paused cannot use the app until it lets them back.
-- 3. platform_settings: ordering, maintenance, delivery, announcement, support contacts, Android
--    version, features, home sections and money. The app reads the rows and fills the gaps with
--    today's behaviour, so nothing changes until someone flips something.
-- 4. Delivery terms: a dukan's fee, free-above, minimum and time stay in storefront_settings,
--    where the whole app already reads them. A trigger now works them out: what the team set for
--    this dukan, else (when TezDukan decides) its area, its city, the platform; else its own.
--    What the dukan itself asked for is kept in own_terms, so handing control back restores it.
-- 5. Orders are refused in the database while ordering is paused, closed or under maintenance.
-- 6. app_texts: any sentence in the app, reworded from the panel.
--
-- Nothing here removes a row or an old function, so it also applies through the Supabase
-- connector (see DECISIONS.md, "The hosted database keeps a few retired function signatures").

-- ---------------------------------------------------------------------------------------------
-- 1. The team and its desks
-- ---------------------------------------------------------------------------------------------
create or replace function private.all_desks()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array['people', 'orders', 'delivery', 'catalog', 'growth', 'control', 'support', 'money']
$$;

alter table public.user_roles
  add column if not exists desks text[]
    check (desks is null or desks <@ array['people', 'orders', 'delivery', 'catalog', 'growth', 'control', 'support', 'money']),
  add column if not exists revoked_at timestamptz;
comment on column public.user_roles.desks is
  'Staff (role support): the parts of the admin panel they may open. Null means orders and support (rows from before desks existed). Owners (role admin) open everything.';
comment on column public.user_roles.revoked_at is
  'Set when the person leaves the team; the row then gives nothing.';

create or replace function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.user_roles ur
     where ur.user_id = (select auth.uid()) and ur.role = 'admin' and ur.revoked_at is null
  )
$$;

-- The desks the caller may open; an owner also has `team`.
create or replace function private.my_desks()
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when private.is_admin() then private.all_desks() || array['team']
    else coalesce((
      select coalesce(ur.desks, array['orders', 'support'])
        from public.user_roles ur
       where ur.user_id = (select auth.uid()) and ur.role = 'support' and ur.revoked_at is null
    ), '{}'::text[])
  end
$$;

create or replace function private.has_desk(variadic p_desks text[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.my_desks() && p_desks
$$;

-- People who read orders, dukans and customers to do their job. A catalog or content person is
-- staff, but does not need anyone's phone number or address.
create or replace function private.is_platform_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_desk('people', 'orders', 'support', 'money')
$$;

create or replace function private.require_desk(variadic p_desks text[])
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_user();
  if not (private.my_desks() && p_desks) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
end;
$$;

-- Everyone who works a desk: owners, and staff who were given it.
create or replace function private.desk_people(p_desk text)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select distinct ur.user_id
    from public.user_roles ur
   where ur.revoked_at is null
     and (ur.role = 'admin' or p_desk = any (coalesce(ur.desks, array['orders', 'support'])))
$$;

revoke all on function private.all_desks() from public, anon;
revoke all on function private.my_desks() from public, anon;
revoke all on function private.has_desk(text[]) from public, anon;
revoke all on function private.require_desk(text[]) from public, anon;
revoke all on function private.desk_people(text) from public, anon, authenticated;
grant execute on function private.all_desks() to authenticated, service_role;
grant execute on function private.my_desks() to authenticated, service_role;
grant execute on function private.has_desk(text[]) to authenticated, service_role;
grant execute on function private.require_desk(text[]) to authenticated, service_role;

-- Alerts for the team go to the desk they belong to, not only to owners.
create or replace function private.notify_admins(
  p_kind public.notification_kind,
  p_title text,
  p_body text default null,
  p_data jsonb default '{}'::jsonb,
  p_link text default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  insert into public.notifications (user_id, kind, title, body, data, link)
  select d.user_id, p_kind, p_title, p_body, coalesce(p_data, '{}'::jsonb), p_link
    from private.desk_people(
      case p_kind
        when 'approval' then 'people'
        when 'order' then 'orders'
        when 'delivery' then 'orders'
        when 'support' then 'support'
        when 'chat' then 'support'
        when 'payment' then 'money'
        else 'team'
      end
    ) as d(user_id);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- The two chat functions pick staff straight from user_roles; point them at the support desk so
-- someone who left the team stops hearing about chats.
do $$
declare
  v_fn regprocedure;
  v_def text;
  v_old constant text := 'from public.user_roles ur where ur.role in (''admin'', ''support'')';
begin
  foreach v_fn in array array[
    'private.hand_support_to_team(uuid, text)'::regprocedure,
    'public.send_chat_message(uuid, text, uuid, public.chat_side)'::regprocedure
  ] loop
    v_def := pg_get_functiondef(v_fn);
    if position(v_old in v_def) = 0 then
      raise exception 'Expected staff lookup not found in %', v_fn;
    end if;
    execute replace(v_def, v_old, 'from private.desk_people(''support'') as ur(user_id)');
  end loop;
end;
$$;

-- Reading and answering support chats needs the support desk.
do $$
declare
  v_fn regprocedure;
begin
  foreach v_fn in array array[
    'private.conversation_side(public.conversations, public.chat_side)'::regprocedure,
    'private.my_conversation_ids()'::regprocedure,
    'public.my_conversations(uuid, uuid, boolean)'::regprocedure
  ] loop
    execute replace(pg_get_functiondef(v_fn), 'private.is_platform_staff()', 'private.has_desk(''support'')');
  end loop;
end;
$$;

-- CNIC photos are for whoever approves dukans and distributors.
alter policy registration_documents_select on public.registration_documents
  using (created_by = (select auth.uid()) or (select private.has_desk('people')));
alter policy kyc_documents_select on storage.objects
  using (
    bucket_id = 'kyc-documents'
    and ((storage.foldername(name))[1] = (select auth.uid())::text or (select private.has_desk('people')))
  );

create or replace function public.my_role_contexts()
returns table (
  role public.app_role, context_id uuid, context_name text, member_role text, status text, image_path text
)
language sql
stable
security definer
set search_path = ''
as $$
  select c.role, c.context_id, c.context_name, c.member_role, c.status, c.image_path
    from (
      select 'customer'::public.app_role as role, null::uuid as context_id, null::text as context_name,
             null::text as member_role, 'approved'::text as status, p.avatar_path as image_path
        from public.profiles p
       where p.id = (select auth.uid())
      union all
      select 'dukandar'::public.app_role, s.id, s.name, ss.role::text, s.status::text, s.photo_path
        from public.shop_staff ss
        join public.shops s on s.id = ss.shop_id
       where ss.user_id = (select auth.uid()) and ss.status = 'active'
      union all
      select case m.role
               when 'booker' then 'booker'::public.app_role
               when 'rider' then 'rider'::public.app_role
               else 'distributor'::public.app_role
             end,
             o.id, o.name, m.role::text, o.status::text, o.logo_path
        from public.org_members m
        join public.organizations o on o.id = m.org_id
       where m.user_id = (select auth.uid()) and m.status = 'active'
      union all
      select 'admin'::public.app_role, null::uuid, null::text,
             case when private.is_admin() then 'admin' else 'support' end, 'approved'::text, null::text
       where cardinality(private.my_desks()) > 0
    ) as c
   order by c.role, c.context_name nulls first, c.context_id
$$;

create or replace function public.switch_active_context(p_role public.app_role, p_context_id uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_allowed boolean := false;
begin
  if v_uid is null or p_role is null then
    raise exception 'context_not_allowed' using errcode = '42501';
  end if;

  if p_role = 'customer' then
    v_allowed := true;
  elsif p_role = 'admin' then
    v_allowed := cardinality(private.my_desks()) > 0;
  elsif p_role = 'dukandar' then
    v_allowed := p_context_id is not null and exists (
      select 1
        from public.shop_staff ss
        join public.shops s on s.id = ss.shop_id
       where ss.user_id = v_uid
         and ss.shop_id = p_context_id
         and ss.status = 'active'
         and s.status = 'approved'
    );
  else
    v_allowed := p_context_id is not null and exists (
      select 1
        from public.org_members m
        join public.organizations o on o.id = m.org_id
       where m.user_id = v_uid
         and m.org_id = p_context_id
         and m.status = 'active'
         and o.status = 'approved'
         and (
           (p_role = 'booker' and m.role = 'booker')
           or (p_role = 'rider' and m.role = 'rider')
           or (p_role = 'distributor' and m.role in ('owner', 'manager', 'accountant', 'warehouse'))
         )
    );
  end if;

  if not v_allowed then
    raise exception 'context_not_allowed'
      using errcode = '42501', detail = format('You cannot switch to %s for this context.', p_role);
  end if;

  update public.profiles
     set active_role = p_role,
         active_shop_id = case when p_role = 'dukandar' then p_context_id end,
         active_org_id = case when p_role in ('distributor', 'booker', 'rider') then p_context_id end
   where id = v_uid;
  if not found then
    raise exception 'profile_not_found' using errcode = 'P0002';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 2. Blocked people
-- ---------------------------------------------------------------------------------------------
create table public.account_blocks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  reason text not null check (char_length(reason) between 3 and 300),
  ended_at timestamptz,
  ended_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null
);
comment on table public.account_blocks is
  'People the team has paused. An open row (ended_at null) stops the person everywhere; ended rows are the history.';
create unique index account_blocks_open_key on public.account_blocks (user_id) where ended_at is null;
create index account_blocks_user_id_idx on public.account_blocks (user_id, created_at desc);
create index account_blocks_ended_by_idx on public.account_blocks (ended_by);
create index account_blocks_created_by_idx on public.account_blocks (created_by);
create trigger set_row_metadata before insert or update on public.account_blocks
  for each row execute function private.set_row_metadata();
alter table public.account_blocks enable row level security;
create policy account_blocks_select on public.account_blocks for select to authenticated
  using (user_id = (select auth.uid()) or (select private.has_desk('people', 'support')));
revoke insert, update, delete on public.account_blocks from authenticated;
grant select on public.account_blocks to authenticated;
grant all on public.account_blocks to service_role;

create or replace function private.is_blocked(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.account_blocks b where b.user_id = p_user_id and b.ended_at is null
  )
$$;
revoke all on function private.is_blocked(uuid) from public, anon;
grant execute on function private.is_blocked(uuid) to authenticated, service_role;

create or replace function private.require_user()
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if private.is_blocked(v_uid) then
    raise exception 'account_blocked' using errcode = '42501';
  end if;
  return v_uid;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 3. Platform settings
-- ---------------------------------------------------------------------------------------------
create table public.platform_settings (
  id uuid primary key default gen_random_uuid(),
  key text not null unique check (key in (
    'ordering', 'maintenance', 'delivery', 'announcement', 'support', 'android', 'features', 'home', 'money', 'pulse'
  )),
  value jsonb not null default '{}'::jsonb check (jsonb_typeof(value) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null
);
comment on table public.platform_settings is
  'What the admin panel changed, one row per group; private.platform_defaults() and src/lib/platform/config.ts fill the rest the same way. Written only by private.save_setting(). The pulse row is touched when something else people see changes, so open apps refresh.';
create index platform_settings_created_by_idx on public.platform_settings (created_by);
create trigger set_row_metadata before insert or update on public.platform_settings
  for each row execute function private.set_row_metadata();
alter table public.platform_settings enable row level security;
-- Everything here is shown in the app anyway, except the commission.
create policy platform_settings_select on public.platform_settings for select to anon, authenticated
  using (key <> 'money');
create policy platform_settings_select_money on public.platform_settings for select to authenticated
  using (key = 'money' and (select private.has_desk('money')));
revoke insert, update, delete on public.platform_settings from authenticated;
grant select on public.platform_settings to anon, authenticated;
grant all on public.platform_settings to service_role;
insert into public.platform_settings (key)
values ('ordering'), ('maintenance'), ('delivery'), ('announcement'), ('support'), ('android'),
       ('features'), ('home'), ('money'), ('pulse');
alter publication supabase_realtime add table public.platform_settings;

create or replace function private.home_sections()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array['banners', 'categories', 'spotlights', 'moment', 'buy_again', 'deals', 'aisles',
               'brands', 'dukans', 'more_aisles', 'grow']
$$;

create or replace function private.platform_defaults()
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'ordering', jsonb_build_object(
      'customer_orders', true, 'stock_orders', true, 'opens_at', null, 'closes_at', null,
      'message_en', null, 'message_ur', null, 'message_rl', null
    ),
    'maintenance', jsonb_build_object(
      'on', false, 'back_at', null, 'message_en', null, 'message_ur', null, 'message_rl', null
    ),
    -- "dukan": each dukan sets its own delivery charges (how the app has always worked).
    'delivery', jsonb_build_object(
      'decided_by', 'dukan', 'fee_paisa', 5000, 'free_above_paisa', 150000,
      'min_order_paisa', 30000, 'eta_minutes', 45
    ),
    'announcement', jsonb_build_object(
      'on', false, 'tone', 'info', 'text_en', null, 'text_ur', null, 'text_rl', null,
      'audiences', jsonb_build_array('customer', 'dukandar', 'distributor'),
      'link', null, 'starts_at', null, 'ends_at', null
    ),
    -- Null means "as built": the app falls back to its own number and version.
    'support', jsonb_build_object('whatsapp', null, 'phone', null, 'email', null, 'hours', null),
    'android', jsonb_build_object('latest_code', null, 'latest_name', null, 'download_url', null, 'min_code', null),
    'features', jsonb_build_object(
      'google_sign_in', true, 'assistant', true, 'launch_ad', true, 'new_dukans', true, 'new_distributors', true
    ),
    'home', jsonb_build_object('sections', (
      select jsonb_agg(jsonb_build_object('id', s.id, 'on', true) order by s.n)
        from unnest(private.home_sections()) with ordinality as s(id, n)
    )),
    'money', jsonb_build_object('commission_bps', 0)
  )
$$;

-- What each field may hold. The panel, the assistant and the check below all read this one list.
create or replace function private.setting_spec(p_key text)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case p_key
    when 'ordering' then jsonb_build_object(
      'customer_orders', '{"type":"bool","required":true}'::jsonb,
      'stock_orders', '{"type":"bool","required":true}'::jsonb,
      'opens_at', '{"type":"time"}'::jsonb,
      'closes_at', '{"type":"time"}'::jsonb,
      'message_en', '{"type":"text","max":200}'::jsonb,
      'message_ur', '{"type":"text","max":200}'::jsonb,
      'message_rl', '{"type":"text","max":200}'::jsonb
    )
    when 'maintenance' then jsonb_build_object(
      'on', '{"type":"bool","required":true}'::jsonb,
      'back_at', '{"type":"moment"}'::jsonb,
      'message_en', '{"type":"text","max":300}'::jsonb,
      'message_ur', '{"type":"text","max":300}'::jsonb,
      'message_rl', '{"type":"text","max":300}'::jsonb
    )
    when 'delivery' then jsonb_build_object(
      'decided_by', '{"type":"choice","options":["dukan","platform"],"required":true}'::jsonb,
      'fee_paisa', '{"type":"int","min":0,"max":100000,"required":true}'::jsonb,
      'free_above_paisa', '{"type":"int","min":0,"max":10000000,"required":true}'::jsonb,
      'min_order_paisa', '{"type":"int","min":0,"max":10000000,"required":true}'::jsonb,
      'eta_minutes', '{"type":"int","min":5,"max":240,"required":true}'::jsonb
    )
    when 'announcement' then jsonb_build_object(
      'on', '{"type":"bool","required":true}'::jsonb,
      'tone', '{"type":"choice","options":["info","offer","warning"],"required":true}'::jsonb,
      'text_en', '{"type":"text","max":200}'::jsonb,
      'text_ur', '{"type":"text","max":200}'::jsonb,
      'text_rl', '{"type":"text","max":200}'::jsonb,
      'audiences', '{"type":"choices","options":["customer","dukandar","distributor","website"],"required":true}'::jsonb,
      'link', '{"type":"link"}'::jsonb,
      'starts_at', '{"type":"moment"}'::jsonb,
      'ends_at', '{"type":"moment"}'::jsonb
    )
    when 'support' then jsonb_build_object(
      'whatsapp', '{"type":"phone"}'::jsonb,
      'phone', '{"type":"phone"}'::jsonb,
      'email', '{"type":"email"}'::jsonb,
      'hours', '{"type":"text","max":80}'::jsonb
    )
    when 'android' then jsonb_build_object(
      'latest_code', '{"type":"int","min":1,"max":1000000}'::jsonb,
      'latest_name', '{"type":"text","max":20}'::jsonb,
      'download_url', '{"type":"link"}'::jsonb,
      'min_code', '{"type":"int","min":1,"max":1000000}'::jsonb
    )
    when 'features' then jsonb_build_object(
      'google_sign_in', '{"type":"bool","required":true}'::jsonb,
      'assistant', '{"type":"bool","required":true}'::jsonb,
      'launch_ad', '{"type":"bool","required":true}'::jsonb,
      'new_dukans', '{"type":"bool","required":true}'::jsonb,
      'new_distributors', '{"type":"bool","required":true}'::jsonb
    )
    when 'home' then jsonb_build_object(
      'sections', jsonb_build_object('type', 'sections', 'options', to_jsonb(private.home_sections()), 'required', true)
    )
    when 'money' then jsonb_build_object(
      'commission_bps', '{"type":"int","min":0,"max":3000,"required":true}'::jsonb
    )
  end
$$;

create or replace function private.setting_desk(p_key text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_key when 'delivery' then 'delivery' when 'money' then 'money' else 'control' end
$$;

-- A link inside the app ("/dukans") or a full https address.
create or replace function private.valid_link(p_link text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_link is not null and char_length(p_link) <= 300
     and (p_link ~ '^/([A-Za-z0-9_-][A-Za-z0-9/_?=&.%-]*)?$' or p_link ~ '^https://[^\s<>"]+$')
$$;

-- One whole group of settings, checked field by field. Raises invalid_setting with the field's
-- name in `detail`, so the panel can point at the right box.
create or replace function private.clean_setting(p_key text, p_value jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_spec jsonb := private.setting_spec(p_key);
  v_field text;
  v_rule jsonb;
  v_in jsonb;
  v_text text;
  v_num numeric;
  v_ok boolean;
  v_value jsonb;
  v_out jsonb := '{}'::jsonb;
begin
  if v_spec is null then
    raise exception 'unknown_setting' using errcode = '22023', detail = coalesce(p_key, '');
  end if;
  for v_field, v_rule in select e.key, e.value from jsonb_each(v_spec) e loop
    v_in := p_value -> v_field;
    v_text := btrim(coalesce(v_in #>> '{}', ''));
    v_ok := true;
    v_value := null;
    if v_text = '' then
      v_ok := not coalesce((v_rule ->> 'required')::boolean, false);
      v_value := 'null'::jsonb;
    else
      case v_rule ->> 'type'
        when 'bool' then
          v_ok := jsonb_typeof(v_in) = 'boolean';
          v_value := v_in;
        when 'int' then
          v_ok := jsonb_typeof(v_in) = 'number';
          if v_ok then
            v_num := v_text::numeric;
            v_ok := v_num = trunc(v_num) and v_num between (v_rule ->> 'min')::numeric and (v_rule ->> 'max')::numeric;
            v_value := to_jsonb(trunc(v_num)::bigint);
          end if;
        when 'text' then
          v_ok := jsonb_typeof(v_in) = 'string' and char_length(v_text) <= (v_rule ->> 'max')::integer;
          v_value := to_jsonb(v_text);
        when 'time' then
          v_ok := v_text ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$';
          v_value := to_jsonb(v_text);
        when 'moment' then
          begin
            v_value := to_jsonb(v_text::timestamptz);
          exception when others then
            v_ok := false;
          end;
        when 'choice' then
          v_ok := (v_rule -> 'options') ? v_text;
          v_value := to_jsonb(v_text);
        when 'choices' then
          v_ok := jsonb_typeof(v_in) = 'array';
          if v_ok then
            select coalesce(jsonb_agg(o.value order by o.ordinality), '[]'::jsonb) into v_value
              from jsonb_array_elements(v_rule -> 'options') with ordinality o
             where v_in @> jsonb_build_array(o.value);
            v_ok := (select count(distinct i.value) from jsonb_array_elements(v_in) i) = jsonb_array_length(v_value);
          end if;
        when 'link' then
          v_ok := private.valid_link(v_text);
          v_value := to_jsonb(v_text);
        when 'phone' then
          v_ok := private.normalize_phone(v_text) is not null;
          v_value := to_jsonb(private.normalize_phone(v_text));
        when 'email' then
          v_ok := v_text ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(v_text) <= 200;
          v_value := to_jsonb(lower(v_text));
        when 'sections' then
          v_ok := jsonb_typeof(v_in) = 'array';
          if v_ok then
            -- The order given, then any section the app has gained since, switched on.
            select jsonb_agg(jsonb_build_object('id', s.id, 'on', s.is_on) order by s.n) into v_value
              from (
                select distinct on (o.value #>> '{}')
                       o.value #>> '{}' as id,
                       coalesce(i.value -> 'on' <> 'false'::jsonb, true) as is_on,
                       coalesce(i.ordinality, 1000 + o.ordinality) as n
                  from jsonb_array_elements(v_rule -> 'options') with ordinality o
                  left join jsonb_array_elements(v_in) with ordinality i
                    on i.value ->> 'id' = o.value #>> '{}'
                 order by o.value #>> '{}', i.ordinality
              ) s;
          end if;
      end case;
    end if;
    if not coalesce(v_ok, false) then
      raise exception 'invalid_setting' using errcode = '22023', detail = v_field;
    end if;
    v_out := v_out || jsonb_build_object(v_field, v_value);
  end loop;

  -- Fields that only make sense together.
  if p_key = 'ordering' and (v_out ->> 'opens_at' is null) <> (v_out ->> 'closes_at' is null) then
    raise exception 'invalid_setting' using errcode = '22023',
      detail = case when v_out ->> 'opens_at' is null then 'opens_at' else 'closes_at' end;
  end if;
  if p_key = 'ordering' and v_out ->> 'opens_at' = v_out ->> 'closes_at' then
    raise exception 'invalid_setting' using errcode = '22023', detail = 'closes_at';
  end if;
  if p_key = 'announcement' then
    if (v_out ->> 'on')::boolean and coalesce(v_out ->> 'text_en', v_out ->> 'text_ur', v_out ->> 'text_rl') is null then
      raise exception 'invalid_setting' using errcode = '22023', detail = 'text_en';
    end if;
    if (v_out ->> 'ends_at')::timestamptz <= (v_out ->> 'starts_at')::timestamptz then
      raise exception 'invalid_setting' using errcode = '22023', detail = 'ends_at';
    end if;
  end if;
  if p_key = 'android' and (v_out ->> 'min_code')::integer > (v_out ->> 'latest_code')::integer then
    raise exception 'invalid_setting' using errcode = '22023', detail = 'min_code';
  end if;
  return v_out;
end;
$$;

-- One group with its defaults filled in.
create or replace function private.setting(p_key text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select (private.platform_defaults() -> p_key)
         || coalesce((select s.value from public.platform_settings s where s.key = p_key), '{}'::jsonb)
$$;

-- The keys of p_to whose value differs from p_from.
create or replace function private.changed_keys(p_from jsonb, p_to jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(t.key, t.value), '{}'::jsonb)
    from jsonb_each(coalesce(p_to, '{}'::jsonb)) t
   where t.value is distinct from (p_from -> t.key)
$$;

-- Something customers or dukandars see has changed: apps that are open refresh themselves.
create or replace function private.pulse()
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  update public.platform_settings set value = jsonb_build_object('at', clock_timestamp()) where key = 'pulse'
$$;

-- ---------------------------------------------------------------------------------------------
-- 4. Delivery terms
-- ---------------------------------------------------------------------------------------------
alter table public.service_areas
  add column if not exists delivery_fee_paisa bigint check (delivery_fee_paisa between 0 and 100000),
  add column if not exists free_delivery_above_paisa bigint check (free_delivery_above_paisa between 0 and 10000000),
  add column if not exists min_order_paisa bigint check (min_order_paisa between 0 and 10000000),
  add column if not exists eta_minutes integer check (eta_minutes between 5 and 240),
  add column if not exists delivery_paused boolean not null default false,
  add column if not exists pause_reason text check (char_length(pause_reason) <= 200);
comment on column public.service_areas.delivery_fee_paisa is
  'Used when TezDukan sets the charges (platform_settings delivery.decided_by = platform). Null: the city, then the platform value.';
comment on column public.service_areas.free_delivery_above_paisa is '0 means delivery is never free here. Null: the city, then the platform value.';

create table public.shop_overrides (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null unique references public.shops (id) on delete cascade,
  delivery_fee_paisa bigint check (delivery_fee_paisa between 0 and 100000),
  free_delivery_above_paisa bigint check (free_delivery_above_paisa between 0 and 10000000),
  min_order_paisa bigint check (min_order_paisa between 0 and 10000000),
  eta_minutes integer check (eta_minutes between 5 and 240),
  commission_bps integer check (commission_bps between 0 and 3000),
  is_featured boolean not null default false,
  note text check (char_length(note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null
);
comment on table public.shop_overrides is
  'What the TezDukan team set for one dukan. Null leaves that term as it was; free_delivery_above_paisa 0 means never free.';
create index shop_overrides_created_by_idx on public.shop_overrides (created_by);
create index shop_overrides_featured_idx on public.shop_overrides (shop_id) where is_featured;
create trigger set_row_metadata before insert or update on public.shop_overrides
  for each row execute function private.set_row_metadata();
alter table public.shop_overrides enable row level security;
create policy shop_overrides_select on public.shop_overrides for select to authenticated
  using ((select private.is_platform_staff()));
revoke insert, update, delete on public.shop_overrides from authenticated;
grant select on public.shop_overrides to authenticated;
grant all on public.shop_overrides to service_role;

alter table public.storefront_settings
  add column if not exists own_terms jsonb not null default '{}'::jsonb,
  add column if not exists wants_live boolean not null default false,
  add column if not exists terms_by text not null default 'dukan' check (terms_by in ('dukan', 'platform', 'admin')),
  add column if not exists locked_terms text[] not null default '{}',
  add column if not exists paused_reason text;
comment on column public.storefront_settings.own_terms is
  'What the dukan itself asked for: fee, free_above, min_order, eta. The plain columns hold what applies now.';
comment on column public.storefront_settings.wants_live is
  'The dukan wants online orders. is_live is this, unless the team has paused delivery in its area.';
comment on column public.storefront_settings.locked_terms is
  'Terms the dukan cannot change at the moment because TezDukan sets them.';

update public.storefront_settings
   set own_terms = jsonb_build_object(
         'fee', delivery_fee_paisa, 'free_above', free_delivery_above_paisa,
         'min_order', min_order_paisa, 'eta', eta_minutes
       ),
       wants_live = is_live;

-- The terms that apply to a dukan now, given what it asked for itself.
create or replace function private.delivery_terms(p_shop_id uuid, p_own jsonb)
returns table (
  fee bigint, free_above bigint, min_order bigint, eta integer,
  decided_by text, locked text[], paused boolean, paused_reason text
)
language sql
stable
security definer
set search_path = ''
as $$
  with cfg as (
    select private.setting('delivery') as d
  ),
  place as (
    select z.delivery_fee_paisa as z_fee, z.free_delivery_above_paisa as z_free,
           z.min_order_paisa as z_min, z.eta_minutes as z_eta,
           c.delivery_fee_paisa as c_fee, c.free_delivery_above_paisa as c_free,
           c.min_order_paisa as c_min, c.eta_minutes as c_eta,
           -- A suspended dukan is off without forgetting that it wanted orders, so letting it back
           -- in puts it online again.
           coalesce(z.delivery_paused, false) or coalesce(c.delivery_paused, false) or s.status = 'suspended' as is_paused,
           case when z.delivery_paused then z.pause_reason when c.delivery_paused then c.pause_reason end as reason
      from public.shops s
      left join public.service_areas z on z.id = s.area_id
      left join public.service_areas c on c.id = z.parent_id
     where s.id = p_shop_id
  )
  select
    coalesce(o.delivery_fee_paisa,
             case when m.platform then coalesce(p.z_fee, p.c_fee, (cfg.d ->> 'fee_paisa')::bigint)
                  else coalesce((p_own ->> 'fee')::bigint, 0) end),
    -- 0 is "never free" everywhere but in the column the app reads, where that is null.
    nullif(coalesce(o.free_delivery_above_paisa,
             case when m.platform then coalesce(p.z_free, p.c_free, (cfg.d ->> 'free_above_paisa')::bigint)
                  else coalesce((p_own ->> 'free_above')::bigint, 0) end), 0),
    coalesce(o.min_order_paisa,
             case when m.platform then coalesce(p.z_min, p.c_min, (cfg.d ->> 'min_order_paisa')::bigint)
                  else coalesce((p_own ->> 'min_order')::bigint, 0) end),
    coalesce(o.eta_minutes,
             case when m.platform then coalesce(p.z_eta, p.c_eta, (cfg.d ->> 'eta_minutes')::integer)
                  else coalesce((p_own ->> 'eta')::integer, 45) end),
    case
      when num_nonnulls(o.delivery_fee_paisa, o.free_delivery_above_paisa, o.min_order_paisa, o.eta_minutes) > 0 then 'admin'
      when m.platform then 'platform'
      else 'dukan'
    end,
    case when m.platform then array['fee', 'free_above', 'min_order', 'eta']
         else array_remove(array[
           case when o.delivery_fee_paisa is not null then 'fee' end,
           case when o.free_delivery_above_paisa is not null then 'free_above' end,
           case when o.min_order_paisa is not null then 'min_order' end,
           case when o.eta_minutes is not null then 'eta' end
         ], null)
    end,
    p.is_paused,
    case when p.is_paused then coalesce(nullif(btrim(p.reason), ''), '') end
    from cfg
    cross join lateral (select cfg.d ->> 'decided_by' = 'platform' as platform) m
    join place p on true
    left join public.shop_overrides o on o.shop_id = p_shop_id
$$;

create or replace function private.tg_delivery_terms()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_terms record;
begin
  if tg_op = 'INSERT' then
    new.own_terms := jsonb_build_object(
      'fee', new.delivery_fee_paisa, 'free_above', new.free_delivery_above_paisa,
      'min_order', new.min_order_paisa, 'eta', new.eta_minutes
    );
    new.wants_live := new.is_live;
  else
    -- own_terms only ever follows the plain columns; a client cannot write it directly.
    new.own_terms := old.own_terms;
    if coalesce(current_setting('tezdukan.terms_sync', true), '') <> 'on' then
      if new.delivery_fee_paisa is distinct from old.delivery_fee_paisa then
        new.own_terms := new.own_terms || jsonb_build_object('fee', new.delivery_fee_paisa);
      end if;
      if new.free_delivery_above_paisa is distinct from old.free_delivery_above_paisa then
        new.own_terms := new.own_terms || jsonb_build_object('free_above', new.free_delivery_above_paisa);
      end if;
      if new.min_order_paisa is distinct from old.min_order_paisa then
        new.own_terms := new.own_terms || jsonb_build_object('min_order', new.min_order_paisa);
      end if;
      if new.eta_minutes is distinct from old.eta_minutes then
        new.own_terms := new.own_terms || jsonb_build_object('eta', new.eta_minutes);
      end if;
      if new.is_live is distinct from old.is_live then
        new.wants_live := new.is_live;
      end if;
    end if;
  end if;

  select * into v_terms from private.delivery_terms(new.shop_id, new.own_terms);
  if found then
    new.delivery_fee_paisa := v_terms.fee;
    new.free_delivery_above_paisa := v_terms.free_above;
    new.min_order_paisa := v_terms.min_order;
    new.eta_minutes := v_terms.eta;
    new.terms_by := v_terms.decided_by;
    new.locked_terms := v_terms.locked;
    new.paused_reason := v_terms.paused_reason;
    new.is_live := new.wants_live and not v_terms.paused;
  end if;
  return new;
end;
$$;
create trigger apply_delivery_terms before insert or update on public.storefront_settings
  for each row execute function private.tg_delivery_terms();

-- Work the terms out again after a platform, area or dukan setting changed.
create or replace function private.sync_delivery_terms(p_shop_ids uuid[] default null)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  perform set_config('tezdukan.terms_sync', 'on', true);
  update public.storefront_settings ss set updated_at = now()
   where p_shop_ids is null or ss.shop_id = any (p_shop_ids);
  get diagnostics v_count = row_count;
  perform set_config('tezdukan.terms_sync', '', true);
  return v_count;
end;
$$;

-- A dukan that moves to another area, or is paused or let back in, gets the terms that go with it.
create or replace function private.tg_shop_terms()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.area_id is distinct from old.area_id or new.status is distinct from old.status then
    perform private.sync_delivery_terms(array[new.id]);
  end if;
  return null;
end;
$$;
create trigger sync_delivery_terms after update on public.shops
  for each row execute function private.tg_shop_terms();

-- The dukandar's own screen: what applies, what they asked for, and why the two may differ.
create or replace function public.shop_storefront(p_shop_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_user();
  if p_shop_id is null or p_shop_id not in (select private.my_shop_ids()) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;

  return (
    select jsonb_build_object(
             'shop_id', s.id, 'name', s.name, 'slug', s.slug,
             'is_approved', s.status = 'approved',
             'is_live', coalesce(ss.is_live, false),
             'wants_live', coalesce(ss.wants_live, false),
             'paused_reason', ss.paused_reason,
             'terms_by', coalesce(ss.terms_by, 'dukan'),
             'locked_terms', to_jsonb(coalesce(ss.locked_terms, '{}'::text[])),
             'tagline', ss.tagline,
             'eta_minutes', coalesce(ss.eta_minutes, 45),
             'min_order_paisa', coalesce(ss.min_order_paisa, 0),
             'delivery_fee_paisa', coalesce(ss.delivery_fee_paisa, 0),
             'free_delivery_above_paisa', ss.free_delivery_above_paisa,
             'delivery_radius_m', coalesce(ss.delivery_radius_m, 3000),
             'serves_all_city', coalesce(ss.serves_all_city, false),
             'lat', s.lat, 'lng', s.lng, 'address_line', s.address_line,
             'photo_path', s.photo_path, 'cover_path', s.cover_path, 'description', s.description,
             'visible_products', (
               select count(*)::integer from public.shop_inventory i
                where i.shop_id = s.id and i.is_active and i.is_visible_online and i.qty_on_hand > 0
             ),
             'can_edit', private.has_shop_permission(s.id, 'storefront')
           )
      from public.shops s
      left join public.storefront_settings ss on ss.shop_id = s.id
     where s.id = p_shop_id
  );
end;
$$;

create or replace function public.update_shop_storefront(
  p_shop_id uuid,
  p_is_live boolean,
  p_eta_minutes integer default null,
  p_min_order_paisa bigint default null,
  p_delivery_fee_paisa bigint default null,
  p_free_delivery_above_paisa bigint default null,
  p_tagline text default null,
  p_delivery_radius_m integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_user();
  if p_shop_id is null or not private.has_shop_permission(p_shop_id, 'storefront') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_is_live is null then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  if p_is_live and not exists (
    select 1 from public.shops s where s.id = p_shop_id and s.status = 'approved'
  ) then
    raise exception 'shop_not_approved' using errcode = '22023';
  end if;
  if p_is_live and not exists (
    select 1 from public.shop_inventory i
     where i.shop_id = p_shop_id and i.is_active and i.is_visible_online and i.qty_on_hand > 0
  ) then
    raise exception 'no_products' using errcode = '22023';
  end if;
  if p_eta_minutes is not null and (p_eta_minutes < 5 or p_eta_minutes > 240) then
    raise exception 'invalid_eta' using errcode = '22023';
  end if;
  -- The team can give a dukan a wider reach than the 6 km a dukandar may pick; saving the rest
  -- of the form must not be refused for it.
  if p_delivery_radius_m is not null and p_delivery_radius_m not between 500 and 6000
     and p_delivery_radius_m is distinct from (
       select ss.delivery_radius_m from public.storefront_settings ss where ss.shop_id = p_shop_id
     ) then
    raise exception 'invalid_radius' using errcode = '22023';
  end if;
  if coalesce(p_min_order_paisa, 0) not between 0 and 10000000
     or coalesce(p_delivery_fee_paisa, 0) not between 0 and 100000
     or coalesce(p_free_delivery_above_paisa, 0) not between 0 and 10000000 then
    raise exception 'invalid_amount' using errcode = '22023';
  end if;

  insert into public.storefront_settings as ss (
    shop_id, is_live, eta_minutes, min_order_paisa, delivery_fee_paisa, free_delivery_above_paisa,
    tagline, delivery_radius_m
  )
  values (
    p_shop_id, p_is_live, coalesce(p_eta_minutes, 45), coalesce(p_min_order_paisa, 0),
    coalesce(p_delivery_fee_paisa, 0), nullif(p_free_delivery_above_paisa, 0),
    nullif(left(btrim(coalesce(p_tagline, '')), 120), ''), coalesce(p_delivery_radius_m, 3000)
  )
  on conflict (shop_id) do update
     set is_live = p_is_live,
         wants_live = p_is_live,
         eta_minutes = coalesce(p_eta_minutes, ss.eta_minutes),
         min_order_paisa = coalesce(p_min_order_paisa, ss.min_order_paisa),
         delivery_fee_paisa = coalesce(p_delivery_fee_paisa, ss.delivery_fee_paisa),
         free_delivery_above_paisa = case
           when p_free_delivery_above_paisa is null then ss.free_delivery_above_paisa
           else nullif(p_free_delivery_above_paisa, 0)
         end,
         tagline = case
           when p_tagline is null then ss.tagline
           else nullif(left(btrim(p_tagline), 120), '')
         end,
         delivery_radius_m = coalesce(p_delivery_radius_m, ss.delivery_radius_m);

  return public.shop_storefront(p_shop_id);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 5. Orders wait while the platform is paused
-- ---------------------------------------------------------------------------------------------
-- Is it inside the order hours (Pakistan time)? No hours set means all day. A closing time
-- before the opening time runs past midnight.
create or replace function private.within_order_hours(p_at timestamptz default now())
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when o.v ->> 'opens_at' is null then true
    when (o.v ->> 'opens_at')::time < (o.v ->> 'closes_at')::time
      then t.clock >= (o.v ->> 'opens_at')::time and t.clock < (o.v ->> 'closes_at')::time
    else t.clock >= (o.v ->> 'opens_at')::time or t.clock < (o.v ->> 'closes_at')::time
  end
    from (select private.setting('ordering') as v) o,
         (select (p_at at time zone 'Asia/Karachi')::time as clock) t
$$;

-- The nearest area this spot falls in, when delivery there is paused.
create or replace function private.paused_area_at(p_lat numeric, p_lng numeric)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select case when n.is_paused then n.id end
    from (
      select a.id, a.delivery_paused or coalesce(c.delivery_paused, false) as is_paused
        from public.service_areas a
        left join public.service_areas c on c.id = a.parent_id
       where a.kind = 'zone' and a.is_active and a.center is not null
         and extensions.st_dwithin(a.center, private.make_point(p_lat, p_lng), coalesce(a.radius_m, 1500))
       order by extensions.st_distance(a.center, private.make_point(p_lat, p_lng))
       limit 1
    ) n
$$;

-- A dukan's opening hours, answered for one moment: {"open": true, "until": "23:00"} or
-- {"open": false, "opens": "08:00", "day": "tue", "in_days": 1}. Null when it has set none (always
-- open). A slot that ends where the next one starts has no "until"; one that ends when it starts is
-- a whole day.
create or replace function private.hours_now(p_timings jsonb, p_at timestamptz default now())
returns jsonb
language sql
stable
set search_path = ''
as $$
  with clock as (select p_at at time zone 'Asia/Karachi' as local),
  slots as (
    select d.name, d.day + (s.value ->> 'open')::interval as starts,
           d.day + (s.value ->> 'close')::interval
             + case when (s.value ->> 'close')::interval <= (s.value ->> 'open')::interval then interval '1 day' else interval '0' end as ends
      from clock c
     cross join lateral (
       select x.day, (array['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'])[extract(isodow from x.day)::integer] as name
         from (select c.local::date::timestamp + make_interval(days => n) as day from generate_series(-1, 7) n) x
     ) d
     cross join lateral jsonb_array_elements(coalesce(p_timings -> d.name, '[]'::jsonb)) s
  ),
  now_in as (select max(sl.ends) as ends from slots sl, clock c where sl.starts <= c.local and c.local < sl.ends)
  select case
    when p_timings is null or p_timings = '{}'::jsonb then null
    when n.ends is not null then jsonb_build_object(
      'open', true,
      'until', case when not exists (select 1 from slots sl where sl.starts <= n.ends and sl.ends > n.ends)
        then to_char(n.ends, 'HH24:MI') end
    )
    else coalesce(
      (select jsonb_build_object(
                'open', false, 'opens', to_char(sl.starts, 'HH24:MI'), 'day', sl.name, 'in_days', sl.starts::date - c.local::date
              )
         from slots sl, clock c where sl.starts > c.local order by sl.starts limit 1),
      jsonb_build_object('open', false)
    )
  end
    from now_in n
$$;
revoke all on function private.hours_now(jsonb, timestamptz) from public, anon, authenticated;

-- Hours were kept but nothing obeyed them. Every dukan goes on taking orders at any hour, as
-- today, until someone turns that off for it.
alter table public.storefront_settings alter column accept_orders_when_closed set default true;
update public.storefront_settings set accept_orders_when_closed = true where not accept_orders_when_closed;

create or replace function private.tg_order_gate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ordering jsonb;
  v_lat numeric;
  v_lng numeric;
begin
  -- Seeds and jobs run without a person.
  if auth.uid() is null then
    return new;
  end if;
  if (private.setting('maintenance') ->> 'on')::boolean and not private.is_admin() then
    raise exception 'maintenance' using errcode = '55000';
  end if;
  v_ordering := private.setting('ordering');
  if tg_table_name = 'orders' then
    if not (v_ordering ->> 'stock_orders')::boolean then
      raise exception 'ordering_paused' using errcode = '55000';
    end if;
    return new;
  end if;
  if not (v_ordering ->> 'customer_orders')::boolean then
    raise exception 'ordering_paused' using errcode = '55000';
  end if;
  if not private.within_order_hours() then
    raise exception 'outside_hours' using errcode = '55000',
      detail = concat_ws('-', v_ordering ->> 'opens_at', v_ordering ->> 'closes_at');
  end if;
  if exists (
    select 1 from public.storefront_settings ss
     where ss.shop_id = new.shop_id and not ss.accept_orders_when_closed
       and not coalesce((private.hours_now(ss.timings) ->> 'open')::boolean, true)
  ) then
    raise exception 'dukan_closed' using errcode = '55000';
  end if;
  v_lat := (new.delivery_address ->> 'lat')::numeric;
  v_lng := (new.delivery_address ->> 'lng')::numeric;
  if v_lat is not null and v_lng is not null and private.paused_area_at(v_lat, v_lng) is not null then
    raise exception 'area_paused' using errcode = '55000';
  end if;
  return new;
end;
$$;
create trigger order_gate before insert on public.customer_orders
  for each row execute function private.tg_order_gate();
create trigger order_gate before insert on public.orders
  for each row execute function private.tg_order_gate();

-- New dukans and distributors can be turned away for a while (the switch in App control).
create or replace function private.tg_auto_approve_registration()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'pending' then
    if auth.uid() is not null and not private.has_desk('people')
       and not (private.setting('features') ->> (case tg_table_name when 'shops' then 'new_dukans' else 'new_distributors' end))::boolean then
      raise exception 'registrations_closed' using errcode = '55000';
    end if;
    if private.feature_enabled('auto_approve_registrations') then
      new.status := 'approved';
      new.approved_at := now();
    end if;
  end if;
  return new;
end;
$$;
grant execute on function private.setting(text) to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- 6. The app's words
-- ---------------------------------------------------------------------------------------------
create table public.app_texts (
  id uuid primary key default gen_random_uuid(),
  locale public.app_locale not null,
  key text not null check (key ~ '^[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+){1,7}$' and char_length(key) <= 200),
  value text check (char_length(value) between 1 and 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  unique (locale, key)
);
comment on table public.app_texts is
  'Sentences the team reworded, by message key (messages/<locale>.json). A null value means the original again.';
create index app_texts_created_by_idx on public.app_texts (created_by);
create trigger set_row_metadata before insert or update on public.app_texts
  for each row execute function private.set_row_metadata();
alter table public.app_texts enable row level security;
create policy app_texts_select on public.app_texts for select to anon, authenticated using (true);
revoke insert, update, delete on public.app_texts from authenticated;
grant select on public.app_texts to anon, authenticated;
grant all on public.app_texts to service_role;

-- ---------------------------------------------------------------------------------------------
-- The team's banners on the shopping home, for the area the order goes to.
-- ---------------------------------------------------------------------------------------------
create or replace function public.home_banners(p_lat numeric default null, p_lng numeric default null)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with here as (
    select a.id, a.parent_id
      from public.service_areas a
     where a.is_active and a.kind = 'zone' and a.center is not null and p_lat is not null and p_lng is not null
     order by extensions.st_distance(a.center, private.make_point(p_lat, p_lng))
     limit 1
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', b.id, 'title', b.title, 'title_ur', b.title_ur, 'subtitle', b.subtitle,
           'image_path', b.image_path, 'link', b.link, 'org_id', b.org_id
         ) order by b.sort_order, b.starts_at desc), '[]'::jsonb)
    from public.banners b
   where b.placement = 'customer_home' and b.owner_type = 'platform' and b.is_active
     and b.starts_at <= now() and (b.ends_at is null or b.ends_at > now())
     and (cardinality(coalesce(b.area_ids, '{}')) = 0
          or exists (select 1 from here h where h.id = any (b.area_ids) or h.parent_id = any (b.area_ids)))
$$;
revoke all on function public.home_banners(numeric, numeric) from public, anon;
grant execute on function public.home_banners(numeric, numeric) to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- What the shell asks about the signed-in person: paused by the team? which desks?
-- ---------------------------------------------------------------------------------------------
create or replace function public.my_access()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'blocked', (
      select b.reason from public.account_blocks b
       where b.user_id = (select auth.uid()) and b.ended_at is null
    ),
    'desks', to_jsonb(private.my_desks())
  )
$$;
revoke all on function public.my_access() from public, anon;
grant execute on function public.my_access() to authenticated, service_role;

revoke all on function private.home_sections() from public, anon, authenticated;
revoke all on function private.platform_defaults() from public, anon, authenticated;
revoke all on function private.setting_spec(text) from public, anon, authenticated;
revoke all on function private.setting_desk(text) from public, anon, authenticated;
revoke all on function private.valid_link(text) from public, anon, authenticated;
revoke all on function private.clean_setting(text, jsonb) from public, anon, authenticated;
revoke all on function private.setting(text) from public, anon;
revoke all on function private.changed_keys(jsonb, jsonb) from public, anon, authenticated;
revoke all on function private.pulse() from public, anon, authenticated;
revoke all on function private.delivery_terms(uuid, jsonb) from public, anon, authenticated;
revoke all on function private.sync_delivery_terms(uuid[]) from public, anon, authenticated;
revoke all on function private.within_order_hours(timestamptz) from public, anon, authenticated;
revoke all on function private.paused_area_at(numeric, numeric) from public, anon, authenticated;
