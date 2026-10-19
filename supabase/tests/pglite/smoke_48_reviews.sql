-- stage: pre
-- ============================================================================
-- smoke_48_reviews.sql (BE-11) — รีวิวและคะแนน
--   migrations: 20261018001100_reviews.sql
--   ครอบคลุม: สิทธิ์รีวิว (completed เท่านั้น, ไม่คืนเงิน, ไม่ใช่เจ้าของ), 30 วัน, ซ้ำ=แก้ไข, แก้ไข 7 วัน,
--   พาธรูป (ของผู้อื่น/.., >3 รูป), สวิตช์ allow_customer_reviews, สาธารณะ (anon) + ชื่อปิดบัง + ไม่มี user_id,
--   ซ่อนโดยแอดมินไม่รวมในคะแนน, ตอบกลับโดยเจ้าของร้านเท่านั้น + แจ้งเตือน, กันการหลบการซ่อน (bypass),
--   สิทธิ์แอดมิน + audit, สิทธิ์ตาราง (ไม่มี grant ตรง), ทะเบียน RPC (registry)
-- Fixtures: prefix t48_ ; ค่าที่ปรับ (system_settings) คืนค่าเดิมทุกครั้ง
-- ============================================================================

set client_min_messages = notice;

-- ---------------------------------------------------------------------------
-- Fixtures (ทำโดยเจ้าของตาราง)
-- ---------------------------------------------------------------------------
insert into public.users (username, level, first_name, last_name) values
  ('t48_admin',   'admin', 'Admin',   'Boss'),
  ('t48_seller1', 'user',  'Seller',  'One'),
  ('t48_seller2', 'user',  'Seller',  'Two'),
  ('t48_buyer',   'user',  'Somchai', 'Jaidee'),
  ('t48_buyer2',  'user',  'Somying', 'Rakdee'),
  ('t48_nameless','user',  null,      null);

insert into public.shops (user_id, shop_name, status) values
  ((select id from public.users where username = 't48_seller1'), 't48 ร้านหนึ่ง', 'approved'),
  ((select id from public.users where username = 't48_seller2'), 't48 ร้านสอง', 'approved');

insert into public.products (name, price, stock, status, added_by) values
  ('t48_a', 100, 100, 'อนุมัติ', 't48_seller1'),
  ('t48_c',  80, 100, 'อนุมัติ', 't48_seller2');

do $t$
declare
  v_buyer integer := (select id from public.users where username = 't48_buyer');
  v_buyer2 integer := (select id from public.users where username = 't48_buyer2');
  v_pa integer := (select id from public.products where name = 't48_a');
  v_pc integer := (select id from public.products where name = 't48_c');
  v_oid integer;
begin
  -- O1: completed (school) ของ seller1 — ผู้ซื้อรีวิวได้
  insert into public.orders (order_no, user_id, subtotal, total_amount, status, delivery_method, seller_username, completed_at)
    values ('T48-O1', v_buyer, 100, 100, 'completed', 'school', 't48_seller1', now() - interval '1 day') returning id into v_oid;
  insert into public.order_items (order_id, product_id, product_name, price, qty, subtotal)
    values (v_oid, v_pa, 't48_a', 100, 1, 100);
  perform test.put('o1', v_oid::text);

  -- O2: ready_for_pickup (ยังไม่เสร็จ) — รีวิวไม่ได้
  insert into public.orders (order_no, user_id, subtotal, total_amount, status, delivery_method, seller_username, pickup_date)
    values ('T48-O2', v_buyer, 100, 100, 'ready_for_pickup', 'school', 't48_seller1', app.bkk_today()) returning id into v_oid;
  insert into public.order_items (order_id, product_id, product_name, price, qty, subtotal)
    values (v_oid, v_pa, 't48_a', 100, 1, 100);
  perform test.put('o2', v_oid::text);

  -- O3: completed แต่คืนเงินแล้ว (home) — รีวิวไม่ได้
  insert into public.orders (order_no, user_id, subtotal, total_amount, status, delivery_method, seller_username, completed_at, return_status)
    values ('T48-O3', v_buyer, 100, 100, 'completed', 'home', 't48_seller1', now() - interval '1 day', 'refunded') returning id into v_oid;
  insert into public.order_items (order_id, product_id, product_name, price, qty, subtotal)
    values (v_oid, v_pa, 't48_a', 100, 1, 100);
  perform test.put('o3', v_oid::text);

  -- O4: completed เกิน 30 วันแล้ว — รีวิวไม่ได้ (REVIEW_WINDOW_CLOSED)
  insert into public.orders (order_no, user_id, subtotal, total_amount, status, delivery_method, seller_username, completed_at)
    values ('T48-O4', v_buyer, 100, 100, 'completed', 'school', 't48_seller1', now() - interval '31 days') returning id into v_oid;
  insert into public.order_items (order_id, product_id, product_name, price, qty, subtotal)
    values (v_oid, v_pa, 't48_a', 100, 1, 100);
  perform test.put('o4', v_oid::text);

  -- O5: buyer2 completed (home) ของ seller2 — ใช้ทดสอบซ่อน/ตอบกลับ
  insert into public.orders (order_no, user_id, subtotal, total_amount, status, delivery_method, seller_username, completed_at)
    values ('T48-O5', v_buyer2, 80, 80, 'completed', 'home', 't48_seller2', now() - interval '2 days') returning id into v_oid;
  insert into public.order_items (order_id, product_id, product_name, price, qty, subtotal)
    values (v_oid, v_pc, 't48_c', 80, 1, 80);
  perform test.put('o5', v_oid::text);

  -- O6: buyer completed (home) ของ seller2 — ยืนยันว่า home ที่ completed รีวิวได้
  insert into public.orders (order_no, user_id, subtotal, total_amount, status, delivery_method, seller_username, completed_at)
    values ('T48-O6', v_buyer, 80, 80, 'completed', 'home', 't48_seller2', now() - interval '3 days') returning id into v_oid;
  insert into public.order_items (order_id, product_id, product_name, price, qty, subtotal)
    values (v_oid, v_pc, 't48_c', 80, 1, 80);
  perform test.put('o6', v_oid::text);
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST1: สิทธิ์รีวิว — ออเดอร์ที่ยังไม่ completed / คืนเงินแล้ว / เกิน 30 วัน / ไม่ใช่เจ้าของ ต้องถูกปฏิเสธ
-- ---------------------------------------------------------------------------
do $t$
declare
  v_msg text;
  v_list jsonb;
  v_o2 integer := test.get('o2')::integer;
  v_o3 integer := test.get('o3')::integer;
  v_o4 integer := test.get('o4')::integer;
  v_o1 integer := test.get('o1')::integer;
  v_pa integer := (select id from public.products where name = 't48_a');
