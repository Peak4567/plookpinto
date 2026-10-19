-- stage: pre
-- ============================================================================
-- smoke_21_identity_wrappers.sql
-- ทดสอบ wrapper ที่ไม่รับ p_user_id (WP-2/WP-3: 20261017000300, …000400)
--   * identity spoofing เป็นไปไม่ได้: ผู้ใช้ A ทำได้เฉพาะกับข้อมูลของ A
--   * ไม่มี session 2FA => 28000
--   * create_order ปฏิเสธสินค้าที่ยังไม่อนุมัติ, get_payment เฉพาะเจ้าของ
--   * get_seller_orders เฉพาะร้านของตนเอง, ผู้ขายคนอื่นยืนยันคำสั่งไม่ได้
--   * บัญชีธนาคาร: เฉพาะเจ้าของ, ต้อง step-up, audit (เลขท้าย 4 หลัก), โควตา 5 ครั้ง/วัน
--   * เมทริกซ์ staff / admin, ห้ามเปลี่ยนสิทธิ์ของตนเอง
--   * ledger ของสต็อก: cancel_restock / return_restock พร้อม order_id
-- Fixtures: t21_ prefix. ทดสอบก่อน cutover (stage pre) — ใช้เฉพาะ wrapper
-- ============================================================================

set client_min_messages = notice;

insert into public.users (username, level, first_name) values
  ('t21_buyer',   'user',  'Buyer'),
  ('t21_buyer2',  'user',  'Buyer2'),
  ('t21_seller1', 'user',  'Seller1'),
  ('t21_seller2', 'user',  'Seller2'),
  ('t21_staff',   'staff', 'Staff'),
  ('t21_admin',   'admin', 'Admin'),
  ('t21_admin2',  'admin', 'Admin2');

insert into public.products (name, price, stock, status, added_by) values
  ('t21_p1',      100, 20, 'อนุมัติ',  't21_seller1'),
  ('t21_p2',       50, 10, 'อนุมัติ',  't21_seller2'),
  ('t21_pending',  10,  5, 'รออนุมัติ', 't21_seller1');

-- บัญชีรับเงินของผู้ขาย: ตั้งผ่าน overload เดิม (เจ้าของ) เพราะ wrapper ต้อง step-up
select public.upsert_my_bank_account(
  p_user_id => (select id from public.users where username = 't21_seller1'),
  p_bank_code => 'KBANK', p_account_no => '1111111111', p_account_name => 'Seller One');
select public.upsert_my_bank_account(
  p_user_id => (select id from public.users where username = 't21_seller2'),
  p_bank_code => 'SCB', p_account_no => '3333333333', p_account_name => 'Seller Two');

-- ---------------------------------------------------------------------------
-- BE-5: create_order (wrapper) ต้องยอมรับเอกสารปัจจุบันก่อน (app.require_consent) — ผู้ซื้อยอมรับทั้งหมดก่อนสั่งซื้อ
do $t$
declare
  v_items jsonb;
  v_user text;
begin
  foreach v_user in array array['t21_buyer', 't21_buyer2'] loop
    perform test.login_as(v_user, true);
    select jsonb_agg(jsonb_build_object('doc_type', d ->> 'doc_type', 'version', (d ->> 'version')::int))
      into v_items
    from jsonb_array_elements(public.get_current_legal_documents()) d;
    perform public.accept_legal_documents(v_items, 'reaccept');
  end loop;
  perform test.logout();
end
$t$;

-- Fixture: คำสั่งซื้อ 3 รายการ (ผ่าน wrapper ของผู้ซื้อ)
--   A: buyer ซื้อ p1 จาก seller1 (school, 200)  B: buyer2 ซื้อ p2 จาก seller2 (home, 100)
--   C: buyer ซื้อ p1 (school) — ใช้ทดสอบ cancel
--   D: buyer ซื้อ p1 (school) — ใช้ทดสอบ flow ถึงรับของ
-- ---------------------------------------------------------------------------
do $t$
declare
  v_res json;
  v_p1 integer := (select id from products where name = 't21_p1');
  v_p2 integer := (select id from products where name = 't21_p2');
