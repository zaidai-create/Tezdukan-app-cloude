-- Deliveries coming in and dispatches going out, and the cases opened when records disagree.

-- ---------------------------------------------------------------------------------------------
-- Cases: something does not match and a person should look. A case states facts about goods and
-- records. It never names a suspect.
-- ---------------------------------------------------------------------------------------------
create type wi.case_state as enum ('open', 'closed');
create table wi."case" (
  id            uuid primary key default gen_random_uuid(),
  kind          text not null check (kind in (
    'out_without_dispatch', 'in_without_delivery', 'delivery_difference', 'dispatch_difference', 'count_difference',
    'carton_seen_after_dispatch', 'carton_not_seen', 'opening_without_record', 'after_hours', 'invoice_check',
    'invoice_duplicate', 'camera_problem', 'gate_difference')),
  state         wi.case_state not null default 'open',
  subject_type  text not null,
  subject_id    uuid not null,
  data          jsonb not null default '{}',
  -- Bigger is shown first.
  weight        real not null default 1,
  opened_at     timestamptz not null default now(),
  closed_at     timestamptz,
  closed_by     uuid references wi.person,
  outcome       text,
  note          text
);
create unique index case_once on wi."case" (kind, subject_type, subject_id) where state = 'open';
create index case_list on wi."case" (state, weight desc, opened_at desc);

create function wi.case_open(p_kind text, p_subject_type text, p_subject_id uuid, p_data jsonb default '{}', p_weight double precision default 1, p_links jsonb default '{}')
returns uuid language plpgsql security definer set search_path = wi, pg_temp as $$
declare v uuid;
begin
  insert into "case" (kind, subject_type, subject_id, data, weight) values (p_kind, p_subject_type, p_subject_id, p_data, p_weight)
  on conflict (kind, subject_type, subject_id) where state = 'open' do update set data = excluded.data, weight = excluded.weight
  returning id into v;
  if not exists (select 1 from event_link where type = 'case' and id = v) then
    perform _event('case_opened', null, 'case', v, p_data || jsonb_build_object('case_kind', p_kind),
      coalesce(p_links, '{}') || jsonb_build_object(p_subject_type, p_subject_id));
  end if;
  return v;
end $$;

-- A machine may close a case only because the facts changed (the missing record appeared).
create function wi.case_settled(p_kind text, p_subject_type text, p_subject_id uuid, p_outcome text) returns void
language plpgsql security definer set search_path = wi, pg_temp as $$
declare v uuid;
begin
  update "case" set state = 'closed', closed_at = now(), outcome = p_outcome
   where kind = p_kind and subject_type = p_subject_type and subject_id = p_subject_id and state = 'open' returning id into v;
  if v is not null then perform _event('case_settled', null, 'case', v, jsonb_build_object('outcome', p_outcome, 'case_kind', p_kind), jsonb_build_object(p_subject_type, p_subject_id)); end if;
end $$;

create function wi.case_close(p_token text, p_case uuid, p_outcome text, p_note text default null) returns wi."case"
language plpgsql security definer set search_path = wi, pg_temp as $$
declare v_person uuid := require(p_token, 'case.resolve'); k "case";
begin
  select * into k from "case" where id = p_case for update;
  if k.id is null then perform fail('WI003', 'This case was not found.'); end if;
  if k.state = 'closed' then perform fail('WI004', 'This case is already closed.'); end if;
  if nullif(trim(p_outcome), '') is null then perform fail('WI005', 'Choose what you found.'); end if;
  update "case" set state = 'closed', closed_at = now(), closed_by = v_person, outcome = p_outcome, note = nullif(trim(p_note), '') where id = p_case returning * into k;
  update movement set match_state = 'explained' where match_type = 'case' and match_id = k.id and match_state = 'unmatched';
  perform _event('case_closed', v_person, 'case', k.id, jsonb_build_object('outcome', p_outcome, 'note', p_note, 'case_kind', k.kind), jsonb_build_object(k.subject_type, k.subject_id));
  return k;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Deliveries (receiving)
-- ---------------------------------------------------------------------------------------------
create type wi.receiving_state as enum ('open', 'counted', 'verified', 'cancelled');
create table wi.receiving (
  id            uuid primary key default gen_random_uuid(),
  code          text not null unique default wi.code('R', nextval('wi.receiving_no')),
  supplier_id   uuid references wi.supplier,
  invoice_id    uuid references wi.invoice,
  state         wi.receiving_state not null default 'open',
  vehicle       text,
  note          text,
  opened_by     uuid not null references wi.person,
  opened_at     timestamptz not null default now(),
  counted_by    uuid references wi.person,
  counted_at    timestamptz,
  verified_by   uuid references wi.person,
  verified_at   timestamptz,
  tx_id         bigint references wi.ledger_tx,
  updated_at    timestamptz not null default now()
);
create index receiving_state on wi.receiving (state, opened_at desc);
create index receiving_invoice on wi.receiving (invoice_id);
create trigger touch before update on wi.receiving for each row execute function wi.touch();
alter table wi.carton add constraint carton_receiving_fk foreign key (receiving_id) references wi.receiving;