begin
  perform test.login_as('t48_buyer', true);

  v_msg := test.expect_fail(format('select public.upsert_product_review(%s, %s, 5)', v_o2, v_pa), 'P0001', null);
  if v_msg <> 'REVIEW_NOT_ELIGIBLE' then raise exception 'TEST1 FAILED: ready_for_pickup ต้อง REVIEW_NOT_ELIGIBLE ได้ %', v_msg; end if;

  v_msg := test.expect_fail(format('select public.upsert_product_review(%s, %s, 5)', v_o3, v_pa), 'P0001', null);
  if v_msg <> 'REVIEW_NOT_ELIGIBLE' then raise exception 'TEST1 FAILED: คืนเงินแล้วต้อง REVIEW_NOT_ELIGIBLE ได้ %', v_msg; end if;

  v_msg := test.expect_fail(format('select public.upsert_product_review(%s, %s, 5)', v_o4, v_pa), 'P0001', null);
  if v_msg <> 'REVIEW_WINDOW_CLOSED' then raise exception 'TEST1 FAILED: เกิน 30 วันต้อง REVIEW_WINDOW_CLOSED ได้ %', v_msg; end if;

  -- รายการรีวิวได้ไม่รวมออเดอร์ที่เลยกำหนด/ยังไม่เสร็จ
  v_list := public.list_my_reviewable_items(v_o4);
  if jsonb_array_length(v_list) <> 0 then raise exception 'TEST1 FAILED: เกิน 30 วันไม่ควรแสดงในรายการ: %', v_list; end if;
  v_list := public.list_my_reviewable_items(v_o2);
  if jsonb_array_length(v_list) <> 0 then raise exception 'TEST1 FAILED: ready_for_pickup ไม่ควรแสดงในรายการ'; end if;

  -- ผู้ซื้อคนอื่นรีวิวออเดอร์ของผู้ซื้อคนนี้ไม่ได้
  perform test.logout();
  perform test.login_as('t48_buyer2', true);
  v_msg := test.expect_fail(format('select public.upsert_product_review(%s, %s, 5)', v_o1, v_pa), 'P0001', null);
  if v_msg <> 'REVIEW_NOT_ELIGIBLE' then raise exception 'TEST1 FAILED: ผู้อื่นรีวิวออเดอร์ไม่ได้ %', v_msg; end if;

  perform test.logout();
  raise notice 'TEST1 PASSED: ไม่ completed / คืนเงิน / เกิน 30 วัน / ไม่ใช่เจ้าของ ถูกปฏิเสธ';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST2: สร้างรีวิว (completed school) + ค่าตรวจ rating/comment + แจ้งเตือนเจ้าของร้าน
