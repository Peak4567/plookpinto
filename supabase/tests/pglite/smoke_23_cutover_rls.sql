-- stage: cutover
-- ============================================================================
-- smoke_23_cutover_rls.sql
-- ทดสอบผลของ supabase/cutover/20261017000900_auth_cutover_rls.sql (WP-5)
--   * anon / authenticated / admin / ไม่มี session: RLS + column grants
--   * password_hash ไม่ถูกอ่านได้, wallet_balance/auth_user_id ไม่ถูกอ่านได้
--   * เงิน/บัญชี/สต็อก: ไม่มีสิทธิ์ client, RLS ของ orders/order_items/tickets/messages
--   * products: เจ้าของ insert (added_by ถูกบังคับ), ห้ามแก้ stock/status
--   * RPC แบบรับ p_user_id ไม่ถูกเรียกได้จาก client; wrapper และ svc_* ถูกต้อง
--   * บัญชีธนาคาร: เฉพาะเจ้าของ/แอดมิน; system_settings CHECK; storage uploads ปิดการเขียน
-- Fixtures: t23_ prefix
-- ============================================================================

set client_min_messages = notice;

insert into public.users (username, level, first_name, phone) values
  ('t23_buyer',   'user',  'Buyer',   '0811111111'),
  ('t23_buyer2',  'user',  'Buyer2',  '0822222222'),
  ('t23_seller1', 'user',  'Seller1', '0833333333'),
  ('t23_seller2', 'user',  'Seller2', '0844444444'),
  ('t23_staff',   'staff', 'Staff',   '0855555555'),
  ('t23_admin',   'admin', 'Admin',   '0866666666');

insert into public.products (name, price, stock, status, added_by) values
  ('t23_p1', 100, 20, 'อนุมัติ', 't23_seller1'),
  ('t23_p2',  50, 10, 'อนุมัติ', 't23_seller2');

select public.upsert_my_bank_account(
  p_user_id => (select id from public.users where username = 't23_seller1'),
  p_bank_code => 'KBANK', p_account_no => '4444444444', p_account_name => 'Seller One');

-- BE-5: create_order (wrapper) ต้องยอมรับเอกสารปัจจุบันก่อน (app.require_consent) — ผู้ซื้อยอมรับทั้งหมดก่อนสั่งซื้อ
do $t$
declare
  v_items jsonb;
  v_user text;
begin
  foreach v_user in array array['t23_buyer', 't23_buyer2'] loop
    perform test.login_as(v_user, true);
    select jsonb_agg(jsonb_build_object('doc_type', d ->> 'doc_type', 'version', (d ->> 'version')::int))
      into v_items
    from jsonb_array_elements(public.get_current_legal_documents()) d;
    perform public.accept_legal_documents(v_items, 'reaccept');
  end loop;
  perform test.logout();
end
$t$;

-- คำสั่งซื้อ: A (buyer, p1, ชำระแล้ว), B (buyer2, p2, ชำระแล้ว), C (buyer, p1, ยังไม่ชำระ)
do $t$
declare
  v_res json;
  v_p1 integer := (select id from products where name = 't23_p1');
  v_p2 integer := (select id from products where name = 't23_p2');
begin
  perform test.login_as('t23_buyer', true);
  v_res := public.create_order(('[{"product_id": ' || v_p1 || ', "qty": 1}]')::jsonb);
  perform test.put('oA', v_res->'orders'->0->>'id');
  perform test.put('pA', v_res->'payment'->>'id');
  v_res := public.create_order(('[{"product_id": ' || v_p1 || ', "qty": 1}]')::jsonb);
  perform test.put('oC', v_res->'orders'->0->>'id');
  perform test.login_as('t23_buyer2', true);
  v_res := public.create_order(('[{"product_id": ' || v_p2 || ', "qty": 1}]')::jsonb);
  perform test.put('oB', v_res->'orders'->0->>'id');
  perform test.put('pB', v_res->'payment'->>'id');
  perform test.as_owner();
  perform public.confirm_payment(test.get('pA')::integer, 100, 'REF-A23', '{"test":true}'::jsonb);
  perform public.confirm_payment(test.get('pB')::integer, 50, 'REF-B23', '{"test":true}'::jsonb);
  perform test.logout();
  raise notice 'FIXTURE t23 OK';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST1: anon — อ่าน users / password_hash ไม่ได้; อ่าน products ได้; get_upload_limits ได้
