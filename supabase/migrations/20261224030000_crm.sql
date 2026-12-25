-- The control panel, part 7: the CRM.
--
--   1. leads: dukans and distributors on their way to TezDukan, stage by stage
--   2. follow-ups, notes and tags, on a lead, a person, a dukan or a distributor
--   3. the pipeline moves by itself when a dukan signs up, is approved or is refused
--   4. saving leads, follow-ups and tags through the panel's one door, so the log, Undo,
--      "later" and the assistant work for them too
--   5. "what happened?": a call or visit written down in one go with the next step
--   6. coupons for chosen people
--   7. customers in groups (new, regular, best, gone quiet ...) and messages to a group
--   8. what the pipeline brought
--   9. reminders, the numbers beside the menu, the search box, files
--
-- Nothing here removes a row, a column or a function, so it also applies through the Supabase
-- connector (see DECISIONS.md, "The hosted database keeps a few retired function signatures").

-- ---------------------------------------------------------------------------------------------
-- 1. Leads
-- ---------------------------------------------------------------------------------------------
create or replace function private.lead_stages()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array['new', 'contacted', 'visited', 'agreed', 'registered', 'live', 'lost']
$$;

-- Labels as people type them: trimmed, no doubles (whatever the capitals), at most twelve.
create or replace function private.clean_tags(p_tags text[])
returns text[]
language sql
immutable
set search_path = ''
as $$
  select coalesce(array_agg(x.tag order by x.n), '{}'::text[])
    from (
      select min(c.n) as n, (array_agg(c.tag order by c.n))[1] as tag
        from (
          select t.n, left(btrim(regexp_replace(coalesce(t.tag, ''), '\s+', ' ', 'g')), 24) as tag
            from unnest(coalesce(p_tags, '{}'::text[])) with ordinality as t(tag, n)
        ) c
       where c.tag <> ''
       group by lower(c.tag)
       order by 1
       limit 12
    ) x
$$;

create table public.crm_leads (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'dukan' check (kind in ('dukan', 'distributor')),
  name text not null check (char_length(name) between 2 and 120),
  contact_name text check (char_length(contact_name) between 2 and 120),
  phone public.phone_e164,
  whatsapp public.phone_e164,
  area_id uuid references public.service_areas (id) on delete set null,
  address text check (char_length(address) <= 300),
  lat numeric(9, 6) check (lat between -90 and 90),
  lng numeric(9, 6) check (lng between -180 and 180),
  source text not null default 'other'
    check (source in ('field_visit', 'referral', 'whatsapp', 'facebook', 'call', 'app', 'booker', 'other')),
  expected_monthly_paisa bigint check (expected_monthly_paisa between 0 and 100000000000),
  stage text not null default 'new' constraint crm_leads_stage_check check (stage = any (private.lead_stages())),
  stage_since timestamptz not null default now(),
  -- How far it ever got (its place in private.lead_stages(), counted from 1), for the results.
  reached smallint not null default 1,
  assigned_to uuid references public.profiles (id) on delete set null,
  lost_reason text
    check (lost_reason in ('not_interested', 'price', 'no_smartphone', 'other_app', 'closed', 'no_answer', 'other')),
  tags text[] not null default '{}',
  note text check (char_length(note) <= 1000),
  shop_id uuid unique references public.shops (id) on delete cascade,
  org_id uuid unique references public.organizations (id) on delete cascade,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  constraint lost_reason check (stage <> 'lost' or lost_reason is not null),
  constraint crm_leads_joined_check check (
    num_nonnulls(shop_id, org_id) <= 1
    and (stage not in ('registered', 'live') or num_nonnulls(shop_id, org_id) = 1)
  )
);
comment on table public.crm_leads is
  'Dukans and distributors the team is bringing to TezDukan. The stages registered and live are set by the dukan''s own registration (private.tg_crm_follow), never by hand.';
create index crm_leads_stage_idx on public.crm_leads (stage, stage_since) where is_active;
create index crm_leads_area_id_idx on public.crm_leads (area_id);
create index crm_leads_assigned_to_idx on public.crm_leads (assigned_to);
create index crm_leads_created_by_idx on public.crm_leads (created_by);
create index crm_leads_phone_idx on public.crm_leads (phone);
create index crm_leads_whatsapp_idx on public.crm_leads (whatsapp);
create index crm_leads_name_trgm_idx on public.crm_leads using gin (name extensions.gin_trgm_ops);
create trigger set_row_metadata before insert or update on public.crm_leads
  for each row execute function private.set_row_metadata();

-- ---------------------------------------------------------------------------------------------
-- 2. Follow-ups, notes and tags
-- ---------------------------------------------------------------------------------------------
create table public.crm_tasks (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid references public.crm_leads (id) on delete cascade,
  person_id uuid references public.profiles (id) on delete cascade,
  shop_id uuid references public.shops (id) on delete cascade,
  org_id uuid references public.organizations (id) on delete cascade,
  kind text not null default 'call' check (kind in ('call', 'whatsapp', 'visit', 'other')),
  title text not null check (char_length(title) between 2 and 200),
  due_at timestamptz not null,
  assigned_to uuid references public.profiles (id) on delete set null,
  done_at timestamptz,
  done_by uuid references public.profiles (id) on delete set null,
  -- Made by the panel itself: which rule, and what it saw. The screen words it from these.
  rule text check (rule ~ '^[a-z_]{2,40}$'),
  data jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object'),
  reminded_at timestamptz,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  constraint crm_tasks_subject_check check (num_nonnulls(lead_id, person_id, shop_id, org_id) = 1)
);
comment on table public.crm_tasks is 'What someone on the team has to do next about a lead, a person, a dukan or a distributor.';
create index crm_tasks_lead_id_idx on public.crm_tasks (lead_id);
create index crm_tasks_person_id_idx on public.crm_tasks (person_id);
create index crm_tasks_shop_id_idx on public.crm_tasks (shop_id);
create index crm_tasks_org_id_idx on public.crm_tasks (org_id);
create index crm_tasks_assigned_to_idx on public.crm_tasks (assigned_to);
create index crm_tasks_done_by_idx on public.crm_tasks (done_by);
create index crm_tasks_created_by_idx on public.crm_tasks (created_by);
create index crm_tasks_open_idx on public.crm_tasks (due_at) where done_at is null and is_active;
create trigger set_row_metadata before insert or update on public.crm_tasks
  for each row execute function private.set_row_metadata();

create table public.crm_notes (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid references public.crm_leads (id) on delete cascade,
  person_id uuid references public.profiles (id) on delete cascade,
  shop_id uuid references public.shops (id) on delete cascade,
  org_id uuid references public.organizations (id) on delete cascade,
  kind text not null check (kind in ('note', 'call', 'whatsapp', 'visit', 'system')),
  outcome text check (outcome in ('reached', 'no_answer', 'call_back', 'interested', 'not_interested')),
  body text check (char_length(body) between 1 and 2000),
  -- What the panel wrote down by itself (a stage change, a coupon), worded by the screen.
  event text check (event ~ '^[a-z_]{2,40}$'),
  data jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object'),
  happened_at timestamptz not null default now(),
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  constraint crm_notes_subject_check check (num_nonnulls(lead_id, person_id, shop_id, org_id) = 1),
  constraint crm_notes_says_something_check check (num_nonnulls(body, outcome, event) > 0)
);
comment on table public.crm_notes is 'Calls, visits and notes about a lead, a person, a dukan or a distributor. Never shown to them.';
create index crm_notes_lead_id_idx on public.crm_notes (lead_id, happened_at desc);
create index crm_notes_person_id_idx on public.crm_notes (person_id, happened_at desc);
create index crm_notes_shop_id_idx on public.crm_notes (shop_id, happened_at desc);
create index crm_notes_org_id_idx on public.crm_notes (org_id, happened_at desc);
create index crm_notes_created_by_idx on public.crm_notes (created_by, happened_at desc);
-- The structure test wants every foreign key covered by an index of its own.
create index crm_notes_lead_fk_idx on public.crm_notes (lead_id);
create index crm_notes_person_fk_idx on public.crm_notes (person_id);
create index crm_notes_shop_fk_idx on public.crm_notes (shop_id);
create index crm_notes_org_fk_idx on public.crm_notes (org_id);
create trigger set_row_metadata before insert or update on public.crm_notes
  for each row execute function private.set_row_metadata();

create table public.crm_cards (
  id uuid primary key default gen_random_uuid(),
  person_id uuid unique references public.profiles (id) on delete cascade,
  shop_id uuid unique references public.shops (id) on delete cascade,
  org_id uuid unique references public.organizations (id) on delete cascade,
  tags text[] not null default '{}',
  keeper_id uuid references public.profiles (id) on delete set null,
  -- A customer's own order limits (private.order_limits): `trusted` has none, `own` has these.
  limits text not null default 'normal' check (limits in ('normal', 'trusted', 'own')),
  order_paisa bigint check (order_paisa between 10000 and 1000000000),
  open_orders integer check (open_orders between 1 and 50),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  constraint crm_cards_subject_check check (num_nonnulls(person_id, shop_id, org_id) = 1)
);
comment on table public.crm_cards is 'What the team keeps about a person, a dukan or a distributor: tags, who looks after them, and a customer''s own order limits.';
create index crm_cards_keeper_id_idx on public.crm_cards (keeper_id);
create index crm_cards_created_by_idx on public.crm_cards (created_by);
create index crm_cards_tags_idx on public.crm_cards using gin (tags);
create trigger set_row_metadata before insert or update on public.crm_cards
  for each row execute function private.set_row_metadata();

alter table public.crm_leads enable row level security;
alter table public.crm_tasks enable row level security;
alter table public.crm_notes enable row level security;
alter table public.crm_cards enable row level security;
create policy crm_leads_select on public.crm_leads for select to authenticated
  using ((select private.has_desk('crm')));