-- ---------------------------------------------------------------------------
do $t$
declare
  v_res jsonb;
  v_msg text;
  v_o1 integer := test.get('o1')::integer;
  v_pa integer := (select id from public.products where name = 't48_a');
  v_seller1 integer := (select id from public.users where username = 't48_seller1');
  v_n integer;
  v_comment text;
  v_list jsonb;
begin
  perform test.login_as('t48_buyer', true);

  v_msg := test.expect_fail(format('select public.upsert_product_review(%s, %s, 0)', v_o1, v_pa), 'P0001', null);
  if v_msg <> 'RATING_INVALID' then raise exception 'TEST2 FAILED: rating 0 ต้อง RATING_INVALID ได้ %', v_msg; end if;
  v_msg := test.expect_fail(format('select public.upsert_product_review(%s, %s, 6)', v_o1, v_pa), 'P0001', null);
  if v_msg <> 'RATING_INVALID' then raise exception 'TEST2 FAILED: rating 6 ต้อง RATING_INVALID ได้ %', v_msg; end if;

  v_list := public.list_my_reviewable_items(v_o1);
  if jsonb_array_length(v_list) <> 1
     or v_list->0->>'product_name' <> 't48_a'
     or v_list->0->'review' <> 'null'::jsonb then
    raise exception 'TEST2 FAILED: รายการรีวิวได้ของออเดอร์ completed ไม่ถูกต้อง: %', v_list;
  end if;

  v_res := public.upsert_product_review(v_o1, v_pa, 5, '  ดีมาก  ', '{}'::text[]);
  if (v_res->>'created')::boolean is not true then raise exception 'TEST2 FAILED: ควรสร้างรีวิวใหม่: %', v_res; end if;
  perform test.put('r1', v_res->>'id');
  perform test.logout();

  select comment into v_comment from public.product_reviews where id = (v_res->>'id')::bigint;
  if v_comment <> 'ดีมาก' then raise exception 'TEST2 FAILED: comment ต้องถูก trim ได้ "%"', v_comment; end if;

  select count(*) into v_n from public.notification_outbox
   where user_id = v_seller1 and kind = 'review_received';
  if v_n <> 1 then raise exception 'TEST2 FAILED: ร้านควรได้แจ้งเตือน review_received 1 รายการ (ได้ %)', v_n; end if;

  raise notice 'TEST2 PASSED: สร้างรีวิว (rating/comment ผ่าน) และแจ้งเตือนเจ้าของร้าน';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST3: รีวิวซ้ำ (order, product) = แก้ไขรีวิวเดิม (created=false, id เดิม)
-- ---------------------------------------------------------------------------
do $t$
declare
  v_res jsonb;
  v_r1 bigint := test.get('r1')::bigint;
  v_o1 integer := test.get('o1')::integer;
  v_pa integer := (select id from public.products where name = 't48_a');
  v_rating smallint;
  v_edited timestamptz;
begin
  perform test.login_as('t48_buyer', true);
  v_res := public.upsert_product_review(v_o1, v_pa, 4, 'แก้ไขแล้ว', '{}'::text[]);
  if (v_res->>'created')::boolean is not false or (v_res->>'id')::bigint <> v_r1 then
    raise exception 'TEST3 FAILED: รีวิวซ้ำต้องเป็นการแก้ไข: %', v_res;
  end if;
  perform test.logout();

  select rating, edited_at into v_rating, v_edited from public.product_reviews where id = v_r1;
  if v_rating <> 4 or v_edited is null then raise exception 'TEST3 FAILED: ค่าแก้ไขไม่ถูกบันทึก'; end if;
  raise notice 'TEST3 PASSED: รีวิวซ้ำ = แก้ไขรายการเดิม (edited_at ถูกตั้ง)';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST4: พาธรูป — ของผู้อื่น/มี .. ถูกปฏิเสธ (INVALID_PATH), เกิน 3 รูปถูกปฏิเสธ, พาธของตัวเองผ่าน
-- ---------------------------------------------------------------------------
do $t$
declare
  v_msg text;
  v_o1 integer := test.get('o1')::integer;
  v_pa integer := (select id from public.products where name = 't48_a');
  v_auth text;
  v_other uuid := gen_random_uuid();
