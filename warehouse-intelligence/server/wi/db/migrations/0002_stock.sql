-- Products, places, cartons and the stock ledger.
--
-- Stock is kept in pieces, double-entry. A carton is an account that holds pieces, so carton stock
-- and piece stock can never disagree: opening a carton moves pieces between accounts, it does not
-- "adjust" anything. Every posting needs an authorisation given by a signed-in person.

create table wi.supplier (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique,
  phone       text,
  tax_no      text,
  address     text,
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  created_by  uuid references wi.person
);
create trigger touch before update on wi.supplier for each row execute function wi.touch();

create table wi.customer (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique,
  phone       text,
  address     text,
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  created_by  uuid references wi.person
);
create trigger touch before update on wi.customer for each row execute function wi.touch();

create type wi.zone_kind as enum ('gate', 'receiving', 'storage', 'opening', 'dispatch', 'office', 'other');
create table wi.zone (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique,
  kind        wi.zone_kind not null default 'storage',
  -- Shape on the floor plan, points in metres: [[x,y],…]
  floor       jsonb,
  -- Badges and place signs share one tag family: 0 to 199 are people, 200 to 586 are places.
  place_tag   int unique check (place_tag between 200 and 586),
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create trigger touch before update on wi.zone for each row execute function wi.touch();

create table wi.product (
  id                uuid primary key default gen_random_uuid(),
  name              text not null,
  brand             text,
  category          text,
  pieces_per_carton int check (pieces_per_carton between 1 and 10000),
  -- true: every carton gets its own label and history. false: cartons are only counted.
  label_cartons     boolean not null default true,
  low_stock_pieces  int check (low_stock_pieces >= 0),
  sale_price_paisa  bigint check (sale_price_paisa >= 0),
  home_zone_id      uuid references wi.zone,
  active            boolean not null default true,
  search            text generated always as (lower(name || ' ' || coalesce(brand, ''))) stored,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  created_by        uuid references wi.person
);
create unique index product_name on wi.product (lower(name), lower(coalesce(brand, '')));
create index product_search on wi.product using gin (search wi.gin_trgm_ops);
create trigger touch before update on wi.product for each row execute function wi.touch();

-- A barcode stands for one piece, or for a whole carton of N pieces.
create table wi.barcode (
  code        text primary key,
  product_id  uuid not null references wi.product,
  pieces      int not null default 1 check (pieces > 0),
  created_at  timestamptz not null default now(),
  created_by  uuid references wi.person
);
create index barcode_product on wi.barcode (product_id);

-- What a supplier calls a product on paper. Learned only from a person's answer.
create table wi.product_alias (
  id            uuid primary key default gen_random_uuid(),
  supplier_id   uuid references wi.supplier,
  text_norm     text not null,
  product_id    uuid not null references wi.product,
  pack_size     int check (pack_size > 0),
  confirmed_by  uuid not null references wi.person,
  confirmed_at  timestamptz not null default now(),
  times_used    int not null default 0,
  unique nulls not distinct (supplier_id, text_norm)
);
create index alias_trgm on wi.product_alias using gin (text_norm wi.gin_trgm_ops);

-- ---------------------------------------------------------------------------------------------
-- Labels and cartons
-- ---------------------------------------------------------------------------------------------
create sequence wi.label_no;

-- Check digit (Luhn), so a mistyped code is refused instead of hitting the wrong carton.
create function wi.label_code(n bigint) returns text language plpgsql immutable as $$
declare s text := lpad(n::text, greatest(6, length(n::text)), '0'); t int := 0; d int; i int;
begin
  for i in 1..length(s) loop
    d := substr(s, length(s) - i + 1, 1)::int;
    if i % 2 = 1 then d := d * 2; if d > 9 then d := d - 9; end if; end if;
    t := t + d;
  end loop;
  return 'C-' || s || '-' || ((10 - t % 10) % 10);
end $$;

create table wi.label (
  code        text primary key,
  -- Number of the AprilTag printed on the label (family tagStandard41h12: 0 to 2114). A camera can
  -- read it from much further away than a QR code. Numbers are used again after a carton leaves.
  tag         int check (tag between 0 and 2114),
  batch       uuid not null,
  printed_at  timestamptz not null default now(),
  printed_by  uuid references wi.person,
  used_at     timestamptz,
  void_at     timestamptz
);
create index label_batch on wi.label (batch);

create type wi.carton_state as enum ('arriving', 'sealed', 'open', 'empty', 'dispatched', 'returned', 'void');
create table wi.carton (
  id            uuid primary key default gen_random_uuid(),
  code          text not null unique references wi.label,
  tag           int check (tag between 0 and 2114),
  product_id    uuid not null references wi.product,
  pack_size     int not null check (pack_size > 0),
  state         wi.carton_state not null,
  supplier_id   uuid references wi.supplier,
  receiving_id  uuid,
  -- Where a person last recorded it.
  zone_id       uuid references wi.zone,
  zone_at       timestamptz,
  zone_by       uuid references wi.person,
  -- Where a camera last read its label. A sighting, not a record: shown next to the zone above.
  seen_zone_id  uuid references wi.zone,
  seen_camera   uuid,
  seen_at       timestamptz,
  counted_at    timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  created_by    uuid not null references wi.person
);
create unique index carton_tag_active on wi.carton (tag) where state in ('arriving', 'sealed', 'open', 'empty');
create index carton_product on wi.carton (product_id, state);
create index carton_receiving on wi.carton (receiving_id);
create index carton_zone on wi.carton (zone_id) where state in ('sealed', 'open');
create trigger touch before update on wi.carton for each row execute function wi.touch();

create table wi.carton_move (
  id            bigint generated always as identity primary key,
  carton_id     uuid not null references wi.carton,
  at            timestamptz not null default now(),
  from_zone_id  uuid references wi.zone,
  to_zone_id    uuid references wi.zone,
  why           text not null check (why in ('received', 'scanned', 'dispatched', 'returned')),
  person_id     uuid not null references wi.person,
  movement_id   uuid
);
create index carton_move_carton on wi.carton_move (carton_id, at desc);

-- ---------------------------------------------------------------------------------------------
-- The ledger
-- ---------------------------------------------------------------------------------------------
create type wi.account as enum (
  'supplier', 'customer', 'adjustment',   -- outside the warehouse; may go below zero
  'damaged',                              -- written off
  'bulk',                                 -- sealed cartons without a label, by pack size
  'carton',                               -- inside one labelled carton
  'loose');                               -- single pieces on the shelf
create type wi.tx_kind as enum (
  'opening', 'receive', 'label', 'open', 'take', 'dispatch', 'adjust', 'damage', 'return_in', 'return_out', 'reverse');

create table wi.authorisation (
  id            uuid primary key default gen_random_uuid(),
  action        text not null references wi.action,
  subject_type  text not null,
  subject_id    uuid,
  person_id     uuid not null references wi.person,
  session_id    uuid not null references wi.session,
  details       jsonb not null default '{}',
  granted_at    timestamptz not null default now()
);
create index authorisation_subject on wi.authorisation (subject_type, subject_id);
create trigger permanent before update or delete on wi.authorisation for each row execute function wi.never_changes();

create table wi.ledger_tx (
  id                bigint generated always as identity primary key,
  kind              wi.tx_kind not null,
  at                timestamptz not null default now(),
  authorisation_id  uuid not null unique references wi.authorisation,
  subject_type      text,
  subject_id        uuid,
  reverses          bigint unique references wi.ledger_tx,
  note              text
);
create index ledger_tx_at on wi.ledger_tx (at desc);
create index ledger_tx_subject on wi.ledger_tx (subject_type, subject_id);
create trigger permanent before update or delete on wi.ledger_tx for each row execute function wi.never_changes();

create table wi.ledger_entry (
  id          bigint generated always as identity primary key,
  tx_id       bigint not null references wi.ledger_tx,
  product_id  uuid not null references wi.product,
  account     wi.account not null,
  carton_id   uuid references wi.carton,
  pack_size   int check (pack_size > 0),
  pieces      int not null check (pieces <> 0),
  check ((account = 'carton') = (carton_id is not null)),
  check ((account = 'bulk') = (pack_size is not null)),
  check (account <> 'bulk' or pieces % pack_size = 0)
);
create index ledger_entry_tx on wi.ledger_entry (tx_id);
create index ledger_entry_product on wi.ledger_entry (product_id, account);
create index ledger_entry_carton on wi.ledger_entry (carton_id) where carton_id is not null;
create trigger permanent before update or delete on wi.ledger_entry for each row execute function wi.never_changes();
create trigger permanent_all before truncate on wi.ledger_entry for each statement execute function wi.never_changes();

create table wi.balance (
  product_id  uuid not null references wi.product,
  account     wi.account not null,
  carton_id   uuid references wi.carton,
  pack_size   int,
  pieces      int not null default 0,
  updated_at  timestamptz not null default now(),
  unique nulls not distinct (product_id, account, carton_id, pack_size),
  constraint not_enough_stock check (account in ('supplier', 'customer', 'adjustment') or pieces >= 0)
);
create index balance_carton on wi.balance (carton_id) where carton_id is not null;

create function wi.balance_apply() returns trigger
language plpgsql security definer set search_path = wi, pg_temp as $$
begin
  -- Two steps, because an "insert … on conflict" would test the check on the difference alone.
  insert into balance (product_id, account, carton_id, pack_size) values (new.product_id, new.account, new.carton_id, new.pack_size)
  on conflict do nothing;
  update balance set pieces = pieces + new.pieces, updated_at = now()
   where product_id = new.product_id and account = new.account
     and carton_id is not distinct from new.carton_id and pack_size is not distinct from new.pack_size;
  return null;
exception when check_violation then
  perform fail('WI006', 'There is not enough stock for this.', jsonb_build_object(
    'product', new.product_id, 'account', new.account, 'carton', new.carton_id, 'pieces', new.pieces));
  return null;
end $$;
create trigger apply after insert on wi.ledger_entry for each row execute function wi.balance_apply();

create function wi.tx_must_balance() returns trigger language plpgsql set search_path = wi, pg_temp as $$
begin
  if exists (select 1 from ledger_entry where tx_id = new.tx_id group by product_id having sum(pieces) <> 0) then
    raise exception using errcode = 'WI005', message = 'A stock entry must take from one place exactly what it adds to another.';
  end if;
  return null;
end $$;
create constraint trigger balanced after insert on wi.ledger_entry deferrable initially deferred
  for each row execute function wi.tx_must_balance();

-- Internal. The only way an authorisation comes into being: a live sign-in with the right to do it.
create function wi._authorise(p_token text, p_action text, p_subject_type text, p_subject_id uuid, p_details jsonb default '{}')
returns uuid language plpgsql security definer set search_path = wi, pg_temp as $$
declare v_person uuid; v_id uuid;
begin
  v_person := require(p_token, p_action);
  insert into authorisation (action, subject_type, subject_id, person_id, session_id, details)
  select p_action, p_subject_type, p_subject_id, v_person, s.id, coalesce(p_details, '{}')
    from session s where s.token_hash = sha256(convert_to(p_token, 'UTF8'))
  returning id into v_id;
  return v_id;
end $$;

-- Internal. p_entries: [{"product": uuid, "account": "bulk", "pack": 24, "carton": uuid, "pieces": -24}, …]
create function wi._post(p_kind wi.tx_kind, p_auth uuid, p_subject_type text, p_subject_id uuid, p_entries jsonb,
  p_note text default null, p_reverses bigint default null) returns bigint
language plpgsql security definer set search_path = wi, pg_temp as $$
declare v_tx bigint;
begin
  insert into ledger_tx (kind, authorisation_id, subject_type, subject_id, note, reverses)
  values (p_kind, p_auth, p_subject_type, p_subject_id, nullif(trim(p_note), ''), p_reverses) returning id into v_tx;
  insert into ledger_entry (tx_id, product_id, account, carton_id, pack_size, pieces)
  select v_tx, (e->>'product')::uuid, (e->>'account')::account, (e->>'carton')::uuid, (e->>'pack')::int, (e->>'pieces')::int
    from jsonb_array_elements(p_entries) with ordinality x(e, n)
   where (e->>'pieces')::int <> 0 order by n;
  if not found then perform fail('WI005', 'There is nothing to record.'); end if;
  return v_tx;
end $$;

create function wi._entry(p_product uuid, p_account wi.account, p_pieces int, p_carton uuid default null, p_pack int default null)
returns jsonb language sql immutable as $$
  select jsonb_build_object('product', p_product, 'account', p_account, 'pieces', p_pieces, 'carton', p_carton, 'pack', p_pack);
$$;

create function wi.carton_pieces(p_carton uuid) returns int
language sql stable security definer set search_path = wi, pg_temp as $$
  select coalesce(sum(pieces), 0)::int from balance where carton_id = p_carton;
$$;

-- ---------------------------------------------------------------------------------------------
-- What people do with cartons
-- ---------------------------------------------------------------------------------------------
create function wi.labels_print(p_token text, p_count int) returns setof wi.label
language plpgsql security definer set search_path = wi, pg_temp as $$
declare v_person uuid; v_batch uuid := gen_random_uuid();
begin
  v_person := require(p_token, 'catalogue.manage');
  if p_count not between 1 and 1000 then perform fail('WI005', 'Print between 1 and 1000 labels at a time.'); end if;
  perform pg_advisory_xact_lock(7413002);
  return query
  with free as (
    -- Tag numbers not on a carton in the warehouse and not on an unused printed label; longest unused first.
    select t.tag, row_number() over (order by (select max(l.printed_at) from label l where l.tag = t.tag) nulls first, t.tag) n
      from generate_series(0, 2114) t(tag)
     where not exists (select 1 from carton c where c.tag = t.tag and c.state in ('arriving', 'sealed', 'open', 'empty'))
       and not exists (select 1 from label l where l.tag = t.tag and l.used_at is null and l.void_at is null)
  )
  insert into label (code, tag, batch, printed_by)
  select label_code(nextval('label_no')), f.tag, v_batch, v_person
    from generate_series(1, p_count) g(n) left join free f on f.n = g.n order by g.n
  returning *;
  perform _event('labels_printed', v_person, null, null, jsonb_build_object('count', p_count, 'batch', v_batch));
end $$;

-- Accepts what a phone or a hand may send: "C-000123-4", "c0001234", "WI:C-000123-4".
create function wi.label_clean(p_code text) returns text language plpgsql immutable set search_path = wi, pg_temp as $$
declare d text := regexp_replace(upper(coalesce(p_code, '')), '[^0-9]', '', 'g'); v text;
begin
  if length(d) < 7 or length(d) > 16 then return null; end if;
  v := label_code(left(d, length(d) - 1)::bigint);
  return case when right(v, 1) = right(d, 1) then v end;
end $$;

create function wi._carton_by_code(p_code text) returns wi.carton
language plpgsql security definer set search_path = wi, pg_temp as $$
declare v carton; v_code text := label_clean(p_code);
begin
  if v_code is null then perform fail('WI007', 'This is not a carton label. Check the number.', jsonb_build_object('code', p_code)); end if;
  select * into v from carton where code = v_code for update;
  if v.id is null then perform fail('WI003', 'No carton has this label yet.', jsonb_build_object('code', v_code)); end if;
  return v;
end $$;

-- Internal: take a printed label and create the carton it goes on.
create function wi._carton_create(p_code text, p_product uuid, p_pack int, p_state wi.carton_state, p_person uuid,
  p_supplier uuid default null, p_receiving uuid default null, p_zone uuid default null) returns wi.carton
language plpgsql security definer set search_path = wi, pg_temp as $$
declare v_code text := label_clean(p_code); l label; v carton;
begin
  if v_code is null then perform fail('WI007', 'This is not a carton label. Check the number.', jsonb_build_object('code', p_code)); end if;
  select * into l from label where code = v_code for update;
  if l.code is null then perform fail('WI007', 'This label was not printed by this system.', jsonb_build_object('code', v_code)); end if;
  if l.void_at is not null then perform fail('WI007', 'This label was cancelled.', jsonb_build_object('code', v_code)); end if;
  if l.used_at is not null then perform fail('WI007', 'This label is already on a carton.', jsonb_build_object('code', v_code)); end if;
  insert into carton (code, tag, product_id, pack_size, state, supplier_id, receiving_id, zone_id, zone_at, zone_by, created_by)
  values (v_code, l.tag, p_product, p_pack, p_state, p_supplier, p_receiving, p_zone,
          case when p_zone is not null then now() end, case when p_zone is not null then p_person end, p_person)
  returning * into v;
  update label set used_at = now() where code = v_code;
  return v;
end $$;

create function wi._carton_place(p_carton uuid, p_zone uuid, p_why text, p_person uuid) returns void
language plpgsql security definer set search_path = wi, pg_temp as $$
begin
  insert into carton_move (carton_id, from_zone_id, to_zone_id, why, person_id)
  select id, zone_id, p_zone, p_why, p_person from carton where id = p_carton;
  update carton set zone_id = p_zone, zone_at = now(), zone_by = p_person where id = p_carton;
end $$;

-- Label a sealed carton that is already in stock.
create function wi.carton_label(p_token text, p_code text, p_product uuid, p_pack int, p_zone uuid default null) returns wi.carton
language plpgsql security definer set search_path = wi, pg_temp as $$
declare v_auth uuid; v_person uuid := require(p_token, 'carton.label'); c carton;
begin
  c := _carton_create(p_code, p_product, p_pack, 'sealed', v_person, null, null, null);
  v_auth := _authorise(p_token, 'carton.label', 'carton', c.id, jsonb_build_object('pack', p_pack));
  perform _post('label', v_auth, 'carton', c.id, jsonb_build_array(
    _entry(p_product, 'bulk', -p_pack, null, p_pack), _entry(p_product, 'carton', p_pack, c.id)));
  if p_zone is not null then perform _carton_place(c.id, p_zone, 'scanned', v_person); end if;
  perform _event('carton_labelled', v_person, 'carton', c.id, jsonb_build_object('pieces', p_pack), jsonb_build_object('product', p_product));
  select * into c from carton where id = c.id;
  return c;
end $$;

create function wi.carton_move_to(p_token text, p_code text, p_zone uuid) returns wi.carton
language plpgsql security definer set search_path = wi, pg_temp as $$
declare v_person uuid := require(p_token, 'carton.move'); c carton := _carton_by_code(p_code); v_from uuid := c.zone_id;
begin
  if c.state not in ('sealed', 'open', 'empty', 'arriving') then
    perform fail('WI004', 'This carton is no longer in the warehouse.', jsonb_build_object('code', c.code, 'state', c.state)); end if;
  if not exists (select 1 from zone where id = p_zone and active) then perform fail('WI003', 'This place does not exist.'); end if;
  if c.zone_id is distinct from p_zone then
    perform _carton_place(c.id, p_zone, 'scanned', v_person);
    perform _event('carton_moved', v_person, 'carton', c.id, jsonb_build_object('from', v_from, 'to', p_zone), jsonb_build_object('product', c.product_id));
  end if;
  select * into c from carton where id = c.id;
  return c;
end $$;

create function wi.carton_open(p_token text, p_code text) returns wi.carton
language plpgsql security definer set search_path = wi, pg_temp as $$
declare v_person uuid := require(p_token, 'carton.open'); c carton := _carton_by_code(p_code);
begin
  if c.state <> 'sealed' then perform fail('WI004', 'Only a sealed carton can be opened.', jsonb_build_object('code', c.code, 'state', c.state)); end if;
  update carton set state = 'open' where id = c.id returning * into c;
  perform _event('carton_opened', v_person, 'carton', c.id, jsonb_build_object('pieces', carton_pieces(c.id)), jsonb_build_object('product', c.product_id));
  return c;
end $$;

-- Open sealed cartons that have no label: their pieces go to the loose shelf.
create function wi.bulk_open(p_token text, p_product uuid, p_pack int, p_cartons int default 1) returns bigint
language plpgsql security definer set search_path = wi, pg_temp as $$
declare v_auth uuid; v_tx bigint;
begin
  if p_cartons < 1 then perform fail('WI005', 'Enter how many cartons were opened.'); end if;
  v_auth := _authorise(p_token, 'carton.open', 'product', p_product, jsonb_build_object('pack', p_pack, 'cartons', p_cartons));
  v_tx := _post('open', v_auth, 'product', p_product, jsonb_build_array(
    _entry(p_product, 'bulk', -p_pack * p_cartons, null, p_pack), _entry(p_product, 'loose', p_pack * p_cartons)));
  perform _event('cartons_opened', (select person_id from authorisation where id = v_auth), 'product', p_product,
    jsonb_build_object('cartons', p_cartons, 'pack', p_pack, 'tx', v_tx));
  return v_tx;
end $$;

-- Move pieces out of an open carton: to the loose shelf, or into another open carton. A negative
-- p_pieces puts loose pieces back into the carton.
create function wi.carton_take(p_token text, p_code text, p_pieces int, p_product uuid default null, p_to_code text default null) returns wi.carton
language plpgsql security definer set search_path = wi, pg_temp as $$
declare v_auth uuid; v_tx bigint; c carton := _carton_by_code(p_code); d carton; v_product uuid := coalesce(p_product, c.product_id); v_left int;
begin
  if c.state not in ('open', 'empty') then perform fail('WI004', 'Open the carton first.', jsonb_build_object('code', c.code, 'state', c.state)); end if;
  if p_pieces = 0 then perform fail('WI005', 'Enter how many pieces.'); end if;
  if p_to_code is not null then
    d := _carton_by_code(p_to_code);
    if d.id = c.id then perform fail('WI005', 'Choose a different carton.'); end if;
    if d.state not in ('open', 'empty') then perform fail('WI004', 'Open the other carton first.', jsonb_build_object('code', d.code)); end if;
    if p_pieces < 0 then perform fail('WI005', 'Enter how many pieces.'); end if;
  end if;
  v_auth := _authorise(p_token, 'carton.take', 'carton', c.id, jsonb_build_object('pieces', p_pieces, 'to', coalesce(d.code, 'loose')));
  -- Take first, then add, so the check on "not enough" speaks about the right place.
  v_tx := _post('take', v_auth, 'carton', c.id, case
    when d.id is not null then jsonb_build_array(_entry(v_product, 'carton', -p_pieces, c.id), _entry(v_product, 'carton', p_pieces, d.id))
    when p_pieces > 0 then jsonb_build_array(_entry(v_product, 'carton', -p_pieces, c.id), _entry(v_product, 'loose', p_pieces))
    else jsonb_build_array(_entry(v_product, 'loose', p_pieces), _entry(v_product, 'carton', -p_pieces, c.id)) end);
  v_left := carton_pieces(c.id);
  update carton set state = case when v_left = 0 then 'empty' else 'open' end::carton_state where id = c.id returning * into c;
  if d.id is not null then update carton set state = 'open' where id = d.id and state = 'empty'; end if;
  perform _event('pieces_taken', (select person_id from authorisation where id = v_auth), 'carton', c.id,
    jsonb_build_object('pieces', p_pieces, 'left', v_left, 'to', d.code, 'tx', v_tx),
    jsonb_strip_nulls(jsonb_build_object('product', v_product, 'carton', d.id)));
  return c;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Opening stock, damage, returns, counts, undo
-- ---------------------------------------------------------------------------------------------
create function wi.stock_opening(p_token text, p_product uuid, p_pack int, p_cartons int, p_loose int) returns bigint
language plpgsql security definer set search_path = wi, pg_temp as $$
declare v_auth uuid; v_tx bigint; v_all int := coalesce(p_pack, 0) * coalesce(p_cartons, 0) + coalesce(p_loose, 0);
begin
  if coalesce(p_cartons, 0) < 0 or coalesce(p_loose, 0) < 0 then perform fail('WI005', 'Stock cannot be less than zero.'); end if;
  v_auth := _authorise(p_token, 'stock.adjust', 'product', p_product, jsonb_build_object('pack', p_pack, 'cartons', p_cartons, 'loose', p_loose));
  v_tx := _post('opening', v_auth, 'product', p_product, jsonb_build_array(
    _entry(p_product, 'adjustment', -v_all),
    _entry(p_product, 'bulk', coalesce(p_pack * p_cartons, 0), null, p_pack), _entry(p_product, 'loose', coalesce(p_loose, 0))));
  perform _event('opening_stock', (select person_id from authorisation where id = v_auth), 'product', p_product,
    jsonb_build_object('pack', p_pack, 'cartons', p_cartons, 'loose', p_loose, 'tx', v_tx));
  return v_tx;
end $$;

create function wi._from(p_product uuid, p_code text, p_pack int, p_pieces int) returns jsonb
language plpgsql security definer set search_path = wi, pg_temp as $$
declare c carton;
begin
  if p_code is not null then c := _carton_by_code(p_code); return _entry(p_product, 'carton', -p_pieces, c.id); end if;
  if p_pack is not null then return _entry(p_product, 'bulk', -p_pieces, null, p_pack); end if;
  return _entry(p_product, 'loose', -p_pieces);
end $$;

create function wi.stock_damage(p_token text, p_product uuid, p_pieces int, p_note text, p_code text default null, p_pack int default null) returns bigint
language plpgsql security definer set search_path = wi, pg_temp as $$
declare v_auth uuid; v_tx bigint; c carton;
begin
  if p_pieces < 1 then perform fail('WI005', 'Enter how many pieces.'); end if;
  if nullif(trim(p_note), '') is null then perform fail('WI005', 'Say what happened to the goods.'); end if;
  if p_code is not null then c := _carton_by_code(p_code); end if;
  v_auth := _authorise(p_token, 'stock.damage', coalesce(case when c.id is not null then 'carton' end, 'product'), coalesce(c.id, p_product),
    jsonb_build_object('pieces', p_pieces, 'note', p_note));
  v_tx := _post('damage', v_auth, 'product', p_product, jsonb_build_array(
    _from(p_product, p_code, p_pack, p_pieces), _entry(p_product, 'damaged', p_pieces)), p_note);
  if c.id is not null then
    update carton set state = case when carton_pieces(id) = 0 then 'empty' else 'open' end::carton_state where id = c.id and state in ('sealed', 'open');
  end if;
  perform _event('stock_damaged', (select person_id from authorisation where id = v_auth), 'product', p_product,
    jsonb_build_object('pieces', p_pieces, 'note', p_note, 'tx', v_tx), jsonb_strip_nulls(jsonb_build_object('carton', c.id)));
  return v_tx;
end $$;

-- Goods a customer brings back go to the loose shelf or to unlabelled cartons; goods returned to a
-- supplier leave from wherever they are.
create function wi.stock_return(p_token text, p_direction text, p_product uuid, p_pieces int, p_note text,
  p_pack int default null, p_code text default null, p_party uuid default null) returns bigint
language plpgsql security definer set search_path = wi, pg_temp as $$
declare v_auth uuid; v_tx bigint; v_in boolean := p_direction = 'in'; c carton;
begin
  if p_direction not in ('in', 'out') then perform fail('WI005', 'Choose returned by a customer or to a supplier.'); end if;
  if p_pieces < 1 then perform fail('WI005', 'Enter how many pieces.'); end if;
  v_auth := _authorise(p_token, 'stock.return', 'product', p_product, jsonb_build_object('direction', p_direction, 'pieces', p_pieces, 'note', p_note, 'party', p_party));
  if p_code is not null and not v_in then c := _carton_by_code(p_code); end if;
  v_tx := _post(case when v_in then 'return_in' else 'return_out' end::tx_kind, v_auth, 'product', p_product, case when v_in
    then jsonb_build_array(_entry(p_product, 'customer', -p_pieces),
           case when p_pack is null then _entry(p_product, 'loose', p_pieces) else _entry(p_product, 'bulk', p_pieces, null, p_pack) end)
    else jsonb_build_array(_from(p_product, p_code, p_pack, p_pieces), _entry(p_product, 'supplier', p_pieces)) end, p_note);
  if c.id is not null and carton_pieces(c.id) = 0 then update carton set state = 'returned' where id = c.id; end if;
  perform _event(case when v_in then 'customer_return' else 'supplier_return' end, (select person_id from authorisation where id = v_auth), 'product', p_product,
    jsonb_build_object('pieces', p_pieces, 'note', p_note, 'tx', v_tx),
    jsonb_strip_nulls(jsonb_build_object('carton', c.id, case when v_in then 'customer' else 'supplier' end, p_party)));
  return v_tx;
end $$;

-- A count is a claim by the person who counted. Stock changes only when someone allowed to approve
-- the difference does so. The counter is not shown the expected number.
create type wi.count_state as enum ('asked', 'counted', 'agreed', 'approved', 'rejected');
create table wi.stock_count (
  id            uuid primary key default gen_random_uuid(),
  product_id    uuid not null references wi.product,
  carton_id     uuid references wi.carton,
  account       wi.account not null check (account in ('bulk', 'carton', 'loose')),
  pack_size     int,
  reason        text not null default 'asked',
  state         wi.count_state not null default 'asked',
  expected      int,
  counted       int check (counted >= 0),
  counted_by    uuid references wi.person,
  counted_at    timestamptz,
  decided_by    uuid references wi.person,
  decided_at    timestamptz,
  tx_id         bigint references wi.ledger_tx,
  created_at    timestamptz not null default now(),
  check ((account = 'carton') = (carton_id is not null)),
  check ((account = 'bulk') = (pack_size is not null))
);
create index stock_count_open on wi.stock_count (created_at) where state in ('asked', 'counted');
create unique index stock_count_one on wi.stock_count (product_id, account, coalesce(carton_id, '00000000-0000-0000-0000-000000000000'), coalesce(pack_size, 0))
  where state in ('asked', 'counted');

-- Machines and people may ask for a count: asking changes nothing.
create function wi.count_ask(p_product uuid, p_account wi.account, p_carton uuid, p_pack int, p_reason text) returns uuid
language plpgsql security definer set search_path = wi, pg_temp as $$
declare v uuid;
begin
  insert into stock_count (product_id, account, carton_id, pack_size, reason) values (p_product, p_account, p_carton, p_pack, p_reason)
  on conflict do nothing returning id into v;
  return v;
end $$;

create function wi.count_enter(p_token text, p_count uuid, p_pieces int) returns wi.stock_count
language plpgsql security definer set search_path = wi, pg_temp as $$
declare v_person uuid := require(p_token, 'stock.count'); k stock_count; v_now int;
begin
  select * into k from stock_count where id = p_count for update;
  if k.id is null then perform fail('WI003', 'This count was not found.'); end if;
  if k.state not in ('asked', 'counted') then perform fail('WI004', 'This count is already finished.'); end if;
  if p_pieces is null or p_pieces < 0 then perform fail('WI005', 'Enter how many pieces you counted.'); end if;
  if k.account = 'bulk' and p_pieces % k.pack_size <> 0 then perform fail('WI005', 'Count full cartons only.'); end if;
  select coalesce(sum(pieces), 0) into v_now from balance where product_id = k.product_id and account = k.account
     and carton_id is not distinct from k.carton_id and pack_size is not distinct from k.pack_size;
  update stock_count set counted = p_pieces, expected = v_now, counted_by = v_person, counted_at = now(),
         state = case when p_pieces = v_now then 'agreed' else 'counted' end::count_state where id = p_count returning * into k;
  if k.carton_id is not null then update carton set counted_at = now() where id = k.carton_id; end if;
  perform _event('stock_counted', v_person, 'count', k.id, jsonb_build_object('expected', v_now, 'counted', p_pieces, 'account', k.account),
    jsonb_strip_nulls(jsonb_build_object('product', k.product_id, 'carton', k.carton_id)));
  if k.state = 'counted' then
    perform case_open('count_difference', 'count', k.id, jsonb_build_object('expected', v_now, 'counted', p_pieces, 'account', k.account, 'pack', k.pack_size), 4,
      jsonb_strip_nulls(jsonb_build_object('product', k.product_id, 'carton', k.carton_id)));
  else
    perform case_settled('count_difference', 'count', k.id, 'counted_again');
  end if;
  return k;
end $$;

create function wi.count_decide(p_token text, p_count uuid, p_approve boolean, p_note text default null) returns wi.stock_count
language plpgsql security definer set search_path = wi, pg_temp as $$
declare v_auth uuid; k stock_count; v_now int; v_diff int; v_tx bigint;
begin
  select * into k from stock_count where id = p_count for update;
  if k.id is null then perform fail('WI003', 'This count was not found.'); end if;
  if k.state <> 'counted' then perform fail('WI004', 'This count has no open difference.'); end if;
  v_auth := _authorise(p_token, 'stock.adjust', 'count', k.id, jsonb_build_object('approve', p_approve, 'counted', k.counted, 'expected', k.expected, 'note', p_note));
  if p_approve then
    select coalesce(sum(pieces), 0) into v_now from balance where product_id = k.product_id and account = k.account
       and carton_id is not distinct from k.carton_id and pack_size is not distinct from k.pack_size;
    -- Stock may have moved since the count. The approved thing is the difference that was found.
    v_diff := k.counted - k.expected;
    v_tx := _post('adjust', v_auth, 'count', k.id, jsonb_build_array(
      _entry(k.product_id, k.account, v_diff, k.carton_id, k.pack_size), _entry(k.product_id, 'adjustment', -v_diff)), p_note);
    if k.carton_id is not null then
      update carton set state = case when v_now + v_diff = 0 then 'empty' else 'open' end::carton_state
       where id = k.carton_id and state in ('open', 'empty', 'sealed') and v_diff <> 0;
    end if;
  end if;
  update stock_count set state = case when p_approve then 'approved' else 'rejected' end::count_state, tx_id = v_tx,
         decided_by = (select person_id from authorisation where id = v_auth), decided_at = now() where id = p_count returning * into k;
  perform _event(case when p_approve then 'count_approved' else 'count_rejected' end, k.decided_by, 'count', k.id,
    jsonb_build_object('expected', k.expected, 'counted', k.counted, 'tx', v_tx, 'note', p_note),
    jsonb_strip_nulls(jsonb_build_object('product', k.product_id, 'carton', k.carton_id)));
  perform case_settled('count_difference', 'count', k.id, case when p_approve then 'approved' else 'rejected' end);
  return k;
end $$;

-- Nothing is ever deleted: a wrong entry is undone with an equal and opposite one.
create function wi.stock_reverse(p_token text, p_tx bigint, p_reason text) returns bigint
language plpgsql security definer set search_path = wi, pg_temp as $$
declare v_auth uuid; t ledger_tx; v_tx bigint; v_cartons uuid[];
begin
  if nullif(trim(p_reason), '') is null then perform fail('WI005', 'Say why this entry is wrong.'); end if;
  select * into t from ledger_tx where id = p_tx;
  if t.id is null then perform fail('WI003', 'This stock entry was not found.'); end if;
  if t.kind = 'reverse' then perform fail('WI004', 'This entry already undoes another one.'); end if;
  if exists (select 1 from ledger_tx where reverses = p_tx) then perform fail('WI004', 'This entry was already undone.'); end if;
  if t.kind in ('receive', 'dispatch') then
    perform fail('WI004', 'Record a return instead. A delivery or dispatch is not undone here.', jsonb_build_object('kind', t.kind)); end if;
  v_auth := _authorise(p_token, 'stock.reverse', 'ledger_tx', null, jsonb_build_object('tx', p_tx, 'reason', p_reason));
  v_tx := _post('reverse', v_auth, t.subject_type, t.subject_id, (
    select jsonb_agg(_entry(product_id, account, -pieces, carton_id, pack_size) order by pieces desc) from ledger_entry where tx_id = p_tx), p_reason, p_tx);
  select array_agg(distinct carton_id) filter (where carton_id is not null) into v_cartons from ledger_entry where tx_id = p_tx;
  if t.kind = 'label' then
    update carton set state = 'void' where id = any(v_cartons);
    update label set void_at = now() where code in (select code from carton where id = any(v_cartons));
  else
    update carton c set state = case when carton_pieces(c.id) = 0 then 'empty' else 'open' end::carton_state where id = any(v_cartons) and state in ('open', 'empty', 'sealed');
  end if;
  perform _event('stock_undone', (select person_id from authorisation where id = v_auth), t.subject_type, t.subject_id,
    jsonb_build_object('tx', v_tx, 'undoes', p_tx, 'reason', p_reason), jsonb_build_object('carton', coalesce(to_jsonb(v_cartons), '[]')));
  return v_tx;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Stock on hand, always computed from the ledger's balances
-- ---------------------------------------------------------------------------------------------
create view wi.stock as
select p.id as product_id, p.name, p.brand, p.category, p.pieces_per_carton, p.low_stock_pieces, p.home_zone_id, p.active,
       coalesce(sum(b.pieces) filter (where b.account in ('bulk', 'carton', 'loose')), 0)::int as pieces,
       coalesce(sum(b.pieces / nullif(b.pack_size, 0)) filter (where b.account = 'bulk'), 0)::int as bulk_cartons,
       coalesce(count(*) filter (where b.account = 'carton' and c.state = 'sealed' and b.pieces > 0), 0)::int as labelled_cartons,
       coalesce(count(*) filter (where b.account = 'carton' and c.state = 'open' and b.pieces > 0), 0)::int as open_cartons,
       coalesce(sum(b.pieces) filter (where b.account = 'carton' and c.state = 'open'), 0)::int as open_pieces,
       coalesce(sum(b.pieces) filter (where b.account = 'loose'), 0)::int as loose_pieces,
       coalesce(sum(b.pieces) filter (where b.account = 'damaged'), 0)::int as damaged_pieces
  from wi.product p
  left join wi.balance b on b.product_id = p.id
  left join wi.carton c on c.id = b.carton_id
 group by p.id;
