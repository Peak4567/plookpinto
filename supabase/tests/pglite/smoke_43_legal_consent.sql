-- stage: pre
-- ============================================================================
-- smoke_43_legal_consent.sql
-- ทดสอบ 20261018000400_legal_consent.sql (BE-8)
--   * legal_documents append-only, seeds (terms/privacy ฉบับร่าง, seller_mou = ค่าทดสอบ)
--   * anon อ่านเอกสารปัจจุบันได้ แต่เขียน/อ่านตารางตรงไม่ได้ (RPC-only)
--   * แอดมินเผยแพร่เวอร์ชันใหม่ => ผู้ใช้ต้องยอมรับใหม่ (needs_consent / CONSENT_OUTDATED)
--   * svc_record_consents: signup ต้องมี terms+privacy; เวอร์ชันไม่ตรง => ไม่บันทึกอะไร
--   * app.require_consent() ไม่ยกเว้น admin; submit_shop_application ต้องมี MOU
--   * ลงทะเบียน registry ครบ 8 RPC
-- หมายเหตุ: การเรียก Edge auth-flow (register/signup_complete) ไม่มีใน PGlite -> VERIFY บน staging
-- Fixtures: t43_ prefix
-- ============================================================================

set client_min_messages = notice;

insert into public.users (username, level, first_name) values
  ('t43_user',    'user',  'User'),
  ('t43_user2',   'user',  'User2'),
  ('t43_new',     'user',  'New'),
  ('t43_admin',   'admin', 'Admin');

-- ---------------------------------------------------------------------------
-- TEST1: legal_documents เป็น append-only (แก้ไข/ลบไม่ได้ แม้เจ้าของ SQL ยกเว้นช่องทางฉุกเฉิน)
-- ---------------------------------------------------------------------------
do $t$
begin
  perform test.as_owner();
  perform test.expect_fail($$update public.legal_documents set title = 'x' where doc_type = 'terms' and version = 1$$, 'P0001', 'LEGAL_DOC_IMMUTABLE');
  perform test.expect_fail($$delete from public.legal_documents where doc_type = 'terms' and version = 1$$, 'P0001', 'LEGAL_DOC_IMMUTABLE');
  raise notice 'TEST1 PASSED: legal_documents แก้ไขและลบไม่ได้ (append-only)';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST2: seeds — hash ตรงกับเนื้อหา, seller_mou เป็นค่าทดสอบเท่านั้น, terms มีข้อ "สินค้าไม่ถูกรับ"
-- ---------------------------------------------------------------------------
do $t$
declare
  v_mou text;
  v_terms text;
  v_sha_ok boolean;
begin
  select content_md into v_mou from public.legal_documents where doc_type = 'seller_mou' and version = 1;
  if v_mou is null or v_mou not like '%ค่าทดสอบ%' or char_length(v_mou) > 200 then
    raise exception 'TEST2 FAILED: seller_mou seed ต้องเป็นค่าทดสอบเท่านั้น';
  end if;

  select content_md into v_terms from public.legal_documents where doc_type = 'terms' and version = 1;
  if v_terms not like '%ฉบับร่าง%' or v_terms not like '%ไม่รับประกันความสดใหม่%' or v_terms not like '%ดุลยพินิจ%' then
    raise exception 'TEST2 FAILED: terms seed ต้องเป็นฉบับร่างและมีข้อสินค้าไม่ถูกรับ';
  end if;

  select bool_and(d.content_sha256 = encode(sha256(convert_to(d.content_md, 'UTF8')), 'hex'))
    into v_sha_ok from public.legal_documents d;
  if not v_sha_ok then
    raise exception 'TEST2 FAILED: content_sha256 ไม่ตรงกับเนื้อหา';
  end if;
  raise notice 'TEST2 PASSED: seeds เป็นฉบับร่าง/ค่าทดสอบ และ hash ตรงกับเนื้อหา';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST3: anon อ่านเอกสารปัจจุบันได้ แต่เขียนหรืออ่านตารางตรงไม่ได้ (RPC-only)
-- ---------------------------------------------------------------------------
do $t$
declare
  v_docs jsonb;