begin
  perform test.login_as('t21_buyer', true);
  v_res := public.create_order(('[{"product_id": ' || v_p1 || ', "qty": 2}]')::jsonb);
  perform test.put('oA', v_res->'orders'->0->>'id');
  perform test.put('pA', v_res->'payment'->>'id');
  v_res := public.create_order(('[{"product_id": ' || v_p1 || ', "qty": 1}]')::jsonb);
  perform test.put('oC', v_res->'orders'->0->>'id');
  v_res := public.create_order(('[{"product_id": ' || v_p1 || ', "qty": 1}]')::jsonb);
  perform test.put('oD', v_res->'orders'->0->>'id');
  perform test.put('pD', v_res->'payment'->>'id');

  perform test.login_as('t21_buyer2', true);
  v_res := public.create_order(('[{"product_id": ' || v_p2 || ', "qty": 1}]')::jsonb,
                               null, 'บ้านทดสอบ 21', 'home');
  perform test.put('oB', v_res->'orders'->0->>'id');
  perform test.put('pB', v_res->'payment'->>'id');
  perform test.logout();
  raise notice 'FIXTURE t21: สร้างคำสั่งซื้อ A,B,C,D แล้ว';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST1: spoofing — buyer2 เรียก wrapper ได้เฉพาะข้อมูลของตนเอง (ไม่เห็นบัญชีของ seller1)
-- ---------------------------------------------------------------------------
do $t$
declare
  v_bank text;
begin
  perform test.login_as('t21_buyer2', true);
  v_bank := public.get_my_bank_account()::text;
  if v_bank like '%1111111111%' or v_bank like '%3333333333%' then
    raise exception 'TEST1 FAILED: buyer2 เห็นบัญชีธนาคารของผู้ขาย: %', v_bank;
  end if;
  perform test.logout();
  raise notice 'TEST1 PASSED: get_my_bank_account คืนเฉพาะข้อมูลของผู้เรียก (ไม่มีบัญชีผู้ขาย)';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST2: ไม่มี session 2FA => wrapper ทุกตัวปฏิเสธด้วย 28000
-- ---------------------------------------------------------------------------
do $t$
begin
  perform test.login_as('t21_buyer', false);
  perform test.expect_fail('select public.get_my_bank_account()', '28000', 'NOT_AUTHENTICATED');
  perform test.expect_fail('select public.get_seller_orders()', '28000', 'NOT_AUTHENTICATED');
  perform test.expect_fail('select public.create_order(''[]''::jsonb)', '28000', 'NOT_AUTHENTICATED');
  perform test.logout();
  raise notice 'TEST2 PASSED: ไม่มี session 2FA => 28000 NOT_AUTHENTICATED';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST3: create_order ปฏิเสธสินค้าที่ยังไม่อนุมัติ (PRODUCT_NOT_APPROVED)
-- ---------------------------------------------------------------------------
do $t$
declare
  v_pending integer := (select id from products where name = 't21_pending');
begin
  perform test.login_as('t21_buyer', true);
  perform test.expect_fail(
    format('select public.create_order(%L::jsonb)', '[{"product_id": ' || v_pending || ', "qty": 1}]'),
    'P0001', 'PRODUCT_NOT_APPROVED');
  perform test.logout();
  raise notice 'TEST3 PASSED: create_order ปฏิเสธสินค้าที่ยังไม่อนุมัติ (PRODUCT_NOT_APPROVED)';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST4: ผู้ขายคนอื่นยืนยันคำสั่งไม่ได้; ผู้ขายตัวจริงยืนยันได้
-- ---------------------------------------------------------------------------
do $t$
declare
  v_oa integer := test.get('oA')::integer;
  v_status text;
begin
  perform test.as_owner();
  perform public.confirm_payment(test.get('pA')::integer, 200, 'REF-A', '{"test":true}'::jsonb);
  perform public.confirm_payment(test.get('pB')::integer, 100, 'REF-B', '{"test":true}'::jsonb);
  perform test.login_as('t21_seller2', true);
  perform test.expect_fail(format('select public.seller_confirm_order(%s)', v_oa));
  perform test.login_as('t21_seller1', true);
  perform public.seller_confirm_order(v_oa);
  perform test.as_owner();
  select status into v_status from orders where id = v_oa;
  if v_status is distinct from 'preparing' then
    raise exception 'TEST4 FAILED: สถานะหลังผู้ขายยืนยัน % (คาดว่า preparing)', v_status;
  end if;
  perform test.logout();
  raise notice 'TEST4 PASSED: ผู้ขายคนอื่นยืนยันไม่ได้; ผู้ขายเจ้าของยืนยันได้ (preparing)';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST5: get_payment เฉพาะเจ้าของการชำระเงิน (มี order_nos สำหรับแอป)
