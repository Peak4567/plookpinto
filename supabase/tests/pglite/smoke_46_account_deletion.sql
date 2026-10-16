-- stage: pre
-- ============================================================================
-- smoke_46_account_deletion.sql (BE-9) — ลบบัญชี: request -> admin approve -> anonymize
--   migration: 20261018000900_account_deletion.sql
--   ครอบคลุม: ยื่น/ซ้ำ/ยกเลิก/ยื่นใหม่, blockers ของ escrow (ออเดอร์ค้าง, คืนสินค้าเปิด, ชำระเงินค้าง,
--   ร้านเปิด, payout ค้าง ณ เวลาอนุมัติ), สิทธิ์ admin (ไม่อนุมัติของตนเอง, ไม่ใช่แอดมินลองดู),
--   ไม่อนุมัติ (ต้องมีหมายเหตุ), การปกปิด PII (users/shops/tickets/payments/bank/push/inbox/
--   devices/challenges/sessions) และคงหลักฐาน (orders/payments), สถานะ deleted กลับไม่ได้,
--   svc_mark_deletion_cleanup_done (service only), ทะเบียน RPC และสิทธิ์ตาราง
-- ============================================================================

set client_min_messages = notice;

-- ---------------------------------------------------------------------------
-- Fixtures (prefix pk46_)
-- ---------------------------------------------------------------------------
insert into users (username, password_hash, level, first_name, last_name, phone, address)
values
  ('pk46_admin',  'x', 'admin', 'Admin',  'Pk46', '0800004601', null),
  ('pk46_admin2', 'x', 'admin', 'Admin2', 'Pk46', '0800004602', null),
  ('pk46_clean',  'x', 'user',  'Clean',  'Pk46', '0800004603', '1 ถ.ทดสอบ'),
  ('pk46_b1',     'x', 'user',  'B1',     'Pk46', '0800004604', null),
  ('pk46_b2',     'x', 'user',  'B2',     'Pk46', '0800004605', null),
  ('pk46_b3',     'x', 'user',  'B3',     'Pk46', '0800004606', null),
  ('pk46_s1',     'x', 'user',  'S1',     'Pk46', '0800004607', null),
  ('pk46_s2',     'x', 'user',  'S2',     'Pk46', '0800004608', null),
  ('pk46_rej',    'x', 'user',  'Rej',    'Pk46', '0800004609', null),
  ('pk46_rej2',   'x', 'user',  'Rej2',   'Pk46', '0800004610', null)
on conflict do nothing;

insert into shops (user_id, shop_name, status, description, id_card_url, farmer_registration_url)
select u.id, 'pk46 shop approved', 'approved', null, null, null
  from users u
 where u.username = 'pk46_s1'
   and not exists (select 1 from shops s where s.user_id = u.id);

insert into shops (user_id, shop_name, status, description, id_card_url, farmer_registration_url)
select u.id, 'pk46 shop rejected', 'rejected', 'เบอร์ 0812345678 ที่อยู่ 1 ซ.ทดสอบ', 'private/pk46/id.jpg', 'private/pk46/farm.jpg'
  from users u
 where u.username = 'pk46_rej'
   and not exists (select 1 from shops s where s.user_id = u.id);

-- ---------------------------------------------------------------------------
-- TEST1: ยื่นคำขอ -> ยื่นซ้ำถูกปฏิเสธ -> ยกเลิก -> ยื่นใหม่ได้
-- ---------------------------------------------------------------------------
select test.login_as('pk46_clean', true);
do $t$
declare
  v jsonb;