create table wi.receiving_line (
  id              uuid primary key default gen_random_uuid(),
  receiving_id    uuid not null references wi.receiving,
  product_id      uuid not null references wi.product,
  pack_size       int not null check (pack_size > 0),
  cartons         int not null default 0 check (cartons >= 0),
  loose_pieces    int not null default 0 check (loose_pieces >= 0),
  damaged_pieces  int not null default 0 check (damaged_pieces >= 0),
  counted_by      uuid not null references wi.person,
  counted_at      timestamptz not null default now(),
  unique (receiving_id, product_id, pack_size)
);

create function wi._receiving(p_id uuid, p_states wi.receiving_state[]) returns wi.receiving
language plpgsql security definer set search_path = wi, pg_temp as $$
declare r receiving;
begin
  select * into r from receiving where id = p_id for update;
  if r.id is null then perform fail('WI003', 'This delivery was not found.'); end if;
  if not r.state = any(p_states) then perform fail('WI004', 'This delivery is already finished.', jsonb_build_object('code', r.code, 'state', r.state)); end if;
  return r;
end $$;

create function wi.receiving_open(p_token text, p_supplier uuid default null, p_invoice uuid default null, p_vehicle text default null, p_note text default null)
returns wi.receiving language plpgsql security definer set search_path = wi, pg_temp as $$
declare v_person uuid := require(p_token, 'receiving.count'); r receiving; v_supplier uuid := p_supplier;
begin
  if p_invoice is not null then
    select coalesce(p_supplier, supplier_id) into v_supplier from invoice where id = p_invoice and state <> 'cancelled';
    if not found then perform fail('WI003', 'This invoice was not found.'); end if;
  end if;
  insert into receiving (supplier_id, invoice_id, vehicle, note, opened_by) values (v_supplier, p_invoice, p_vehicle, p_note, v_person) returning * into r;
  perform _event('delivery_opened', v_person, 'receiving', r.id, jsonb_build_object('code', r.code, 'vehicle', p_vehicle),
    jsonb_strip_nulls(jsonb_build_object('supplier', v_supplier, 'invoice', p_invoice)));
  return r;
end $$;

-- The number of labelled cartons of a line. The count can never be lower than the labels scanned.
create function wi._labelled(p_receiving uuid, p_product uuid, p_pack int) returns int
language sql stable security definer set search_path = wi, pg_temp as $$
  select count(*)::int from carton where receiving_id = p_receiving and product_id = p_product and pack_size = p_pack and state = 'arriving';
$$;

create function wi.receiving_count(p_token text, p_receiving uuid, p_product uuid, p_pack int, p_cartons int, p_loose int default 0, p_damaged int default 0)
returns wi.receiving_line language plpgsql security definer set search_path = wi, pg_temp as $$
declare v_person uuid := require(p_token, 'receiving.count'); r receiving := _receiving(p_receiving, '{open,counted}'); l receiving_line; v_labels int;
begin
  if p_pack is null or p_pack < 1 then perform fail('WI005', 'Enter how many pieces are in one carton.'); end if;
  if least(p_cartons, p_loose, p_damaged) < 0 then perform fail('WI005', 'A count cannot be less than zero.'); end if;
  v_labels := _labelled(r.id, p_product, p_pack);
  if p_cartons < v_labels then
    perform fail('WI005', 'More cartons were labelled than counted.', jsonb_build_object('labelled', v_labels, 'counted', p_cartons)); end if;
  insert into receiving_line (receiving_id, product_id, pack_size, cartons, loose_pieces, damaged_pieces, counted_by)
  values (r.id, p_product, p_pack, p_cartons, p_loose, p_damaged, v_person)
  on conflict (receiving_id, product_id, pack_size) do update set cartons = excluded.cartons, loose_pieces = excluded.loose_pieces,
    damaged_pieces = excluded.damaged_pieces, counted_by = excluded.counted_by, counted_at = now()
  returning * into l;
  update receiving set state = 'open' where id = r.id and state = 'counted';
  perform _event('delivery_line_counted', v_person, 'receiving', r.id, jsonb_build_object('pack', p_pack, 'cartons', p_cartons, 'loose', p_loose, 'damaged', p_damaged),
    jsonb_build_object('product', p_product));
  return l;
end $$;

