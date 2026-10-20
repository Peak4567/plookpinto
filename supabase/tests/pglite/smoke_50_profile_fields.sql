-- stage: cutover
-- ============================================================================
-- smoke_50_profile_fields.sql
-- ทดสอบ 20261020000000_profile_fields.sql (gender / birth_date / bio + change_my_phone)
--   * เจ้าของตั้งและอ่านค่าของตนเองได้ (update_my_profile_fields + get_my_profile)
--   * gender ผิด / bio ยาวเกิน 500 / วันเกิดในอนาคต / ก่อน 1900 ถูกปฏิเสธ (RPC, trigger, CHECK)
--   * ผู้ใช้อื่น (รวมแอดมิน) อ่านหรือแก้คอลัมน์ใหม่ของผู้อื่นไม่ได้ (ไม่มี column grant) และ RPC กระทบเฉพาะผู้เรียก
--   * change_my_phone ต้อง step-up (ใช้ครั้งเดียว), เบอร์ผิดรูปแบบไม่กิน grant, กระทบเฉพาะผู้เรียก
--   * ล้างข้อมูลเมื่อ status = deleted, ทะเบียน RPC และสิทธิ์ execute
-- Stage = cutover: การห้ามผู้ใช้อื่นอ่าน/แก้ตรง ๆ ต้องพึ่ง RLS + column grants ของ cutover
--   (ก่อน cutover ตาราง users ยังไม่มี RLS จึงทดสอบเรื่องนี้ไม่ได้) — คอลัมน์ใหม่ไม่ถูก grant ใน cutover/rollback
--   จึงคงเข้าถึงได้ผ่าน RPC เท่านั้นในทุก stage หลังนั้น
-- Fixtures: pf50_ prefix
-- ============================================================================

set client_min_messages = notice;

insert into public.users (username, level, first_name, phone) values
  ('pf50_a',     'user',  'Alice', '0811110050'),
  ('pf50_b',     'user',  'Bob',   '0822220050'),
  ('pf50_admin', 'admin', 'Admin', '0833330050'),
  ('pf50_del',   'user',  'Del',   '0844440050');

-- ---------------------------------------------------------------------------
-- TEST1: เจ้าของตั้งและอ่านค่าของตนเองได้ (รวมการ trim bio และล้างค่า)
-- ---------------------------------------------------------------------------
do $t$
declare
  v_res jsonb;
  v_prof jsonb;
begin
  perform test.login_as('pf50_a', true);

  v_prof := public.get_my_profile();
  if v_prof -> 'gender' <> 'null'::jsonb or v_prof -> 'birth_date' <> 'null'::jsonb or v_prof -> 'bio' <> 'null'::jsonb then
    raise exception 'TEST1 FAILED: ค่าเริ่มต้นต้องเป็น null (%)', v_prof;
  end if;

  v_res := public.update_my_profile_fields('male', date '1990-05-17', '  ชอบผักออร์แกนิก  ');
  if v_res ->> 'gender' <> 'male' or v_res ->> 'birth_date' <> '1990-05-17' or v_res ->> 'bio' <> 'ชอบผักออร์แกนิก' then
    raise exception 'TEST1 FAILED: ผลลัพธ์ RPC ไม่ตรง (%)', v_res;
  end if;

  v_prof := public.get_my_profile();
  if v_prof ->> 'gender' <> 'male' or v_prof ->> 'birth_date' <> '1990-05-17' or v_prof ->> 'bio' <> 'ชอบผักออร์แกนิก' then
    raise exception 'TEST1 FAILED: get_my_profile ไม่ตรง (%)', v_prof;
  end if;

  -- ขอบเขต: วันเกิด = วันนี้ (เวลาไทย) และ bio 500 ตัวอักษรพอดี ผ่านได้
  perform public.update_my_profile_fields('unspecified', (now() at time zone 'Asia/Bangkok')::date, repeat('ก', 500));

  -- ส่ง null / bio ว่าง = ล้างค่า
  v_res := public.update_my_profile_fields(null, null, '   ');
  if v_res ->> 'gender' is not null or v_res ->> 'birth_date' is not null or v_res ->> 'bio' is not null then
    raise exception 'TEST1 FAILED: ล้างค่าไม่สำเร็จ (%)', v_res;
  end if;

  -- ตั้งค่ากลับเพื่อใช้ในเทสต์ถัดไป
  perform public.update_my_profile_fields('male', date '1990-05-17', 'bio ของ A');
  perform test.logout();
  raise notice 'TEST1 PASSED: เจ้าของตั้ง/อ่าน/ล้าง gender, birth_date, bio ของตนเองได้ (trim bio, ขอบเขตวันนี้และ 500 ตัวอักษร)';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST2: ค่าที่ไม่ถูกต้องถูกปฏิเสธ และค่าเดิมไม่เปลี่ยน