begin
  v := public.request_account_deletion('ย้ายไปใช้บัญชีอื่น');
  if v->>'status' <> 'pending' then
    raise exception 'TEST1 FAILED: สถานะคำขอแรกไม่ใช่ pending (%)', v;
  end if;

  perform test.expect_fail($q$select public.request_account_deletion(null)$q$, 'P0001', 'DELETION_PENDING');

  v := public.get_my_deletion_request();
  if v->>'status' <> 'pending' then
    raise exception 'TEST1 FAILED: get_my_deletion_request ไม่คืน pending';
  end if;

  v := public.cancel_account_deletion_request();
  if v->>'status' <> 'cancelled' then
    raise exception 'TEST1 FAILED: ยกเลิกไม่สำเร็จ';
  end if;

  perform test.expect_fail($q$select public.cancel_account_deletion_request()$q$, 'P0001', 'NOT_FOUND');

  v := public.request_account_deletion(null);
  if v->>'status' <> 'pending' then
    raise exception 'TEST1 FAILED: ยื่นใหม่หลังยกเลิกไม่ได้';
  end if;

  perform test.expect_fail($q$select public.request_account_deletion(repeat('ก', 501))$q$, 'P0001', 'VALIDATION_ERROR');
end
$t$;

select test.as_owner();
do $t$
declare
  v_uid integer := (select id from users where username = 'pk46_clean');
  v_req uuid;
begin
  if (select count(*) from account_deletion_requests where user_id = v_uid and status = 'cancelled') <> 1 then
    raise exception 'TEST1 FAILED: ไม่พบคำขอที่ถูกยกเลิก';
  end if;
  select id into v_req from account_deletion_requests where user_id = v_uid and status = 'pending';
  if v_req is null then
    raise exception 'TEST1 FAILED: ไม่พบคำขอ pending ล่าสุด';
  end if;
  perform test.put('pk46_req_clean', v_req::text);
  raise notice 'TEST1 PASSED: ยื่น/ยื่นซ้ำถูกปฏิเสธ/ยกเลิก/ยื่นใหม่ และตรวจความยาวเหตุผล';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST2: blockers ตอนยื่นคำขอ (ออเดอร์ค้าง / คืนสินค้าเปิด / ชำระเงินค้าง / ร้านเปิด)
-- ---------------------------------------------------------------------------
select test.as_owner();
do $t$
declare
  v_b1 integer := (select id from users where username = 'pk46_b1');
  v_b2 integer := (select id from users where username = 'pk46_b2');
  v_b3 integer := (select id from users where username = 'pk46_b3');
begin
  insert into orders (order_no, user_id, subtotal, total_amount, status, delivery_method, escrow_status)
  values ('PK46-B1', v_b1, 100, 100, 'paid', 'school', 'held');

  insert into orders (order_no, user_id, subtotal, total_amount, status, delivery_method, escrow_status, return_status)
  values ('PK46-B2', v_b2, 100, 100, 'completed', 'home', 'released', 'open');

  insert into payments (user_id, amount, status, expires_at)
  values (v_b3, 100, 'pending', now() + interval '15 minutes');
end
$t$;

select test.login_as('pk46_b1', true);
do $t$
declare
  v_msg text;
begin
  v_msg := test.expect_fail($q$select public.request_account_deletion(null)$q$, 'P0001', 'DELETION_BLOCKED');
  if v_msg not like '%คำสั่งซื้อที่ยังไม่เสร็จสิ้น%' then
    raise exception 'TEST2 FAILED: ข้อความ blocker ของ ACTIVE_ORDERS ไม่ถูกต้อง: %', v_msg;
  end if;
end
$t$;

select test.login_as('pk46_b2', true);
do $t$
declare
  v_msg text;
begin
  v_msg := test.expect_fail($q$select public.request_account_deletion(null)$q$, 'P0001', 'DELETION_BLOCKED');
  if v_msg not like '%คืนสินค้าที่ยังเปิดอยู่%' then
    raise exception 'TEST2 FAILED: ข้อความ blocker ของ OPEN_RETURN ไม่ถูกต้อง: %', v_msg;
  end if;
end
$t$;

select test.login_as('pk46_b3', true);
do $t$
declare
  v_msg text;
begin
  v_msg := test.expect_fail($q$select public.request_account_deletion(null)$q$, 'P0001', 'DELETION_BLOCKED');
  if v_msg not like '%ชำระเงินที่ยังรอดำเนินการ%' then
    raise exception 'TEST2 FAILED: ข้อความ blocker ของ PENDING_PAYMENT ไม่ถูกต้อง: %', v_msg;
  end if;
