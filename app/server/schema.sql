-- Qayam Traders ERP schema. Safe to run on every start (idempotent).

create table if not exists users (
  id            serial primary key,
  username      text unique not null check (username ~ '^[a-z0-9._-]{3,30}$'),
  name          text not null,
  role          text not null check (role in ('admin','accountant','salesman')),
  pass_hash     text not null,
  active        boolean not null default true,
  must_change   boolean not null default false,
  token_version int not null default 0,
  phone         text not null default '',
  created_at    timestamptz not null default now()
);

create table if not exists settings (
  key   text primary key,
  value jsonb not null
);

create table if not exists accounts (
  code   text primary key,
  name   text not null,
  type   char(1) not null check (type in ('A','B','C','D','E')),  -- A asset, B liability, C income, D expense, E equity
  grp    text not null default '',
  system boolean not null default false
);

create table if not exists parties (
  id           serial primary key,
  kind         char(1) not null check (kind in ('C','V')),           -- C customer, V supplier
  name         text not null,
  city         text not null default '',
  phone        text not null default '',
  address      text not null default '',
  ntn          text not null default '',
  credit_limit numeric(14,2) not null default 0,
  legacy_ref   text unique,
  active       boolean not null default true,
  created_at   timestamptz not null default now()
);

create table if not exists products (
  id        serial primary key,
  name      text not null,
  category  text not null default '',
  unit      text not null default 'pc',
  cost      numeric(14,2) not null default 0,
  price     numeric(14,2) not null default 0,
  stock     numeric(14,3) not null default 0,
  reorder   numeric(14,3) not null default 0,
  aliases   text not null default '',          -- extra words for voice matching, e.g. "ghee, desi ghee"
  legacy_id int unique,
  active    boolean not null default true
);

create table if not exists journals (
  id          serial primary key,
  no          text not null,
  date        date not null,
  type        text not null,
  memo        text not null default '',
  ref_invoice int,
  legacy      boolean not null default false,
  created_by  int references users(id),
  created_at  timestamptz not null default now()
);
create index if not exists journals_date on journals(date);
create index if not exists journals_ref on journals(ref_invoice);

create table if not exists journal_lines (
  id         serial primary key,
  journal_id int not null references journals(id) on delete cascade,
  account    text not null references accounts(code),
  party_id   int references parties(id),
  debit      numeric(14,2) not null default 0 check (debit >= 0),
  credit     numeric(14,2) not null default 0 check (credit >= 0)
);
create index if not exists jl_account on journal_lines(account);
create index if not exists jl_party on journal_lines(party_id);
create index if not exists jl_journal on journal_lines(journal_id);

-- Debit must equal credit for every journal. Checked by the database at commit time.
create or replace function check_journal_balance() returns trigger language plpgsql as $$
declare d numeric; c numeric; jid int;
begin
  jid := coalesce(new.journal_id, old.journal_id);
  select coalesce(sum(debit),0), coalesce(sum(credit),0) into d, c from journal_lines where journal_id = jid;
  if d <> c then
    raise exception 'Journal % is not balanced (debit %, credit %)', jid, d, c;
  end if;
  return null;
end $$;
drop trigger if exists trg_journal_balance on journal_lines;
create constraint trigger trg_journal_balance after insert or update or delete on journal_lines
  deferrable initially deferred for each row execute function check_journal_balance();

create table if not exists invoices (
  id          serial primary key,
  kind        text not null check (kind in ('sale','purchase','sale_return','purchase_return')),
  no          text not null,
  date        date not null,
  party_id    int references parties(id),
  subtotal    numeric(14,2) not null default 0,
  discount    numeric(14,2) not null default 0,
  tax_pct     numeric(6,2)  not null default 0,
  tax         numeric(14,2) not null default 0,
  total       numeric(14,2) not null default 0,
  paid        numeric(14,2) not null default 0,
  pay_account text,
  note        text not null default '',
  legacy      boolean not null default false,
  source      text not null default 'app',      -- app | voice | import
  created_by  int references users(id),
  created_at  timestamptz not null default now(),
  unique (kind, no)
);
create index if not exists invoices_date on invoices(date);
create index if not exists invoices_party on invoices(party_id);

create table if not exists invoice_lines (
  id         serial primary key,
  invoice_id int not null references invoices(id) on delete cascade,
  product_id int references products(id),
  qty        numeric(14,3) not null,
  rate       numeric(14,2) not null,
  cost       numeric(14,2) not null default 0,
  amount     numeric(14,2) not null
);
create index if not exists il_invoice on invoice_lines(invoice_id);
-- trade price (TP) of the item when the bill was made, so the invoice can show the discount given
alter table invoice_lines add column if not exists tp numeric(14,2);
alter table invoices add column if not exists edited_at timestamptz;
alter table invoices add column if not exists edited_by int;
-- a return can point to the bill it returns from
alter table invoices add column if not exists ref_no text not null default '';

create table if not exists counters (
  key text primary key,
  n   int not null
);