-- ---------------------------------------------------------------------------
do $t$
declare
  v_prof jsonb;
  v_today date := (now() at time zone 'Asia/Bangkok')::date;
begin
  perform test.login_as('pf50_a', true);

  perform test.expect_fail($q$select public.update_my_profile_fields('robot', null, null)$q$, '22023', 'VALIDATION_ERROR');
  perform test.expect_fail(format($q$select public.update_my_profile_fields(null, null, %L)$q$, repeat('ก', 501)), '22023', 'VALIDATION_ERROR');
  perform test.expect_fail(format($q$select public.update_my_profile_fields(null, %L::date, null)$q$, v_today + 1), '22023', 'VALIDATION_ERROR');
  perform test.expect_fail($q$select public.update_my_profile_fields(null, date '2999-01-01', null)$q$, '22023', 'VALIDATION_ERROR');
  perform test.expect_fail($q$select public.update_my_profile_fields(null, date '1899-12-31', null)$q$, '22023', 'VALIDATION_ERROR');

  v_prof := public.get_my_profile();
  if v_prof ->> 'gender' <> 'male' or v_prof ->> 'birth_date' <> '1990-05-17' or v_prof ->> 'bio' <> 'bio ของ A' then
    raise exception 'TEST2 FAILED: ค่าเดิมเปลี่ยนไปหลังถูกปฏิเสธ (%)', v_prof;
  end if;
  perform test.logout();

  -- ด่านสำรอง: CHECK constraint และ trigger ทำงานแม้เขียนตรงโดยเจ้าของตาราง
  perform test.expect_fail($q$update public.users set gender = 'robot' where username = 'pf50_a'$q$, '23514', null);
  perform test.expect_fail(format($q$update public.users set bio = %L where username = 'pf50_a'$q$, repeat('x', 501)), '23514', null);
  perform test.expect_fail($q$update public.users set birth_date = date '1899-12-31' where username = 'pf50_a'$q$, '23514', null);
  perform test.expect_fail(format($q$update public.users set birth_date = %L::date where username = 'pf50_a'$q$, v_today + 1), '22023', 'VALIDATION_ERROR');
  raise notice 'TEST2 PASSED: gender ผิด / bio > 500 / วันเกิดอนาคต / ก่อน 1900 ถูกปฏิเสธ (RPC + CHECK + trigger) และค่าเดิมคงอยู่';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST3: ผู้ใช้อื่นและแอดมินอ่าน/แก้คอลัมน์ใหม่ของผู้อื่นไม่ได้
-- ---------------------------------------------------------------------------
do $t$
declare
  v_a integer := (select id from public.users where username = 'pf50_a');
  v_prof jsonb;
  v_bio text;
  v_user text;
begin
  foreach v_user in array array['pf50_b', 'pf50_admin'] loop
    perform test.login_as(v_user, true);

    -- get_my_profile คืนเฉพาะของผู้เรียก (ไม่มีข้อมูลของ A)
    v_prof := public.get_my_profile();
    if v_prof ->> 'username' <> v_user or v_prof -> 'gender' <> 'null'::jsonb or v_prof -> 'bio' <> 'null'::jsonb then
      raise exception 'TEST3 FAILED: % เห็นข้อมูลโปรไฟล์ไม่ถูกต้อง (%)', v_user, v_prof;
    end if;

    -- อ่านตรง ๆ ไม่ได้ (ไม่มี column grant) ทั้งแถวของตนเองและของผู้อื่น
    perform test.expect_fail('select bio from public.users', '42501', null);
    perform test.expect_fail('select gender from public.users', '42501', null);
    perform test.expect_fail(format('select birth_date from public.users where id = %s', v_a), '42501', null);
    perform test.expect_fail('select * from public.users', '42501', null);

    -- แก้ตรง ๆ ไม่ได้
    perform test.expect_fail(format('update public.users set bio = %L where id = %s', 'hacked', v_a), '42501', null);
    perform test.expect_fail(format('update public.users set gender = %L where id = %s', 'other', v_a), '42501', null);
    perform test.expect_fail(format('update public.users set birth_date = %L where id = %s', '2000-01-01', v_a), '42501', null);
    perform test.logout();
  end loop;

  perform test.as_anon();
  perform test.expect_fail('select public.get_my_profile()', '42501', null);
  perform test.expect_fail($q$select public.update_my_profile_fields('male', null, null)$q$, '42501', null);
  perform test.expect_fail($q$select public.change_my_phone('0899999999')$q$, '42501', null);
  perform test.logout();

  -- ค่าของ A ไม่ถูกแตะ
  select bio into v_bio from public.users where id = v_a;
  if v_bio <> 'bio ของ A' then
    raise exception 'TEST3 FAILED: bio ของ A ถูกเปลี่ยน (%)', v_bio;
  end if;
  raise notice 'TEST3 PASSED: ผู้ใช้อื่น/แอดมิน/anon อ่านหรือแก้ gender, birth_date, bio ของผู้อื่นไม่ได้ (42501)';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST4: RPC กระทบเฉพาะผู้เรียก (B ตั้งค่าของตนเอง, A ไม่เปลี่ยน)