end
$t$;

select test.login_as('pk46_s1', true);
do $t$
begin
  perform test.expect_fail($q$select public.request_account_deletion(null)$q$, 'P0001', 'SHOP_ACTIVE');
end
$t$;

select test.as_owner();
do $t$
begin
  raise notice 'TEST2 PASSED: blockers ตอนยื่น (ACTIVE_ORDERS, OPEN_RETURN, PENDING_PAYMENT, SHOP_ACTIVE) ปฏิเสธถูกต้อง';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST3: สิทธิ์ — ผู้ไม่ได้เข้าสู่ระบบ / ผู้ใช้ทั่วไปเรียกเมนูแอดมิน / สถานะ/ค่าพารามิเตอร์ผิด
-- ---------------------------------------------------------------------------
select test.as_anon();
do $t$
begin
  perform test.expect_fail($q$select public.request_account_deletion(null)$q$, '42501', null);
end
$t$;

select test.login_as('pk46_b1', true);
do $t$
begin
  perform test.expect_fail($q$select public.admin_list_deletion_requests()$q$, '42501', 'FORBIDDEN');
  perform test.expect_fail($q$select public.admin_process_deletion(gen_random_uuid(), 'approve', null)$q$, '42501', 'FORBIDDEN');
end
$t$;

select test.login_as('pk46_admin2', true);
do $t$
declare
  v jsonb;
begin
  v := public.admin_list_deletion_requests('pending', 50, 0);
  if jsonb_typeof(v) <> 'array' then
    raise exception 'TEST3 FAILED: admin_list_deletion_requests ไม่คืน array';
  end if;
  perform test.expect_fail($q$select public.admin_list_deletion_requests('bogus', 50, 0)$q$, 'P0001', 'VALIDATION_ERROR');
end
$t$;

select test.as_owner();
do $t$
begin
  raise notice 'TEST3 PASSED: anon/ผู้ใช้ทั่วไปถูกปฏิเสธ, แอดมินเรียกรายการได้, ตรวจสถานะกรอง';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST4: แอดมินอนุมัติคำขอของตนเองไม่ได้ (ยกเลิกเองหลังทดสอบ)
-- ---------------------------------------------------------------------------
select test.login_as('pk46_admin', true);
do $t$
declare
  v_req uuid;
begin
  perform public.request_account_deletion(null);
  v_req := (public.get_my_deletion_request()->>'id')::uuid;
  perform test.expect_fail(
    format($q$select public.admin_process_deletion(%L::uuid, 'approve', null)$q$, v_req),
    'P0001', 'CANNOT_APPROVE_SELF');
  perform public.cancel_account_deletion_request();
end
$t$;

select test.as_owner();
do $t$
begin
  raise notice 'TEST4 PASSED: แอดมินอนุมัติคำขอของตนเองไม่ได้ (CANNOT_APPROVE_SELF)';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST5: ไม่อนุมัติ (rejected) ต้องมีหมายเหตุ / อนุมัติซ้ำหลังปฏิเสธไม่ได้
-- ---------------------------------------------------------------------------
select test.login_as('pk46_rej2', true);
do $t$
begin
  perform public.request_account_deletion(null);
end
$t$;

select test.as_owner();
do $t$
declare
  v_req uuid;
begin
  select id into v_req from account_deletion_requests
   where user_id = (select id from users where username = 'pk46_rej2') and status = 'pending';
  perform test.put('pk46_req_rej2', v_req::text);
end
$t$;

select test.login_as('pk46_admin2', true);
do $t$
declare
  v_req uuid := test.get('pk46_req_rej2')::uuid;
  v jsonb;
begin
  perform test.expect_fail(
    format($q$select public.admin_process_deletion(%L::uuid, 'reject', '')$q$, v_req),
    'P0001', 'VALIDATION_ERROR');
  v := public.admin_process_deletion(v_req, 'reject', 'ยังมีข้อมูลค้างตรวจ');
  if v->>'status' <> 'rejected' then
    raise exception 'TEST5 FAILED: ปฏิเสธไม่สำเร็จ';
  end if;
  perform test.expect_fail(
    format($q$select public.admin_process_deletion(%L::uuid, 'approve', null)$q$, v_req),
    'P0001', 'INVALID_STATE');
