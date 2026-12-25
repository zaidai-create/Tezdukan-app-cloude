-- Foundation: people, sign-in sessions, permissions, the tamper-evident event log and the job queue.
--
-- Two database roles use this schema at run time:
--   wi_app     the web server. It may call the stock functions, but only with a live sign-in token.
--   wi_worker  the camera, learning and document processes. It has no right to call a stock
--              function and no right to create a sign-in, so AI code cannot change stock.
-- Neither may write the ledger, the balances, the authorisations or the event log directly.
--
-- Nothing here needs an extension: a warehouse runs on the smallest PostgreSQL there is, and its
-- backup can be put back on any other one.

create schema if not exists wi;

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'wi_app') then create role wi_app nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'wi_worker') then create role wi_worker nologin; end if;
end $$;

-- Every business error has a stable code, so the app can show it in the reader's language.
--   WI001 not signed in      WI002 not allowed         WI003 not found        WI004 wrong state
--   WI005 bad input          WI006 not enough stock    WI007 label problem    WI008 owner approval needed
create function wi.fail(p_code text, p_message text, p_detail jsonb default null) returns void
language plpgsql as $$
begin
  raise exception using errcode = p_code, message = p_message, detail = coalesce(p_detail::text, '');
end $$;

create function wi.touch() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

-- ---------------------------------------------------------------------------------------------
-- The site. One database per warehouse: data never mixes between customers.
-- ---------------------------------------------------------------------------------------------
create table wi.site (
  id          uuid primary key default gen_random_uuid(),
  only_one    boolean not null default true unique check (only_one),
  name        text not null,
  timezone    text not null default 'Asia/Karachi',
  language    text not null default 'en',
  work_start  time not null default '09:00',
  work_end    time not null default '21:00',
  work_days   int[] not null default '{1,2,3,4,5,6}',
  settings    jsonb not null default '{}',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create trigger touch before update on wi.site for each row execute function wi.touch();

-- ---------------------------------------------------------------------------------------------
-- People and sign-in
-- ---------------------------------------------------------------------------------------------
create type wi.person_role as enum ('owner', 'supervisor', 'worker', 'viewer');

create table wi.person (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(trim(name)) between 1 and 80),
  role        wi.person_role not null,
  phone       text unique check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  language    text not null default 'en',
  pin_hash    text,
  -- A printed badge the person agrees to wear. Used instead of face recognition.
  badge_tag   int unique check (badge_tag between 0 and 199),
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  created_by  uuid references wi.person
);
create trigger touch before update on wi.person for each row execute function wi.touch();

create table wi.session (
  id           uuid primary key default gen_random_uuid(),
  person_id    uuid not null references wi.person,
  token_hash   bytea not null unique,
  device       text,
  created_at   timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  expires_at   timestamptz not null,
  revoked_at   timestamptz
);
create index session_person on wi.session (person_id);

create table wi.login_attempt (
  id         bigint generated always as identity primary key,
  person_id  uuid references wi.person,
  device     text,
  ok         boolean not null,
  at         timestamptz not null default now()
);
create index login_attempt_recent on wi.login_attempt (person_id, at desc);

create table wi.shift (
  id          uuid primary key default gen_random_uuid(),
  person_id   uuid not null references wi.person,
  started_at  timestamptz not null default now(),
  ended_at    timestamptz check (ended_at > started_at)
);
create unique index shift_one_open on wi.shift (person_id) where ended_at is null;
create index shift_time on wi.shift (started_at);