-- ---------------------------------------------------------------------------
do $t$
begin
  perform test.as_anon();
  perform test.expect_fail('select id from public.users', '42501', null);
  perform test.expect_fail('select password_hash from public.users', '42501', null);
  perform public.get_upload_limits();
  perform count(*) from public.products;
  perform test.logout();
  raise notice 'TEST1 PASSED: anon อ่าน users/password_hash ไม่ได้; อ่าน products และ get_upload_limits ได้';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST2: anon — เรียก RPC ที่รับตัวตนไม่ได้ (ทั้ง overload เดิมและ wrapper)
-- ---------------------------------------------------------------------------
do $t$
begin
  perform test.as_anon();
  perform test.expect_fail('select public.get_seller_orders(p_seller_username => ''t23_seller2'')', '42501', null);
  perform test.expect_fail('select public.get_seller_orders()', '42501', null);
  perform test.expect_fail('select public.create_order(p_user_id => 1, p_items => ''[]''::jsonb)', '42501', null);
  perform test.logout();
  raise notice 'TEST2 PASSED: anon เรียก get_seller_orders (ทั้งสองแบบ) และ create_order เดิมไม่ได้ (42501)';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST3: buyer — เห็นเฉพาะแถวของตนเอง; อ่าน wallet_balance/password_hash ไม่ได้; ยกระดับสิทธิ์ไม่ได้
-- ---------------------------------------------------------------------------
do $t$
declare
  v_n integer;
begin
  perform test.login_as('t23_buyer', true);
  select count(*) into v_n from public.users;
  if v_n <> 1 then raise exception 'TEST3 FAILED: buyer เห็น users % แถว', v_n; end if;
  perform test.expect_fail('select wallet_balance from public.users', '42501', null);
  perform test.expect_fail('select password_hash from public.users', '42501', null);
  perform test.expect_fail(format('update public.users set level = %L where username = %L', 'admin', 't23_buyer'), '42501', null);
  perform test.expect_fail(format('update public.users set email = %L', 'x@x.test'), '42501', null);
  perform test.logout();
  raise notice 'TEST3 PASSED: buyer เห็นเฉพาะแถวตนเอง; wallet/password_hash/level/email เขียนหรืออ่านไม่ได้';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST4: buyer — แก้ข้อมูลส่วนตัวของตนเองได้ แต่แก้เบอร์ตรง ๆ ไม่ได้ (ต้องผ่าน change_my_phone + OTP)
-- ---------------------------------------------------------------------------
do $t$
begin
  perform test.login_as('t23_buyer', true);
  update public.users set first_name = 'T23' where username = 't23_buyer';
  perform test.expect_fail(
    $q$update public.users set phone = '0899999999' where username = 't23_buyer'$q$,
    '42501', null
  );
  perform test.logout();
  raise notice 'TEST4 PASSED: buyer แก้ข้อมูลส่วนตัวได้ แต่แก้เบอร์ตรง ๆ ไม่ได้ (ต้องใช้ OTP)';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST5: เงิน/บัญชี/สต็อก ไม่มีสิทธิ์ client; wallet_transactions และ audit_log ว่างสำหรับ non-admin