end
$t$;

select test.as_owner();
do $t$
begin
  raise notice 'TEST5 PASSED: ปฏิเสธต้องมีหมายเหตุ และคำขอที่ตัดสินแล้วอนุมัติซ้ำไม่ได้';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST6: ผู้ขายมี payout ค้าง -> อนุมัติถูกบล็อก -> เปลี่ยนเป็น succeeded แล้วอนุมัติได้
-- ---------------------------------------------------------------------------
select test.login_as('pk46_s2', true);
do $t$
begin
  perform public.request_account_deletion(null);
end
$t$;

select test.as_owner();
do $t$
declare
  v_req uuid;
  v_s2 integer := (select id from users where username = 'pk46_s2');
  v_b3 integer := (select id from users where username = 'pk46_b3');
  v_oid integer;
begin
  select id into v_req from account_deletion_requests where user_id = v_s2 and status = 'pending';
  perform test.put('pk46_req_s2', v_req::text);

  insert into orders (order_no, user_id, subtotal, total_amount, status, delivery_method, seller_username, escrow_status)
  values ('PK46-S2', v_b3, 100, 100, 'completed', 'home', 'pk46_s2', 'released')
  returning id into v_oid;

  insert into payouts (order_id, kind, recipient_user_id, amount, status, last_error)
  values (v_oid, 'seller_payout', v_s2, 100, 'failed', 'bank timeout');
end
$t$;

select test.login_as('pk46_admin2', true);
do $t$
declare
  v_req uuid := test.get('pk46_req_s2')::uuid;
  v_msg text;
begin
  v_msg := test.expect_fail(
    format($q$select public.admin_process_deletion(%L::uuid, 'approve', null)$q$, v_req),
    'P0001', 'DELETION_BLOCKED');
  if v_msg not like '%จ่ายเงิน/คืนเงินที่ยังไม่สำเร็จ%' then
    raise exception 'TEST6 FAILED: ข้อความ PENDING_PAYOUT ไม่ถูกต้อง: %', v_msg;
  end if;
end
$t$;

select test.as_owner();
do $t$
declare
  v_req uuid := test.get('pk46_req_s2')::uuid;
begin
  update payouts set status = 'succeeded', completed_at = now()
   where recipient_user_id = (select id from users where username = 'pk46_s2');

  if (select status from account_deletion_requests where id = v_req) <> 'pending' then
    raise exception 'TEST6 FAILED: การ blocked ไม่ควรเปลี่ยนสถานะคำขอ';
  end if;
  raise notice 'TEST6 PASSED: payout failed ค้าง บล็อกการอนุมัติ และอนุมัติได้หลัง payout สำเร็จ';
end
$t$;

select test.login_as('pk46_admin2', true);
do $t$
declare
  v_req uuid := test.get('pk46_req_s2')::uuid;
  v jsonb;
begin
  v := public.admin_process_deletion(v_req, 'approve', 'ตรวจแล้ว');
  if v->>'status' <> 'approved' then
    raise exception 'TEST6 FAILED: อนุมัติ pk46_s2 ไม่สำเร็จ';
  end if;
end
$t$;

select test.as_owner();
do $t$
declare
  v_req uuid := test.get('pk46_req_s2')::uuid;