-- Stick a printed label on an arriving carton and scan it. The carton is counted by the scan.
create function wi.receiving_label(p_token text, p_receiving uuid, p_code text, p_product uuid, p_pack int, p_zone uuid default null) returns wi.carton
language plpgsql security definer set search_path = wi, pg_temp as $$
declare v_person uuid := require(p_token, 'receiving.count'); r receiving := _receiving(p_receiving, '{open,counted}'); c carton; v_labels int;
begin
  if p_pack is null or p_pack < 1 then perform fail('WI005', 'Enter how many pieces are in one carton.'); end if;
  c := _carton_create(p_code, p_product, p_pack, 'arriving', v_person, r.supplier_id, r.id, p_zone);
  v_labels := _labelled(r.id, p_product, p_pack);
  insert into receiving_line (receiving_id, product_id, pack_size, cartons, counted_by) values (r.id, p_product, p_pack, 1, v_person)
  on conflict (receiving_id, product_id, pack_size) do update set cartons = greatest(receiving_line.cartons, v_labels), counted_at = now(), counted_by = excluded.counted_by;
  update receiving set state = 'open' where id = r.id and state = 'counted';
  perform _event('carton_labelled', v_person, 'carton', c.id, jsonb_build_object('pieces', p_pack, 'delivery', r.code), jsonb_build_object('receiving', r.id, 'product', p_product));
  return c;
end $$;

create function wi.receiving_unlabel(p_token text, p_receiving uuid, p_code text) returns void
language plpgsql security definer set search_path = wi, pg_temp as $$
declare v_person uuid := require(p_token, 'receiving.count'); r receiving := _receiving(p_receiving, '{open,counted}'); c carton := _carton_by_code(p_code);
begin
  if c.receiving_id is distinct from r.id or c.state <> 'arriving' then perform fail('WI004', 'This carton is not part of this delivery.'); end if;
  update carton set state = 'void' where id = c.id;
  update label set void_at = now() where code = c.code;
  update receiving_line set cartons = greatest(cartons - 1, 0) where receiving_id = r.id and product_id = c.product_id and pack_size = c.pack_size;
  perform _event('label_removed', v_person, 'carton', c.id, '{}', jsonb_build_object('receiving', r.id));
end $$;

create function wi.receiving_done(p_token text, p_receiving uuid) returns wi.receiving
language plpgsql security definer set search_path = wi, pg_temp as $$
declare v_person uuid := require(p_token, 'receiving.count'); r receiving := _receiving(p_receiving, '{open}');
begin
  if not exists (select 1 from receiving_line where receiving_id = r.id and cartons + loose_pieces + damaged_pieces > 0) then
    perform fail('WI005', 'Count at least one product first.'); end if;
  update receiving set state = 'counted', counted_by = v_person, counted_at = now() where id = r.id returning * into r;
  perform _event('delivery_counted', v_person, 'receiving', r.id, jsonb_build_object('code', r.code), jsonb_strip_nulls(jsonb_build_object('invoice', r.invoice_id, 'supplier', r.supplier_id)));
  return r;
end $$;

create function wi.receiving_cancel(p_token text, p_receiving uuid, p_reason text) returns wi.receiving
language plpgsql security definer set search_path = wi, pg_temp as $$
declare v_person uuid := require(p_token, 'receiving.verify'); r receiving := _receiving(p_receiving, '{open,counted}');
begin
  update label set void_at = now() where code in (select code from carton where receiving_id = r.id and state = 'arriving');
  update carton set state = 'void' where receiving_id = r.id and state = 'arriving';
  update receiving set state = 'cancelled', note = concat_ws(' ', note, p_reason) where id = r.id returning * into r;
  perform _event('delivery_cancelled', v_person, 'receiving', r.id, jsonb_build_object('reason', p_reason, 'code', r.code));
  return r;
end $$;

-- Compare what the invoice says with every verified delivery against it. Works by product, because
-- the pack size on paper is often missing or wrong.
create function wi.invoice_compare(p_invoice uuid, p_include_receiving uuid default null)
returns table (product_id uuid, invoiced_pieces int, received_pieces int, damaged_pieces int, difference int,
               pack_size int, piece_cost_paisa numeric, difference_paisa bigint)
language sql stable security definer set search_path = wi, pg_temp as $$
  with want as (
    select l.product_id, sum(l.pieces)::int pieces, max(l.pack_size) pack, max(line_piece_cost(l)) cost
      from invoice_line l where l.invoice_id = p_invoice and l.product_id is not null group by 1),
  got as (
    select l.product_id, sum(l.cartons * l.pack_size + l.loose_pieces)::int pieces, sum(l.damaged_pieces)::int damaged, max(l.pack_size) pack
      from receiving_line l join receiving r on r.id = l.receiving_id
     where r.invoice_id = p_invoice and (r.state = 'verified' or r.id = p_include_receiving) group by 1)
  select coalesce(w.product_id, g.product_id), coalesce(w.pieces, 0), coalesce(g.pieces, 0), coalesce(g.damaged, 0),
         coalesce(g.pieces, 0) - coalesce(w.pieces, 0), coalesce(g.pack, w.pack), w.cost,
         round((coalesce(g.pieces, 0) - coalesce(w.pieces, 0)) * coalesce(w.cost, 0))::bigint
    from want w full join got g on g.product_id = w.product_id;
