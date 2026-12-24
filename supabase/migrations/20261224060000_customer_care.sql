-- Control panel, part 10: customer care.
--
-- The help centre of the app (topics, questions and answers in three languages) lives in the
-- database, and the assistant answers from the same words. Every time a chat needs the team it
-- becomes a case: about what, how urgent, who on the team has it, how long the person has been
-- waiting, and the stars they gave in the end. Someone on the team sees their own chats and those
-- nobody has yet; owners see all of them. Going on duty says who is there to answer.
--
-- Everything here is new or replaced in place with the same signature; nothing is removed.

-- ---------------------------------------------------------------------------------------------
-- 1. The settings group "care"
-- ---------------------------------------------------------------------------------------------
do $$
declare
  v_def text;
  v_old text;
  v_new text;
begin
  v_def := pg_get_functiondef('private.team_defaults()'::regprocedure);
  v_old := '    ''riders'', jsonb_build_object(';
  v_new := '    -- How soon a chat wants its answer, who gets new ones, and when a quiet one closes by itself.
    ''care'', jsonb_build_object(
      ''answer_minutes'', 15, ''share'', ''open'', ''see_all'', false, ''ask_stars'', true, ''finish_hours'', 48
    ),
' || v_old;
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'team_defaults has changed';
  end if;
  execute replace(v_def, v_old, v_new);

  v_def := pg_get_functiondef('private.team_setting_spec(text)'::regprocedure);
  v_old := '    when ''riders'' then ''{';
  v_new := '    when ''care'' then ''{
      "answer_minutes": {"type": "int", "min": 1, "max": 240, "required": true},
      "share": {"type": "choice", "options": ["open", "turn"], "required": true},
      "see_all": {"type": "bool", "required": true},
      "ask_stars": {"type": "bool", "required": true},
      "finish_hours": {"type": "int", "min": 1, "max": 720}
    }''::jsonb
' || v_old;
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'team_setting_spec has changed';
  end if;
  execute replace(v_def, v_old, v_new);
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 2. Help questions and ready answers
-- ---------------------------------------------------------------------------------------------
create table public.care_topics (
  id uuid primary key default gen_random_uuid(),
  -- The topics the app itself points to (a reported problem, for example). New ones have none.
  key text unique check (key ~ '^[a-z_]{2,30}$'),
  name text not null check (char_length(name) between 2 and 60),
  name_ur text check (char_length(name_ur) between 1 and 60),
  name_roman text check (char_length(name_roman) between 1 and 60),
  icon text not null default 'help' check (icon in (
    'help', 'cart', 'delivery', 'cancel', 'problem', 'money', 'account', 'dukan', 'stock', 'join', 'phone', 'offer'
  )),
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null
);
comment on table public.care_topics is 'What people ask about: groups the help questions, and says what a chat is about.';
create index care_topics_created_by_idx on public.care_topics (created_by);

create table public.help_questions (
  id uuid primary key default gen_random_uuid(),
  topic_id uuid not null references public.care_topics (id) on delete restrict,
  question text not null check (char_length(question) between 3 and 200),
  question_ur text check (char_length(question_ur) between 1 and 200),
  question_roman text check (char_length(question_roman) between 1 and 200),
  answer text not null check (char_length(answer) between 3 and 2000),
  answer_ur text check (char_length(answer_ur) between 1 and 2000),
  answer_roman text check (char_length(answer_roman) between 1 and 2000),
  audiences text[] not null default array['customers'] check (
    audiences <@ array['customers', 'dukandars', 'distributors'] and cardinality(audiences) between 1 and 3
  ),
  -- A screen of the app the answer is about.
  link text check (link is null or private.valid_link(link)),
  sort_order integer not null default 0,
  is_published boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null
);
comment on table public.help_questions is 'The help centre: what people ask and the answer, in three languages. The assistant answers from these.';
create index help_questions_topic_id_idx on public.help_questions (topic_id, sort_order);
create index help_questions_created_by_idx on public.help_questions (created_by);

create table public.help_votes (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.help_questions (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  helpful boolean not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  unique (question_id, user_id)
);
comment on table public.help_votes is 'Whether an answer of the help centre helped. One word per person and question.';
create index help_votes_user_id_idx on public.help_votes (user_id);
create index help_votes_created_by_idx on public.help_votes (created_by);

create table public.support_replies (
  id uuid primary key default gen_random_uuid(),
  topic_id uuid references public.care_topics (id) on delete set null,
  title text not null check (char_length(title) between 2 and 80),
  body text not null check (char_length(body) between 2 and 1000),
  body_ur text check (char_length(body_ur) between 1 and 1000),
  body_roman text check (char_length(body_roman) between 1 and 1000),
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null
);
comment on table public.support_replies is 'Ready answers the team puts into a chat with one tap.';
create index support_replies_topic_id_idx on public.support_replies (topic_id, sort_order);
create index support_replies_created_by_idx on public.support_replies (created_by);

-- What a chat is about, as far as the assistant or a reported order can tell. The team's own
-- choice is on the case.
alter table public.conversations add column topic_id uuid references public.care_topics (id) on delete set null;
create index conversations_topic_id_idx on public.conversations (topic_id);

-- ---------------------------------------------------------------------------------------------
-- 3. Cases and duty
-- ---------------------------------------------------------------------------------------------
create table public.support_cases (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  topic_id uuid references public.care_topics (id) on delete set null,
  customer_order_id uuid references public.customer_orders (id) on delete set null,
  priority text not null default 'normal' check (priority in ('normal', 'urgent')),
  -- Who spoke first: only a person who asked can be kept waiting.
  opened_by text not null default 'person' check (opened_by in ('person', 'team')),
  asked_at timestamptz not null default now(),
  waiting_since timestamptz,
  answered_at timestamptz,
  answered_by uuid references public.profiles (id) on delete set null,
  assigned_to uuid references public.profiles (id) on delete set null,
  assigned_at timestamptz,
  handed_by uuid references public.profiles (id) on delete set null,
  -- For the one who takes over. Never shown to the customer.
  note text check (char_length(note) between 1 and 500),
  reminded_at timestamptz,
  escalated_at timestamptz,
  closed_at timestamptz,
  closed_by uuid references public.profiles (id) on delete set null,
  stars smallint check (stars between 1 and 5),
  said text check (char_length(said) between 1 and 500),
  rated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null
);
comment on table public.support_cases is 'One line each time a support chat needed the team: who had it, how fast it was answered, and the stars at the end.';
create unique index support_cases_open_idx on public.support_cases (conversation_id) where closed_at is null;
create index support_cases_conversation_id_idx on public.support_cases (conversation_id, created_at desc);
create index support_cases_asked_at_idx on public.support_cases (asked_at);
create index support_cases_topic_id_idx on public.support_cases (topic_id);
create index support_cases_customer_order_id_idx on public.support_cases (customer_order_id);
create index support_cases_answered_by_idx on public.support_cases (answered_by);
create index support_cases_assigned_to_idx on public.support_cases (assigned_to);
create index support_cases_handed_by_idx on public.support_cases (handed_by);
create index support_cases_closed_by_idx on public.support_cases (closed_by);
create index support_cases_created_by_idx on public.support_cases (created_by);

create table public.care_shifts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  -- Someone went home without saying so.
  ended_by_itself boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  constraint care_shifts_order_check check (ended_at >= started_at)
);
comment on table public.care_shifts is 'When someone on the team was there to answer chats.';
create unique index care_shifts_open_idx on public.care_shifts (user_id) where ended_at is null;
create index care_shifts_user_id_idx on public.care_shifts (user_id, started_at desc);
create index care_shifts_created_by_idx on public.care_shifts (created_by);

