-- The control panel, part 5: files for Excel on record, and the support desk's own list.

-- ---------------------------------------------------------------------------------------------
-- 1. Files
-- Lists taken out of the panel as a file (customers with their numbers, orders, money) are on
-- record: who took which one, when, and how many rows. The same function decides who may take
-- it, so a desk that looks at people one page at a time cannot carry all of them away.
-- ---------------------------------------------------------------------------------------------
create or replace function public.admin_file_taken(p_what text, p_rows integer, p_shop_id uuid default null)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_desk text;
begin
  case
    when p_what in ('shops', 'orgs') then perform private.require_desk('people', 'money');
    when p_what = 'people' then perform private.require_desk('people');
    when p_what = 'orders' then perform private.require_desk('orders', 'money');
    when p_what = 'products' then perform private.require_desk('catalog');
    when p_what in ('money', 'dues') then perform private.require_desk('money');
    when p_what in ('dukans', 'areas', 'categories', 'best', 'days') then perform private.require_desk('money', 'growth', 'people');
    else raise exception 'invalid_input' using errcode = '22023', detail = 'what';
  end case;
  if p_rows is null or p_rows < 0 then
    raise exception 'invalid_input' using errcode = '22023', detail = 'rows';
  end if;
  v_desk := case
    when p_what in ('shops', 'orgs', 'people') then 'people'
    when p_what = 'orders' then 'orders'
    when p_what = 'products' then 'catalog'
    else 'money'
  end;
  perform private.audit(
    'file.taken', 'file', null, null, p_shop_id, null, jsonb_build_object('file', p_what, 'rows', p_rows),
    jsonb_build_object('desk', v_desk)
  );
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 2. The support desk
-- ---------------------------------------------------------------------------------------------