-- ---------------------------------------------------------------------------
do $t$
begin
  perform test.login_as('t23_buyer', true);
  perform test.expect_fail('select id from public.payments', '42501', null);
  perform test.expect_fail('select user_id from public.user_bank_accounts', '42501', null);
  perform test.expect_fail('select id from public.stock_movements', '42501', null);
  perform test.expect_fail('select id from public.payouts', '42501', null);
  if (select count(*) from public.wallet_transactions) <> 0 then raise exception 'TEST5 FAILED: wallet_transactions ไม่ว่างสำหรับ non-admin'; end if;
  if (select count(*) from public.audit_log) <> 0 then raise exception 'TEST5 FAILED: audit_log ไม่ว่างสำหรับ non-admin'; end if;
  perform test.logout();
  raise notice 'TEST5 PASSED: payments/payouts/user_bank_accounts/stock_movements ไม่มีสิทธิ์ client; wallet/audit ว่างสำหรับ non-admin';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST6: RPC เดิมที่รับ p_user_id เรียกไม่ได้จาก authenticated; wrapper ใช้ได้
-- ---------------------------------------------------------------------------
do $t$
begin
  perform test.login_as('t23_buyer', true);
  perform test.expect_fail('select public.create_order(p_user_id => 1, p_items => ''[]''::jsonb)', '42501', null);
  perform test.expect_fail('select public.get_my_bank_account(p_user_id => 1)', '42501', null);
  perform test.expect_fail('select public.admin_list_payouts()', '42501', null);
  if (public.get_my_profile() ->> 'username') <> 't23_buyer' then raise exception 'TEST6 FAILED: get_my_profile'; end if;
  perform public.get_my_bank_account();
  perform test.logout();
  raise notice 'TEST6 PASSED: overload p_user_id เรียกไม่ได้จาก authenticated; wrapper get_my_profile/get_my_bank_account ใช้ได้';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST7: products — ผู้ขาย insert โดยไม่ระบุ added_by (ถูกบังคับเป็นตนเอง, รออนุมัติ); แก้ stock/status ไม่ได้
-- ---------------------------------------------------------------------------
do $t$
declare
  v_added text;
  v_status text;
begin
  perform test.login_as('t23_buyer', true);
  insert into public.products (name, price, stock) values ('t23_mine', 10, 3);
  select added_by, status into v_added, v_status from public.products where name = 't23_mine';
  if v_added <> 't23_buyer' or v_status <> 'รออนุมัติ' then
    raise exception 'TEST7 FAILED: added_by % / status % (คาดว่า t23_buyer / รออนุมัติ)', v_added, v_status;
  end if;
  perform test.expect_fail('update public.products set stock = 999 where name = ''t23_mine''', '42501', null);
  perform test.expect_fail('update public.products set status = ''อนุมัติ'' where name = ''t23_mine''', '42501', null);
  perform test.expect_fail('insert into public.products (name, price, stock, added_by) values (''t23_x'', 1, 1, ''t23_seller1'')', '42501', null);
  perform test.logout();
  raise notice 'TEST7 PASSED: ผู้ขาย insert สินค้าได้ (added_by = ตนเอง, รออนุมัติ); แก้ stock/status/added_by ไม่ได้';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST8: shops — ผู้ใช้แก้ status ของร้านไม่ได้ (ต้องผ่าน admin_review_shop)
-- ---------------------------------------------------------------------------
do $t$
begin
  perform test.login_as('t23_seller1', true);
  perform test.expect_fail('update public.shops set status = ''approved'' where user_id = (select id from public.users where username = ''t23_seller1'')', '42501', null);
  perform test.logout();
  raise notice 'TEST8 PASSED: client แก้ shops.status ไม่ได้';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST9: เซสชันไม่ผ่าน 2FA => มองไม่เห็น users (RLS คืนศูนย์แถว)
-- ---------------------------------------------------------------------------
do $t$
begin
  perform test.login_as('t23_buyer', false);
  if (select count(*) from public.users) <> 0 then raise exception 'TEST9 FAILED: เซสชันไม่ผ่าน 2FA เห็นแถว users'; end if;
  perform test.logout();
  raise notice 'TEST9 PASSED: เซสชันที่ไม่ผ่าน 2FA มองไม่เห็นข้อมูล users';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST10: admin — เห็นทุกคนและ audit/wallet; payments ยังไม่มีสิทธิ์ client แม้เป็น admin
