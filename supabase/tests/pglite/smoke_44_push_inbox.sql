-- stage: pre
-- ============================================================================
-- smoke_44_push_inbox.sql (BE-7) — แจ้งเตือน: outbox / inbox / ประกาศ / trigger / ตั้งค่าระบบ
--   migrations: 20261018000500_push_outbox.sql, 20261018000600_inbox.sql,
--               20261018000650_order_notify_triggers.sql
--   ครอบคลุม: trigger บน orders/payouts/pickup_events, dedupe, กลุ่มผู้รับของ broadcast,
--   route whitelist, อ่าน/ทำเครื่องหมาย/แบ่งหน้า, ประกาศ (สิทธิ์/อัตราจำกัด/ลบ), โทเคน push
--   (จำกัด 10 ต่อผู้ใช้, ย้ายบัญชี), worker (claim/report/cleanup) เฉพาะ service_role,
--   การล้มของ enqueue ไม่ทำให้ธุรกรรมล้ม, admin_update_system_settings (whitelist/ชนิด/ช่วง/audit)
-- ใช้วันที่คงที่ปี 2030 สำหรับวันนัดรับ; TEST8 กำหนดเวลาอ้างอิงคงที่ (override app.bkk_today/app.bkk_now_time ชั่วคราว) จึงไม่ขึ้นกับเวลาจริง
-- ============================================================================

set client_min_messages = notice;

-- ---------------------------------------------------------------------------
-- Fixtures (prefix pk44_)
-- ---------------------------------------------------------------------------
insert into users (username, password_hash, level, first_name, last_name, phone)
values
  ('pk44_admin',  'x', 'admin', 'Admin',  'Pk44', '0800004401'),
  ('pk44_seller', 'x', 'user',  'Seller', 'Pk44', '0800004402'),
  ('pk44_buyer',  'x', 'user',  'Buyer',  'Pk44', '0800004403'),
  ('pk44_buyer2', 'x', 'user',  'Buyer2', 'Pk44', '0800004404'),
  ('pk44_staff',  'x', 'staff', 'Staff',  'Pk44', '0800004405')
on conflict do nothing;

insert into shops (user_id, shop_name, status)
select u.id, 'pk44 shop', 'approved'
  from users u
 where u.username = 'pk44_seller'
   and not exists (select 1 from shops s where s.user_id = u.id);

-- ---------------------------------------------------------------------------
-- TEST1: orders.status → paid: ผู้ซื้อได้แจ้งเตือน (outbox + inbox) และผู้ขายได้ "มีคำสั่งซื้อใหม่"
-- ---------------------------------------------------------------------------
select test.as_owner();
do $t$
declare
  v_buyer integer := (select id from users where username = 'pk44_buyer');
  v_seller integer := (select id from users where username = 'pk44_seller');
  v_oid integer;
begin
  insert into orders (order_no, user_id, subtotal, total_amount, status, delivery_method, seller_username)
    values ('PK44-A', v_buyer, 100, 100, 'pending_payment', 'school', 'pk44_seller')
    returning id into v_oid;

  update orders set status = 'paid' where id = v_oid;

  if (select count(*) from notification_outbox
       where dedupe_key = 'order:paid:' || v_oid || ':buyer' and user_id = v_buyer and kind = 'payment_confirmed') <> 1 then
    raise exception 'TEST1 FAILED: ผู้ซื้อไม่ได้รับ outbox เมื่อชำระเงินสำเร็จ';
  end if;
  if (select count(*) from inbox_messages
       where user_id = v_buyer and kind = 'payment_confirmed' and route = '/order/track/' || v_oid and source = 'system') <> 1 then
    raise exception 'TEST1 FAILED: ผู้ซื้อไม่มีข้อความ inbox (หรือ route ไม่ถูกต้อง)';
  end if;
  if (select count(*) from notification_outbox
       where dedupe_key = 'order:paid:' || v_oid || ':seller' and user_id = v_seller and kind = 'new_order') <> 1 then
    raise exception 'TEST1 FAILED: ผู้ขายไม่ได้รับแจ้งคำสั่งซื้อใหม่';
  end if;
  if (select count(*) from inbox_messages where user_id = v_seller and kind = 'new_order' and route is null) <> 1 then
    raise exception 'TEST1 FAILED: ข้อความถึงผู้ขายควรไม่มี route';
  end if;

  raise notice 'TEST1 PASSED: trigger orders.paid แจ้งผู้ซื้อ (outbox+inbox) และผู้ขาย (inbox ไม่มี route)';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST2: dedupe — กลับไปชำระซ้ำ (cancelled → paid) ไม่แจ้งซ้ำ
-- ---------------------------------------------------------------------------
select test.as_owner();
do $t$
declare
  v_buyer integer := (select id from users where username = 'pk44_buyer');
  v_oid integer := (select id from orders where order_no = 'PK44-A');
begin
  update orders set status = 'cancelled' where id = v_oid;
  update orders set status = 'paid' where id = v_oid;

  if (select count(*) from notification_outbox
       where dedupe_key = 'order:paid:' || v_oid || ':buyer') <> 1 then
    raise exception 'TEST2 FAILED: dedupe ของ paid ไม่ทำงาน';
  end if;
  if (select count(*) from inbox_messages where user_id = v_buyer and kind = 'payment_confirmed' and route = '/order/track/' || v_oid) <> 1 then
    raise exception 'TEST2 FAILED: inbox ถูกสร้างซ้ำ';
  end if;

  raise notice 'TEST2 PASSED: dedupe_key กันการแจ้งซ้ำ (ทั้ง outbox และ inbox)';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST3: ready_for_pickup / unclaimed / completed ของโรงเรียน + ข้อความไม่มีรหัส
-- ---------------------------------------------------------------------------
select test.as_owner();
do $t$
declare
  v_buyer integer := (select id from users where username = 'pk44_buyer');
  v_oid integer := (select id from orders where order_no = 'PK44-A');
  v_code text;
  v_body text;
