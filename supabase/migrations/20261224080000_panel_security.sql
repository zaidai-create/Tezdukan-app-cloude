-- Control panel, part 12: the panel has its own lock.
--
-- Signing in opens the app. The panel opens only after the password and then a 4-digit PIN, for
-- this one sign-in, for a while. The lock is here and not only on the screen: while it is closed
-- the database treats an owner like any customer, so a stolen password, a copied token or a call
-- straight to the API finds nothing.

-- ---------------------------------------------------------------------------------------------
-- 1. What the lock remembers. In the private schema, which the API does not serve at all.
-- ---------------------------------------------------------------------------------------------
create table private.panel_pins (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  pin_hash text,
  -- For the day the PIN is forgotten: shown once, written down on paper.
  code_hash text,
  set_at timestamptz,
  fails integer not null default 0,
  lockouts integer not null default 0,
  locked_until timestamptz,
  created_at timestamptz not null default now()
);
comment on table private.panel_pins is 'PIN of each person on the team, hashed. Nobody can read it, not even through the API with the secret key.';

create table private.panel_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  -- The browser keeps a long random word in a cookie; only its hash is here.
  token_hash text not null,
  agent text,
  ip text,
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  approved_at timestamptz,
  approved_by uuid references public.profiles (id) on delete set null,
  refused_at timestamptz,
  unique (user_id, token_hash)
);
create index panel_devices_approved_by_idx on private.panel_devices (approved_by);

create table private.panel_sessions (
  -- The sign-in it belongs to: auth.sessions.id, which every token carries as session_id.
  id uuid primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  device_id uuid references private.panel_devices (id) on delete set null,
  password_at timestamptz,
  open_until timestamptz,
  fresh_until timestamptz,
  opened_at timestamptz,
  seen_at timestamptz,
  ended_at timestamptz,
  created_at timestamptz not null default now()
);
create index panel_sessions_user_id_idx on private.panel_sessions (user_id);
create index panel_sessions_device_id_idx on private.panel_sessions (device_id);

alter table private.panel_pins enable row level security;
alter table private.panel_devices enable row level security;
alter table private.panel_sessions enable row level security;
revoke all on private.panel_pins, private.panel_devices, private.panel_sessions from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------
-- 2. The owner's rules for it
-- ---------------------------------------------------------------------------------------------
do $$
declare
  v_def text;
  v_edit record;