begin
  if (select status from account_deletion_requests where id = v_req) <> 'approved' then
    raise exception 'TEST6 FAILED: สถานะคำขอไม่ใช่ approved';
  end if;
  if (select status || ':' || username from users
       where id = (select user_id from account_deletion_requests where id = v_req)) <> 'deleted:deleted-' ||
     (select user_id from account_deletion_requests where id = v_req)::text then
    raise exception 'TEST6 FAILED: ผู้ขายไม่ถูกปกปิดชื่อ';
  end if;
  -- ชื่อเดิม (pk46_s2) ต้องไม่เป็นคีย์ความเป็นเจ้าของของออเดอร์อีก
  if exists (select 1 from orders where seller_username = 'pk46_s2') then
    raise exception 'TEST6 FAILED: ออเดอร์ยังผูกกับชื่อผู้ขายเดิม (ชื่อนี้จะถูกนำไปใช้ซ้ำได้)';
  end if;
  if (select count(*) from orders where order_no = 'PK46-S2' and seller_username = 'deleted-' ||
       (select user_id from account_deletion_requests where id = v_req)::text) <> 1 then
    raise exception 'TEST6 FAILED: ออเดอร์ของผู้ขายไม่ได้ย้ายไปชื่อที่ปกปิดแล้ว';
  end if;
  raise notice 'TEST6b PASSED: อนุมัติคำขอของผู้ขายหลัง payout สำเร็จ และย้ายชื่อผู้ขายออกจากออเดอร์';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST7: อนุมัติผู้ใช้ทั่วไป (pk46_clean) — ปกปิด PII และคงหลักฐาน
-- ---------------------------------------------------------------------------
-- คำขอ pending ของ pk46_clean ถูกยื่นไว้ใน TEST1 แล้ว (ไม่ยื่นซ้ำ)
select test.login_as('pk46_clean', true);

select test.as_owner();
do $t$
declare
  v_uid integer := (select id from users where username = 'pk46_clean');
  v_au uuid := (select auth_user_id from users where id = v_uid);
  v_req uuid;
  v_oid integer;
begin
  select id into v_req from account_deletion_requests where user_id = v_uid and status = 'pending';
  if v_req is distinct from test.get('pk46_req_clean')::uuid then
    raise exception 'TEST7 FAILED: คำขอ pending ของ pk46_clean ไม่ตรงกับที่ยื่นใน TEST1';
  end if;
  perform test.put('pk46_req_clean2', v_req::text);
  perform test.put('pk46_clean_au', v_au::text);
  perform test.put('pk46_clean_uid', v_uid::text);

  insert into user_bank_accounts (user_id, bank_code, account_no, account_name)
  values (v_uid, 'KBANK', '0123456789', 'Clean Pk46');

  insert into push_tokens (user_id, token, platform)
  values (v_uid, 'pk46-token-clean', 'android');

  insert into notification_outbox (user_id, kind, title, body)
  values (v_uid, 'test_kind', 'หัวข้อ', 'เนื้อหา');

  insert into inbox_messages (user_id, audience, kind, title, body, source)
  values (v_uid, 'user', 'test_kind', 'หัวข้อ', 'เนื้อหา', 'system');

  insert into orders (order_no, user_id, subtotal, total_amount, status, delivery_method, shipping_address, escrow_status)
  values ('PK46-C1', v_uid, 100, 100, 'completed', 'home', 'บ้านเลขที่ 99 ซอยลับ', 'released')
  returning id into v_oid;

  insert into payments (user_id, amount, status, expires_at, paid_at, raw_last_response)
  values (v_uid, 100, 'paid', now() - interval '1 hour', now() - interval '1 hour', '{"payer_name":"Clean Pk46"}');

  insert into tickets (ticket_no, user_id, type, subject, message, status)
  values ('PK46-TK1', v_uid, 'other', 'เรื่องลับ', 'ข้อความลับ', 'resolved');

  perform public.svc_trusted_device_issue(v_uid, repeat('a', 64), 'iPhone ของ clean');

  insert into private.auth_challenges (auth_user_id, purpose, email)
  values (v_au, 'login', 'pk46_clean@example.test');

  perform test.put('pk46_clean_oid', v_oid::text);
  raise notice 'TEST7 setup ok';
end
$t$;

select test.login_as('pk46_admin2', true);
do $t$
declare
  v_req uuid := test.get('pk46_req_clean2')::uuid;
  v jsonb;