-- What each role may do. The owner can change who may do what; "changes_total" marks actions
-- that add or remove stock from the warehouse as a whole.
create table wi.action (
  name           text primary key,
  changes_total  boolean not null default false,
  about          text not null
);
insert into wi.action (name, changes_total, about) values
  ('receiving.count',    false, 'Open a delivery and count what arrived'),
  ('receiving.verify',   true,  'Approve a counted delivery so it becomes stock'),
  ('dispatch.create',    false, 'Prepare a dispatch'),
  ('dispatch.authorise', true,  'Approve goods to leave the warehouse'),
  ('dispatch.load',      false, 'Load goods against an approved dispatch'),
  ('dispatch.close',     true,  'Close a dispatch that was loaded exactly as approved'),
  ('carton.label',       false, 'Put a label on a carton that is already in stock'),
  ('carton.move',        false, 'Record where a carton is'),
  ('carton.open',        false, 'Open a carton'),
  ('carton.take',        false, 'Move pieces between cartons and the loose shelf'),
  ('stock.count',        false, 'Count stock'),
  ('stock.adjust',       true,  'Approve a count that changes stock, or enter opening stock'),
  ('stock.damage',       true,  'Write off damaged goods'),
  ('stock.return',       true,  'Record goods returned by a customer or to a supplier'),
  ('stock.reverse',      true,  'Undo a stock entry with an opposite entry'),
  ('stock.view',         false, 'See stock'),
  ('invoice.check',      false, 'Check and confirm what was read from an invoice'),
  ('finance.view',       false, 'See purchase rates, invoice totals and stock value'),
  ('payment.record',     false, 'Record a payment to a supplier'),
  ('review.answer',      false, 'Answer the questions the AI asks'),
  ('case.resolve',       false, 'Close a case'),
  ('evidence.view',      false, 'See camera pictures and clips'),
  ('catalogue.manage',   false, 'Add products, suppliers, customers and labels'),
  ('people.manage',      false, 'Add people and change what they may do'),
  ('camera.manage',      false, 'Set up cameras and zones'),
  ('model.manage',       false, 'Pause learning or go back to an earlier model'),
  ('settings.manage',    false, 'Change settings');

create table wi.permission (
  role    wi.person_role not null,
  action  text not null references wi.action,
  primary key (role, action)
);
insert into wi.permission select 'owner', name from wi.action;
insert into wi.permission select 'supervisor', unnest(array[
  'receiving.count','receiving.verify','dispatch.create','dispatch.load','dispatch.close','carton.label',
  'carton.move','carton.open','carton.take','stock.count','stock.view','invoice.check','review.answer',
  'evidence.view','catalogue.manage']);
insert into wi.permission select 'worker', unnest(array[
  'receiving.count','dispatch.load','dispatch.close','carton.label','carton.move','carton.open',
  'carton.take','stock.count','stock.view']);
insert into wi.permission select 'viewer', unnest(array['stock.view']);

-- Who holds this sign-in token. Raises when it is missing, expired, revoked or the person left.
create function wi.actor(p_token text) returns wi.person
language plpgsql stable security definer set search_path = wi, pg_temp as $$
declare v wi.person;
begin
  select p.* into v from session s join person p on p.id = s.person_id
   where s.token_hash = sha256(convert_to(coalesce(p_token, ''), 'UTF8'))
     and s.revoked_at is null and s.expires_at > now() and p.active;
  if v.id is null then perform fail('WI001', 'Please sign in again.'); end if;
  return v;
end $$;

-- What the web server may know about the holder of a token: who it is and what they may do, never the PIN.
create function wi.me(p_token text) returns jsonb
language plpgsql stable security definer set search_path = wi, pg_temp as $$
declare v person := actor(p_token);
begin
  return to_jsonb(v) - 'pin_hash' || jsonb_build_object('can', (select jsonb_agg(action order by action) from permission where role = v.role));
end $$;

create function wi.may(p_role wi.person_role, p_action text) returns boolean
language sql stable security definer set search_path = wi, pg_temp as $$
  select exists (select 1 from permission where role = p_role and action = p_action);
$$;

create function wi.require(p_token text, p_action text) returns uuid
language plpgsql stable security definer set search_path = wi, pg_temp as $$
declare v person;
begin
  v := actor(p_token);
  if not may(v.role, p_action) then
    perform fail('WI002', 'You are not allowed to do this.', jsonb_build_object('action', p_action, 'role', v.role));
  end if;
  return v.id;
end $$;

-- ---------------------------------------------------------------------------------------------
-- The digital memory: an append-only event log. Each row carries a hash of the row before it, so
-- a change to an old row breaks every hash after it. The daily report prints the latest hash.
-- ---------------------------------------------------------------------------------------------
create type wi.actor_kind as enum ('person', 'camera', 'ai', 'system');