$$;

create function wi._invoice_settle(p_invoice uuid) returns void
language plpgsql security definer set search_path = wi, pg_temp as $$
declare v_lines jsonb; i invoice;
begin
  select * into i from invoice where id = p_invoice;
  if i.id is null or i.state <> 'confirmed' then return; end if;
  if not exists (select 1 from receiving where invoice_id = i.id and state = 'verified') then return; end if;
  select jsonb_agg(jsonb_build_object('product', product_id, 'invoiced', invoiced_pieces, 'received', received_pieces, 'damaged', damaged_pieces,
           'difference', difference, 'pack', pack_size, 'value_paisa', difference_paisa) order by abs(difference_paisa) desc)
    into v_lines from invoice_compare(p_invoice) where difference <> 0 or damaged_pieces > 0;
  if v_lines is null then
    perform case_settled('delivery_difference', 'invoice', p_invoice, 'now_matches');
  else
    perform case_open('delivery_difference', 'invoice', p_invoice, jsonb_build_object('lines', v_lines, 'number', i.number), 3,
      jsonb_strip_nulls(jsonb_build_object('supplier', i.supplier_id, 'product', (select jsonb_agg(x->>'product') from jsonb_array_elements(v_lines) x))));
  end if;
end $$;

-- The moment goods become stock: a person allowed to do so approves the count.
create function wi.receiving_verify(p_token text, p_receiving uuid, p_note text default null) returns wi.receiving
language plpgsql security definer set search_path = wi, pg_temp as $$
declare v_auth uuid; v_person uuid; r receiving := _receiving(p_receiving, '{counted}'); v_tx bigint; e jsonb := '[]'; l receiving_line; c carton; v_labels int; v_zone uuid;
begin
  v_auth := _authorise(p_token, 'receiving.verify', 'receiving', r.id, (
    select jsonb_build_object('note', p_note, 'lines', jsonb_agg(jsonb_build_object('product', product_id, 'pack', pack_size, 'cartons', cartons, 'loose', loose_pieces, 'damaged', damaged_pieces)))
      from receiving_line where receiving_id = r.id));
  v_person := (select person_id from authorisation where id = v_auth);
  for l in select * from receiving_line where receiving_id = r.id loop
    v_labels := _labelled(r.id, l.product_id, l.pack_size);
    if l.cartons < v_labels then perform fail('WI005', 'More cartons were labelled than counted.', jsonb_build_object('labelled', v_labels, 'counted', l.cartons)); end if;
    e := e || _entry(l.product_id, 'supplier', -(l.cartons * l.pack_size + l.loose_pieces + l.damaged_pieces))
           || _entry(l.product_id, 'bulk', (l.cartons - v_labels) * l.pack_size, null, l.pack_size)
           || _entry(l.product_id, 'loose', l.loose_pieces) || _entry(l.product_id, 'damaged', l.damaged_pieces);
    for c in select * from carton where receiving_id = r.id and product_id = l.product_id and pack_size = l.pack_size and state = 'arriving' loop
      e := e || _entry(c.product_id, 'carton', c.pack_size, c.id);
    end loop;
  end loop;
  v_tx := _post('receive', v_auth, 'receiving', r.id, e, p_note);
  select id into v_zone from zone where kind = 'receiving' and active order by created_at limit 1;
  for c in select * from carton where receiving_id = r.id and state = 'arriving' loop
    update carton set state = 'sealed' where id = c.id;
    perform _carton_place(c.id, coalesce(c.zone_id, v_zone), 'received', v_person);
  end loop;
  update receiving set state = 'verified', verified_by = v_person, verified_at = now(), tx_id = v_tx where id = r.id returning * into r;
  perform _event('delivery_verified', v_person, 'receiving', r.id, jsonb_build_object('code', r.code, 'tx', v_tx),
    jsonb_strip_nulls(jsonb_build_object('invoice', r.invoice_id, 'supplier', r.supplier_id,
      'product', (select jsonb_agg(distinct product_id) from receiving_line where receiving_id = r.id),
      'carton', (select jsonb_agg(id) from carton where receiving_id = r.id and state = 'sealed'))));
  if r.invoice_id is not null then perform _invoice_settle(r.invoice_id); end if;
  perform job_add('match_window', jsonb_build_object('receiving', r.id));
  return r;
