-- WhatsApp messages with a hard monthly limit, and the read-only views behind reports.

create type wi.wa_state as enum ('received', 'queued', 'sent', 'delivered', 'read', 'failed', 'held');
create table wi.wa_message (
  id            uuid primary key default gen_random_uuid(),
  wa_id         text unique,
  outgoing      boolean not null,
  phone         text not null,
  person_id     uuid references wi.person,
  kind          text not null,
  purpose       text not null default 'chat' check (purpose in ('chat', 'question', 'alert', 'summary', 'document')),
  body          text,
  payload       jsonb not null default '{}',
  question_id   uuid references wi.question,
  document_id   uuid references wi.document,
  state         wi.wa_state not null,
  error         text,
  at            timestamptz not null default now(),
  delivered_at  timestamptz
);
create index wa_message_phone on wi.wa_message (phone, at desc);
create index wa_message_month on wi.wa_message (at) where outgoing;

-- How far each background task has come, so nothing is told twice and nothing is skipped after a restart.
create table wi.bookmark (
  name  text primary key,
  at    bigint not null default 0,
  day   date
);

-- Every call to the optional cloud model, so the monthly limit holds and the owner sees the use.
create table wi.cloud_use (
  id             bigint generated always as identity primary key,
  at             timestamptz not null default now(),
  purpose        text not null check (purpose in ('bill', 'question')),
  model          text not null,
  input_tokens   int not null default 0,
  output_tokens  int not null default 0,
  ok             boolean not null default true
);
create index cloud_use_at on wi.cloud_use (at);

-- Messages that count against the free monthly allowance: everything sent and not failed.
create function wi.wa_used(p_month date default current_date) returns int
language sql stable security definer set search_path = wi, pg_temp as $$
  select count(*)::int from wa_message where outgoing and state in ('sent', 'delivered', 'read')
     and at >= date_trunc('month', p_month::timestamptz) and at < date_trunc('month', p_month::timestamptz) + interval '1 month';
$$;

-- ---------------------------------------------------------------------------------------------
-- Reports
-- ---------------------------------------------------------------------------------------------
create view wi.stock_value as
select s.*, c.piece_cost_paisa, round(s.pieces * c.piece_cost_paisa)::bigint as value_paisa
  from wi.stock s left join wi.product_cost c on c.product_id = s.product_id;

create view wi.supplier_account as
select s.id as supplier_id, s.name,
       coalesce(i.bills, 0)::int as bills, coalesce(i.total, 0)::bigint as billed_paisa,
       coalesce(p.paid, 0)::bigint as paid_paisa,
       -- What missing goods are worth at the price on the bill. Damaged pieces are never counted as
       -- received, so they are already inside the difference.
       coalesce(d.claim, 0)::bigint as claim_paisa,
       (coalesce(i.total, 0) - coalesce(p.paid, 0))::bigint as owed_paisa
  from wi.supplier s
  left join (select supplier_id, count(*) bills, sum(total_paisa) total from wi.invoice where state = 'confirmed' group by 1) i on i.supplier_id = s.id
  left join (select supplier_id, sum(amount_paisa) paid from wi.payment group by 1) p on p.supplier_id = s.id
  left join lateral (
    select sum(greatest(0, -x.difference_paisa))::bigint claim
      from wi.invoice v cross join lateral wi.invoice_compare(v.id) x
     where v.supplier_id = s.id and v.state = 'confirmed' and exists (select 1 from wi.receiving r where r.invoice_id = v.id and r.state = 'verified')) d on true;

create view wi.invoice_status as
select i.*, s.name as supplier_name, d.source as document_source, d.received_at,
       coalesce(p.paid, 0)::bigint as paid_paisa,
       case when i.state = 'cancelled' then 'cancelled' when i.state = 'check' then 'check'
            when not exists (select 1 from wi.receiving r where r.invoice_id = i.id and r.state = 'verified') then 'waiting_for_goods'
            when exists (select 1 from wi.invoice_compare(i.id) c where c.difference <> 0) then 'difference'
            else 'matched' end as status
  from wi.invoice i
  left join wi.supplier s on s.id = i.supplier_id
  left join wi.document d on d.id = i.document_id
  left join (select invoice_id, sum(amount_paisa) paid from wi.payment group by 1) p on p.invoice_id = i.id;