create table wi.event (
  id            bigint primary key,   -- 1, 2, 3 … without gaps, set by the trigger below
  at            timestamptz not null default now(),
  kind          text not null,
  actor_kind    wi.actor_kind not null,
  person_id     uuid references wi.person,
  subject_type  text,
  subject_id    uuid,
  data          jsonb not null default '{}',
  prev_hash     bytea,
  hash          bytea not null,
  check ((actor_kind = 'person') = (person_id is not null))
);
create index event_at on wi.event (at desc);
create index event_kind on wi.event (kind, at desc);
create index event_person on wi.event (person_id, at desc) where person_id is not null;

create table wi.event_link (
  event_id  bigint not null references wi.event,
  type      text not null,
  id        uuid not null,
  primary key (type, id, event_id)
);
create index event_link_event on wi.event_link (event_id);

create function wi.event_digest(e wi.event) returns bytea language sql immutable as $$
  select sha256(coalesce(e.prev_hash, ''::bytea) || convert_to(jsonb_build_array(
    e.id, extract(epoch from e.at)::numeric(20,6), e.kind, e.actor_kind::text, e.person_id, e.subject_type,
    e.subject_id, e.data)::text, 'UTF8'));
$$;

create function wi.event_seal() returns trigger
language plpgsql security definer set search_path = wi, pg_temp as $$
declare v_last event;
begin
  -- One writer at a time, so the order of the chain is the order of the numbers.
  perform pg_advisory_xact_lock(7413001);
  select * into v_last from event order by id desc limit 1;
  new.at := clock_timestamp();
  new.id := coalesce(v_last.id, 0) + 1;
  new.prev_hash := v_last.hash;
  new.hash := event_digest(new);
  return new;
end $$;
create trigger seal before insert on wi.event for each row execute function wi.event_seal();

create function wi.never_changes() returns trigger language plpgsql as $$
begin
  raise exception using errcode = 'WI004', message = format('%s is a permanent record and cannot be changed.', tg_table_name);
end $$;
create trigger permanent before update or delete on wi.event for each row execute function wi.never_changes();
create trigger permanent_all before truncate on wi.event for each statement execute function wi.never_changes();
create trigger permanent before update or delete on wi.event_link for each row execute function wi.never_changes();

create function wi.event_chain_broken_at() returns bigint
language sql stable security definer set search_path = wi, pg_temp as $$
  select min(id) from (
    select e.id, e.hash = event_digest(e) as intact, e.prev_hash is not distinct from lag(e.hash) over (order by e.id) and e.id = row_number() over (order by e.id) as linked
      from event e) c
   where not (intact and linked);
$$;

-- Internal: write one event with its links. p_links is {"carton": "<uuid>", "invoice": ["<uuid>", …]}.
create function wi._event(p_kind text, p_person uuid, p_subject_type text, p_subject_id uuid,
  p_data jsonb default '{}', p_links jsonb default '{}', p_actor wi.actor_kind default null) returns bigint