begin
  perform test.login_as('t48_buyer', true);
  v_auth := auth.uid()::text;

  v_msg := test.expect_fail(format('select public.upsert_product_review(%s, %s, 4, null, array[%L])',
                                   v_o1, v_pa, v_other::text || '/reviews/a.jpg'), 'P0001', null);
  if v_msg <> 'INVALID_PATH' then raise exception 'TEST4 FAILED: รูปของผู้อื่นต้อง INVALID_PATH ได้ %', v_msg; end if;

  v_msg := test.expect_fail(format('select public.upsert_product_review(%s, %s, 4, null, array[%L])',
                                   v_o1, v_pa, v_auth || '/reviews/../x.jpg'), 'P0001', null);
  if v_msg <> 'INVALID_PATH' then raise exception 'TEST4 FAILED: พาธที่มี .. ต้อง INVALID_PATH ได้ %', v_msg; end if;

  v_msg := test.expect_fail(format('select public.upsert_product_review(%s, %s, 4, null, array[%L,%L,%L,%L])',
                                   v_o1, v_pa,
                                   v_auth || '/reviews/1.jpg', v_auth || '/reviews/2.jpg',
                                   v_auth || '/reviews/3.jpg', v_auth || '/reviews/4.jpg'), 'P0001', null);
  if v_msg <> 'VALIDATION_ERROR' then raise exception 'TEST4 FAILED: เกิน 3 รูปต้อง VALIDATION_ERROR ได้ %', v_msg; end if;

  perform public.upsert_product_review(v_o1, v_pa, 4, 'มีรูป', array[v_auth || '/reviews/1.jpg']);
  perform test.logout();
  raise notice 'TEST4 PASSED: พาธรูปของผู้อื่น/.. และเกิน 3 รูปถูกปฏิเสธ พาธของตนผ่าน';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST5: แก้ไขได้ภายใน 7 วัน — หลัง 7 วัน REVIEW_EDIT_EXPIRED
-- ---------------------------------------------------------------------------
do $t$
declare
  v_msg text;
  v_r1 bigint := test.get('r1')::bigint;
  v_o1 integer := test.get('o1')::integer;
  v_pa integer := (select id from public.products where name = 't48_a');
begin
  update public.product_reviews set created_at = now() - interval '8 days' where id = v_r1;
  perform test.login_as('t48_buyer', true);
  v_msg := test.expect_fail(format('select public.upsert_product_review(%s, %s, 3)', v_o1, v_pa), 'P0001', null);
  if v_msg <> 'REVIEW_EDIT_EXPIRED' then raise exception 'TEST5 FAILED: หลัง 7 วันต้อง REVIEW_EDIT_EXPIRED ได้ %', v_msg; end if;
  perform test.logout();
  update public.product_reviews set created_at = now() where id = v_r1;
  raise notice 'TEST5 PASSED: แก้ไขเกิน 7 วันถูกปฏิเสธ (REVIEW_EDIT_EXPIRED)';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST6: สวิตช์ allow_customer_reviews ปิด — สร้าง/แก้ไขไม่ได้ (REVIEWS_DISABLED) แต่ยังอ่านได้
-- ---------------------------------------------------------------------------
do $t$
declare
  v_msg text;
  v_o6 integer := test.get('o6')::integer;
  v_pa integer := (select id from public.products where name = 't48_a');
  v_pc integer := (select id from public.products where name = 't48_c');
  v_res jsonb;
begin
  update public.system_settings set allow_customer_reviews = false where id = 1;
  perform test.login_as('t48_buyer', true);
  v_msg := test.expect_fail(format('select public.upsert_product_review(%s, %s, 5)', v_o6, v_pc), 'P0001', null);
  if v_msg <> 'REVIEWS_DISABLED' then raise exception 'TEST6 FAILED: สวิตช์ปิดต้อง REVIEWS_DISABLED ได้ %', v_msg; end if;
  perform test.logout();

  perform test.as_anon();
  v_res := public.get_product_reviews(v_pa);
  if (v_res->'summary'->>'count')::int <> 1 or jsonb_array_length(v_res->'items') <> 1 then
    raise exception 'TEST6 FAILED: ต้องยังอ่านรีวิวเดิมได้ตามปกติ: %', v_res;
  end if;
  perform test.logout();

  update public.system_settings set allow_customer_reviews = true where id = 1;
  raise notice 'TEST6 PASSED: สวิตช์ปิด = สร้าง/แก้ไขไม่ได้ (REVIEWS_DISABLED) อ่านได้ตามปกติ';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST7: สาธารณะ (anon) — สรุปคะแนน, ชื่อปิดบัง, ไม่มี user_id, ตารางอ่านตรงไม่ได้
-- ---------------------------------------------------------------------------
do $t$
declare
  v_res jsonb;
  v_item jsonb;
  v_msg text;
  v_pa integer := (select id from public.products where name = 't48_a');
