-- Many products or leads from one file (Excel, CSV, or cells pasted from a sheet).
--
-- The panel first asks what a file would do (nothing is saved), shows it, and then sends the same
-- rows again with the number of an upload. Every row goes through private.save_entity, like a form
-- in the panel: the same checks, the same line in the log. All lines carry the upload's number, so
-- the activity list shows one line for the file, and the whole file can be taken back.

create table public.uploads (
  id uuid primary key default gen_random_uuid(),
  entity text not null check (entity in ('product', 'lead')),
  file_name text not null check (char_length(file_name) between 1 and 160),
  row_count integer not null check (row_count between 1 and 5000),
  added integer not null default 0,
  changed integer not null default 0,
  left_out integer not null default 0,
  -- Taken back: how many rows were, and how many had been changed again since and stay.
  undone integer not null default 0,
  undone_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.profiles (id) on delete set null default auth.uid()
);
comment on table public.uploads is 'Files of products or leads the team brought in.';
create index uploads_entity_idx on public.uploads (entity, created_at desc);
create index uploads_created_by_idx on public.uploads (created_by);
create trigger set_row_metadata before insert or update on public.uploads for each row execute function private.set_row_metadata();
alter table public.uploads enable row level security;
-- Written by the functions below alone.
create policy uploads_select on public.uploads for select to authenticated using (
  (entity = 'product' and (select private.has_desk('catalog'))) or (entity = 'lead' and (select private.has_desk('crm')))
);
grant select on public.uploads to authenticated;
grant all on public.uploads to service_role;

create index audit_logs_upload_idx on public.audit_logs ((metadata ->> 'upload'), created_at desc) where metadata ? 'upload';

