-- stage: pre
-- ============================================================================
-- smoke_20_auth_foundation.sql
-- ทดสอบ supabase/migrations/20261017000200_auth_foundation.sql (WP-1)
--   app.current_user_id / session 2FA / suspended / require_* matrix,
--   on_auth_user_created (legacy link, signup, invalid/duplicate username),
--   svc_resolve_login_identifier (exact match), svc_session_user,
--   svc_rate_limit_hit/cleanup, trusted devices (issue/verify/expire/revoke),
--   step-up grants (single use, 10 min, purpose check)
-- Fixtures: t20_ prefix. ทดสอบก่อน cutover (stage pre).
-- ============================================================================

set client_min_messages = notice;

insert into public.users (username, level, first_name) values
  ('t20_buyer',  'user',  'Buyer'),
  ('t20_user2',  'user',  'Second'),
  ('t20_staff',  'staff', 'Staff'),
  ('t20_admin',  'admin', 'Admin');

-- ---------------------------------------------------------------------------
-- TEST1: เซสชันที่ไม่ผ่าน 2FA ถือเป็น anon: current_user_id = null, get_my_profile = 28000
-- ---------------------------------------------------------------------------
do $t$
begin
  perform test.login_as('t20_buyer', false);
  if app.current_user_id() is not null then
    raise exception 'TEST1 FAILED: current_user_id ไม่เป็น null สำหรับเซสชันที่ไม่ผ่าน 2FA';
  end if;
  perform test.expect_fail('select public.get_my_profile()', '28000', 'NOT_AUTHENTICATED');
  perform test.logout();
  raise notice 'TEST1 PASSED: เซสชันไม่ผ่าน 2FA = anon (current_user_id null, get_my_profile 28000)';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST2: เซสชันผ่าน 2FA: current_user_id = id ของผู้ใช้ และ get_my_profile ใช้ได้
-- ---------------------------------------------------------------------------
do $t$
declare
  v_id integer := (select id from public.users where username = 't20_buyer');
  v_profile jsonb;
begin
  perform test.login_as('t20_buyer', true);
  if app.current_user_id() is distinct from v_id then
    raise exception 'TEST2 FAILED: current_user_id % (คาดว่า %)', app.current_user_id(), v_id;
  end if;
  v_profile := public.get_my_profile();
  if v_profile ->> 'username' <> 't20_buyer' then
    raise exception 'TEST2 FAILED: get_my_profile username %', v_profile ->> 'username';
  end if;
  perform test.logout();
  raise notice 'TEST2 PASSED: เซสชันผ่าน 2FA -> current_user_id และ get_my_profile ถูกต้อง';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST3: ลบ auth.sessions ทำให้สิทธิ์หมดทันที (ไม่ต้องรอ JWT หมดอายุ)
-- ---------------------------------------------------------------------------
do $t$
declare
  v_sid uuid;
begin
  v_sid := test.login_as('t20_user2', true);
  if app.current_user_id() is null then
    raise exception 'TEST3 FAILED: ก่อนลบเซสชัน current_user_id เป็น null';
  end if;
  perform test.as_owner();
  delete from auth.sessions where id = v_sid;
  perform test.as_authenticated();
  if app.current_user_id() is not null then
    raise exception 'TEST3 FAILED: หลังลบ auth.sessions ยังได้ current_user_id';
  end if;
  perform test.logout();
  raise notice 'TEST3 PASSED: ลบ auth.sessions แล้วสิทธิ์หมดทันที';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST4: ผู้ใช้ถูกระงับ (status = suspended) => current_user_id = null
-- ---------------------------------------------------------------------------
do $t$
declare
  v_id integer := (select id from public.users where username = 't20_user2');
begin
  perform test.login_as('t20_user2', true);
  perform test.as_owner();
  update public.users set status = 'suspended' where id = v_id;
  perform test.as_authenticated();
  if app.current_user_id() is not null then
    raise exception 'TEST4 FAILED: ผู้ใช้ถูกระงับยังได้ current_user_id';
  end if;
  perform test.as_owner();
  update public.users set status = 'active' where id = v_id;
  perform test.logout();
  raise notice 'TEST4 PASSED: ผู้ใช้ถูกระงับ => current_user_id null';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST5: เมทริกซ์ require_staff / require_admin (user / staff / admin)
