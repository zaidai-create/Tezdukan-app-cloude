-- Documents, invoices and payments. An invoice is a claim by a supplier. Nothing in this file can
-- change stock: only a verified delivery (0004) does.

create type wi.document_source as enum ('whatsapp', 'upload', 'share', 'camera');
create type wi.document_state as enum ('new', 'read', 'failed', 'not_invoice', 'duplicate');
create table wi.document (
  id            uuid primary key default gen_random_uuid(),
  source        wi.document_source not null,
  sha256        bytea not null unique,
  mime          text not null,
  file_name     text,
  path          text not null,
  bytes         int not null,
  pages         int,
  sender_phone  text,
  sender_name   text,
  caption       text,
  supplier_id   uuid references wi.supplier,
  state         wi.document_state not null default 'new',
  duplicate_of  uuid references wi.document,
  reader        text,
  text          text,
  raw           jsonb,
  error         text,
  received_at   timestamptz not null default now(),
  read_at       timestamptz,
  created_by    uuid references wi.person
);
create index document_received on wi.document (received_at desc);
create index document_text on wi.document using gin (text wi.gin_trgm_ops);

create type wi.invoice_state as enum ('check', 'confirmed', 'cancelled');
create table wi.invoice (
  id              uuid primary key default gen_random_uuid(),
  code            text not null unique default wi.code('I', nextval('wi.invoice_no')),
  document_id     uuid unique references wi.document,
  supplier_id     uuid references wi.supplier,
  number          text,
  number_norm     text generated always as (nullif(regexp_replace(upper(coalesce(number, '')), '[^A-Z0-9]', '', 'g'), '')) stored,
  invoice_date    date,
  due_date        date,
  subtotal_paisa  bigint,
  discount_paisa  bigint not null default 0,
  tax_paisa       bigint not null default 0,
  other_paisa     bigint not null default 0,
  total_paisa     bigint,
  state           wi.invoice_state not null default 'check',
  -- Results of the arithmetic and duplicate checks: [{"code": "...", "ok": true, "detail": {...}}]
  checks          jsonb not null default '[]',
  -- Lowest confidence among the fields that matter; 1 when a person typed or confirmed it.
  confidence      real,
  duplicate_of    uuid references wi.invoice,
  confirmed_by    uuid references wi.person,
  confirmed_at    timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  created_by      uuid references wi.person
);
create index invoice_supplier on wi.invoice (supplier_id, invoice_date desc);
create index invoice_state on wi.invoice (state, created_at desc);
-- The same bill number from the same supplier can be confirmed only once.
create unique index invoice_once on wi.invoice (supplier_id, number_norm) where state = 'confirmed' and number_norm is not null;
create trigger touch before update on wi.invoice for each row execute function wi.touch();

create table wi.invoice_line (
  id              uuid primary key default gen_random_uuid(),
  invoice_id      uuid not null references wi.invoice on delete cascade,
  pos             int not null,
  raw_text        text,
  description     text not null default '',
  product_id      uuid references wi.product,
  -- How the product was found: learned from a person, a close match (needs a person), or by a person.
  product_from    text check (product_from in ('learned', 'similar', 'person')),
  product_score   real,
  cartons         int check (cartons >= 0),
  pack_size       int check (pack_size > 0),
  loose_pieces    int not null default 0 check (loose_pieces >= 0),
  rate_paisa      bigint check (rate_paisa >= 0),
  rate_per        text not null default 'piece' check (rate_per in ('piece', 'carton')),
  discount_paisa  bigint not null default 0,
  amount_paisa    bigint,
  confidence      real,
  adds_up         boolean,  -- quantity × rate is the amount; null when something is missing to check it
  spot            jsonb,  -- where it stands on the paper: {"page":0,"at":[four corners, 0..1]}
  pieces          int generated always as (coalesce(cartons, 0) * coalesce(pack_size, 0) + loose_pieces) stored,
  unique (invoice_id, pos)
);
create index invoice_line_product on wi.invoice_line (product_id);

create table wi.payment (
  id            uuid primary key default gen_random_uuid(),
  supplier_id   uuid not null references wi.supplier,
  invoice_id    uuid references wi.invoice,
  amount_paisa  bigint not null check (amount_paisa <> 0),
  paid_on       date not null default current_date,
  method        text not null default 'cash',
  reference     text,
  -- A wrong payment is undone with an equal negative one.
  reverses      uuid unique references wi.payment,
  created_at    timestamptz not null default now(),
  created_by    uuid not null references wi.person
);
create index payment_supplier on wi.payment (supplier_id, paid_on desc);
create index payment_invoice on wi.payment (invoice_id);
create trigger permanent before update or delete on wi.payment for each row execute function wi.never_changes();

-- Price of one piece on a confirmed invoice line, after the line discount.
create function wi.line_piece_cost(l wi.invoice_line) returns numeric language sql immutable as $$
  select case when l.pieces > 0 and l.amount_paisa is not null then l.amount_paisa::numeric / l.pieces
              when l.rate_per = 'piece' then l.rate_paisa::numeric
              when l.pack_size > 0 then l.rate_paisa::numeric / l.pack_size end;
$$;