-- ---------------------------------------------------------------------------
do $t$
declare
  v_res jsonb;
  v_a_gender text;
  v_a_bio text;
  v_b_gender text;
begin
  perform test.login_as('pf50_b', true);
  v_res := public.update_my_profile_fields('female', date '1985-01-31', 'bio ของ B');
  if v_res ->> 'gender' <> 'female' then
    raise exception 'TEST4 FAILED: B ตั้งค่าไม่สำเร็จ (%)', v_res;
  end if;
  if public.get_my_profile() ->> 'bio' <> 'bio ของ B' then
    raise exception 'TEST4 FAILED: B อ่านค่าของตนเองไม่ได้';
  end if;
  perform test.logout();

  select gender, bio into v_a_gender, v_a_bio from public.users where username = 'pf50_a';
  select gender into v_b_gender from public.users where username = 'pf50_b';
  if v_a_gender <> 'male' or v_a_bio <> 'bio ของ A' then
    raise exception 'TEST4 FAILED: ค่าของ A ถูกเปลี่ยนโดย B (%, %)', v_a_gender, v_a_bio;
  end if;
  if v_b_gender <> 'female' then
    raise exception 'TEST4 FAILED: ค่าของ B ไม่ถูกบันทึก';
  end if;
  raise notice 'TEST4 PASSED: update_my_profile_fields กระทบเฉพาะผู้เรียก (A คงเดิม, B ตั้งค่าได้)';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST5: change_my_phone — ต้อง step-up, ใช้ครั้งเดียว, เบอร์ผิดรูปแบบไม่กิน grant, กระทบเฉพาะผู้เรียก
-- ---------------------------------------------------------------------------
do $t$
declare
  v_a integer := (select id from public.users where username = 'pf50_a');
  v_sid uuid;
  v_res jsonb;
  v_phone_b text;
begin
  v_sid := test.login_as('pf50_a', true);

  perform test.expect_fail($q$select public.change_my_phone('0899990050')$q$, 'P0001', 'STEP_UP_REQUIRED');

  perform test.as_owner();
  perform public.svc_step_up_grant(v_a, 'email_change', v_sid);
  perform test.as_authenticated();

  -- purpose ของการเปลี่ยนอีเมลใช้เปลี่ยนเบอร์แทนไม่ได้
  perform test.expect_fail($q$select public.change_my_phone('0899990050')$q$, 'P0001', 'STEP_UP_REQUIRED');

  perform test.as_owner();
  perform public.svc_step_up_grant(v_a, 'phone_change', v_sid);
  perform test.as_authenticated();

  -- เบอร์ผิดรูปแบบ: ถูกปฏิเสธ และ grant ไม่ถูกใช้ (rollback)
  perform test.expect_fail($q$select public.change_my_phone('12345')$q$, '22023', 'VALIDATION_ERROR');
  perform test.expect_fail($q$select public.change_my_phone('08abc12345')$q$, '22023', 'VALIDATION_ERROR');
  perform test.expect_fail($q$select public.change_my_phone('1812345678')$q$, '22023', 'VALIDATION_ERROR');

  v_res := public.change_my_phone('089-999 0050');
  if v_res ->> 'phone' <> '0899990050' then
    raise exception 'TEST5 FAILED: เบอร์ที่คืนมาไม่ถูก normalize (%)', v_res;
  end if;
  if public.get_my_profile() ->> 'phone' <> '0899990050' then
    raise exception 'TEST5 FAILED: get_my_profile ไม่แสดงเบอร์ใหม่';
  end if;

  -- grant ใช้ครั้งเดียว
  perform test.expect_fail($q$select public.change_my_phone('0877770050')$q$, 'P0001', 'STEP_UP_REQUIRED');
  perform test.logout();

  select phone into v_phone_b from public.users where username = 'pf50_b';
  if v_phone_b <> '0822220050' then
    raise exception 'TEST5 FAILED: เบอร์ของผู้อื่นถูกเปลี่ยน (%)', v_phone_b;
  end if;
  raise notice 'TEST5 PASSED: change_my_phone ต้อง step-up (ใช้ครั้งเดียว), เบอร์ผิดรูปแบบไม่กิน grant, กระทบเฉพาะผู้เรียก';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST6: step-up ของผู้อื่น/ต่าง session/ต่าง purpose ใช้แทนไม่ได้