begin
  update orders set status = 'ready_for_pickup', pickup_date = date '2030-06-01' where id = v_oid;
  select body into v_body from notification_outbox
   where dedupe_key = 'order:ready:' || v_oid || ':01/06/2030:buyer';
  if v_body is null or v_body not like '%01/06/2030%' then
    raise exception 'TEST3 FAILED: ไม่มีแจ้งเตือนพร้อมรับของ (หรือไม่มีวันรับ)';
  end if;
  select pc.code into v_code from pickup_codes pc where pc.order_id = v_oid;
  if v_code is not null and v_body like '%' || v_code || '%' then
    raise exception 'TEST3 FAILED: ข้อความแจ้งเตือนมีรหัสรับของ';
  end if;

  update orders set status = 'unclaimed' where id = v_oid;
  if (select count(*) from notification_outbox
       where dedupe_key = 'order:unclaimed:' || v_oid || ':01/06/2030:buyer' and kind = 'order_unclaimed' and user_id = v_buyer) <> 1 then
    raise exception 'TEST3 FAILED: ไม่มีแจ้งเตือน unclaimed';
  end if;

  update orders set status = 'completed', completed_at = now(), completion_type = 'staff' where id = v_oid;
  if (select count(*) from notification_outbox
       where dedupe_key = 'order:completed:' || v_oid || ':buyer' and kind = 'order_completed') <> 1 then
    raise exception 'TEST3 FAILED: ไม่มีแจ้งเตือน completed';
  end if;

  raise notice 'TEST3 PASSED: ready_for_pickup (มีวันรับ ไม่มีรหัส) / unclaimed / completed แจ้งผู้ซื้อ';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST4: shipped (home) / to_school / cancelled แจ้งผู้ซื้อ; สถานะที่ไม่ใช่เหตุการณ์ (เช่น preparing) ไม่แจ้ง
-- ---------------------------------------------------------------------------
select test.as_owner();
do $t$
declare
  v_buyer integer := (select id from users where username = 'pk44_buyer');
  v_b integer;
  v_c integer;
  v_n integer;
begin
  insert into orders (order_no, user_id, subtotal, total_amount, status, delivery_method, seller_username)
    values ('PK44-B', v_buyer, 100, 100, 'paid', 'home', 'pk44_seller') returning id into v_c;
  update orders set status = 'shipped' where id = v_c;
  if (select count(*) from notification_outbox where dedupe_key = 'order:shipped:' || v_c || ':buyer' and kind = 'order_shipped') <> 1 then
    raise exception 'TEST4 FAILED: ไม่มีแจ้งเตือน shipped';
  end if;
  update orders set status = 'preparing' where id = v_c;
  select count(*) into v_n from notification_outbox where dedupe_key like 'order:preparing:%';
  if v_n <> 0 then
    raise exception 'TEST4 FAILED: สถานะ preparing ไม่ควรแจ้งเตือน';
  end if;

  insert into orders (order_no, user_id, subtotal, total_amount, status, delivery_method, seller_username)
    values ('PK44-C', v_buyer, 100, 100, 'paid', 'school', 'pk44_seller') returning id into v_b;
  update orders set status = 'to_school' where id = v_b;
  if (select count(*) from notification_outbox where dedupe_key = 'order:to_school:' || v_b || ':buyer' and kind = 'order_to_school') <> 1 then
    raise exception 'TEST4 FAILED: ไม่มีแจ้งเตือน to_school';
  end if;
  update orders set status = 'cancelled', cancel_reason = 'ทดสอบ' where id = v_b;
  if (select count(*) from notification_outbox where dedupe_key = 'order:cancelled:' || v_b || ':buyer' and kind = 'order_cancelled') <> 1 then
    raise exception 'TEST4 FAILED: ไม่มีแจ้งเตือน cancelled';
  end if;

  raise notice 'TEST4 PASSED: shipped / to_school / cancelled แจ้งผู้ซื้อ และ preparing ไม่แจ้ง';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST5: ผลคำขอคืนสินค้า (return_status refunded / rejected) แจ้งผู้ซื้อ; open ไม่แจ้ง
-- ---------------------------------------------------------------------------
select test.as_owner();
do $t$
declare
  v_buyer integer := (select id from users where username = 'pk44_buyer');
  v_oid integer := (select id from orders where order_no = 'PK44-B');
  v_rej integer := (select id from orders where order_no = 'PK44-C');
begin
  update orders set return_status = 'open' where id = v_oid;
  if (select count(*) from notification_outbox where dedupe_key like 'order:return:' || v_oid || ':%') <> 0 then
    raise exception 'TEST5 FAILED: return open ไม่ควรแจ้งเตือน';
  end if;

  update orders set return_status = 'refunded' where id = v_oid;
  if (select count(*) from notification_outbox
       where dedupe_key = 'order:return:' || v_oid || ':refunded:buyer' and kind = 'return_decided' and user_id = v_buyer) <> 1 then
    raise exception 'TEST5 FAILED: ไม่มีแจ้งเตือนคำขอคืนที่อนุมัติ';
  end if;

  update orders set return_status = 'rejected' where id = v_rej;
  if (select count(*) from notification_outbox
       where dedupe_key = 'order:return:' || v_rej || ':rejected:buyer' and kind = 'return_decided') <> 1 then
    raise exception 'TEST5 FAILED: ไม่มีแจ้งเตือนคำขอคืนที่ไม่อนุมัติ';
  end if;

  raise notice 'TEST5 PASSED: ผลคำขอคืน refunded/rejected แจ้งผู้ซื้อ, open ไม่แจ้ง';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST6: payouts → succeeded/manual_paid แจ้งผู้รับ (ร้าน = payout_sent, ผู้ซื้อ = refund_sent), failed ไม่แจ้ง, ซ้ำไม่แจ้งซ้ำ
-- ---------------------------------------------------------------------------
select test.as_owner();
do $t$
declare
  v_buyer integer := (select id from users where username = 'pk44_buyer');
  v_seller integer := (select id from users where username = 'pk44_seller');
  v_o1 integer;
  v_o2 integer;
  v_o3 integer;
  v_p1 integer;
  v_p2 integer;
  v_p3 integer;