-- ---------------------------------------------------------------------------
do $t$
begin
  perform test.login_as('t20_buyer', true);
  perform test.expect_fail('select app.require_staff()', '42501', 'FORBIDDEN');
  perform test.expect_fail('select app.require_admin()', '42501', 'FORBIDDEN');

  perform test.login_as('t20_staff', true);
  if app.require_staff() <> 't20_staff' then
    raise exception 'TEST5 FAILED: require_staff ไม่คืน username ของ staff';
  end if;
  perform test.expect_fail('select app.require_admin()', '42501', 'FORBIDDEN');

  perform test.login_as('t20_admin', true);
  if app.require_staff() <> 't20_admin' or app.require_admin() <> 't20_admin' then
    raise exception 'TEST5 FAILED: admin ต้องผ่าน require_staff และ require_admin';
  end if;
  perform test.logout();
  raise notice 'TEST5 PASSED: require_staff/admin: user ถูกปฏิเสธ, staff ผ่าน staff, admin ผ่านทั้งคู่';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST6: on_auth_user_created: สมัครใหม่ (signUp) สร้างแถว public.users พร้อม auth_user_id
-- ---------------------------------------------------------------------------
do $t$
declare
  v_au uuid;
  v_row record;
begin
  insert into auth.users (email, raw_user_meta_data)
  values ('t20_newbie@test.local', jsonb_build_object('username', 't20_newbie', 'first_name', 'New'))
  returning id into v_au;
  select u.auth_user_id, u.status, u.level::text as level, u.email into v_row
  from public.users u where u.username = 't20_newbie';
  if v_row.auth_user_id is distinct from v_au or v_row.status <> 'active' or v_row.level <> 'user'
     or v_row.email <> 't20_newbie@test.local' then
    raise exception 'TEST6 FAILED: แถว signup ไม่ถูกต้อง (%)', to_json(v_row);
  end if;
  raise notice 'TEST6 PASSED: สมัครใหม่สร้าง public.users (auth_user_id, active, user, email)';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST7: on_auth_user_created: username ไม่ถูกต้อง / ซ้ำ (ไม่สนตัวพิมพ์) => raise
-- ---------------------------------------------------------------------------
do $t$
begin
  perform test.expect_fail(
    $$insert into auth.users (email, raw_user_meta_data) values ('t20_bad@test.local', '{"username":"a b"}'::jsonb)$$,
    'P0001', null);
  perform test.expect_fail(
    $$insert into auth.users (email, raw_user_meta_data) values ('t20_dupe@test.local', '{"username":"T20_BUYER"}'::jsonb)$$,
    'P0001', null);
  raise notice 'TEST7 PASSED: username ไม่ถูกรูปแบบ และซ้ำ (ไม่สนตัวพิมพ์) ถูกปฏิเสธ';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST8: svc_resolve_login_identifier = exact match (case-insensitive) ไม่มี wildcard
-- ---------------------------------------------------------------------------
do $t$
declare
  v_n integer;
begin
  select count(*) into v_n from public.svc_resolve_login_identifier('t20_b%');
  if v_n <> 0 then raise exception 'TEST8 FAILED: wildcard % ยังจับคู่ได้', 't20_b%'; end if;
  select count(*) into v_n from public.svc_resolve_login_identifier('t20_%');
  if v_n <> 0 then raise exception 'TEST8 FAILED: wildcard _ จับคู่ได้'; end if;
  select count(*) into v_n from public.svc_resolve_login_identifier('T20_BUYER');
  if v_n <> 1 then raise exception 'TEST8 FAILED: ค้นด้วย username ตัวพิมพ์ต่างไม่พบ (%)', v_n; end if;
  select count(*) into v_n from public.svc_resolve_login_identifier('t20_newbie@test.local');
  if v_n <> 1 then raise exception 'TEST8 FAILED: ค้นด้วยอีเมลไม่พบ (%)', v_n; end if;
  raise notice 'TEST8 PASSED: svc_resolve_login_identifier exact match เท่านั้น (ไม่มี wildcard)';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST9: svc_session_user ให้คำตอบเดียวกับ app.current_user_id()
-- ---------------------------------------------------------------------------
do $t$
declare
  v_sid uuid;
  v_au uuid;
  v_uid integer;
  v_from_svc integer;
begin
  v_sid := test.login_as('t20_buyer', true);
  perform test.as_owner();
  select u.id, u.auth_user_id into v_uid, v_au
  from public.users u join auth.sessions s on s.user_id = u.auth_user_id where s.id = v_sid;
  select su.user_id into v_from_svc from public.svc_session_user(v_au, v_sid) su;
  if v_from_svc is distinct from v_uid then
    raise exception 'TEST9 FAILED: svc_session_user (elevated) = % (คาดว่า %)', v_from_svc, v_uid;
  end if;

  v_sid := test.login_as('t20_buyer', false);
  perform test.as_owner();
  select count(*) into v_from_svc from public.svc_session_user(v_au, v_sid);
  if v_from_svc <> 0 then raise exception 'TEST9 FAILED: svc_session_user ให้ผลกับเซสชันที่ไม่ผ่าน 2FA'; end if;
  perform test.logout();
  raise notice 'TEST9 PASSED: svc_session_user ตรงกับ current_user_id (elevated ได้, non-elevated ไม่ได้)';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST10: rate limit นับตามหน้าต่างและ cleanup ลบแถวเก่า
