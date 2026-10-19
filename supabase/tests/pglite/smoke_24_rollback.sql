-- stage: rollback
-- ============================================================================
-- smoke_24_rollback.sql
-- ทดสอบว่า supabase/cutover/rollback_auth_cutover.sql ย้อนสู่สถานะ expand อย่างปลอดภัย
--   * RLS ของตารางที่ cutover จัดการปิดแล้ว (ตารางเงิน/บัญชี/สต็อก, audit, wallet คง RLS ตาม expand)
--   * anon/authenticated ไม่ได้ execute overload ที่รับ identity param (กัน account takeover/payout theft)
--   * anon ไม่สามารถแก้ users.level / auth_user_id / password_hash; authenticated แก้ได้เฉพาะคอลัมน์ข้อมูลส่วนตัว
--   * hotfix และ users_guard_client_cols ยังอยู่; ตารางเงิน/บัญชี/สต็อกยังปิดสำหรับ client
--   * wrapper และ svc_* ยังอยู่ (rollback ไม่ลบ)
-- รันหลัง rollback เท่านั้น; run.mjs จะ apply cutover ซ้ำหลังไฟล์นี้
-- ============================================================================

set client_min_messages = notice;

insert into public.users (username, level) values ('t24_user', 'user');

-- ---------------------------------------------------------------------------
-- TEST1: RLS: ตาราง cutover ไม่มี RLS แล้ว; ตารางเงิน/audit/wallet ยังมี RLS; policy เหลือเฉพาะ admin ของ audit/wallet
-- ---------------------------------------------------------------------------
do $t$
declare
  v_n integer;
begin
  if (select relrowsecurity from pg_class where oid = 'public.products'::regclass) then
    raise exception 'TEST1 FAILED: products ยังเปิด RLS หลัง rollback';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.payments'::regclass) then
    raise exception 'TEST1 FAILED: payments ควรคง RLS ตามสถานะ expand';
  end if;
  select count(*) into v_n from pg_policies where schemaname = 'public';
  if v_n <> 2 then raise exception 'TEST1 FAILED: จำนวน policy หลัง rollback = % (คาดว่า 2: audit/wallet admin)', v_n; end if;
  raise notice 'TEST1 PASSED: rollback ปิด RLS ของตาราง cutover และคง policy admin ของ audit_log/wallet_transactions';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST2: ไม่มี EXECUTE ให้ anon/authenticated บน overload ที่รับ identity; service_role ยังเรียกได้
-- ---------------------------------------------------------------------------
do $t$
begin
  if has_function_privilege('authenticated', 'public.create_order(integer,jsonb,text,text,text)', 'EXECUTE')
     or has_function_privilege('anon', 'public.create_order(integer,jsonb,text,text,text)', 'EXECUTE') then
    raise exception 'TEST2 FAILED: create_order(p_user_id) เปิดให้ client หลัง rollback';
  end if;
  if has_function_privilege('anon', 'public.get_seller_orders(text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.get_seller_orders(text)', 'EXECUTE') then
    raise exception 'TEST2 FAILED: get_seller_orders(text) เปิดให้ client หลัง rollback';
  end if;
  if not has_function_privilege('service_role', 'public.get_seller_orders(text)', 'EXECUTE') then
    raise exception 'TEST2 FAILED: service_role ควรยังเรียก overload ได้';
  end if;
  raise notice 'TEST2 PASSED: rollback ไม่เปิด overload ที่รับ identity ให้ anon/authenticated (service_role เท่านั้น)';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST3: anon เรียก overload ที่รับ identity ไม่ได้ (42501) แม้หลัง rollback
-- ---------------------------------------------------------------------------
do $t$
begin
  perform test.as_anon();
  perform test.expect_fail('select public.get_seller_orders(p_seller_username => ''t24_none'')', '42501', null);
  perform test.expect_fail('select public.create_order(p_user_id => 1, p_items => ''[]''::jsonb)', '42501', null);
  perform test.expect_fail('select public.upsert_my_bank_account(p_user_id => 1, p_bank_code => ''KBANK'', p_account_no => ''1'', p_account_name => ''x'')', '42501', null);
  perform test.logout();
  raise notice 'TEST3 PASSED: anon เรียก get_seller_orders / create_order / upsert_my_bank_account (overload เดิม) ไม่ได้';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST4: anon แก้ users.level / auth_user_id / password_hash ไม่ได้ และแทรก/ลบแถวไม่ได้