begin
  insert into orders (order_no, user_id, subtotal, total_amount, status, delivery_method, seller_username)
    values ('PK44-D', v_buyer, 100, 100, 'completed', 'school', 'pk44_seller') returning id into v_o1;
  insert into orders (order_no, user_id, subtotal, total_amount, status, delivery_method, seller_username)
    values ('PK44-E', v_buyer, 100, 100, 'cancelled', 'school', 'pk44_seller') returning id into v_o2;
  insert into orders (order_no, user_id, subtotal, total_amount, status, delivery_method, seller_username)
    values ('PK44-F', v_buyer, 100, 100, 'completed', 'school', 'pk44_seller') returning id into v_o3;

  insert into payouts (order_id, kind, recipient_user_id, amount, status)
    values (v_o1, 'seller_payout', v_seller, 90, 'pending') returning id into v_p1;
  update payouts set status = 'succeeded' where id = v_p1;
  if (select count(*) from notification_outbox
       where dedupe_key = 'payout:' || v_p1 || ':sent' and user_id = v_seller and kind = 'payout_sent') <> 1 then
    raise exception 'TEST6 FAILED: ร้านไม่ได้รับแจ้งโอนเงิน';
  end if;
  update payouts set status = 'manual_paid' where id = v_p1;
  if (select count(*) from notification_outbox where dedupe_key = 'payout:' || v_p1 || ':sent') <> 1 then
    raise exception 'TEST6 FAILED: แจ้งโอนเงินซ้ำ';
  end if;

  insert into payouts (order_id, kind, recipient_user_id, amount, status)
    values (v_o2, 'buyer_refund', v_buyer, 100, 'pending') returning id into v_p2;
  update payouts set status = 'succeeded' where id = v_p2;
  if (select count(*) from notification_outbox
       where dedupe_key = 'payout:' || v_p2 || ':sent' and user_id = v_buyer and kind = 'refund_sent') <> 1 then
    raise exception 'TEST6 FAILED: ผู้ซื้อไม่ได้รับแจ้งคืนเงิน';
  end if;
  if (select count(*) from inbox_messages where user_id = v_buyer and kind = 'refund_sent' and route = '/order/track/' || v_o2) <> 1 then
    raise exception 'TEST6 FAILED: ข้อความคืนเงินไม่มี route ไปหน้าออเดอร์';
  end if;

  insert into payouts (order_id, kind, recipient_user_id, amount, status)
    values (v_o3, 'seller_payout', v_seller, 90, 'pending') returning id into v_p3;
  update payouts set status = 'failed' where id = v_p3;
  if (select count(*) from notification_outbox where dedupe_key = 'payout:' || v_p3 || ':sent') <> 0 then
    raise exception 'TEST6 FAILED: payout ที่ล้มเหลวไม่ควรแจ้งว่าโอนแล้ว';
  end if;

  raise notice 'TEST6 PASSED: payouts succeeded/manual_paid แจ้งผู้รับ (ซ้ำไม่แจ้ง, failed ไม่แจ้ง)';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST7: pickup_events เลื่อนวันจริง → แจ้งผู้ซื้อ; เหตุการณ์อื่น หรือวันเดิม ไม่แจ้ง
-- ---------------------------------------------------------------------------
select test.as_owner();
do $t$
declare
  v_buyer integer := (select id from users where username = 'pk44_buyer');
  v_oid integer := (select id from orders where order_no = 'PK44-A');
  v_ev bigint;
begin
  insert into pickup_events (order_id, event, pickup_date, from_date, to_date, reason)
    values (v_oid, 'assigned', date '2030-06-01', null, null, null);
  insert into pickup_events (order_id, event, pickup_date, from_date, to_date, reason)
    values (v_oid, 'admin_set', date '2030-06-01', date '2030-06-01', date '2030-06-01', 'ไม่เปลี่ยนวัน');
  if (select count(*) from notification_outbox where kind = 'pickup_postponed' and user_id = v_buyer) <> 0 then
    raise exception 'TEST7 FAILED: เหตุการณ์ที่ไม่ใช่การเลื่อนไม่ควรแจ้ง';
  end if;

  insert into pickup_events (order_id, event, pickup_date, from_date, to_date, reason)
    values (v_oid, 'auto_postponed', date '2030-06-02', date '2030-06-01', date '2030-06-02', 'วันหยุดที่แอดมินกำหนด')
    returning id into v_ev;
  if (select count(*) from notification_outbox
       where dedupe_key = 'pickup_event:' || v_ev and user_id = v_buyer and kind = 'pickup_postponed' and body like '%02/06/2030%') <> 1 then
    raise exception 'TEST7 FAILED: ไม่มีแจ้งการเลื่อนวันรับ';
  end if;

  raise notice 'TEST7 PASSED: เลื่อนวันรับจริงแจ้งผู้ซื้อ; assigned / วันเดิม ไม่แจ้ง';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST8: เตือนรับของวันนี้ (svc_enqueue_pickup_reminders) — เฉพาะออเดอร์ที่ยังไม่กดถึง, dedupe
--   เวลาอ้างอิงคงที่ (ไม่ขึ้นกับนาฬิกาจริง): ชั่วคราวแทนที่ app.bkk_today() = 2030-06-01 และ
--   app.bkk_now_time() = 16:30 น. แล้วตั้งปิดรับ 17:30 + เตือนก่อน 120 นาที ⇒ ช่วงเตือน [15:30, 17:30) ครอบคลุม 16:30
--   เสร็จแล้วคืนนิยามเดิมของทั้งสองฟังก์ชัน (ตรงกับ 20261018000100) และค่า system_settings เดิม
-- ---------------------------------------------------------------------------
select test.as_owner();
do $t$
declare
  v_buyer integer := (select id from users where username = 'pk44_buyer');
  v_buyer2 integer := (select id from users where username = 'pk44_buyer2');
  v_day date := date '2030-06-01';
  v_g integer;
  v_h integer;
  v_res jsonb;
  v_n integer;