begin
  perform test.as_anon();
  v_docs := public.get_current_legal_documents();
  if jsonb_array_length(v_docs) <> 3 then
    raise exception 'TEST3 FAILED: get_current_legal_documents ควรคืน 3 ประเภท';
  end if;
  if (public.get_legal_document('terms') ->> 'version')::int < 1 then
    raise exception 'TEST3 FAILED: get_legal_document terms';
  end if;
  perform test.expect_fail($$insert into public.legal_documents (doc_type, version, title, content_md, content_sha256) values ('terms', 99, 'hack', 'hack hack hack hack hack hack', 'x')$$, '42501', null);
  perform test.expect_fail($$select * from public.user_consents$$, '42501', null);
  perform test.expect_fail($$select * from public.legal_documents$$, '42501', null);
  perform test.expect_fail($$select public.accept_legal_documents('[]'::jsonb)$$, '42501', null);
  perform test.logout();
  raise notice 'TEST3 PASSED: anon อ่านเอกสารปัจจุบันได้ แต่เขียน/อ่านตารางตรงไม่ได้';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST4: เผยแพร่เอกสาร — เฉพาะแอดมิน, เวอร์ชันถัดไป, ขนาดเกิน 200 KB ถูกปฏิเสธ
-- ---------------------------------------------------------------------------
do $t$
declare
  v_res jsonb;
begin
  perform test.login_as('t43_user', true);
  perform test.expect_fail($$select public.admin_publish_legal_document('terms', 'ทดสอบ', 'เนื้อหาทดสอบสำหรับผู้ใช้ทั่วไป ต้องถูกปฏิเสธ')$$, '42501', 'FORBIDDEN');
  perform test.logout();

  perform test.login_as('t43_admin', true);
  v_res := public.admin_publish_legal_document('terms', 'ข้อกำหนดการใช้งาน ทดสอบ v2', E'﻿# ข้อกำหนด v2\r\n\r\nเนื้อหาทดสอบสำหรับเวอร์ชันที่ 2 ของข้อกำหนดการใช้งาน\r\n');
  if (v_res ->> 'version')::int <> 2 then
    raise exception 'TEST4 FAILED: เวอร์ชันที่เผยแพร่ควรเป็น 2 (ได้ %)', v_res;
  end if;
  -- ตารางไม่มีสิทธิ์ให้ client: ตรวจผ่านเจ้าของ SQL (claims เดิมยังอยู่)
  perform test.as_owner();
  if (select content_md from public.legal_documents where doc_type = 'terms' and version = 2) like '%'||chr(13)||'%' then
    raise exception 'TEST4 FAILED: ต้อง normalise CRLF -> LF';
  end if;
  perform test.as_authenticated();
  perform test.expect_fail($$select public.admin_publish_legal_document('privacy', 'ใหญ่เกิน', repeat('ก', 70000))$$, 'P0001', 'CONTENT_TOO_LARGE');
  perform test.logout();
  raise notice 'TEST4 PASSED: เผยแพร่เวอร์ชันใหม่เฉพาะแอดมิน และ normalise เนื้อหา';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST5: ผู้ใช้ที่ยังไม่ยอมรับเวอร์ชันใหม่ => needs_consent; ยอมรับเวอร์ชันเก่า => CONSENT_OUTDATED (ไม่บันทึก)
-- ---------------------------------------------------------------------------
do $t$
declare
  v_profile jsonb;
  v_uid integer := (select id from public.users where username = 't43_user');
  v_n integer;