do $$
declare
  v_table text;
begin
  foreach v_table in array array[
    'care_topics', 'help_questions', 'help_votes', 'support_replies', 'support_cases', 'care_shifts'
  ] loop
    execute format(
      'create trigger set_row_metadata before insert or update on public.%I for each row execute function private.set_row_metadata()',
      v_table
    );
    execute format('alter table public.%I enable row level security', v_table);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 4. Who sees which chat
-- ---------------------------------------------------------------------------------------------
create or replace function private.sees_all_chats()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_admin()
         or (private.has_desk('support') and coalesce((private.setting('care') ->> 'see_all')::boolean, false))
$$;

-- Chats whose latest case belongs to a colleague. Empty for whoever may see everything.
create or replace function private.chats_of_others()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select l.conversation_id
    from (
      select distinct on (k.conversation_id) k.conversation_id, k.assigned_to
        from public.support_cases k
       order by k.conversation_id, (k.closed_at is null) desc, k.closed_at desc, k.created_at desc
    ) l
   where l.assigned_to is not null and l.assigned_to is distinct from (select auth.uid())
     and not (select private.sees_all_chats())
$$;

create or replace function private.may_see_chat(p_conversation uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_desk('support') and (
    private.sees_all_chats() or not exists (
      select 1 from (
        select k.assigned_to from public.support_cases k
         where k.conversation_id = p_conversation
         order by (k.closed_at is null) desc, k.closed_at desc, k.created_at desc limit 1
      ) l where l.assigned_to is distinct from auth.uid() and l.assigned_to is not null
    )
  )
$$;

create policy care_topics_select on public.care_topics for select to anon, authenticated
  using (is_active);
create policy care_topics_team_select on public.care_topics for select to authenticated
  using ((select private.has_desk('support', 'control')));
create policy help_questions_select on public.help_questions for select to anon, authenticated
  using (is_published);
create policy help_questions_team_select on public.help_questions for select to authenticated
  using ((select private.has_desk('support', 'control')));
create policy help_votes_select on public.help_votes for select to authenticated
  using (user_id = (select auth.uid()));
create policy support_replies_select on public.support_replies for select to authenticated
  using ((select private.has_desk('support', 'control')));
create policy support_cases_select on public.support_cases for select to authenticated
  using ((select private.has_desk('support')) and conversation_id not in (select private.chats_of_others()));
create policy care_shifts_select on public.care_shifts for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));
grant select on public.care_topics, public.help_questions to anon, authenticated;
grant select on public.help_votes, public.support_replies, public.support_cases, public.care_shifts to authenticated;
grant select on public.care_topics, public.help_questions, public.help_votes, public.support_replies,
  public.support_cases, public.care_shifts to service_role;
alter publication supabase_realtime add table public.support_cases;

-- ---------------------------------------------------------------------------------------------
-- 5. Small questions the rest asks
-- ---------------------------------------------------------------------------------------------
create or replace function private.on_duty()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select s.user_id from public.care_shifts s
   where s.ended_at is null and s.user_id in (select private.desk_people('support'))
$$;

-- Who hears about a chat: the one it belongs to. While nobody has it, those on duty, or the whole
-- desk when nobody is.
create or replace function private.care_people(p_conversation uuid)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  with mine as (
    select k.assigned_to from public.support_cases k
     where k.conversation_id = p_conversation and k.closed_at is null and k.assigned_to is not null
  )
  select m.assigned_to from mine m
  union
  select d.id from private.desk_people('support') as d(id)
   where not exists (select 1 from mine)
     and (d.id in (select private.on_duty()) or not exists (select 1 from private.on_duty()))
$$;