-- ---------------------------------------------------------------------------
do $t$
declare
  v_deleted integer;
begin
  if public.svc_rate_limit_hit('t20:rl', 3600, 2) is not true then raise exception 'TEST10 FAILED: ครั้งที่ 1 ควรผ่าน'; end if;
  if public.svc_rate_limit_hit('t20:rl', 3600, 2) is not true then raise exception 'TEST10 FAILED: ครั้งที่ 2 ควรผ่าน'; end if;
  if public.svc_rate_limit_hit('t20:rl', 3600, 2) is not false then raise exception 'TEST10 FAILED: ครั้งที่ 3 ควรถูกปฏิเสธ'; end if;

  insert into private.rate_limits (bucket, window_start, count) values ('t20:old', now() - interval '3 days', 1);
  v_deleted := public.svc_rate_limit_cleanup();
  if v_deleted < 1 then raise exception 'TEST10 FAILED: cleanup ไม่ลบแถวเก่า'; end if;
  if exists (select 1 from private.rate_limits where bucket = 't20:old') then
    raise exception 'TEST10 FAILED: แถวเก่ายังอยู่หลัง cleanup';
  end if;
  raise notice 'TEST10 PASSED: rate limit fixed window (2 ผ่าน, ที่ 3 ถูกปฏิเสธ) และ cleanup ลบแถวเก่า';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST11: trusted device — issue / verify / หมดอายุ / revoke / revoke_all
-- ---------------------------------------------------------------------------
do $t$
declare
  v_uid integer := (select id from public.users where username = 't20_buyer');
  v_hash1 text := md5(random()::text) || md5(random()::text);
  v_hash2 text := md5(random()::text) || md5(random()::text);
  v_dev1 uuid;
  v_dev2 uuid;
  v_issued jsonb;
  v_n integer;
begin
  v_issued := public.svc_trusted_device_issue(v_uid, v_hash1, 'phone-A');
  v_dev1 := (v_issued ->> 'device_id')::uuid;
  if (v_issued ->> 'expires_at')::timestamptz - now() < interval '29 days' then
    raise exception 'TEST11 FAILED: อุปกรณ์ควรหมดอายุ 30 วัน';
  end if;
  if public.svc_trusted_device_verify(v_uid, v_hash1) is distinct from v_dev1 then
    raise exception 'TEST11 FAILED: verify ไม่คืน device_id';
  end if;
  if public.svc_trusted_device_verify(v_uid + 100000, v_hash1) is not null then
    raise exception 'TEST11 FAILED: verify ผ่านให้ผู้ใช้อื่น';
  end if;
  perform test.expect_fail(
    format('select public.svc_trusted_device_issue(%s, %L, null)', v_uid, 'not-hex'), '22023', 'INVALID_DEVICE_HASH');

  -- หมดอายุ (hard expiry): ตั้ง expires_at ให้ผ่านมาแล้ว
  update private.trusted_devices set expires_at = now() - interval '1 minute' where id = v_dev1;
  if public.svc_trusted_device_verify(v_uid, v_hash1) is not null then
    raise exception 'TEST11 FAILED: อุปกรณ์ที่หมดอายุยังผ่าน verify';
  end if;

  -- revoke รายเครื่อง
  v_dev2 := (public.svc_trusted_device_issue(v_uid, v_hash2, 'phone-B') ->> 'device_id')::uuid;
  if not public.svc_trusted_device_revoke(v_uid, v_dev2) then raise exception 'TEST11 FAILED: revoke คืน false'; end if;
  if public.svc_trusted_device_verify(v_uid, v_hash2) is not null then
    raise exception 'TEST11 FAILED: อุปกรณ์ที่ถูก revoke ยังผ่าน verify';
  end if;
  if public.svc_trusted_device_revoke(v_uid + 100000, v_dev2) then
    raise exception 'TEST11 FAILED: revoke ข้ามผู้ใช้สำเร็จ';
  end if;

  -- revoke_all: ต้องคืนจำนวนอุปกรณ์ที่ยังใช้งานได้ และ list ว่าง
  v_dev1 := (public.svc_trusted_device_issue(v_uid, md5(random()::text) || md5(random()::text), 'x') ->> 'device_id')::uuid;
  v_dev2 := (public.svc_trusted_device_issue(v_uid, md5(random()::text) || md5(random()::text), 'y') ->> 'device_id')::uuid;
  v_n := public.svc_trusted_device_revoke_all(v_uid);
  if v_n < 2 then raise exception 'TEST11 FAILED: revoke_all คืน % (คาดว่า >= 2)', v_n; end if;
  select count(*) into v_n from public.svc_trusted_device_list(v_uid);
  if v_n <> 0 then raise exception 'TEST11 FAILED: หลัง revoke_all ยังเห็นอุปกรณ์ %', v_n; end if;
  raise notice 'TEST11 PASSED: trusted device issue/verify (user เฉพาะ), หมดอายุ 30 วัน, revoke รายเครื่อง, revoke_all';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST12: step-up grant — ใช้ครั้งเดียว, อายุ 10 นาที, purpose ต้องถูกต้อง