create table if not exists voice_drafts (
  id          serial primary key,
  text        text not null,
  draft       jsonb not null,
  status      text not null default 'pending' check (status in ('pending','approved','rejected')),
  created_by  int references users(id),
  decided_at  timestamptz,
  result      jsonb,
  created_at  timestamptz not null default now()
);

create table if not exists audit_log (
  id        bigserial primary key,
  user_id   int,
  action    text not null,
  entity    text not null,
  entity_id text,
  data      jsonb,
  at        timestamptz not null default now()
);

-- ---------- roles: owner (approves), manager (daily entries) ----------
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'users_role_check' and pg_get_constraintdef(oid) like '%owner%') then
    alter table users drop constraint if exists users_role_check;
    alter table users add constraint users_role_check check (role in ('admin','owner','manager','accountant','salesman'));
  end if;
end $$;

-- ---------- approvals: big entries wait here until an owner approves ----------
create table if not exists approvals (
  id           serial primary key,
  kind         text not null,              -- sale | purchase | sale_return | purchase_return | receipt | payment | expense | voucher
  amount       numeric(14,2) not null,
  party_id     int references parties(id) on delete set null,
  summary      text not null default '',
  payload      jsonb not null,
  status       text not null default 'pending' check (status in ('pending','approved')),
  requested_by int references users(id),
  requested_at timestamptz not null default now(),
  decided_by   int references users(id),
  decided_at   timestamptz,
  result       jsonb
);
create index if not exists approvals_status on approvals(status, requested_at desc);

-- ---------- in-app notifications ----------
create table if not exists notices (
  id         bigserial primary key,
  user_id    int not null references users(id) on delete cascade,
  title      text not null,
  body       text not null default '',
  link       text not null default '',
  created_at timestamptz not null default now(),
  read_at    timestamptz
);
create index if not exists notices_user on notices(user_id, id desc);

-- ---------- speed: indexes for the common joins ----------
create index if not exists il_product on invoice_lines(product_id);
create index if not exists invoices_kind_date on invoices(kind, date desc, id desc);
create index if not exists invoices_created_by on invoices(created_by);
create index if not exists journals_type_date on journals(type, date);
create index if not exists jl_account_party on journal_lines(account, party_id);
create index if not exists audit_at on audit_log(id desc);

-- One round trip to post any number of balanced journals (the server is far from the database, so fewer trips = faster).
-- p: [{date, type, prefix, memo, ref_invoice, user_id, lines:[{account, party_id, debit, credit}]}]
create or replace function post_journals(p jsonb) returns jsonb language plpgsql as $$
declare j jsonb; lock_d text; n int; jid int; no_ text; fy text; y int; m int; out_ jsonb := '[]'::jsonb; d numeric; c numeric;
begin
  select value->>'lock_date' into lock_d from settings where key = 'company';
  for j in select * from jsonb_array_elements(p) loop
    if lock_d ~ '^\d{4}-\d{2}-\d{2}$' and (j->>'date')::date <= lock_d::date then
      raise exception 'Books are closed up to %. Use a later date, or ask the owner to open the period.', lock_d using errcode = 'P0001';
    end if;
    select coalesce(sum((l->>'debit')::numeric),0), coalesce(sum((l->>'credit')::numeric),0) into d, c from jsonb_array_elements(j->'lines') l;
    if d <> c or d <= 0 then raise exception 'Debit (%) and credit (%) must be equal.', d, c using errcode = 'P0001'; end if;
    y := extract(year from (j->>'date')::date); m := extract(month from (j->>'date')::date);
    if m < 7 then y := y - 1; end if;
    fy := lpad((y % 100)::text, 2, '0') || lpad(((y + 1) % 100)::text, 2, '0');
    insert into counters(key, n) values ((j->>'prefix') || '-' || fy, 1) on conflict (key) do update set n = counters.n + 1 returning counters.n into n;
    no_ := (j->>'prefix') || '-' || fy || '-' || lpad(n::text, 4, '0');
    insert into journals(no, date, type, memo, ref_invoice, created_by, vkind, reverses) values (no_, (j->>'date')::date, j->>'type', coalesce(j->>'memo',''), (j->>'ref_invoice')::int, (j->>'user_id')::int, coalesce(j->>'vkind',''), (j->>'reverses')::int) returning id into jid;
    insert into journal_lines(journal_id, account, party_id, debit, credit)
      select jid, l->>'account', (l->>'party_id')::int, coalesce((l->>'debit')::numeric,0), coalesce((l->>'credit')::numeric,0)
      from jsonb_array_elements(j->'lines') l where coalesce((l->>'debit')::numeric,0) > 0 or coalesce((l->>'credit')::numeric,0) > 0;
    out_ := out_ || jsonb_build_object('id', jid, 'no', no_);
  end loop;
  return out_;
end $$;

-- =====================================================================
-- Phase 1 upgrade: loans, vouchers & reversals, banking, assets, payroll, barcodes
-- =====================================================================

-- products: SKU and barcode (scanner / camera)
alter table products add column if not exists sku text not null default '';
alter table products add column if not exists barcode text not null default '';
create index if not exists products_barcode on products(barcode) where barcode <> '';