-- Cartons through the gate on one day: what the records say next to what the cameras saw.
create function wi.gate_day(p_day date) returns table (recorded_in int, recorded_out int, seen_in int, seen_out int, unsure int, unexplained int, gate_blind_minutes int)
language sql stable security definer set search_path = wi, pg_temp as $$
  with day as (select (p_day::timestamp at time zone timezone) a, ((p_day + 1)::timestamp at time zone timezone) b from site)
  select
    (select coalesce(sum(l.cartons), 0) from receiving_line l join receiving r on r.id = l.receiving_id, day where r.state = 'verified' and r.verified_at >= a and r.verified_at < b)::int,
    (select count(distinct l.carton_id) + coalesce(sum(l.pieces / nullif(l.pack_size, 0)) filter (where l.account = 'bulk'), 0)
       from dispatch_load l join dispatch d on d.id = l.dispatch_id, day where l.undone_at is null and d.state = 'closed' and d.closed_at >= a and d.closed_at < b)::int,
    (select coalesce(sum(cartons), 0) from movement, day where direction = 'in' and verdict in ('yes', 'auto_yes') and started_at >= a and started_at < b)::int,
    (select coalesce(sum(cartons), 0) from movement, day where direction = 'out' and verdict in ('yes', 'auto_yes') and started_at >= a and started_at < b)::int,
    (select count(*) from movement, day where direction in ('in', 'out') and verdict in ('pending', 'unsure') and started_at >= a and started_at < b)::int,
    (select count(*) from movement, day where match_state = 'unmatched' and started_at >= a and started_at < b)::int,
    (select coalesce(round(sum(extract(epoch from least(coalesce(g.to_at, now()), b) - greatest(g.from_at, a))) / 60), 0)
       from camera_gap g join camera c on c.id = g.camera_id, day where c.is_gate and g.from_at < b and coalesce(g.to_at, now()) > a)::int;
$$;

-- One delivery or dispatch: cartons on record next to cartons the gate cameras saw. Cameras never see
-- exactly the same number (trolleys, people in the way), so the usual share of this warehouse is
-- learned from earlier ones, and only an unusual one is brought to a person.
create table wi.gate_check (
  subject_type   text not null check (subject_type in ('receiving', 'dispatch')),
  subject_id     uuid not null,
  from_at        timestamptz not null,
  to_at          timestamptz not null,
  recorded       int not null,
  seen           int not null,
  unsure         int not null,
  likely         real not null default 0,  -- seen, with every unsure one counted by its probability
  blind_minutes  int not null,
  usual          real,      -- usual share of what is recorded that is seen, once enough earlier ones exist
  unusual        boolean not null default false,
  at             timestamptz not null default now(),
  primary key (subject_type, subject_id)
);
create index gate_check_at on wi.gate_check (subject_type, at desc);

-- A label read by a camera. Updates only the "last seen" fields, never the recorded place.
create function wi.carton_seen(p_carton uuid, p_camera uuid, p_zone uuid, p_at timestamptz) returns void
language sql security definer set search_path = wi, pg_temp as $$
  update carton set seen_zone_id = p_zone, seen_camera = p_camera, seen_at = p_at where id = p_carton and (seen_at is null or seen_at < p_at);
$$;

-- The best answer to "where is this carton now?": the newer of what a person scanned and what a
-- camera read from the label. Both stay visible, and the source is always named.
create view wi.carton_now as
select c.*, wi.carton_pieces(c.id) as pieces, p.name as product_name, p.brand,
       case when s.newer then c.seen_zone_id else c.zone_id end as place_id,
       case when s.newer then 'camera' when c.zone_id is not null then 'person' end as place_from,
       case when s.newer then c.seen_at else c.zone_at end as place_at,
       z.name as place_name
  from wi.carton c
  join wi.product p on p.id = c.product_id
  cross join lateral (select c.seen_zone_id is not null and c.seen_zone_id is distinct from c.zone_id and c.seen_at > coalesce(c.zone_at, '-infinity') as newer) s
  left join wi.zone z on z.id = case when s.newer then c.seen_zone_id else c.zone_id end;

-- An invoice may be edited only until a person confirms it.
create function wi.invoice_line_guard() returns trigger language plpgsql security definer set search_path = wi, pg_temp as $$
begin
  if exists (select 1 from invoice where id = coalesce(new.invoice_id, old.invoice_id) and state <> 'check') then
    perform fail('WI004', 'This invoice is confirmed. Cancel it to enter it again.'); end if;
  return coalesce(new, old);