begin
  v := public.admin_process_deletion(v_req, 'approve', 'ตรวจแล้ว');
  if v->>'status' <> 'approved' or (v->>'cleanup_pending')::boolean is not true then
    raise exception 'TEST7 FAILED: ผลการอนุมัติไม่ถูกต้อง (%)', v;
  end if;
end
$t$;

select test.as_owner();
do $t$
declare
  -- หลังอนุมัติ username ถูกเปลี่ยนเป็น deleted-<id> จึงใช้ id ที่เก็บไว้
  v_uid integer := test.get('pk46_clean_uid')::integer;
  v_au uuid := test.get('pk46_clean_au')::uuid;
  v_req uuid := test.get('pk46_req_clean2')::uuid;
  v_u users%rowtype;
begin
  select * into v_u from users where id = v_uid;
  if v_u.status <> 'deleted' or v_u.level <> 'user' or v_u.deleted_at is null then
    raise exception 'TEST7 FAILED: สถานะ/ระดับ/deleted_at ของผู้ใช้ไม่ถูกต้อง (status=%, level=%, deleted_at=%)',
      v_u.status, v_u.level, v_u.deleted_at;
  end if;
  if v_u.username <> 'deleted-' || v_uid::text or v_u.email is not null or v_u.first_name is not null
     or v_u.phone is not null or v_u.address is not null or v_u.password_hash is not null
     or v_u.auth_user_id is not null then
    raise exception 'TEST7 FAILED: PII ของผู้ใช้ยังไม่ถูกปกปิด';
  end if;

  if (select count(*) from user_bank_accounts where user_id = v_uid) <> 0 then
    raise exception 'TEST7 FAILED: บัญชีธนาคารยังไม่ถูกลบ';
  end if;
  if (select count(*) from push_tokens where user_id = v_uid) <> 0
     or (select count(*) from notification_outbox where user_id = v_uid) <> 0
     or (select count(*) from inbox_messages where user_id = v_uid) <> 0 then
    raise exception 'TEST7 FAILED: push/outbox/inbox ของผู้ใช้ยังเหลืออยู่';
  end if;
  if (select count(*) from private.auth_challenges where auth_user_id = v_au) <> 0 then
    raise exception 'TEST7 FAILED: auth_challenges (มีอีเมล) ยังเหลืออยู่';
  end if;
  if (select count(*) from private.trusted_devices where user_id = v_uid and revoked_at is not null and label is null) <> 1 then
    raise exception 'TEST7 FAILED: อุปกรณ์ที่เชื่อถือยังไม่ถูกเพิกถอน/ล้าง label';
  end if;
  if (select count(*) from auth.sessions where user_id = v_au) <> 0 then
    raise exception 'TEST7 FAILED: เซสชันยังไม่ถูกเพิกถอน';
  end if;

  if (select shipping_address from orders where order_no = 'PK46-C1') <> '[ลบตามคำขอเจ้าของข้อมูล]' then
    raise exception 'TEST7 FAILED: ที่อยู่จัดส่งยังไม่ถูกปกปิด';
  end if;
  if (select count(*) from orders where order_no = 'PK46-C1' and status = 'completed') <> 1 then
    raise exception 'TEST7 FAILED: ออเดอร์ (หลักฐาน) ถูกแก้/ลบ';
  end if;
  if (select raw_last_response from payments where user_id = v_uid) is not null then
    raise exception 'TEST7 FAILED: raw_last_response ของการชำระเงินยังไม่ถูกปกปิด';
  end if;
  if (select count(*) from payments where user_id = v_uid and status = 'paid') <> 1 then
    raise exception 'TEST7 FAILED: แถวการชำระเงินหายไป';
  end if;
  if (select subject || '|' || message from tickets where user_id = v_uid) <> '[ลบ]|[ลบตามคำขอเจ้าของข้อมูล]' then
    raise exception 'TEST7 FAILED: ข้อความตั๋วยังไม่ถูกปกปิด';
  end if;

  if (select auth_user_id from account_deletion_requests where id = v_req) is distinct from v_au then
    raise exception 'TEST7 FAILED: snapshot auth_user_id ของคำขอไม่ถูกต้อง';
  end if;
  if (select status || ':' || coalesce(cleanup_done_at::text, 'null') from account_deletion_requests where id = v_req)
     <> 'approved:null' then
    raise exception 'TEST7 FAILED: สถานะคำขอหลังอนุมัติไม่ถูกต้อง';
  end if;

  if exists (
    select 1 from audit_log a
     where a.action = 'account.deleted' and a.entity_id = v_uid::text
       and a.details::text like '%@%'
  ) then
    raise exception 'TEST7 FAILED: audit มีอีเมลรั่ว';
  end if;

  raise notice 'TEST7 PASSED: อนุมัติแล้วปกปิด PII (users/bank/push/inbox/challenge/device/session/ที่อยู่/ตั๋ว/raw) และคงออเดอร์/การชำระเงิน';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST8: ผู้ใช้ที่ลบแล้วกลับมาใช้งานไม่ได้ (trigger + admin_set_user_status)