-- ---------------------------------------------------------------------------
do $t$
begin
  perform test.as_anon();
  perform test.expect_fail('update public.users set level = ''admin''', '42501', null);
  perform test.expect_fail('update public.users set auth_user_id = null', '42501', null);
  perform test.expect_fail('update public.users set password_hash = ''x''', '42501', null);
  perform test.expect_fail('insert into public.users (username, level) values (''t24_evil'', ''admin'')', '42501', null);
  perform test.expect_fail('delete from public.users', '42501', null);
  perform test.logout();
  raise notice 'TEST4 PASSED: anon ไม่มีสิทธิ์แก้ level/auth_user_id/password_hash และไม่มี insert/delete บน users';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST5: authenticated แก้ได้เฉพาะคอลัมน์ข้อมูลส่วนตัว; แก้ level/email/status ไม่ได้; insert/delete ไม่ได้
-- ---------------------------------------------------------------------------
do $t$
begin
  perform test.login_as('t24_user', true);
  perform test.expect_fail('update public.users set level = ''admin'' where username = ''t24_user''', '42501', null);
  perform test.expect_fail('update public.users set email = ''x@x.test'' where username = ''t24_user''', '42501', null);
  perform test.expect_fail('update public.users set status = ''suspended'' where username = ''t24_user''', '42501', null);
  perform test.expect_fail('insert into public.users (username, level) values (''t24_evil2'', ''admin'')', '42501', null);
  perform test.expect_fail('delete from public.users where username = ''t24_user''', '42501', null);
  perform test.logout();
  raise notice 'TEST5 PASSED: authenticated แก้เฉพาะคอลัมน์ข้อมูลส่วนตัว; ไม่มี insert/delete; level/email/status ถูกปฏิเสธ';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST6: hotfix ยังอยู่ (password_hash ซ่อน) และตารางเงิน/บัญชี/สต็อกยังปิดสำหรับ client
-- ---------------------------------------------------------------------------
do $t$
begin
  if has_column_privilege('anon', 'public.users', 'password_hash', 'select')
     or has_column_privilege('authenticated', 'public.users', 'password_hash', 'select') then
    raise exception 'TEST6 FAILED: password_hash อ่านได้โดย client หลัง rollback (hotfix ต้องยังอยู่)';
  end if;
  if has_table_privilege('authenticated', 'public.payments', 'select')
     or has_table_privilege('anon', 'public.user_bank_accounts', 'select')
     or has_table_privilege('authenticated', 'public.stock_movements', 'select') then
    raise exception 'TEST6 FAILED: ตารางเงิน/บัญชี/สต็อกมีสิทธิ์ client หลัง rollback';
  end if;
  raise notice 'TEST6 PASSED: hotfix ยังอยู่ (password_hash ซ่อน) และตารางเงิน/บัญชี/สต็อกยังปิดสำหรับ client';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST7: guard ของ users ยังอยู่; wrapper และ svc_* ยังอยู่ (rollback ไม่ลบ)
-- ---------------------------------------------------------------------------
do $t$
begin
  if not exists (select 1 from pg_trigger where tgname = 'users_guard_client_cols' and not tgisinternal) then
    raise exception 'TEST7 FAILED: trigger users_guard_client_cols หายหลัง rollback';
  end if;
  if to_regprocedure('public.create_order(jsonb,text,text,text,text)') is null
     or to_regprocedure('public.get_my_profile()') is null
     or to_regprocedure('public.svc_session_user(uuid,uuid)') is null then
    raise exception 'TEST7 FAILED: wrapper/svc หายไปหลัง rollback';
  end if;
  raise notice 'TEST7 PASSED: users_guard_client_cols, wrapper และ svc_* ยังอยู่หลัง rollback';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST8: wrapper ยังทำงานหลัง rollback สำหรับผู้ใช้ที่ผ่าน 2FA
-- ---------------------------------------------------------------------------
do $t$
begin
  perform test.login_as('t24_user', true);
  if (public.get_my_profile() ->> 'username') <> 't24_user' then
    raise exception 'TEST8 FAILED: get_my_profile ใช้ไม่ได้หลัง rollback';
  end if;
  perform test.logout();
  raise notice 'TEST8 PASSED: wrapper get_my_profile ทำงานหลัง rollback';
end
$t$;
