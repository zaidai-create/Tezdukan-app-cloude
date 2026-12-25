-- Cameras, what they saw, the evidence for it, and how the system learns from answers.
--
-- Three things are kept apart here on purpose:
--   movement  what a camera and a model think happened, with a probability
--   question  what a person was asked about it
--   label     what a person answered, and exactly what that answer covers
-- Training data is built from labels only, and a label cannot exist without a person.

-- ---------------------------------------------------------------------------------------------
-- Cameras
-- ---------------------------------------------------------------------------------------------
create table wi.camera (
  id            uuid primary key default gen_random_uuid(),
  name          text not null unique,
  channel       int,
  -- dahua, rtsp: we fetch the stream (rtsp also stands for the web address of a phone's camera program).
  -- device: a phone or this computer's own camera, whose browser sends us its pictures.
  -- file: a recording that is played as if it happened now.
  kind          text not null default 'dahua' check (kind in ('dahua', 'rtsp', 'device', 'file')),
  -- Only for a device: which phone may send pictures as this camera. SHA-256 of the key that phone holds.
  key_hash      bytea check ((key_hash is not null) = (kind = 'device')),
  -- Addresses only. The password stays in the server's own settings file, never in the database.
  main_url      text not null,
  sub_url       text not null,
  is_gate       boolean not null default false,
  enabled       boolean not null default true,
  width         int,
  height        int,
  -- Four or more point pairs [[u,v,x,y],…] tie the picture (0..1) to the floor plan in metres.
  floor_points  jsonb,
  -- Line across the doorway in the picture: {"a":[u,v],"b":[u,v],"inside":[u,v]}
  gate_line     jsonb,
  read_tags     boolean not null default false,
  -- When a person last said "this is the right view". A camera that turned since then is reported.
  view_set_at   timestamptz not null default now(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create trigger touch before update on wi.camera for each row execute function wi.touch();

create table wi.camera_zone (
  camera_id  uuid not null references wi.camera on delete cascade,
  zone_id    uuid not null references wi.zone on delete cascade,
  -- Points in the picture, 0..1: [[u,v],…]
  shape      jsonb not null,
  primary key (camera_id, zone_id)
);

create type wi.camera_status as enum ('ok', 'offline', 'frozen', 'dark', 'covered', 'moved', 'clock_wrong');
create table wi.camera_health (
  camera_id      uuid primary key references wi.camera on delete cascade,
  status         wi.camera_status not null default 'offline',
  since          timestamptz not null default now(),
  checked_at     timestamptz not null default now(),
  fps            real,           -- pictures that arrive per second
  looked_fps     real,           -- pictures this computer managed to look at per second while something moved
  sharpness      real,
  brightness     real,
  shift          real,           -- how far the view has turned, as a share of the picture width
  clock_off_s    real,
  detail         text
);
-- What may be shown to people. A status that nobody has renewed for 90 seconds only says that the camera
-- program itself has stopped, and then no camera is being watched.
create view wi.camera_state as
  select c.id as camera_id, case when h.checked_at > now() - interval '90 seconds' then h.status else 'offline'::wi.camera_status end as status,
         case when h.checked_at > now() - interval '90 seconds' then h.since else coalesce(h.checked_at, c.created_at) end as since,
         h.checked_at, h.fps, h.looked_fps, h.sharpness, h.brightness, h.shift, h.clock_off_s, h.detail
    from wi.camera c left join wi.camera_health h on h.camera_id = c.id;

-- Times when a camera was not watching. Reports say so, instead of showing "nothing happened".
create table wi.camera_gap (
  id         bigint generated always as identity primary key,
  camera_id  uuid not null references wi.camera on delete cascade,
  status     wi.camera_status not null,
  from_at    timestamptz not null,
  to_at      timestamptz
);
create index camera_gap_time on wi.camera_gap (camera_id, from_at desc);
create unique index camera_gap_open on wi.camera_gap (camera_id) where to_at is null;

-- ---------------------------------------------------------------------------------------------
-- Evidence files
-- ---------------------------------------------------------------------------------------------
create type wi.evidence_kind as enum ('clip', 'snapshot', 'filmstrip', 'photo');
create type wi.evidence_state as enum ('wanted', 'ready', 'missing', 'expired');
create table wi.evidence (
  id          uuid primary key default gen_random_uuid(),
  kind        wi.evidence_kind not null,
  state       wi.evidence_state not null default 'wanted',
  camera_id   uuid references wi.camera,
  from_at     timestamptz,
  to_at       timestamptz,
  path        text,
  mime        text,
  bytes       bigint,
  sha256      bytea,
  source      text check (source in ('live', 'recorder', 'phone')),
  -- Kept evidence is never cleaned up automatically.
  keep        boolean not null default false,
  detail      text,
  created_at  timestamptz not null default now()
);
create index evidence_time on wi.evidence (camera_id, from_at);
create index evidence_wanted on wi.evidence (created_at) where state = 'wanted';
create table wi.evidence_link (
  evidence_id  uuid not null references wi.evidence on delete cascade,
  type         text not null,
  id           uuid not null,
  primary key (type, id, evidence_id)
);

-- ---------------------------------------------------------------------------------------------
-- Models. The file never changes and is found by its hash. What may change is the status, and in
-- "settings" from which score on the model may decide alone, as answers prove more.
-- ---------------------------------------------------------------------------------------------
create type wi.model_task as enum ('carry', 'detector', 'product');
create type wi.model_status as enum ('candidate', 'rejected', 'shadow', 'active', 'retired');
create table wi.model (
  id            uuid primary key default gen_random_uuid(),
  task          wi.model_task not null,
  version       int not null,
  status        wi.model_status not null default 'candidate',
  -- factory: shipped with the product. site: trained here from this warehouse's answers.
  origin        text not null check (origin in ('factory', 'site')),
  path          text not null,
  sha256        bytea not null,
  parent_id     uuid references wi.model,
  dataset_id    uuid,
  settings      jsonb not null default '{}',
  metrics       jsonb not null default '{}',
  created_at    timestamptz not null default now(),
  activated_at  timestamptz,
  retired_at    timestamptz,
  unique (task, version)
);
create unique index model_active on wi.model (task) where status = 'active';
create unique index model_shadow on wi.model (task) where status = 'shadow';

-- ---------------------------------------------------------------------------------------------
-- Movements: one physical happening, seen by one or more cameras
-- ---------------------------------------------------------------------------------------------
create type wi.direction as enum ('in', 'out', 'inside');
create type wi.verdict as enum (
  'pending',      -- the model is not sure and nobody has answered
  'auto_yes',     -- the model is sure enough; not confirmed by a person
  'auto_no',
  'yes', 'no', 'unsure');  -- a person answered
create table wi.movement (
  id            uuid primary key default gen_random_uuid(),
  started_at    timestamptz not null,
  ended_at      timestamptz not null check (ended_at >= started_at),
  direction     wi.direction not null default 'inside',
  from_zone_id  uuid references wi.zone,
  to_zone_id    uuid references wi.zone,
  cartons       int not null default 1,
  score         real not null check (score between 0 and 1),
  model_id      uuid references wi.model,
  verdict       wi.verdict not null default 'pending',
  answered_by   uuid references wi.person,
  answered_at   timestamptz,
  -- Read from a printed label by a camera.
  carton_id     uuid references wi.carton,
  -- Read from a printed badge, or set by a person. Never guessed from a face or body.
  person_id     uuid references wi.person,
  person_from   text check (person_from in ('badge', 'person')),
  after_hours   boolean not null default false,
  -- What record explains this movement, if any.
  match_state   text not null default 'open' check (match_state in ('open', 'matched', 'unmatched', 'explained', 'not_needed')),
  -- receiving, dispatch: that record. return: the authorisation of a return. scan: the carton that was
  -- scanned or opened. case: no record explains it, and this open case asks a person about it.
  match_type    text check (match_type in ('receiving', 'dispatch', 'return', 'scan', 'case')),
  match_id      uuid,
  created_at    timestamptz not null default now(),
  check ((verdict in ('yes', 'no', 'unsure')) = (answered_by is not null)),
  check ((person_id is null) = (person_from is null))
);
create index movement_time on wi.movement (started_at desc);
create index movement_open on wi.movement (match_state, started_at) where match_state in ('open', 'unmatched');
create index movement_verdict on wi.movement (verdict, started_at desc);
create index movement_carton on wi.movement (carton_id) where carton_id is not null;
create index movement_match on wi.movement (match_type, match_id) where match_id is not null;
alter table wi.carton_move add constraint carton_move_movement_fk foreign key (movement_id) references wi.movement;

create table wi.movement_view (
  id           uuid primary key default gen_random_uuid(),
  movement_id  uuid not null references wi.movement on delete cascade,
  camera_id    uuid not null references wi.camera,
  started_at   timestamptz not null,
  ended_at     timestamptz not null,
  score        real not null,
  -- [[seconds, x0, y0, x1, y1, probability], …] in 0..1 of the picture
  track        jsonb not null default '[]',
  -- What the model looked at: a fixed-length description of the pictures. Used for training,
  -- for finding similar events and for dropping duplicates.
  features     bytea not null,
  snapshot_id  uuid references wi.evidence,
  strip_id     uuid references wi.evidence,
  clip_id      uuid references wi.evidence,
  created_at   timestamptz not null default now()
);
create index movement_view_movement on wi.movement_view (movement_id);
create index movement_view_time on wi.movement_view (camera_id, started_at desc);

create table wi.tag_sighting (
  id           bigint generated always as identity primary key,
  camera_id    uuid not null references wi.camera,
  at           timestamptz not null,
  family       text not null,
  tag          int not null,
  zone_id      uuid references wi.zone,
  carton_id    uuid references wi.carton,
  person_id    uuid references wi.person,
  movement_id  uuid references wi.movement,
  margin       real
);
create index tag_sighting_carton on wi.tag_sighting (carton_id, at desc) where carton_id is not null;
create index tag_sighting_time on wi.tag_sighting (camera_id, at desc);

-- When somebody was in a place. No name and no face: person_id is set only from a printed badge.
create table wi.presence (
  id           uuid primary key default gen_random_uuid(),
  camera_id    uuid not null references wi.camera,
  zone_id      uuid references wi.zone,
  from_at      timestamptz not null,
  to_at        timestamptz not null check (to_at >= from_at),
  people       int not null default 1,
  person_id    uuid references wi.person,
  after_hours  boolean not null default false,
  -- The open question about somebody being here outside opening hours.
  case_id      uuid references wi."case",
  created_at   timestamptz not null default now()
);
create index presence_time on wi.presence (from_at desc);
create index presence_zone on wi.presence (zone_id, from_at desc);

-- How many cartons each camera could see in each place, sampled over the day. Cartons hidden behind
-- others are not in this number, so it is a trend, never a stock count.
create table wi.visible_count (
  camera_id  uuid not null references wi.camera on delete cascade,
  zone_id    uuid not null references wi.zone on delete cascade,
  at         timestamptz not null,
  cartons    int not null,
  primary key (camera_id, zone_id, at)
);

-- A camera or model may add what it saw. It can never set a person's verdict.
create function wi.movement_guard() returns trigger language plpgsql set search_path = wi, pg_temp as $$
begin
  if current_setting('wi.human_answer', true) is distinct from 'yes' then
    if tg_op = 'INSERT' and new.verdict in ('yes', 'no', 'unsure') or tg_op = 'UPDATE' and new.verdict in ('yes', 'no', 'unsure') and new.verdict is distinct from old.verdict then
      raise exception using errcode = 'WI002', message = 'Only a person can confirm or reject a movement.'; end if;
    if tg_op = 'UPDATE' and old.verdict in ('yes', 'no', 'unsure') and new.verdict is distinct from old.verdict then
      raise exception using errcode = 'WI002', message = 'A person already answered this. A model cannot change it.'; end if;
  end if;
  return new;
end $$;
create trigger guard before insert or update on wi.movement for each row execute function wi.movement_guard();

-- ---------------------------------------------------------------------------------------------
-- Pictures of cartons, and boxes drawn by the detector
-- ---------------------------------------------------------------------------------------------
create table wi.frame (
  id           uuid primary key default gen_random_uuid(),
  camera_id    uuid references wi.camera,
  at           timestamptz not null,
  path         text not null,
  width        int not null,
  height       int not null,
  model_id     uuid references wi.model,
  -- The model's boxes: [[class, score, x0, y0, x1, y1], …] in 0..1. A guess until a person agrees.
  boxes        jsonb not null default '[]',
  -- The part a person is asked about, [x0, y0, x1, y1] in 0..1. An answer covers this part only.
  region       jsonb,
  features     bytea,
  created_at   timestamptz not null default now()
);
create index frame_time on wi.frame (camera_id, at desc);

create table wi.product_photo (
  id           uuid primary key default gen_random_uuid(),
  product_id   uuid references wi.product,
  carton_id    uuid references wi.carton,
  evidence_id  uuid not null references wi.evidence,
  features     bytea not null,
  created_by   uuid references wi.person,
  created_at   timestamptz not null default now()
);
create index product_photo_product on wi.product_photo (product_id);

-- ---------------------------------------------------------------------------------------------
-- Questions and labels
-- ---------------------------------------------------------------------------------------------
create type wi.question_kind as enum (
  'is_movement',   -- "Is this a real carton movement?"
  'boxes_right',   -- "Are all cartons in this picture marked correctly?"
  'is_product');   -- "Is this <product>?"
create type wi.answer as enum ('yes', 'no', 'unsure');
create table wi.question (
  id           uuid primary key default gen_random_uuid(),
  kind         wi.question_kind not null,
  subject_id   uuid not null,
  data         jsonb not null default '{}',
  -- Why this one was chosen: important, unsure, new_kind, or audit (picked at random to measure
  -- how often the system is right when it does not ask).
  reason       text not null check (reason in ('important', 'unsure', 'new_kind', 'audit', 'asked_by_person')),
  priority     real not null default 0,
  model_id     uuid references wi.model,
  model_score  real,
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null default now() + interval '14 days',
  sent_at      timestamptz,
  answer       wi.answer,
  answered_by  uuid references wi.person,
  answered_at  timestamptz,
  answered_via text check (answered_via in ('app', 'whatsapp')),
  withdrawn_at timestamptz,
  check ((answer is null) = (answered_by is null)),
  check ((answer is null) = (answered_at is null))
);
create unique index question_once on wi.question (kind, subject_id) where answer is null and withdrawn_at is null;
create index question_open on wi.question (priority desc, created_at) where answer is null and withdrawn_at is null;
create index question_answered on wi.question (answered_at desc) where answer is not null;

-- One verified fact for training. "covers" says what the person was looking at when answering, and
-- the label is used for nothing else.
create table wi.label_fact (
  id            uuid primary key default gen_random_uuid(),
  task          wi.model_task not null,
  subject_type  text not null check (subject_type in ('movement', 'frame', 'product_photo')),
  subject_id    uuid not null,
  value         boolean not null,
  product_id    uuid references wi.product,
  question_id   uuid references wi.question,
  person_id     uuid not null references wi.person,
  created_at    timestamptz not null default now(),
  replaced_by   uuid references wi.label_fact,
  check ((task = 'product') = (product_id is not null))
);
create unique index label_fact_current on wi.label_fact (task, subject_id, coalesce(product_id, '00000000-0000-0000-0000-000000000000')) where replaced_by is null;
create index label_fact_task on wi.label_fact (task, created_at) where replaced_by is null;

create function wi._label(p_task wi.model_task, p_subject_type text, p_subject uuid, p_value boolean, p_person uuid, p_question uuid, p_product uuid default null) returns uuid
language plpgsql security definer set search_path = wi, pg_temp as $$
declare v uuid := gen_random_uuid(); v_old uuid;
begin
  select id into v_old from label_fact where task = p_task and subject_id = p_subject and product_id is not distinct from p_product and replaced_by is null for update;
  if v_old is not null then
    -- Point the old one at itself first: the new row must exist before it can be referenced.
    update label_fact set replaced_by = v_old where id = v_old;
  end if;
  insert into label_fact (id, task, subject_type, subject_id, value, person_id, question_id, product_id)
  values (v, p_task, p_subject_type, p_subject, p_value, p_person, p_question, p_product);
  if v_old is not null then update label_fact set replaced_by = v where id = v_old; end if;
  return v;
end $$;

-- A case can stand for many movements (a truck unloaded without a delivery on the phone). Count them
-- again after one of them was matched or answered, and settle the case when none is left.
create function wi.case_refresh(p_case uuid, p_outcome text default 'record_found') returns void
language plpgsql security definer set search_path = wi, pg_temp as $$
declare k "case"; m record;
begin
  select * into k from "case" where id = p_case and state = 'open' for update;
  if k.id is null then return; end if;
  select count(*) n, coalesce(sum(cartons), 0) cartons, min(started_at) a, max(ended_at) b into m
    from movement where match_type = 'case' and match_id = p_case and match_state = 'unmatched';
  if m.n = 0 then
    perform case_settled(k.kind, k.subject_type, k.subject_id, p_outcome);
  else
    update "case" set data = data || jsonb_build_object('movements', m.n, 'cartons', m.cartons, 'first', m.a, 'last', m.b) where id = k.id;
  end if;
end $$;

-- Internal: record a person's answer about a movement, wherever it came from.
create function wi._movement_answer(p_movement uuid, p_answer wi.answer, p_person uuid, p_question uuid) returns void
language plpgsql security definer set search_path = wi, pg_temp as $$
declare m movement;
begin
  perform set_config('wi.human_answer', 'yes', true);
  update movement set verdict = p_answer::text::verdict, answered_by = p_person, answered_at = now() where id = p_movement returning * into m;
  perform set_config('wi.human_answer', '', true);
  if m.id is null then perform fail('WI003', 'This movement was not found.'); end if;
  if p_answer <> 'unsure' then perform _label('carry', 'movement', p_movement, p_answer = 'yes', p_person, p_question); end if;
  if p_answer = 'no' then
    update movement set match_state = 'not_needed', match_type = null, match_id = null where id = p_movement;
    if m.match_type = 'case' then perform case_refresh(m.match_id, 'not_a_movement'); end if;
  end if;
  perform _event('movement_answered', p_person, 'movement', p_movement, jsonb_build_object('answer', p_answer), jsonb_strip_nulls(jsonb_build_object('carton', m.carton_id)));
  if p_answer = 'yes' then perform job_add('match_movement', jsonb_build_object('movement', p_movement)); end if;
end $$;

create function wi._question_answer(p_question uuid, p_answer wi.answer, p_person uuid, p_via text) returns wi.question
language plpgsql security definer set search_path = wi, pg_temp as $$
declare q question;
begin
  select * into q from question where id = p_question for update;
  if q.id is null then perform fail('WI003', 'This question was not found.'); end if;
  if q.answer is not null then
    -- The second of two people answering at the same time: the first answer stands.
    if q.answer = p_answer then return q; end if;
    perform fail('WI004', 'This question was already answered.', jsonb_build_object('answer', q.answer)); end if;
  if q.withdrawn_at is not null then perform fail('WI004', 'This question is no longer needed.'); end if;
  update question set answer = p_answer, answered_by = p_person, answered_at = now(), answered_via = p_via where id = q.id returning * into q;
  if q.kind = 'is_movement' then
    perform _movement_answer(q.subject_id, p_answer, p_person, q.id);
  elsif p_answer <> 'unsure' and q.kind = 'boxes_right' then
    perform _label('detector', 'frame', q.subject_id, p_answer = 'yes', p_person, q.id);
  elsif p_answer <> 'unsure' and q.kind = 'is_product' then
    perform _label('product', 'product_photo', q.subject_id, p_answer = 'yes', p_person, q.id, (q.data->>'product')::uuid);
    if p_answer = 'yes' then update product_photo set product_id = (q.data->>'product')::uuid where id = q.subject_id; end if;
  end if;
  if q.kind <> 'is_movement' then perform _event('question_answered', p_person, 'question', q.id, jsonb_build_object('kind', q.kind, 'answer', p_answer, 'via', p_via)); end if;
  perform job_add('learn_check', '{}', 'learn_check', now() + interval '30 seconds');
  return q;
end $$;

create function wi.question_answer(p_token text, p_question uuid, p_answer wi.answer) returns wi.question
language plpgsql security definer set search_path = wi, pg_temp as $$
begin return _question_answer(p_question, p_answer, require(p_token, 'review.answer'), 'app'); end $$;

-- Answers from WhatsApp. The web server has already checked Meta's signature on the message; the
-- sender's number must belong to an active person who may answer. This path can only label and
-- confirm what a camera saw. No stock function can be reached from it.
create function wi.question_answer_by_phone(p_phone text, p_question uuid, p_answer wi.answer) returns wi.question
language plpgsql security definer set search_path = wi, pg_temp as $$
declare v person;
begin
  select * into v from person where phone = p_phone and active;
  if v.id is null or not may(v.role, 'review.answer') then perform fail('WI002', 'This number may not answer questions.'); end if;
  return _question_answer(p_question, p_answer, v.id, 'whatsapp');
end $$;

-- A person may change their mind, or judge a movement nobody asked about.
create function wi.movement_review(p_token text, p_movement uuid, p_answer wi.answer) returns void
language plpgsql security definer set search_path = wi, pg_temp as $$
declare v_person uuid := require(p_token, 'review.answer'); v_question uuid;
begin
  update question set answer = p_answer, answered_by = v_person, answered_at = now(), answered_via = 'app'
   where kind = 'is_movement' and subject_id = p_movement and answer is null and withdrawn_at is null returning id into v_question;
  perform _movement_answer(p_movement, p_answer, v_person, v_question);
  perform job_add('learn_check', '{}', 'learn_check', now() + interval '30 seconds');
end $$;

-- Explain a movement: tie it to a record, or say who and why. Closing it needs a person.
create function wi.movement_explain(p_token text, p_movement uuid, p_type text, p_id uuid, p_note text default null, p_worker uuid default null) returns void
language plpgsql security definer set search_path = wi, pg_temp as $$
declare v_person uuid := require(p_token, 'case.resolve'); m movement;
begin
  if p_type is not null and p_type not in ('receiving', 'dispatch', 'return', 'scan') then perform fail('WI005', 'Choose what explains this movement.'); end if;
  select * into m from movement where id = p_movement for update;
  if m.id is null then perform fail('WI003', 'This movement was not found.'); end if;
  update movement set match_state = case when p_id is null then 'explained' else 'matched' end, match_type = p_type, match_id = p_id,
         person_id = coalesce(p_worker, person_id), person_from = case when p_worker is not null then 'person' else person_from end where id = p_movement;
  if m.match_type = 'case' then perform case_refresh(m.match_id, case when p_id is null then 'explained' else 'record_found' end); end if;
  perform _event('movement_explained', v_person, 'movement', p_movement, jsonb_build_object('type', p_type, 'note', p_note),
    jsonb_strip_nulls(jsonb_build_object(coalesce(p_type, 'note'), p_id, 'worker', p_worker)));
end $$;

-- A person corrects the detector's boxes in the part that was shown. That part is then verified.
-- p_boxes: [[class, x0, y0, x1, y1], …] in 0..1 of the whole picture.
create function wi.frame_fix(p_token text, p_frame uuid, p_boxes jsonb) returns void
language plpgsql security definer set search_path = wi, pg_temp as $$
declare v_person uuid := require(p_token, 'review.answer'); v_question uuid; f frame; v_new jsonb;
begin
  if jsonb_typeof(p_boxes) <> 'array' or jsonb_array_length(p_boxes) > 300 or exists (
       select 1 from jsonb_array_elements(p_boxes) b
        where jsonb_typeof(b) <> 'array' or jsonb_array_length(b) <> 5 or b->>0 not in ('carton', 'person')
           or exists (select 1 from generate_series(1, 4) i where jsonb_typeof(b->i) <> 'number' or not (b->>i)::float between 0 and 1)
           or (b->>1)::float >= (b->>3)::float or (b->>2)::float >= (b->>4)::float) then
    perform fail('WI005', 'The boxes are not valid.'); end if;
  select * into f from frame where id = p_frame for update;
  if f.id is null then perform fail('WI003', 'This picture was not found.'); end if;
  -- Boxes outside the part that was shown stay what they were: a guess of the model.
  select coalesce(jsonb_agg(b), '[]') into v_new from (
    select jsonb_build_array(b->0, 1, b->1, b->2, b->3, b->4) b from jsonb_array_elements(p_boxes) b
    union all
    select b from jsonb_array_elements(f.boxes) b
     where f.region is not null and not (((b->>2)::float + (b->>4)::float) / 2 between (f.region->>0)::float and (f.region->>2)::float
                                     and ((b->>3)::float + (b->>5)::float) / 2 between (f.region->>1)::float and (f.region->>3)::float)) x;
  update frame set boxes = v_new where id = p_frame;
  update question set answer = 'yes', answered_by = v_person, answered_at = now(), answered_via = 'app'
   where kind = 'boxes_right' and subject_id = p_frame and answer is null returning id into v_question;
  perform _label('detector', 'frame', p_frame, true, v_person, v_question);
  perform _event('boxes_corrected', v_person, 'frame', p_frame, jsonb_build_object('boxes', jsonb_array_length(p_boxes)));
  perform job_add('learn_check', '{}', 'learn_check', now() + interval '30 seconds');
end $$;

-- ---------------------------------------------------------------------------------------------
-- Datasets: a frozen list of labels, with the exam part fixed for ever
-- ---------------------------------------------------------------------------------------------
create type wi.split as enum ('train', 'exam', 'duplicate');
create table wi.dataset (
  id          uuid primary key default gen_random_uuid(),
  task        wi.model_task not null,
  version     int not null,
  train       int not null,
  exam        int not null,
  duplicates  int not null,
  created_at  timestamptz not null default now(),
  unique (task, version)
);
create table wi.dataset_item (
  dataset_id  uuid not null references wi.dataset on delete cascade,
  label_id    uuid not null references wi.label_fact,
  split       wi.split not null,
  primary key (dataset_id, label_id)
);
alter table wi.model add constraint model_dataset_fk foreign key (dataset_id) references wi.dataset;

-- Every decision the learning loop makes, with the numbers it was based on.
create table wi.model_decision (
  id            bigint generated always as identity primary key,
  at            timestamptz not null default now(),
  task          wi.model_task not null,
  decision      text not null check (decision in ('not_yet', 'trained', 'rejected', 'shadow', 'promoted', 'kept', 'rolled_back', 'paused', 'resumed')),
  model_id      uuid references wi.model,
  against_id    uuid references wi.model,
  reason        text not null,
  numbers       jsonb not null default '{}',
  person_id     uuid references wi.person
);
create index model_decision_task on wi.model_decision (task, at desc);

-- What a shadow model would have said about events the active model handled.
create table wi.shadow_score (
  model_id     uuid not null references wi.model on delete cascade,
  movement_id  uuid not null references wi.movement on delete cascade,
  score        real not null,
  at           timestamptz not null default now(),
  primary key (model_id, movement_id)
);

create function wi.model_rollback(p_token text, p_model uuid, p_reason text) returns wi.model
language plpgsql security definer set search_path = wi, pg_temp as $$
declare v_person uuid := require(p_token, 'model.manage'); m model; v_now uuid;
begin
  select * into m from model where id = p_model;
  if m.id is null then perform fail('WI003', 'This model was not found.'); end if;
  if m.status not in ('retired', 'shadow') then perform fail('WI004', 'Only an earlier model can be brought back.'); end if;
  update model set status = 'retired', retired_at = now() where task = m.task and status = 'active' returning id into v_now;
  update model set status = 'active', activated_at = now(), retired_at = null where id = m.id returning * into m;
  insert into model_decision (task, decision, model_id, against_id, reason, numbers, person_id)
  values (m.task, 'rolled_back', m.id, v_now, 'by_owner', jsonb_strip_nulls(jsonb_build_object('note', nullif(trim(p_reason), ''))), v_person);
  perform _event('model_changed', v_person, 'model', m.id, jsonb_build_object('task', m.task, 'version', m.version, 'reason', p_reason));
  return m;
end $$;