begin
  perform test.login_as('t43_user', true);
  v_profile := public.get_my_profile();
  if (v_profile ->> 'needs_consent')::boolean is not true then
    raise exception 'TEST5 FAILED: ผู้ใช้ใหม่ควร needs_consent = true';
  end if;
  if jsonb_array_length(v_profile -> 'pending_consents') <> 2 then
    raise exception 'TEST5 FAILED: pending_consents ควรมี terms และ privacy (%)', v_profile -> 'pending_consents';
  end if;

  perform test.expect_fail($$select public.accept_legal_documents('[{"doc_type":"terms","version":1},{"doc_type":"privacy","version":1}]'::jsonb)$$, 'P0001', 'CONSENT_OUTDATED');
  perform test.as_owner();
  select count(*) into v_n from public.user_consents where user_id = v_uid;
  if v_n <> 0 then raise exception 'TEST5 FAILED: CONSENT_OUTDATED ต้องไม่บันทึกอะไรเลย'; end if;

  perform test.login_as('t43_user', true);
  v_profile := public.accept_legal_documents('[{"doc_type":"terms","version":2},{"doc_type":"privacy","version":1}]'::jsonb, 'reaccept');
  if (v_profile ->> 'needs_consent')::boolean is not false then
    raise exception 'TEST5 FAILED: หลังยอมรับเวอร์ชันปัจจุบันต้องไม่ needs_consent';
  end if;
  v_profile := public.get_my_profile();
  if (v_profile ->> 'needs_consent')::boolean is not false or jsonb_array_length(v_profile -> 'pending_consents') <> 0 then
    raise exception 'TEST5 FAILED: get_my_profile หลังยอมรับต้องไม่มีรายการค้าง';
  end if;
  perform test.logout();
  raise notice 'TEST5 PASSED: needs_consent ตามเวอร์ชันปัจจุบัน และเวอร์ชันเก่าถูกปฏิเสธโดยไม่บันทึก';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST6: ข้อมูลไม่ถูกต้อง (ซ้ำประเภท / ที่มาไม่ถูกต้อง) => VALIDATION_ERROR; get_my_consents แสดงประวัติ
-- ---------------------------------------------------------------------------
do $t$
declare
  v_mine jsonb;
begin
  perform test.login_as('t43_user', true);
  perform test.expect_fail($$select public.accept_legal_documents('[{"doc_type":"terms","version":2},{"doc_type":"terms","version":2}]'::jsonb)$$, 'P0001', 'VALIDATION_ERROR');
  perform test.expect_fail($$select public.accept_legal_documents('[{"doc_type":"terms","version":2}]'::jsonb, 'signup')$$, 'P0001', 'VALIDATION_ERROR');
  v_mine := public.get_my_consents();
  if jsonb_array_length(v_mine -> 'accepted') <> 2 or jsonb_array_length(v_mine -> 'pending') <> 0 then
    raise exception 'TEST6 FAILED: get_my_consents = %', v_mine;
  end if;
  perform test.logout();
  raise notice 'TEST6 PASSED: ตรวจข้อมูลการยอมรับและแสดงประวัติของตนเอง';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST7: svc_record_consents — signup ต้องมี terms+privacy; เวอร์ชันไม่ตรง => ไม่บันทึกอะไร; ถูกต้อง => บันทึกพร้อม sha
-- ---------------------------------------------------------------------------
do $t$
declare
  v_new integer := (select id from public.users where username = 't43_new');
  v_n integer;
begin
  perform test.as_owner();
  perform test.expect_fail($$select public.svc_record_consents($$ || v_new || $$, '[{"doc_type":"terms","version":2}]'::jsonb, 'signup', null, null)$$, 'P0001', 'CONSENT_REQUIRED');
  perform test.expect_fail($$select public.svc_record_consents($$ || v_new || $$, '[{"doc_type":"terms","version":1},{"doc_type":"privacy","version":1}]'::jsonb, 'signup', null, null)$$, 'P0001', 'CONSENT_OUTDATED');
  select count(*) into v_n from public.user_consents where user_id = v_new;
  if v_n <> 0 then raise exception 'TEST7 FAILED: การยอมรับที่ไม่ผ่านต้องไม่บันทึกอะไร'; end if;

  perform public.svc_record_consents(v_new, '[{"doc_type":"terms","version":2},{"doc_type":"privacy","version":1}]'::jsonb, 'signup', '203.0.113.7'::inet, 'UA-test');
  select count(*) into v_n from public.user_consents c
  where c.user_id = v_new and c.source = 'signup' and c.ip = '203.0.113.7'::inet
    and c.content_sha256 = (select d.content_sha256 from public.legal_documents d where d.doc_type = 'terms' and d.version = 2);
  if v_n <> 1 then raise exception 'TEST7 FAILED: ต้องบันทึก terms v2 พร้อม sha/ip'; end if;
  if (select count(*) from public.user_consents where user_id = v_new) <> 2 then
    raise exception 'TEST7 FAILED: ต้องบันทึกครบ 2 รายการ';
  end if;
  raise notice 'TEST7 PASSED: svc_record_consents ตรวจ signup/เวอร์ชัน และบันทึก sha+ip เมื่อถูกต้อง';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST8: app.require_consent() — ผู้ไม่ยอมรับถูกปฏิเสธ รวมถึงแอดมิน; ยอมรับแล้วผ่าน