-- ---------------------------------------------------------------------------
do $t$
declare
  v_a integer := (select id from public.users where username = 'pf50_a');
  v_b integer := (select id from public.users where username = 'pf50_b');
  v_sid_a uuid;
  v_sid_b uuid;
begin
  v_sid_b := test.login_as('pf50_b', true);
  v_sid_a := test.login_as('pf50_a', true);

  perform test.as_owner();
  perform public.svc_step_up_grant(v_a, 'phone_change', v_sid_b);   -- grant ของ A (ผูก session ของ B)
  perform public.svc_step_up_grant(v_b, 'phone_change', v_sid_a);   -- grant ของ B (ผูก session ของ A)
  perform public.svc_step_up_grant(v_a, 'email_change', v_sid_a);   -- purpose อื่นของ A
  perform test.as_authenticated();

  perform test.expect_fail($q$select public.change_my_phone('0866660050')$q$, 'P0001', 'STEP_UP_REQUIRED');
  perform test.logout();
  raise notice 'TEST6 PASSED: grant ของผู้อื่น/ต่าง session/ต่าง purpose เปลี่ยนเบอร์แทนไม่ได้';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST7: บัญชีที่ถูกลบ (status = deleted) ถูกล้างข้อมูลเสริม
-- ---------------------------------------------------------------------------
do $t$
declare
  v_row record;
begin
  update public.users set gender = 'other', birth_date = date '1999-09-09', bio = 'ข้อมูลที่ต้องถูกล้าง'
   where username = 'pf50_del';
  update public.users set status = 'deleted' where username = 'pf50_del';

  select gender, birth_date, bio into v_row from public.users where username = 'pf50_del';
  if v_row.gender is not null or v_row.birth_date is not null or v_row.bio is not null then
    raise exception 'TEST7 FAILED: ข้อมูลเสริมไม่ถูกล้างเมื่อบัญชีถูกลบ (%)', v_row;
  end if;
  raise notice 'TEST7 PASSED: status = deleted ล้าง gender/birth_date/bio เป็น NULL';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST8: ทะเบียน RPC และสิทธิ์ execute/คอลัมน์
-- ---------------------------------------------------------------------------
do $t$
declare
  v_sig text;
  v_col text;
  v_role text;
begin
  foreach v_sig in array array['public.update_my_profile_fields(text,date,text)', 'public.change_my_phone(text)'] loop
    if not exists (select 1 from app.client_rpc_registry r where r.sig = v_sig and not r.anon_ok) then
      raise exception 'TEST8 FAILED: % ไม่อยู่ในทะเบียน (หรือเปิดให้ anon)', v_sig;
    end if;
    if not has_function_privilege('authenticated', v_sig, 'EXECUTE') then
      raise exception 'TEST8 FAILED: authenticated เรียก % ไม่ได้', v_sig;
    end if;
    if has_function_privilege('anon', v_sig, 'EXECUTE') then
      raise exception 'TEST8 FAILED: anon เรียก % ได้', v_sig;
    end if;
  end loop;

  foreach v_col in array array['gender', 'birth_date', 'bio'] loop
    foreach v_role in array array['anon', 'authenticated'] loop
      if has_column_privilege(v_role, 'public.users', v_col, 'SELECT')
         or has_column_privilege(v_role, 'public.users', v_col, 'UPDATE') then
        raise exception 'TEST8 FAILED: % มีสิทธิ์ตรงบน users.%', v_role, v_col;
      end if;
    end loop;
  end loop;
  raise notice 'TEST8 PASSED: RPC อยู่ในทะเบียนและเรียกได้เฉพาะ authenticated; คอลัมน์ใหม่ไม่มีสิทธิ์ตรงของ client';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST9: admin_set_user_phone — แอดมินเท่านั้น, ห้ามแก้ของตัวเอง, normalize/ล้างค่าได้