-- One row: finds what it is about, and saves it. What a cell calls a brand, a category or an area
-- is a name; an empty cell was left out by the panel and changes nothing.
create function private.upload_row(p_entity text, p_row jsonb, p_add_brands boolean, p_assigned_to uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_patch jsonb := p_row -> 'patch';
  v_brand text := nullif(private.search_normalize(p_row ->> 'brand'), '');
  v_category text := nullif(private.search_normalize(p_row ->> 'category'), '');
  v_area text := nullif(private.search_normalize(p_row ->> 'area'), '');
  v_phone text;
  v_ref uuid;
  v_id uuid;
  v_was jsonb;
  v_answer jsonb;
  v_now jsonb;
  v_before jsonb;
  v_made text;
  v_many boolean;
begin
  if jsonb_typeof(v_patch) is distinct from 'object' then
    raise exception 'invalid_input' using errcode = '22023';
  end if;
  if p_entity = 'product' then
    if v_category is not null then
      select c.id into v_ref from public.categories c
       where private.search_normalize(c.name) = v_category or private.search_normalize(c.name_ur) = v_category
       order by c.is_active desc, c.parent_id is null, c.created_at limit 1;
      if v_ref is null then
        raise exception 'no_such_category' using errcode = '22023', detail = 'category';
      end if;
      v_patch := v_patch || jsonb_build_object('category_id', v_ref);
    end if;
    if v_brand is not null then
      v_ref := null;
      select b.id into v_ref from public.brands b
       where private.search_normalize(b.name) = v_brand or private.search_normalize(b.name_ur) = v_brand
       order by b.is_active desc, b.created_at limit 1;
      if v_ref is null then
        if not p_add_brands then
          raise exception 'no_such_brand' using errcode = '22023', detail = 'brand';
        end if;
        v_ref := (private.save_entity('brand', null, jsonb_build_object('name', btrim(p_row ->> 'brand'))) ->> 'id')::uuid;
        v_made := btrim(p_row ->> 'brand');
      end if;
      v_patch := v_patch || jsonb_build_object('brand_id', v_ref);
    end if;
    -- The same product: by barcode, then by the shop's own code, then by name and pack.
    select m.id into v_id from public.master_products m where m.barcode = v_patch ->> 'barcode';
    if v_id is null then
      select m.id into v_id from public.master_products m where m.sku = v_patch ->> 'sku';
    end if;
    if v_id is null then
      select m.id into v_id from public.master_products m
       where lower(m.name) = lower(btrim(v_patch ->> 'name'))
         and lower(coalesce(m.pack_size_label, '')) = lower(btrim(coalesce(v_patch ->> 'pack_size_label', '')))
         -- Two products with different barcodes are two products, whatever they are called.
         and (m.barcode is null or v_patch ->> 'barcode' is null)
       order by m.is_active desc, m.created_at limit 1;
    end if;
    -- A price list with names alone: fine while only one product has that name.
    if v_id is null and not v_patch ?| array['pack_size_label', 'barcode', 'sku'] then
      select case when count(*) = 1 then (array_agg(m.id))[1] end, count(*) > 1 into v_id, v_many
        from public.master_products m where lower(m.name) = lower(btrim(v_patch ->> 'name')) and m.is_active;
      if v_many then
        raise exception 'which_pack' using errcode = '22023', detail = 'pack_size_label';
      end if;
    end if;
    select to_jsonb(m) into v_was from public.master_products m where m.id = v_id;
    -- Switched off because an earlier file was taken back: the same file brings it back. One the
    -- team switched off by hand stays off unless the file says "shown".
    if not (v_was ->> 'is_active')::boolean and not v_patch ? 'is_active' and (
      select l.metadata ?& array['undo_of', 'upload'] from public.audit_logs l
       where l.entity_type = 'product' and l.entity_id = v_id and l.after ? 'is_active'
       order by l.created_at desc limit 1
    ) then
      v_patch := v_patch || '{"is_active": true}'::jsonb;
    end if;
  else
    if v_area is not null then
      select a.id into v_ref from public.service_areas a
       where private.search_normalize(a.name) = v_area or private.search_normalize(a.name_ur) = v_area
       order by a.is_active desc, a.parent_id is null, a.created_at limit 1;
      if v_ref is null then
        raise exception 'no_such_area' using errcode = '22023', detail = 'area';
      end if;
      v_patch := v_patch || jsonb_build_object('area_id', v_ref);
    end if;
    v_phone := private.normalize_phone(v_patch ->> 'phone');
    -- Nobody rings a dukan to ask it to join what it has joined.
    if v_phone is not null and (
      exists (select 1 from public.shops s where s.phone = v_phone and s.status = 'approved')
      or exists (select 1 from public.organizations g where g.phone = v_phone and g.status = 'approved')
    ) then
      raise exception 'on_tezdukan' using errcode = '55000', detail = 'phone';
    end if;
    select l.id into v_id from public.crm_leads l where l.phone = v_phone order by l.is_active desc, l.created_at desc limit 1;
    if v_id is null and v_phone is null then
      select l.id into v_id from public.crm_leads l
       where lower(l.name) = lower(btrim(v_patch ->> 'name')) and l.area_id is not distinct from private.try_uuid(v_patch ->> 'area_id')
       order by l.is_active desc, l.created_at desc limit 1;
    end if;
    select to_jsonb(l) into v_was from public.crm_leads l where l.id = v_id;
    if v_was is null and p_assigned_to is not null then
      v_patch := v_patch || jsonb_build_object('assigned_to', p_assigned_to);
    elsif not (v_was ->> 'is_active')::boolean then
      v_patch := v_patch || '{"is_active": true}'::jsonb;
    end if;
    -- Tags of a file are added to the ones there are.
    if v_was is not null and jsonb_typeof(v_patch -> 'tags') = 'array' then
      v_patch := v_patch || jsonb_build_object('tags', private.clean_tags(array(
        select jsonb_array_elements_text(v_was -> 'tags') union select jsonb_array_elements_text(v_patch -> 'tags'))));
      if (v_patch -> 'tags') @> (v_was -> 'tags') and (v_was -> 'tags') @> (v_patch -> 'tags') then
        v_patch := v_patch - 'tags';
      end if;
    end if;
  end if;

  v_answer := case when v_patch = '{}'::jsonb and v_id is not null then jsonb_build_object('id', v_id, 'changed', '{}'::jsonb)
                   else private.save_entity(p_entity, v_id, v_patch) end;
  v_now := v_answer -> 'changed';
  select coalesce(jsonb_object_agg(k, v_was -> k), '{}'::jsonb) into v_before from jsonb_object_keys(v_now) k;
  -- Numbers of other records mean nothing to a reader: their names instead.
  if v_now ? 'category_id' then
    v_now := (v_now - 'category_id') || jsonb_build_object('category', (select c.name from public.categories c where c.id = (v_now ->> 'category_id')::uuid));
    v_before := (v_before - 'category_id') || jsonb_build_object('category', (select c.name from public.categories c where c.id = (v_before ->> 'category_id')::uuid));
  end if;
  if v_now ? 'brand_id' then
    v_now := (v_now - 'brand_id') || jsonb_build_object('brand', (select b.name from public.brands b where b.id = (v_now ->> 'brand_id')::uuid));
    v_before := (v_before - 'brand_id') || jsonb_build_object('brand', (select b.name from public.brands b where b.id = (v_before ->> 'brand_id')::uuid));
  end if;
  if v_now ? 'area_id' then
    v_now := (v_now - 'area_id') || jsonb_build_object('area', (select a.name from public.service_areas a where a.id = (v_now ->> 'area_id')::uuid));
    v_before := (v_before - 'area_id') || jsonb_build_object('area', (select a.name from public.service_areas a where a.id = (v_before ->> 'area_id')::uuid));
  end if;
  return jsonb_build_object(
    'id', v_answer -> 'id',
    'state', case when v_was is null then 'new' when v_now = '{}'::jsonb then 'same' else 'change' end,
    'name', coalesce(v_patch ->> 'name', v_was ->> 'name'),
    'before', case when v_was is not null then v_before end, 'after', v_now, 'made', v_made
  );
end;
$$;

-- Without p_upload it only says what would happen. With it, the rows are saved: a wrong row is left
-- out and named, the others go in. The panel sends a long file in parts under the same number, and
-- keeps back the rows it knows to be wrong (`p_left_out` of them).
create function public.admin_upload(p_entity text, p_rows jsonb, p_upload uuid default null, p_file text default null, p_row_count integer default null,
                                    p_add_brands boolean default true, p_assigned_to uuid default null, p_left_out integer default 0)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row jsonb;
  v_one jsonb;
  v_out jsonb := '[]'::jsonb;
  v_upload public.uploads%rowtype;
  v_detail text;
  v_new integer;
begin
  if coalesce(p_entity, '') not in ('product', 'lead') then
    raise exception 'unknown_entity' using errcode = '22023';
  end if;
  perform private.require_desk(case p_entity when 'product' then 'catalog' else 'crm' end);
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) not between 1 and 200 then
    raise exception 'invalid_input' using errcode = '22023', detail = 'rows';
  end if;
  if p_assigned_to is not null and not exists (select 1 from private.desk_people('crm') as d(id) where d.id = p_assigned_to) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'assigned_to';
  end if;
  if p_upload is not null then
    perform private.require_fresh();
    select * into v_upload from public.uploads where id = p_upload for update;
    if v_upload.id is null then
      insert into public.uploads (id, entity, file_name, row_count, left_out)
      values (p_upload, p_entity, left(btrim(coalesce(p_file, '')), 160), p_row_count, least(greatest(p_left_out, 0), p_row_count)) returning * into v_upload;
      perform private.audit(p_entity || '.uploaded', 'upload', p_upload, null, null, null, jsonb_build_object('rows', p_row_count),
        jsonb_build_object('desk', case p_entity when 'product' then 'catalog' else 'crm' end, 'name', v_upload.file_name));
    elsif v_upload.created_by is distinct from auth.uid() or v_upload.entity <> p_entity or v_upload.undone_at is not null then
      raise exception 'not_allowed' using errcode = '42501';
    end if;
    perform set_config('tezdukan.audit_meta', jsonb_build_object('upload', p_upload)::text, true);
  end if;

  begin
    for v_row in select value from jsonb_array_elements(p_rows) loop
      begin
        v_one := private.upload_row(p_entity, v_row, coalesce(p_add_brands, true), p_assigned_to);
      exception when others then
        -- A stop from outside (time is up, the panel locked itself) ends the whole call.
        if sqlstate in ('57014', '40001', '40P01') or sqlerrm in ('not_allowed', 'pin_needed') then
          raise;
        end if;
        get stacked diagnostics v_detail = pg_exception_detail;
        v_one := jsonb_build_object('state', 'bad', 'name', v_row #>> '{patch,name}', 'error', sqlerrm, 'detail', nullif(v_detail, ''));
      end;
      v_out := v_out || jsonb_build_array(v_one || jsonb_build_object('n', v_row -> 'n'));
    end loop;
    if p_upload is null then
      raise exception 'rehearsal' using errcode = 'TZ000';
    end if;
  exception when sqlstate 'TZ000' then
    null;
  end;

  if p_upload is not null then
    perform set_config('tezdukan.audit_meta', '', true);
    select count(*) into v_new from jsonb_array_elements(v_out) x where x ->> 'state' = 'new';
    update public.uploads u
       set added = u.added + v_new,
           changed = u.changed + (select count(*) from jsonb_array_elements(v_out) x where x ->> 'state' = 'change'),
           left_out = u.left_out + (select count(*) from jsonb_array_elements(v_out) x where x ->> 'state' = 'bad')
     where u.id = p_upload;
    if p_entity = 'lead' and v_new > 0 and p_assigned_to is not null and p_assigned_to <> auth.uid() then
      perform private.notify(p_assigned_to, 'system', v_new || ' new leads for you', v_upload.file_name,
        jsonb_build_object('event', 'crm.assigned_many', 'count', v_new, 'file', v_upload.file_name), '/admin/crm?person=' || p_assigned_to);
    end if;
  end if;
  return v_out;
end;
$$;

-- Takes a file back: what it changed is as before, what it added is switched off. A row somebody
-- changed again since stays as it is. A few at a time; the panel asks again while some are left.
create function public.admin_undo_upload(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_upload public.uploads%rowtype;
  v_log public.audit_logs%rowtype;
  v_done integer := 0;
begin
  perform private.require_user();
  select * into v_upload from public.uploads where id = p_id for update;
  perform private.require_desk(case v_upload.entity when 'lead' then 'crm' else 'catalog' end);
  perform private.require_fresh();
  if v_upload.id is null then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  for v_log in
    select l.* from public.audit_logs l
     where l.metadata ->> 'upload' = p_id::text and l.metadata ? 'undo' and not l.metadata ? 'undo_of'
       and not exists (select 1 from public.audit_logs u where u.metadata ->> 'undo_of' = l.id::text)
       and not exists (
         select 1 from public.audit_logs n
          where n.entity_id = l.entity_id and n.entity_type = l.entity_type and n.created_at > l.created_at
            and n.metadata ? 'desk' and n.metadata ->> 'upload' is distinct from p_id::text
            and n.after ?| array(select jsonb_object_keys(coalesce(l.after, '{}'::jsonb))))
     order by l.created_at desc, l.id limit 150
  loop
    perform set_config('tezdukan.audit_meta', jsonb_build_object('undo_of', v_log.id, 'upload', p_id)::text, true);
    perform private.save_entity(v_log.entity_type, v_log.entity_id,
      case v_log.metadata ->> 'undo' when 'added' then '{"is_active": false}'::jsonb else v_log.before end);
    v_done := v_done + 1;
  end loop;
  perform set_config('tezdukan.audit_meta', '', true);
  update public.uploads set undone = undone + v_done, undone_at = coalesce(undone_at, now()) where id = p_id;
  if v_done < 150 then
    perform private.audit(v_upload.entity || '.upload_undone', 'upload', p_id, null, null, null, null,
      jsonb_build_object('desk', case v_upload.entity when 'lead' then 'crm' else 'catalog' end, 'name', v_upload.file_name));
  end if;
  return jsonb_build_object(
    'undone', v_done, 'more', v_done = 150,
    'kept', (select count(*) from public.audit_logs l
              where l.metadata ->> 'upload' = p_id::text and l.metadata ? 'undo' and not l.metadata ? 'undo_of'
                and not exists (select 1 from public.audit_logs u where u.metadata ->> 'undo_of' = l.id::text))
  );
end;
$$;

create function public.admin_uploads(p_entity text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_desk(case p_entity when 'lead' then 'crm' else 'catalog' end);
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', u.id, 'file', u.file_name, 'rows', u.row_count, 'added', u.added, 'changed', u.changed, 'left_out', u.left_out,
                                        'undone', u.undone, 'undone_at', u.undone_at, 'at', u.created_at, 'by', private.actor_name(u.created_by)) order by u.created_at desc)
      from (select * from public.uploads x where x.entity = p_entity order by x.created_at desc limit 20) u), '[]'::jsonb);