create policy crm_tasks_select on public.crm_tasks for select to authenticated
  using ((select private.has_desk('crm')) or (lead_id is null and (select private.has_desk('people', 'orders', 'support'))));
create policy crm_notes_select on public.crm_notes for select to authenticated
  using ((select private.has_desk('crm')) or (lead_id is null and (select private.has_desk('people', 'orders', 'support'))));
create policy crm_cards_select on public.crm_cards for select to authenticated
  using ((select private.has_desk('crm', 'people', 'orders', 'support')));
revoke insert, update, delete on public.crm_leads, public.crm_tasks, public.crm_notes, public.crm_cards from authenticated;
grant select on public.crm_leads, public.crm_tasks, public.crm_notes, public.crm_cards to authenticated;
grant all on public.crm_leads, public.crm_tasks, public.crm_notes, public.crm_cards to service_role;
-- Two people working the same board see each other's moves.
alter publication supabase_realtime add table public.crm_leads, public.crm_tasks;

-- Who may read and write about whom: leads are the crm desk's, the rest also the desks that
-- talk to people anyway.
create or replace function private.require_crm(p_subject text)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_subject = 'lead' then
    perform private.require_desk('crm');
  elsif p_subject in ('person', 'shop', 'org') then
    perform private.require_desk('crm', 'people', 'orders', 'support');
  else
    raise exception 'invalid_input' using errcode = '22023', detail = 'subject';
  end if;
end;
$$;

-- Name and numbers of whoever a note or follow-up is about; null when there is no such row.
create or replace function private.crm_subject(p_subject text, p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case p_subject
    when 'lead' then (
      select jsonb_build_object('kind', 'lead', 'id', l.id, 'name', l.name, 'contact', l.contact_name, 'phone', l.phone,
                                'whatsapp', l.whatsapp, 'area', a.name, 'area_ur', a.name_ur, 'state', l.stage)
        from public.crm_leads l left join public.service_areas a on a.id = l.area_id where l.id = p_id)
    when 'person' then (
      select jsonb_build_object('kind', 'person', 'id', p.id, 'name', coalesce(nullif(p.full_name, ''), p.phone::text), 'contact', null,
                                'phone', p.phone, 'whatsapp', null, 'area', null, 'area_ur', null, 'state', null)
        from public.profiles p where p.id = p_id and p.deleted_at is null)
    when 'shop' then (
      select jsonb_build_object('kind', 'shop', 'id', s.id, 'name', s.name, 'contact', nullif(o.full_name, ''), 'phone', s.phone,
                                'whatsapp', s.whatsapp, 'area', a.name, 'area_ur', a.name_ur, 'state', s.status)
        from public.shops s
        left join public.service_areas a on a.id = s.area_id
        left join public.profiles o on o.id = s.owner_id
       where s.id = p_id)
    when 'org' then (
      select jsonb_build_object('kind', 'org', 'id', g.id, 'name', g.name, 'contact', null, 'phone', g.phone,
                                'whatsapp', null, 'area', a.name, 'area_ur', a.name_ur, 'state', g.status)
        from public.organizations g left join public.service_areas a on a.id = g.area_id where g.id = p_id)
  end
$$;

create or replace function private.tg_crm_task()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.done_at is null then
    new.done_by := null;
  elsif tg_op = 'INSERT' or old.done_at is null then
    new.done_by := auth.uid();
  end if;
  -- A new time or a new pair of hands: the reminder counts again.
  if tg_op = 'UPDATE' and (new.due_at is distinct from old.due_at or new.assigned_to is distinct from old.assigned_to) then
    new.reminded_at := null;
  end if;
  return new;
end;
$$;
create trigger crm_task before insert or update on public.crm_tasks
  for each row execute function private.tg_crm_task();

create or replace function private.tg_crm_card()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.tags := private.clean_tags(new.tags);
  return new;
end;
$$;
create trigger crm_card before insert or update on public.crm_cards
  for each row execute function private.tg_crm_card();

-- ---------------------------------------------------------------------------------------------
-- 3. The pipeline
-- ---------------------------------------------------------------------------------------------
create or replace function private.tg_crm_lead()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_stages text[] := private.lead_stages();
  v_place integer := array_position(v_stages, new.stage);
  v_sync boolean := coalesce(current_setting('tezdukan.crm_sync', true), '') = 'on';
begin
  new.tags := private.clean_tags(new.tags);
  if tg_op = 'UPDATE' and new.stage is distinct from old.stage then
    -- From registration on, the dukan itself decides (it signs up, the team approves it).
    if (old.stage in ('registered', 'live') or new.stage in ('registered', 'live')) and not v_sync then
      raise exception 'invalid_transition' using errcode = '55000', detail = new.stage;
    end if;
    -- A card dropped in the wrong column and put back at once never got that far.
    if not v_sync and old.reached = array_position(v_stages, old.stage) and old.stage_since > now() - interval '15 minutes' then
      new.reached := least(old.reached, v_place);
    end if;
    new.stage_since := now();
  end if;
  if new.stage <> 'lost' then
    new.lost_reason := null;
    new.reached := greatest(new.reached, v_place);
  end if;
  return new;
end;
$$;
create trigger crm_lead before insert or update on public.crm_leads
  for each row execute function private.tg_crm_lead();

-- The lead's own history, and a word to whoever it was given to.
create or replace function private.tg_crm_lead_moved()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.crm_notes (lead_id, kind, event, data)
    values (new.id, 'system', 'made', jsonb_build_object('source', new.source, 'stage', new.stage));
  elsif new.stage is distinct from old.stage then
    insert into public.crm_notes (lead_id, kind, event, data)
    values (new.id, 'system', 'stage', jsonb_strip_nulls(jsonb_build_object(
      'from', old.stage, 'to', new.stage, 'lost_reason', new.lost_reason,
      'why', nullif(current_setting('tezdukan.crm_why', true), '')
    )));
  end if;
  if new.assigned_to is not null and new.assigned_to is distinct from auth.uid()
     and (tg_op = 'INSERT' or new.assigned_to is distinct from old.assigned_to) then
    perform private.notify(
      new.assigned_to, 'system', 'New lead for you: ' || new.name, null,
      jsonb_build_object('event', 'crm.assigned', 'lead_id', new.id, 'name', new.name), '/admin/crm/' || new.id
    );
  end if;
  return null;
end;
$$;
create trigger crm_lead_moved after insert or update of stage, assigned_to on public.crm_leads
  for each row execute function private.tg_crm_lead_moved();

-- Ties a lead to the dukan or distributor it became, at the stage that one is in.
create or replace function private.crm_join(
  p_lead_id uuid, p_shop_id uuid, p_org_id uuid, p_status public.approval_status, p_why text default null
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform set_config('tezdukan.crm_sync', 'on', true);
  perform set_config('tezdukan.crm_why', coalesce(p_why, ''), true);
  update public.crm_leads l
     set shop_id = p_shop_id, org_id = p_org_id, is_active = true,
         stage = case
           when p_status in ('approved', 'suspended') then 'live'
           when p_status = 'rejected' then 'agreed'
           else 'registered'
         end
   where l.id = p_lead_id;
  perform set_config('tezdukan.crm_why', '', true);
  perform set_config('tezdukan.crm_sync', '', true);
end;
$$;

-- A dukan or distributor signed up, was approved or was refused: its lead goes along. One that
-- registers in the app without ever being a lead becomes one, so nobody waits unseen.
create or replace function private.tg_crm_follow()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_dukan boolean := tg_table_name = 'shops';
  v_row jsonb := to_jsonb(new);
  v_owner uuid := coalesce(private.try_uuid(v_row ->> 'owner_id'), auth.uid());
  v_phones text[];
  v_lead uuid;
begin
  select l.id into v_lead from public.crm_leads l
   where case when v_dukan then l.shop_id = new.id else l.org_id = new.id end;
  if v_lead is null then
    v_phones := array_remove(array[
      v_row ->> 'phone', v_row ->> 'whatsapp', (select p.phone::text from public.profiles p where p.id = v_owner)
    ], null);
    select l.id into v_lead from public.crm_leads l
     where l.is_active and l.kind = case when v_dukan then 'dukan' else 'distributor' end
       and num_nonnulls(l.shop_id, l.org_id) = 0
       and (l.phone::text = any (v_phones) or l.whatsapp::text = any (v_phones))
     order by l.stage = 'lost', l.updated_at desc
     limit 1;
  end if;
  if v_lead is not null then
    perform private.crm_join(
      v_lead, case when v_dukan then new.id end, case when not v_dukan then new.id end, new.status, v_row ->> 'rejection_reason'
    );
  -- Seeds run without a person, and one the team added by hand was never a lead.
  elsif tg_op = 'INSERT' and auth.uid() is not null and cardinality(private.my_desks()) = 0
        and new.status in ('pending', 'approved') then
    insert into public.crm_leads (
      kind, name, contact_name, phone, whatsapp, area_id, address, lat, lng, source, stage, shop_id, org_id
    )
    values (
      case when v_dukan then 'dukan' else 'distributor' end, new.name,
      (select left(p.full_name, 120) from public.profiles p where p.id = v_owner and char_length(p.full_name) >= 2),
      new.phone, (v_row ->> 'whatsapp')::public.phone_e164, new.area_id, left(new.address_line, 300), new.lat, new.lng,
      case when v_row ->> 'onboarded_by_org_id' is not null then 'booker' else 'app' end,
      case when new.status = 'approved' then 'live' else 'registered' end,
      case when v_dukan then new.id end, case when not v_dukan then new.id end
    );
  end if;
  return null;
end;
$$;
create trigger crm_follow after insert or update of status on public.shops
  for each row execute function private.tg_crm_follow();
create trigger crm_follow after insert or update of status on public.organizations
  for each row execute function private.tg_crm_follow();

-- Those waiting for approval today are on the board from the first day.
insert into public.crm_leads (
  kind, name, contact_name, phone, whatsapp, area_id, address, lat, lng, source, stage, stage_since, shop_id, created_at, created_by
)
select 'dukan', s.name, case when char_length(p.full_name) >= 2 then left(p.full_name, 120) end, s.phone, s.whatsapp, s.area_id,
       left(s.address_line, 300), s.lat, s.lng, case when s.onboarded_by_org_id is null then 'app' else 'booker' end,
       'registered', s.created_at, s.id, s.created_at, s.created_by
  from public.shops s left join public.profiles p on p.id = s.owner_id
 where s.status = 'pending';
insert into public.crm_leads (
  kind, name, phone, area_id, address, lat, lng, source, stage, stage_since, org_id, created_at, created_by
)
select 'distributor', g.name, g.phone, g.area_id, left(g.address_line, 300), g.lat, g.lng, 'app',
       'registered', g.created_at, g.id, g.created_at, g.created_by
  from public.organizations g
 where g.status = 'pending';

-- Someone's account is gone (see the page about deleting your data): their number, their name
-- and what was written about them do not stay behind in a lead. The dukan's name and place do.
create or replace function private.tg_crm_forget()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.phone is not null then
    update public.crm_notes n
       set body = null, event = coalesce(n.event, 'forgotten'), kind = case when n.outcome is null then 'system' else n.kind end
      from public.crm_leads l
     where l.id = n.lead_id and (l.phone = old.phone or l.whatsapp = old.phone) and n.body is not null;
    update public.crm_leads l
       set phone = case when l.phone = old.phone then null else l.phone end,
           whatsapp = case when l.whatsapp = old.phone then null else l.whatsapp end,
           contact_name = null, note = null
     where l.phone = old.phone or l.whatsapp = old.phone;
  end if;
  return null;
end;
$$;
create trigger crm_forget after delete on public.profiles
  for each row execute function private.tg_crm_forget();

-- ---------------------------------------------------------------------------------------------
-- 4. Saving them like everything else in the panel
-- ---------------------------------------------------------------------------------------------
create or replace function private.crm_entity(p_entity text)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case p_entity
    when 'lead' then '{"table":"crm_leads","desk":"crm","create":true,"need":["name"],
      "cols":["kind","name","contact_name","phone","whatsapp","area_id","address","lat","lng","source",
              "expected_monthly_paisa","stage","lost_reason","assigned_to","tags","note","is_active"]}'::jsonb
    when 'task' then '{"table":"crm_tasks","desk":"crm","also":["people","orders","support"],"create":true,"need":["title","due_at"],
      "cols":["lead_id","person_id","shop_id","org_id","kind","title","due_at","assigned_to","done_at","is_active"]}'::jsonb
    when 'person_card' then '{"table":"crm_cards","key":"person_id","desk":"crm","also":["people","orders","support"],
      "cols":["tags","keeper_id"]}'::jsonb
    when 'shop_card' then '{"table":"crm_cards","key":"shop_id","desk":"crm","also":["people","orders","support"],
      "cols":["tags","keeper_id"]}'::jsonb
    when 'org_card' then '{"table":"crm_cards","key":"org_id","desk":"crm","also":["people","orders","support"],
      "cols":["tags","keeper_id"]}'::jsonb
    -- The same row, for the desk that deals with jokers.
    when 'person_limits' then '{"table":"crm_cards","key":"person_id","desk":"orders","also":["people"],
      "cols":["limits","order_paisa","open_orders"]}'::jsonb
  end
