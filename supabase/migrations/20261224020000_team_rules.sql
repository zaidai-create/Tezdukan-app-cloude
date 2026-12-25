-- The control panel, part 6: how the team itself works.
--
--   1. a desk for the people who bring new dukans in (crm)
--   2. team_settings: settings only the team reads (time limits for orders, rush hour, order
--      limits, who counts as a regular customer, automatic work, riders)
--   3. rush hour as part of the terms a dukan delivers on
--   4. order limits
--
-- Nothing here removes a row, a column or a function, so it also applies through the Supabase
-- connector (see DECISIONS.md, "The hosted database keeps a few retired function signatures").

-- ---------------------------------------------------------------------------------------------
-- 1. The crm desk
-- ---------------------------------------------------------------------------------------------
create or replace function private.all_desks()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array['people', 'orders', 'delivery', 'catalog', 'growth', 'crm', 'control', 'support', 'money']
$$;

-- The check on the first `desks` column spells out the desks there were, and a check cannot be
-- widened in place. The new one asks private.all_desks(), so the next desk needs no new column.
alter table public.user_roles rename column desks to desks_before_crm;
alter table public.user_roles
  add column desks text[] check (desks is null or desks <@ private.all_desks());
comment on column public.user_roles.desks is
  'Staff (role support): the parts of the admin panel they may open. Null means orders and support (rows from before desks existed). Owners (role admin) open everything.';
comment on column public.user_roles.desks_before_crm is
  'Retired and always null: `desks` as it was before the crm desk. Its check could not be widened.';
select set_config('tezdukan.logged', 'on', true);
update public.user_roles set desks = desks_before_crm, desks_before_crm = null where desks_before_crm is not null;
select set_config('tezdukan.logged', '', true);

-- ---------------------------------------------------------------------------------------------
-- 2. Settings of the team
-- ---------------------------------------------------------------------------------------------
create table public.team_settings (
  id uuid primary key default gen_random_uuid(),
  key text not null unique check (key ~ '^[a-z][a-z_]{1,39}$'),
  value jsonb not null default '{}'::jsonb check (jsonb_typeof(value) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null
);
comment on table public.team_settings is
  'Like platform_settings, for groups the app does not show to anyone: only the team reads them. private.team_defaults() fills what was never changed; written only by private.save_setting().';
create index team_settings_created_by_idx on public.team_settings (created_by);
create trigger set_row_metadata before insert or update on public.team_settings
  for each row execute function private.set_row_metadata();
alter table public.team_settings enable row level security;
create policy team_settings_select on public.team_settings for select to authenticated
  using ((select cardinality(private.my_desks()) > 0));
revoke insert, update, delete on public.team_settings from authenticated;
grant select on public.team_settings to authenticated;
grant all on public.team_settings to service_role;

create or replace function private.team_defaults()
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    -- How long each step of a customer's order may take, and what happens when it takes longer.
    'speed', jsonb_build_object(
      'accept_minutes', 10, 'pack_minutes', 30, 'road_minutes', 45, 'remind_dukan', true, 'tell_team', true,
      'cancel_minutes', null, 'pause_after', null
    ),
    -- Rain, Ramzan evenings, Eid: a little more for delivery and a little more time, for a while.
    'rush', jsonb_build_object(
      'on', false, 'extra_fee_paisa', 2000, 'extra_minutes', 15, 'ends_at', null, 'area_ids', jsonb_build_array()
    ),
    -- Who counts as new, regular or gone quiet.
    'customers', jsonb_build_object(
      'new_days', 14, 'regular_orders', 3, 'vip_orders', 10, 'vip_spend_paisa', 1500000, 'quiet_days', 14, 'lost_days', 45
    ),
    -- Null means "no limit". gift_paisa: the most one person on the team may give as a sorry coupon.
    'limits', jsonb_build_object(
      'open_orders', null, 'first_order_paisa', null, 'order_paisa', null, 'cancelled_orders', null, 'gift_paisa', 50000
    ),
    -- What the panel does by itself. Whatever costs money starts switched off.
    'rules', jsonb_build_object(
      'welcome_on', false, 'welcome_paisa', 10000, 'welcome_min_paisa', 50000, 'welcome_days', 14,
      'back_on', false, 'back_after_days', 21, 'back_paisa', 10000, 'back_min_paisa', 50000, 'back_days', 7,
      'thanks_on', false, 'thanks_every', 5, 'thanks_paisa', 5000, 'thanks_min_paisa', 50000, 'thanks_days', 14,
      'dukan_new_on', true, 'dukan_new_days', 3, 'dukan_quiet_on', true, 'dukan_quiet_days', 7,
      'review_on', true, 'review_stars', 2
    ),
    'riders', jsonb_build_object(
      'on', false, 'assign', 'team', 'reach_m', 5000, 'pay_paisa', 6000, 'cash_limit_paisa', 1000000
    )
  )