end $$;

-- Link a delivery to its bill later: bills often arrive on WhatsApp after the truck.
create function wi.receiving_link_invoice(p_token text, p_receiving uuid, p_invoice uuid) returns wi.receiving
language plpgsql security definer set search_path = wi, pg_temp as $$
declare v_person uuid := require(p_token, 'invoice.check'); r receiving; v_old uuid;
begin
  select * into r from receiving where id = p_receiving for update;
  if r.id is null then perform fail('WI003', 'This delivery was not found.'); end if;
  if p_invoice is not null and not exists (select 1 from invoice where id = p_invoice and state <> 'cancelled') then perform fail('WI003', 'This invoice was not found.'); end if;
  v_old := r.invoice_id;
  update receiving set invoice_id = p_invoice, supplier_id = coalesce(supplier_id, (select supplier_id from invoice where id = p_invoice)) where id = r.id returning * into r;
  perform _event('invoice_linked', v_person, 'receiving', r.id, jsonb_build_object('code', r.code), jsonb_strip_nulls(jsonb_build_object('invoice', p_invoice)));
  if v_old is not null then perform _invoice_settle(v_old); end if;
  if p_invoice is not null then perform _invoice_settle(p_invoice); end if;
  return r;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Dispatches
-- ---------------------------------------------------------------------------------------------
create type wi.dispatch_state as enum ('draft', 'authorised', 'loading', 'closed', 'cancelled');
create table wi.dispatch (
  id                uuid primary key default gen_random_uuid(),
  code              text not null unique default wi.code('D', nextval('wi.dispatch_no')),
  customer_id       uuid references wi.customer,
  state             wi.dispatch_state not null default 'draft',
  vehicle           text,
  driver            text,
  note              text,
  created_by        uuid not null references wi.person,
  created_at        timestamptz not null default now(),
  authorised_by     uuid references wi.person,
  authorised_at     timestamptz,
  authorisation_id  uuid references wi.authorisation,
  -- After this time the approval no longer covers goods leaving.
  valid_until       timestamptz,
  loading_at        timestamptz,
  closed_by         uuid references wi.person,
  closed_at         timestamptz,
  tx_id             bigint references wi.ledger_tx,
  updated_at        timestamptz not null default now()
);
create index dispatch_state on wi.dispatch (state, created_at desc);
create index dispatch_customer on wi.dispatch (customer_id);
create trigger touch before update on wi.dispatch for each row execute function wi.touch();

create table wi.dispatch_line (
  id               uuid primary key default gen_random_uuid(),
  dispatch_id      uuid not null references wi.dispatch,
  product_id       uuid not null references wi.product,
  pack_size        int check (pack_size > 0),
  cartons          int not null default 0 check (cartons >= 0),
  loose_pieces     int not null default 0 check (loose_pieces >= 0),
  piece_price_paisa bigint check (piece_price_paisa >= 0),
  pieces           int generated always as (cartons * coalesce(pack_size, 0) + loose_pieces) stored,
  unique (dispatch_id, product_id),
  check (cartons = 0 or pack_size is not null),
  check (cartons + loose_pieces > 0)
);

create table wi.dispatch_load (
  id           uuid primary key default gen_random_uuid(),
  dispatch_id  uuid not null references wi.dispatch,
  product_id   uuid not null references wi.product,
  account      wi.account not null check (account in ('bulk', 'carton', 'loose')),
  carton_id    uuid references wi.carton,
  pack_size    int,
  pieces       int not null check (pieces > 0),
  loaded_by    uuid not null references wi.person,
  loaded_at    timestamptz not null default now(),
  undone_at    timestamptz,
  check ((account = 'carton') = (carton_id is not null)),
  check ((account = 'bulk') = (pack_size is not null))
);
create index dispatch_load_dispatch on wi.dispatch_load (dispatch_id) where undone_at is null;
create unique index dispatch_load_carton on wi.dispatch_load (carton_id, product_id) where undone_at is null and carton_id is not null;
create unique index dispatch_load_count on wi.dispatch_load (dispatch_id, product_id, account, coalesce(pack_size, 0)) where undone_at is null and carton_id is null;

create function wi._dispatch(p_id uuid, p_states wi.dispatch_state[]) returns wi.dispatch
language plpgsql security definer set search_path = wi, pg_temp as $$
declare d dispatch;
begin
  select * into d from dispatch where id = p_id for update;
  if d.id is null then perform fail('WI003', 'This dispatch was not found.'); end if;
  if not d.state = any(p_states) then perform fail('WI004', 'This dispatch is not in the right step for that.', jsonb_build_object('code', d.code, 'state', d.state)); end if;
  return d;
end $$;