$$;

alter function private.admin_entity(text) rename to admin_entity_base;
create or replace function private.admin_entity(p_entity text)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select coalesce(private.crm_entity(p_entity), private.admin_entity_base(p_entity))
$$;

do $$
declare
  v_edit record;
  v_def text := pg_get_functiondef('private.save_entity(text, uuid, jsonb)'::regprocedure);
begin
  for v_edit in
    select * from (values
      -- Some records belong to more than one desk.
      ('perform private.require_desk(v_def ->> ''desk'');',
       'perform private.require_desk(variadic array[v_def ->> ''desk''] || array(
    select jsonb_array_elements_text(coalesce(v_def -> ''also'', ''[]''::jsonb))));'),
      ('insert into public.storefront_settings (shop_id) values (p_id) on conflict (shop_id) do nothing;
      end if;',
       'insert into public.storefront_settings (shop_id) values (p_id) on conflict (shop_id) do nothing;
      elsif v_table = ''crm_cards'' then
        execute format(''insert into public.crm_cards (%1$I) values ($1) on conflict (%1$I) do nothing'', v_key) using p_id;
      end if;'),
      ('v_shop := case when p_entity in (''shop'', ''storefront'', ''terms'', ''featured'') then v_id
                 when p_entity in (''shop_product'', ''review'') then private.try_uuid(v_after ->> ''shop_id'') end;',
       'v_shop := case when p_entity in (''shop'', ''storefront'', ''terms'', ''featured'', ''shop_card'') then v_id
                 when p_entity in (''shop_product'', ''review'', ''lead'', ''task'') then private.try_uuid(v_after ->> ''shop_id'') end;'),
      ('v_org := case when p_entity = ''org'' then v_id
                when p_entity in (''scheme'', ''org_product'') then private.try_uuid(v_after ->> ''org_id'') end;',
       'v_org := case when p_entity in (''org'', ''org_card'') then v_id
                when p_entity in (''scheme'', ''org_product'', ''lead'', ''task'') then private.try_uuid(v_after ->> ''org_id'') end;'),
      ('(select s.name from public.shops s where s.id = v_shop),',
       '(select s.name from public.shops s where s.id = v_shop),
    (select g.name from public.organizations g where g.id = v_org),
    (select coalesce(nullif(p.full_name, ''''), p.phone::text) from public.profiles p where v_key = ''person_id'' and p.id = v_id),')
    ) as e (old, new)
  loop
    if (length(v_def) - length(replace(v_def, v_edit.old, ''))) <> length(v_edit.old) then
      raise exception 'Expected text not found once in save_entity: %', v_edit.old;
    end if;
    v_def := replace(v_def, v_edit.old, v_edit.new);
  end loop;
  execute v_def;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 5. What happened?
-- ---------------------------------------------------------------------------------------------
-- A call, a visit or a note, with what comes next: the follow-ups it closes, a new one, and for
-- a lead its new stage. All of it or nothing.
create or replace function public.admin_crm_log(
  p_subject text,
  p_id uuid,
  p_kind text,
  p_outcome text default null,
  p_body text default null,
  p_done uuid[] default null,
  p_next jsonb default null,
  p_stage text default null,
  p_lost_reason text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_body text := nullif(btrim(coalesce(p_body, '')), '');
  v_note uuid;
  v_task uuid;
  v_constraint text;
begin
  perform private.require_crm(p_subject);
  if private.crm_subject(p_subject, p_id) is null then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if coalesce(p_kind, '') not in ('note', 'call', 'whatsapp', 'visit') then
    raise exception 'invalid_input' using errcode = '22023', detail = 'kind';
  end if;
  if v_body is null and (p_kind = 'note' or p_outcome is null) then
    raise exception 'invalid_input' using errcode = '22023', detail = case p_kind when 'note' then 'body' else 'outcome' end;
  end if;
  perform set_config('tezdukan.last_undo', '', true);
  begin
    insert into public.crm_notes (lead_id, person_id, shop_id, org_id, kind, outcome, body)
    values (
      case p_subject when 'lead' then p_id end, case p_subject when 'person' then p_id end,
      case p_subject when 'shop' then p_id end, case p_subject when 'org' then p_id end,
      p_kind, case when p_kind <> 'note' then p_outcome end, v_body
    )
    returning id into v_note;
    update public.crm_tasks t set done_at = now()
     where t.id = any (p_done) and t.done_at is null
       and p_id = case p_subject when 'lead' then t.lead_id when 'person' then t.person_id when 'shop' then t.shop_id else t.org_id end;
    if jsonb_typeof(p_next) = 'object' then
      insert into public.crm_tasks (lead_id, person_id, shop_id, org_id, kind, title, due_at, assigned_to)
      values (
        case p_subject when 'lead' then p_id end, case p_subject when 'person' then p_id end,
        case p_subject when 'shop' then p_id end, case p_subject when 'org' then p_id end,
        coalesce(p_next ->> 'kind', 'call'), btrim(p_next ->> 'title'), (p_next ->> 'due_at')::timestamptz,
        (p_next ->> 'assigned_to')::uuid
      )
      returning id into v_task;
    end if;
  exception
    when check_violation or not_null_violation or foreign_key_violation or invalid_text_representation
      or invalid_datetime_format or datetime_field_overflow then
      get stacked diagnostics v_constraint = constraint_name;
      raise exception 'invalid_input' using errcode = '22023', detail = coalesce(nullif(v_constraint, ''), 'next');
  end;
  if p_subject = 'lead' and p_stage is not null
     and p_stage is distinct from (select l.stage from public.crm_leads l where l.id = p_id) then
    perform private.save_entity('lead', p_id, jsonb_build_object('stage', p_stage, 'lost_reason', p_lost_reason));
  end if;
  return jsonb_build_object(
    'note', v_note, 'task', v_task,
    'undo', private.try_uuid(nullif(current_setting('tezdukan.last_undo', true), ''))
  );
end;
$$;

-- A note written by mistake: gone from the page, and back again if that was the mistake.
create or replace function public.admin_crm_drop_note(p_id uuid, p_back boolean default false)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_note public.crm_notes%rowtype;
begin
  perform private.require_user();
  select * into v_note from public.crm_notes where id = p_id for update;
  if v_note.id is null or v_note.kind = 'system' then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  perform private.require_crm(case when v_note.lead_id is not null then 'lead' else 'person' end);
  if v_note.created_by is distinct from auth.uid() and not private.is_admin() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  update public.crm_notes set deleted_at = case when p_back then null else now() end where id = p_id;
end;
$$;

-- This lead is that dukan, when the numbers did not say so by themselves.
create or replace function public.admin_crm_join(p_lead_id uuid, p_shop_id uuid default null, p_org_id uuid default null)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_lead public.crm_leads%rowtype;
  v_status public.approval_status;
begin
  perform private.require_desk('crm');
  select * into v_lead from public.crm_leads where id = p_lead_id for update;
  if v_lead.kind = 'dukan' then
    select s.status into v_status from public.shops s where s.id = p_shop_id;
  else
    select g.status into v_status from public.organizations g where g.id = p_org_id;
  end if;
  if v_lead.id is null or v_status is null then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if exists (
    select 1 from public.crm_leads l where l.id <> p_lead_id and (l.shop_id = p_shop_id or l.org_id = p_org_id)
  ) then
    raise exception 'already_exists' using errcode = '23505';
  end if;
  perform private.crm_join(
    p_lead_id, case when v_lead.kind = 'dukan' then p_shop_id end, case when v_lead.kind = 'distributor' then p_org_id end, v_status
  );
  perform private.audit(
    'lead.joined', 'lead', p_lead_id, p_org_id, p_shop_id, null, null,
    jsonb_build_object('desk', 'crm', 'name', v_lead.name)
  );
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 5a. Reading them
-- ---------------------------------------------------------------------------------------------
create or replace function private.person_ref(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('id', p.id, 'name', coalesce(nullif(p.full_name, ''), p.phone::text))
    from public.profiles p where p.id = p_id
$$;

create or replace function private.task_json(t public.crm_tasks)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', (t).id, 'kind', (t).kind, 'title', (t).title, 'rule', (t).rule, 'data', (t).data, 'due_at', (t).due_at,
    'assigned', private.person_ref((t).assigned_to), 'done_at', (t).done_at, 'done_by', private.person_ref((t).done_by)
  )
$$;

create or replace function private.lead_json(l public.crm_leads)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', (l).id, 'kind', (l).kind, 'name', (l).name, 'contact_name', (l).contact_name, 'phone', (l).phone, 'whatsapp', (l).whatsapp,
    'area_id', (l).area_id, 'area', a.name, 'area_ur', a.name_ur, 'address', (l).address, 'lat', (l).lat, 'lng', (l).lng,
    'source', (l).source, 'stage', (l).stage, 'stage_since', (l).stage_since, 'lost_reason', (l).lost_reason,
    'expected_monthly_paisa', (l).expected_monthly_paisa, 'assigned', private.person_ref((l).assigned_to), 'tags', to_jsonb((l).tags),
    'note', (l).note, 'shop_id', (l).shop_id, 'org_id', (l).org_id, 'is_active', (l).is_active, 'created_at', (l).created_at,
    'last_touch_at', (
      select max(n.happened_at) from public.crm_notes n
       where n.lead_id = (l).id and n.kind <> 'system' and n.deleted_at is null
    ),
    'next', (
      select private.task_json(t) from public.crm_tasks t
       where t.lead_id = (l).id and t.done_at is null and t.is_active order by t.due_at limit 1
    ),
    -- Is it really selling? Only asked of the ones that are live.
    'orders_30d', case when (l).stage = 'live' and (l).shop_id is not null then (
      select count(*)::integer from public.customer_orders o
       where o.shop_id = (l).shop_id and o.status = 'delivered' and o.deleted_at is null and o.created_at > now() - interval '30 days'
    ) end
  )
    from (select 1) one
    left join public.service_areas a on a.id = (l).area_id
$$;

-- The board (the first p_limit of every stage) or, with a stage or `all`, a list page by page.
-- Of what is over, live and lost, the board shows the last 30 days.
create or replace function public.admin_leads(
  p_query text default null,
  p_kind text default null,
  p_area uuid default null,
  p_source text default null,
  p_assigned uuid default null,
  p_nobody boolean default false,
  p_tag text default null,
  p_stage text default null,
  p_limit integer default 40,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_like text := private.like_text(p_query);
  v_digits text := private.search_digits(p_query);
  v_limit integer := least(greatest(coalesce(p_limit, 40), 1), 500);
begin
  perform private.require_desk('crm');
  return (
    with base as (
      select l.id, l.stage, l.stage_since, l.expected_monthly_paisa, l.updated_at,
             (select min(t.due_at) from public.crm_tasks t where t.lead_id = l.id and t.done_at is null and t.is_active) as due_at
        from public.crm_leads l
        left join public.service_areas a on a.id = l.area_id
       where l.is_active
         and (p_kind is null or l.kind = p_kind)
         and (p_area is null or l.area_id = p_area or a.parent_id = p_area)
         and (p_source is null or l.source = p_source)
         and (p_assigned is null or l.assigned_to = p_assigned)
         and (not coalesce(p_nobody, false) or l.assigned_to is null)
         and (p_tag is null or exists (select 1 from unnest(l.tags) g where lower(g) = lower(p_tag)))
         and (v_like is null or l.name ilike v_like or l.contact_name ilike v_like or l.address ilike v_like
              or (v_digits is not null and (l.phone::text like '%' || v_digits || '%' or l.whatsapp::text like '%' || v_digits || '%')))
    ),
    seen as (
      select b.* from base b
       where case
         when p_stage is null then b.stage not in ('live', 'lost') or b.stage_since > now() - interval '30 days'
         else p_stage = 'all' or b.stage = p_stage
       end
    ),
    placed as (
      -- What is due comes first, then whoever has waited longest; of what is over, the newest.
      select s.*, row_number() over (
               partition by case when p_stage is null then s.stage end
               order by case when p_stage = 'all' then s.updated_at end desc,
                        case when s.stage in ('live', 'lost') then s.stage_since end desc,
                        s.due_at nulls last, s.stage_since, s.id
             ) as n
        from seen s
    ),
    page as (
      select * from placed p
       where case when p_stage is null then p.n <= v_limit
                  else p.n > greatest(coalesce(p_offset, 0), 0) and p.n <= greatest(coalesce(p_offset, 0), 0) + v_limit end
    )
    select jsonb_build_object(
      'stages', (
        select jsonb_agg(jsonb_build_object(
                 'stage', st.stage,
                 'count', (select count(*) from base b
                            where b.stage = st.stage
                              and (p_stage is not null or b.stage not in ('live', 'lost') or b.stage_since > now() - interval '30 days')),
                 'expected_paisa', (select coalesce(sum(b.expected_monthly_paisa), 0) from base b
                            where b.stage = st.stage
                              and (p_stage is not null or b.stage not in ('live', 'lost') or b.stage_since > now() - interval '30 days'))
               ) order by st.n)
          from unnest(private.lead_stages()) with ordinality as st(stage, n)
      ),
      'total', (select count(*) from seen),
      'late', (select count(*) from seen s where s.due_at < now()),
      'rows', (
        select coalesce(jsonb_agg(private.lead_json(l) order by p.n), '[]'::jsonb)
          from page p join public.crm_leads l on l.id = p.id
      ),
      'tags', (
        select coalesce(jsonb_agg(x.tag order by x.uses desc, x.tag), '[]'::jsonb)
          from (select min(g) as tag, count(*) as uses from public.crm_leads l, unnest(l.tags) g where l.is_active
                 group by lower(g) order by 2 desc limit 40) x
      )
    )
  );
end;
$$;

-- One lead, with whoever else already has its number.
create or replace function public.admin_lead(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_lead public.crm_leads%rowtype;
  v_phones text[];
begin
  perform private.require_desk('crm');
  select * into v_lead from public.crm_leads where id = p_id;
  if v_lead.id is null then
    return null;
  end if;
  v_phones := array_remove(array[v_lead.phone::text, v_lead.whatsapp::text], null);
  return private.lead_json(v_lead) || jsonb_build_object(
    'made_by', private.person_ref(v_lead.created_by),
    'became', (
      select jsonb_build_object('kind', 'shop', 'id', s.id, 'name', s.name, 'status', s.status, 'approved_at', s.approved_at)
        from public.shops s where s.id = v_lead.shop_id
      union all
      select jsonb_build_object('kind', 'org', 'id', g.id, 'name', g.name, 'status', g.status, 'approved_at', g.approved_at)
        from public.organizations g where g.id = v_lead.org_id
    ),
    'matches', (
      select coalesce(jsonb_agg(m.x), '[]'::jsonb)
        from (
          (select jsonb_build_object('kind', 'lead', 'id', l.id, 'name', l.name, 'state', l.stage, 'taken', true) as x
             from public.crm_leads l
            where l.id <> v_lead.id and l.is_active and (l.phone::text = any (v_phones) or l.whatsapp::text = any (v_phones)) limit 5)
          union all
          (select jsonb_build_object('kind', 'shop', 'id', s.id, 'name', s.name, 'state', s.status,
                                     'taken', exists (select 1 from public.crm_leads o where o.shop_id = s.id))
             from public.shops s left join public.profiles p on p.id = s.owner_id
            where v_lead.kind = 'dukan' and s.id is distinct from v_lead.shop_id
              and (s.phone::text = any (v_phones) or s.whatsapp::text = any (v_phones) or p.phone::text = any (v_phones)) limit 5)
          union all
          (select jsonb_build_object('kind', 'org', 'id', g.id, 'name', g.name, 'state', g.status,
                                     'taken', exists (select 1 from public.crm_leads o where o.org_id = g.id))
             from public.organizations g
            where v_lead.kind = 'distributor' and g.id is distinct from v_lead.org_id and g.phone::text = any (v_phones) limit 5)
        ) m
    )
  );
end;
$$;

-- Everything the team keeps about someone: tags, who looks after them, what is next, what was said.
create or replace function public.admin_about(p_subject text, p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_crm(p_subject);
  return (
    select jsonb_build_object(
      'tags', to_jsonb(coalesce(c.tags, '{}'::text[])),
      'keeper', private.person_ref(c.keeper_id),
      'limits', coalesce(c.limits, 'normal'), 'order_paisa', c.order_paisa, 'open_orders', c.open_orders,
      'lead_id', case p_subject
        when 'shop' then (select l.id from public.crm_leads l where l.shop_id = p_id and private.has_desk('crm'))
        when 'org' then (select l.id from public.crm_leads l where l.org_id = p_id and private.has_desk('crm'))
      end,
      'tasks', (
        select coalesce(jsonb_agg(private.task_json(t) order by t.due_at), '[]'::jsonb)
          from public.crm_tasks t
         where t.done_at is null and t.is_active
           and p_id = case p_subject when 'lead' then t.lead_id when 'person' then t.person_id when 'shop' then t.shop_id else t.org_id end
      ),
      'notes', (
        select coalesce(jsonb_agg(x.j order by x.at desc), '[]'::jsonb)
          from (
            select n.happened_at as at, jsonb_build_object(
                     'id', n.id, 'kind', n.kind, 'outcome', n.outcome, 'body', n.body, 'event', n.event, 'data', n.data,
                     'at', n.happened_at, 'by', private.person_ref(n.created_by),
                     'mine', n.kind <> 'system' and (n.created_by = auth.uid() or private.is_admin())
                   ) as j
              from public.crm_notes n
             where n.deleted_at is null
               and p_id = case p_subject when 'lead' then n.lead_id when 'person' then n.person_id when 'shop' then n.shop_id else n.org_id end
            union all
            select t.done_at, jsonb_build_object(
                     'id', t.id, 'kind', 'done', 'outcome', null, 'body', t.title, 'event', t.rule, 'data', t.data || jsonb_build_object('kind', t.kind),
                     'at', t.done_at, 'by', private.person_ref(t.done_by), 'mine', false)
              from public.crm_tasks t
             where t.done_at is not null and t.is_active
               and p_id = case p_subject when 'lead' then t.lead_id when 'person' then t.person_id when 'shop' then t.shop_id else t.org_id end
             order by 1 desc
             limit 60
          ) x
      )
    )
      from (select 1) one
      left join public.crm_cards c
        on p_id = case p_subject when 'person' then c.person_id when 'shop' then c.shop_id when 'org' then c.org_id end
  );
end;
$$;

-- Who work can be given to.
create or replace function public.admin_colleagues()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_desk('crm', 'people', 'orders', 'support');
  return (
    select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(nullif(p.full_name, ''), p.phone::text), 'me', p.id = auth.uid())
                    order by p.id <> auth.uid(), p.full_name), '[]'::jsonb)
      from public.profiles p
     where p.deleted_at is null
       and p.id in (select private.desk_people(d) from unnest(array['crm', 'people', 'orders', 'support']) d)
  );
end;
$$;

-- Tags in use, the most used first: to choose from, so one thing is not spelled in three ways.
create or replace function public.admin_crm_tags(p_subject text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_crm(p_subject);
  return (
    select coalesce(jsonb_agg(x.tag order by x.uses desc, x.tag), '[]'::jsonb)
      from (
        select min(g) as tag, count(*) as uses
          from (
            select l.tags from public.crm_leads l where p_subject = 'lead' and l.is_active
            union all
            select c.tags from public.crm_cards c
             where case p_subject when 'person' then c.person_id when 'shop' then c.shop_id when 'org' then c.org_id end is not null
          ) s, unnest(s.tags) g
         group by lower(g)
         order by 2 desc, 1
         limit 40
      ) x
  );
end;
$$;

-- `now` (late and today), `coming` or `done` (the last 30 days).
create or replace function public.admin_followups(
  p_view text default 'now',
  p_mine boolean default false,
  p_limit integer default 50,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today timestamptz := private.day_start(private.pkt_today());
  v_tomorrow timestamptz := private.day_start(private.pkt_today() + 1);
  v_view text := coalesce(p_view, 'now');
begin
  perform private.require_desk('crm', 'people', 'orders', 'support');
  return (
    with base as (
      select t.*, case
               when t.done_at is not null then 'done' when t.due_at < v_today then 'late'
               when t.due_at < v_tomorrow then 'today' else 'coming' end as state
        from public.crm_tasks t
       where t.is_active and (t.done_at is null or t.done_at > now() - interval '30 days')
         and (t.lead_id is null or private.has_desk('crm'))
         and (not coalesce(p_mine, false) or coalesce(t.done_by, t.assigned_to) = auth.uid())
    ),
    seen as (
      select b.id, row_number() over (order by case when v_view = 'done' then b.done_at end desc, b.due_at, b.id) as n
        from base b
       where case v_view when 'now' then b.state in ('late', 'today') else b.state = v_view end
    ),
    page as (
      select * from seen order by n limit least(greatest(coalesce(p_limit, 50), 1), 500) offset greatest(coalesce(p_offset, 0), 0)
    )
    select jsonb_build_object(
      'counts', (
        select jsonb_build_object('late', count(*) filter (where b.state = 'late'), 'today', count(*) filter (where b.state = 'today'),
                                  'coming', count(*) filter (where b.state = 'coming'), 'done', count(*) filter (where b.state = 'done'))
          from base b
      ),
      'total', (select count(*) from seen),
      'rows', (
        select coalesce(jsonb_agg(
                 private.task_json(t) || jsonb_build_object('about', case
                   when t.lead_id is not null then private.crm_subject('lead', t.lead_id)
                   when t.person_id is not null then private.crm_subject('person', t.person_id)
                   when t.shop_id is not null then private.crm_subject('shop', t.shop_id)
                   else private.crm_subject('org', t.org_id) end) order by p.n), '[]'::jsonb)
          from page p join public.crm_tasks t on t.id = p.id
      )
    )
  );
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 6. Coupons for chosen people
-- ---------------------------------------------------------------------------------------------
alter table public.coupons
  add column if not exists only_chosen boolean not null default false,
  add column if not exists made_for text check (made_for in ('group', 'sorry', 'welcome', 'back', 'thanks'));
comment on column public.coupons.only_chosen is 'Works only for the people in coupon_people; to anyone else it does not exist.';
comment on column public.coupons.made_for is 'Why the panel made it: for a group of customers, to say sorry, or by an automatic rule. Null: made by hand.';

create table public.coupon_people (
  id uuid primary key default gen_random_uuid(),
  coupon_id uuid not null references public.coupons (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  customer_order_id uuid references public.customer_orders (id) on delete set null,
  note text check (char_length(note) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  unique (coupon_id, user_id)
);
comment on table public.coupon_people is 'Who a coupon for chosen people belongs to, and what it was given for.';
create index coupon_people_coupon_id_idx on public.coupon_people (coupon_id);
create index coupon_people_user_id_idx on public.coupon_people (user_id);
create index coupon_people_customer_order_id_idx on public.coupon_people (customer_order_id);
create index coupon_people_created_by_idx on public.coupon_people (created_by);
create trigger set_row_metadata before insert or update on public.coupon_people
  for each row execute function private.set_row_metadata();
alter table public.coupon_people enable row level security;
create policy coupon_people_select on public.coupon_people for select to authenticated
  using (user_id = (select auth.uid()) or (select private.has_desk('growth', 'money', 'support', 'orders', 'people', 'crm')));
revoke insert, update, delete on public.coupon_people from authenticated;
grant select on public.coupon_people to authenticated;
grant all on public.coupon_people to service_role;

do $$
declare
  v_edit record;
  v_def text;
begin
  for v_edit in
    select * from (values
      ('private.coupon_problem(public.coupons, uuid, uuid, bigint)'::regprocedure,
       'if (p_coupon).id is null or not (p_coupon).is_active then',
       'if (p_coupon).id is null or not (p_coupon).is_active or ((p_coupon).only_chosen and not exists (
    select 1 from public.coupon_people cp where cp.coupon_id = (p_coupon).id and cp.user_id = p_user_id
  )) then'),
      ('public.my_coupons(uuid, bigint)'::regprocedure,
       'where c.is_active and c.is_listed and c.starts_at <= now() and (c.ends_at is null or c.ends_at > now())',
       'where c.is_active and c.is_listed and c.starts_at <= now() and (c.ends_at is null or c.ends_at > now())
           and (not c.only_chosen or exists (
             select 1 from public.coupon_people cp where cp.coupon_id = c.id and cp.user_id = v_uid))'),
      ('public.admin_coupons()'::regprocedure,
       '''uses'', u.uses, ''given_paisa'', u.given,',
       '''uses'', u.uses, ''given_paisa'', u.given,
             ''people'', case when c.only_chosen then (select count(*)::integer from public.coupon_people cp where cp.coupon_id = c.id) end,
             ''person'', case when c.only_chosen then (
               select private.person_ref(min(cp.user_id::text)::uuid) from public.coupon_people cp
                where cp.coupon_id = c.id having count(*) = 1) end,'),
      -- Those for chosen people pile up: the newest 200 are enough to look at.
      ('public.admin_coupons()'::regprocedure,
       'where cu.coupon_id = c.id and o.status not in (''cancelled'', ''rejected'')
      ) u',
       'where cu.coupon_id = c.id and o.status not in (''cancelled'', ''rejected'')
      ) u
     where not c.only_chosen
        or c.id in (select g.id from public.coupons g where g.only_chosen order by g.created_at desc limit 200)')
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

-- Makes a coupon for these people. The code is a word and four characters that cannot be
-- mistaken for each other when read out on the phone.
create or replace function private.make_gift(
  p_people uuid[], p_for text, p_word text, p_title text, p_title_ur text, p_amount bigint, p_min bigint, p_days integer,
  p_note text default null, p_order_id uuid default null
)
returns public.coupons
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_signs constant text := 'ACDEFGHJKLMNPQRTUVWXY34679';
  v_code text;
  v_coupon public.coupons%rowtype;
begin
  loop
    select p_word || string_agg(substr(v_signs, 1 + floor(random() * length(v_signs))::integer, 1), '') into v_code
      from generate_series(1, 4);
    exit when not exists (select 1 from public.coupons c where c.code = v_code);
  end loop;
  insert into public.coupons (
    code, title, title_ur, kind, amount_paisa, min_order_paisa, per_person_limit, only_chosen, made_for, paid_by, ends_at
  )
  values (
    v_code, p_title, p_title_ur, 'amount', p_amount, coalesce(p_min, 0), 1, true, p_for, 'platform',
    private.day_start(private.pkt_today() + p_days + 1)
  )
  returning * into v_coupon;
  insert into public.coupon_people (coupon_id, user_id, note, customer_order_id)
  select v_coupon.id, u.id, p_note, p_order_id from (select distinct unnest(p_people) as id) u
    join public.profiles p on p.id = u.id and p.deleted_at is null;
  return v_coupon;
exception when check_violation then
  raise exception 'invalid_input' using errcode = '22023', detail = 'amount_paisa';
end;
$$;

-- Something went wrong with an order: money off the next one. How much one person on the team
-- may give is a setting (limits.gift_paisa); the promotions desk may give more.
create or replace function public.admin_give_coupon(
  p_user_id uuid,
  p_amount_paisa bigint,
  p_days integer default 30,
  p_note text default null,
  p_order_id uuid default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_person public.profiles%rowtype;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_most bigint := (private.setting('limits') ->> 'gift_paisa')::bigint;
  v_coupon public.coupons%rowtype;
begin
  perform private.require_desk('orders', 'support', 'people', 'growth');
  select * into v_person from public.profiles where id = p_user_id and deleted_at is null;
  if v_person.id is null then
    raise exception 'person_not_found' using errcode = 'P0002';
  end if;
  if p_order_id is not null and not exists (
    select 1 from public.customer_orders o where o.id = p_order_id and o.customer_id = p_user_id
  ) then
    raise exception 'order_not_found' using errcode = 'P0002';
  end if;
  if coalesce(p_amount_paisa, 0) < 1000 or coalesce(p_days, 0) not between 1 and 180 or char_length(v_note) > 300 then
    raise exception 'invalid_input' using errcode = '22023',
      detail = case when coalesce(p_amount_paisa, 0) < 1000 then 'amount_paisa' when char_length(v_note) > 300 then 'note' else 'days' end;
  end if;
  if char_length(coalesce(v_note, '')) < 3 then
    raise exception 'reason_required' using errcode = '22023', detail = 'note';
  end if;
  if p_amount_paisa > v_most and not private.has_desk('growth') then
    raise exception 'over_your_limit' using errcode = '55000', detail = v_most::text;
  end if;
  v_coupon := private.make_gift(
    array[p_user_id], 'sorry', 'MAAFI', 'Rs ' || p_amount_paisa / 100 || ' off, from TezDukan',
    'تیز دکان کی طرف سے ' || p_amount_paisa / 100 || ' روپے کی رعایت', p_amount_paisa, 0, p_days, v_note, p_order_id
  );
  perform private.notify(
    p_user_id, 'promotion', 'Rs ' || p_amount_paisa / 100 || ' off your next order', 'Code ' || v_coupon.code,
    jsonb_build_object('event', 'coupon.sorry', 'code', v_coupon.code, 'amount_paisa', p_amount_paisa, 'ends_at', v_coupon.ends_at), '/'
  );
  insert into public.crm_notes (person_id, kind, event, data)
  values (p_user_id, 'system', 'coupon', jsonb_strip_nulls(jsonb_build_object(
    'code', v_coupon.code, 'amount_paisa', p_amount_paisa, 'why', v_note, 'order_id', p_order_id)));
  perform private.audit(
    'coupon.given', 'coupon', v_coupon.id, null, null, null,
    jsonb_build_object('code', v_coupon.code, 'amount_paisa', p_amount_paisa, 'note', v_note, 'is_active', true),
    jsonb_build_object('desk', 'orders', 'name', coalesce(nullif(v_person.full_name, ''), v_person.phone::text))
  );
  return jsonb_build_object('id', v_coupon.id, 'code', v_coupon.code, 'ends_at', v_coupon.ends_at);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 7. Customers in groups
-- ---------------------------------------------------------------------------------------------
-- Everyone who shops or could: one group each, by the numbers in the setting `customers`.
create or replace function private.customer_facts()
returns table (
  user_id uuid, joined_at timestamptz, orders integer, spent_paisa bigint, first_at timestamptz, last_at timestamptz, grp text
)
language sql
stable
security definer
set search_path = ''
as $$
  with lim as (
    select (c.v ->> 'new_days')::integer as new_days, (c.v ->> 'regular_orders')::integer as regular_orders,
           (c.v ->> 'vip_orders')::integer as vip_orders, (c.v ->> 'vip_spend_paisa')::bigint as vip_spend,
           (c.v ->> 'quiet_days')::integer as quiet_days, (c.v ->> 'lost_days')::integer as lost_days
      from (select private.setting('customers') as v) c
  ),
  done as (
    select o.customer_id, count(*)::integer as orders, sum(o.total_paisa)::bigint as spent,
           min(o.created_at) as first_at, max(o.created_at) as last_at
      from public.customer_orders o where o.status = 'delivered' and o.deleted_at is null
     group by o.customer_id
  )
  select p.id, p.created_at, coalesce(d.orders, 0), coalesce(d.spent, 0), d.first_at, d.last_at,
         case
           when d.customer_id is null then 'never'
           when d.last_at < now() - make_interval(days => lim.lost_days) then 'lost'
           when d.last_at < now() - make_interval(days => lim.quiet_days) then 'quiet'
           when d.orders >= lim.vip_orders or d.spent >= lim.vip_spend then 'best'
           when d.orders >= lim.regular_orders then 'regular'
           when d.first_at > now() - make_interval(days => lim.new_days) then 'new'
           else 'sometimes'
         end
    from public.profiles p
    cross join lim
    left join done d on d.customer_id = p.id
   where p.deleted_at is null
     -- A dukandar counts once they have bought something for themselves.
     and (d.customer_id is not null
          or not exists (select 1 from public.shop_staff ss where ss.user_id = p.id and ss.status = 'active')
             and not exists (select 1 from public.org_members m where m.user_id = p.id and m.status = 'active')
             and not exists (select 1 from public.user_roles ur where ur.user_id = p.id and ur.revoked_at is null))
$$;

create or replace function public.admin_groups()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_desk('crm', 'growth', 'people');
  return (
    with facts as materialized (select * from private.customer_facts())
    select jsonb_build_object(
      'limits', private.setting('customers'),
      'total', (select count(*) from facts),
      'groups', (
        select jsonb_agg(jsonb_build_object(
                 'group', g.grp,
                 'people', (select count(*) from facts f where f.grp = g.grp),
                 'spent_paisa', (select coalesce(sum(f.spent_paisa), 0) from facts f where f.grp = g.grp),
                 'orders', (select coalesce(sum(f.orders), 0) from facts f where f.grp = g.grp),
                 'with_push', (select count(*) from facts f where f.grp = g.grp and exists (
                   select 1 from public.push_subscriptions ps where ps.user_id = f.user_id and ps.is_active))
               ) order by g.n)
          from unnest(array['best', 'regular', 'new', 'sometimes', 'quiet', 'lost', 'never']) with ordinality as g(grp, n)
      ),
      'tags', (
        select coalesce(jsonb_agg(jsonb_build_object('tag', x.tag, 'people', x.people) order by x.people desc, x.tag), '[]'::jsonb)
          from (select min(t) as tag, count(*) as people
                  from public.crm_cards c, unnest(c.tags) t where c.person_id is not null group by lower(t) order by 2 desc limit 40) x
      )
    )
  );
end;
$$;

-- The people in a group (or with a tag); with neither, everyone. A blocked person gets no offers.
create or replace function private.group_people(p_group text, p_tag text)
returns table (user_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select f.user_id from private.customer_facts() f
   where (p_group is null or f.grp = p_group)
     and (p_tag is null or exists (
       select 1 from public.crm_cards c, unnest(c.tags) t where c.person_id = f.user_id and lower(t) = lower(p_tag)))
     and not private.is_blocked(f.user_id)
$$;

create or replace function public.admin_group_people(
  p_group text default null,
  p_tag text default null,
  p_query text default null,
  p_sort text default 'spent',
  p_limit integer default 40,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_like text := private.like_text(p_query);
  v_digits text := private.search_digits(p_query);
begin
  perform private.require_desk('crm', 'growth', 'people');
  return (
    with seen as (
      select f.*, p.full_name, p.phone,
             row_number() over (order by
               case when p_sort = 'last' then f.last_at end desc nulls last,
               case when p_sort = 'orders' then f.orders end desc nulls last,
               case when p_sort = 'joined' then f.joined_at end desc nulls last,
               f.spent_paisa desc, f.joined_at desc, f.user_id) as n
        from private.customer_facts() f
        join public.profiles p on p.id = f.user_id
       where (p_group is null or f.grp = p_group)
         and (p_tag is null or exists (
           select 1 from public.crm_cards c, unnest(c.tags) t where c.person_id = f.user_id and lower(t) = lower(p_tag)))
         and (v_like is null or p.full_name ilike v_like or (v_digits is not null and p.phone::text like '%' || v_digits || '%'))
    ),
    page as (
      select * from seen order by n limit least(greatest(coalesce(p_limit, 40), 1), 500) offset greatest(coalesce(p_offset, 0), 0)
    )
    select jsonb_build_object(
      'total', (select count(*) from seen),
      'rows', (
        select coalesce(jsonb_agg(jsonb_build_object(
                 'id', g.user_id, 'name', nullif(g.full_name, ''), 'phone', g.phone, 'group', g.grp, 'joined_at', g.joined_at,
                 'orders', g.orders, 'spent_paisa', g.spent_paisa, 'first_at', g.first_at, 'last_at', g.last_at,
                 'shop', (
                   select jsonb_build_object('id', s.id, 'name', s.name)
                     from public.customer_orders o join public.shops s on s.id = o.shop_id
                    where o.customer_id = g.user_id and o.status = 'delivered' and o.deleted_at is null
                    group by s.id, s.name order by count(*) desc, max(o.created_at) desc limit 1
                 ),
                 'tags', to_jsonb(coalesce((select c.tags from public.crm_cards c where c.person_id = g.user_id), '{}'::text[])),
                 'with_push', exists (select 1 from public.push_subscriptions ps where ps.user_id = g.user_id and ps.is_active),
                 'blocked', private.is_blocked(g.user_id)
               ) order by g.n), '[]'::jsonb)
          from page g
      )
    )
  );
end;
$$;

alter table public.broadcasts
  add column if not exists grp text check (grp in ('best', 'regular', 'new', 'sometimes', 'quiet', 'lost', 'never')),
  add column if not exists tag text check (char_length(tag) <= 24),
  add column if not exists coupon_id uuid references public.coupons (id) on delete set null;
comment on column public.broadcasts.grp is 'Sent to one group of customers (private.customer_facts) instead of the whole audience.';
create index if not exists broadcasts_coupon_id_idx on public.broadcasts (coupon_id);

-- A message to one group of customers, with money off if the promotions desk adds it.
-- p_coupon: {"amount_paisa", "min_order_paisa", "days"}
create or replace function public.admin_message_group(
  p_group text,
  p_tag text,
  p_title text,
  p_body text,
  p_link text default null,
  p_coupon jsonb default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_title text := btrim(coalesce(p_title, ''));
  v_body text := btrim(coalesce(p_body, ''));
  v_link text := nullif(btrim(coalesce(p_link, '')), '');
  v_people uuid[];
  v_coupon public.coupons%rowtype;
  v_broadcast uuid;
  v_sent integer;
  v_push integer;
begin
  perform private.require_desk('crm', 'growth');
  if p_group is null and p_tag is null then
    raise exception 'invalid_input' using errcode = '22023', detail = 'group';
  end if;
  if char_length(v_title) not between 1 and 80 then
    raise exception 'invalid_input' using errcode = '22023', detail = 'title';
  elsif char_length(v_body) not between 1 and 280 then
    raise exception 'invalid_input' using errcode = '22023', detail = 'body';
  elsif v_link is not null and v_link !~ '^/[A-Za-z0-9/_?=&.-]*$' then
    raise exception 'invalid_input' using errcode = '22023', detail = 'link';
  end if;
  select array_agg(g.user_id) into v_people from private.group_people(p_group, p_tag) g;
  if v_people is null then
    raise exception 'nobody_there' using errcode = '55000';
  end if;
  if not public.check_rate_limit('broadcast:' || v_uid::text, 5, 3600) then
    raise exception 'rate_limited' using errcode = '54000';
  end if;
  if jsonb_typeof(p_coupon) = 'object' then
    perform private.require_desk('growth');
    if coalesce((p_coupon ->> 'amount_paisa')::bigint, 0) not between 1000 and 10000000 then
      raise exception 'invalid_input' using errcode = '22023', detail = 'amount_paisa';
    elsif coalesce((p_coupon ->> 'days')::integer, 0) not between 1 and 180 then
      raise exception 'invalid_input' using errcode = '22023', detail = 'days';
    elsif coalesce((p_coupon ->> 'min_order_paisa')::bigint, 0) not between 0 and 100000000 then
      raise exception 'invalid_input' using errcode = '22023', detail = 'min_order_paisa';
    end if;
    v_coupon := private.make_gift(
      v_people, 'group', 'TEZ', left(v_title, 80), null, (p_coupon ->> 'amount_paisa')::bigint,
      (p_coupon ->> 'min_order_paisa')::bigint, (p_coupon ->> 'days')::integer
    );
    -- The code is the same in every language, so it can simply follow the words.
    v_body := v_body || ' · ' || v_coupon.code;
  end if;

  insert into public.broadcasts (audience, grp, tag, coupon_id, title, body, link)
  values ('customers', p_group, p_tag, v_coupon.id, v_title, v_body, v_link)
  returning id into v_broadcast;
  insert into public.notifications (user_id, kind, title, body, data, link)
  select u, 'promotion', v_title, v_body, jsonb_build_object('event', 'broadcast', 'broadcast_id', v_broadcast), v_link
    from unnest(v_people) u;
  get diagnostics v_sent = row_count;
  select count(*) into v_push from public.message_outbox m
   where m.channel = 'push' and m.payload ->> 'data' is not null
     and m.payload -> 'data' ->> 'broadcast_id' = v_broadcast::text;
  update public.broadcasts set sent_count = v_sent, push_count = v_push where id = v_broadcast;
  perform private.audit(
    'broadcast.sent', 'broadcast', v_broadcast, null, null, null,
    jsonb_strip_nulls(jsonb_build_object('audience', 'customers', 'grp', p_group, 'tag', p_tag, 'title', v_title,
                                         'sent', v_sent, 'push', v_push, 'code', v_coupon.code)),
    jsonb_build_object('desk', case when private.has_desk('growth') then 'growth' else 'crm' end)
  );
  return jsonb_build_object('id', v_broadcast, 'sent', v_sent, 'push', v_push, 'code', v_coupon.code);
end;
$$;

-- What a group message and its coupon brought, beside the message.
do $$
declare
  v_old constant text := 'b.sent_count, b.push_count, b.created_at,';
  v_def text := pg_get_functiondef('public.admin_broadcasts()'::regprocedure);
begin
  if (length(v_def) - length(replace(v_def, v_old, ''))) <> length(v_old) then
    raise exception 'Expected text not found once in admin_broadcasts';
  end if;
  execute replace(v_def, v_old, v_old || '
               b.grp, b.tag, (select c.code from public.coupons c where c.id = b.coupon_id) as code,
               (select count(*) from public.coupon_uses cu join public.customer_orders o on o.id = cu.customer_order_id
                 where cu.coupon_id = b.coupon_id and o.status not in (''cancelled'', ''rejected'')) as coupon_orders,');
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 8. What the pipeline brought
-- ---------------------------------------------------------------------------------------------
create or replace function public.admin_crm_results(p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_from timestamptz := private.day_start(p_from);
  v_to timestamptz := private.day_start(p_to + 1);
begin
  perform private.require_desk('crm');
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then
    raise exception 'invalid_range' using errcode = '22023';
  end if;
  return (
    with made as (
      select l.* from public.crm_leads l where l.is_active and l.created_at >= v_from and l.created_at < v_to
    ),
    live as (
      select l.* from public.crm_leads l
       where l.is_active and l.stage = 'live' and l.stage_since >= v_from and l.stage_since < v_to
    ),
    lost as (
      select l.* from public.crm_leads l
       where l.is_active and l.stage = 'lost' and l.stage_since >= v_from and l.stage_since < v_to
    ),
    touches as (
      select n.* from public.crm_notes n
       where n.kind in ('call', 'whatsapp', 'visit') and n.deleted_at is null and n.happened_at >= v_from and n.happened_at < v_to
    )
    select jsonb_build_object(
      'from', p_from, 'to', p_to,
      'made', (select count(*) from made), 'live', (select count(*) from live), 'lost', (select count(*) from lost),
      'open', (select count(*) from public.crm_leads l where l.is_active and l.stage not in ('live', 'lost')),
      'expected_paisa', (select coalesce(sum(l.expected_monthly_paisa), 0) from public.crm_leads l
                          where l.is_active and l.stage not in ('live', 'lost')),
      'calls', (select count(*) from touches t where t.kind in ('call', 'whatsapp')),
      'visits', (select count(*) from touches t where t.kind = 'visit'),
      'days_to_live', (
        select round((percentile_cont(0.5) within group (order by extract(epoch from l.stage_since - l.created_at) / 86400))::numeric, 1) from live l
      ),
      -- Of the leads made in this time, how far they have come.
      'funnel', (
        select jsonb_agg(jsonb_build_object('stage', st.stage, 'count', (select count(*) from made m where m.reached >= st.n)) order by st.n)
          from unnest(private.lead_stages()) with ordinality as st(stage, n) where st.stage <> 'lost'
      ),
      'reasons', (
        select coalesce(jsonb_agg(jsonb_build_object('reason', x.lost_reason, 'count', x.n) order by x.n desc, x.lost_reason), '[]'::jsonb)
          from (select l.lost_reason, count(*) as n from lost l group by 1) x
      ),
      'sources', (
        select coalesce(jsonb_agg(jsonb_build_object('source', x.source, 'made', x.made, 'live', x.live) order by x.made desc, x.source), '[]'::jsonb)
          from (select m.source, count(*) as made, count(*) filter (where m.stage = 'live') as live from made m group by 1) x
      ),
      'areas', (
        select coalesce(jsonb_agg(jsonb_build_object('area', x.name, 'area_ur', x.name_ur, 'made', x.made, 'live', x.live)
                        order by x.made desc, x.name), '[]'::jsonb)
          from (select a.name, a.name_ur, count(*) as made, count(*) filter (where m.stage = 'live') as live
                  from made m join public.service_areas a on a.id = m.area_id group by 1, 2 order by 3 desc limit 12) x
      ),
      'team', (
        select coalesce(jsonb_agg(x.j order by x.live desc, x.work desc), '[]'::jsonb)
          from (
            select (select count(*) from live l where l.assigned_to = c.id) as live,
                   (select count(*) from touches t where t.created_by = c.id) as work,
                   private.person_ref(c.id) || jsonb_build_object(
                     'calls', (select count(*) from touches t where t.created_by = c.id and t.kind in ('call', 'whatsapp')),
                     'visits', (select count(*) from touches t where t.created_by = c.id and t.kind = 'visit'),
                     'open', (select count(*) from public.crm_leads l where l.is_active and l.assigned_to = c.id and l.stage not in ('live', 'lost')),
                     'live', (select count(*) from live l where l.assigned_to = c.id),
                     'late', (select count(*) from public.crm_tasks t
                               where t.assigned_to = c.id and t.is_active and t.done_at is null and t.due_at < now())
                   ) as j
              from (
                select t.created_by as id from touches t where t.created_by is not null
                union
                select l.assigned_to from public.crm_leads l where l.is_active and l.assigned_to is not null
              ) c
          ) x
      ),
      'days', (
        select jsonb_agg(jsonb_build_object(
                 'day', d.day,
                 'made', (select count(*) from made m where (m.created_at at time zone 'Asia/Karachi')::date = d.day),
                 'live', (select count(*) from live l where (l.stage_since at time zone 'Asia/Karachi')::date = d.day)
               ) order by d.day)
          from (select g::date as day from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') g) d
      )
    )
  );
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 9. Reminders, badges, search, files
-- ---------------------------------------------------------------------------------------------
create or replace function private.crm_remind()
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_task public.crm_tasks%rowtype;
  v_about jsonb;
  v_count integer := 0;
begin
  for v_task in
    select * from public.crm_tasks t
     where t.done_at is null and t.is_active and t.reminded_at is null
       and t.due_at <= now() and t.due_at > now() - interval '2 days'
     order by t.due_at limit 200
       for update skip locked
  loop
    v_about := case
      when v_task.lead_id is not null then private.crm_subject('lead', v_task.lead_id)
      when v_task.person_id is not null then private.crm_subject('person', v_task.person_id)
      when v_task.shop_id is not null then private.crm_subject('shop', v_task.shop_id)
      else private.crm_subject('org', v_task.org_id) end;
    -- Nobody's: whoever wrote it down, or for the panel's own the whole desk.
    perform private.notify(
      u.id, 'system', v_task.title, v_about ->> 'name',
      jsonb_strip_nulls(jsonb_build_object('event', 'crm.due', 'task_id', v_task.id, 'title', v_task.title, 'rule', v_task.rule,
                                           'facts', nullif(v_task.data, '{}'::jsonb), 'name', v_about ->> 'name')),
      '/admin/crm?tab=followups'
    )
      from (
        select coalesce(v_task.assigned_to, v_task.created_by) as id
         where coalesce(v_task.assigned_to, v_task.created_by) is not null
        union
        select private.desk_people('crm') where v_task.assigned_to is null and v_task.created_by is null
      ) u;
    update public.crm_tasks set reminded_at = now() where id = v_task.id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;
select cron.schedule('tezdukan-followups', '*/5 * * * *', 'select private.crm_remind()');

do $$
declare
  v_edit record;
  v_def text;
begin
  for v_edit in
    select * from (values
      -- Follow-ups that are late or due today, mine or nobody's.
      ('public.admin_badges()'::regprocedure,
       '''customers'', case when private.has_desk(''people'') then',
       '''crm'', case when private.has_desk(''crm'') then
      (select count(*) from public.crm_tasks t
        where t.done_at is null and t.is_active and t.due_at < private.day_start(private.pkt_today() + 1)
          and (t.assigned_to is null or t.assigned_to = auth.uid())) else 0 end,
    ''customers'', case when private.has_desk(''people'') then'),
      -- A lead stands in an area, and the board can be read for one of them.
      ('public.admin_areas()'::regprocedure,
       'private.require_desk(''delivery'', ''people'',',
       'private.require_desk(''delivery'', ''crm'', ''people'','),
      ('public.admin_find(text, integer)'::regprocedure,
       '(select ''org'', g.id, g.name,',
       '(select ''lead'', l.id, l.name, concat_ws('' · '', a.name, l.phone::text), l.stage
           from public.crm_leads l left join public.service_areas a on a.id = l.area_id
          where private.has_desk(''crm'') and l.is_active
            and (l.name ilike v_like or l.contact_name ilike v_like or (v_digits is not null and l.phone::text like ''%'' || v_digits || ''%''))
          order by l.name ilike v_query || ''%'' desc, l.name limit v_each)
        union all
        (select ''org'', g.id, g.name,')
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

-- Before a call one looks the dukan, the person or their last order up. The crm desk may do that in
-- the panel like the other desks. It does not count as platform staff: those may also read tables
-- the panel never shows (till bills, stock books, private documents).
create or replace function private.may_look_up()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_platform_staff() or private.has_desk('crm')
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
    raise exception 'not_allowed' using errcode = '42501';
  end if;
end;
$$;

do $$
declare
  v_def text := pg_get_functiondef('public.admin_find(text, integer)'::regprocedure);
begin
  if position('private.is_platform_staff()' in v_def) = 0 then
    raise exception 'Expected text not found in admin_find';
  end if;
  execute replace(v_def, 'private.is_platform_staff()', 'private.may_look_up()');
end;
$$;

-- Lists of leads and of a group's people are files too.
do $$
declare
  v_edit record;
  v_def text := pg_get_functiondef('public.admin_file_taken(text, integer, uuid)'::regprocedure);
begin
  for v_edit in
    select * from (values
      ('when p_what = ''people'' then perform private.require_desk(''people'');',
       'when p_what = ''people'' then perform private.require_desk(''people'');
    when p_what = ''leads'' then perform private.require_desk(''crm'');
    when p_what = ''group'' then perform private.require_desk(''crm'', ''growth'', ''people'');'),
      ('when p_what = ''orders'' then ''orders''',
       'when p_what = ''orders'' then ''orders''
    when p_what in (''leads'', ''group'') then ''crm''')
    ) as e (old, new)
  loop
    if (length(v_def) - length(replace(v_def, v_edit.old, ''))) <> length(v_edit.old) then
      raise exception 'Expected text not found once in admin_file_taken: %', v_edit.old;
    end if;
    v_def := replace(v_def, v_edit.old, v_edit.new);
  end loop;
  execute v_def;
end;
$$;

-- A customer's own limits win over the general ones.
create or replace function private.order_limits(p_customer_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case c.limits
    when 'trusted' then '{}'::jsonb
    when 'own' then private.setting('limits') || jsonb_strip_nulls(jsonb_build_object('order_paisa', c.order_paisa, 'open_orders', c.open_orders))
    else private.setting('limits')
  end
    from (select 1) one
    left join public.crm_cards c on c.person_id = p_customer_id
$$;

-- ---------------------------------------------------------------------------------------------
-- Who may call what
-- ---------------------------------------------------------------------------------------------
do $$
declare
  v_fn text;
begin
  foreach v_fn in array array[
    'public.admin_crm_log(text, uuid, text, text, text, uuid[], jsonb, text, text)', 'public.admin_crm_drop_note(uuid, boolean)',
    'public.admin_crm_join(uuid, uuid, uuid)',
    'public.admin_leads(text, text, uuid, text, uuid, boolean, text, text, integer, integer)', 'public.admin_lead(uuid)',
    'public.admin_about(text, uuid)', 'public.admin_crm_tags(text)', 'public.admin_colleagues()', 'public.admin_followups(text, boolean, integer, integer)',
    'public.admin_give_coupon(uuid, bigint, integer, text, uuid)', 'public.admin_groups()',
    'public.admin_group_people(text, text, text, text, integer, integer)',
    'public.admin_message_group(text, text, text, text, text, jsonb)', 'public.admin_crm_results(date, date)'
  ] loop
    execute format('revoke all on function %s from public, anon', v_fn);
    execute format('grant execute on function %s to authenticated, service_role', v_fn);
  end loop;
  foreach v_fn in array array[
    'private.clean_tags(text[])', 'private.require_crm(text)', 'private.crm_subject(text, uuid)',
    'private.tg_crm_task()', 'private.tg_crm_card()', 'private.tg_crm_lead()', 'private.tg_crm_lead_moved()',
    'private.crm_join(uuid, uuid, uuid, public.approval_status, text)', 'private.tg_crm_follow()', 'private.tg_crm_forget()',
    'private.crm_entity(text)', 'private.admin_entity(text)', 'private.person_ref(uuid)', 'private.task_json(public.crm_tasks)',
    'private.lead_json(public.crm_leads)',
    'private.make_gift(uuid[], text, text, text, text, bigint, bigint, integer, text, uuid)', 'private.customer_facts()',
    'private.group_people(text, text)', 'private.crm_remind()', 'private.may_look_up()'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', v_fn);
  end loop;
end;
$$;
-- A check constraint asks this one, and those run as whoever writes the row.
revoke all on function private.lead_stages() from public, anon;
grant execute on function private.lead_stages() to authenticated, service_role;