-- ---------------------------------------------------------------------------
do $t$
begin
  perform test.login_as('t43_user2', true);
  perform test.expect_fail('select app.require_consent()', '42501', 'CONSENT_REQUIRED');
  perform test.logout();

  perform test.login_as('t43_admin', true);
  perform test.expect_fail('select app.require_consent()', '42501', 'CONSENT_REQUIRED');
  perform test.logout();

  perform test.login_as('t43_new', true);
  perform app.require_consent();
  perform test.logout();
  raise notice 'TEST8 PASSED: require_consent ไม่ยกเว้น admin และผ่านเมื่อยอมรับแล้ว';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST9: MOU ผู้ขาย — ต้องยอมรับ seller_mou เวอร์ชันปัจจุบันก่อนยื่นใบสมัคร; บันทึก mou_version
-- ---------------------------------------------------------------------------
do $t$
declare
  v_uid integer := (select id from public.users where username = 't43_user2');
  v_row record;
begin
  perform test.login_as('t43_user2', true);
  perform public.accept_legal_documents('[{"doc_type":"terms","version":2},{"doc_type":"privacy","version":1}]'::jsonb, 'reaccept');
  perform test.expect_fail($$select public.submit_shop_application('{"shop_name":"ร้าน t43"}'::jsonb)$$, 'P0001', 'CONSENT_REQUIRED');

  perform public.accept_legal_documents('[{"doc_type":"seller_mou","version":1}]'::jsonb, 'shop_apply');
  perform public.submit_shop_application('{"shop_name":"ร้าน t43","category":"ผัก"}'::jsonb);
  perform test.as_owner();
  select s.status, s.mou_version, s.mou_accepted_at into v_row from public.shops s where s.user_id = v_uid;
  if v_row.status <> 'pending' or v_row.mou_version <> 1 or v_row.mou_accepted_at is null then
    raise exception 'TEST9 FAILED: ร้านต้องเป็น pending พร้อม mou_version = 1 (%)', v_row;
  end if;
  raise notice 'TEST9 PASSED: ยื่นใบสมัครได้หลังยอมรับ MOU และบันทึก mou_version';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST10: registry — RPC ที่ client เรียกได้ลงทะเบียนครบ และ anon_ok ถูกต้อง
-- ---------------------------------------------------------------------------
do $t$
declare
  v_n integer;
begin
  perform test.as_owner();
  select count(*) into v_n from app.client_rpc_registry
  where sig in (
    'public.get_current_legal_documents(text[])',
    'public.get_legal_document(text,integer)',
    'public.admin_list_legal_versions(text)',
    'public.admin_publish_legal_document(text,text,text)',
    'public.accept_legal_documents(jsonb,text)',
    'public.get_my_consents()',
    'public.get_my_profile()',
    'public.submit_shop_application(jsonb)'
  );
  if v_n <> 8 then raise exception 'TEST10 FAILED: registry ต้องมี 8 รายการ (ได้ %)', v_n; end if;
  if not exists (select 1 from app.client_rpc_registry where sig = 'public.get_legal_document(text,integer)' and anon_ok) then
    raise exception 'TEST10 FAILED: get_legal_document ต้อง anon_ok';
  end if;
  if exists (select 1 from app.client_rpc_registry where sig = 'public.accept_legal_documents(jsonb,text)' and anon_ok) then
    raise exception 'TEST10 FAILED: accept_legal_documents ต้องไม่ anon_ok';
  end if;
  raise notice 'TEST10 PASSED: ลงทะเบียน RPC ของ BE-8 ครบ 8 รายการ';
end
$t$;