begin
  create or replace function app.bkk_today()
  returns date
  language sql
  stable
  security definer
  set search_path = ''
  as $$ select date '2030-06-01' $$;

  create or replace function app.bkk_now_time()
  returns time
  language sql
  stable
  security definer
  set search_path = ''
  as $$ select time '16:30' $$;

  update system_settings
     set pickup_start_time = time '00:00',
         pickup_deadline_time = time '17:30',
         pickup_reminder_minutes = 120
   where id = 1;

  insert into orders (order_no, user_id, subtotal, total_amount, status, delivery_method, seller_username, pickup_date)
    values ('PK44-G', v_buyer, 100, 100, 'ready_for_pickup', 'school', 'pk44_seller', v_day)
    returning id into v_g;
  insert into orders (order_no, user_id, subtotal, total_amount, status, delivery_method, seller_username, pickup_date, buyer_arrived_at)
    values ('PK44-H', v_buyer2, 100, 100, 'ready_for_pickup', 'school', 'pk44_seller', v_day, now())
    returning id into v_h;

  v_res := public.svc_enqueue_pickup_reminders();
  if (v_res->>'candidates')::integer < 1 then
    raise exception 'TEST8 FAILED: ไม่พบออเดอร์ที่ควรเตือน (%)', v_res;
  end if;
  if (select count(*) from notification_outbox where dedupe_key = 'pickup_reminder:' || v_g || ':' || to_char(v_day, 'YYYY-MM-DD') and kind = 'pickup_reminder') <> 1 then
    raise exception 'TEST8 FAILED: ออเดอร์ที่ยังไม่กดถึงแล้วไม่ได้รับการเตือน';
  end if;
  if (select count(*) from notification_outbox where dedupe_key like 'pickup_reminder:' || v_h || ':%') <> 0 then
    raise exception 'TEST8 FAILED: ออเดอร์ที่กดถึงแล้วไม่ควรได้รับการเตือน';
  end if;

  perform public.svc_enqueue_pickup_reminders();
  select count(*) into v_n from notification_outbox where dedupe_key like 'pickup_reminder:' || v_g || ':%';
  if v_n <> 1 then
    raise exception 'TEST8 FAILED: การเตือนซ้ำไม่ถูก dedupe';
  end if;

  -- คืนนิยามเดิมของ helper เวลา (ตรงกับ 20261018000100_v3_orders_columns.sql)
  create or replace function app.bkk_today()
  returns date
  language sql
  stable
  security definer
  set search_path = ''
  as $$
    select (now() at time zone 'Asia/Bangkok')::date;
  $$;

  create or replace function app.bkk_now_time()
  returns time
  language sql
  stable
  security definer
  set search_path = ''
  as $$
    select (now() at time zone 'Asia/Bangkok')::time;
  $$;

  update system_settings
     set pickup_start_time = time '15:30',
         pickup_deadline_time = time '17:30',
         pickup_reminder_minutes = 15
   where id = 1;

  raise notice 'TEST8 PASSED: เตือนรับของวันนี้เฉพาะออเดอร์ที่ยังไม่กดถึง และ dedupe ต่อออเดอร์/วันนัด (เวลาคงที่)';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST9: enqueue ห้ามทำให้ธุรกรรมล้ม (FK / kind ไม่ถูกต้อง ถูกกลืน และไม่มีแถวค้าง)
-- ---------------------------------------------------------------------------
select test.as_owner();
do $t$
declare
  v_buyer integer := (select id from users where username = 'pk44_buyer');
  v_before integer;
begin
  select count(*) into v_before from inbox_messages;
  perform app.enqueue_notification(999999, 'payment_confirmed', 'x', 'y');
  perform app.enqueue_notification(v_buyer, 'BAD KIND!', 'หัวข้อ', 'เนื้อหา');
  if (select count(*) from inbox_messages) <> v_before then
    raise exception 'TEST9 FAILED: การเข้าคิวที่ล้มเหลวยังสร้างข้อความ inbox';
  end if;
  if (select count(*) from notification_outbox where user_id = 999999) <> 0 then
    raise exception 'TEST9 FAILED: มีแถว outbox ค้างจากการเข้าคิวที่ล้มเหลว';
  end if;
  raise notice 'TEST9 PASSED: enqueue ที่ล้มเหลวถูกกลืน ไม่ raise และไม่สร้างแถวค้าง';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST10: ประกาศ (แอดมิน) — ส่งรายคน: 1 แถวต่อผู้ใช้ แชร์ batch, push เข้าคิวโดยไม่สร้าง inbox ซ้ำ
-- ---------------------------------------------------------------------------
select test.as_owner();
do $t$
declare
  v_buyer integer := (select id from users where username = 'pk44_buyer');
  v_buyer2 integer := (select id from users where username = 'pk44_buyer2');
  v_res jsonb;
  v_batch uuid;
