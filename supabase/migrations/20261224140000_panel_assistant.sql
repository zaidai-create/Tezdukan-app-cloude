-- Control panel, part 18: Tez, the assistant, inside the panel.
--
-- Tez reads with the person's own desks and can only write a change down, with what it would do.
-- The person sees "before and after" on a card and their tap on Confirm makes it. There is no
-- function an assistant could call that changes something by itself.

-- ---------------------------------------------------------------------------------------------
-- 1. A switch for the owners: may Tez read the panel at all?
-- ---------------------------------------------------------------------------------------------
do $$
declare
  v_def text;
  v_find text;
begin
  v_def := pg_get_functiondef('private.team_defaults()'::regprocedure);
  v_find := $q$'hours_from', '08:00', 'hours_to', '23:00'$q$;
  if (length(v_def) - length(replace(v_def, v_find, ''))) <> length(v_find) then
    raise exception 'team_defaults: hours not found once';
  end if;
  execute replace(v_def, v_find, v_find || $q$, 'assistant', true$q$);

  v_def := pg_get_functiondef('private.team_setting_spec(text)'::regprocedure);
  v_find := $q$"hours_to": {"type": "time", "required": true}$q$;
  if (length(v_def) - length(replace(v_def, v_find, ''))) <> length(v_find) then
    raise exception 'team_setting_spec: hours not found once';
  end if;
  execute replace(v_def, v_find, v_find || $q$,
      "assistant": {"type": "bool", "required": true}$q$);

  -- One dukan's own commission is money as much as the usual one: the PIN once more.
  v_def := pg_get_functiondef('private.save_entity(text, uuid, jsonb)'::regprocedure);
  v_find := $q$coalesce(v_def -> 'also', '[]'::jsonb))));$q$;
  if (length(v_def) - length(replace(v_def, v_find, ''))) <> length(v_find) then
    raise exception 'save_entity: desk not found once';
  end if;
  execute replace(v_def, v_find, v_find || $q$
  if p_entity = 'terms' and p_patch ? 'commission_bps' then
    perform private.require_fresh();
  end if;$q$);
end;
$$;

-- Asked once for every message to Tez: is the panel open, is Tez allowed, and not too many. It
-- also says which people the message names, so that their names can be taken out before the
-- message goes to the AI company. Nothing of the message is kept.
create or replace function public.admin_assistant(p_text text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_text text := lower(left(coalesce(p_text, ''), 4000));
  v_named jsonb;
begin
  perform private.require_user();
  if cardinality(private.my_desks()) = 0 then
    perform private.refuse();
  end if;
  if not (private.setting('security') ->> 'assistant')::boolean then
    raise exception 'assistant_off' using errcode = '42501';
  end if;
  if not public.check_rate_limit('panel-assistant', 80, 600) then
    raise exception 'rate_limited' using errcode = '54000';
  end if;
  if private.may_look_up() and v_text ~ '\S' then
    select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'name', n.name)), '[]'::jsonb) into v_named
      from (
        select p.id, btrim(p.full_name) as name
          from public.profiles p
         where char_length(btrim(p.full_name)) >= 5 and btrim(p.full_name) ~ '\s'
           and p.deleted_at is null and strpos(v_text, lower(btrim(p.full_name))) > 0
         order by char_length(p.full_name) desc, p.last_seen_at desc nulls last
         limit 20
      ) n;
  end if;
  return jsonb_build_object('on', true, 'named', coalesce(v_named, '[]'::jsonb));
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- 2. Writing a change down, for now or for later
-- ---------------------------------------------------------------------------------------------
-- Only admin_prepare() sets this, around a rehearsal that is always rolled back.
create or replace function private.require_fresh()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if coalesce(current_setting('tezdukan.trying', true), '') = 'on' then
    return;
  end if;
  if not private.pin_fresh() then
    raise exception 'pin_needed' using errcode = '42501';
  end if;
end;
$$;