-- ---------------------------------------------------------------------------
select test.login_as('pk46_admin2', true);
do $t$
declare
  v_uid integer := test.get('pk46_clean_uid')::integer;
begin
  perform test.expect_fail(format($q$select public.admin_set_user_status(%s, 'active', null, false)$q$, v_uid), 'P0001', 'INVALID_STATE');
  perform test.expect_fail(format($q$select public.admin_set_user_status(%s, 'suspended', null, false)$q$, v_uid), 'P0001', 'INVALID_STATE');
  perform test.expect_fail(format($q$select public.admin_set_user_status(%s, 'deleted', null, false)$q$, v_uid), 'P0001', 'VALIDATION_ERROR');
end
$t$;

select test.as_owner();
do $t$
declare
  v_uid integer := test.get('pk46_clean_uid')::integer;
begin
  perform test.expect_fail(format($q$update public.users set status = 'active' where id = %s$q$, v_uid), 'P0001', 'INVALID_STATE');
  raise notice 'TEST8 PASSED: บัญชีที่ลบแล้วเปิดกลับไม่ได้ (trigger + admin_set_user_status)';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST9: ร้านค้าที่ปิด (rejected) ถูกปกปิด PII ตอนอนุมัติ (pk46_rej)
-- ---------------------------------------------------------------------------
select test.login_as('pk46_rej', true);
do $t$
begin
  perform public.request_account_deletion(null);
end
$t$;

select test.as_owner();
do $t$
declare
  v_uid integer := (select id from users where username = 'pk46_rej');
  v_req uuid;
begin
  select id into v_req from account_deletion_requests where user_id = v_uid and status = 'pending';
  perform test.put('pk46_req_rej', v_req::text);
end
$t$;

select test.login_as('pk46_admin2', true);
do $t$
begin
  perform public.admin_process_deletion(test.get('pk46_req_rej')::uuid, 'approve', null);
end
$t$;

select test.as_owner();
do $t$
declare
  v_uid integer := (select user_id from account_deletion_requests where id = test.get('pk46_req_rej')::uuid);
  v_shop shops%rowtype;
begin
  select * into v_shop from shops where user_id = v_uid;
  if v_shop.shop_name <> 'ร้านที่ถูกลบ' or v_shop.description is not null
     or v_shop.id_card_url is not null or v_shop.farmer_registration_url is not null then
    raise exception 'TEST9 FAILED: PII ของร้านยังไม่ถูกปกปิด';
  end if;
  if v_shop.status <> 'rejected' then
    raise exception 'TEST9 FAILED: สถานะร้านไม่ควรเปลี่ยน';
  end if;
  raise notice 'TEST9 PASSED: ปกปิดชื่อร้าน/คำอธิบาย/เอกสารร้าน (สถานะร้านคงเดิม)';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST10: svc_mark_deletion_cleanup_done — service only, idempotent
-- ---------------------------------------------------------------------------
select test.as_owner();
do $t$
declare
  v_req uuid := test.get('pk46_req_clean2')::uuid;
  v jsonb;