-- Every support chat, by who has to do something: `waiting` for the team, `answered` by it, `tez`
-- (the assistant answers) and `done`. Those waiting longest come first.
create or replace function public.admin_chats(
  p_query text default null,
  p_view text default 'waiting',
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
  v_view text := coalesce(p_view, 'waiting');
begin
  perform private.require_desk('support');
  return (
    with base as (
      select c.id, c.last_message_at,
             case
               when c.status = 'closed' then 'done'
               when c.support_mode = 'assistant' then 'tez'
               when c.last_sender_side = 'staff' then 'answered'
               else 'waiting'
             end as state
        from public.conversations c
        left join public.shops s on s.id = c.shop_id
        left join public.organizations g on g.id = c.org_id
        left join public.profiles p on p.id = c.user_id
       where c.kind = 'support' and c.last_message_at is not null
         and (v_like is null
              or coalesce(s.name, g.name, p.full_name) ilike v_like
              or c.last_message_preview ilike v_like
              or (v_digits is not null
                  and coalesce(s.phone::text, g.phone::text, p.phone::text) like '%' || v_digits || '%'))
    ),
    seen as (
      select * from base b where v_view = 'all' or b.state = v_view
    ),
    page as (
      select seen.*, row_number() over (
               order by case when v_view = 'waiting' then last_message_at end, last_message_at desc, id
             ) as n
        from seen
       order by n limit least(greatest(coalesce(p_limit, 40), 1), 500) offset greatest(coalesce(p_offset, 0), 0)
    )
    select jsonb_build_object(
      'counts', (
        select jsonb_build_object(
          'waiting', count(*) filter (where state = 'waiting'), 'answered', count(*) filter (where state = 'answered'),
          'tez', count(*) filter (where state = 'tez'), 'done', count(*) filter (where state = 'done'), 'all', count(*)
        ) from base
      ),
      'total', (select count(*) from seen),
      'rows', (
        select coalesce(jsonb_agg(
                 private.conversation_card(c, 'staff') || jsonb_build_object('state', page.state) order by page.n
               ), '[]'::jsonb)
          from page join public.conversations c on c.id = page.id
      )
    )
  );
end;
$$;

-- The team has finished with a chat: it leaves the list and goes back to the assistant, so the
-- person's next question is answered at once. Writing in it opens it again (send_chat_message).
create or replace function public.admin_finish_chat(p_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_chat public.conversations%rowtype;
begin
  perform private.require_desk('support');
  select * into v_chat from public.conversations where id = p_id and kind = 'support' for update;
  if v_chat.id is null then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if v_chat.status = 'closed' and v_chat.support_mode = 'assistant' then
    return;
  end if;
  update public.conversations
     set status = 'closed', support_mode = 'assistant', team_requested_at = null
   where id = v_chat.id;
  perform private.audit(
    'chat.finished', 'chat', v_chat.id, v_chat.org_id, v_chat.shop_id, null, null,
    jsonb_build_object('desk', 'support', 'name', coalesce(
      (select s.name from public.shops s where s.id = v_chat.shop_id),
      (select g.name from public.organizations g where g.id = v_chat.org_id),
      (select coalesce(nullif(p.full_name, ''), p.phone::text) from public.profiles p where p.id = v_chat.user_id)
    ))
  );
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 3. A new password for someone who forgot theirs
-- The app sends them to the TezDukan team while codes cannot be texted. The server sets the
-- password (Supabase Auth); this decides who may, keeps the record and tells the person.
-- ---------------------------------------------------------------------------------------------
create or replace function public.admin_new_password(p_user_id uuid, p_done boolean default false)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_person public.profiles%rowtype;
begin
  perform private.require_desk('people');
  select * into v_person from public.profiles where id = p_user_id and deleted_at is null;
  if v_person.id is null then
    raise exception 'person_not_found' using errcode = 'P0002';
  end if;
  -- Otherwise one desk could sign in as an owner and take the whole panel.
  if exists (select 1 from public.user_roles ur where ur.user_id = v_person.id and ur.revoked_at is null) then
    raise exception 'on_the_team' using errcode = '55000';
  end if;
  if not coalesce(p_done, false) then
    return;
  end if;
  perform private.audit(
    'person.password', 'person', v_person.id, null, null, null, null,
    jsonb_build_object('desk', 'people', 'name', coalesce(nullif(v_person.full_name, ''), v_person.phone::text))
  );
  perform private.notify(
    v_person.id, 'system', 'You have a new password', 'The TezDukan team set it for you. If you did not ask for it, tell us at once.',
    jsonb_build_object('event', 'account.password'), '/account'
  );
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 4. The numbers beside the menu
-- ---------------------------------------------------------------------------------------------
-- The one beside Support: chats that wait for a person. Those the assistant is answering were
-- counted too, so the number never went away.
create or replace function public.admin_badges()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_user();
  return jsonb_build_object(
    'approvals', case when private.has_desk('people') then
      (select count(*) from public.shops s where s.status = 'pending')
      + (select count(*) from public.organizations g where g.status = 'pending') else 0 end,
    'orders', case when private.has_desk('orders') then
      (select count(*) from public.customer_orders o
        where o.deleted_at is null and o.status = 'placed' and o.created_at < now() - interval '20 minutes')
      + (select count(*) from public.orders o
        where o.deleted_at is null and o.status = 'new' and o.created_at < now() - interval '2 hours') else 0 end,
    'support', case when private.has_desk('support') then
      (select count(*) from public.conversations c
        where c.kind = 'support' and c.support_mode = 'team' and c.status = 'open' and c.last_message_at is not null
          and c.last_sender_side is distinct from 'staff') else 0 end,
    'customers', case when private.has_desk('people') then
      (select count(*) from public.data_deletion_requests r where r.status in ('requested', 'in_review')) else 0 end
  );
end;
$$;

do $$
declare
  v_fn text;
begin
  foreach v_fn in array array[
    'public.admin_file_taken(text, integer, uuid)', 'public.admin_chats(text, text, integer, integer)',
    'public.admin_finish_chat(uuid)', 'public.admin_new_password(uuid, boolean)', 'public.admin_badges()'
  ] loop
    execute format('revoke all on function %s from public, anon', v_fn);
    execute format('grant execute on function %s to authenticated, service_role', v_fn);
  end loop;
end;
$$;
