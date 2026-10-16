-- stage: pre
-- ============================================================================
-- smoke_42b_pickup_review_fixes.sql — ทดสอบการแก้รีวิว (PORT-V3-PLAN §8 ข้อ 6, 7, NICE)
--   migrations: 20261018000300_pickup_staff_ops.sql, 20261018000200_pickup_core.sql,
--               20261018000650_order_notify_triggers.sql
--   ครอบคลุม: buyer_confirm_received(int,int) = service_role เท่านั้น; auto_complete ไม่ปิดออเดอร์ที่มีรหัสแต่ยังไม่ส่งมอบ;
--             get_order_pickup มี handed_over_at; ข้อความแจ้งเตือนพร้อมรับไม่มีประโยครหัส
-- Fixtures: prefix rvk_
-- ============================================================================

set client_min_messages = notice;

insert into users (username, password_hash, level, first_name, last_name, phone)
values
  ('rvk_admin',  'x', 'admin', 'Admin', 'Rvk', '0800009101'),
  ('rvk_seller', 'x', 'user',  'Seller', 'Rvk', '0800009102'),
  ('rvk_buyer',  'x', 'user',  'Buyer', 'Rvk', '0800009103'),
  ('rvk_buyer2', 'x', 'user',  'Buyer2', 'Rvk', '0800009104')
on conflict do nothing;

insert into products (name, price, stock, status, added_by)
values ('rvk_p1', 100, 1000, 'อนุมัติ', 'rvk_seller');

insert into shops (user_id, shop_name, status)
select u.id, 'rvk_shop', 'approved' from users u where u.username = 'rvk_seller';

-- สร้างออเดอร์ school ที่ชำระแล้ว (สถานะ paid) คืน order id
create or replace function test.rvk_new_school_order(p_buyer text)
returns integer
language plpgsql
as $$
declare
  v_buyer integer;
  v_p integer;
  v_res json;
  v_oid integer;
  v_pid integer;
  v_amt numeric;
begin
  select id into v_buyer from public.users where username = p_buyer;
  select id into v_p from public.products where name = 'rvk_p1';
  v_res := public.create_order(v_buyer, jsonb_build_array(jsonb_build_object('product_id', v_p, 'qty', 1)), null, null, 'school');
  v_oid := (v_res->'orders'->0->>'id')::integer;
  v_pid := (v_res->'payment'->>'id')::integer;
  select amount into v_amt from public.payments where id = v_pid;
  perform public.confirm_payment(v_pid, v_amt, 'RVK-' || v_oid::text, '{"test":true}'::jsonb);
  return v_oid;
end;
$$;

-- ---------------------------------------------------------------------------
-- TEST1: buyer_confirm_received(int,int) เรียกตรงจาก client ไม่ได้ (service_role เท่านั้น); wrapper ของผู้ซื้อยังใช้ได้
-- ---------------------------------------------------------------------------
do $t$
begin
  if has_function_privilege('anon', 'public.buyer_confirm_received(integer,integer)', 'execute')
     or has_function_privilege('authenticated', 'public.buyer_confirm_received(integer,integer)', 'execute')
     or not has_function_privilege('service_role', 'public.buyer_confirm_received(integer,integer)', 'execute') then
    raise exception 'TEST1 FAILED: buyer_confirm_received(int,int) ต้องเป็น service_role เท่านั้น';
  end if;
  if not has_function_privilege('authenticated', 'public.buyer_confirm_received(integer)', 'execute') then
    raise exception 'TEST1 FAILED: wrapper buyer_confirm_received(int) ต้องเรียกได้';
  end if;
  raise notice 'TEST1 PASSED: buyer_confirm_received(int,int) เฉพาะ service_role; wrapper เรียกได้';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST2: get_order_pickup มี handed_over_at (null ก่อนส่งมอบ, มีค่าหลังส่งมอบ)
-- ---------------------------------------------------------------------------
do $t$
declare
  v_oid integer := test.rvk_new_school_order('rvk_buyer');
  v jsonb;
begin
  update public.orders set status = 'ready_for_pickup', escrow_status = 'released', arrived_at = now(),
         pickup_date = (now() at time zone 'Asia/Bangkok')::date
   where id = v_oid;
  perform test.login_as('rvk_buyer', true);
  v := public.get_order_pickup(v_oid)::jsonb;
  if not (v ? 'handed_over_at') or v->'handed_over_at' <> 'null'::jsonb then
    raise exception 'TEST2 FAILED: ก่อนส่งมอบ handed_over_at ต้องมีคีย์และเป็น null (%)', v;
  end if;
  perform test.logout();

  update public.orders set handed_over_at = now() where id = v_oid;
  perform test.login_as('rvk_buyer', true);
  v := public.get_order_pickup(v_oid)::jsonb;
  if (v->>'handed_over_at') is null then
    raise exception 'TEST2 FAILED: หลังส่งมอบ handed_over_at ต้องมีค่า (%)', v;
  end if;
  perform test.logout();
  perform test.put('rvk_oid_handed', v_oid::text);
  raise notice 'TEST2 PASSED: get_order_pickup คืน handed_over_at';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST3: auto_complete_orders ไม่ปิดออเดอร์ที่มีรหัสรับของแต่ยังไม่ส่งมอบ; ปิดได้เมื่อส่งมอบแล้ว
