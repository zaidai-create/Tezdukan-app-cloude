-- Every door of the control panel at once, so that a new function or table without a lock is
-- noticed the day it is written: each public.admin_* function is called, and each table is read,
-- by a shopper and by team members whose panel is shut.
begin;
\ir helpers/setup.psql
select plan(9);

select tests.make_admin('owner');
select tests.create_user('helper', '+923331114455', 'Helper');
select tests.create_user('buyer');
select tests.create_user('stranger');
insert into public.user_roles (user_id, role, desks) values (tests.id('helper'), 'support', private.all_desks());
select tests.make_shop('mart', 'buyer');

create table tests.calls (who text, fn text, state text, said text);
create table tests.seen (who text, tab text, row_text text);
grant all on tests.calls, tests.seen to authenticated;

-- The function is called with no value for anything: whoever may not use it must be sent away, or be
-- told that something is missing, but never get an answer.
create function tests.call_all(p_who text) returns void language plpgsql as $$
declare f record; v_args text; v_said text;
begin
  for f in select p.proname, p.proargtypes from pg_catalog.pg_proc p
            where p.pronamespace = 'public'::regnamespace and (p.proname like 'admin\_%' or p.prosrc ~ 'private\.require_(desk|fresh|crm)')
              and has_function_privilege('authenticated', p.oid, 'execute')
  loop
    select string_agg('null::' || format_type(t, null), ', ' order by o) into v_args
      from unnest(f.proargtypes::oid[]) with ordinality x(t, o);
    begin
      execute format('select string_agg(x::text, '';'') from (select * from public.%I(%s) limit 5) x', f.proname, coalesce(v_args, '')) into v_said;
      insert into tests.calls values (p_who, f.proname, 'answered', v_said);
    exception when others then
      insert into tests.calls values (p_who, f.proname, sqlstate, sqlerrm);
    end;
  end loop;
end $$;

create function tests.read_all(p_who text) returns void language plpgsql as $$
declare t record;
begin
  for t in select c.relname from pg_catalog.pg_class c
            where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm')
              and has_table_privilege('authenticated', c.oid, 'select')
  loop
    begin
      execute format('insert into tests.seen select %L, %L, x::text from public.%I x', p_who, t.relname, t.relname);
    exception when insufficient_privilege then null;
    end;
  end loop;
end $$;
grant execute on all functions in schema tests to authenticated;

select tests.authenticate_as('buyer');
select tests.call_all('buyer');
select tests.authenticate_as('stranger');
select tests.read_all('stranger');
select tests.authenticate_as('owner', false);
select tests.call_all('owner');
select tests.read_all('owner');
select tests.authenticate_as('helper', false);
select tests.call_all('helper');
select tests.read_all('helper');
select tests.clear_authentication();
reset role;

select cmp_ok((select count(distinct fn) from tests.calls), '>', 100::bigint, 'the functions of the panel were called');
select is_empty($$ select fn, said from tests.calls where who = 'buyer' and state = 'answered'
    and fn not in ('admin_lock', 'admin_lock_now', 'admin_touch', 'admin_badges') $$, 'none answers a shopper');
select is_empty($$ select who, fn, said from tests.calls where who <> 'buyer' and state = 'answered'
    and fn not in ('admin_lock', 'admin_lock_now', 'admin_touch', 'admin_badges', 'admin_unlock', 'admin_password', 'admin_set_pin') $$,
  'nor the team while its panel is shut');
select is_empty($$ select who, fn, said from tests.calls where fn = 'admin_badges' and said ~ '[1-9]' $$, 'the counts in the menu are all nought');
select is_empty($$ select who, fn, said from tests.calls where state = 'answered' and fn in ('admin_unlock', 'admin_password', 'admin_set_pin') and said not like '%false%' $$,
  'and no empty password or PIN opens it');
select is_empty($$ select who, fn, state, said from tests.calls where state <> 'answered' and state not in ('42501', '22023', 'P0002', '55000') $$,
  'the others say no in words we chose, not with an error of the database');

select cmp_ok((select count(*) from tests.seen where who = 'stranger'), '>', 0::bigint, 'the tables were read');
-- What a shut panel shows beyond what any stranger sees may only be about the person themself.
select is_empty(format($$ select tab, left(row_text, 80) from tests.seen s where who = 'owner' and row_text not like %L
    and not exists (select 1 from tests.seen o where o.who = 'stranger' and o.tab = s.tab and o.row_text = s.row_text) $$, '%' || tests.id('owner') || '%'),
  'with the panel shut an owner sees no row about anybody else');
select is_empty(format($$ select tab, left(row_text, 80) from tests.seen s where who = 'helper' and row_text not like %L
    and not exists (select 1 from tests.seen o where o.who = 'stranger' and o.tab = s.tab and o.row_text = s.row_text) $$, '%' || tests.id('helper') || '%'),
  'nor does an employee');

select * from finish();
rollback;