create or replace function public.admin_prepare(
  p_kind text,
  p_target jsonb,
  p_patch jsonb,
  p_at timestamptz default null,
  p_transcript text default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_target jsonb := coalesce(p_target, '{}'::jsonb);
  v_preview jsonb;
  v_id uuid;
begin
  perform private.require_user();
  if cardinality(private.my_desks()) = 0 then
    perform private.refuse();
  end if;
  if not (private.setting('security') ->> 'assistant')::boolean then
    raise exception 'assistant_off' using errcode = '42501';
  end if;
  -- Who is on the team and how the panel locks is never up to an assistant, not even as an idea.
  if p_kind = 'team' or (p_kind = 'setting' and v_target ->> 'key' = 'security') then
    raise exception 'not_by_assistant' using errcode = '42501';
  end if;
  if p_at is not null then
    if p_kind not in ('setting', 'entity', 'broadcast', 'flag') then
      raise exception 'only_now' using errcode = '22023';
    end if;
    if p_at < now() + interval '1 minute' or p_at > now() + interval '1 year' then
      raise exception 'invalid_input' using errcode = '22023', detail = 'run_at';
    end if;
  end if;
  -- What needs the PIN is only tried out here, so the card can come first; Confirm asks for it.
  perform set_config('tezdukan.trying', 'on', true);
  v_preview := private.rehearse(p_kind, v_target, p_patch);
  perform set_config('tezdukan.trying', '', true);
  if v_preview is null then
    raise exception 'nothing_to_change' using errcode = '22023';
  end if;
  insert into public.ai_actions (user_id, role, transcript, tool, args, result, status)
  values (
    auth.uid(), 'admin', left(p_transcript, 1000), 'admin.' || p_kind,
    jsonb_strip_nulls(jsonb_build_object('at', p_at))
      || jsonb_build_object('kind', p_kind, 'target', v_target, 'patch', p_patch),
    v_preview, 'proposed'
  )
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'kind', p_kind, 'preview', v_preview, 'at', p_at);
end;
$$;

create or replace function public.admin_propose(p_kind text, p_target jsonb, p_patch jsonb, p_transcript text default null)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select public.admin_prepare(p_kind, p_target, p_patch, null, p_transcript)
$$;

-- As before, and: a change for later goes into the plan, and the answer says what it was about.
create or replace function public.admin_confirm(p_id uuid, p_yes boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := private.require_user();
  v_action public.ai_actions%rowtype;
  v_about jsonb;
  v_log uuid;
begin
  select * into v_action from public.ai_actions
   where id = p_id and user_id = v_uid and tool like 'admin.%' for update;
  if v_action.id is null then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if v_action.status <> 'proposed' then
    raise exception 'already_decided' using errcode = '55000';
  end if;
  v_about := jsonb_build_object('id', p_id, 'kind', v_action.args -> 'kind', 'target', v_action.args -> 'target');
  if not coalesce(p_yes, false) then
    update public.ai_actions set status = 'cancelled' where id = p_id;
    return v_about || jsonb_build_object('status', 'cancelled');
  end if;
  -- An old card may no longer say what is true.
  if v_action.created_at < now() - interval '1 hour' then
    raise exception 'too_old' using errcode = '55000';
  end if;
  if v_action.args ->> 'at' is not null then
    perform public.admin_schedule(
      v_action.args ->> 'kind', v_action.args -> 'target', v_action.args -> 'patch', (v_action.args ->> 'at')::timestamptz
    );
  else
    perform set_config('tezdukan.audit_meta', jsonb_build_object('ai_action', p_id)::text, true);
    perform private.run_change(v_action.args ->> 'kind', v_action.args -> 'target', v_action.args -> 'patch');
    perform set_config('tezdukan.audit_meta', '', true);
    select l.id into v_log from public.audit_logs l
     where l.metadata ->> 'ai_action' = p_id::text and l.metadata ? 'undo' limit 1;
  end if;
  update public.ai_actions set status = 'executed', confirmed_at = now(), executed_at = now() where id = p_id;
  return v_about || jsonb_build_object(
    'status', case when v_action.args ->> 'at' is null then 'executed' else 'planned' end, 'undo', v_log
  );
end;
$$;

revoke all on function public.admin_assistant(text), public.admin_prepare(text, jsonb, jsonb, timestamptz, text) from public, anon;
grant execute on function public.admin_assistant(text), public.admin_prepare(text, jsonb, jsonb, timestamptz, text) to authenticated, service_role;