$$;

create or replace function private.team_setting_spec(p_key text)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case p_key
    when 'speed' then '{
      "accept_minutes": {"type": "int", "min": 1, "max": 240, "required": true},
      "pack_minutes": {"type": "int", "min": 1, "max": 480, "required": true},
      "road_minutes": {"type": "int", "min": 1, "max": 480, "required": true},
      "remind_dukan": {"type": "bool", "required": true},
      "tell_team": {"type": "bool", "required": true},
      "cancel_minutes": {"type": "int", "min": 10, "max": 1440},
      "pause_after": {"type": "int", "min": 2, "max": 20}
    }'::jsonb
    when 'rush' then '{
      "on": {"type": "bool", "required": true},
      "extra_fee_paisa": {"type": "int", "min": 0, "max": 100000, "required": true},
      "extra_minutes": {"type": "int", "min": 0, "max": 240, "required": true},
      "ends_at": {"type": "moment"},
      "area_ids": {"type": "ids", "max": 200}
    }'::jsonb
    when 'customers' then '{
      "new_days": {"type": "int", "min": 1, "max": 90, "required": true},
      "regular_orders": {"type": "int", "min": 2, "max": 100, "required": true},
      "vip_orders": {"type": "int", "min": 2, "max": 500, "required": true},
      "vip_spend_paisa": {"type": "int", "min": 10000, "max": 1000000000, "required": true},
      "quiet_days": {"type": "int", "min": 3, "max": 180, "required": true},
      "lost_days": {"type": "int", "min": 7, "max": 365, "required": true}
    }'::jsonb
    when 'limits' then '{
      "open_orders": {"type": "int", "min": 1, "max": 50},
      "first_order_paisa": {"type": "int", "min": 10000, "max": 100000000},
      "order_paisa": {"type": "int", "min": 10000, "max": 1000000000},
      "cancelled_orders": {"type": "int", "min": 1, "max": 50},
      "gift_paisa": {"type": "int", "min": 0, "max": 1000000, "required": true}
    }'::jsonb
    when 'rules' then '{
      "welcome_on": {"type": "bool", "required": true},
      "welcome_paisa": {"type": "int", "min": 1000, "max": 1000000, "required": true},
      "welcome_min_paisa": {"type": "int", "min": 0, "max": 10000000, "required": true},
      "welcome_days": {"type": "int", "min": 1, "max": 90, "required": true},
      "back_on": {"type": "bool", "required": true},
      "back_after_days": {"type": "int", "min": 7, "max": 180, "required": true},
      "back_paisa": {"type": "int", "min": 1000, "max": 1000000, "required": true},
      "back_min_paisa": {"type": "int", "min": 0, "max": 10000000, "required": true},
      "back_days": {"type": "int", "min": 1, "max": 90, "required": true},
      "thanks_on": {"type": "bool", "required": true},
      "thanks_every": {"type": "int", "min": 2, "max": 100, "required": true},
      "thanks_paisa": {"type": "int", "min": 1000, "max": 1000000, "required": true},
      "thanks_min_paisa": {"type": "int", "min": 0, "max": 10000000, "required": true},
      "thanks_days": {"type": "int", "min": 1, "max": 90, "required": true},
      "dukan_new_on": {"type": "bool", "required": true},
      "dukan_new_days": {"type": "int", "min": 1, "max": 30, "required": true},
      "dukan_quiet_on": {"type": "bool", "required": true},
      "dukan_quiet_days": {"type": "int", "min": 2, "max": 90, "required": true},
      "review_on": {"type": "bool", "required": true},
      "review_stars": {"type": "int", "min": 1, "max": 3, "required": true}
    }'::jsonb
    when 'riders' then '{
      "on": {"type": "bool", "required": true},
      "assign": {"type": "choice", "options": ["team", "auto"], "required": true},
      "reach_m": {"type": "int", "min": 500, "max": 50000, "required": true},
      "pay_paisa": {"type": "int", "min": 0, "max": 1000000, "required": true},
      "cash_limit_paisa": {"type": "int", "min": 0, "max": 100000000, "required": true}
    }'::jsonb
  end