-- p_lines: [{"product": uuid, "pack": 24, "cartons": 10, "loose": 0, "price_paisa": 5500}, …]
create function wi.dispatch_create(p_token text, p_customer uuid, p_lines jsonb, p_vehicle text default null, p_driver text default null, p_note text default null)
returns wi.dispatch language plpgsql security definer set search_path = wi, pg_temp as $$
declare v_person uuid := require(p_token, 'dispatch.create'); d dispatch;
begin
  if coalesce(jsonb_array_length(p_lines), 0) = 0 then perform fail('WI005', 'Add at least one product.'); end if;
  insert into dispatch (customer_id, vehicle, driver, note, created_by) values (p_customer, p_vehicle, p_driver, p_note, v_person) returning * into d;
  insert into dispatch_line (dispatch_id, product_id, pack_size, cartons, loose_pieces, piece_price_paisa)
  select d.id, (x->>'product')::uuid, (x->>'pack')::int, coalesce((x->>'cartons')::int, 0), coalesce((x->>'loose')::int, 0), (x->>'price_paisa')::bigint
    from jsonb_array_elements(p_lines) x;
  perform _event('dispatch_created', v_person, 'dispatch', d.id, jsonb_build_object('code', d.code),
    jsonb_strip_nulls(jsonb_build_object('customer', p_customer, 'product', (select jsonb_agg(product_id) from dispatch_line where dispatch_id = d.id))));
  return d;
end $$;

create function wi.dispatch_authorise(p_token text, p_dispatch uuid, p_hours int default 24) returns wi.dispatch
language plpgsql security definer set search_path = wi, pg_temp as $$
declare v_auth uuid; d dispatch := _dispatch(p_dispatch, '{draft}'); v_short jsonb;
begin
  select jsonb_agg(jsonb_build_object('product', l.product_id, 'wanted', l.pieces, 'in_stock', s.pieces)) into v_short
    from dispatch_line l join stock s on s.product_id = l.product_id where l.dispatch_id = d.id and l.pieces > s.pieces;
  if v_short is not null then perform fail('WI006', 'There is not enough stock for this dispatch.', jsonb_build_object('lines', v_short)); end if;
  v_auth := _authorise(p_token, 'dispatch.authorise', 'dispatch', d.id, (
    select jsonb_build_object('lines', jsonb_agg(jsonb_build_object('product', product_id, 'pack', pack_size, 'cartons', cartons, 'loose', loose_pieces))) from dispatch_line where dispatch_id = d.id));
  update dispatch set state = 'authorised', authorisation_id = v_auth, authorised_at = now(), authorised_by = (select person_id from authorisation where id = v_auth),
         valid_until = now() + make_interval(hours => greatest(1, least(p_hours, 168))) where id = d.id returning * into d;
  perform _event('dispatch_authorised', d.authorised_by, 'dispatch', d.id, jsonb_build_object('code', d.code), jsonb_strip_nulls(jsonb_build_object('customer', d.customer_id)));
  perform job_add('match_window', jsonb_build_object('dispatch', d.id));
  return d;
end $$;

create function wi._dispatch_loading(p_token text, p_dispatch uuid) returns wi.dispatch
language plpgsql security definer set search_path = wi, pg_temp as $$
declare v_person uuid := require(p_token, 'dispatch.load'); d dispatch := _dispatch(p_dispatch, '{authorised,loading}');
begin
  if d.valid_until < now() then perform fail('WI008', 'The approval for this dispatch has run out. Ask the owner to approve it again.', jsonb_build_object('code', d.code)); end if;
  if d.state = 'authorised' then
    update dispatch set state = 'loading', loading_at = now() where id = d.id returning * into d;
    perform _event('loading_started', v_person, 'dispatch', d.id, jsonb_build_object('code', d.code));
  end if;
  return d;
end $$;

create function wi.dispatch_load_carton(p_token text, p_dispatch uuid, p_code text) returns wi.carton
language plpgsql security definer set search_path = wi, pg_temp as $$
declare d dispatch := _dispatch_loading(p_token, p_dispatch); v_person uuid := (actor(p_token)).id; c carton := _carton_by_code(p_code); v_other text;
begin
  if c.state not in ('sealed', 'open') then perform fail('WI004', 'This carton is not in stock.', jsonb_build_object('code', c.code, 'state', c.state)); end if;
  select x.code into v_other from dispatch_load l join dispatch x on x.id = l.dispatch_id where l.carton_id = c.id and l.undone_at is null limit 1;
  if v_other is not null then perform fail('WI004', 'This carton is already loaded.', jsonb_build_object('code', c.code, 'dispatch', v_other)); end if;
  if exists (select 1 from balance b where b.carton_id = c.id and b.pieces > 0 and not exists (select 1 from dispatch_line l where l.dispatch_id = d.id and l.product_id = b.product_id)) then
    perform fail('WI005', 'This product is not on this dispatch.', jsonb_build_object('code', c.code, 'product', c.product_id)); end if;
  insert into dispatch_load (dispatch_id, product_id, account, carton_id, pieces, loaded_by)
  select d.id, product_id, 'carton', carton_id, pieces, v_person from balance where carton_id = c.id and pieces > 0;
  perform _event('carton_loaded', v_person, 'carton', c.id, jsonb_build_object('dispatch', d.code, 'pieces', carton_pieces(c.id)), jsonb_build_object('dispatch', d.id, 'product', c.product_id));
  return c;
