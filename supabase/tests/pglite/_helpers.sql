-- ============================================================================
-- _helpers.sql — ตัวช่วยสำหรับ smoke tests (ไม่ใช่ smoke file; run.mjs โหลดก่อนรัน smoke ทุกชุด)
-- โหลดหลัง migrations เท่านั้น (ใช้ auth.* stub และ private.*)
-- ทั้งหมดอยู่ในสคีมา test และใช้ได้เฉพาะในฐานข้อมูลทดสอบ (PGlite) ห้ามนำไป production
--
--   test.login_as(username, elevated default true) -> uuid (session id)
--       สร้าง auth.sessions (+ private.auth_sessions_2fa ถ้า elevated) ผูกกับผู้ใช้
--       ตั้ง request.jwt.claims แล้ว set role authenticated (ถ้ายังไม่มี auth user จะสร้างและ link ให้)
--   test.logout()            กลับเป็นเจ้าของ (postgres) และล้าง claims
--   test.as_owner()          reset role (คงค่า claims)
--   test.as_authenticated()  set role authenticated (คงค่า claims)
--   test.as_anon()          set role anon (ล้าง claims)
--   test.session_id() -> uuid      session id ใน claims ปัจจุบัน
--   test.expect_fail(sql, sqlstate default null, detail default null) -> text (message)
--       รัน sql ในบทบาทปัจจุบัน ต้องล้มเหลวและตรง sqlstate/detail ที่ระบุ (null = ไม่ตรวจ)
--       ถ้าสำเร็จหรือไม่ตรง จะ RAISE
--   test.link_legacy_users() -> int    จำลอง import ผู้ใช้เดิมเข้า auth.users (ก่อน contract)
--   test.put(k, v) / test.get(k)  เก็บค่าข้ามบล็อกทดสอบ (security definer ให้ authenticated อ่าน/เขียนได้)
-- ============================================================================

create schema if not exists test;
grant usage on schema test to public;

create table if not exists test.state (
  k text primary key,
  v text
);
revoke all on table test.state from public;

create or replace function test.put(p_k text, p_v text)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into test.state (k, v) values (p_k, p_v)
  on conflict (k) do update set v = excluded.v;
$$;

create or replace function test.get(p_k text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select v from test.state where k = p_k;
$$;

create or replace function test.as_owner()
returns void
language plpgsql
as $$
begin
  execute 'reset role';
end;
$$;

create or replace function test.as_authenticated()
returns void
language plpgsql
as $$
begin
  execute 'set role authenticated';
end;
$$;

create or replace function test.logout()
returns void
language plpgsql
as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', '', false);
end;
$$;

create or replace function test.as_anon()
returns void
language plpgsql
as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', '', false);
  execute 'set role anon';
end;
$$;

create or replace function test.session_id()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('request.jwt.claims', true), '')::json ->> 'session_id';
$$;

create or replace function test.login_as(p_username text, p_elevated boolean default true)
returns uuid
language plpgsql
as $$
declare
  v_uid integer;
  v_au uuid;
  v_sid uuid;
begin
  execute 'reset role';

  select u.id, u.auth_user_id into v_uid, v_au
  from public.users u
  where u.username = p_username;

  if v_uid is null then
    raise exception 'test.login_as: ไม่พบผู้ใช้ %', p_username;
  end if;

  if v_au is null then
    insert into auth.users (email, raw_app_meta_data)
    values (p_username || '@test.local', jsonb_build_object('legacy_user_id', v_uid))
    returning id into v_au;
  end if;

  insert into auth.sessions (user_id) values (v_au) returning id into v_sid;

  if p_elevated then
    insert into private.auth_sessions_2fa (session_id, auth_user_id, method)
    values (v_sid, v_au, 'login_otp');
  end if;

  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', v_au, 'session_id', v_sid, 'role', 'authenticated')::text,
    false
  );
  execute 'set role authenticated';
  return v_sid;
end;
$$;

create or replace function test.expect_fail(
  p_sql text,
  p_sqlstate text default null,
  p_detail text default null
)
returns text
language plpgsql
as $$
declare
  v_state text;
  v_detail text;
  v_msg text;
begin
  begin
    execute p_sql;
  exception when others then
    get stacked diagnostics
      v_state = returned_sqlstate,
      v_detail = pg_exception_detail,
      v_msg = message_text;
    if (p_sqlstate is not null and v_state is distinct from p_sqlstate)
       or (p_detail is not null and v_detail is distinct from p_detail) then
      raise exception 'expect_fail: ได้ % / % (%) แต่คาดว่า % / % — sql: %',
        v_state, v_detail, v_msg, p_sqlstate, p_detail, left(p_sql, 160);
    end if;
    return v_msg;
  end;
  raise exception 'expect_fail: คำสั่งสำเร็จแต่คาดว่าจะล้มเหลว — sql: %', left(p_sql, 160);
end;
$$;

-- จำลองการ import ผู้ใช้เดิมทั้งหมดเข้า Supabase Auth (ใช้ก่อน contract เท่านั้น)
create or replace function test.link_legacy_users()
returns integer
language plpgsql
as $$
declare
  r record;
  v_n integer := 0;
begin
  for r in select u.id, u.username from public.users u where u.auth_user_id is null order by u.id loop
    insert into auth.users (email, raw_app_meta_data)
    values (r.username || '.legacy@test.local', jsonb_build_object('legacy_user_id', r.id));
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

grant execute on all functions in schema test to public;
