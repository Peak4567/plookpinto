-- stage: pre
-- ============================================================================
-- smoke_22_shop_user.sql
-- ทดสอบ RPC ร้านค้า/ผู้ใช้ (WP-4: 20261017000450_auth_shop_user_rpcs.sql)
--   submit_shop_application, get_my_shop, admin_list_shop_requests,
--   admin_review_shop, get_my_shop_followers, admin_set_user_status
--   (ระงับ => เพิกถอนเซสชัน + อุปกรณ์ที่เชื่อถือ, reset email flag)
-- Fixtures: t22_ prefix. ทดสอบก่อน cutover (stage pre) เฉพาะ RPC ใหม่ (ไม่ใช่การเข้าถึงตารางตรง)
-- ============================================================================

set client_min_messages = notice;

insert into public.users (username, level, first_name) values
  ('t22_owner',  'user',  'Owner'),
  ('t22_other',  'user',  'Other'),
  ('t22_admin',  'admin', 'Admin');

-- BE-8: การยื่นใบสมัครต้องยอมรับ MOU ผู้ขาย/terms/privacy เวอร์ชันปัจจุบันก่อน (ดู 20261018000400)
-- ผู้ขายยอมรับเอกสารปัจจุบันทั้งหมดด้วยการเรียก accept_legal_documents (source shop_apply)
do $t$
declare
  v_items jsonb;
  v_user text;
begin
  foreach v_user in array array['t22_owner', 't22_other'] loop
    perform test.login_as(v_user, true);
    select jsonb_agg(jsonb_build_object('doc_type', d ->> 'doc_type', 'version', (d ->> 'version')::int))
      into v_items
    from jsonb_array_elements(public.get_current_legal_documents()) d;
    perform public.accept_legal_documents(v_items, 'shop_apply');
  end loop;
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST1: ยื่นใบสมัครเปิดร้าน => ร้านสถานะ pending และ get_my_shop คืนข้อมูลของตนเอง
-- ---------------------------------------------------------------------------
do $t$
declare
  v_shop jsonb;
begin
  perform test.login_as('t22_owner', true);
  perform public.submit_shop_application(jsonb_build_object(
    'shop_name', 'ร้าน t22', 'category', 'ผัก', 'description', 'ทดสอบ', 'address', 'บ้านทดสอบ', 'age', '30', 'member_count', '2'));
  v_shop := public.get_my_shop();
  if v_shop is null or v_shop ->> 'status' <> 'pending' or v_shop ->> 'shop_name' <> 'ร้าน t22' then
    raise exception 'TEST1 FAILED: get_my_shop หลังยื่นใบสมัคร = %', v_shop;
  end if;
  perform test.logout();
  raise notice 'TEST1 PASSED: ยื่นใบสมัครสร้างร้าน pending และ get_my_shop คืนของผู้เรียก';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST2: ตรวจข้อมูลใบสมัคร: ชื่อว่าง / อายุผิด / ใบสมัครซ้ำที่ยังรอ => P0001
-- ---------------------------------------------------------------------------
do $t$
begin
  perform test.login_as('t22_other', true);
  perform test.expect_fail($$select public.submit_shop_application('{"shop_name":"   "}'::jsonb)$$, 'P0001', 'VALIDATION_ERROR');
  perform test.expect_fail($$select public.submit_shop_application('{"shop_name":"x","age":"200"}'::jsonb)$$, 'P0001', 'VALIDATION_ERROR');
  perform test.logout();

  perform test.login_as('t22_owner', true);
  perform test.expect_fail($$select public.submit_shop_application('{"shop_name":"ซ้ำ"}'::jsonb)$$, 'P0001', null);
  perform test.logout();
  raise notice 'TEST2 PASSED: ข้อมูลใบสมัครไม่ถูกต้อง/ยื่นซ้ำระหว่างรอพิจารณา ถูกปฏิเสธ';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST3: admin_list_shop_requests เฉพาะ admin; admin_review_shop ต้องมีเหตุผลเมื่อปฏิเสธ