-- ---------------------------------------------------------------------------
do $t$
begin
  perform test.login_as('t23_admin', true);
  if (select count(*) from public.users) < 6 then raise exception 'TEST10 FAILED: admin เห็น users ไม่ครบ'; end if;
  perform count(*) from public.audit_log;
  perform count(*) from public.wallet_transactions;
  perform test.expect_fail('select id from public.payments', '42501', null);
  perform test.logout();
  raise notice 'TEST10 PASSED: admin เห็นทุกผู้ใช้, audit_log และ wallet_transactions; payments ยังปิดสำหรับ client';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST11: orders — ผู้ซื้อเห็นเฉพาะของตน; ผู้ขายเห็นเฉพาะของร้านและเฉพาะที่ชำระแล้ว; staff ไม่เห็นตรง
-- ---------------------------------------------------------------------------
do $t$
declare
  v_oa integer := test.get('oA')::integer;
  v_ob integer := test.get('oB')::integer;
  v_oc integer := test.get('oC')::integer;
  v_n integer;
begin
  perform test.login_as('t23_buyer', true);
  select count(*) into v_n from public.orders where id in (v_oa, v_ob, v_oc);
  if v_n <> 2 then raise exception 'TEST11 FAILED: buyer เห็น orders % (คาดว่า 2: A, C)', v_n; end if;
  perform test.expect_fail(format('update public.orders set status = %L where id = %s', 'completed', v_oa), '42501', null);
  perform test.expect_fail(format('insert into public.orders (order_no, user_id, subtotal, total_amount) values (%L, 1, 1, 1)', 'X-1'), '42501', null);

  perform test.login_as('t23_seller1', true);
  select count(*) into v_n from public.orders where id = v_oa;
  if v_n <> 1 then raise exception 'TEST11 FAILED: seller1 ไม่เห็นคำสั่งที่ชำระแล้วของร้านตน'; end if;
  select count(*) into v_n from public.orders where id = v_oc;
  if v_n <> 0 then raise exception 'TEST11 FAILED: seller1 เห็นคำสั่งที่ยังไม่ชำระ (pending_payment)'; end if;
  select count(*) into v_n from public.orders where id = v_ob;
  if v_n <> 0 then raise exception 'TEST11 FAILED: seller1 เห็นคำสั่งของร้านอื่น'; end if;

  perform test.login_as('t23_seller2', true);
  select count(*) into v_n from public.orders where id = v_oa;
  if v_n <> 0 then raise exception 'TEST11 FAILED: seller2 เห็นคำสั่งของ seller1'; end if;

  perform test.login_as('t23_staff', true);
  select count(*) into v_n from public.orders;
  if v_n <> 0 then raise exception 'TEST11 FAILED: staff อ่าน orders ตรงได้ (ต้องผ่าน get_pickup_orders)'; end if;
  perform test.logout();
  raise notice 'TEST11 PASSED: orders: ผู้ซื้อเห็นของตน, ผู้ขายเห็นของร้านที่ชำระแล้ว, staff อ่านตรงไม่ได้, update/insert ไม่ได้';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST12: order_items ตามออเดอร์แม่ที่มองเห็น
-- ---------------------------------------------------------------------------
do $t$
declare
  v_oa integer := test.get('oA')::integer;
  v_n integer;
begin
  perform test.login_as('t23_buyer', true);
  select count(*) into v_n from public.order_items where order_id = v_oa;
  if v_n < 1 then raise exception 'TEST12 FAILED: ผู้ซื้อไม่เห็นรายการสินค้าของตน'; end if;
  perform test.login_as('t23_seller2', true);
  select count(*) into v_n from public.order_items where order_id = v_oa;
  if v_n <> 0 then raise exception 'TEST12 FAILED: ร้านอื่นเห็นรายการสินค้า'; end if;
  perform test.logout();
  raise notice 'TEST12 PASSED: order_items มองเห็นเฉพาะเมื่อเห็นออเดอร์แม่';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST13: tickets (insert ไม่มีสิทธิ์ตรง, select เฉพาะของตน) และ conversations/messages