-- ---------------------------------------------------------------------------
do $t$
declare
  v_json jsonb;
  v_order_no text := 'ORD-' || lpad(test.get('oA'), 5, '0');
begin
  perform test.login_as('t21_buyer2', true);
  perform test.expect_fail(format('select public.get_payment(%s)', test.get('pA')));
  perform test.login_as('t21_buyer', true);
  v_json := public.get_payment(test.get('pA')::integer)::jsonb;
  if not (v_json -> 'order_nos') @> to_jsonb(v_order_no) then
    raise exception 'TEST5 FAILED: get_payment ไม่มี order_nos ของคำสั่งซื้อ % (%)', v_order_no, v_json;
  end if;
  perform test.logout();
  raise notice 'TEST5 PASSED: get_payment เจ้าของเท่านั้น และมี order_nos';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST6: spoofing คืนสินค้า — buyer2 ขอคืนคำสั่งของ buyer ไม่ได้
-- ---------------------------------------------------------------------------
do $t$
begin
  perform test.login_as('t21_buyer2', true);
  perform test.expect_fail(format('select public.request_return(%s, %L)', test.get('oA'), 'ไม่ใช่ของฉัน'));
  perform test.logout();
  raise notice 'TEST6 PASSED: buyer2 ขอคืนคำสั่งของ buyer ไม่ได้';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST7: get_seller_orders() คืนเฉพาะร้านของผู้เรียก (จาก JWT)
-- ---------------------------------------------------------------------------
do $t$
declare
  v_a text := 'ORD-' || lpad(test.get('oA'), 5, '0');
  v_b text := 'ORD-' || lpad(test.get('oB'), 5, '0');
  v_s1 text;
  v_s2 text;
begin
  perform test.login_as('t21_seller1', true);
  v_s1 := public.get_seller_orders()::text;
  perform test.login_as('t21_seller2', true);
  v_s2 := public.get_seller_orders()::text;
  perform test.logout();
  if v_s1 not like '%' || v_a || '%' or v_s1 like '%' || v_b || '%' then
    raise exception 'TEST7 FAILED: seller1 เห็นรายการไม่ถูกต้อง: %', v_s1;
  end if;
  if v_s2 not like '%' || v_b || '%' or v_s2 like '%' || v_a || '%' then
    raise exception 'TEST7 FAILED: seller2 เห็นรายการไม่ถูกต้อง: %', v_s2;
  end if;
  raise notice 'TEST7 PASSED: get_seller_orders() คืนเฉพาะคำสั่งของร้านผู้เรียก';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST8: บัญชีธนาคาร — ไม่มี step-up => STEP_UP_REQUIRED
-- ---------------------------------------------------------------------------
do $t$
begin
  perform test.login_as('t21_buyer2', true);
  perform test.expect_fail(
    'select public.upsert_my_bank_account(''KBANK'', ''2222333344'', ''Buyer Two'')',
    'P0001', 'STEP_UP_REQUIRED');
  perform test.logout();
  raise notice 'TEST8 PASSED: เปลี่ยนบัญชีรับเงินโดยไม่ step-up => STEP_UP_REQUIRED';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST9: บัญชีธนาคาร — step-up แล้ว: กระทบเฉพาะผู้เรียก, audit เก็บเลขท้าย 4 หลักเท่านั้น
-- ---------------------------------------------------------------------------
do $t$
declare
  v_b2 integer := (select id from users where username = 't21_buyer2');
  v_n integer;
  v_sid uuid;