end $$;

create function wi.dispatch_unload_carton(p_token text, p_dispatch uuid, p_code text) returns void
language plpgsql security definer set search_path = wi, pg_temp as $$
declare d dispatch := _dispatch_loading(p_token, p_dispatch); v_person uuid := (actor(p_token)).id; c carton := _carton_by_code(p_code);
begin
  update dispatch_load set undone_at = now() where dispatch_id = d.id and carton_id = c.id and undone_at is null;
  if not found then perform fail('WI003', 'This carton is not on this dispatch.', jsonb_build_object('code', c.code)); end if;
  perform _event('carton_unloaded', v_person, 'carton', c.id, jsonb_build_object('dispatch', d.code), jsonb_build_object('dispatch', d.id));
end $$;

-- Cartons without a label, and loose pieces: set how many are loaded in total.
create function wi.dispatch_load_count(p_token text, p_dispatch uuid, p_product uuid, p_pack int, p_cartons int, p_loose int) returns void
language plpgsql security definer set search_path = wi, pg_temp as $$
declare d dispatch := _dispatch_loading(p_token, p_dispatch); v_person uuid := (actor(p_token)).id; v_have int;
begin
  if not exists (select 1 from dispatch_line where dispatch_id = d.id and product_id = p_product) then perform fail('WI005', 'This product is not on this dispatch.'); end if;
  if least(coalesce(p_cartons, 0), coalesce(p_loose, 0)) < 0 then perform fail('WI005', 'A count cannot be less than zero.'); end if;
  if coalesce(p_cartons, 0) > 0 then
    select coalesce(sum(pieces), 0) into v_have from balance where product_id = p_product and account = 'bulk' and pack_size = p_pack;
    if v_have < p_cartons * p_pack then perform fail('WI006', 'There are not that many unlabelled cartons in stock.', jsonb_build_object('in_stock', v_have / p_pack)); end if;
  end if;
  if coalesce(p_loose, 0) > 0 then
    select coalesce(sum(pieces), 0) into v_have from balance where product_id = p_product and account = 'loose';
    if v_have < p_loose then perform fail('WI006', 'There are not that many loose pieces in stock.', jsonb_build_object('in_stock', v_have)); end if;
  end if;
  update dispatch_load set undone_at = now() where dispatch_id = d.id and product_id = p_product and carton_id is null and undone_at is null;
  insert into dispatch_load (dispatch_id, product_id, account, pack_size, pieces, loaded_by)
  select d.id, p_product, a, k, n, v_person from (values ('bulk'::account, p_pack, coalesce(p_cartons, 0) * coalesce(p_pack, 0)), ('loose'::account, null::int, coalesce(p_loose, 0))) v(a, k, n) where n > 0;
  perform _event('goods_loaded', v_person, 'dispatch', d.id, jsonb_build_object('dispatch', d.code, 'cartons', p_cartons, 'pack', p_pack, 'loose', p_loose), jsonb_build_object('product', p_product));
end $$;

create function wi.dispatch_compare(p_dispatch uuid) returns table (product_id uuid, wanted int, loaded int, difference int, pack_size int)
language sql stable security definer set search_path = wi, pg_temp as $$
  select coalesce(l.product_id, g.product_id), coalesce(l.pieces, 0), coalesce(g.pieces, 0), coalesce(g.pieces, 0) - coalesce(l.pieces, 0), l.pack_size
    from (select * from dispatch_line where dispatch_id = p_dispatch) l
    full join (select product_id, sum(pieces)::int pieces from dispatch_load where dispatch_id = p_dispatch and undone_at is null group by 1) g on g.product_id = l.product_id;
$$;