-- ---------------------------------------------------------------------------
do $t$
declare
  v_buyer integer := (select id from users where username = 't23_buyer');
  v_buyer2 integer := (select id from users where username = 't23_buyer2');
  v_conv integer;
begin
  perform test.login_as('t23_buyer', true);
  perform test.expect_fail('insert into public.tickets (ticket_no, user_id, type, subject, message) values (''TK-X'', 1, ''other'', ''s'', ''m'')', '42501', null);
  perform count(*) from public.tickets;

  insert into public.conversations (user_id) values (v_buyer) returning id into v_conv;
  perform test.put('conv23', v_conv::text);
  perform test.expect_fail(format('insert into public.conversations (user_id) values (%s)', v_buyer2), '42501', null);
  perform test.expect_fail(format('insert into public.messages (conversation_id, sender_type, message) values (%s, %L, %L)', v_conv, 'admin', 'x'), '42501', null);
  insert into public.messages (conversation_id, sender_type, message) values (v_conv, 'user', 'สวัสดี');
  perform test.logout();

  perform test.login_as('t23_buyer2', true);
  if (select count(*) from public.messages where conversation_id = v_conv) <> 0 then
    raise exception 'TEST13 FAILED: ผู้ใช้อื่นเห็นข้อความแชท';
  end if;
  perform test.logout();
  raise notice 'TEST13 PASSED: tickets insert ตรงไม่ได้; conversations/messages ข้ามผู้ใช้ไม่ได้ (42501)';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST14: บัญชีธนาคาร — เห็นเฉพาะเจ้าของ/แอดมิน (ผ่าน wrapper), ตารางตรงปิด
-- ---------------------------------------------------------------------------
do $t$
begin
  perform test.login_as('t23_buyer', true);
  if public.get_my_bank_account()::text like '%4444444444%' then
    raise exception 'TEST14 FAILED: ผู้ซื้อเห็นบัญชีของผู้ขาย';
  end if;
  perform test.logout();
  perform test.login_as('t23_seller1', true);
  if public.get_my_bank_account()::text not like '%4444444444%' then
    raise exception 'TEST14 FAILED: เจ้าของไม่เห็นบัญชีของตน';
  end if;
  perform test.logout();
  raise notice 'TEST14 PASSED: บัญชีธนาคารคืนเฉพาะเจ้าของ (ผ่าน wrapper); ตารางตรงปิดสำหรับ client';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST15: create_order ยังปฏิเสธสินค้าที่ยังไม่อนุมัติหลัง cutover
-- ---------------------------------------------------------------------------
do $t$
declare
  v_pending integer := (select id from products where name = 't23_mine');
begin
  perform test.login_as('t23_buyer2', true);
  perform test.expect_fail(
    format('select public.create_order(%L::jsonb)', '[{"product_id": ' || v_pending || ', "qty": 1}]'),
    'P0001', 'PRODUCT_NOT_APPROVED');
  perform test.logout();
  raise notice 'TEST15 PASSED: create_order ปฏิเสธสินค้ารออนุมัติหลัง cutover';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST16: anon เห็นเฉพาะสินค้าที่อนุมัติ (ทั้งตารางและ view)
-- ---------------------------------------------------------------------------
do $t$
declare
  v_n integer;
begin
  perform test.as_anon();
  select count(*) into v_n from public.products where status <> 'อนุมัติ';
  if v_n <> 0 then raise exception 'TEST16 FAILED: anon เห็นสินค้าที่ยังไม่อนุมัติ (products)'; end if;
  select count(*) into v_n from public.v_products_with_shop where status <> 'อนุมัติ';
  if v_n <> 0 then raise exception 'TEST16 FAILED: anon เห็นสินค้าที่ยังไม่อนุมัติ (view)'; end if;
  perform test.logout();
  raise notice 'TEST16 PASSED: anon เห็นเฉพาะสินค้าที่อนุมัติ (ตารางและ v_products_with_shop)';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST17: system_settings — CHECK ช่วงค่า และเขียนได้เฉพาะ admin