begin
  perform test.as_anon();
  v_res := public.get_product_reviews(v_pa);
  if (v_res->'summary'->>'count')::int <> 1 or (v_res->'summary'->>'avg_rating')::numeric <> 4 then
    raise exception 'TEST7 FAILED: สรุปคะแนนไม่ถูกต้อง: %', v_res->'summary';
  end if;
  v_item := v_res->'items'->0;
  if v_item->>'reviewer_name' <> 'Somchai J.' then
    raise exception 'TEST7 FAILED: ชื่อผู้รีวิวต้องปิดบังเป็น "Somchai J." ได้ "%"', v_item->>'reviewer_name';
  end if;
  if v_item ? 'user_id' or v_item::text like '%t48_buyer%' then
    raise exception 'TEST7 FAILED: ผลสาธารณะมี user_id/ข้อมูลตัวตน: %', v_item;
  end if;
  if v_res::text like '%user_id%' then raise exception 'TEST7 FAILED: มี user_id ในผลสาธารณะ'; end if;

  v_msg := test.expect_fail('select count(*) from public.product_reviews', '42501', null);

  perform test.logout();
  raise notice 'TEST7 PASSED: anon อ่านรีวิว/สรุปได้, ชื่อปิดบัง, ไม่มี user_id, อ่านตารางตรงไม่ได้';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST8: สรุปคะแนนของร้าน (anon) + คะแนนหลายร้าน (ร้านที่ไม่มีรีวิว = count 0, avg null)
-- ---------------------------------------------------------------------------
do $t$
declare
  v_s1 integer := (select s.id from public.shops s join public.users u on u.id = s.user_id where u.username = 't48_seller1');
  v_s2 integer := (select s.id from public.shops s join public.users u on u.id = s.user_id where u.username = 't48_seller2');
  v_res jsonb;
  v_list jsonb;
begin
  perform test.as_anon();
  v_res := public.get_shop_rating_summary(v_s1);
  if (v_res->>'count')::int <> 1 or jsonb_array_length(v_res->'recent') <> 1 then
    raise exception 'TEST8 FAILED: สรุปร้าน 1 ไม่ถูกต้อง: %', v_res;
  end if;
  v_list := public.get_shop_ratings(array[v_s1, v_s2]);
  if (v_list->0->>'count')::int <> 1 or (v_list->0->>'avg_rating')::numeric <> 4
     or (v_list->1->>'count')::int <> 0 or v_list->1->'avg_rating' <> 'null'::jsonb then
    raise exception 'TEST8 FAILED: get_shop_ratings ไม่ถูกต้อง: %', v_list;
  end if;
  perform test.logout();
  raise notice 'TEST8 PASSED: คะแนนร้านและคะแนนหลายร้าน (anon) ถูกต้อง';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST9: ผู้ซื้อคนที่ 2 รีวิว (สินค้า seller2) → แอดมินซ่อน → ไม่รวมในคะแนนสาธารณะ → แอดมินแสดงคืน
-- ---------------------------------------------------------------------------
do $t$
declare
  v_res jsonb;
  v_o5 integer := test.get('o5')::integer;
  v_pc integer := (select id from public.products where name = 't48_c');
  v_rid bigint;
  v_list jsonb;
  v_status text;
begin
  perform test.login_as('t48_buyer2', true);
  v_res := public.upsert_product_review(v_o5, v_pc, 2, 'ไม่ค่อยดี', '{}'::text[]);
  v_rid := (v_res->>'id')::bigint;
  perform test.put('r2', v_rid::text);
  perform test.logout();

  perform test.login_as('t48_admin', true);
  perform public.admin_moderate_review(v_rid, 'hidden', 'สแปม');
  v_list := public.admin_list_reviews('hidden', 50, 0, null);
  if jsonb_array_length(v_list->'items') <> 1 or v_list->'items'->0->>'moderation_note' <> 'สแปม' then
    raise exception 'TEST9 FAILED: แอดมินต้องเห็นรีวิวที่ซ่อนพร้อมหมายเหตุ: %', v_list;
  end if;
  perform test.logout();

  perform test.as_anon();
  v_res := public.get_product_reviews(v_pc);
  if (v_res->'summary'->>'count')::int <> 0 or jsonb_array_length(v_res->'items') <> 0 then
    raise exception 'TEST9 FAILED: รีวิวที่ซ่อนยังรวมในคะแนน/รายการ: %', v_res;
  end if;
  perform test.logout();

  perform test.login_as('t48_admin', true);
  perform public.admin_moderate_review(v_rid, 'visible', null);
  perform test.logout();

  select status into v_status from public.product_reviews where id = v_rid;
  if v_status <> 'visible' then raise exception 'TEST9 FAILED: แอดมินแสดงคืนไม่สำเร็จ'; end if;

  perform test.as_anon();
  v_res := public.get_product_reviews(v_pc);
  if (v_res->'summary'->>'count')::int <> 1 then raise exception 'TEST9 FAILED: แสดงคืนแล้วต้องนับในคะแนน'; end if;
  perform test.logout();

  raise notice 'TEST9 PASSED: รีวิวที่แอดมินซ่อนไม่รวมในคะแนนสาธารณะ และกลับมาเมื่อแสดงคืน';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST10: เจ้าของร้านตอบกลับ — เฉพาะเจ้าของร้านของสินค้านั้น, แจ้งผู้รีวิว, ลบการตอบด้วยค่าว่าง