-- ---------------------------------------------------------------------------
do $t$
declare
  v_shop_id integer;
  v_list jsonb;
begin
  perform test.login_as('t22_other', true);
  perform test.expect_fail('select public.admin_list_shop_requests()', '42501', 'FORBIDDEN');
  perform test.logout();

  perform test.login_as('t22_admin', true);
  v_list := public.admin_list_shop_requests('pending');
  if not exists (select 1 from jsonb_array_elements(v_list) e where e -> 'shop' ->> 'shop_name' = 'ร้าน t22') then
    raise exception 'TEST3 FAILED: รายการคำขอรอพิจารณาไม่มีร้าน t22: %', v_list;
  end if;
  v_shop_id := (select (e -> 'shop' ->> 'id')::integer from jsonb_array_elements(v_list) e where e -> 'shop' ->> 'shop_name' = 'ร้าน t22' limit 1);
  perform test.expect_fail(format('select public.admin_review_shop(%s, %L, null)', v_shop_id, 'reject'), 'P0001', 'VALIDATION_ERROR');
  perform test.expect_fail(format('select public.admin_review_shop(%s, %L, null)', v_shop_id, 'maybe'), 'P0001', 'VALIDATION_ERROR');
  perform test.expect_fail('select public.admin_list_shop_requests(''bogus'')', 'P0001', 'VALIDATION_ERROR');
  perform test.logout();
  raise notice 'TEST3 PASSED: รายการคำขอเฉพาะ admin; ปฏิเสธร้านต้องมีเหตุผล';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST4: ปฏิเสธด้วยเหตุผล => rejected; เจ้าของยื่นใหม่ => pending; อนุมัติ => approved
-- ---------------------------------------------------------------------------
do $t$
declare
  v_shop_id integer := (select s.id from shops s join users u on u.id = s.user_id where u.username = 't22_owner');
  v_shop jsonb;
begin
  perform test.login_as('t22_admin', true);
  perform public.admin_review_shop(v_shop_id, 'reject', 'เอกสารไม่ครบ');
  perform test.logout();

  perform test.login_as('t22_owner', true);
  if public.get_my_shop() ->> 'status' <> 'rejected' then raise exception 'TEST4 FAILED: สถานะหลังปฏิเสธไม่ใช่ rejected'; end if;
  perform public.submit_shop_application('{"shop_name":"ร้าน t22 v2","category":"ผัก"}'::jsonb);
  v_shop := public.get_my_shop();
  if v_shop ->> 'status' <> 'pending' or v_shop ->> 'reason' is not null then
    raise exception 'TEST4 FAILED: ยื่นใหม่แล้วสถานะ % / เหตุผล % (คาดว่า pending / null)', v_shop ->> 'status', v_shop ->> 'reason';
  end if;
  perform test.logout();

  perform test.login_as('t22_admin', true);
  perform public.admin_review_shop(v_shop_id, 'approve', null);
  perform test.logout();

  perform test.login_as('t22_owner', true);
  if public.get_my_shop() ->> 'status' <> 'approved' then raise exception 'TEST4 FAILED: หลังอนุมัติสถานะไม่ใช่ approved'; end if;
  perform test.logout();
  raise notice 'TEST4 PASSED: ปฏิเสธ (มีเหตุผล) -> ยื่นใหม่ pending -> อนุมัติ approved';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST5: get_my_shop_followers ใช้ได้เฉพาะร้านที่อนุมัติแล้ว (ไม่มีร้าน => P0001)
-- ---------------------------------------------------------------------------
do $t$
begin
  perform test.login_as('t22_owner', true);
  perform public.get_my_shop_followers();
  perform test.logout();
  perform test.login_as('t22_other', true);
  perform test.expect_fail('select public.get_my_shop_followers()', 'P0001', 'SHOP_NOT_APPROVED');
  perform test.logout();
  raise notice 'TEST5 PASSED: get_my_shop_followers: เจ้าของร้านอนุมัติแล้วได้ผล; ผู้ไม่มีร้านถูกปฏิเสธ';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST6: admin_set_user_status — เฉพาะ admin; ห้ามระงับตนเอง; สถานะต้องถูกต้อง
