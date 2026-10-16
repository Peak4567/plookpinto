-- stage: pre
-- ============================================================================
-- smoke_46b_deletion_review_fixes.sql — ทดสอบการแก้รีวิว (PORT-V3-PLAN §8 ข้อ 2)
--   migration: 20261018000900_account_deletion.sql (+ ai_chat 20261018001200, reviews 20261018001100)
--   ครอบคลุม: blocker หนี้ clawback ค้าง (OPEN_CLAWBACK); anonymize ลบแชท AI/โควตา, ล้าง ip/user_agent ของ consent,
--             ลบข้อความ/รูปรีวิว (status deleted) และคงแถวรีวิว
-- Fixtures: prefix rvd_
-- ============================================================================

set client_min_messages = notice;

insert into users (username, password_hash, level, first_name, last_name, phone)
values
  ('rvd_admin',  'x', 'admin', 'Admin', 'Rvd', '0800009201'),
  ('rvd_seller', 'x', 'user',  'Seller', 'Rvd', '0800009202'),
  ('rvd_user',   'x', 'user',  'User', 'Rvd', '0800009203')
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- TEST1: หนี้ clawback ค้างของร้าน -> ขัดขวางการลบบัญชี (OPEN_CLAWBACK); หมดแล้วไม่ขัดขวาง
-- ---------------------------------------------------------------------------
do $t$
declare
  v_seller integer := (select id from users where username = 'rvd_seller');
  v_admin integer := (select id from users where username = 'rvd_admin');
  v_oid integer;
  v_codes text;
begin
  insert into orders (order_no, user_id, subtotal, total_amount, status, delivery_method, shipping_address, escrow_status)
  values ('RVD-ADJ1', v_seller, 100, 100, 'cancelled', 'home', 'ที่อยู่', 'refunded')
  returning id into v_oid;

  insert into payout_adjustments (seller_user_id, order_id, amount, remaining, reason, created_by)
  values (v_seller, v_oid, 40, 40, 'ทดสอบหนี้ค้าง', v_admin);

  select string_agg(b->>'code', ',') into v_codes from jsonb_array_elements(app.deletion_blockers(v_seller)) b;
  if v_codes is null or position('OPEN_CLAWBACK' in v_codes) = 0 then
    raise exception 'TEST1 FAILED: หนี้ clawback ค้างต้องเป็น blocker (%)', v_codes;
  end if;
  perform test.expect_fail(format('select app.assert_no_deletion_blockers(%s)', v_seller), 'P0001', 'DELETION_BLOCKED');

  update payout_adjustments set remaining = 0, status = 'settled', settled_at = now() where order_id = v_oid;
  select string_agg(b->>'code', ',') into v_codes from jsonb_array_elements(app.deletion_blockers(v_seller)) b;
  if v_codes is not null and position('OPEN_CLAWBACK' in v_codes) > 0 then
    raise exception 'TEST1 FAILED: หนี้หมดแล้วต้องไม่ขัดขวาง (%)', v_codes;
  end if;
  raise notice 'TEST1 PASSED: OPEN_CLAWBACK ขัดขวางการลบบัญชี และหมดแล้วไม่ขัดขวาง';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST2: anonymize — แชท AI/โควตาถูกลบ, consent ไม่มี ip/user_agent, รีวิวถูกลบข้อความและรูป
-- ---------------------------------------------------------------------------
do $t$
declare
  v_uid integer := (select id from users where username = 'rvd_user');
  v_seller integer := (select id from users where username = 'rvd_seller');
  v_doc record;
  v_sid uuid;
  v_oid integer;
  v_pid integer;
  v_shop integer;
  v_n integer;
  v_rv record;
  v_cons record;
begin
  select doc_type, version, content_sha256 into v_doc
  from legal_documents where doc_type = 'terms' order by version desc limit 1;

  insert into user_consents (user_id, doc_type, version, content_sha256, source, ip, user_agent)
  values (v_uid, v_doc.doc_type, v_doc.version, v_doc.content_sha256, 'signup', '203.0.113.9', 'UA-rvd-test');

  insert into ai_chat_sessions (user_id, title) values (v_uid, 'rvd chat') returning id into v_sid;
  insert into ai_chat_messages (session_id, role, content) values (v_sid, 'user', 'สวัสดี');
  insert into ai_usage_daily (user_id, day, messages) values (v_uid, app.bkk_today(), 3);

  insert into products (name, price, stock, status, added_by)
  values ('rvd_p1', 10, 5, 'อนุมัติ', 'rvd_seller') returning id into v_pid;
  insert into shops (user_id, shop_name, status)
  values (v_seller, 'rvd shop', 'approved') returning id into v_shop;
  insert into orders (order_no, user_id, subtotal, total_amount, status, delivery_method, shipping_address,
                      escrow_status, seller_username)
  values ('RVD-R1', v_uid, 10, 10, 'completed', 'home', 'ที่อยู่', 'released',
          (select username from users where id = v_seller))
  returning id into v_oid;
  insert into product_reviews (order_id, product_id, shop_id, user_id, rating, comment, photo_paths)
  values (v_oid, v_pid, v_shop, v_uid, 5, 'ของดีมาก', array[v_uid::text || '/reviews/a.jpg']);

  perform app.anonymize_user(v_uid);

  select count(*) into v_n from ai_chat_sessions where user_id = v_uid;
  if v_n <> 0 then raise exception 'TEST2 FAILED: ต้องลบ ai_chat_sessions'; end if;
  select count(*) into v_n from ai_chat_messages where session_id = v_sid;
  if v_n <> 0 then raise exception 'TEST2 FAILED: ข้อความแชทต้องถูกลบตาม cascade'; end if;
  select count(*) into v_n from ai_usage_daily where user_id = v_uid;
  if v_n <> 0 then raise exception 'TEST2 FAILED: ต้องลบ ai_usage_daily'; end if;

  select * into v_cons from user_consents where user_id = v_uid;
  if v_cons.id is null then raise exception 'TEST2 FAILED: หลักฐาน consent ต้องคงแถวไว้'; end if;
  if v_cons.ip is not null or v_cons.user_agent is not null then
    raise exception 'TEST2 FAILED: consent ต้องล้าง ip/user_agent';
  end if;

  select * into v_rv from product_reviews where user_id = v_uid;
  if v_rv.id is null then raise exception 'TEST2 FAILED: แถวรีวิวต้องคงไว้'; end if;
  if v_rv.comment is not null or v_rv.photo_paths <> '{}' or v_rv.status <> 'deleted' then
    raise exception 'TEST2 FAILED: รีวิวต้องล้างข้อความ/รูปและเป็น deleted (comment=%, photos=%, status=%)',
      v_rv.comment, v_rv.photo_paths, v_rv.status;
  end if;
  raise notice 'TEST2 PASSED: anonymize ลบแชท AI/โควตา, ล้าง ip/ua ของ consent, ล้างข้อความและรูปรีวิว';
end
$t$;

do $t$
begin
  raise notice 'smoke_46b: ครบทุกเคส (แก้รีวิว account deletion)';
end
$t$;