-- ---------------------------------------------------------------------------
do $t$
declare
  v_r1 bigint := test.get('r1')::bigint;
  v_msg text;
  v_res jsonb;
  v_buyer integer := (select id from public.users where username = 't48_buyer');
  v_n integer;
  v_list jsonb;
begin
  perform test.login_as('t48_seller2', true);
  v_msg := test.expect_fail(format('select public.seller_reply_review(%s, %L)', v_r1, 'ตอบ'), 'P0001', null);
  if v_msg <> 'FORBIDDEN' then raise exception 'TEST10 FAILED: ร้านอื่นตอบไม่ได้ (FORBIDDEN) ได้ %', v_msg; end if;
  v_list := public.seller_list_reviews(50, 0, false);
  if jsonb_array_length(v_list->'items') <> 1 or v_list->'items'->0->>'product_name' <> 't48_c' then
    raise exception 'TEST10 FAILED: seller2 ต้องเห็นเฉพาะรีวิวของร้านตน: %', v_list;
  end if;
  perform test.logout();

  perform test.login_as('t48_seller1', true);
  v_res := public.seller_reply_review(v_r1, 'ขอบคุณครับ');
  if v_res->>'seller_reply' <> 'ขอบคุณครับ' then raise exception 'TEST10 FAILED: ตอบกลับไม่สำเร็จ: %', v_res; end if;
  v_list := public.seller_list_reviews(50, 0, true);
  if jsonb_array_length(v_list->'items') <> 0 then raise exception 'TEST10 FAILED: unreplied_only ต้องไม่มีรายการ'; end if;
  perform test.logout();

  select count(*) into v_n from public.notification_outbox
   where user_id = v_buyer and kind = 'review_replied';
  if v_n <> 1 then raise exception 'TEST10 FAILED: ผู้รีวิวต้องได้แจ้งเตือน review_replied 1 รายการ (ได้ %)', v_n; end if;

  perform test.login_as('t48_seller1', true);
  v_res := public.seller_reply_review(v_r1, '   ');
  if v_res->'seller_reply' <> 'null'::jsonb then raise exception 'TEST10 FAILED: ค่าว่างต้องลบการตอบ: %', v_res; end if;
  perform test.logout();

  raise notice 'TEST10 PASSED: ตอบกลับเฉพาะเจ้าของร้าน แจ้งผู้รีวิว และลบการตอบด้วยค่าว่างได้';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST11: กันการหลบการซ่อน — รีวิวที่แอดมินจัดการแล้ว ผู้ซื้อ แก้ไข/ลบ/สร้างใหม่ไม่ได้
-- ---------------------------------------------------------------------------
do $t$
declare
  v_r1 bigint := test.get('r1')::bigint;
  v_o1 integer := test.get('o1')::integer;
  v_pa integer := (select id from public.products where name = 't48_a');
  v_msg text;
  v_list jsonb;
begin
  -- แอดมินซ่อนรีวิว r1
  perform test.login_as('t48_admin', true);
  perform public.admin_moderate_review(v_r1, 'hidden', 'ไม่เหมาะสม');
  perform test.logout();

  perform test.login_as('t48_buyer', true);
  v_msg := test.expect_fail(format('select public.delete_my_review(%s)', v_r1), 'P0001', null);
  if v_msg <> 'FORBIDDEN' then raise exception 'TEST11 FAILED: ลบรีวิวที่ถูกซ่อนต้อง FORBIDDEN ได้ %', v_msg; end if;

  v_msg := test.expect_fail(format('select public.upsert_product_review(%s, %s, 5, %L)', v_o1, v_pa, 'เนื้อหาใหม่'), 'P0001', null);
  if v_msg <> 'FORBIDDEN' then raise exception 'TEST11 FAILED: แก้ไขรีวิวที่ถูกซ่อนต้อง FORBIDDEN ได้ %', v_msg; end if;

  v_list := public.list_my_reviewable_items(v_o1);
  if (v_list->0->'review'->>'hidden_by_admin')::boolean is not true or (v_list->0->'review'->>'editable')::boolean is not false then
    raise exception 'TEST11 FAILED: รายการต้องบอกว่าถูกซ่อนและแก้ไม่ได้: %', v_list;
  end if;
  perform test.logout();

  -- แอดมินแสดงคืน → ผู้ซื้อยังลบ/แก้ไม่ได้ (เคยถูกจัดการแล้ว)
  perform test.login_as('t48_admin', true);
  perform public.admin_moderate_review(v_r1, 'visible', null);
  perform test.logout();

  perform test.login_as('t48_buyer', true);
  v_msg := test.expect_fail(format('select public.delete_my_review(%s)', v_r1), 'P0001', null);
  if v_msg <> 'FORBIDDEN' then raise exception 'TEST11 FAILED: หลังแอดมินจัดการแล้วลบเองต้อง FORBIDDEN ได้ %', v_msg; end if;
  v_msg := test.expect_fail(format('select public.upsert_product_review(%s, %s, 5)', v_o1, v_pa), 'P0001', null);
  if v_msg <> 'FORBIDDEN' then raise exception 'TEST11 FAILED: หลังแอดมินจัดการแล้วแก้ไขเองต้อง FORBIDDEN ได้ %', v_msg; end if;
  perform test.logout();

  -- ข้อมูลเก่าที่ถูกตั้งเป็น deleted หลังแอดมินจัดการ: สร้างใหม่ (revive) ไม่ได้
  update public.product_reviews set status = 'deleted' where id = v_r1;
  perform test.login_as('t48_buyer', true);
  v_msg := test.expect_fail(format('select public.upsert_product_review(%s, %s, 5)', v_o1, v_pa), 'P0001', null);
  if v_msg <> 'FORBIDDEN' then raise exception 'TEST11 FAILED: รีวิวที่แอดมินจัดการแล้วฟื้นคืนโดยผู้ซื้อไม่ได้ได้ %', v_msg; end if;
  perform test.logout();
  update public.product_reviews set status = 'visible' where id = v_r1;

  raise notice 'TEST11 PASSED: ผู้ซื้อแก้/ลบ/ฟื้นคืนรีวิวที่แอดมินจัดการแล้วไม่ได้';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST12: ผู้ซื้อลบรีวิวของตัวเองได้ (ยังไม่ถูกแอดมินจัดการ) และสร้างใหม่ได้ในกำหนด (revive)