-- ---------------------------------------------------------------------------
do $t$
declare
  v_admin integer := (select id from users where username = 't22_admin');
  v_other integer := (select id from users where username = 't22_other');
begin
  perform test.login_as('t22_other', true);
  perform test.expect_fail(format('select public.admin_set_user_status(%s, %L)', v_admin, 'suspended'), '42501', 'FORBIDDEN');
  perform test.logout();

  perform test.login_as('t22_admin', true);
  perform test.expect_fail(format('select public.admin_set_user_status(%s, %L)', v_admin, 'suspended'), 'P0001', null);
  perform test.expect_fail(format('select public.admin_set_user_status(%s, %L)', v_other, 'banned'), 'P0001', 'VALIDATION_ERROR');
  perform test.logout();
  raise notice 'TEST6 PASSED: admin_set_user_status เฉพาะ admin; ระงับตนเองไม่ได้; สถานะไม่ถูกต้องถูกปฏิเสธ';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST7: ระงับผู้ใช้ => เพิกถอนเซสชัน (auth.sessions), อุปกรณ์ที่เชื่อถือ, และ login ไม่ได้
--        ปลดระงับ => login ได้อีกครั้ง; reset_email => legacy_needs_email = true
-- ---------------------------------------------------------------------------
do $t$
declare
  v_other integer := (select id from users where username = 't22_other');
  v_sid uuid;
  v_hash text := md5(random()::text) || md5(random()::text);
  v_n integer;
begin
  -- มีเซสชันและอุปกรณ์ที่เชื่อถือก่อนถูกระงับ
  v_sid := test.login_as('t22_other', true);
  perform test.as_owner();
  perform public.svc_trusted_device_issue(v_other, v_hash, 'before-suspend');
  perform test.logout();

  perform test.login_as('t22_admin', true);
  perform public.admin_set_user_status(v_other, 'suspended', 'ทดสอบระงับ', false);
  perform test.logout();

  perform test.as_owner();
  select count(*) into v_n from auth.sessions s join users u on u.auth_user_id = s.user_id
   where u.id = v_other and s.id = v_sid;
  if v_n <> 0 then raise exception 'TEST7 FAILED: เซสชันยังอยู่หลังระงับ'; end if;
  select count(*) into v_n from public.svc_trusted_device_list(v_other);
  if v_n <> 0 then raise exception 'TEST7 FAILED: อุปกรณ์ที่เชื่อถือยังใช้ได้หลังระงับ'; end if;
  if public.svc_trusted_device_verify(v_other, v_hash) is not null then
    raise exception 'TEST7 FAILED: svc_trusted_device_verify ยังผ่านหลังระงับ';
  end if;
  perform test.login_as('t22_other', true);
  if app.current_user_id() is not null then raise exception 'TEST7 FAILED: ผู้ถูกระงับยังได้ current_user_id'; end if;
  perform test.logout();

  perform test.login_as('t22_admin', true);
  perform public.admin_set_user_status(v_other, 'active', null, true);
  perform test.logout();

  perform test.as_owner();
  select count(*) into v_n from users where id = v_other and legacy_needs_email = true;
  if v_n <> 1 then raise exception 'TEST7 FAILED: reset_email ไม่ตั้ง legacy_needs_email'; end if;
  perform test.login_as('t22_other', true);
  if app.current_user_id() is null then raise exception 'TEST7 FAILED: ปลดระงับแล้ว login ไม่ได้'; end if;
  perform test.logout();
  raise notice 'TEST7 PASSED: ระงับ => เพิกถอนเซสชันและอุปกรณ์ที่เชื่อถือ; ปลดระงับ => ใช้งานได้; reset_email ตั้งธง';
end
$t$;