-- The next one on duty to get a chat: whoever helped this person last, else whoever has the
-- fewest open, else whoever waited longest for a new one.
create or replace function private.next_helper(p_conversation uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select d.id
    from private.on_duty() as d(id)
   order by d.id is not distinct from (
              select k.assigned_to from public.support_cases k
               where k.conversation_id = p_conversation and k.closed_at is not null
               order by k.closed_at desc limit 1
            ) desc,
            (select count(*) from public.support_cases k where k.assigned_to = d.id and k.closed_at is null),
            (select max(k.assigned_at) from public.support_cases k where k.assigned_to = d.id) nulls first,
            d.id
   limit 1
$$;

create or replace function private.chat_name(p_conversation uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
           (select s.name from public.shops s where s.id = c.shop_id),
           (select g.name from public.organizations g where g.id = c.org_id),
           (select coalesce(nullif(p.full_name, ''), p.phone::text) from public.profiles p where p.id = c.user_id)
         )
    from public.conversations c where c.id = p_conversation
$$;

-- The people on the other side of a support chat, and where the chat is in their app.
create or replace function private.chat_guests(p_conversation uuid)
returns table (user_id uuid, link text, shop_id uuid, org_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select c.user_id, '/account/support', null::uuid, null::uuid
    from public.conversations c where c.id = p_conversation and c.user_id is not null
  union
  select ss.user_id, '/dukan/chat/' || c.id, c.shop_id, null::uuid
    from public.conversations c join public.shop_staff ss on ss.shop_id = c.shop_id
   where c.id = p_conversation and ss.status = 'active' and ss.user_id is not null
  union
  select m.user_id, '/distributor/chat/' || c.id, null::uuid, c.org_id
    from public.conversations c join public.org_members m on m.org_id = c.org_id
   where c.id = p_conversation and m.status = 'active' and m.user_id is not null and m.role in ('owner', 'manager')
$$;

create or replace function private.topic_of(p_key text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select t.id from public.care_topics t where t.key = p_key
$$;

-- ---------------------------------------------------------------------------------------------
-- 6. A case follows its chat by itself
-- ---------------------------------------------------------------------------------------------
create or replace function private.tg_case_facts()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.assigned_to is not null then
      new.assigned_at := now();
    end if;
    return new;
  end if;
  if new.assigned_to is distinct from old.assigned_to then
    new.assigned_at := case when new.assigned_to is not null then now() end;
    new.handed_by := case when private.has_desk('support') then auth.uid() end;
    -- A note is for one person, and the clock of the reminders starts again with them.
    if new.note is not distinct from old.note then
      new.note := null;
    end if;
    new.reminded_at := null;
  end if;
  if new.closed_at is not null then
    new.waiting_since := null;
  end if;
  return new;
end;
$$;
create trigger case_facts before insert or update on public.support_cases
  for each row execute function private.tg_case_facts();

create or replace function private.tg_case_given()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := coalesce(private.chat_name(new.conversation_id), 'Customer');
begin
  if new.assigned_to is not null and new.closed_at is null and new.assigned_to is distinct from auth.uid() then
    perform private.notify(
      new.assigned_to, 'support', 'A chat for you', v_name || coalesce(': ' || new.note, ''),
      jsonb_strip_nulls(jsonb_build_object(
        'event', 'support.assigned', 'conversation_id', new.conversation_id, 'name', v_name, 'note', new.note,
        'by', private.actor_name(new.handed_by)
      )),
      '/admin/support/' || new.conversation_id
    );
  end if;
  return null;
end;
$$;
create trigger case_given after update of assigned_to on public.support_cases
  for each row when (new.assigned_to is distinct from old.assigned_to)
  execute function private.tg_case_given();

create or replace function private.tg_support_case()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_chat public.conversations%rowtype;
  v_case public.support_cases%rowtype;
  v_turn boolean;
begin
  select * into v_chat from public.conversations c where c.id = new.conversation_id;
  if v_chat.kind <> 'support' then
    return null;
  end if;
  select * into v_case from public.support_cases k
   where k.conversation_id = new.conversation_id and k.closed_at is null for update;

  if new.sender_side = 'staff' then
    if v_case.id is null then
      insert into public.support_cases (conversation_id, topic_id, opened_by, asked_at, answered_at, answered_by, assigned_to)
      values (v_chat.id, v_chat.topic_id, 'team', new.created_at, new.created_at, new.sender_id, new.sender_id);
    else
      update public.support_cases
         set waiting_since = null, reminded_at = null, escalated_at = null,
             answered_at = coalesce(answered_at, new.created_at), answered_by = coalesce(answered_by, new.sender_id)
       where id = v_case.id;
      if v_case.assigned_to is null and new.sender_id is not null then
        update public.support_cases set assigned_to = new.sender_id where id = v_case.id;
      end if;
    end if;
    return null;
  end if;

  if not (
    (new.sender_side in ('user', 'shop', 'org') and v_chat.support_mode = 'team')
    or (new.sender_side = 'system' and new.body in ('support_team_requested', 'support_assistant_unavailable'))
  ) then
    return null;
  end if;

  v_turn := private.setting('care') ->> 'share' = 'turn';
  if v_case.id is null then
    insert into public.support_cases (conversation_id, topic_id, asked_at, waiting_since, assigned_to)
    values (v_chat.id, v_chat.topic_id, new.created_at, new.created_at,
            case when v_turn then private.next_helper(v_chat.id) end);
    return null;
  end if;
  update public.support_cases set waiting_since = coalesce(waiting_since, new.created_at) where id = v_case.id;
  -- Its helper went home and somebody else is here: the person does not wait for tomorrow.
  if v_case.assigned_to is not null and v_case.assigned_to not in (select private.on_duty())
     and exists (select 1 from private.on_duty())
     and not exists (
       select 1 from public.chat_messages m
        where m.conversation_id = v_chat.id and m.sender_id = v_case.assigned_to and m.sender_side = 'staff'
          and m.created_at > now() - interval '30 minutes'
     ) then
    update public.support_cases
       set assigned_to = case when v_turn then private.next_helper(v_chat.id) end
     where id = v_case.id;
  end if;
  return null;
end;
$$;
create trigger support_case after insert on public.chat_messages
  for each row execute function private.tg_support_case();

-- Chats the team already has today.
insert into public.support_cases (conversation_id, asked_at, waiting_since, answered_at)
select c.id, coalesce(c.team_requested_at, c.last_message_at, c.created_at),
       case when c.last_sender_side is distinct from 'staff' then coalesce(c.last_message_at, c.team_requested_at, c.created_at) end,
       (select min(m.created_at) from public.chat_messages m
         where m.conversation_id = c.id and m.sender_side = 'staff'
           and m.created_at >= coalesce(c.team_requested_at, '-infinity'::timestamptz))
  from public.conversations c
 where c.kind = 'support' and c.support_mode = 'team' and c.status = 'open' and c.last_message_at is not null;

-- ---------------------------------------------------------------------------------------------
-- 7. Duty
-- ---------------------------------------------------------------------------------------------
-- Gives waiting chats without anyone to those on duty, when the rules say "in turn".
create or replace function private.share_chats()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_case record;
  v_helper uuid;
  v_count integer := 0;
begin
  if private.setting('care') ->> 'share' is distinct from 'turn' or not exists (select 1 from private.on_duty()) then
    return 0;
  end if;
  for v_case in
    select k.id, k.conversation_id from public.support_cases k
     where k.closed_at is null and k.assigned_to is null and k.waiting_since is not null
     order by k.priority = 'urgent' desc, k.waiting_since limit 200
       for update skip locked
  loop
    v_helper := private.next_helper(v_case.conversation_id);
    update public.support_cases set assigned_to = v_helper where id = v_case.id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

-- Ends someone's duty: chats that still wait for a word go back to everybody.
create or replace function private.end_duty(p_user_id uuid, p_at timestamptz, p_by_itself boolean)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update public.care_shifts set ended_at = greatest(p_at, started_at), ended_by_itself = p_by_itself
   where user_id = p_user_id and ended_at is null;
  update public.support_cases set assigned_to = null
   where assigned_to = p_user_id and closed_at is null and waiting_since is not null;
  get diagnostics v_count = row_count;
  if v_count > 0 then
    perform private.share_chats();
    perform private.notify(
      u.id, 'support', format('%s chats need someone', v_count), private.actor_name(p_user_id) || ' went off duty',
      jsonb_build_object('event', 'support.freed', 'count', v_count, 'name', private.actor_name(p_user_id)),
      '/admin/support?view=free'
    )
      from (
        select o.id from private.on_duty() as o(id)
        union
        select d.id from private.desk_people('support') as d(id) where not exists (select 1 from private.on_duty())
      ) u
     where u.id <> p_user_id and private.setting('care') ->> 'share' = 'open';
  end if;
  return v_count;
end;
$$;

create or replace function public.admin_duty(p_on boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_freed integer := 0;
begin
  perform private.require_desk('support');
  if p_on is null then
    raise exception 'invalid_input' using errcode = '22023', detail = 'on';
  end if;
  if p_on then
    insert into public.care_shifts (user_id) values (v_uid) on conflict (user_id) where ended_at is null do nothing;
    perform private.share_chats();
  else
    v_freed := private.end_duty(v_uid, now(), false);
  end if;
  return jsonb_build_object('on', p_on, 'freed', v_freed);
end;
$$;

-- Someone who left the support desk leaves their chats behind.
create or replace function private.tg_care_leaver()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.user_id not in (select private.desk_people('support')) then
    update public.care_shifts set ended_at = now() where user_id = new.user_id and ended_at is null;
    update public.support_cases set assigned_to = null where assigned_to = new.user_id and closed_at is null;
  end if;
  return null;
end;
$$;
create trigger care_leaver after update on public.user_roles
  for each row execute function private.tg_care_leaver();

-- ---------------------------------------------------------------------------------------------
-- 8. The end of a case, and its stars
-- ---------------------------------------------------------------------------------------------
create or replace function private.finish_chat(p_id uuid, p_by uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_chat public.conversations%rowtype;
  v_case public.support_cases%rowtype;
begin
  select * into v_chat from public.conversations c where c.id = p_id and c.kind = 'support' for update;
  if v_chat.id is null then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  update public.support_cases set closed_at = now(), closed_by = p_by
   where conversation_id = p_id and closed_at is null
   returning * into v_case;
  if v_case.id is null and v_chat.status = 'closed' and v_chat.support_mode = 'assistant' then
    return false;
  end if;
  update public.conversations
     set status = 'closed', support_mode = 'assistant', team_requested_at = null, topic_id = null
   where id = p_id;
  -- The problem on the order is dealt with too: the customer may report a new one.
  if v_chat.user_id is not null and v_case.id is not null then
    update public.support_tickets set status = 'resolved', resolved_at = now()
     where opened_by = v_chat.user_id and customer_order_id is not null and status in ('open', 'pending');
  end if;
  if v_case.answered_at is not null and (private.setting('care') ->> 'ask_stars')::boolean then
    insert into public.chat_messages (conversation_id, sender_id, sender_side, sender_name, body)
    values (p_id, null, 'system', 'TezDukan', 'support_finished');
    -- Closed after days of silence: the question waits in the chat, nobody's phone rings for it.
    if p_by is not null then
      insert into public.notifications (user_id, kind, title, body, data, link, shop_id, org_id)
      select g.user_id, 'support', 'How did we do?', 'Tell us with one tap if we could help.',
             jsonb_build_object('event', 'support.finished', 'conversation_id', p_id), g.link, g.shop_id, g.org_id
        from private.chat_guests(p_id) g where g.user_id is distinct from p_by;
    end if;
  end if;
  return true;
end;
$$;

create or replace function public.admin_finish_chat(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_chat public.conversations%rowtype;
begin
  perform private.require_desk('support');
  select * into v_chat from public.conversations c where c.id = p_id and c.kind = 'support';
  if v_chat.id is null or not private.may_see_chat(p_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if not private.finish_chat(p_id, auth.uid()) then
    return;
  end if;
  perform private.audit(
    'chat.finished', 'chat', v_chat.id, v_chat.org_id, v_chat.shop_id, null, null,
    jsonb_build_object('desk', 'support', 'name', private.chat_name(p_id))
  );
end;
$$;

-- The case the person may give stars for: the last one, once the team has finished it.
create or replace function private.last_finished(p_conversation uuid)
returns public.support_cases
language sql
stable
security definer
set search_path = ''
as $$
  select k from public.support_cases k
   where k.conversation_id = p_conversation and k.closed_at is not null and k.answered_at is not null
     and not exists (
       select 1 from public.support_cases o where o.conversation_id = p_conversation and o.closed_at is null
     )
   order by k.closed_at desc limit 1
$$;

create or replace function public.rate_support(p_conversation_id uuid, p_stars integer, p_said text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_chat public.conversations%rowtype;
  v_case public.support_cases%rowtype;
  v_side public.chat_side;
begin
  perform private.require_user();
  select * into v_chat from public.conversations c where c.id = p_conversation_id and c.kind = 'support';
  if v_chat.id is not null then
    v_side := private.conversation_side(v_chat, null);
  end if;
  if v_side is null or v_side = 'staff' then
    raise exception 'conversation_not_found' using errcode = 'P0002';
  end if;
  if p_stars is null or p_stars not between 1 and 5 then
    raise exception 'invalid_rating' using errcode = '22023';
  end if;
  v_case := private.last_finished(p_conversation_id);
  if v_case.id is null or v_case.closed_at < now() - interval '14 days' then
    raise exception 'nothing_to_rate' using errcode = '55000';
  end if;
  update public.support_cases
     set stars = p_stars, said = nullif(left(btrim(coalesce(p_said, '')), 500), ''), rated_at = now()
   where id = v_case.id;
end;
$$;

create or replace function public.rate_help(p_question_id uuid, p_helpful boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
begin
  if p_helpful is null or not exists (select 1 from public.help_questions q where q.id = p_question_id and q.is_published) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if not public.check_rate_limit('help:' || v_uid::text, 60, 3600) then
    raise exception 'rate_limited' using errcode = '54000';
  end if;
  insert into public.help_votes (question_id, user_id, helpful) values (p_question_id, v_uid, p_helpful)
  on conflict (question_id, user_id) do update set helpful = excluded.helpful;
end;
$$;

-- The assistant's guess what a chat is about. Only the server may say it.
create or replace function public.note_support_topic(p_conversation_id uuid, p_topic_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.conversations c set topic_id = p_topic_id
   where c.id = p_conversation_id and c.kind = 'support' and c.support_mode = 'assistant'
     and exists (select 1 from public.care_topics t where t.id = p_topic_id and t.is_active)
$$;

-- ---------------------------------------------------------------------------------------------
-- 9. The chat functions learn about cases
-- ---------------------------------------------------------------------------------------------
-- A problem reported on an order goes to a person, not to the assistant.
create or replace function private.problem_case(p_conversation uuid, p_order_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.hand_support_to_team(p_conversation, 'support_team_requested');
  update public.support_cases
     set topic_id = private.topic_of(case when p_reason = 'late' then 'delivery' else 'problem' end),
         customer_order_id = p_order_id,
         priority = case when p_reason in ('missing_item', 'damaged', 'wrong_item') then 'urgent' else priority end
   where conversation_id = p_conversation and closed_at is null;
end;
$$;

do $$
declare
  v_edit record;
  v_def text;
begin
  for v_edit in
    select * from (values
      ('private.conversation_side(public.conversations, public.chat_side)',
       '    if p_prefer = ''staff'' and private.has_desk(''support'') then',
       '    if p_prefer = ''staff'' and private.may_see_chat(p_conversation.id) then'),
      ('private.conversation_side(public.conversations, public.chat_side)',
       '  if private.has_desk(''support'') then
    return ''staff''',
       '  if private.may_see_chat(p_conversation.id) then
    return ''staff'''),
      ('private.my_conversation_ids()',
       '         or (select private.has_desk(''support''))',
       '         or ((select private.has_desk(''support'')) and c.id not in (select private.chats_of_others()))'),
      ('public.send_chat_message(uuid, text, uuid, public.chat_side)',
       'private.desk_people(''support'')', 'private.care_people(v_conv.id)'),
      ('private.hand_support_to_team(uuid, text)',
       'private.desk_people(''support'')', 'private.care_people(v_conv.id)'),
      -- The phone says who it is in the reader's own language.
      ('private.hand_support_to_team(uuid, text)',
       '''reason'', p_code),', '''reason'', p_code, ''name'', v_name),'),
      ('public.report_order_problem(uuid, text, text)',
       '  perform private.notify_shop(
    v_order.shop_id, array[''customer_orders''], ''order'',',
       '  perform private.problem_case(v_conversation, v_order.id, p_reason);

  perform private.notify_shop(
    v_order.shop_id, array[''customer_orders''], ''order'','),
      ('public.conversation_detail(uuid, timestamptz, integer, public.chat_side)',
       '    ''has_more'', jsonb_array_length(v_messages) = v_limit
',
       '    ''has_more'', jsonb_array_length(v_messages) = v_limit,
    -- The person is asked for stars under the last word of the team.
    ''finished'', case when v_conv.kind = ''support'' and v_side <> ''staff'' then (
      select jsonb_build_object(''at'', k.closed_at, ''stars'', k.stars, ''said'', k.said)
        from private.last_finished(v_conv.id) k where k.id is not null and k.closed_at > now() - interval ''14 days''
    ) end
'),
      ('public.admin_chats(text, text, integer, integer)',
       '       where c.kind = ''support'' and c.last_message_at is not null
',
       '       where c.kind = ''support'' and c.last_message_at is not null
         and c.id not in (select private.chats_of_others())
'),
      ('public.admin_badges()',
       '      (select count(*) from public.conversations c
        where c.kind = ''support'' and c.support_mode = ''team'' and c.status = ''open'' and c.last_message_at is not null
          and c.last_sender_side is distinct from ''staff'') else 0 end,',
       '      (select count(*) from public.support_cases k
        where k.closed_at is null and k.waiting_since is not null
          and k.conversation_id not in (select private.chats_of_others())) else 0 end,'),
      ('public.admin_person(uuid)',
       '        select c.id from public.conversations c where c.user_id = p.id and c.kind = ''support''
',
       '        select c.id from public.conversations c
         where c.user_id = p.id and c.kind = ''support'' and private.may_see_chat(c.id)
'),
      -- The business in numbers is for owners and the money desk. Everyone else starts with their own work.
      ('public.admin_overview(text)', 'perform private.require_staff();', 'perform private.require_desk(''money'');')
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
-- 10. Everything can be changed through the one door, with its log line and Undo
-- ---------------------------------------------------------------------------------------------
create or replace function private.care_entity(p_entity text)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case p_entity
    when 'topic' then '{"table":"care_topics","desk":"control","create":true,"need":["name"],
      "cols":["name","name_ur","name_roman","icon","sort_order","is_active"]}'::jsonb
    when 'question' then '{"table":"help_questions","desk":"control","create":true,"need":["topic_id","question","answer"],
      "cols":["topic_id","question","question_ur","question_roman","answer","answer_ur","answer_roman","audiences","link","sort_order","is_published"]}'::jsonb
    when 'reply' then '{"table":"support_replies","desk":"support","also":["control"],"create":true,"need":["title","body"],
      "cols":["topic_id","title","body","body_ur","body_roman","sort_order","is_active"]}'::jsonb
    when 'case' then '{"table":"support_cases","desk":"support",
      "cols":["topic_id","priority","assigned_to","note"]}'::jsonb
  end
$$;

create or replace function private.admin_entity(p_entity text)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select coalesce(private.care_entity(p_entity), private.crm_entity(p_entity), private.admin_entity_base(p_entity))
$$;

-- What the desk alone does not decide: whose chat it is, and who can be given one.
create or replace function private.check_case(p_before jsonb, p_patch jsonb)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_to uuid := private.try_uuid(p_patch ->> 'assigned_to');
begin
  -- Someone who just handed a chat over may still take that back.
  if not private.may_see_chat((p_before ->> 'conversation_id')::uuid) and not (
    p_before ->> 'handed_by' = auth.uid()::text and (p_before ->> 'assigned_at')::timestamptz > now() - interval '15 minutes'
  ) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if p_patch ? 'assigned_to' and p_before ->> 'closed_at' is not null then
    raise exception 'invalid_input' using errcode = '22023', detail = 'assigned_to';
  end if;
  if p_patch ->> 'assigned_to' is not null and (v_to is null or v_to not in (select private.desk_people('support'))) then
    raise exception 'invalid_input' using errcode = '22023', detail = 'assigned_to';
  end if;
end;
$$;

do $$
declare
  v_def text := pg_get_functiondef('private.save_entity(text, uuid, jsonb)'::regprocedure);
  v_edit record;
begin
  for v_edit in
    select * from (values
      ('      if p_entity = ''page'' then
        v_patch := v_patch ||',
       '      if p_entity = ''case'' then
        perform private.check_case(v_before, v_patch);
      end if;
      if p_entity = ''page'' then
        v_patch := v_patch ||'),
      ('    v_after ->> ''name'', v_after ->> ''title'',',
       '    case when p_entity = ''case'' then private.chat_name((v_after ->> ''conversation_id'')::uuid) end,
    v_after ->> ''name'', v_after ->> ''title'', v_after ->> ''question'',')
    ) as e(old, new)
  loop
    if (length(v_def) - length(replace(v_def, v_edit.old, ''))) / length(v_edit.old) <> 1 then
      raise exception 'Expected text not found once in save_entity: %', v_edit.old;
    end if;
    v_def := replace(v_def, v_edit.old, v_edit.new);
  end loop;
  execute v_def;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 11. What the panel reads
-- ---------------------------------------------------------------------------------------------
create or replace function private.case_json(p_case public.support_cases)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_case.id, 'topic_id', p_case.topic_id, 'priority', p_case.priority, 'opened_by', p_case.opened_by,
    'assigned', private.person_ref(p_case.assigned_to), 'mine', p_case.assigned_to is not distinct from auth.uid(),
    'handed_by', case when p_case.handed_by is distinct from p_case.assigned_to then private.person_ref(p_case.handed_by) end,
    'note', p_case.note, 'asked_at', p_case.asked_at, 'waiting_since', p_case.waiting_since,
    'late', coalesce(p_case.waiting_since < now() - make_interval(mins => (private.setting('care') ->> 'answer_minutes')::integer), false),
    'answered_at', p_case.answered_at, 'closed_at', p_case.closed_at,
    'stars', p_case.stars, 'said', p_case.said,
    'order', (select jsonb_build_object('id', o.id, 'number', o.order_number)
                from public.customer_orders o where o.id = p_case.customer_order_id)
  )
$$;

create or replace function public.admin_care_chats(
  p_view text default 'waiting', p_query text default null, p_topic uuid default null, p_who uuid default null,
  p_limit integer default 40, p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_like text := private.like_text(p_query);
  v_digits text := private.search_digits(p_query);
  v_view text := coalesce(p_view, 'waiting');
begin
  perform private.require_desk('support');
  if v_view not in ('waiting', 'mine', 'free', 'answered', 'tez', 'done', 'all') then
    raise exception 'invalid_input' using errcode = '22023', detail = 'view';
  end if;
  return (
    with latest as (
      select distinct on (k.conversation_id) k.*
        from public.support_cases k
       order by k.conversation_id, (k.closed_at is null) desc, k.closed_at desc, k.created_at desc
    ),
    base as (
      select c.id, c.last_message_at, k.id as case_id, k.closed_at is null and k.id is not null as is_open,
             k.assigned_to, k.waiting_since, k.priority = 'urgent' as urgent,
             case when k.id is not null and (k.closed_at is null or c.status = 'closed') then k.topic_id else c.topic_id end as topic_id,
             case
               when k.id is not null and k.closed_at is null then case when k.waiting_since is null then 'answered' else 'waiting' end
               when c.status = 'closed' then 'done'
               else 'tez'
             end as state
        from public.conversations c
        left join latest k on k.conversation_id = c.id
        left join public.shops s on s.id = c.shop_id
        left join public.organizations g on g.id = c.org_id
        left join public.profiles p on p.id = c.user_id
       where c.kind = 'support' and c.last_message_at is not null
         and c.id not in (select private.chats_of_others())
         and (v_like is null
              or coalesce(s.name, g.name, p.full_name) ilike v_like
              or c.last_message_preview ilike v_like
              or (v_digits is not null
                  and coalesce(s.phone::text, g.phone::text, p.phone::text) like '%' || v_digits || '%'))
    ),
    picked as (
      select * from base b
       where (p_topic is null or b.topic_id = p_topic)
         and (p_who is null or (b.assigned_to = p_who and b.state <> 'tez'))
    ),
    seen as (
      select * from picked b
       where case v_view
               when 'all' then true
               when 'mine' then b.is_open and b.assigned_to = v_uid
               when 'free' then b.is_open and b.assigned_to is null
               else b.state = v_view
             end
    ),
    page as (
      select seen.*, row_number() over (
               order by case when is_open and v_view <> 'all' then 0 else 1 end,
                        case when is_open and v_view <> 'all' then waiting_since is null end,
                        case when is_open and v_view <> 'all' then not urgent end,
                        case when is_open and v_view <> 'all' then waiting_since end,
                        last_message_at desc, id
             ) as n
        from seen
       order by n limit least(greatest(coalesce(p_limit, 40), 1), 500) offset greatest(coalesce(p_offset, 0), 0)
    )
    select jsonb_build_object(
      'counts', (
        select jsonb_build_object(
          'waiting', count(*) filter (where state = 'waiting'),
          'mine', count(*) filter (where is_open and assigned_to = v_uid),
          'free', count(*) filter (where is_open and assigned_to is null),
          'answered', count(*) filter (where state = 'answered'),
          'tez', count(*) filter (where state = 'tez'), 'done', count(*) filter (where state = 'done'), 'all', count(*)
        ) from picked
      ),
      'total', (select count(*) from seen),
      'duty', (select s.started_at from public.care_shifts s where s.user_id = v_uid and s.ended_at is null),
      'on_duty', (select count(*) from private.on_duty()),
      'rows', (
        select coalesce(jsonb_agg(
                 private.conversation_card(c, 'staff') || jsonb_build_object(
                   'state', page.state, 'topic_id', page.topic_id,
                   'case', (select private.case_json(k) from public.support_cases k where k.id = page.case_id and page.state <> 'tez')
                 ) order by page.n
               ), '[]'::jsonb)
          from page join public.conversations c on c.id = page.id
      )
    )
  );
end;
$$;

-- What stands beside an open chat: the case, the ones before it, and who could take it.
create or replace function public.admin_care_chat(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_case public.support_cases%rowtype;
begin
  perform private.require_desk('support');
  if not exists (select 1 from public.conversations c where c.id = p_id and c.kind = 'support')
     or not private.may_see_chat(p_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  select * into v_case from public.support_cases k where k.conversation_id = p_id and k.closed_at is null;
  return jsonb_build_object(
    'case', case when v_case.id is not null then private.case_json(v_case) end,
    'past', (
      select coalesce(jsonb_agg(private.case_json(k) order by k.closed_at desc), '[]'::jsonb)
        from (select * from public.support_cases k where k.conversation_id = p_id and k.closed_at is not null
               order by k.closed_at desc limit 10) k
    ),
    'people', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'id', p.id, 'name', coalesce(nullif(p.full_name, ''), p.phone::text), 'me', p.id = auth.uid(),
               'on_duty', p.id in (select private.on_duty()),
               'open', (select count(*) from public.support_cases k where k.assigned_to = p.id and k.closed_at is null)
             ) order by p.id <> auth.uid(), p.id not in (select private.on_duty()), p.full_name), '[]'::jsonb)
        from public.profiles p where p.id in (select private.desk_people('support')) and p.deleted_at is null
    ),
    'answer_minutes', (private.setting('care') ->> 'answer_minutes')::integer
  );
end;
$$;

create or replace function public.admin_help()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_desk('support', 'control');
  return jsonb_build_object(
    'topics', (
      select coalesce(jsonb_agg(to_jsonb(x) order by x.sort_order, x.name), '[]'::jsonb) from (
        select t.id, t.key, t.name, t.name_ur, t.name_roman, t.icon, t.sort_order, t.is_active,
               (select count(*) from public.help_questions q where q.topic_id = t.id) as questions
          from public.care_topics t
      ) x
    ),
    'questions', (
      select coalesce(jsonb_agg(to_jsonb(x) order by x.topic_order, x.sort_order, x.question), '[]'::jsonb) from (
        select q.id, q.topic_id, q.question, q.question_ur, q.question_roman, q.answer, q.answer_ur, q.answer_roman,
               q.audiences, q.link, q.sort_order, q.is_published, q.updated_at, t.sort_order as topic_order,
               (select count(*) from public.help_votes v where v.question_id = q.id and v.helpful) as helped,
               (select count(*) from public.help_votes v where v.question_id = q.id and not v.helpful) as not_helped
          from public.help_questions q join public.care_topics t on t.id = q.topic_id
      ) x
    ),
    'replies', (
      select coalesce(jsonb_agg(to_jsonb(x) order by x.sort_order, x.title), '[]'::jsonb) from (
        select r.id, r.topic_id, r.title, r.body, r.body_ur, r.body_roman, r.sort_order, r.is_active
          from public.support_replies r
      ) x
    )
  );
end;
$$;

-- How customer care did in a period. Owners see everybody; anyone else only their own line.
create or replace function public.admin_care_team(p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_all boolean := private.is_admin();
  v_uid uuid := auth.uid();
  v_from timestamptz;
  v_to timestamptz;
  v_limit interval := make_interval(mins => (private.setting('care') ->> 'answer_minutes')::integer);
begin
  perform private.require_desk('support');
  perform private.check_period(p_from, p_to);
  v_from := private.day_start(p_from);
  v_to := private.day_start(p_to + 1);
  return (
    with k as materialized (
      select x.*, x.opened_by = 'person' and x.answered_at is not null as was_answered,
             extract(epoch from x.answered_at - x.asked_at) / 60 as first_minutes,
             x.answered_at - x.asked_at <= v_limit as in_time
        from public.support_cases x
       where x.asked_at >= v_from and x.asked_at < v_to
    ),
    rated as materialized (
      select x.* from public.support_cases x where x.rated_at >= v_from and x.rated_at < v_to and x.stars is not null
    ),
    people as (
      select p.id, coalesce(nullif(p.full_name, ''), p.phone::text) as name,
             p.id in (select private.desk_people('support')) as on_team
        from public.profiles p
       where (v_all or p.id = v_uid)
         and (p.id in (select private.desk_people('support')) or p.id in (select k.assigned_to from k) or p.id in (select k.answered_by from k))
    )
    select jsonb_build_object(
      'everybody', v_all,
      'answer_minutes', (private.setting('care') ->> 'answer_minutes')::integer,
      'people', (
        select coalesce(jsonb_agg(to_jsonb(r) order by r.on_team desc, r.chats desc, r.name), '[]'::jsonb) from (
          select e.id, e.name, e.on_team, e.id = v_uid as me,
                 (select s.started_at from public.care_shifts s where s.user_id = e.id and s.ended_at is null) as duty_since,
                 (select coalesce(round(sum(extract(epoch from least(coalesce(s.ended_at, now()), v_to) - greatest(s.started_at, v_from))) / 60), 0)
                    from public.care_shifts s
                   where s.user_id = e.id and s.started_at < v_to and coalesce(s.ended_at, now()) > v_from) as duty_minutes,
                 (select count(*) from k where k.assigned_to = e.id) as chats,
                 (select count(*) from k where k.assigned_to = e.id and k.closed_at is not null) as finished,
                 (select count(*) from public.chat_messages m
                   where m.sender_id = e.id and m.sender_side = 'staff' and m.created_at >= v_from and m.created_at < v_to) as messages,
                 (select round((percentile_cont(0.5) within group (order by k.first_minutes))::numeric)
                    from k where k.answered_by = e.id and k.was_answered) as first_minutes,
                 (select round(avg(k.in_time::integer), 4) from k where k.answered_by = e.id and k.was_answered) as in_time,
                 (select round(avg(x.stars), 2) from rated x where x.assigned_to = e.id) as stars,
                 (select count(*) from rated x where x.assigned_to = e.id) as ratings,
                 (select count(*) from public.support_cases o where o.assigned_to = e.id and o.closed_at is null) as open,
                 (select count(*) from public.support_cases o
                   where o.assigned_to = e.id and o.closed_at is null and o.waiting_since is not null) as waiting
            from people e
        ) r
      ),
      'totals', case when v_all then (
        select jsonb_build_object(
          'chats', (select count(*) from k where k.opened_by = 'person'),
          'answered', (select count(*) from k where k.was_answered),
          'first_minutes', (select round((percentile_cont(0.5) within group (order by k.first_minutes))::numeric) from k where k.was_answered),
          'in_time', (select round(avg(k.in_time::integer), 4) from k where k.was_answered),
          'stars', (select round(avg(x.stars), 2) from rated x), 'ratings', (select count(*) from rated),
          'waiting', (select count(*) from public.support_cases o where o.closed_at is null and o.waiting_since is not null),
          'late', (select count(*) from public.support_cases o where o.closed_at is null and o.waiting_since < now() - v_limit),
          'free', (select count(*) from public.support_cases o where o.closed_at is null and o.assigned_to is null),
          'on_duty', (select count(*) from private.on_duty()),
          -- Chats the assistant had, and those of them that needed nobody else.
          'tez', (select count(distinct m.conversation_id) from public.chat_messages m
                   where m.sender_side = 'assistant' and m.created_at >= v_from and m.created_at < v_to),
          'tez_alone', (select count(distinct m.conversation_id) from public.chat_messages m
                         where m.sender_side = 'assistant' and m.created_at >= v_from and m.created_at < v_to
                           and not exists (select 1 from k where k.conversation_id = m.conversation_id))
        )
      ) end,
      'topics', case when v_all then (
        select coalesce(jsonb_agg(to_jsonb(r) order by r.chats desc, r.topic_id), '[]'::jsonb) from (
          select k.topic_id, count(*) as chats, round(avg(k.stars), 2) as stars from k group by k.topic_id
        ) r
      ) else '[]'::jsonb end,
      'days', case when v_all then (
        select coalesce(jsonb_agg(jsonb_build_object('day', d.day::date, 'chats', (
                 select count(*) from k where k.opened_by = 'person' and (k.asked_at at time zone 'Asia/Karachi')::date = d.day::date
               )) order by d.day), '[]'::jsonb)
          from generate_series(p_from, p_to, interval '1 day') as d(day)
      ) else '[]'::jsonb end,
      'said', (
        select coalesce(jsonb_agg(jsonb_build_object(
                 'conversation_id', x.conversation_id, 'name', private.chat_name(x.conversation_id), 'stars', x.stars,
                 'said', x.said, 'at', x.rated_at, 'who', private.person_ref(x.assigned_to)
               ) order by x.rated_at desc), '[]'::jsonb)
          from (
            select * from rated r where v_all or r.assigned_to = v_uid
             order by r.rated_at desc limit 20
          ) x
      )
    )
  );
end;
$$;

-- Every case of a period, for the owner's file.
create or replace function public.admin_care_cases(p_from date, p_to date, p_limit integer default 200, p_offset integer default 0)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_user();
  if not private.is_admin() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  perform private.check_period(p_from, p_to);
  return (
    with k as (
      select x.* from public.support_cases x
       where x.asked_at >= private.day_start(p_from) and x.asked_at < private.day_start(p_to + 1)
    )
    select jsonb_build_object(
      'total', (select count(*) from k),
      'rows', (
        select coalesce(jsonb_agg(to_jsonb(r) order by r.asked_at desc, r.id), '[]'::jsonb) from (
          select k.id, k.asked_at, private.chat_name(k.conversation_id) as name,
                 coalesce(s.phone::text, g.phone::text, p.phone::text) as phone, t.name as topic, k.priority,
                 private.actor_name(k.assigned_to) as who,
                 round((extract(epoch from k.answered_at - k.asked_at) / 60)::numeric) as first_minutes,
                 k.closed_at, k.stars, k.said, k.opened_by
            from k
            join public.conversations c on c.id = k.conversation_id
            left join public.shops s on s.id = c.shop_id
            left join public.organizations g on g.id = c.org_id
            left join public.profiles p on p.id = c.user_id
            left join public.care_topics t on t.id = k.topic_id
           order by k.asked_at desc, k.id
           limit least(greatest(coalesce(p_limit, 200), 1), 500) offset greatest(coalesce(p_offset, 0), 0)
        ) r
      )
    )
  );
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 12. Every minute
-- ---------------------------------------------------------------------------------------------
create or replace function private.watch_chats()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rule jsonb := private.setting('care');
  v_minutes integer := (v_rule ->> 'answer_minutes')::integer;
  v_hour integer := extract(hour from now() at time zone 'Asia/Karachi');
  v_row record;
  v_name text;
  v_count integer := 0;
begin
  -- Nobody answers chats for twelve hours in a row: they forgot to say they went home.
  for v_row in select s.user_id, s.started_at from public.care_shifts s where s.ended_at is null and s.started_at < now() - interval '12 hours' loop
    perform private.end_duty(v_row.user_id, v_row.started_at + interval '12 hours', true);
    v_count := v_count + 1;
  end loop;

  v_count := v_count + private.share_chats();

  -- At night, with nobody on duty, no phone rings: the reminder waits for the morning.
  if v_hour between 8 and 22 or exists (select 1 from private.on_duty()) then
    for v_row in
      select k.id, k.conversation_id, k.waiting_since, k.reminded_at,
             floor(extract(epoch from now() - k.waiting_since) / 60)::integer as minutes
        from public.support_cases k
       where k.closed_at is null and k.waiting_since < now() - make_interval(mins => v_minutes)
         and (k.reminded_at is null or (k.escalated_at is null and k.waiting_since < now() - make_interval(mins => v_minutes * 3)))
       order by k.waiting_since limit 200
         for update skip locked
    loop
      v_name := coalesce(private.chat_name(v_row.conversation_id), 'Customer');
      if v_row.reminded_at is null then
        perform private.notify(
          u.id, 'support', v_name || ' is waiting for an answer', format('%s minutes', v_row.minutes),
          jsonb_build_object('event', 'support.late', 'conversation_id', v_row.conversation_id, 'name', v_name, 'minutes', v_row.minutes),
          '/admin/support/' || v_row.conversation_id
        ) from private.care_people(v_row.conversation_id) as u(id);
        update public.support_cases set reminded_at = now() where id = v_row.id;
      else
        perform private.notify(
          ur.user_id, 'support', v_name || ' is still waiting', format('%s minutes without an answer', v_row.minutes),
          jsonb_build_object('event', 'support.very_late', 'conversation_id', v_row.conversation_id, 'name', v_name, 'minutes', v_row.minutes),
          '/admin/support/' || v_row.conversation_id
        ) from public.user_roles ur where ur.role = 'admin' and ur.revoked_at is null;
        update public.support_cases set escalated_at = now() where id = v_row.id;
      end if;
      v_count := v_count + 1;
    end loop;
  end if;

  -- Answered, and not a word since: the chat closes, and the assistant is back for the next question.
  if v_rule ->> 'finish_hours' is not null then
    for v_row in
      select k.conversation_id from public.support_cases k
        join public.conversations c on c.id = k.conversation_id
       where k.closed_at is null and k.waiting_since is null
         and c.last_message_at < now() - make_interval(hours => (v_rule ->> 'finish_hours')::integer)
       limit 200
    loop
      perform private.finish_chat(v_row.conversation_id, null);
      v_count := v_count + 1;
    end loop;
  end if;
  return v_count;
end;
$$;
select cron.schedule('tezdukan-care', '* * * * *', 'select private.watch_chats()');

-- ---------------------------------------------------------------------------------------------
-- 13. Files and permissions
-- ---------------------------------------------------------------------------------------------
do $$
declare
  v_def text := pg_get_functiondef('public.admin_file_taken(text, integer, uuid)'::regprocedure);
  v_edit record;
begin
  for v_edit in
    select * from (values
      ('    when p_what = ''scores'' then',
       '    when p_what in (''chats'', ''helpers'') and private.is_admin() then null;
    when p_what in (''chats'', ''helpers'') then raise exception ''not_allowed'' using errcode = ''42501'';
    when p_what = ''scores'' then'),
      ('    when p_what in (''orders'', ''scores'', ''risky'') then ''orders''',
       '    when p_what in (''chats'', ''helpers'') then ''support''
    when p_what in (''orders'', ''scores'', ''risky'') then ''orders''')
    ) as e(old, new)
  loop
    if (length(v_def) - length(replace(v_def, v_edit.old, ''))) / length(v_edit.old) <> 1 then
      raise exception 'Expected text not found once in admin_file_taken: %', v_edit.old;
    end if;
    v_def := replace(v_def, v_edit.old, v_edit.new);
  end loop;
  execute v_def;
end;
$$;

do $$
declare
  v_fn text;
begin
  foreach v_fn in array array[
    'public.admin_duty(boolean)', 'public.admin_care_chats(text, text, uuid, uuid, integer, integer)',
    'public.admin_care_chat(uuid)', 'public.admin_help()', 'public.admin_care_team(date, date)',
    'public.admin_care_cases(date, date, integer, integer)', 'public.rate_support(uuid, integer, text)',
    'public.rate_help(uuid, boolean)',
    -- Policies ask these two.
    'private.sees_all_chats()', 'private.chats_of_others()'
  ] loop
    execute format('revoke all on function %s from public, anon', v_fn);
    execute format('grant execute on function %s to authenticated, service_role', v_fn);
  end loop;
  foreach v_fn in array array[
    'private.may_see_chat(uuid)', 'private.on_duty()', 'private.care_people(uuid)', 'private.next_helper(uuid)',
    'private.chat_name(uuid)', 'private.chat_guests(uuid)', 'private.topic_of(text)', 'private.tg_case_facts()',
    'private.tg_case_given()', 'private.tg_support_case()', 'private.share_chats()',
    'private.end_duty(uuid, timestamptz, boolean)', 'private.tg_care_leaver()', 'private.finish_chat(uuid, uuid)',
    'private.last_finished(uuid)', 'private.problem_case(uuid, uuid, text)', 'private.care_entity(text)',
    'private.check_case(jsonb, jsonb)', 'private.case_json(public.support_cases)', 'private.watch_chats()',
    'public.note_support_topic(uuid, uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', v_fn);
  end loop;
  grant execute on function public.note_support_topic(uuid, uuid) to service_role;
  -- A check of help_questions calls it.
  grant execute on function private.valid_link(text) to authenticated, service_role;
end;
$$;