begin
  perform test.login_as('pk44_admin');
  v_res := public.admin_send_announcement('users', array[v_buyer, v_buyer2], 'ประกาศทดสอบ', 'เนื้อหาทดสอบ', '/home', true, null);
  v_batch := (v_res->>'batch_id')::uuid;

  perform test.as_owner();
  if (v_res->>'recipients_estimate')::integer <> 2 or (v_res->>'push_enqueued')::integer <> 2 then
    raise exception 'TEST10 FAILED: จำนวนผู้รับ/push ไม่ถูกต้อง (%)', v_res;
  end if;
  if (select count(*) from inbox_messages where batch_id = v_batch) <> 2 then
    raise exception 'TEST10 FAILED: ต้องมี 1 แถว inbox ต่อผู้รับ';
  end if;
  if (select count(*) from notification_outbox where kind = 'announcement' and dedupe_key like 'announcement:' || v_batch::text || ':%') <> 2 then
    raise exception 'TEST10 FAILED: push ของประกาศไม่ถูกเข้าคิว';
  end if;
  if (select count(*) from inbox_messages where batch_id = v_batch and source = 'system') <> 0 then
    raise exception 'TEST10 FAILED: push ของประกาศสร้างแถว inbox ซ้ำ';
  end if;

  perform test.login_as('pk44_admin');
  perform test.expect_fail($$select public.admin_send_announcement('nobody', null, 'หัวข้อ', 'เนื้อหา')$$, 'P0001', 'AUDIENCE_INVALID');
  perform test.expect_fail($$select public.admin_send_announcement('all', null, '', 'เนื้อหา')$$, 'P0001', 'VALIDATION_ERROR');
  perform test.expect_fail($$select public.admin_send_announcement('all', null, 'หัวข้อ', 'เนื้อหา', '/wallet')$$, 'P0001', 'ROUTE_INVALID');
  perform test.expect_fail($$select public.admin_send_announcement('all', null, 'หัวข้อ', 'เนื้อหา', '/history')$$, 'P0001', 'ROUTE_INVALID');
  perform test.expect_fail($$select public.admin_send_announcement('users', null, 'หัวข้อ', 'เนื้อหา')$$, 'P0001', 'RECIPIENTS_REQUIRED');

  perform test.login_as('pk44_buyer');
  perform test.expect_fail($$select public.admin_send_announcement('all', null, 'หัวข้อ', 'เนื้อหา')$$, '42501', 'FORBIDDEN');

  raise notice 'TEST10 PASSED: ประกาศรายคนแชร์ batch, push ไม่สร้าง inbox ซ้ำ, ตรวจกลุ่ม/ลิงก์/สิทธิ์แอดมิน';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST11: กลุ่มผู้รับของ broadcast + route — ผู้ซื้อเห็น all, ผู้ขายเห็น sellers, ทีมงานเห็น staff, ผู้ซื้อไม่เห็น staff/admins
-- ---------------------------------------------------------------------------
select test.as_owner();
do $t$
declare
  v_all bigint;
  v_sellers bigint;
  v_staff bigint;
  v_admins bigint;
  v_list jsonb;
begin
  perform test.login_as('pk44_admin');
  v_all := (public.admin_send_announcement('all', null, 'ทุกคน', 'ประกาศถึงทุกคน', '/coupons', false, null)->>'id')::bigint;
  v_sellers := (public.admin_send_announcement('sellers', null, 'ผู้ขาย', 'ประกาศถึงผู้ขาย', null, false, null)->>'id')::bigint;
  v_staff := (public.admin_send_announcement('staff', null, 'ทีมงาน', 'ประกาศถึงทีมงาน', null, false, null)->>'id')::bigint;
  v_admins := (public.admin_send_announcement('admins', null, 'แอดมิน', 'ประกาศถึงแอดมิน', null, false, null)->>'id')::bigint;

  perform test.login_as('pk44_buyer');
  v_list := public.list_my_inbox(100, null, false);
  if not exists (select 1 from jsonb_array_elements(v_list->'items') i where (i->>'id')::bigint = v_all) then
    raise exception 'TEST11 FAILED: ผู้ซื้อไม่เห็นประกาศถึงทุกคน';
  end if;
  if exists (select 1 from jsonb_array_elements(v_list->'items') i where (i->>'id')::bigint in (v_staff, v_admins)) then
    raise exception 'TEST11 FAILED: ผู้ซื้อเห็นประกาศที่ไม่ใช่กลุ่มของตน';
  end if;

  perform test.login_as('pk44_seller');
  v_list := public.list_my_inbox(100, null, false);
  if not exists (select 1 from jsonb_array_elements(v_list->'items') i where (i->>'id')::bigint = v_sellers) then
    raise exception 'TEST11 FAILED: ผู้ขายไม่เห็นประกาศถึงผู้ขาย';
  end if;

  perform test.login_as('pk44_staff');
  v_list := public.list_my_inbox(100, null, false);
  if not exists (select 1 from jsonb_array_elements(v_list->'items') i where (i->>'id')::bigint = v_staff) then
    raise exception 'TEST11 FAILED: ทีมงานไม่เห็นประกาศถึงทีมงาน';
  end if;
  if exists (select 1 from jsonb_array_elements(v_list->'items') i where (i->>'id')::bigint = v_admins) then
    raise exception 'TEST11 FAILED: ทีมงานเห็นประกาศถึงแอดมิน';
  end if;

  raise notice 'TEST11 PASSED: broadcast ตรงกลุ่มผู้รับ (all/sellers/staff/admins) และ route whitelist';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST12: อ่าน/ทำเครื่องหมาย/นับยังไม่อ่าน/แบ่งหน้า (cursor)
-- ---------------------------------------------------------------------------
select test.as_owner();
do $t$
declare
  v_list jsonb;
  v_first bigint;
  v_next bigint;
  v_marked jsonb;
  v_staff bigint := (select min(m.id) from inbox_messages m where m.audience = 'staff' and m.source = 'admin');
  v_unread integer;