--         ลบรีวิวของผู้อื่นไม่ได้ (REVIEW_NOT_FOUND)
-- ---------------------------------------------------------------------------
do $t$
declare
  v_r2 bigint := test.get('r2')::bigint;
  v_o5 integer := test.get('o5')::integer;
  v_pc integer := (select id from public.products where name = 't48_c');
  v_msg text;
  v_res jsonb;
  v_r1 bigint := test.get('r1')::bigint;
begin
  -- buyer (ไม่ใช่เจ้าของ r2) ลบไม่ได้
  perform test.login_as('t48_buyer', true);
  v_msg := test.expect_fail(format('select public.delete_my_review(%s)', v_r2), 'P0001', null);
  if v_msg <> 'REVIEW_NOT_FOUND' then raise exception 'TEST12 FAILED: ลบรีวิวของผู้อื่นต้อง REVIEW_NOT_FOUND ได้ %', v_msg; end if;
  perform test.logout();

  -- buyer2 (เจ้าของ r2) ลบไม่ได้ เพราะแอดมินเคยซ่อน/แสดงคืนรีวิวนี้แล้ว (moderated_at ไม่ว่าง)
  perform test.login_as('t48_buyer2', true);
  v_msg := test.expect_fail(format('select public.delete_my_review(%s)', v_r2), 'P0001', null);
  if v_msg <> 'FORBIDDEN' then raise exception 'TEST12 FAILED: r2 เคยถูกแอดมินจัดการ ลบเองต้อง FORBIDDEN ได้ %', v_msg; end if;
  perform test.logout();

  -- เส้นทาง "ลบเอง -> สร้างใหม่" กับรีวิวที่ยังไม่เคยถูกแอดมินจัดการ: รีเซ็ต moderated_at (ข้อมูลทดสอบเท่านั้น)
  update public.product_reviews set moderated_at = null, moderated_by = null where id = v_r2;
  perform test.login_as('t48_buyer2', true);
  v_res := public.delete_my_review(v_r2);
  if v_res->>'status' <> 'deleted' then raise exception 'TEST12 FAILED: ลบรีวิวของตนไม่สำเร็จ: %', v_res; end if;

  v_res := public.upsert_product_review(v_o5, v_pc, 3, 'ลองใหม่', '{}'::text[]);
  if (v_res->>'created')::boolean is not true or (v_res->>'id')::bigint <> v_r2 then
    raise exception 'TEST12 FAILED: สร้างใหม่หลังลบเองต้องเริ่มแถวเดิม (revive): %', v_res;
  end if;
  perform test.logout();

  raise notice 'TEST12 PASSED: ลบรีวิวของตนได้ (ยังไม่ถูกจัดการ), สร้างใหม่ได้, ลบของผู้อื่นไม่ได้';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST13: ผู้ซื้อ completed ที่เป็น home รีวิวได้ (o6) — และรายการแสดงรีวิวของตน
-- ---------------------------------------------------------------------------
do $t$
declare
  v_o6 integer := test.get('o6')::integer;
  v_pc integer := (select id from public.products where name = 't48_c');
  v_res jsonb;
  v_list jsonb;