--        และหลัง cutover คอลัมน์ phone แก้ตรงจาก client ไม่ได้
-- ---------------------------------------------------------------------------
do $t$
declare
  v_admin integer := (select id from public.users where username = 'pf50_admin');
  v_b integer := (select id from public.users where username = 'pf50_b');
  v_res jsonb;
  v_sig text := 'public.admin_set_user_phone(integer,text)';
begin
  -- ผู้ใช้ทั่วไปเรียกไม่ได้
  perform test.login_as('pf50_b', true);
  perform test.expect_fail(
    format($q$select public.admin_set_user_phone(%s, '0812340050')$q$, v_b),
    '42501', 'FORBIDDEN'
  );
  perform test.logout();

  perform test.login_as('pf50_admin', true);

  -- ห้ามแก้เบอร์ของตัวเองผ่าน RPC นี้ (ต้องใช้ change_my_phone + OTP)
  perform test.expect_fail(
    format($q$select public.admin_set_user_phone(%s, '0812340050')$q$, v_admin),
    'P0001', 'CANNOT_CHANGE_SELF'
  );

  perform test.expect_fail(
    format($q$select public.admin_set_user_phone(%s, '12345')$q$, v_b),
    'P0001', 'VALIDATION_ERROR'
  );
  perform test.expect_fail(
    $q$select public.admin_set_user_phone(999999999, '0812340050')$q$,
    'P0001', 'NOT_FOUND'
  );

  v_res := public.admin_set_user_phone(v_b, '081-234 0050');
  if v_res ->> 'phone' <> '0812340050' then
    raise exception 'TEST9 FAILED: เบอร์ที่คืนมาไม่ถูก normalize (%)', v_res;
  end if;
  if (select phone from public.users where id = v_b) <> '0812340050' then
    raise exception 'TEST9 FAILED: เบอร์ของผู้ใช้ไม่ถูกเปลี่ยน';
  end if;

  -- ค่าว่าง = ล้างเบอร์
  v_res := public.admin_set_user_phone(v_b, '   ');
  if (v_res ->> 'phone') is not null
     or (select phone from public.users where id = v_b) is not null then
    raise exception 'TEST9 FAILED: การล้างเบอร์ไม่ทำงาน (%)', v_res;
  end if;
  perform test.logout();

  if has_column_privilege('authenticated', 'public.users', 'phone', 'UPDATE')
     or has_column_privilege('anon', 'public.users', 'phone', 'UPDATE') then
    raise exception 'TEST9 FAILED: client ยังแก้ users.phone ตรง ๆ ได้';
  end if;
  if not exists (
    select 1 from app.client_rpc_registry r where r.sig = v_sig and not r.anon_ok
  ) then
    raise exception 'TEST9 FAILED: % ไม่อยู่ในทะเบียน (หรือเปิดให้ anon)', v_sig;
  end if;
  if not has_function_privilege('authenticated', v_sig, 'EXECUTE')
     or has_function_privilege('anon', v_sig, 'EXECUTE') then
    raise exception 'TEST9 FAILED: สิทธิ์ execute ของ % ไม่ถูกต้อง', v_sig;
  end if;

  raise notice 'TEST9 PASSED: admin_set_user_phone จำกัดแอดมิน, ห้ามแก้ตัวเอง, normalize/ล้างค่าได้; client แก้ phone ตรงไม่ได้';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST10: ฐานที่รัน cutover รุ่นเก่า (ยังมี column grant UPDATE(phone) ค้าง)
--         app.revoke_direct_phone_update() ถอนสิทธิ์ออก และเรียกซ้ำได้ (idempotent)
-- ---------------------------------------------------------------------------
do $t$
begin
  grant update (phone) on public.users to authenticated;
  if not has_column_privilege('authenticated', 'public.users', 'phone', 'UPDATE') then
    raise exception 'TEST10 FAILED: จำลอง grant เก่าไม่สำเร็จ';
  end if;

  perform app.revoke_direct_phone_update();
  if has_column_privilege('authenticated', 'public.users', 'phone', 'UPDATE') then
    raise exception 'TEST10 FAILED: ยังมี UPDATE(phone) ค้างหลังถอนสิทธิ์';
  end if;
  if not has_column_privilege('authenticated', 'public.users', 'first_name', 'UPDATE') then
    raise exception 'TEST10 FAILED: ถอนสิทธิ์คอลัมน์อื่นไปด้วย';
  end if;

  perform app.revoke_direct_phone_update();
  raise notice 'TEST10 PASSED: ถอน UPDATE(phone) ที่ค้างจาก cutover รุ่นเก่าได้ คอลัมน์อื่นไม่กระทบ และเรียกซ้ำได้';
end
$t$;