$$;

-- Everything that asks for the rules of a group (the panel, the assistant, the check below) goes
-- on asking private.setting_spec; it now knows both lists.
alter function private.setting_spec(text) rename to platform_setting_spec;
create or replace function private.setting_spec(p_key text)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select coalesce(private.platform_setting_spec(p_key), private.team_setting_spec(p_key))
$$;

create or replace function private.setting_desk(p_key text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_key in ('delivery', 'rush', 'riders') then 'delivery'
    when p_key in ('speed', 'limits') then 'orders'
    when p_key = 'customers' then 'crm'
    when p_key = 'rules' then 'growth'
    when p_key = 'money' then 'money'
    else 'control'
  end
$$;

create or replace function private.setting(p_key text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.platform_defaults() -> p_key, private.team_defaults() -> p_key)
         || coalesce(
              (select s.value from public.platform_settings s where s.key = p_key),
              (select s.value from public.team_settings s where s.key = p_key),
              '{}'::jsonb
            )
$$;

-- As before, with a list of areas as a kind of value and the rules that hold two of the new
-- fields together.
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
      v_value := case v_rule ->> 'type' when 'ids' then '[]'::jsonb else 'null'::jsonb end;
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
        when 'ids' then
          v_ok := jsonb_typeof(v_in) = 'array' and jsonb_array_length(v_in) <= (v_rule ->> 'max')::integer;
          if v_ok then
            select coalesce(jsonb_agg(distinct i.value), '[]'::jsonb),
                   coalesce(bool_and(private.try_uuid(i.value #>> '{}') is not null), true)
              into v_value, v_ok
              from jsonb_array_elements(v_in) i;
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
  if p_key = 'rush' and (v_out ->> 'on')::boolean and (v_out ->> 'ends_at')::timestamptz <= now() then
    raise exception 'invalid_setting' using errcode = '22023', detail = 'ends_at';
  end if;
  if p_key = 'customers' and (v_out ->> 'lost_days')::integer <= (v_out ->> 'quiet_days')::integer then
    raise exception 'invalid_setting' using errcode = '22023', detail = 'lost_days';
  end if;
  -- A dukan is reminded before its order is taken away.
  if p_key = 'speed' and (v_out ->> 'cancel_minutes')::integer <= (v_out ->> 'accept_minutes')::integer then
    raise exception 'invalid_setting' using errcode = '22023', detail = 'cancel_minutes';
  end if;
  return v_out;
end;
$$;

create or replace function private.save_setting(p_key text, p_patch jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  -- Groups the app shows to everyone and groups only the team reads live in two tables.
  v_table text := case when private.platform_defaults() ? p_key then 'platform_settings' else 'team_settings' end;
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

  execute format('select s.id from public.%I s where s.key = $1 for update', v_table) into v_id using p_key;
  v_before := private.setting(p_key);
  v_after := private.clean_setting(p_key, v_before || p_patch);
  if private.changed_keys(v_before, v_after) = '{}'::jsonb then
    return v_after;
  end if;
  execute format(
    'insert into public.%I as s (key, value) values ($1, $2)
     on conflict (key) do update set value = excluded.value returning s.id', v_table
  ) into v_id using p_key, v_after;

  perform private.audit(
    'setting.saved', 'setting', v_id, null, null,
    private.changed_keys(v_after, v_before), private.changed_keys(v_before, v_after),
    jsonb_build_object('desk', private.setting_desk(p_key), 'undo', 'setting', 'key', p_key)
  );
  if p_key in ('delivery', 'rush') then
    perform private.sync_delivery_terms();
  end if;
  -- Open apps hear about platform_settings by themselves; these two change what people see too.
  if p_key in ('rush', 'riders') then
    perform private.pulse();
  end if;
  return v_after;
end;
$$;

create or replace function public.admin_settings()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_desk('control', 'orders', 'delivery', 'money', 'growth', 'crm', 'support');
  return (
    select jsonb_object_agg(d.key, jsonb_build_object(
             'value', private.setting(d.key), 'spec', private.setting_spec(d.key),
             'can_edit', private.has_desk(private.setting_desk(d.key)), 'updated_at', coalesce(s.updated_at, t.updated_at)
           ))
      from jsonb_object_keys(private.platform_defaults() || private.team_defaults()) as d(key)
      left join public.platform_settings s on s.key = d.key and s.value <> '{}'::jsonb
      left join public.team_settings t on t.key = d.key and t.value <> '{}'::jsonb
     where d.key <> 'money' or private.has_desk('money')
  );
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 3. Rush hour
-- ---------------------------------------------------------------------------------------------
alter table public.storefront_settings
  add column if not exists rush_fee_paisa bigint not null default 0,
  add column if not exists rush_minutes integer not null default 0;
comment on column public.storefront_settings.rush_fee_paisa is
  'How much of delivery_fee_paisa is the rush hour''s extra (team_settings rush); rush_minutes is the same for eta_minutes.';

-- The extra money and minutes at this dukan right now; no row when it is not rush hour here.
create or replace function private.rush_here(p_shop_id uuid)
returns table (fee bigint, minutes integer)
language sql
stable
security definer
set search_path = ''
as $$
  select (r.v ->> 'extra_fee_paisa')::bigint, (r.v ->> 'extra_minutes')::integer
    from (select private.setting('rush') as v) r
    join public.shops s on s.id = p_shop_id
    left join public.service_areas z on z.id = s.area_id
   where (r.v ->> 'on')::boolean
     and coalesce((r.v ->> 'ends_at')::timestamptz > now(), true)
     and (jsonb_array_length(r.v -> 'area_ids') = 0
          or r.v -> 'area_ids' ? s.area_id::text
          or r.v -> 'area_ids' ? z.parent_id::text)
$$;

create or replace function private.tg_delivery_terms()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_terms record;
  v_rush record;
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
      -- The plain columns carry the rush hour's extra, which is not the dukan's own.
      if new.delivery_fee_paisa is distinct from old.delivery_fee_paisa then
        new.own_terms := new.own_terms || jsonb_build_object('fee', greatest(new.delivery_fee_paisa - old.rush_fee_paisa, 0));
      end if;
      if new.free_delivery_above_paisa is distinct from old.free_delivery_above_paisa then
        new.own_terms := new.own_terms || jsonb_build_object('free_above', new.free_delivery_above_paisa);
      end if;
      if new.min_order_paisa is distinct from old.min_order_paisa then
        new.own_terms := new.own_terms || jsonb_build_object('min_order', new.min_order_paisa);
      end if;
      if new.eta_minutes is distinct from old.eta_minutes then
        new.own_terms := new.own_terms || jsonb_build_object('eta', greatest(new.eta_minutes - old.rush_minutes, 5));
      end if;
      if new.is_live is distinct from old.is_live then
        new.wants_live := new.is_live;
      end if;
    end if;
  end if;

  select * into v_terms from private.delivery_terms(new.shop_id, new.own_terms);
  if found then
    select r.fee, r.minutes into v_rush from private.rush_here(new.shop_id) r;
    new.rush_fee_paisa := coalesce(v_rush.fee, 0);
    new.rush_minutes := coalesce(v_rush.minutes, 0);
    new.delivery_fee_paisa := v_terms.fee + new.rush_fee_paisa;
    new.free_delivery_above_paisa := v_terms.free_above;
    new.min_order_paisa := v_terms.min_order;
    new.eta_minutes := v_terms.eta + new.rush_minutes;
    new.terms_by := v_terms.decided_by;
    new.locked_terms := v_terms.locked;
    new.paused_reason := v_terms.paused_reason;
    new.is_live := new.wants_live and not v_terms.paused;
  end if;
  return new;
end;
$$;

-- The dukandar's screen shows and saves their own charge, with the extra beside it; shoppers are
-- told how much of the fee is the rush hour's.
do $$
declare
  v_edit record;
  v_def text;
begin
  for v_edit in
    select * from (values
      ('public.shop_storefront(uuid)'::regprocedure,
       '''eta_minutes'', coalesce(ss.eta_minutes, 45),',
       '''eta_minutes'', coalesce(ss.eta_minutes - ss.rush_minutes, 45),
             ''rush_fee_paisa'', coalesce(ss.rush_fee_paisa, 0), ''rush_minutes'', coalesce(ss.rush_minutes, 0),'),
      ('public.shop_storefront(uuid)'::regprocedure,
       '''delivery_fee_paisa'', coalesce(ss.delivery_fee_paisa, 0),',
       '''delivery_fee_paisa'', coalesce(ss.delivery_fee_paisa - ss.rush_fee_paisa, 0),'),
      ('public.update_shop_storefront(uuid, boolean, integer, bigint, bigint, bigint, text, integer)'::regprocedure,
       'eta_minutes = coalesce(p_eta_minutes, ss.eta_minutes)',
       'eta_minutes = coalesce(p_eta_minutes + ss.rush_minutes, ss.eta_minutes)'),
      ('public.update_shop_storefront(uuid, boolean, integer, bigint, bigint, bigint, text, integer)'::regprocedure,
       'delivery_fee_paisa = coalesce(p_delivery_fee_paisa, ss.delivery_fee_paisa)',
       'delivery_fee_paisa = coalesce(p_delivery_fee_paisa + ss.rush_fee_paisa, ss.delivery_fee_paisa)'),
      ('public.storefront_shop(text)'::regprocedure,
       '''free_delivery_above_paisa'', ss.free_delivery_above_paisa,',
       '''free_delivery_above_paisa'', ss.free_delivery_above_paisa,
           ''rush_fee_paisa'', coalesce(ss.rush_fee_paisa, 0),'),
      ('public.nearby_dukans(numeric, numeric, integer)'::regprocedure,
       'ss.free_delivery_above_paisa,',
       'ss.free_delivery_above_paisa,
             coalesce(ss.rush_fee_paisa, 0) as rush_fee_paisa,')
    ) as e (fn, old, new)
  loop
    v_def := pg_get_functiondef(v_edit.fn);
    if (length(v_def) - length(replace(v_def, v_edit.old, ''))) <> length(v_edit.old) then
      raise exception 'Expected text not found once in %: %', v_edit.fn, v_edit.old;
    end if;
    execute replace(v_def, v_edit.old, v_edit.new);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 4. Order limits
-- ---------------------------------------------------------------------------------------------
-- The limits that hold for this customer.
create or replace function private.order_limits(p_customer_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select private.setting('limits')
$$;

create or replace function private.tg_order_gate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ordering jsonb;
  v_limits jsonb;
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

  -- Cash on delivery means the dukan pays for a joke order, so the team can set limits.
  v_limits := private.order_limits(new.customer_id);
  if new.subtotal_paisa > (v_limits ->> 'order_paisa')::bigint then
    raise exception 'order_too_big' using errcode = '55000', detail = v_limits ->> 'order_paisa';
  end if;
  if new.subtotal_paisa > (v_limits ->> 'first_order_paisa')::bigint and not exists (
    select 1 from public.customer_orders o
     where o.customer_id = new.customer_id and o.status = 'delivered' and o.deleted_at is null
  ) then
    raise exception 'first_order_too_big' using errcode = '55000', detail = v_limits ->> 'first_order_paisa';
  end if;
  if v_limits ->> 'open_orders' is not null and (
    select count(*) from public.customer_orders o
     where o.customer_id = new.customer_id and o.deleted_at is null
       and o.status in ('placed', 'accepted', 'packed', 'out_for_delivery')
  ) >= (v_limits ->> 'open_orders')::integer then
    raise exception 'too_many_open' using errcode = '55000', detail = v_limits ->> 'open_orders';
  end if;
  if v_limits ->> 'cancelled_orders' is not null and (
    select count(*) from public.customer_orders o
     where o.customer_id = new.customer_id and o.deleted_at is null and o.status = 'cancelled'
       and o.cancelled_by = new.customer_id and o.created_at > now() - interval '30 days'
  ) >= (v_limits ->> 'cancelled_orders')::integer then
    raise exception 'too_many_cancelled' using errcode = '55000', detail = v_limits ->> 'cancelled_orders';
  end if;
  return new;
end;
$$;

revoke all on function private.team_defaults() from public, anon, authenticated;
revoke all on function private.team_setting_spec(text) from public, anon, authenticated;
revoke all on function private.setting_spec(text) from public, anon, authenticated;
revoke all on function private.rush_here(uuid) from public, anon, authenticated;
revoke all on function private.order_limits(uuid) from public, anon, authenticated;
