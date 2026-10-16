-- stage: contract
-- ============================================================================
-- smoke_30_contract.sql
-- ทดสอบ supabase/manual/20270101000000_auth_contract.sql (ระยะ X)
--   * password_hash / max_upload_size ถูกลบ; RPC legacy login/register/forgot/adjust ถูกลบ
--   * overload ที่มี p_user_id ของ escrow ยังอยู่ (ตาม D3) และ wrapper ยังทำงาน
--   * trigger สมัครสมาชิกใหม่ยังสร้างแถว public.users ได้หลังลบ password_hash
--   * anon อ่าน password_hash ไม่ได้ (คอลัมน์ไม่มีแล้ว)
-- Fixtures: t30_ prefix. รันหลัง contract (run.mjs รันสองรอบเพื่อตรวจ idempotency)
-- ============================================================================

set client_min_messages = notice;

insert into public.users (username, level) values ('t30_buyer', 'user');

-- ---------------------------------------------------------------------------
-- TEST1: คอลัมน์ที่ต้องถูกลบ
-- ---------------------------------------------------------------------------
do $t$
declare
  v_n integer;
begin
  select count(*) into v_n from information_schema.columns
  where table_schema = 'public' and table_name = 'users' and column_name = 'password_hash';
  if v_n <> 0 then raise exception 'TEST1 FAILED: users.password_hash ยังอยู่'; end if;
  select count(*) into v_n from information_schema.columns
  where table_schema = 'public' and table_name = 'system_settings' and column_name = 'max_upload_size';
  if v_n <> 0 then raise exception 'TEST1 FAILED: system_settings.max_upload_size ยังอยู่'; end if;
  raise notice 'TEST1 PASSED: ลบ users.password_hash และ system_settings.max_upload_size แล้ว';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST2: RPC legacy ถูกลบทุก overload
-- ---------------------------------------------------------------------------
do $t$
declare
  v_n integer;
begin
  select count(*) into v_n from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname in ('login_user', 'register_user', 'forgot_password_reset', 'adjust_wallet_balance');
  if v_n <> 0 then raise exception 'TEST2 FAILED: ยังมี RPC legacy อยู่ % overload', v_n; end if;
  raise notice 'TEST2 PASSED: ลบ login_user / register_user / forgot_password_reset / adjust_wallet_balance ทุก overload';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST3: overload p_user_id ของ escrow คงไว้ (internal) และ wrapper ยังทำงาน
-- ---------------------------------------------------------------------------
do $t$
begin
  if to_regprocedure('public.create_order(integer,jsonb,text,text,text)') is null then
    raise exception 'TEST3 FAILED: create_order(p_user_id) ถูกลบ (ควรคงไว้ตาม D3)';
  end if;
  if to_regprocedure('public.get_seller_orders(text)') is null or to_regprocedure('public._assert_staff(integer)') is null then
    raise exception 'TEST3 FAILED: overload/internal ที่ต้องคงไว้หายไป';
  end if;
  if to_regprocedure('public.create_ticket(integer,text,text,text)') is null then
    raise exception 'TEST3 FAILED: create_ticket(p_user_id) ถูกลบ (wrapper ยังเรียกอยู่)';
  end if;
  perform test.login_as('t30_buyer', true);
  if (public.get_my_profile() ->> 'username') <> 't30_buyer' then
    raise exception 'TEST3 FAILED: get_my_profile (wrapper) ใช้ไม่ได้หลัง contract';
  end if;
  perform test.logout();
  raise notice 'TEST3 PASSED: overload p_user_id และ internal คงไว้; wrapper get_my_profile ยังทำงาน';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST4: สมัครสมาชิกใหม่ยังสร้างแถว public.users ได้ (trigger ไม่อ้าง password_hash)
-- ---------------------------------------------------------------------------
do $t$
declare
  v_n integer;
begin
  insert into auth.users (email, raw_user_meta_data)
  values ('t30_newbie@test.local', '{"username":"t30_newbie"}'::jsonb);
  select count(*) into v_n from public.users where username = 't30_newbie' and auth_user_id is not null;
  if v_n <> 1 then raise exception 'TEST4 FAILED: สมัครใหม่ไม่สร้างแถว public.users'; end if;
  raise notice 'TEST4 PASSED: สมัครสมาชิกใหม่ยังทำงานหลังลบ password_hash';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST5: anon อ่าน password_hash ไม่ได้ (คอลัมน์ไม่มีแล้ว => 42703)
-- ---------------------------------------------------------------------------
do $t$
begin
  perform test.as_anon();
  perform test.expect_fail('select password_hash from public.users', '42703', null);
  perform test.logout();
  raise notice 'TEST5 PASSED: anon อ่าน password_hash ไม่ได้ (คอลัมน์ไม่มีในฐานข้อมูลแล้ว)';
end
$t$;