begin
  perform test.login_as('pk44_buyer');
  v_list := public.list_my_inbox(100, null, false);
  if jsonb_array_length(v_list->'items') < 3 then
    raise exception 'TEST12 FAILED: จำนวนข้อความของผู้ซื้อน้อยเกินไป';
  end if;
  if (v_list->>'unread_count')::integer < 1 then
    raise exception 'TEST12 FAILED: unread_count ควรมากกว่า 0';
  end if;

  v_first := ((v_list->'items'->0)->>'id')::bigint;
  v_marked := public.mark_inbox_read(array[v_first]);
  if (v_marked->>'marked')::integer <> 1 then
    raise exception 'TEST12 FAILED: mark_inbox_read ไม่นับข้อความที่อ่านใหม่';
  end if;
  v_marked := public.mark_inbox_read(array[v_first]);
  if (v_marked->>'marked')::integer <> 0 then
    raise exception 'TEST12 FAILED: mark ซ้ำควรนับ 0';
  end if;
  v_marked := public.mark_inbox_read(array[v_staff]);
  if (v_marked->>'marked')::integer <> 0 then
    raise exception 'TEST12 FAILED: ผู้ซื้อทำเครื่องหมายข้อความที่ไม่ได้เห็นได้';
  end if;

  v_list := public.list_my_inbox(1, null, false);
  if jsonb_array_length(v_list->'items') <> 1 or v_list->>'next_before_id' is null then
    raise exception 'TEST12 FAILED: การแบ่งหน้าไม่ทำงาน';
  end if;
  v_next := (v_list->>'next_before_id')::bigint;
  v_list := public.list_my_inbox(1, v_next, false);
  if ((v_list->'items'->0)->>'id')::bigint >= v_next then
    raise exception 'TEST12 FAILED: cursor ต้องให้ข้อความที่เก่ากว่า';
  end if;

  v_marked := public.mark_all_inbox_read();
  v_unread := (public.get_inbox_unread_count()->>'unread_count')::integer;
  if v_unread <> 0 then
    raise exception 'TEST12 FAILED: หลัง mark_all ยังมีที่ยังไม่อ่าน (%)', v_unread;
  end if;
  if jsonb_array_length(public.list_my_inbox(100, null, true)->'items') <> 0 then
    raise exception 'TEST12 FAILED: กรองยังไม่อ่านควรว่าง';
  end if;

  raise notice 'TEST12 PASSED: อ่าน/ทำเครื่องหมาย/unread_count/แบ่งหน้า (cursor) ทำงานถูกต้อง';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST13: แอดมินลบประกาศ (soft) — ผู้ใช้ไม่เห็นอีก; ลบซ้ำไม่นับ; ผู้ไม่ใช่แอดมินลบไม่ได้
-- ---------------------------------------------------------------------------
select test.as_owner();
do $t$
declare
  v_all bigint := (select min(m.id) from inbox_messages m where m.audience = 'all' and m.source = 'admin' and m.title = 'ทุกคน');
  v_res jsonb;
  v_list jsonb;
begin
  perform test.login_as('pk44_admin');
  v_res := public.admin_delete_announcement(v_all);
  if (v_res->>'deleted')::boolean is not true then
    raise exception 'TEST13 FAILED: ลบประกาศไม่สำเร็จ';
  end if;
  v_res := public.admin_delete_announcement(v_all);
  if (v_res->>'deleted')::boolean is not false then
    raise exception 'TEST13 FAILED: ลบซ้ำควรได้ deleted=false';
  end if;

  perform test.login_as('pk44_buyer');
  v_list := public.list_my_inbox(100, null, false);
  if exists (select 1 from jsonb_array_elements(v_list->'items') i where (i->>'id')::bigint = v_all) then
    raise exception 'TEST13 FAILED: ประกาศที่ลบแล้วยังปรากฏให้ผู้ใช้';
  end if;
  perform test.expect_fail($$select public.admin_delete_announcement(1)$$, '42501', 'FORBIDDEN');

  raise notice 'TEST13 PASSED: ลบประกาศแบบ soft ซ่อนจากผู้ใช้ และผู้ไม่ใช่แอดมินลบไม่ได้';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST14: ประวัติประกาศ / ค้นหาผู้รับ (ไม่คืนโทรศัพท์/อีเมล) / สิทธิ์
-- ---------------------------------------------------------------------------
select test.as_owner();
do $t$
declare
  v_res jsonb;
begin
  perform test.login_as('pk44_admin');
  v_res := public.admin_list_announcements(100, 0);
  if jsonb_array_length(v_res->'items') < 3 then
    raise exception 'TEST14 FAILED: ประวัติประกาศน้อยเกินไป';
  end if;
  if not exists (select 1 from jsonb_array_elements(v_res->'items') i where i ? 'read_count' and i ? 'recipients_estimate') then
    raise exception 'TEST14 FAILED: ประวัติไม่มีจำนวนผู้อ่าน/ผู้รับ';
  end if;

  v_res := public.admin_search_users_for_announcement('pk44', 20);
  if jsonb_array_length(v_res) < 4 then
    raise exception 'TEST14 FAILED: การค้นหาผู้รับได้น้อยเกินไป';
  end if;
  if exists (select 1 from jsonb_array_elements(v_res) i where i ? 'phone' or i ? 'email') then
    raise exception 'TEST14 FAILED: การค้นหาคืนข้อมูลติดต่อ';
  end if;
  perform test.expect_fail($$select public.admin_search_users_for_announcement('p', 20)$$, 'P0001', 'VALIDATION_ERROR');

  perform test.login_as('pk44_buyer');
  perform test.expect_fail($$select public.admin_list_announcements(10, 0)$$, '42501', 'FORBIDDEN');
  perform test.expect_fail($$select public.admin_search_users_for_announcement('pk44', 5)$$, '42501', 'FORBIDDEN');

  raise notice 'TEST14 PASSED: ประวัติประกาศ, ค้นหาผู้รับไม่คืนข้อมูลติดต่อ, ผู้ไม่ใช่แอดมินถูกปฏิเสธ';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST15: จำกัดอัตรา 20 ประกาศต่อแอดมินต่อชั่วโมง
-- ---------------------------------------------------------------------------
select test.as_owner();
do $t$
declare
  v_buyer integer := (select id from users where username = 'pk44_buyer');
  v_cnt integer;
begin
  perform test.login_as('pk44_admin');
  perform test.as_owner();
  select count(distinct coalesce(m.batch_id::text, m.id::text)) into v_cnt
    from inbox_messages m
   where m.source = 'admin' and m.created_by = app.current_user_id()
     and m.created_at > now() - interval '1 hour';
  perform test.login_as('pk44_admin');
  for i in 1 .. greatest(20 - v_cnt, 0) loop
    perform public.admin_send_announcement('users', array[v_buyer], 'ทดสอบอัตรา', 'เนื้อหา', null, false, null);
  end loop;
  perform test.expect_fail(format($$select public.admin_send_announcement('users', array[%s], 'ทดสอบอัตรา', 'เนื้อหา', null, false, null)$$, v_buyer), 'P0001', 'RATE_LIMITED');

  raise notice 'TEST15 PASSED: ประกาศเกิน 20 ครั้งต่อชั่วโมงถูกปฏิเสธ (RATE_LIMITED)';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST16: โทเคน push — ตรวจรูปแบบ, สูงสุด 10 ต่อผู้ใช้, ย้ายบัญชี, ยกเลิก, anon ไม่มีสิทธิ์