end $$;
create trigger guard before insert or update or delete on wi.invoice_line for each row execute function wi.invoice_line_guard();

create function wi.invoice_guard() returns trigger language plpgsql security definer set search_path = wi, pg_temp as $$
begin
  if old.state <> 'check' and (new.supplier_id, new.number, new.total_paisa, new.discount_paisa, new.tax_paisa) is distinct from (old.supplier_id, old.number, old.total_paisa, old.discount_paisa, old.tax_paisa) then
    perform fail('WI004', 'This invoice is confirmed. Cancel it to enter it again.'); end if;
  if new.state = 'confirmed' and old.state <> 'confirmed' and new.confirmed_by is null then
    perform fail('WI002', 'Only a person can confirm an invoice.'); end if;
  return new;
end $$;
create trigger guard before update on wi.invoice for each row execute function wi.invoice_guard();

create function wi.invoice_cancel(p_token text, p_invoice uuid, p_reason text) returns wi.invoice
language plpgsql security definer set search_path = wi, pg_temp as $$
declare v_person uuid := require(p_token, 'invoice.check'); i invoice;
begin
  select * into i from invoice where id = p_invoice for update;
  if i.id is null then perform fail('WI003', 'This invoice was not found.'); end if;
  if i.state = 'cancelled' then perform fail('WI004', 'This invoice is already cancelled.'); end if;
  if i.state = 'confirmed' and not may((actor(p_token)).role, 'payment.record') then perform fail('WI002', 'Only the owner can cancel a confirmed invoice.'); end if;
  if exists (select 1 from receiving where invoice_id = i.id and state = 'verified') then
    perform fail('WI004', 'Goods were received against this invoice. Unlink the delivery first.'); end if;
  update invoice set state = 'cancelled' where id = i.id returning * into i;
  perform case_settled('invoice_check', 'invoice', i.id, 'cancelled');
  perform case_settled('invoice_duplicate', 'invoice', i.id, 'cancelled');
  perform _event('invoice_cancelled', v_person, 'invoice', i.id, jsonb_build_object('reason', p_reason, 'number', i.number));
  return i;
end $$;

-- A bill that never was a file, or that no reader could make sense of: a person types it in.
create function wi.invoice_by_hand(p_token text, p_document uuid default null, p_supplier uuid default null) returns wi.invoice
language plpgsql security definer set search_path = wi, pg_temp as $$
declare v_person uuid := require(p_token, 'invoice.check'); i invoice; d document;
begin
  if p_document is not null then
    select * into d from document where id = p_document for update;
    if d.id is null then perform fail('WI003', 'This document was not found.'); end if;
    select * into i from invoice where document_id = d.id;
    if i.id is not null then return i; end if;
    update document set state = 'read', error = null, read_at = coalesce(read_at, now()) where id = d.id;
  end if;
  insert into invoice (document_id, supplier_id, created_by) values (p_document, coalesce(p_supplier, d.supplier_id), v_person) returning * into i;
  perform _event('invoice_typed', v_person, 'invoice', i.id, '{}', jsonb_strip_nulls(jsonb_build_object('document', p_document, 'supplier', i.supplier_id)));
  perform case_open('invoice_check', 'invoice', i.id, jsonb_build_object('number', i.code, 'reasons', '[{"code":"no_lines"}]'::jsonb), 1.5,
    jsonb_strip_nulls(jsonb_build_object('document', p_document, 'supplier', i.supplier_id)));
  return i;
end $$;

-- The web server writes the catalogue, cameras and settings itself, so it must also say who changed
-- what. It can do that only with the person's own token and only for these kinds of change: never for
-- anything that moves stock.
create function wi.change_note(p_token text, p_action text, p_kind text, p_subject_type text, p_subject_id uuid, p_data jsonb default '{}', p_links jsonb default '{}') returns bigint
language plpgsql security definer set search_path = wi, pg_temp as $$
declare v_person uuid := require(p_token, p_action);
begin
  if p_kind not in ('thing_added', 'thing_changed', 'settings_changed', 'document_added') then perform fail('WI002', 'You are not allowed to do this.'); end if;
  return _event(p_kind, v_person, p_subject_type, p_subject_id, p_data, p_links);
end $$;

-- Answers kept for phones that repeat a request are needed only for a while.
create function wi.request_tidy() returns bigint
language sql security definer set search_path = wi, pg_temp as $$
  with gone as (delete from request where created_at < now() - interval '7 days' returning 1) select count(*) from gone;
$$;