begin
  v_sid := test.login_as('t21_buyer2', true);
  perform test.as_owner();
  perform public.svc_step_up_grant(v_b2, 'bank_account', v_sid);
  perform test.as_authenticated();
  perform public.upsert_my_bank_account('KBANK', '2222333344', 'Buyer Two');
  if public.get_my_bank_account()::text not like '%2222333344%' then
    raise exception 'TEST9 FAILED: เจ้าของไม่เห็นบัญชีที่เพิ่งตั้ง';
  end if;
  perform test.as_owner();
  select count(*) into v_n from user_bank_accounts where user_id = (select id from users where username = 't21_seller1') and account_no = '1111111111';
  if v_n <> 1 then raise exception 'TEST9 FAILED: บัญชีของผู้ขายถูกเปลี่ยนโดยผู้อื่น'; end if;
  select count(*) into v_n from audit_log
   where action = 'bank_account.changed' and entity_id = v_b2::text and details ->> 'new_last4' = '3344';
  if v_n < 1 then raise exception 'TEST9 FAILED: ไม่มี audit bank_account.changed'; end if;
  select count(*) into v_n from audit_log where details::text like '%2222333344%';
  if v_n <> 0 then raise exception 'TEST9 FAILED: audit มีเลขบัญชีเต็ม'; end if;
  raise notice 'TEST9 PASSED: บัญชีกระทบเฉพาะเจ้าของ, audit เก็บเลขท้าย 4 หลักเท่านั้น';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST10: โควตาเปลี่ยนบัญชี 5 ครั้งต่อวัน (ครั้งที่ 6 => RATE_LIMITED)
-- ---------------------------------------------------------------------------
do $t$
declare
  v_b2 integer := (select id from users where username = 't21_buyer2');
  i integer;
  v_sid uuid;
begin
  v_sid := test.login_as('t21_buyer2', true);
  -- สำเร็จไปแล้ว 1 ครั้งใน TEST9; เพิ่มอีก 4 ครั้งให้ครบ 5
  for i in 1..4 loop
    perform test.as_owner();
    perform public.svc_step_up_grant(v_b2, 'bank_account', v_sid);
    perform test.as_authenticated();
    perform public.upsert_my_bank_account('KBANK', '22223333' || lpad(i::text, 2, '0'), 'Buyer Two');
  end loop;
  perform test.as_owner();
  perform public.svc_step_up_grant(v_b2, 'bank_account', v_sid);
  perform test.as_authenticated();
  perform test.expect_fail(
    'select public.upsert_my_bank_account(''KBANK'', ''9999999999'', ''Buyer Two'')',
    'P0001', 'RATE_LIMITED');
  perform test.logout();
  raise notice 'TEST10 PASSED: เปลี่ยนบัญชีได้ 5 ครั้งต่อวัน ครั้งที่ 6 ถูกปฏิเสธ (RATE_LIMITED)';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST11: เมทริกซ์ staff gate (get_pickup_orders) และ admin gate (admin_list_payouts)
-- ---------------------------------------------------------------------------
do $t$
begin
  perform test.login_as('t21_buyer', true);
  perform test.expect_fail('select public.get_pickup_orders()', '42501', 'FORBIDDEN');
  perform test.expect_fail('select public.admin_list_payouts()', '42501', 'FORBIDDEN');

  perform test.login_as('t21_staff', true);
  perform public.get_pickup_orders();
  perform test.expect_fail('select public.admin_list_payouts()', '42501', 'FORBIDDEN');

  perform test.login_as('t21_admin', true);
  perform public.get_pickup_orders();
  perform public.admin_list_payouts();
  perform test.logout();
  raise notice 'TEST11 PASSED: staff gate (user ถูกปฏิเสธ, staff/admin ผ่าน), admin gate (staff ถูกปฏิเสธ)';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST12: admin_set_user_level — ห้ามเปลี่ยนสิทธิ์ตนเอง; admin คนอื่นเปลี่ยนได้; user เรียกไม่ได้
-- ---------------------------------------------------------------------------
do $t$
declare
  v_admin integer := (select id from users where username = 't21_admin');
  v_admin2 integer := (select id from users where username = 't21_admin2');
  v_level text;
begin
  perform test.login_as('t21_admin', true);
  perform test.expect_fail(format('select public.admin_set_user_level(%s, %L)', v_admin, 'user'), '42501', 'SELF_LEVEL_CHANGE');
  perform public.admin_set_user_level(v_admin2, 'user');
  perform test.as_owner();
  select level::text into v_level from users where id = v_admin2;
  if v_level <> 'user' then raise exception 'TEST12 FAILED: admin2 ยังเป็น %', v_level; end if;
  perform test.as_authenticated();
  perform public.admin_set_user_level(v_admin2, 'admin');
  perform test.login_as('t21_buyer', true);
  perform test.expect_fail(format('select public.admin_set_user_level(%s, %L)', v_admin2, 'user'), '42501', 'FORBIDDEN');
  perform test.logout();
  raise notice 'TEST12 PASSED: admin เปลี่ยนสิทธิ์ตนเองไม่ได้ (SELF_LEVEL_CHANGE); admin อื่นเปลี่ยนได้; user เรียกไม่ได้';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST13: คืนสินค้าแบบ refund => ledger reason = return_restock พร้อม order_id