-- ---------------------------------------------------------------------------
select test.as_owner();
do $t$
declare
  v_buyer integer := (select id from users where username = 'pk44_buyer');
  v_buyer2 integer := (select id from users where username = 'pk44_buyer2');
  v_cnt integer;
  v_owner integer;
  v_res jsonb;
begin
  perform test.login_as('pk44_buyer');
  v_res := public.register_push_token('pk44-token-aaaaaaaaaaaaaaaaaaaa', 'android');
  if (v_res->>'registered')::boolean is not true then
    raise exception 'TEST16 FAILED: ลงทะเบียนโทเคนไม่สำเร็จ';
  end if;
  perform test.expect_fail($$select public.register_push_token('short', 'android')$$, 'P0001', 'TOKEN_INVALID');
  perform test.expect_fail($$select public.register_push_token('pk44 token with spaces 123456', 'android')$$, 'P0001', 'TOKEN_INVALID');
  perform test.expect_fail($$select public.register_push_token('pk44-token-bbbbbbbbbbbbbbbbbbbb', 'web')$$, 'P0001', 'VALIDATION_ERROR');

  for i in 1 .. 12 loop
    perform public.register_push_token('pk44-token-' || lpad(i::text, 2, '0') || '-xxxxxxxxxxxxxxxxxxxx', 'android');
  end loop;
  perform test.as_owner();
  select count(*) into v_cnt from push_tokens where user_id = v_buyer;
  perform test.login_as('pk44_buyer');
  if v_cnt > 10 or v_cnt < 1 then
    raise exception 'TEST16 FAILED: จำนวนโทเคนต่อผู้ใช้ต้องไม่เกิน 10 (ได้ %)', v_cnt;
  end if;

  perform test.login_as('pk44_buyer2');
  perform public.register_push_token('pk44-token-12-xxxxxxxxxxxxxxxxxxxx', 'android');
  perform test.as_owner();
  select user_id into v_owner from push_tokens where token = 'pk44-token-12-xxxxxxxxxxxxxxxxxxxx';
  perform test.login_as('pk44_buyer2');
  if v_owner is distinct from v_buyer2 then
    raise exception 'TEST16 FAILED: โทเคนไม่ถูกย้ายไปบัญชีที่ล็อกอินอยู่';
  end if;
  if (public.unregister_push_token('pk44-token-12-xxxxxxxxxxxxxxxxxxxx')->>'removed')::boolean is not true then
    raise exception 'TEST16 FAILED: ยกเลิกโทเคนของตนเองไม่สำเร็จ';
  end if;
  if (public.unregister_push_token('pk44-token-12-xxxxxxxxxxxxxxxxxxxx')->>'removed')::boolean is not false then
    raise exception 'TEST16 FAILED: ยกเลิกซ้ำควรได้ removed=false';
  end if;

  perform test.as_anon();
  perform test.expect_fail($$select public.register_push_token('pk44-anon-token-xxxxxxxxxxxx', 'android')$$, '42501', null);

  raise notice 'TEST16 PASSED: โทเคน push ตรวจรูปแบบ, จำกัด 10 ต่อผู้ใช้, ย้ายบัญชี, anon ไม่มีสิทธิ์';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST17: worker (service_role) — claim / report (sent, failed + ลบโทเคนที่ใช้ไม่ได้) / cleanup; ผู้ใช้ทั่วไปเรียกไม่ได้
-- ---------------------------------------------------------------------------
select test.as_owner();
do $t$
declare
  v_items jsonb;
  v_n integer;
  v_it1 jsonb;
  v_it2 jsonb;
  v_tok_id bigint;
  v_tok_before integer;
  v_res jsonb;
begin
  perform test.logout();
  v_items := public.svc_outbox_claim(200);
  v_n := jsonb_array_length(v_items);
  if v_n < 2 then
    raise exception 'TEST17 FAILED: claim ควรได้อย่างน้อย 2 รายการ (ได้ %)', v_n;
  end if;
  v_it1 := v_items->0;
  v_it2 := v_items->1;
  if jsonb_array_length(v_it1->'tokens') < 1 then
    raise exception 'TEST17 FAILED: รายการที่ claim ต้องมีโทเคนของผู้รับ';
  end if;
  if (select status from notification_outbox where id = (v_it1->>'outbox_id')::bigint) <> 'sending' then
    raise exception 'TEST17 FAILED: รายการที่ claim แล้วต้องเป็น sending';
  end if;

  v_tok_id := (v_it2->'tokens'->0->>'id')::bigint;
  select count(*) into v_tok_before from push_tokens where user_id = (v_it2->>'user_id')::integer;

  v_res := public.svc_outbox_report(jsonb_build_array(
    jsonb_build_object('outbox_id', (v_it1->>'outbox_id')::bigint, 'status', 'sent'),
    jsonb_build_object('outbox_id', (v_it2->>'outbox_id')::bigint, 'status', 'failed', 'error', 'FCM_UNREGISTERED',
                       'invalid_token_ids', jsonb_build_array(v_tok_id))
  ));
  if (select status from notification_outbox where id = (v_it1->>'outbox_id')::bigint) <> 'sent' then
    raise exception 'TEST17 FAILED: รายการที่ส่งสำเร็จต้องเป็น sent';
  end if;
  if (select status from notification_outbox where id = (v_it2->>'outbox_id')::bigint) <> 'failed' then
    raise exception 'TEST17 FAILED: รายการที่ล้มเหลวต้องเป็น failed';
  end if;
  if exists (select 1 from push_tokens where id = v_tok_id) then
    raise exception 'TEST17 FAILED: โทเคนที่ FCM ตอบว่าใช้ไม่ได้ต้องถูกลบ';
  end if;

  v_res := public.svc_outbox_cleanup();
  if not (v_res ? 'expired' and v_res ? 'deleted_outbox' and v_res ? 'deleted_tokens') then
    raise exception 'TEST17 FAILED: cleanup คืนค่าไม่ครบ';
  end if;

  perform test.login_as('pk44_buyer');
  perform test.expect_fail($$select public.svc_outbox_claim(5)$$, '42501', null);
  perform test.expect_fail($$select public.svc_enqueue_pickup_reminders()$$, '42501', null);

  raise notice 'TEST17 PASSED: claim/report (sent, failed, ลบโทเคนที่ใช้ไม่ได้)/cleanup ทำงาน; ผู้ใช้ทั่วไปเรียกไม่ได้';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST18: admin_update_system_settings — whitelist, ชนิด, ช่วง, CHECK, audit, no-op, ค่าว่าง