-- Latest confirmed purchase price of each product. Stock is valued at this price.
create view wi.product_cost as
select distinct on (l.product_id) l.product_id, wi.line_piece_cost(l) as piece_cost_paisa, i.invoice_date, i.id as invoice_id, i.supplier_id
  from wi.invoice_line l join wi.invoice i on i.id = l.invoice_id
 where i.state = 'confirmed' and l.product_id is not null and wi.line_piece_cost(l) is not null
 order by l.product_id, i.invoice_date desc nulls last, i.confirmed_at desc;

create function wi.invoice_confirm(p_token text, p_invoice uuid) returns wi.invoice
language plpgsql security definer set search_path = wi, pg_temp as $$
declare v_person uuid := require(p_token, 'invoice.check'); i invoice; v_missing int; l invoice_line;
begin
  select * into i from invoice where id = p_invoice for update;
  if i.id is null then perform fail('WI003', 'This invoice was not found.'); end if;
  if i.state <> 'check' then perform fail('WI004', 'This invoice is already finished.', jsonb_build_object('state', i.state)); end if;
  if i.supplier_id is null then perform fail('WI005', 'Choose the supplier first.'); end if;
  select count(*) into v_missing from invoice_line where invoice_id = i.id and (product_id is null or pieces = 0);
  if v_missing > 0 or not exists (select 1 from invoice_line where invoice_id = i.id) then
    perform fail('WI005', 'Every line needs a product and a quantity.', jsonb_build_object('lines', v_missing)); end if;
  if exists (select 1 from invoice where supplier_id = i.supplier_id and number_norm = i.number_norm and state = 'confirmed' and id <> i.id) then
    perform fail('WI004', 'This bill number from this supplier was already confirmed.', jsonb_build_object('number', i.number)); end if;
  update invoice set state = 'confirmed', confirmed_by = v_person, confirmed_at = now(), confidence = 1 where id = i.id returning * into i;
  -- The person has now confirmed what this supplier calls each product. Remember it.
  for l in select * from invoice_line where invoice_id = i.id and length(trim(description)) > 2 loop
    insert into product_alias (supplier_id, text_norm, product_id, pack_size, confirmed_by, times_used)
    values (i.supplier_id, alias_norm(l.description), l.product_id, l.pack_size, v_person, 1)
    on conflict (supplier_id, text_norm) do update set product_id = excluded.product_id, pack_size = coalesce(excluded.pack_size, product_alias.pack_size),
      confirmed_by = excluded.confirmed_by, confirmed_at = now(), times_used = product_alias.times_used + 1;
  end loop;
  perform _event('invoice_confirmed', v_person, 'invoice', i.id, jsonb_build_object('number', i.number, 'total_paisa', i.total_paisa),
    jsonb_strip_nulls(jsonb_build_object('supplier', i.supplier_id, 'document', i.document_id,
      'product', (select jsonb_agg(distinct product_id) from invoice_line where invoice_id = i.id))));
  perform case_settled('invoice_check', 'invoice', i.id, 'confirmed');
  perform case_settled('invoice_duplicate', 'invoice', i.id, 'confirmed');
  -- The truck is often faster than the bill: compare with goods that were already received.
  perform _invoice_settle(i.id);
  return i;
end $$;

-- Letter case, spacing and punctuation differ from bill to bill; the words and sizes do not.
create function wi.alias_norm(t text) returns text language sql immutable set search_path = wi, pg_temp as $$
  select trim(regexp_replace(regexp_replace(lower(coalesce(t, '')), '[^a-z0-9%.\u0600-\u06FF]+', ' ', 'g'), '\s+', ' ', 'g'));
$$;

create function wi.payment_record(p_token text, p_supplier uuid, p_amount bigint, p_invoice uuid default null, p_paid_on date default current_date,
  p_method text default 'cash', p_reference text default null) returns wi.payment
language plpgsql security definer set search_path = wi, pg_temp as $$
declare v_person uuid := require(p_token, 'payment.record'); p payment;
begin
  if p_amount is null or p_amount <= 0 then perform fail('WI005', 'Enter the amount paid.'); end if;
  insert into payment (supplier_id, invoice_id, amount_paisa, paid_on, method, reference, created_by)
  values (p_supplier, p_invoice, p_amount, coalesce(p_paid_on, current_date), p_method, p_reference, v_person) returning * into p;
  perform _event('payment_recorded', v_person, 'payment', p.id, jsonb_build_object('amount_paisa', p_amount, 'method', p_method),
    jsonb_strip_nulls(jsonb_build_object('supplier', p_supplier, 'invoice', p_invoice)));
  return p;
end $$;

create function wi.payment_undo(p_token text, p_payment uuid) returns wi.payment
language plpgsql security definer set search_path = wi, pg_temp as $$
declare v_person uuid := require(p_token, 'payment.record'); o payment; p payment;
begin
  select * into o from payment where id = p_payment;
  if o.id is null then perform fail('WI003', 'This payment was not found.'); end if;
  if o.reverses is not null or exists (select 1 from payment where reverses = o.id) then perform fail('WI004', 'This payment was already undone.'); end if;
  insert into payment (supplier_id, invoice_id, amount_paisa, method, reference, reverses, created_by)
  values (o.supplier_id, o.invoice_id, -o.amount_paisa, o.method, o.reference, o.id, v_person) returning * into p;
  perform _event('payment_undone', v_person, 'payment', o.id, jsonb_build_object('amount_paisa', o.amount_paisa),
    jsonb_strip_nulls(jsonb_build_object('supplier', o.supplier_id, 'invoice', o.invoice_id)));
  return p;
end $$;