-- ---------------------------------------------------------------------------
do $t$
begin
  perform test.login_as('t23_admin', true);
  perform test.expect_fail('update public.system_settings set payment_expiry_minutes = 1000 where id = 1', '23514', null);
  perform test.logout();
  perform test.as_owner();
  perform set_config('t23.before', (select payment_expiry_minutes::text from public.system_settings where id = 1), false);
  perform test.login_as('t23_buyer', true);
  -- RLS กรองแถวทิ้ง (ไม่ error) จึงตรวจด้วยการอ่านค่าหลังอัปเดต
  update public.system_settings set payment_expiry_minutes = 7 where id = 1;
  perform test.as_owner();
  if (select payment_expiry_minutes::text from public.system_settings where id = 1) <> current_setting('t23.before') then
    raise exception 'TEST17 FAILED: user ทั่วไปแก้ system_settings ได้';
  end if;
  perform test.logout();
  raise notice 'TEST17 PASSED: system_settings: CHECK ปฏิเสธค่าเกินช่วง; user ทั่วไปแก้ไม่ได้ (RLS กรองแถว)';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST18: storage — ปิดการเขียนบัคเก็ต uploads จาก client (restrictive policy)
-- ---------------------------------------------------------------------------
do $t$
begin
  perform test.as_anon();
  perform test.expect_fail($$insert into storage.objects (bucket_id, name) values ('uploads', 'x/evil.jpg')$$, '42501', null);
  perform test.logout();
  raise notice 'TEST18 PASSED: anon เขียนบัคเก็ต uploads ไม่ได้';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST19: ไม่มีคอลัมน์ลับในสิทธิ์ของ client (password_hash, auth_user_id, email update)
-- ---------------------------------------------------------------------------
do $t$
begin
  if has_column_privilege('anon', 'public.users', 'password_hash', 'select')
     or has_column_privilege('authenticated', 'public.users', 'password_hash', 'select') then
    raise exception 'TEST19 FAILED: password_hash อ่านได้โดย client';
  end if;
  if has_column_privilege('authenticated', 'public.users', 'auth_user_id', 'select')
     or has_column_privilege('authenticated', 'public.users', 'email', 'update')
     or has_column_privilege('authenticated', 'public.users', 'phone', 'update')
     or has_column_privilege('anon', 'public.users', 'username', 'select') then
    raise exception 'TEST19 FAILED: คอลัมน์สิทธิ์ผิดพลาด';
  end if;
  raise notice 'TEST19 PASSED: password_hash/auth_user_id/email(update)/phone(update)/anon username ไม่ได้รับสิทธิ์';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST20: แคตตาล็อก — ทุกตาราง public มี RLS; overload ที่มี identity ไม่ถูก execute โดย client;
--          svc_* เป็นของ service_role เท่านั้น; wrapper หลักยังเรียกได้
-- ---------------------------------------------------------------------------
do $t$
declare
  v_n integer;