end;
$$;

-- Three hundred leads for one colleague are one message, sent by admin_upload.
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
     and (tg_op = 'INSERT' or new.assigned_to is distinct from old.assigned_to)
     and coalesce(current_setting('tezdukan.audit_meta', true), '') !~ '"upload"' then
    perform private.notify(
      new.assigned_to, 'system', 'New lead for you: ' || new.name, null,
      jsonb_build_object('event', 'crm.assigned', 'lead_id', new.id, 'name', new.name), '/admin/crm/' || new.id
    );
  end if;
  return null;
end;
$$;

-- One file is one line in the activity list; its rows are on the products and leads themselves.
do $$
declare
  v_def text := pg_get_functiondef('public.admin_activity(text, uuid, uuid, timestamptz, integer)'::regprocedure);
  v_old text := '         where l.metadata ? ''desk''
';
begin
  if (length(v_def) - length(replace(v_def, v_old, ''))) <> length(v_old) then
    raise exception 'admin_activity changed';
  end if;
  execute replace(v_def, v_old, v_old || '           and (p_entity_id is not null or not l.metadata ? ''upload'')
');
end;
$$;

do $$
declare
  v_fn regprocedure;
begin
  for v_fn in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('admin_upload', 'admin_undo_upload', 'admin_uploads') loop
    execute format('revoke all on function %s from public, anon', v_fn);
    execute format('grant execute on function %s to authenticated, service_role', v_fn);
  end loop;
end;
$$;
revoke all on function private.upload_row(text, jsonb, boolean, uuid) from public, anon, authenticated;