language plpgsql security definer set search_path = wi, pg_temp as $$
declare v_id bigint; v_key text; v_val jsonb;
begin
  insert into event (kind, actor_kind, person_id, subject_type, subject_id, data, hash)
  values (p_kind, coalesce(p_actor, case when p_person is null then 'system'::actor_kind else 'person'::actor_kind end),
          p_person, p_subject_type, p_subject_id, coalesce(p_data, '{}'), ''::bytea)
  returning id into v_id;
  if p_subject_id is not null then
    insert into event_link values (v_id, p_subject_type, p_subject_id) on conflict do nothing;
  end if;
  for v_key, v_val in select * from jsonb_each(coalesce(p_links, '{}')) loop
    if jsonb_typeof(v_val) = 'array' then
      insert into event_link select v_id, v_key, x::uuid from jsonb_array_elements_text(v_val) x where x is not null on conflict do nothing;
    elsif jsonb_typeof(v_val) = 'string' then
      insert into event_link values (v_id, v_key, (v_val #>> '{}')::uuid) on conflict do nothing;
    end if;
  end loop;
  perform pg_notify('wi_live', json_build_object('event', v_id, 'kind', p_kind)::text);
  return v_id;
end $$;

-- What the camera, learning and document processes may write to the log. A person can never be
-- named as the actor here: only a signed-in action does that.
create function wi.event_from_machine(p_actor wi.actor_kind, p_kind text, p_subject_type text, p_subject_id uuid,
  p_data jsonb default '{}', p_links jsonb default '{}') returns bigint
language plpgsql security definer set search_path = wi, pg_temp as $$
begin
  if p_actor = 'person' then perform fail('WI002', 'A machine cannot sign as a person.'); end if;
  return _event(p_kind, null, p_subject_type, p_subject_id, p_data, p_links, p_actor);
end $$;

-- ---------------------------------------------------------------------------------------------
-- Sign-in happens inside the database. The web server never sees a stored PIN and cannot create a
-- session on its own, so even a broken web server cannot approve stock without a person's PIN.
-- ---------------------------------------------------------------------------------------------

-- PBKDF2 with HMAC-SHA-256 (RFC 8018, first 32 bytes), from functions every PostgreSQL has built in.
-- A test compares it with another program's.
create function wi._stretch(p_secret text, p_salt bytea, p_rounds int) returns bytea
language plpgsql immutable strict set search_path = pg_catalog as $$
declare
  v_key bytea := convert_to(p_secret, 'UTF8'); v_inner bytea; v_outer bytea; v_u bytea; v_sum bit(256);
begin
  if length(v_key) > 64 then v_key := sha256(v_key); end if;
  v_key := v_key || decode(repeat('00', 64 - length(v_key)), 'hex');
  v_inner := v_key; v_outer := v_key;
  for i in 0..63 loop
    v_inner := set_byte(v_inner, i, get_byte(v_key, i) # 54);
    v_outer := set_byte(v_outer, i, get_byte(v_key, i) # 92);
  end loop;
  v_u := sha256(v_outer || sha256(v_inner || p_salt || decode('00000001', 'hex')));
  v_sum := ('x' || encode(v_u, 'hex'))::bit(256);
  for i in 2..p_rounds loop
    v_u := sha256(v_outer || sha256(v_inner || v_u));
    v_sum := v_sum # ('x' || encode(v_u, 'hex'))::bit(256);
  end loop;
  return substr(bit_send(v_sum), 5);  -- the first four bytes hold the length
end $$;

-- Slow on purpose. What really protects a short PIN is that nobody but the database can read this
-- column, and that wrong PINs make the next try wait.
create function wi._pin_kept(p_pin text, p_salt text, p_rounds int) returns text language sql immutable as $$
  select format('pbkdf2-sha256$%s$%s$%s', p_rounds, p_salt, encode(wi._stretch(p_pin, decode(p_salt, 'hex'), p_rounds), 'hex'));
$$;

create function wi._pin_fits(p_pin text, p_kept text) returns boolean language sql immutable as $$
  select case when p_kept ~ '^pbkdf2-sha256\$[0-9]{1,9}\$([0-9a-f]{2})+\$[0-9a-f]{64}$'
    then p_kept = wi._pin_kept(coalesce(p_pin, ''), split_part(p_kept, '$', 3), split_part(p_kept, '$', 2)::int) else false end;
$$;

create function wi._pin_hash(p_pin text, p_role wi.person_role) returns text
language plpgsql security definer set search_path = wi, pg_temp as $$
begin
  if p_pin !~ '^[0-9]{4,12}$' then perform fail('WI005', 'A PIN is 4 to 12 digits.'); end if;
  if p_role in ('owner', 'supervisor') and length(p_pin) < 6 then perform fail('WI005', 'An owner or supervisor PIN needs at least 6 digits.'); end if;
  if p_pin ~ '^([0-9])\1+$' or position(p_pin in '01234567890123') > 0 or position(p_pin in '98765432109876') > 0 then
    perform fail('WI005', 'This PIN is too easy to guess.'); end if;
  return _pin_kept(p_pin, encode(uuid_send(gen_random_uuid()), 'hex'), 20000);
end $$;

-- Returns {"ok": true, "person": {...}} or {"ok": false, "wait": seconds}. It does not raise, so
-- that a failed attempt is remembered.
create function wi.sign_in(p_person uuid, p_pin text, p_token text, p_device text default null, p_days int default 30) returns jsonb
language plpgsql security definer set search_path = wi, pg_temp as $$
declare v person; v_bad int; v_last timestamptz; v_wait int; v_since timestamptz;
begin
  if length(coalesce(p_token, '')) < 32 then perform fail('WI005', 'The sign-in token is too short.'); end if;
  select * into v from person where id = p_person and active for update;
  select max(at) into v_since from login_attempt where person_id = p_person and ok;
  select count(*), max(at) into v_bad, v_last from login_attempt
   where person_id = p_person and not ok and at > greatest(coalesce(v_since, '-infinity'), now() - interval '1 hour');
  -- After four wrong PINs the wait doubles each time: 30 s, 1 min, 2 min … up to 15 min.
  if v_bad >= 4 then
    v_wait := ceil(extract(epoch from v_last + make_interval(secs => least(900, 30 * 2 ^ (v_bad - 4))) - now()));
    if v_wait > 0 then return jsonb_build_object('ok', false, 'wait', v_wait); end if;
  end if;
  if v.id is null or not _pin_fits(p_pin, v.pin_hash) then
    if v.id is not null then insert into login_attempt (person_id, device, ok) values (v.id, p_device, false); end if;
    return jsonb_build_object('ok', false, 'wait', 0);
  end if;
  insert into login_attempt (person_id, device, ok) values (v.id, p_device, true);
  insert into session (person_id, token_hash, device, expires_at)
  values (v.id, sha256(convert_to(p_token, 'UTF8')), left(p_device, 200), now() + make_interval(days => least(greatest(p_days, 1), 90)));
  perform _event('signed_in', v.id, 'person', v.id, jsonb_build_object('device', left(p_device, 80)));
  return jsonb_build_object('ok', true, 'person', to_jsonb(v) - 'pin_hash');
end $$;

create function wi.sign_out(p_token text) returns void
language sql security definer set search_path = wi, pg_temp as $$
  update session set revoked_at = now() where token_hash = sha256(convert_to(p_token, 'UTF8')) and revoked_at is null;
$$;

create function wi.session_seen(p_token text) returns void
language sql security definer set search_path = wi, pg_temp as $$
  update session set last_seen_at = now() where token_hash = sha256(convert_to(p_token, 'UTF8')) and last_seen_at < now() - interval '5 minutes';
$$;

-- First start only: name the site and create the owner. Works once.
create function wi.setup(p_site text, p_name text, p_pin text, p_phone text default null, p_language text default 'en') returns uuid
language plpgsql security definer set search_path = wi, pg_temp as $$
declare v uuid;
begin
  perform pg_advisory_xact_lock(7413003);
  if exists (select 1 from person) then perform fail('WI004', 'This warehouse is already set up.'); end if;
  insert into site (name, language) values (p_site, p_language);
  insert into person (name, role, phone, language, pin_hash) values (trim(p_name), 'owner', p_phone, p_language, _pin_hash(p_pin, 'owner')) returning id into v;
  perform _event('site_created', v, 'person', v, jsonb_build_object('site', p_site));
  return v;
end $$;

create function wi.person_save(p_token text, p_id uuid, p_name text, p_role wi.person_role, p_phone text default null, p_language text default 'en',
  p_badge int default null, p_active boolean default true, p_pin text default null) returns jsonb
language plpgsql security definer set search_path = wi, pg_temp as $$
declare v_by uuid := require(p_token, 'people.manage'); v person;
begin
  if p_id is null then
    if p_pin is null then perform fail('WI005', 'Set a PIN for this person.'); end if;
    insert into person (name, role, phone, language, badge_tag, active, pin_hash, created_by)
    values (trim(p_name), p_role, p_phone, p_language, p_badge, true, _pin_hash(p_pin, p_role), v_by) returning * into v;
    perform _event('person_added', v_by, 'person', v.id, jsonb_build_object('name', v.name, 'role', v.role));
  else
    update person set name = trim(p_name), role = p_role, phone = p_phone, language = p_language, badge_tag = p_badge, active = p_active,
           pin_hash = case when p_pin is null then pin_hash else _pin_hash(p_pin, p_role) end where id = p_id returning * into v;
    if v.id is null then perform fail('WI003', 'This person was not found.'); end if;
    if not exists (select 1 from person where role = 'owner' and active) then perform fail('WI005', 'At least one owner must stay.'); end if;
    if not p_active or p_pin is not null then update session set revoked_at = now() where person_id = v.id and revoked_at is null and token_hash <> sha256(convert_to(p_token, 'UTF8')); end if;
    if not p_active then update shift set ended_at = now() where person_id = v.id and ended_at is null; end if;
    perform _event('person_changed', v_by, 'person', v.id, jsonb_build_object('name', v.name, 'role', v.role, 'active', v.active, 'new_pin', p_pin is not null));
  end if;
  return to_jsonb(v) - 'pin_hash';
end $$;

create function wi.permission_set(p_token text, p_role wi.person_role, p_action text, p_allowed boolean) returns void
language plpgsql security definer set search_path = wi, pg_temp as $$
declare v_by uuid := require(p_token, 'people.manage');
begin
  if p_role = 'owner' then perform fail('WI005', 'The owner can always do everything.'); end if;
  if p_allowed then insert into permission values (p_role, p_action) on conflict do nothing;
  else delete from permission where role = p_role and action = p_action; end if;
  perform _event('permission_changed', v_by, null, null, jsonb_build_object('role', p_role, 'action', p_action, 'allowed', p_allowed));
end $$;

create function wi.shift_set(p_token text, p_person uuid, p_on boolean) returns void
language plpgsql security definer set search_path = wi, pg_temp as $$
declare v_me person := actor(p_token);
begin
  if v_me.id <> p_person and not may(v_me.role, 'people.manage') and v_me.role <> 'supervisor' then perform fail('WI002', 'You can only start or end your own shift.'); end if;
  if p_on then
    insert into shift (person_id) values (p_person) on conflict do nothing;
    if found then perform _event('shift_started', v_me.id, 'person', p_person); end if;
  else
    update shift set ended_at = now() where person_id = p_person and ended_at is null;
    if found then perform _event('shift_ended', v_me.id, 'person', p_person); end if;
  end if;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Work queue, retries for phones with weak signal, notifications
-- ---------------------------------------------------------------------------------------------
create type wi.job_state as enum ('waiting', 'running', 'done', 'failed');
create table wi.job (
  id          bigint generated always as identity primary key,
  kind        text not null,
  payload     jsonb not null default '{}',
  -- Two waiting jobs with the same key are one job.
  dedupe_key  text,
  state       wi.job_state not null default 'waiting',
  run_at      timestamptz not null default now(),
  attempts    int not null default 0,
  max_attempts int not null default 5,
  locked_at   timestamptz,
  finished_at timestamptz,
  error       text,
  created_at  timestamptz not null default now()
);
create index job_next on wi.job (run_at) where state = 'waiting';
create unique index job_dedupe on wi.job (dedupe_key) where state = 'waiting' and dedupe_key is not null;

create function wi.job_add(p_kind text, p_payload jsonb default '{}', p_dedupe text default null, p_run_at timestamptz default now())
returns void language plpgsql security definer set search_path = wi, pg_temp as $$
begin
  insert into job (kind, payload, dedupe_key, run_at) values (p_kind, p_payload, p_dedupe, p_run_at)
  on conflict (dedupe_key) where state = 'waiting' and dedupe_key is not null do nothing;
  perform pg_notify('wi_jobs', p_kind);
end $$;

-- A phone that lost signal repeats its request with the same key and gets the first answer back.
create table wi.request (
  key         uuid primary key,
  person_id   uuid references wi.person,
  path        text not null,
  response    jsonb,
  created_at  timestamptz not null default now()
);

create table wi.notification (
  id          uuid primary key default gen_random_uuid(),
  person_id   uuid not null references wi.person,
  kind        text not null,
  data        jsonb not null default '{}',
  link        text,
  created_at  timestamptz not null default now(),
  read_at     timestamptz
);
create index notification_person on wi.notification (person_id, created_at desc);

create table wi.push_subscription (
  endpoint    text primary key,
  person_id   uuid not null references wi.person,
  keys        jsonb not null,
  created_at  timestamptz not null default now(),
  failed_at   timestamptz
);

create sequence wi.receiving_no;
create sequence wi.dispatch_no;
create sequence wi.invoice_no;
create function wi.code(p_prefix text, p_n bigint) returns text language sql immutable as $$
  select p_prefix || '-' || lpad(p_n::text, greatest(4, length(p_n::text)), '0');
$$;