--        (ออเดอร์เก่าที่ไม่มีรหัส ปิดได้ตามเดิม)
-- ---------------------------------------------------------------------------
do $t$
declare
  v_today date := (now() at time zone 'Asia/Bangkok')::date;
  v_coded integer := test.rvk_new_school_order('rvk_buyer2');
  v_legacy integer := test.rvk_new_school_order('rvk_buyer2');
  v_status text;
begin
  -- ออเดอร์มีรหัส: พร้อมรับและพ้นวันปิดอัตโนมัติ แต่ยังไม่ส่งมอบ
  update public.orders
     set status = 'ready_for_pickup', escrow_status = 'released', arrived_at = now() - interval '10 days',
         pickup_date = v_today - 10
   where id = v_coded;
  -- confirm_payment สร้างรหัสให้แล้ว (school); กำหนดวันนัด/รหัสที่รู้ค่าเพื่อให้ทดสอบ
  update public.pickup_codes set pickup_date = v_today - 10, code = '7531' where order_id = v_coded;

  -- ออเดอร์เก่าไม่มีรหัส: ปิดได้ตามเดิม (ลบแถวรหัสที่ระบบสร้างให้ตอนชำระ)
  delete from public.pickup_codes where order_id = v_legacy;
  update public.orders
     set status = 'ready_for_pickup', escrow_status = 'released', arrived_at = now() - interval '10 days',
         pickup_date = v_today - 10
   where id = v_legacy;

  perform public.auto_complete_orders();

  select status into v_status from public.orders where id = v_coded;
  if v_status <> 'ready_for_pickup' then
    raise exception 'TEST3 FAILED: ออเดอร์มีรหัสที่ยังไม่ส่งมอบต้องไม่ถูกปิดอัตโนมัติ (status=%)', v_status;
  end if;
  select status into v_status from public.orders where id = v_legacy;
  if v_status <> 'completed' then
    raise exception 'TEST3 FAILED: ออเดอร์เก่าไม่มีรหัสต้องถูกปิดตามเดิม (status=%)', v_status;
  end if;

  -- ส่งมอบแล้ว (ย้อนหลัง 10 วัน) -> ปิดได้
  update public.orders set handed_over_at = now() - interval '10 days' where id = v_coded;
  perform public.auto_complete_orders();
  select status into v_status from public.orders where id = v_coded;
  if v_status <> 'completed' then
    raise exception 'TEST3 FAILED: ส่งมอบแล้วต้องถูกปิดอัตโนมัติ (status=%)', v_status;
  end if;
  raise notice 'TEST3 PASSED: auto_complete ไม่ปิดออเดอร์มีรหัสที่ยังไม่ส่งมอบ; ปิดหลังส่งมอบ/ออเดอร์เก่าปิดได้';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST4: ข้อความแจ้งเตือนพร้อมรับไม่มีประโยค "ไม่ต้องแสดงรหัส"
-- ---------------------------------------------------------------------------
do $t$
declare
  v_oid integer := test.rvk_new_school_order('rvk_buyer');
  v_body text;
begin
  update public.orders set status = 'ready_for_pickup', escrow_status = 'released', arrived_at = now(),
         pickup_date = (now() at time zone 'Asia/Bangkok')::date
   where id = v_oid;
  select body into v_body from public.notification_outbox
   where user_id = (select id from public.users where username = 'rvk_buyer')
     and kind = 'order_ready' order by id desc limit 1;
  if v_body is null then
    raise exception 'TEST4 FAILED: ต้องมีแจ้งเตือน order_ready';
  end if;
  if v_body like '%ไม่ต้องแสดงรหัส%' then
    raise exception 'TEST4 FAILED: ข้อความแจ้งเตือนมีประโยครหัส: %', v_body;
  end if;
  raise notice 'TEST4 PASSED: ข้อความแจ้งเตือนพร้อมรับไม่มีประโยครหัส';
end
$t$;

do $t$
begin
  raise notice 'smoke_42b: ครบทุกเคส (แก้รีวิว pickup)';
end
$t$;