begin
  perform test.login_as('t48_buyer', true);
  v_res := public.upsert_product_review(v_o6, v_pc, 5, 'ส่งเร็ว', '{}'::text[]);
  if (v_res->>'created')::boolean is not true then raise exception 'TEST13 FAILED: home completed ต้องรีวิวได้: %', v_res; end if;
  v_list := public.list_my_reviewable_items(v_o6);
  if (v_list->0->'review'->>'rating')::int <> 5 or (v_list->0->'review'->>'editable')::boolean is not true then
    raise exception 'TEST13 FAILED: รายการต้องแสดงรีวิวของฉันและแก้ไขได้: %', v_list;
  end if;
  perform test.logout();
  raise notice 'TEST13 PASSED: ออเดอร์ home ที่ completed รีวิวได้ และรายการแสดงรีวิวของตน';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST14: สิทธิ์แอดมิน — ผู้ซื้อเรียกรายการ/จัดการไม่ได้ (42501), ค่าสถานะไม่ถูกต้องถูกปฏิเสธ, มี audit
-- ---------------------------------------------------------------------------
do $t$
declare
  v_msg text;
  v_r2 bigint := test.get('r2')::bigint;
  v_n integer;
begin
  perform test.login_as('t48_buyer', true);
  v_msg := test.expect_fail('select public.admin_list_reviews(null, 10, 0, null)', '42501', null);
  v_msg := test.expect_fail(format('select public.admin_moderate_review(%s, %L, null)', v_r2, 'hidden'), '42501', null);
  perform test.logout();

  perform test.login_as('t48_admin', true);
  v_msg := test.expect_fail(format('select public.admin_moderate_review(%s, %L, null)', v_r2, 'deleted'), 'P0001', null);
  if v_msg <> 'VALIDATION_ERROR' then raise exception 'TEST14 FAILED: สถานะ deleted ต้อง VALIDATION_ERROR ได้ %', v_msg; end if;
  perform test.logout();

  select count(*) into v_n from public.audit_log where action = 'review.moderated' and entity_id = v_r2::text;
  if v_n < 1 then raise exception 'TEST14 FAILED: ต้องมี audit review.moderated'; end if;
  raise notice 'TEST14 PASSED: สิทธิ์แอดมินบังคับใช้, ค่าสถานะถูกตรวจ, มี audit review.moderated';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST15: ไม่มีสิทธิ์ตารางตรงให้ authenticated/anon และทุก RPC ของ BE-11 ลงทะเบียนใน registry (anon เฉพาะ 3 ตัว)
-- ---------------------------------------------------------------------------
do $t$
declare
  v_msg text;
  v_n integer;
  v_anon integer;
begin
  perform test.login_as('t48_buyer', true);
  v_msg := test.expect_fail('select count(*) from public.product_reviews', '42501', null);
  perform test.logout();

  select count(*) into v_n from app.client_rpc_registry
   where sig in (
     'public.list_my_reviewable_items(integer)',
     'public.upsert_product_review(integer,integer,integer,text,text[])',
     'public.delete_my_review(bigint)',
     'public.get_product_reviews(integer,integer,integer,integer)',
     'public.get_shop_rating_summary(integer)',
     'public.get_shop_ratings(integer[])',
     'public.seller_reply_review(bigint,text)',
     'public.seller_list_reviews(integer,integer,boolean)',
     'public.admin_list_reviews(text,integer,integer,text)',
     'public.admin_moderate_review(bigint,text,text)'
   );
  if v_n <> 10 then raise exception 'TEST15 FAILED: registry ต้องมี 10 RPC ของ BE-11 (ได้ %)', v_n; end if;

  select count(*) into v_anon from app.client_rpc_registry
   where anon_ok and sig in (
     'public.get_product_reviews(integer,integer,integer,integer)',
     'public.get_shop_rating_summary(integer)',
     'public.get_shop_ratings(integer[])'
   );
  if v_anon <> 3 then raise exception 'TEST15 FAILED: RPC สาธารณะ 3 ตัวต้อง anon_ok (ได้ %)', v_anon; end if;

  select count(*) into v_n from app.client_rpc_registry
   where anon_ok and sig like 'public.%review%' and sig not in (
     'public.get_product_reviews(integer,integer,integer,integer)',
     'public.get_shop_rating_summary(integer)',
     'public.get_shop_ratings(integer[])'
   );
  if v_n <> 0 then raise exception 'TEST15 FAILED: RPC ที่ไม่ใช่สาธารณะต้องไม่เป็น anon_ok'; end if;

  raise notice 'TEST15 PASSED: ไม่มี grant ตารางตรง, registry ครบ 10 รายการ, anon_ok เฉพาะ 3 RPC สาธารณะ';
end
$t$;