-- ---------------------------------------------------------------------------
do $t$
declare
  v_ob integer := test.get('oB')::integer;
  v_p2 integer := (select id from products where name = 't21_p2');
  v_n integer;
begin
  perform test.as_owner();
  perform test.login_as('t21_seller2', true);
  perform public.seller_confirm_order(v_ob);
  perform test.as_owner();
  perform public.mark_order_handed_to_carrier(v_ob, 'EE' || lpad(v_ob::text, 9, '0') || 'TH', 'thailand_post');

  perform test.login_as('t21_buyer2', true);
  perform public.request_return(v_ob, 'สินค้าชำรุด');
  perform test.login_as('t21_admin', true);
  perform public.admin_resolve_return(v_ob, 'refund', 'ตรวจแล้ว');
  perform test.as_owner();
  select count(*) into v_n from stock_movements
   where order_id = v_ob and product_id = v_p2 and reason = 'return_restock';
  if v_n < 1 then raise exception 'TEST13 FAILED: ไม่มี ledger return_restock ของคำสั่ง %', v_ob; end if;
  raise notice 'TEST13 PASSED: admin_resolve_return(refund) บันทึก ledger reason=return_restock พร้อม order_id';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST14: ยกเลิกคำสั่งที่ยังไม่ชำระ (staff) => ledger reason = cancel_restock พร้อม order_id
-- ---------------------------------------------------------------------------
do $t$
declare
  v_oc integer := test.get('oC')::integer;
  v_p1 integer := (select id from products where name = 't21_p1');
  v_n integer;
begin
  perform test.login_as('t21_staff', true);
  perform public.cancel_order(v_oc, 'ทดสอบยกเลิก');
  perform test.as_owner();
  select count(*) into v_n from stock_movements
   where order_id = v_oc and product_id = v_p1 and reason = 'cancel_restock';
  if v_n < 1 then raise exception 'TEST14 FAILED: ไม่มี ledger cancel_restock ของคำสั่ง %', v_oc; end if;
  raise notice 'TEST14 PASSED: cancel_order คืนสต็อกและบันทึก ledger cancel_restock พร้อม order_id';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST15: flow ถึงรับของผ่าน wrapper ทั้งหมด (ผู้ซื้อ->ยืนยันชำระ->ผู้ขาย->ส่ง->เจ้าหน้าที่รับ)
-- ---------------------------------------------------------------------------
do $t$
declare
  v_od integer := test.get('oD')::integer;
  v_status text;
  v_escrow text;
begin
  perform test.as_owner();
  perform public.confirm_payment(test.get('pD')::integer, 100, 'REF-D', '{"test":true}'::jsonb);
  perform test.login_as('t21_seller1', true);
  perform public.seller_confirm_order(v_od);
  perform public.seller_mark_dropoff(v_od);
  perform test.login_as('t21_staff', true);
  perform public.staff_receive_order(v_od);
  perform test.as_owner();
  select status, escrow_status into v_status, v_escrow from orders where id = v_od;
  if v_status <> 'ready_for_pickup' or v_escrow <> 'released' then
    raise exception 'TEST15 FAILED: สถานะ % / escrow % (คาดว่า ready_for_pickup / released)', v_status, v_escrow;
  end if;
  perform test.logout();
  raise notice 'TEST15 PASSED: flow โรงเรียนผ่าน wrapper ครบ (ready_for_pickup, escrow released)';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST16: wrapper ที่รับ id ของคนอื่น (staff/admin) ไม่ได้เมื่อไม่มีสิทธิ์ (กันการปลอมตัว)
-- ---------------------------------------------------------------------------
do $t$
begin
  perform test.login_as('t21_seller1', true);
  perform test.expect_fail('select public.get_pickup_orders()', '42501', 'FORBIDDEN');
  perform test.expect_fail('select public.staff_receive_order(1)', '42501', 'FORBIDDEN');
  perform test.logout();
  raise notice 'TEST16 PASSED: ผู้ขายเรียกฟังก์ชันเจ้าหน้าที่ไม่ได้ (42501)';
end
$t$;