-- journals: voucher kind, and reversal instead of deleting (keeps the audit trail)
alter table journals add column if not exists vkind text not null default '';
alter table journals add column if not exists reverses int;
alter table journals add column if not exists reversed_by int;
create index if not exists journals_no on journals(no);

-- loans: money we lent (G = given) or borrowed (T = taken).
-- book = business: posted to the books through its own ledger account.
-- book = personal: kept only here, never mixed into the business accounts.
create table if not exists loans (
  id            serial primary key,
  no            text not null unique,
  direction     char(1) not null check (direction in ('G','T')),
  book          text not null default 'business' check (book in ('business','personal')),
  person        text not null,
  phone         text not null default '',
  cnic          text not null default '',
  account       text references accounts(code),
  principal     numeric(14,2) not null default 0,
  interest_pct  numeric(6,2) not null default 0,
  start_date    date not null,
  installments  int not null default 1 check (installments between 1 and 600),
  frequency     text not null default 'monthly' check (frequency in ('weekly','monthly','once')),
  note          text not null default '',
  status        text not null default 'active' check (status in ('active','closed','written_off')),
  created_by    int references users(id),
  created_at    timestamptz not null default now()
);
create table if not exists loan_txns (
  id           serial primary key,
  loan_id      int not null references loans(id) on delete cascade,
  date         date not null,
  kind         text not null check (kind in ('disburse','repay','charge','writeoff','opening')),
  amount       numeric(14,2) not null check (amount > 0),
  principal    numeric(14,2) not null default 0,
  interest     numeric(14,2) not null default 0,
  cash_account text,
  journal_id   int references journals(id) on delete set null,
  note         text not null default '',
  created_by   int references users(id),
  created_at   timestamptz not null default now()
);
create index if not exists loan_txns_loan on loan_txns(loan_id, date);

-- bank reconciliation: when a bank line cleared on the statement
create table if not exists bank_clear (
  line_id     int primary key references journal_lines(id) on delete cascade,
  cleared_on  date not null,
  by_user     int references users(id),
  at          timestamptz not null default now()
);
create table if not exists bank_statements (
  account     text not null references accounts(code),
  as_on       date not null,
  balance     numeric(14,2) not null,
  by_user     int references users(id),
  at          timestamptz not null default now(),
  primary key (account, as_on)
);

-- fixed assets with straight-line monthly depreciation
create table if not exists assets (
  id            serial primary key,
  name          text not null,
  category      text not null default '',
  account       text not null references accounts(code),
  cost          numeric(14,2) not null check (cost > 0),
  salvage       numeric(14,2) not null default 0,
  life_months   int not null check (life_months > 0),
  start_date    date not null,
  disposed_on   date,
  note          text not null default '',
  created_by    int references users(id),
  created_at    timestamptz not null default now()
);
create table if not exists asset_dep (
  asset_id   int not null references assets(id) on delete cascade,
  month      date not null,
  amount     numeric(14,2) not null,
  journal_id int references journals(id) on delete set null,
  primary key (asset_id, month)
);

-- payroll: employees, monthly salary runs
create table if not exists employees (
  id          serial primary key,
  name        text not null,
  phone       text not null default '',
  cnic        text not null default '',
  designation text not null default '',
  salary      numeric(14,2) not null default 0,
  join_date   date,
  account     text references accounts(code),       -- salary expense ledger (Payroll group)
  payable     text references accounts(code),       -- this person's salary payable / advance ledger
  user_id     int references users(id),
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);
create table if not exists payroll_runs (
  id          serial primary key,
  month       date not null unique,
  total       numeric(14,2) not null,
  journal_id  int references journals(id) on delete set null,
  lines       jsonb not null,
  created_by  int references users(id),
  created_at  timestamptz not null default now()
);

-- ---------- cheques: received from customers / issued to suppliers; posted to the bank when cleared ----------
create table if not exists cheques (
  id          serial primary key,
  direction   char(1) not null check (direction in ('R','I')),      -- R received, I issued
  cheque_no   text not null,
  bank_name   text not null default '',                              -- the cheque's bank (for received cheques)
  account     text not null references accounts(code),               -- our bank account it goes into / comes out of
  party_id    int references parties(id),
  amount      numeric(14,2) not null check (amount > 0),
  cheque_date date not null,
  status      text not null default 'pending' check (status in ('pending','approval','cleared','bounced','cancelled')),
  cleared_on  date,
  journal_id  int references journals(id) on delete set null,
  approval_id int,
  reason      text not null default '',
  note        text not null default '',
  created_by  int references users(id),
  created_at  timestamptz not null default now()
);
create index if not exists cheques_status on cheques(status, cheque_date);

-- ---------- batches with expiry (expiry report) ----------
create table if not exists product_batches (
  id          serial primary key,
  product_id  int not null references products(id) on delete cascade,
  batch       text not null default '',
  qty         numeric(14,3) not null default 0,
  expiry      date not null,
  note        text not null default '',
  created_by  int references users(id),
  created_at  timestamptz not null default now()
);
create index if not exists batches_expiry on product_batches(expiry);