-- Goods leave stock here. If exactly what the owner approved was loaded, the owner's approval is
-- the authorisation and any loader may close it. Any difference needs the owner again.
create function wi.dispatch_close(p_token text, p_dispatch uuid, p_note text default null) returns wi.dispatch
language plpgsql security definer set search_path = wi, pg_temp as $$
declare v_auth uuid; v_person uuid; d dispatch := _dispatch(p_dispatch, '{authorised,loading}'); v_diff jsonb; e jsonb; v_tx bigint; c record;
begin
  v_person := require(p_token, 'dispatch.close');
  if not exists (select 1 from dispatch_load where dispatch_id = d.id and undone_at is null) then perform fail('WI005', 'Nothing is loaded yet.'); end if;
  -- Pieces taken from a carton after it was loaded would make the record wrong.
  if exists (select 1 from dispatch_load l join balance b on b.carton_id = l.carton_id and b.product_id = l.product_id
              where l.dispatch_id = d.id and l.undone_at is null and b.pieces <> l.pieces) then
    perform fail('WI004', 'A loaded carton was changed after loading. Take it off and load it again.'); end if;
  select jsonb_agg(jsonb_build_object('product', product_id, 'wanted', wanted, 'loaded', loaded, 'difference', difference)) into v_diff from dispatch_compare(d.id) where difference <> 0;
  if v_diff is null then
    v_auth := d.authorisation_id;
  else
    if not may((actor(p_token)).role, 'dispatch.authorise') then
      perform fail('WI008', 'What was loaded is not what was approved. The owner must approve the difference.', jsonb_build_object('lines', v_diff)); end if;
    v_auth := _authorise(p_token, 'dispatch.authorise', 'dispatch', d.id, jsonb_build_object('difference', v_diff, 'note', p_note));
  end if;
  select jsonb_agg(x) into e from (
    select _entry(product_id, account, -pieces, carton_id, pack_size) x from dispatch_load where dispatch_id = d.id and undone_at is null
    union all select _entry(product_id, 'customer', sum(pieces)::int) from dispatch_load where dispatch_id = d.id and undone_at is null group by product_id) q;
  v_tx := _post('dispatch', v_auth, 'dispatch', d.id, e, p_note);
  for c in select distinct carton_id from dispatch_load where dispatch_id = d.id and undone_at is null and carton_id is not null loop
    update carton set state = 'dispatched' where id = c.carton_id;
    perform _carton_place(c.carton_id, null, 'dispatched', v_person);
  end loop;
  update dispatch set state = 'closed', closed_by = v_person, closed_at = now(), tx_id = v_tx where id = d.id returning * into d;
  perform _event('dispatch_closed', v_person, 'dispatch', d.id, jsonb_strip_nulls(jsonb_build_object('code', d.code, 'tx', v_tx, 'difference', v_diff)),
    jsonb_strip_nulls(jsonb_build_object('customer', d.customer_id, 'product', (select jsonb_agg(distinct product_id) from dispatch_load where dispatch_id = d.id and undone_at is null),
      'carton', (select jsonb_agg(distinct carton_id) from dispatch_load where dispatch_id = d.id and undone_at is null and carton_id is not null))));
  perform case_settled('dispatch_difference', 'dispatch', d.id, 'closed');
  perform job_add('match_window', jsonb_build_object('dispatch', d.id));
  return d;
end $$;

-- A loader who finds a difference cannot close the dispatch, but can hand it to the owner.
create function wi.dispatch_ask_owner(p_token text, p_dispatch uuid, p_note text default null) returns uuid
language plpgsql security definer set search_path = wi, pg_temp as $$
declare v_person uuid := require(p_token, 'dispatch.load'); d dispatch := _dispatch(p_dispatch, '{authorised,loading}'); v uuid;
begin
  v := case_open('dispatch_difference', 'dispatch', d.id, (select jsonb_build_object('code', d.code, 'note', p_note, 'lines', coalesce(jsonb_agg(jsonb_build_object('product', product_id,
        'wanted', wanted, 'loaded', loaded, 'difference', difference)), '[]')) from dispatch_compare(d.id) where difference <> 0), 5);
  perform _event('owner_asked', v_person, 'dispatch', d.id, jsonb_build_object('note', p_note, 'code', d.code));
  return v;
end $$;

create function wi.dispatch_cancel(p_token text, p_dispatch uuid, p_reason text default null) returns wi.dispatch
language plpgsql security definer set search_path = wi, pg_temp as $$
declare v_person uuid := require(p_token, 'dispatch.create'); d dispatch := _dispatch(p_dispatch, '{draft,authorised,loading}');
begin
  if d.state <> 'draft' and not may((actor(p_token)).role, 'dispatch.authorise') then perform fail('WI002', 'Only someone who can approve a dispatch can cancel it now.'); end if;
  update dispatch_load set undone_at = now() where dispatch_id = d.id and undone_at is null;
  update dispatch set state = 'cancelled', note = concat_ws(' ', note, p_reason) where id = d.id returning * into d;
  perform case_settled('dispatch_difference', 'dispatch', d.id, 'cancelled');
  perform _event('dispatch_cancelled', v_person, 'dispatch', d.id, jsonb_build_object('code', d.code, 'reason', p_reason));
  return d;
end $$;