begin
  select count(*) into v_n from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity;
  if v_n <> 0 then raise exception 'TEST20 FAILED: มี % ตาราง public ที่ไม่มี RLS', v_n; end if;

  select count(*) into v_n
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname not like 'svc\_%' and p.proname <> 'admin_set_user_status'
    and (p.proname in ('login_user', 'register_user', 'forgot_password_reset', 'adjust_wallet_balance')
         or exists (select 1 from unnest(coalesce(p.proargnames, array[]::text[])) a
                    where a = any (array['p_user_id', 'p_admin_user_id', 'p_actor_user_id', 'p_staff_user_id', 'p_seller_username'])))
    and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE')
         or has_function_privilege('service_role', p.oid, 'EXECUTE'));
  if v_n <> 0 then raise exception 'TEST20 FAILED: overload แบบ identity ยังถูกเรียกได้ (%)', v_n; end if;

  select count(*) into v_n
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname like 'svc\_%'
    and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE')
         or not has_function_privilege('service_role', p.oid, 'EXECUTE'));
  if v_n <> 0 then raise exception 'TEST20 FAILED: svc_* ไม่ได้จำกัดเป็น service_role (%)', v_n; end if;

  if not has_function_privilege('authenticated', 'public.get_my_profile()', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.upsert_my_bank_account(text,text,text)', 'EXECUTE')
     or not has_function_privilege('anon', 'public.get_upload_limits()', 'EXECUTE') then
    raise exception 'TEST20 FAILED: wrapper ที่ต้องเรียกได้ไม่ได้รับสิทธิ์';
  end if;
  raise notice 'TEST20 PASSED: ทุกตาราง public มี RLS; overload identity ไม่ถูกเรียกได้; svc_* = service_role; wrapper ถูกต้อง';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST21: แก้เนื้อหาสินค้าที่อนุมัติแล้วโดยผู้ขาย => สถานะกลับเป็น รออนุมัติ อัตโนมัติ (แอปไม่ต้องส่ง status)
--         แก้ stock/status/is_promoted ไม่ได้; ส่ง status เดิมซ้ำไม่ทำให้เกิดข้อผิดพลาด
-- ---------------------------------------------------------------------------
do $t$
declare
  v_st text;
begin
  perform test.as_owner();
  insert into public.products (name, price, stock, status, added_by) values ('t23_approved', 10, 5, 'อนุมัติ', 't23_seller1');
  perform test.login_as('t23_seller1', true);
  -- ไม่ส่ง status: เปลี่ยนราคา => ตั้งเป็นรออนุมัติ
  update public.products set price = 12 where name = 't23_approved';
  perform test.as_owner();
  select status into v_st from products where name = 't23_approved';
  if v_st <> 'รออนุมัติ' then raise exception 'TEST21 FAILED: หลังแก้ราคา สถานะ % (คาดว่า รออนุมัติ)', v_st; end if;

  -- ส่งค่า status เดิม (รออนุมัติ) ซ้ำได้; ส่งค่าใหม่ (อนุมัติ) ถูกปฏิเสธ
  perform test.login_as('t23_seller1', true);
  update public.products set status = 'รออนุมัติ' where name = 't23_approved';
  perform test.expect_fail($$update public.products set status = 'อนุมัติ' where name = 't23_approved'$$, '42501', null);
  perform test.expect_fail($$update public.products set stock = 999 where name = 't23_approved'$$, '42501', null);
  perform test.expect_fail($$update public.products set is_promoted = true where name = 't23_approved'$$, '42501', null);
  perform test.logout();
  raise notice 'TEST21 PASSED: ผู้ขายแก้เนื้อหาแล้วสถานะกลับเป็นรออนุมัติอัตโนมัติ; ส่ง status เปลี่ยนเองถูกปฏิเสธ';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST22: admin อนุมัติสินค้าได้ (ผ่าน admin path), และการแก้โดย admin ไม่ถูกรีเซ็ต
-- ---------------------------------------------------------------------------
do $t$
declare
  v_st text;
begin
  perform test.login_as('t23_admin', true);
  update public.products set status = 'อนุมัติ' where name = 't23_approved';
  update public.products set price = 13 where name = 't23_approved';
  perform test.as_owner();
  select status into v_st from products where name = 't23_approved';
  if v_st <> 'อนุมัติ' then raise exception 'TEST22 FAILED: admin แก้แล้วสถานะ % (คาดว่า อนุมัติ)', v_st; end if;
  perform test.logout();
  raise notice 'TEST22 PASSED: admin อนุมัติสินค้าได้ และการแก้ของ admin ไม่ถูกตั้งกลับเป็นรออนุมัติ';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST23: anon/authenticated ไม่มีสิทธิ์เขียนตารางระบบ: users (insert/delete/level/auth_user_id/password_hash),
--         ไม่มีสิทธิ์ CREATE บน schema public, ไม่มีสิทธิ์ใด ๆ บน schema private
-- ---------------------------------------------------------------------------
do $t$
begin
  perform test.as_anon();
  perform test.expect_fail('update public.users set level = ''admin''', '42501', null);
  perform test.expect_fail('update public.users set auth_user_id = null', '42501', null);
  perform test.expect_fail('insert into public.users (username, level) values (''t23_evil'', ''admin'')', '42501', null);
  perform test.expect_fail('delete from public.users', '42501', null);
  perform test.logout();

  if has_schema_privilege('anon', 'public', 'CREATE') or has_schema_privilege('authenticated', 'public', 'CREATE') then
    raise exception 'TEST23 FAILED: anon/authenticated มีสิทธิ์ CREATE บน schema public';
  end if;
  if has_schema_privilege('anon', 'private', 'USAGE') or has_schema_privilege('authenticated', 'private', 'USAGE')
     or has_table_privilege('authenticated', 'private.trusted_devices', 'SELECT')
     or has_table_privilege('anon', 'private.step_up_grants', 'SELECT')
     or has_table_privilege('authenticated', 'private.auth_sessions_2fa', 'SELECT') then
    raise exception 'TEST23 FAILED: client เข้าถึง schema/ตาราง private ได้';
  end if;
  if has_column_privilege('anon', 'public.users', 'wallet_balance', 'SELECT')
     or has_column_privilege('authenticated', 'public.users', 'wallet_balance', 'SELECT') then
    raise exception 'TEST23 FAILED: wallet_balance อ่านได้โดย client';
  end if;
  raise notice 'TEST23 PASSED: client เขียน users ระบบไม่ได้; ไม่มี CREATE บน public; ไม่เข้าถึง private/wallet_balance';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST24: search_path ของ wrapper/ฟังก์ชันตัวตน = '' ; ตารางเงิน/บัญชี/สต็อกไม่มีสิทธิ์ใดของ client;
--         policy ที่เป็น using(true) เฉพาะ system_settings และ popular_products
-- ---------------------------------------------------------------------------
do $t$
declare
  v_sig text;
  v_bad text[] := array[]::text[];
  v_t text;
  v_n integer;
  v_priv text;
begin
  foreach v_sig in array array[
    'public.create_order(jsonb,text,text,text,text)', 'public.get_payment(integer)', 'public.get_seller_orders()',
    'public.seller_confirm_order(integer)', 'public.buyer_confirm_received(integer)', 'public.request_return(integer,text)',
    'public.get_my_bank_account()', 'public.upsert_my_bank_account(text,text,text)', 'public.create_ticket(text,text,text)',
    'public.get_pickup_orders()', 'public.staff_receive_order(integer)', 'public.cancel_order(integer,text,text)',
    'public.admin_resolve_return(integer,text,text)', 'public.admin_set_user_level(integer,text)',
    'public.admin_list_payouts(text)', 'public.seller_adjust_stock(integer,integer,text,text)',
    'public.get_stock_movements(integer,integer)', 'public._restock_order(integer)'
  ] loop
    if not exists (
      select 1 from pg_proc p, unnest(p.proconfig) c
      where p.oid = to_regprocedure(v_sig) and c = 'search_path=""'
    ) then
      v_bad := array_append(v_bad, v_sig);
    end if;
  end loop;
  if array_length(v_bad, 1) > 0 then
    raise exception 'TEST24 FAILED: search_path ไม่ใช่ empty ที่: %', v_bad;
  end if;

  foreach v_t in array array['payments', 'payouts', 'user_bank_accounts', 'stock_movements'] loop
    foreach v_priv in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE'] loop
      if has_table_privilege('anon', 'public.' || v_t, v_priv) or has_table_privilege('authenticated', 'public.' || v_t, v_priv) then
        raise exception 'TEST24 FAILED: client มีสิทธิ์ % บน %', v_priv, v_t;
      end if;
    end loop;
  end loop;

  select count(*) into v_n from pg_policies
  where schemaname = 'public' and qual = 'true' and tablename not in ('system_settings', 'popular_products');
  if v_n <> 0 then raise exception 'TEST24 FAILED: มี policy using(true) นอกรายการที่อนุญาต (%)', v_n; end if;

  raise notice 'TEST24 PASSED: wrapper/_restock_order มี search_path = empty; ตารางเงินไม่มีสิทธิ์ client; using(true) เฉพาะที่อนุญาต';
end
$t$;