begin
  for v_edit in
    select * from (values
      ('private.team_defaults()', '    ''riders'', jsonb_build_object(',
       '    -- When the panel locks by itself, and what employees may not do. Hours are Pakistan time.
    ''security'', jsonb_build_object(
      ''lock_minutes'', 15, ''password_hours'', 12, ''pin_minutes'', 5, ''files'', ''owners'', ''approve_devices'', false,
      ''hours_on'', false, ''hours_from'', ''08:00'', ''hours_to'', ''23:00''
    ),
    ''riders'', jsonb_build_object('),
      ('private.team_setting_spec(text)', '    when ''riders'' then ''{',
       '    when ''security'' then ''{
      "lock_minutes": {"type": "int", "min": 2, "max": 240, "required": true},
      "password_hours": {"type": "int", "min": 1, "max": 72, "required": true},
      "pin_minutes": {"type": "int", "min": 1, "max": 60, "required": true},
      "files": {"type": "choice", "options": ["owners", "desks"], "required": true},
      "approve_devices": {"type": "bool", "required": true},
      "hours_on": {"type": "bool", "required": true},
      "hours_from": {"type": "time", "required": true},
      "hours_to": {"type": "time", "required": true}
    }''::jsonb
    when ''riders'' then ''{'),
      ('private.setting_desk(text)', '    when p_key = ''money'' then ''money''',
       '    when p_key = ''money'' then ''money''
    when p_key = ''security'' then ''team''')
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

-- ---------------------------------------------------------------------------------------------
-- 3. Being on the team is one thing, having the panel open is another
-- ---------------------------------------------------------------------------------------------

-- The desks someone was given, whether or not the panel is open. For menus, alerts and roles.
create function private.team_desks(p_user uuid)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when exists (
      select 1 from public.user_roles ur where ur.user_id = p_user and ur.role = 'admin' and ur.revoked_at is null
    ) then private.all_desks() || array['team']
    else coalesce((
      select coalesce(ur.desks, array['orders', 'support'])
        from public.user_roles ur
       where ur.user_id = p_user and ur.role = 'support' and ur.revoked_at is null
    ), '{}'::text[])
  end
$$;

create function private.panel_session()
returns uuid
language sql
stable
set search_path = ''
as $$
  select private.try_uuid(auth.jwt() ->> 'session_id')
$$;

-- Is the panel open for this sign-in, right now? A sign-in that was ended elsewhere, by signing
-- out or by a new password, closes at once and not when its token runs out. A planned change
-- runs by itself; run_schedule() vouches for the person who planned it with the panel open.
create function private.panel_open()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(current_setting('tezdukan.planned', true), '') = 'on' or exists (
    select 1
      from private.panel_sessions s
      join auth.sessions a on a.id = s.id
     where s.id = private.panel_session() and s.user_id = (select auth.uid())
       and s.ended_at is null and s.open_until > now()
       and (a.not_after is null or a.not_after > now())
  )
$$;

create or replace function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.panel_open() and exists (
    select 1 from public.user_roles ur
     where ur.user_id = (select auth.uid()) and ur.role = 'admin' and ur.revoked_at is null
  )
$$;

-- The desks the caller may use now: none while the panel is locked.
create or replace function private.my_desks()
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select case when private.panel_open() then private.team_desks((select auth.uid())) else '{}'::text[] end
$$;

-- Says "locked" to a colleague and "not allowed" to everybody else.
create function private.refuse()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if cardinality(private.team_desks(auth.uid())) > 0 and not private.panel_open() then
    raise exception 'panel_locked' using errcode = '42501';
  end if;
  raise exception 'not_allowed' using errcode = '42501';
end;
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
    perform private.refuse();
  end if;
end;
$$;

create or replace function private.require_admin()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_user();
  if not private.is_admin() then
    perform private.refuse();
  end if;
end;
$$;

create or replace function private.require_staff()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_user();
  if not private.may_look_up() then
    perform private.refuse();
  end if;
end;
$$;

-- Was the PIN typed in the last few minutes? Asked before whatever could hurt most.
create function private.pin_fresh()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(current_setting('tezdukan.planned', true), '') = 'on' or (
    private.panel_open() and exists (
      select 1 from private.panel_sessions s where s.id = private.panel_session() and s.fresh_until > now()
    )
  )
$$;

create function private.require_fresh()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.pin_fresh() then
    raise exception 'pin_needed' using errcode = '42501';
  end if;
end;
$$;

-- Lists that leave the panel as a file: for owners, unless they open it to the desks.
create function private.may_take_files()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_admin()
      or (cardinality(private.my_desks()) > 0 and private.setting('security') ->> 'files' = 'desks')
$$;

-- ---------------------------------------------------------------------------------------------
-- 4. Opening it
-- ---------------------------------------------------------------------------------------------

-- When the working day of an employee ends: null without such a rule, now() outside the hours.
create function private.desk_closes(p_user uuid)
returns timestamptz
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_rule jsonb := private.setting('security');
  v_now timestamp := now() at time zone 'Asia/Karachi';
  v_from time := (v_rule ->> 'hours_from')::time;
  v_to time := (v_rule ->> 'hours_to')::time;
  v_open boolean;
begin
  if not (v_rule ->> 'hours_on')::boolean or v_from = v_to or 'team' = any (private.team_desks(p_user)) then
    return null;
  end if;
  v_open := case when v_from < v_to then v_now::time >= v_from and v_now::time < v_to
                 else v_now::time >= v_from or v_now::time < v_to end;
  if not v_open then
    return now();
  end if;
  return (v_now::date + v_to + case when v_to <= v_now::time then interval '1 day' else interval '0' end)
         at time zone 'Asia/Karachi';
end;
$$;

create function private.panel_until(p_user uuid, p_password_at timestamptz)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select least(
    now() + make_interval(mins => (r.rule ->> 'lock_minutes')::integer),
    p_password_at + make_interval(hours => (r.rule ->> 'password_hours')::integer),
    private.desk_closes(p_user)
  ) from (select private.setting('security') as rule) r
$$;

-- When this sign-in last proved the password: at sign-in (the token says so) or again since.
create function private.password_seen()
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select greatest(
    (select s.password_at from private.panel_sessions s where s.id = private.panel_session() and s.user_id = (select auth.uid())),
    (select max(to_timestamp((a.value ->> 'timestamp')::double precision))
       from jsonb_array_elements(case when jsonb_typeof(auth.jwt() -> 'amr') = 'array' then auth.jwt() -> 'amr' else '[]'::jsonb end) a
      where a.value ->> 'method' = 'password')
  )
$$;

-- What the lock screen has to ask for next.
create function private.panel_state()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_desks text[] := private.team_desks(v_uid);
  v_rule jsonb := private.setting('security');
  v_pin private.panel_pins%rowtype;
  v_row private.panel_sessions%rowtype;
  v_password timestamptz := private.password_seen();
  v_step text;
begin
  if cardinality(v_desks) = 0 then
    return jsonb_build_object('step', 'none');
  end if;
  select * into v_pin from private.panel_pins where user_id = v_uid;
  select * into v_row from private.panel_sessions where id = private.panel_session() and user_id = v_uid;
  v_step := case
    when private.panel_open() then 'open'
    when v_row.ended_at is not null or not exists (
      select 1 from auth.sessions a
       where a.id = private.panel_session() and a.user_id = v_uid and (a.not_after is null or a.not_after > now())
    ) then 'ended'
    when v_pin.locked_until > now() then 'too_many'
    when private.desk_closes(v_uid) <= now() then 'hours'
    when v_password is null or v_password <= now() - make_interval(hours => (v_rule ->> 'password_hours')::integer)
      -- A first PIN is as good as the password that made it, so that has to be typed just now.
      or (v_pin.pin_hash is null and v_password <= now() - interval '15 minutes')
    then case when exists (select 1 from auth.users u where u.id = v_uid and coalesce(u.encrypted_password, '') <> '')
              then 'password' else 'no_password' end
    when v_pin.pin_hash is null then 'new_pin'
    else 'pin'
  end;
  return jsonb_build_object(
    'step', v_step,
    'owner', 'team' = any (v_desks),
    'has_pin', v_pin.pin_hash is not null,
    'now', now(),
    'open_until', case when v_step = 'open' then v_row.open_until end,
    'fresh', private.pin_fresh(),
    'locked_until', case when v_pin.locked_until > now() then v_pin.locked_until end,
    'lock_minutes', (v_rule ->> 'lock_minutes')::integer,
    'password_hours', (v_rule ->> 'password_hours')::integer,
    'hours_from', v_rule ->> 'hours_from'
  );
end;
$$;

-- Tells owners that something about the lock wants their eyes, and the person it is about.
create function private.panel_alert(p_user uuid, p_event text, p_title text, p_mine text, p_data jsonb default '{}'::jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := private.actor_name(p_user);
  v_data jsonb := jsonb_build_object('event', p_event, 'name', v_name) || p_data;
begin
  if p_title is not null then
    perform private.notify(ur.user_id, 'system', format(p_title, v_name), null, v_data, '/admin/security?tab=team')
       from public.user_roles ur
      where ur.role = 'admin' and ur.revoked_at is null and ur.user_id <> p_user;
  end if;
  if p_mine is not null then
    perform private.notify(p_user, 'system', p_mine, null, v_data || jsonb_build_object('event', p_event || '_mine'), '/admin/security');
  end if;
end;
$$;

create function private.panel_audit(p_action text, p_user uuid, p_after jsonb default null)
returns void
language sql
security definer
set search_path = ''
as $$
  select private.audit(p_action, 'person', p_user, null, null, null, p_after,
                       jsonb_build_object('desk', 'team', 'name', private.actor_name(p_user)))
$$;

-- One wrong try. Five of them close the door for a while, longer each time.
create function private.panel_miss(p_user uuid, p_error text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pin private.panel_pins%rowtype;
begin
  update private.panel_pins set fails = fails + 1 where user_id = p_user returning * into v_pin;
  if v_pin.fails < 5 then
    return private.panel_state() || jsonb_build_object('ok', false, 'error', p_error, 'left', 5 - v_pin.fails);
  end if;
  update private.panel_pins
     set fails = 0, lockouts = lockouts + 1,
         locked_until = now() + case v_pin.lockouts when 0 then interval '15 minutes' when 1 then interval '1 hour' else interval '24 hours' end
   where user_id = p_user returning * into v_pin;
  perform private.panel_audit('security.too_many', p_user);
  perform private.panel_alert(
    p_user, 'security.too_many', 'Five wrong tries to open the control panel as %s', 'Five wrong tries to open the control panel with your account'
  );
  return private.panel_state() || jsonb_build_object('ok', false, 'error', 'too_many', 'left', 0, 'locked_until', v_pin.locked_until);
end;
$$;

-- The PIN was right: which device is this, may it, and until when.
create function private.open_panel(p_user uuid, p_device text, p_agent text, p_ip text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rule jsonb := private.setting('security');
  v_owner boolean := 'team' = any (private.team_desks(p_user));
  v_password timestamptz := private.password_seen();
  v_token text := encode(extensions.digest(
    case when char_length(coalesce(p_device, '')) >= 20 then p_device else 'session ' || private.panel_session()::text end, 'sha256'), 'hex');
  v_device private.panel_devices%rowtype;
  v_first boolean;
begin
  update private.panel_devices
     set last_at = now(), agent = coalesce(nullif(left(btrim(p_agent), 300), ''), agent), ip = coalesce(nullif(left(btrim(p_ip), 60), ''), ip)
   where user_id = p_user and token_hash = v_token returning * into v_device;
  if v_device.id is null then
    v_first := not exists (select 1 from private.panel_devices d where d.user_id = p_user);
    insert into private.panel_devices (user_id, token_hash, agent, ip, approved_at)
    values (p_user, v_token, nullif(left(btrim(p_agent), 300), ''), nullif(left(btrim(p_ip), 60), ''),
            case when v_owner or not (v_rule ->> 'approve_devices')::boolean then now() end)
    returning * into v_device;
    if v_device.approved_at is null then
      perform private.panel_audit('security.device_waiting', p_user);
      perform private.panel_alert(p_user, 'security.device_waiting', '%s wants to open the control panel on a new device', null);
    elsif not v_first then
      perform private.panel_audit('security.device_new', p_user);
      perform private.panel_alert(
        p_user, 'security.device_new', '%s opened the control panel on a new device', 'The control panel was opened on a new device with your account'
      );
    end if;
  end if;
  if v_device.refused_at is not null then
    return private.panel_state() || jsonb_build_object('ok', false, 'error', 'device_refused');
  end if;
  if v_device.approved_at is null then
    -- Without the rule nobody has to say yes any more.
    if (v_rule ->> 'approve_devices')::boolean and not v_owner then
      return private.panel_state() || jsonb_build_object('ok', false, 'error', 'device_waiting');
    end if;
    update private.panel_devices set approved_at = now() where id = v_device.id;
  end if;

  insert into private.panel_sessions as s (id, user_id, device_id, password_at, open_until, fresh_until, opened_at, seen_at)
  values (private.panel_session(), p_user, v_device.id, v_password, private.panel_until(p_user, v_password),
          now() + make_interval(mins => (v_rule ->> 'pin_minutes')::integer), now(), now())
  on conflict (id) do update
     set device_id = excluded.device_id, password_at = excluded.password_at, open_until = excluded.open_until,
         fresh_until = excluded.fresh_until, opened_at = coalesce(case when s.open_until > now() then s.opened_at end, now()), seen_at = now()
   where s.user_id = p_user and s.ended_at is null;
  return private.panel_state() || jsonb_build_object('ok', true);
end;
$$;

-- Easy to guess: 0000, 1212, 1122, 1234, a year, or the end of their own phone number.
create function private.weak_pin(p_user uuid, p_pin text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_pin ~ '^(\d)\1{3}$' or p_pin ~ '^(\d\d)\1$' or p_pin ~ '^(\d)\1(\d)\2$' or p_pin ~ '^(\d)(\d)\2\1$'
      or position(p_pin in '01234567890') > 0 or position(p_pin in '09876543210') > 0
      or p_pin ~ '^(19|20)' or p_pin in ('2580', '0852')
      or exists (select 1 from public.profiles p where p.id = p_user and right(p.phone::text, 4) = p_pin)
$$;

-- Takes the row of tries for itself, so a hundred guesses at once are counted one by one.
create function private.take_pin(p_user uuid)
returns private.panel_pins
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pin private.panel_pins%rowtype;
begin
  if cardinality(private.team_desks(p_user)) = 0 then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  insert into private.panel_pins (user_id) values (p_user) on conflict (user_id) do nothing;
  select * into v_pin from private.panel_pins where user_id = p_user for update;
  return v_pin;
end;
$$;

create function public.admin_lock()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_user();
  return private.panel_state();
end;
$$;

-- The password once more, for a sign-in that is some hours old.
create function public.admin_password(p_password text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_pin private.panel_pins := private.take_pin(v_uid);
  v_state jsonb := private.panel_state();
  v_hash text;
begin
  if v_pin.locked_until > now() then
    return v_state || jsonb_build_object('ok', false, 'error', 'too_many');
  end if;
  if v_state ->> 'step' in ('ended', 'hours', 'no_password') then
    return v_state || jsonb_build_object('ok', false, 'error', v_state ->> 'step');
  end if;
  select nullif(u.encrypted_password, '') into v_hash from auth.users u where u.id = v_uid;
  if v_hash is null or extensions.crypt(left(coalesce(p_password, ''), 72), v_hash) is distinct from v_hash then
    return private.panel_miss(v_uid, 'wrong_password');
  end if;
  insert into private.panel_sessions as s (id, user_id, password_at) values (private.panel_session(), v_uid, now())
  on conflict (id) do update set password_at = now() where s.user_id = v_uid;
  update private.panel_pins set fails = 0 where user_id = v_uid and pin_hash is null;
  return private.panel_state() || jsonb_build_object('ok', true);
end;
$$;

-- The PIN: opens the panel, or proves again who sits there.
create function public.admin_unlock(p_pin text, p_device text default null, p_agent text default null, p_ip text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_pin private.panel_pins := private.take_pin(v_uid);
  v_state jsonb := private.panel_state();
begin
  if v_pin.locked_until > now() then
    return v_state || jsonb_build_object('ok', false, 'error', 'too_many');
  end if;
  if v_state ->> 'step' not in ('open', 'pin') then
    return v_state || jsonb_build_object('ok', false, 'error', v_state ->> 'step');
  end if;
  if v_pin.pin_hash is null or extensions.crypt(coalesce(p_pin, ''), v_pin.pin_hash) is distinct from v_pin.pin_hash then
    return private.panel_miss(v_uid, 'wrong_pin');
  end if;
  update private.panel_pins set fails = 0, lockouts = 0, locked_until = null where user_id = v_uid;
  return private.open_panel(v_uid, p_device, p_agent, p_ip);
end;
$$;

-- A first PIN, another one, or a new one with the paper code. Gives back the next paper code.
create function public.admin_set_pin(
  p_pin text,
  p_old text default null,
  p_code text default null,
  p_device text default null,
  p_agent text default null,
  p_ip text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_pin private.panel_pins := private.take_pin(v_uid);
  v_state jsonb := private.panel_state();
  v_raw bytea := extensions.gen_random_bytes(12);
  v_letters constant text := '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  v_code text;
  v_answer jsonb;
begin
  if v_pin.locked_until > now() then
    return v_state || jsonb_build_object('ok', false, 'error', 'too_many');
  end if;
  if v_state ->> 'step' not in ('open', 'pin', 'new_pin') then
    return v_state || jsonb_build_object('ok', false, 'error', v_state ->> 'step');
  end if;
  if coalesce(p_pin, '') !~ '^\d{4}$' or private.weak_pin(v_uid, p_pin) then
    return v_state || jsonb_build_object('ok', false, 'error', 'weak_pin');
  end if;
  if v_pin.pin_hash is not null then
    if p_code is not null then
      -- The paper alone is not enough either: the password goes with it.
      if private.password_seen() <= now() - interval '15 minutes' then
        return v_state || jsonb_build_object('ok', false, 'error', 'password');
      end if;
      if v_pin.code_hash is null
         or extensions.crypt(upper(regexp_replace(p_code, '[^A-Za-z0-9]', '', 'g')), v_pin.code_hash) is distinct from v_pin.code_hash then
        return private.panel_miss(v_uid, 'wrong_code');
      end if;
    elsif extensions.crypt(coalesce(p_old, ''), v_pin.pin_hash) is distinct from v_pin.pin_hash then
      return private.panel_miss(v_uid, 'wrong_pin');
    end if;
    if extensions.crypt(p_pin, v_pin.pin_hash) = v_pin.pin_hash then
      return v_state || jsonb_build_object('ok', false, 'error', 'same_pin');
    end if;
  end if;

  select string_agg(substr(v_letters, get_byte(v_raw, i) % length(v_letters) + 1, 1), '' order by i) into v_code
    from generate_series(0, 11) i;
  update private.panel_pins
     set pin_hash = extensions.crypt(p_pin, extensions.gen_salt('bf', 10)),
         code_hash = extensions.crypt(v_code, extensions.gen_salt('bf', 10)),
         set_at = now(), fails = 0, lockouts = 0, locked_until = null
   where user_id = v_uid;
  -- Whoever had it open with the old PIN types the new one.
  update private.panel_sessions set open_until = now(), fresh_until = null
   where user_id = v_uid and id <> private.panel_session() and open_until > now();
  perform private.panel_audit(case when v_pin.pin_hash is null then 'security.pin_set' else 'security.pin_changed' end, v_uid);
  perform private.panel_alert(
    v_uid, 'security.pin_set', case when v_pin.pin_hash is null or p_code is not null then '%s set a new PIN for the control panel' end,
    'A new PIN was set for your control panel'
  );
  v_answer := private.open_panel(v_uid, p_device, p_agent, p_ip);
  return v_answer || jsonb_build_object('ok', true, 'opened', v_answer -> 'ok', 'code', regexp_replace(v_code, '(.{4})(.{4})(.{4})', '\1-\2-\3'));
end;
$$;

-- The person is still there: the panel stays open a little longer. An open page asks for this
-- after a tap or a key, never by itself.
create function public.admin_touch()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
begin
  update private.panel_sessions s
     set open_until = private.panel_until(v_uid, s.password_at), seen_at = now()
   where s.id = private.panel_session() and s.user_id = v_uid and s.ended_at is null and s.open_until > now();
  return private.panel_state();
end;
$$;

create function public.admin_lock_now()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_user();
  update private.panel_sessions set open_until = now(), fresh_until = null
   where id = private.panel_session() and user_id = auth.uid() and open_until > now();
  return private.panel_state();
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 5. Devices, and help for a colleague who forgot
-- ---------------------------------------------------------------------------------------------
create function private.panel_devices_of(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', d.id, 'agent', d.agent, 'ip', d.ip, 'first_at', d.first_at, 'last_at', greatest(d.last_at, s.seen_at),
           'state', case when d.refused_at is not null then 'refused' when d.approved_at is null then 'waiting'
                         when s.open then 'open' when s.signed_in then 'locked' else 'out' end,
           'here', coalesce(s.here, false)
         ) order by coalesce(s.here, false) desc, greatest(d.last_at, s.seen_at) desc), '[]'::jsonb)
    from private.panel_devices d
    left join lateral (
      select bool_or(p.open_until > now()) as open, count(a.id) > 0 as signed_in, max(p.seen_at) as seen_at,
             bool_or(p.id = private.panel_session()) as here
        from private.panel_sessions p
        join auth.sessions a on a.id = p.id and (a.not_after is null or a.not_after > now())
       where p.device_id = d.id and p.ended_at is null
    ) s on true
   where d.user_id = p_user and (d.last_at > now() - interval '90 days' or s.signed_in or d.refused_at is not null)
$$;

create function public.admin_security()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
begin
  if cardinality(private.my_desks()) = 0 then
    perform private.refuse();
  end if;
  return jsonb_build_object(
    'pin_set_at', (select p.set_at from private.panel_pins p where p.user_id = v_uid),
    'devices', private.panel_devices_of(v_uid),
    'files', private.may_take_files(),
    'team', case when private.is_admin() then (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', x.user_id, 'name', private.actor_name(x.user_id), 'phone', x.phone, 'owner', x.owner, 'me', x.user_id = v_uid,
               'pin_set_at', n.set_at, 'locked_until', case when n.locked_until > now() then n.locked_until end,
               'devices', private.panel_devices_of(x.user_id)
             ) order by x.owner desc, x.since), '[]'::jsonb)
        from (
          select ur.user_id, p.phone, bool_or(ur.role = 'admin') as owner, min(ur.created_at) as since
            from public.user_roles ur join public.profiles p on p.id = ur.user_id
           where ur.revoked_at is null group by ur.user_id, p.phone
        ) x
        left join private.panel_pins n on n.user_id = x.user_id
    ) end
  );
end;
$$;

-- Signs a device out of the panel and, as soon as its token runs out, of the app too.
create function private.end_panel(p_device uuid, p_user uuid default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ids uuid[];
begin
  with ended as (
    update private.panel_sessions s set ended_at = now(), open_until = least(s.open_until, now()), fresh_until = null
     where s.ended_at is null and (s.device_id = p_device or s.user_id = p_user) returning s.id
  ) select array_agg(id) into v_ids from ended;
  begin
    update auth.sessions set not_after = now() where id = any (v_ids);
  exception when insufficient_privilege then
    -- The panel is shut on that device either way.
    null;
  end;
  return coalesce(cardinality(v_ids), 0);
end;
$$;

create function public.admin_set_device(p_id uuid, p_do text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_device private.panel_devices%rowtype;
begin
  if cardinality(private.my_desks()) = 0 then
    perform private.refuse();
  end if;
  select * into v_device from private.panel_devices where id = p_id for update;
  if v_device.id is null or (v_device.user_id <> v_uid and not private.is_admin()) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if p_do in ('end', 'refuse') then
    if p_do = 'refuse' then
      perform private.require_desk('team');
      update private.panel_devices set refused_at = now(), approved_at = null where id = p_id;
    end if;
    perform private.end_panel(p_id);
    perform private.panel_audit('security.device_' || case p_do when 'end' then 'ended' else 'refused' end, v_device.user_id);
  elsif p_do = 'approve' then
    perform private.require_desk('team');
    perform private.require_fresh();
    update private.panel_devices set refused_at = null, approved_at = now(), approved_by = v_uid where id = p_id;
    perform private.panel_audit('security.device_approved', v_device.user_id);
    perform private.panel_alert(v_device.user_id, 'security.device_approved', null, 'Your new device may open the control panel now');
  else
    raise exception 'invalid_input' using errcode = '22023', detail = 'do';
  end if;
  return jsonb_build_object('id', p_id);
end;
$$;

create function private.forget_pin(p_user uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update private.panel_pins set pin_hash = null, code_hash = null, set_at = null, fails = 0, lockouts = 0, locked_until = null
   where user_id = p_user;
  update private.panel_sessions set open_until = now(), fresh_until = null where user_id = p_user and open_until > now();
$$;

create function public.admin_reset_pin(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_desk('team');
  perform private.require_fresh();
  if p_user_id = auth.uid() then
    raise exception 'not_yourself' using errcode = '55000';
  end if;
  if cardinality(private.team_desks(p_user_id)) = 0 then
    raise exception 'person_not_found' using errcode = 'P0002';
  end if;
  perform private.forget_pin(p_user_id);
  perform private.panel_audit('security.pin_reset', p_user_id);
  perform private.panel_alert(p_user_id, 'security.pin_reset', null, 'Choose a new PIN for the control panel: sign in again and it asks for one');
  return jsonb_build_object('id', p_user_id);
end;
$$;

-- For the only owner who lost both the PIN and the paper. Run in the SQL editor of the database:
-- select private.clear_pin('+923001234567');
create function private.clear_pin(p_phone text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.profile_id_by_phone(p_phone);
begin
  if v_user is null or cardinality(private.team_desks(v_user)) = 0 then
    return false;
  end if;
  perform private.forget_pin(v_user);
  return true;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 6. The rest of the database learns the difference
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
    'desks', to_jsonb(private.my_desks()),
    -- On the team, even while the panel is locked: the role stays in the menu, and the team goes on
    -- using the app during maintenance.
    'team', cardinality(private.team_desks((select auth.uid()))) > 0,
    'open', private.panel_open(),
    'files', private.may_take_files()
  )
$$;

do $$
declare
  v_def text;
  v_edit record;
begin
  for v_edit in
    select * from (values
      ('public.my_role_contexts()', 'case when private.is_admin() then ''admin''',
       'case when ''team'' = any (private.team_desks((select auth.uid()))) then ''admin'''),
      ('public.my_role_contexts()', 'where cardinality(private.my_desks()) > 0', 'where cardinality(private.team_desks((select auth.uid()))) > 0'),
      ('public.switch_active_context(public.app_role, uuid)', 'cardinality(private.my_desks()) > 0', 'cardinality(private.team_desks(v_uid)) > 0'),
      ('private.tg_order_gate()', 'not private.is_admin()', 'not ''team'' = any (private.team_desks(auth.uid()))'),
      -- A planned change runs without anybody there to type a PIN.
      ('private.run_schedule()', '    begin
      perform set_config(''tezdukan.audit_meta''', '    perform set_config(''tezdukan.planned'', ''on'', true);
    begin
      perform set_config(''tezdukan.audit_meta'''),
      ('private.run_schedule()', '    v_count := v_count + 1;', '    perform set_config(''tezdukan.planned'', '''', true);
    v_count := v_count + 1;'),
      ('public.admin_settings()', 'where d.key <> ''money'' or private.has_desk(''money'')',
       'where (d.key <> ''money'' or private.has_desk(''money'')) and (d.key <> ''security'' or private.has_desk(''team''))'),
      -- What could hurt most wants the PIN of the last few minutes.
      ('private.save_setting(text, jsonb)', '  perform private.require_desk(private.setting_desk(p_key));',
       '  perform private.require_desk(private.setting_desk(p_key));
  if p_key in (''security'', ''money'') then
    perform private.require_fresh();
  end if;'),
      ('private.set_team(uuid, text, text[])', '  perform private.require_desk(''team'');',
       '  perform private.require_desk(''team'');
  perform private.require_fresh();'),
      ('public.admin_new_password(uuid, boolean)', '  perform private.require_desk(''people'');',
       '  perform private.require_desk(''people'');
  perform private.require_fresh();'),
      ('public.admin_record_due(uuid, text, bigint, text, text, text, date)', '  perform private.require_desk(''money'');',
       '  perform private.require_desk(''money'');
  perform private.require_fresh();'),
      ('public.admin_void_due(uuid, text)', '  perform private.require_desk(''money'');',
       '  perform private.require_desk(''money'');
  perform private.require_fresh();'),
      ('public.admin_decide_deletion(uuid, text, text)', '  if p_status = ''completed'' then
    if exists', '  if p_status = ''completed'' then
    perform private.require_fresh();
    if exists'),
      ('public.admin_file_taken(text, integer, uuid)', '  if p_rows is null or p_rows < 0 then',
       '  if not private.may_take_files() then
    raise exception ''files_for_owners'' using errcode = ''42501'';
  end if;
  perform private.require_fresh();
  if p_rows is null or p_rows < 0 then')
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

-- Straight into the table is no way around it.
alter policy user_roles_insert_admin on public.user_roles
  with check ((select private.is_admin()) and (select private.pin_fresh()));
alter policy user_roles_update_admin on public.user_roles
  using ((select private.is_admin()) and (select private.pin_fresh()))
  with check ((select private.is_admin()) and (select private.pin_fresh()));
alter policy user_roles_delete_admin on public.user_roles
  using ((select private.is_admin()) and (select private.pin_fresh()));

-- What the panel tells the team names customers and amounts, so it is read behind the lock too.
alter policy notifications_select on public.notifications
  using (user_id = (select auth.uid()) and (link is null or link not like '/admin%' or (select private.panel_open())));

do $$
declare
  v_fn text;
begin
  foreach v_fn in array array[
    'public.admin_lock()', 'public.admin_password(text)', 'public.admin_unlock(text, text, text, text)',
    'public.admin_set_pin(text, text, text, text, text, text)', 'public.admin_touch()', 'public.admin_lock_now()',
    'public.admin_security()', 'public.admin_set_device(uuid, text)', 'public.admin_reset_pin(uuid)',
    -- Policies ask these.
    'private.panel_open()', 'private.panel_session()', 'private.pin_fresh()', 'private.team_desks(uuid)', 'private.refuse()'
  ] loop
    execute format('revoke all on function %s from public, anon', v_fn);
    execute format('grant execute on function %s to authenticated, service_role', v_fn);
  end loop;
  foreach v_fn in array array[
    'private.require_fresh()', 'private.may_take_files()', 'private.desk_closes(uuid)', 'private.panel_until(uuid, timestamptz)',
    'private.password_seen()', 'private.panel_state()', 'private.panel_alert(uuid, text, text, text, jsonb)',
    'private.panel_audit(text, uuid, jsonb)', 'private.panel_miss(uuid, text)', 'private.open_panel(uuid, text, text, text)',
    'private.weak_pin(uuid, text)', 'private.take_pin(uuid)', 'private.panel_devices_of(uuid)', 'private.end_panel(uuid, uuid)',
    'private.forget_pin(uuid)', 'private.clear_pin(text)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', v_fn);
  end loop;
end;
$$;