begin
  v := public.svc_mark_deletion_cleanup_done(v_req);
  if v->>'cleanup_done_at' is null then
    raise exception 'TEST10 FAILED: ไม่ได้บันทึก cleanup_done_at';
  end if;
  v := public.svc_mark_deletion_cleanup_done(v_req);
  if v->>'request_id' <> v_req::text then
    raise exception 'TEST10 FAILED: เรียกซ้ำไม่คืนผลเดิม';
  end if;
  perform test.expect_fail(format($q$select public.svc_mark_deletion_cleanup_done(%L::uuid)$q$, test.get('pk46_req_rej2')::uuid), 'P0001', 'NOT_FOUND');
end
$t$;

select test.login_as('pk46_admin2', true);
do $t$
begin
  perform test.expect_fail(format($q$select public.svc_mark_deletion_cleanup_done(%L::uuid)$q$, test.get('pk46_req_clean2')::uuid), '42501', null);
end
$t$;

select test.as_owner();
do $t$
begin
  raise notice 'TEST10 PASSED: svc_mark_deletion_cleanup_done ทำงานเฉพาะ service role และเรียกซ้ำได้';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST11: ทะเบียน RPC, สิทธิ์ฟังก์ชัน/ตาราง, RLS, และ constraint สถานะ
-- ---------------------------------------------------------------------------
select test.as_owner();
do $t$
declare
  v_sig text;
begin
  if (select count(*) from app.client_rpc_registry where sig in (
        'public.request_account_deletion(text)',
        'public.cancel_account_deletion_request()',
        'public.get_my_deletion_request()',
        'public.admin_list_deletion_requests(text,integer,integer)',
        'public.admin_process_deletion(uuid,text,text)')) <> 5 then
    raise exception 'TEST11 FAILED: ทะเบียน RPC ของ BE-9 ไม่ครบ 5 รายการ';
  end if;

  foreach v_sig in array array[
    'public.request_account_deletion(text)',
    'public.cancel_account_deletion_request()',
    'public.get_my_deletion_request()',
    'public.admin_list_deletion_requests(text,integer,integer)',
    'public.admin_process_deletion(uuid,text,text)'
  ] loop
    if not has_function_privilege('authenticated', v_sig, 'EXECUTE') then
      raise exception 'TEST11 FAILED: authenticated เรียก % ไม่ได้', v_sig;
    end if;
    if has_function_privilege('anon', v_sig, 'EXECUTE') then
      raise exception 'TEST11 FAILED: anon เรียก % ได้ (ต้องไม่ได้)', v_sig;
    end if;
  end loop;

  if has_function_privilege('authenticated', 'public.svc_mark_deletion_cleanup_done(uuid)', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.svc_mark_deletion_cleanup_done(uuid)', 'EXECUTE') then
    raise exception 'TEST11 FAILED: svc_mark_deletion_cleanup_done ต้องเป็น service_role เท่านั้น';
  end if;

  if has_table_privilege('authenticated', 'public.account_deletion_requests', 'SELECT')
     or has_table_privilege('anon', 'public.account_deletion_requests', 'SELECT') then
    raise exception 'TEST11 FAILED: ตาราง account_deletion_requests ไม่ควรมีสิทธิ์ให้ client';
  end if;

  if not exists (select 1 from pg_class where oid = 'public.account_deletion_requests'::regclass and relrowsecurity) then
    raise exception 'TEST11 FAILED: ไม่ได้เปิด RLS ของ account_deletion_requests';
  end if;

  if (select pg_get_constraintdef(oid) from pg_constraint where conname = 'users_status_chk') not like '%deleted%' then
    raise exception 'TEST11 FAILED: users_status_chk ไม่รวม deleted';
  end if;

  if not exists (select 1 from pg_trigger where tgname = 'users_block_deleted_change') then
    raise exception 'TEST11 FAILED: ไม่มี trigger users_block_deleted_change';
  end if;

  raise notice 'TEST11 PASSED: ทะเบียน RPC 5 รายการ, สิทธิ์ฟังก์ชัน/ตาราง, RLS, constraint status = deleted';
end
$t$;