-- ---------------------------------------------------------------------------
select test.as_owner();
do $t$
declare
  v_keys text[] := array[
    'is_maintenance_mode','allow_new_registrations','require_shop_verification','auto_approve_products',
    'allow_customer_reviews','enable_cod','school_delivery_enabled','weekends_closed','orders_paused',
    'seller_coupons_enabled','ai_chat_enabled','api_timeout','home_auto_close_days','school_auto_close_days',
    'payment_expiry_minutes','pickup_reminder_minutes','pickup_max_advance_days','refund_window_hours',
    'coupon_valid_days','seller_coupon_max_active','daily_order_cap','home_delivery_fee','market_commission_rate',
    'min_withdraw_amount','seller_coupon_max_percent','seller_coupon_max_amount','system_version',
    'pickup_location_text','orders_paused_message','app_logo_url','order_cutoff_time','pickup_start_time',
    'pickup_deadline_time'
  ];
  v_patch jsonb;
  v_res jsonb;
  v_audit integer;
begin
  perform test.login_as('pk44_admin');
  perform test.as_owner();

  -- round trip: ทุกคีย์ใน whitelist ต้องมีคอลัมน์จริงและค่าเดิมต้องผ่านการตรวจ (ไม่มีการเปลี่ยนแปลง)
  select jsonb_object_agg(k, to_jsonb(s) -> k) into v_patch
    from public.system_settings s, unnest(v_keys) k
   where s.id = 1;
  perform test.login_as('pk44_admin');
  v_res := public.admin_update_system_settings(p_settings => v_patch);
  if jsonb_array_length(v_res->'changed') <> 0 then
    raise exception 'TEST18 FAILED: round trip ไม่ควรเปลี่ยนค่า (%)', v_res->'changed';
  end if;

  perform test.as_owner();
  perform test.login_as('pk44_admin');
  v_res := public.admin_update_system_settings('{"school_delivery_enabled": false, "pickup_location_text": "ประตู 1 (ทดสอบ)", "daily_order_cap": 50}'::jsonb);
  if not (v_res->'changed' ? 'school_delivery_enabled' and v_res->'changed' ? 'pickup_location_text' and v_res->'changed' ? 'daily_order_cap') then
    raise exception 'TEST18 FAILED: คีย์ที่เปลี่ยนไม่ถูกรายงาน (%)', v_res;
  end if;
  perform test.as_owner();
  if (select school_delivery_enabled or daily_order_cap <> 50 from system_settings where id = 1) then
    raise exception 'TEST18 FAILED: ค่าใหม่ไม่ถูกบันทึก';
  end if;
  perform test.as_owner();
  select count(*) into v_audit from audit_log where action = 'system_settings.updated' and entity_id = '1';
  if v_audit < 1 then
    raise exception 'TEST18 FAILED: ไม่มี audit ของการแก้ค่าระบบ';
  end if;

  perform test.login_as('pk44_admin');
  v_res := public.admin_update_system_settings('{"daily_order_cap": null}'::jsonb);
  perform test.as_owner();
  if not (v_res->'changed' ? 'daily_order_cap') or (select daily_order_cap from system_settings where id = 1) is not null then
    raise exception 'TEST18 FAILED: ตั้ง daily_order_cap เป็นค่าว่างไม่สำเร็จ';
  end if;

  perform test.expect_fail($$select public.admin_update_system_settings('{"pickup_enabled": true}')$$, 'P0001', 'SETTING_KEY_NOT_ALLOWED');
  perform test.expect_fail($$select public.admin_update_system_settings('{"wallet_balance": 1}')$$, 'P0001', 'SETTING_KEY_NOT_ALLOWED');
  perform test.expect_fail($$select public.admin_update_system_settings('{"school_delivery_enabled": "yes"}')$$, 'P0001', 'SETTING_VALUE_INVALID');
  perform test.expect_fail($$select public.admin_update_system_settings('{"order_cutoff_time": "8pm"}')$$, 'P0001', 'SETTING_VALUE_INVALID');
  perform test.expect_fail($$select public.admin_update_system_settings('{"home_delivery_fee": null}')$$, 'P0001', 'SETTING_VALUE_INVALID');
  perform test.expect_fail($$select public.admin_update_system_settings('{"api_timeout": 0}')$$, 'P0001', 'SETTING_OUT_OF_RANGE');
  perform test.expect_fail($$select public.admin_update_system_settings('{"market_commission_rate": 101}')$$, 'P0001', 'SETTING_OUT_OF_RANGE');
  perform test.expect_fail($$select public.admin_update_system_settings('{"pickup_deadline_time": "15:00"}')$$, 'P0001', 'SETTING_CONSTRAINT');
  perform test.expect_fail($$select public.admin_update_system_settings('[]')$$, 'P0001', 'VALIDATION_ERROR');

  perform test.login_as('pk44_buyer');
  perform test.expect_fail($$select public.admin_update_system_settings('{"enable_cod": false}')$$, '42501', 'FORBIDDEN');

  -- คืนค่าเดิม
  perform test.as_owner();
  update system_settings
     set school_delivery_enabled = true,
         pickup_location_text = 'ประตู 7 โรงเรียนชลประทานวิทยา',
         daily_order_cap = null
   where id = 1;

  raise notice 'TEST18 PASSED: ตั้งค่าระบบผ่าน RPC: whitelist, ชนิด, ช่วง, CHECK, ค่าว่าง, audit, สิทธิ์แอดมิน';
end
$t$;

select test.logout();