-- ---------------------------------------------------------------------------
do $t$
declare
  v_uid integer := (select id from public.users where username = 't20_buyer');
  v_exp timestamptz;
  v_grant_id uuid;
  v_sid uuid;
  v_sid2 uuid;
begin
  v_sid := test.login_as('t20_buyer', true);

  -- ไม่มี grant => STEP_UP_REQUIRED
  perform test.expect_fail('select app.require_step_up(''bank_account'')', 'P0001', 'STEP_UP_REQUIRED');

  perform test.as_owner();
  v_exp := public.svc_step_up_grant(v_uid, 'bank_account', v_sid);
  if v_exp - now() > interval '10 minutes' or v_exp - now() < interval '9 minutes' then
    raise exception 'TEST12 FAILED: อายุ step-up ไม่ใช่ประมาณ 10 นาที (%)', v_exp - now();
  end if;
  select g.id into v_grant_id from private.step_up_grants g
  where g.user_id = v_uid and g.purpose = 'bank_account' and g.used_at is null
    and g.expires_at - g.granted_at = interval '10 minutes'
  order by g.granted_at desc limit 1;
  if v_grant_id is null then raise exception 'TEST12 FAILED: ใบ step-up ไม่ได้อายุ 10 นาทีตามกำหนด'; end if;
  perform test.as_authenticated();

  if app.require_step_up('bank_account') <> v_uid then
    raise exception 'TEST12 FAILED: require_step_up ไม่คืน user id';
  end if;
  -- ใช้ไปแล้ว => ใช้ซ้ำไม่ได้
  perform test.expect_fail('select app.require_step_up(''bank_account'')', 'P0001', 'STEP_UP_REQUIRED');

  -- ใบหมดอายุแล้ว => ใช้ไม่ได้
  perform test.as_owner();
  perform public.svc_step_up_grant(v_uid, 'bank_account', v_sid);
  update private.step_up_grants set expires_at = now() - interval '1 second'
  where user_id = v_uid and used_at is null;
  perform test.as_authenticated();
  perform test.expect_fail('select app.require_step_up(''bank_account'')', 'P0001', 'STEP_UP_REQUIRED');

  -- ใบผูกกับ session เดิม แต่เซสชันปัจจุบันเป็นคนละ session => ใช้ไม่ได้ (session binding)
  perform test.as_owner();
  perform public.svc_step_up_grant(v_uid, 'bank_account', v_sid);
  v_sid2 := test.login_as('t20_buyer', true);
  perform test.expect_fail('select app.require_step_up(''bank_account'')', 'P0001', 'STEP_UP_REQUIRED');

  -- purpose ผิด => INVALID_PURPOSE
  perform test.expect_fail('select app.require_step_up(''withdraw'')', '22023', 'INVALID_PURPOSE');
  perform test.logout();

  -- svc_step_up_consume: true ครั้งแรก, false ครั้งถัดไป, false ถ้า session ไม่ตรง
  perform test.as_owner();
  perform public.svc_step_up_grant(v_uid, 'email_change', v_sid2);
  if public.svc_step_up_consume(v_uid, 'email_change', v_sid2) is not true then
    raise exception 'TEST12 FAILED: svc_step_up_consume ครั้งแรกควรเป็น true';
  end if;
  if public.svc_step_up_consume(v_uid, 'email_change', v_sid2) is not false then
    raise exception 'TEST12 FAILED: svc_step_up_consume ครั้งที่สองควรเป็น false';
  end if;
  perform public.svc_step_up_grant(v_uid, 'email_change', v_sid2);
  if public.svc_step_up_consume(v_uid, 'email_change', v_sid) is not false then
    raise exception 'TEST12 FAILED: svc_step_up_consume ของ session อื่นควรเป็น false';
  end if;
  raise notice 'TEST12 PASSED: step-up ต้องมีก่อน, ใช้ครั้งเดียว, หมดอายุใน 10 นาที, purpose ไม่ถูกต้องถูกปฏิเสธ';
end
$t$;
