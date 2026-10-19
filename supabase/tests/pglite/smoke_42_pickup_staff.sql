-- stage: pre
-- ============================================================================
-- smoke_42_pickup_staff.sql (BE-2) — รับที่โรงเรียน ส่วน B: เจ้าหน้าที่ / ส่งมอบ / unclaimed / เลื่อนรอบ
--   migrations: 20261018000100 (orders/pickup_codes/pickup_events), 20261018000200 (pickup_reschedule_next),
--               20261018000300_pickup_staff_ops.sql
--   ครอบคลุม: ส่งมอบด้วยรหัส (ผิด/ล็อก 5 ครั้ง 15 นาที/ใช้ร่วมกันข้ามเจ้าหน้าที่), ส่งมอบไม่ปิดออเดอร์,
--   ผู้ซื้อยืนยันเองหลังส่งมอบ, unclaimed + ส่งมอบย้อนหลัง, auto_complete นับจากส่งมอบ,
--   เลื่อนอัตโนมัติ/แจ้งแอดมินเมื่อครบ 3 ครั้ง, รายการไม่มีเบอร์/รหัส, สิทธิ์ EXECUTE
-- วันที่อ้างอิงคำนวณจาก test.sx_today() เพื่อไม่ขึ้นกับนาฬิกาจริง (ยกเว้นการกำหนดวันล่วงหน้า/ย้อนหลังสัมพัทธ์)
-- ============================================================================

set client_min_messages = notice;

-- ---------------------------------------------------------------------------
-- Fixtures (prefix sx_) และตัวช่วยในสคีมา test (ไม่สร้างฟังก์ชันใน public)
-- ---------------------------------------------------------------------------
insert into users (username, password_hash, level, first_name, last_name, phone)
values
  ('sx_admin',   'x', 'admin', 'Admin', 'Sx', '0800002101'),
  ('sx_staff',   'x', 'staff', 'Staff', 'Sx', '0800002102'),
  ('sx_staff2',  'x', 'staff', 'Staff2', 'Sx', '0800002103'),
  ('sx_seller',  'x', 'user',  'Seller', 'Sx', '0800002104'),
  ('sx_buyer',   'x', 'user',  'Buyer', 'Sx', '0800002105'),
  ('sx_buyer2',  'x', 'user',  'Buyer2', 'Sx', '0800002106')
on conflict do nothing;

insert into products (name, price, stock, status, added_by)
values ('sx_p1', 100, 1000, 'อนุมัติ', 'sx_seller');

insert into shops (user_id, shop_name, status)
select u.id, 'sx_shop', 'approved' from users u where u.username = 'sx_seller';

-- สร้างออเดอร์ school ที่ชำระแล้ว (สถานะ paid) คืนค่า order id
create or replace function test.sx_new_school_order(p_buyer text)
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
  select id into v_p from public.products where name = 'sx_p1';
  v_res := public.create_order(v_buyer, jsonb_build_array(jsonb_build_object('product_id', v_p, 'qty', 2)), null, null, 'school');
  v_oid := (v_res->'orders'->0->>'id')::integer;
  v_pid := (v_res->'payment'->>'id')::integer;
  select amount into v_amt from public.payments where id = v_pid;
  perform public.confirm_payment(v_pid, v_amt, 'SX-' || v_oid::text, '{"test":true}'::jsonb);
  return v_oid;
end;
$$;

create or replace function test.sx_today()
returns date
language sql
as $$
  select (now() at time zone 'Asia/Bangkok')::date;
$$;

-- ทำให้ออเดอร์พร้อมรับ (เจ้าหน้าที่รับเข้าแล้ว: escrow released) วันนัด p_date และรหัสใหม่ คืนรหัส
create or replace function test.sx_make_ready(p_oid integer, p_date date)
returns text
language plpgsql
as $$
declare
  v_code text;
begin
  update public.orders
    set status = 'ready_for_pickup', escrow_status = 'released', arrived_at = now(), pickup_date = p_date
    where id = p_oid;
  v_code := app.gen_pickup_code(p_date);
  update public.pickup_codes set pickup_date = p_date, code = v_code where order_id = p_oid;
  return v_code;
end;
$$;

create or replace function test.sx_code(p_oid integer)
returns text
language sql
as $$
  select code from public.pickup_codes where order_id = p_oid;
$$;

-- ---------------------------------------------------------------------------
-- TEST1: สิทธิ์ — ผู้ซื้อทั่วไปเรียกฟังก์ชันเจ้าหน้าที่ไม่ได้ (42501); เจ้าหน้าที่เรียกได้
-- ---------------------------------------------------------------------------
do $t$
declare
  v_oid integer;
  v_code text;
begin
  perform test.as_owner();
  v_oid := test.sx_new_school_order('sx_buyer');
  v_code := test.sx_make_ready(v_oid, test.sx_today());
  perform test.put('sx_A', v_oid::text);
  perform test.put('sx_code_A', v_code);

  perform test.login_as('sx_buyer', true);
  perform test.expect_fail('select public.staff_list_pickup_orders()', '42501', null);
  perform test.expect_fail('select public.staff_pack_list()', '42501', null);
  perform test.expect_fail(format('select public.staff_handover_order(%s, %L)', v_oid, v_code), '42501', null);
  perform test.expect_fail(format('select public.staff_mark_unclaimed(array[%s])', v_oid), '42501', null);
  perform test.expect_fail(format('select public.staff_postpone_order(%s)', v_oid), '42501', null);

  perform test.login_as('sx_staff', true);
  perform public.staff_list_pickup_orders();
  perform public.staff_pack_list();
  perform test.logout();

  raise notice 'TEST1 PASSED: ผู้ซื้อเรียกฟังก์ชันเจ้าหน้าที่ไม่ได้ (42501); เจ้าหน้าที่เรียกได้';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST2: รายการเจ้าหน้าที่ — มีชื่อผู้ซื้อ/สินค้า; ไม่มีเบอร์/รหัส; ค้นด้วยรหัสไม่ได้ (ค้นด้วยชื่อได้)
-- ---------------------------------------------------------------------------
do $t$
declare
  v_oid integer := test.get('sx_A')::integer;
  v_code text := test.get('sx_code_A');
  v_res jsonb;
  v_row jsonb;
begin
  perform test.login_as('sx_staff', true);
  v_res := public.staff_list_pickup_orders(p_date => test.sx_today());

  select x into v_row from jsonb_array_elements(v_res->'orders') x where (x->>'order_id')::integer = v_oid;
  if v_row is null then
    raise exception 'TEST2 FAILED: ไม่พบออเดอร์ A ในรายการวันนี้';
  end if;
  if v_row->>'buyer_name' <> 'Buyer Sx' then
    raise exception 'TEST2 FAILED: buyer_name = %', v_row->>'buyer_name';
  end if;
  if jsonb_array_length(v_row->'items') < 1 or (v_row->'items'->0->>'product_name') <> 'sx_p1' then
    raise exception 'TEST2 FAILED: items ไม่ถูกต้อง %', v_row->'items';
  end if;
  if v_row->>'buyer_phone' is distinct from '0800002105' then
    raise exception 'TEST2 FAILED: buyer_phone = %', v_row->>'buyer_phone';
  end if;
  if v_row ? 'pickup_code' or v_row ? 'phone' or v_row ? 'address' then
    raise exception 'TEST2 FAILED: รายการมีคีย์ที่ห้ามส่ง %', v_row;
  end if;

  -- ค้นด้วยรหัสรับของต้องไม่พบ (กันการไล่เดารหัส)
  v_res := public.staff_list_pickup_orders(p_date => test.sx_today(), p_search => v_code);
  if exists (select 1 from jsonb_array_elements(v_res->'orders') x where (x->>'order_id')::integer = v_oid) then
    raise exception 'TEST2 FAILED: ค้นด้วยรหัสรับของต้องไม่พบออเดอร์';
  end if;
  -- ค้นด้วยชื่อผู้ซื้อต้องพบ
  v_res := public.staff_list_pickup_orders(p_date => test.sx_today(), p_search => 'Buyer Sx');
  if not exists (select 1 from jsonb_array_elements(v_res->'orders') x where (x->>'order_id')::integer = v_oid) then
    raise exception 'TEST2 FAILED: ค้นด้วยชื่อผู้ซื้อไม่พบออเดอร์';
  end if;
  if (v_res->'counts'->>'ready_for_pickup')::integer < 1 then
    raise exception 'TEST2 FAILED: counts.ready_for_pickup ไม่ถูกต้อง %', v_res->'counts';
  end if;
  perform test.logout();

  raise notice 'TEST2 PASSED: รายการเจ้าหน้าที่มีชื่อ/สินค้า ไม่มีเบอร์/รหัส ค้นด้วยรหัสไม่ได้ และค้นด้วยชื่อได้';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST3: pack list — รวมตามสินค้า/ร้าน (สินค้า sx_p1 ร้าน sx_shop) โดยไม่มีข้อมูลผู้ซื้อ
-- ---------------------------------------------------------------------------
do $t$
declare
  v_res jsonb;
begin
  perform test.login_as('sx_staff', true);
  v_res := public.staff_pack_list(p_date => test.sx_today());
  if not exists (
       select 1 from jsonb_array_elements(v_res->'by_product') x
       where x->>'product_name' = 'sx_p1' and x->>'shop_name' = 'sx_shop' and (x->>'total_qty')::integer >= 2
     ) then
    raise exception 'TEST3 FAILED: by_product ไม่มี sx_p1/sx_shop %', v_res->'by_product';
  end if;
  if not exists (select 1 from jsonb_array_elements(v_res->'by_shop') x where x->>'shop_name' = 'sx_shop') then
    raise exception 'TEST3 FAILED: by_shop ไม่มี sx_shop';
  end if;
  if position('Buyer Sx' in v_res::text) > 0 or position('0800002105' in v_res::text) > 0 or v_res::text like '%buyer_phone%' then
    raise exception 'TEST3 FAILED: pack list มีข้อมูลผู้ซื้อ';
  end if;
  perform test.logout();

  raise notice 'TEST3 PASSED: pack list รวมตามสินค้า/ร้าน และไม่มีข้อมูลผู้ซื้อ';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST4: รหัสผิด ⇒ ok:false CODE_MISMATCH (ไม่ raise), attempts_left = 4, บันทึก handover_failed, ยังไม่ส่งมอบ
-- ---------------------------------------------------------------------------
do $t$
declare
  v_oid integer := test.get('sx_A')::integer;
  v_code text := test.get('sx_code_A');
  v_wrong text := case when v_code = '0000' then '1111' else '0000' end;
  v_res jsonb;
  v_n integer;
  v_handed timestamptz;
  v_status text;
begin
  perform test.login_as('sx_staff', true);
  v_res := public.staff_handover_order(v_oid, v_wrong);
  if (v_res->>'ok')::boolean is not false or v_res->>'error' <> 'CODE_MISMATCH' or (v_res->>'attempts_left')::integer <> 4 then
    raise exception 'TEST4 FAILED: ผลรหัสผิด %', v_res;
  end if;
  perform test.logout();

  perform test.as_owner();
  select count(*) into v_n from public.pickup_events where order_id = v_oid and event = 'handover_failed';
  select handed_over_at, status into v_handed, v_status from public.orders where id = v_oid;
  if v_n <> 1 or v_handed is not null or v_status <> 'ready_for_pickup' then
    raise exception 'TEST4 FAILED: events=% handed=% status=%', v_n, v_handed, v_status;
  end if;

  raise notice 'TEST4 PASSED: รหัสผิดคืน CODE_MISMATCH/attempts_left 4 (ไม่ raise), บันทึก handover_failed, ยังไม่ส่งมอบ';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST5: ผิดครบ 5 ครั้งใน 15 นาที ⇒ ครั้งที่ 5 attempts_left 0; ครั้งถัดไป (แม้รหัสถูก) raise HANDOVER_LOCKED
-- ---------------------------------------------------------------------------
do $t$
declare
  v_oid integer := test.get('sx_A')::integer;
  v_code text := test.get('sx_code_A');
  v_wrong text := case when v_code = '0000' then '1111' else '0000' end;
  v_res jsonb;
  i integer;
begin
  perform test.login_as('sx_staff', true);
  for i in 1..4 loop
    v_res := public.staff_handover_order(v_oid, v_wrong);
  end loop;
  if (v_res->>'attempts_left')::integer <> 0 then
    raise exception 'TEST5 FAILED: ครั้งที่ 5 attempts_left = % (คาด 0)', v_res->>'attempts_left';
  end if;

  perform test.expect_fail(format('select public.staff_handover_order(%s, %L)', v_oid, v_code), 'P0001', 'HANDOVER_LOCKED');
  perform test.logout();

  raise notice 'TEST5 PASSED: ผิดครบ 5 ครั้งแล้วล็อก HANDOVER_LOCKED แม้รหัสถูก';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST6: การล็อกใช้ร่วมกันข้ามเจ้าหน้าที่ (ออเดอร์ B): staff1 ผิด 2 ครั้ง, staff2 ผิด 3 ครั้ง ⇒ ล็อก
-- ---------------------------------------------------------------------------
do $t$
declare
  v_oid integer;
  v_code text;
  v_wrong text;
  v_res jsonb;
  i integer;
begin
  perform test.as_owner();
  v_oid := test.sx_new_school_order('sx_buyer2');
  v_code := test.sx_make_ready(v_oid, test.sx_today());
  perform test.put('sx_B', v_oid::text);
  perform test.put('sx_code_B', v_code);
  v_wrong := case when v_code = '0000' then '1111' else '0000' end;

  perform test.login_as('sx_staff', true);
  v_res := public.staff_handover_order(v_oid, v_wrong);
  v_res := public.staff_handover_order(v_oid, v_wrong);
  if (v_res->>'attempts_left')::integer <> 3 then
    raise exception 'TEST6 FAILED: staff1 ครั้งที่ 2 attempts_left = % (คาด 3)', v_res->>'attempts_left';
  end if;
  perform test.logout();

  -- staff2 ผิดอีก 3 ครั้ง (รวมครบ 5) ⇒ attempts_left ลดลงตามตัวนับร่วม: 2, 1, 0
  perform test.login_as('sx_staff2', true);
  for i in 1..3 loop
    v_res := public.staff_handover_order(v_oid, v_wrong);
    if (v_res->>'attempts_left')::integer <> 3 - i then
      raise exception 'TEST6 FAILED: staff2 รอบ % attempts_left = % (คาด %)', i, v_res->>'attempts_left', 3 - i;
    end if;
  end loop;
  perform test.expect_fail(format('select public.staff_handover_order(%s, %L)', v_oid, v_code), 'P0001', 'HANDOVER_LOCKED');
  perform test.logout();

  raise notice 'TEST6 PASSED: ตัวนับการผิดรหัสใช้ร่วมกันทั้งออเดอร์ข้ามเจ้าหน้าที่ (ล็อกที่ผิดรวม 5)';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST7: พ้น 15 นาที (ย้อนเวลาบันทึกความล้มเหลว) ⇒ ส่งมอบสำเร็จ; ไม่ปิดออเดอร์; ซ้ำแล้วคืนค่าเดิม
-- ---------------------------------------------------------------------------
do $t$
declare
  v_oid integer := test.get('sx_A')::integer;
  v_code text := test.get('sx_code_A');
  v_staff integer;
  v_res jsonb;
  v_status text;
  v_completed timestamptz;
  v_by integer;
  v_handed timestamptz;
  v_n integer;
begin
  perform test.as_owner();
  update public.pickup_events set created_at = now() - interval '16 minutes'
    where order_id = v_oid and event = 'handover_failed';

  perform test.login_as('sx_staff', true);
  v_res := public.staff_handover_order(v_oid, v_code);
  if (v_res->>'ok')::boolean is not true or (v_res->>'already_handed_over')::boolean is not false then
    raise exception 'TEST7 FAILED: ส่งมอบไม่สำเร็จ %', v_res;
  end if;
  v_res := public.staff_handover_order(v_oid, v_code);
  if (v_res->>'already_handed_over')::boolean is not true then
    raise exception 'TEST7 FAILED: ส่งมอบซ้ำควรคืน already_handed_over %', v_res;
  end if;
  perform test.logout();

  perform test.as_owner();
  select id into v_staff from public.users where username = 'sx_staff';
  select status, completed_at, handed_over_by, handed_over_at into v_status, v_completed, v_by, v_handed
    from public.orders where id = v_oid;
  if v_status <> 'ready_for_pickup' or v_completed is not null then
    raise exception 'TEST7 FAILED: ส่งมอบแล้วปิดออเดอร์เอง status=% completed=%', v_status, v_completed;
  end if;
  if v_by is distinct from v_staff or v_handed is null then
    raise exception 'TEST7 FAILED: handed_over_by/at ไม่ถูกบันทึก';
  end if;
  select count(*) into v_n from public.pickup_events where order_id = v_oid and event = 'handed_over';
  if v_n <> 1 then
    raise exception 'TEST7 FAILED: จำนวนเหตุการณ์ handed_over = % (คาด 1)', v_n;
  end if;

  raise notice 'TEST7 PASSED: ส่งมอบหลังพ้น 15 นาทีสำเร็จ, ไม่ปิดออเดอร์, บันทึก handed_over_by/at, ส่งซ้ำไม่บันทึกซ้ำ';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST8: เงื่อนไขสถานะ — รหัสรูปแบบผิด/ยังไม่ถึงวันนัด/ยังไม่รับเข้า/ออเดอร์ paid
-- ---------------------------------------------------------------------------
do $t$
declare
  v_paid integer;
  v_future integer;
  v_fcode text;
begin
  perform test.as_owner();
  v_paid := test.sx_new_school_order('sx_buyer');
  v_future := test.sx_new_school_order('sx_buyer2');
  v_fcode := test.sx_make_ready(v_future, test.sx_today() + 2);
  perform test.put('sx_paid', v_paid::text);
  perform test.put('sx_future', v_future::text);
  perform test.put('sx_code_future', v_fcode);

  perform test.login_as('sx_staff', true);
  perform test.expect_fail(format('select public.staff_handover_order(%s, %L)', v_future, '12a4'), 'P0001', 'VALIDATION_ERROR');
  perform test.expect_fail(format('select public.staff_handover_order(%s, %L)', v_future, v_fcode), 'P0001', 'INVALID_STATE');
  perform test.expect_fail(format('select public.staff_handover_order(%s, %L)', v_paid, '1234'), 'P0001', 'INVALID_STATE');
  perform test.logout();

  raise notice 'TEST8 PASSED: รูปแบบรหัส/วันนัดล่วงหน้า/สถานะที่ยังไม่รับเข้า ถูกปฏิเสธ';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST9: ผู้ซื้อยืนยันเอง — ก่อนส่งมอบถูกปฏิเสธ (NOT_HANDED_OVER); คนอื่นยืนยันไม่ได้; หลังส่งมอบสำเร็จ
--        ปล่อยเงิน/payouts ไม่เปลี่ยน (school ปล่อยตอน staff_receive ตามเดิม)
-- ---------------------------------------------------------------------------
do $t$
declare
  v_oid integer := test.get('sx_A')::integer;
  v_before integer;
  v_after integer;
  v_status text;
  v_type text;
  v_escrow text;
begin
  perform test.as_owner();
  select count(*) into v_before from public.payouts where order_id = v_oid;

  -- ผู้ซื้อคนอื่นยืนยันออเดอร์ A ไม่ได้
  perform test.login_as('sx_buyer2', true);
  perform test.expect_fail(format('select public.buyer_confirm_received(%s)', v_oid), 'P0001', null);

  -- ออเดอร์ B (ยังไม่ส่งมอบ) ผู้ซื้อยืนยันไม่ได้ก่อนส่งมอบ
  perform test.expect_fail(format('select public.buyer_confirm_received(%s)', test.get('sx_B')::integer), 'P0001', 'NOT_HANDED_OVER');
  perform test.logout();

  -- ส่งมอบแล้ว (ทำใน TEST7) ⇒ ผู้ซื้อกดยืนยันได้
  perform test.login_as('sx_buyer', true);
  perform public.buyer_confirm_received(p_order_id => v_oid);
  perform test.logout();

  perform test.as_owner();
  select status, completion_type, escrow_status into v_status, v_type, v_escrow from public.orders where id = v_oid;
  select count(*) into v_after from public.payouts where order_id = v_oid;
  if v_status <> 'completed' or v_type <> 'buyer' or v_escrow <> 'released' then
    raise exception 'TEST9 FAILED: status=% type=% escrow=%', v_status, v_type, v_escrow;
  end if;
  if v_after <> v_before then
    raise exception 'TEST9 FAILED: payouts เปลี่ยนจาก % เป็น %', v_before, v_after;
  end if;

  raise notice 'TEST9 PASSED: ผู้ซื้อยืนยันหลังส่งมอบเท่านั้น (ก่อนส่งมอบ NOT_HANDED_OVER); ไม่มีการปล่อยเงินซ้ำ';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST10: ออเดอร์ school ที่ไม่มีรหัส (ข้อมูลเก่า) ผู้ซื้อยืนยันได้ตามเดิม
-- ---------------------------------------------------------------------------
do $t$
declare
  v_oid integer;
  v_status text;
begin
  perform test.as_owner();
  v_oid := test.sx_new_school_order('sx_buyer2');
  perform test.sx_make_ready(v_oid, test.sx_today() + 2);
  delete from public.pickup_codes where order_id = v_oid;

  perform test.login_as('sx_buyer2', true);
  perform public.buyer_confirm_received(p_order_id => v_oid);
  perform test.logout();

  perform test.as_owner();
  select status into v_status from public.orders where id = v_oid;
  if v_status <> 'completed' then
    raise exception 'TEST10 FAILED: ออเดอร์เก่าไม่มีรหัสยืนยันไม่ได้ (status=%)', v_status;
  end if;

  raise notice 'TEST10 PASSED: ออเดอร์ school เก่าที่ไม่มีรหัสยืนยันรับได้ตามเดิม';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST11: เจ้าหน้าที่เลื่อนรอบ (ก่อนส่งมอบ) — ออเดอร์ paid วันนี้ ⇒ วันนัดใหม่ในอนาคต postponed_count=1
--         ออเดอร์ unclaimed เลื่อนไม่ได้ (INVALID_STATE)
-- ---------------------------------------------------------------------------
do $t$
declare
  v_oid integer := test.get('sx_paid')::integer;
  v_res jsonb;
  v_date date;
  v_cnt integer;
begin
  perform test.login_as('sx_staff', true);
  v_res := public.staff_postpone_order(v_oid, 'ทดสอบเลื่อนรอบ');
  if (v_res->>'postponed_count')::integer <> 1 then
    raise exception 'TEST11 FAILED: postponed_count % ', v_res;
  end if;
  perform test.logout();

  perform test.as_owner();
  select pickup_date, postponed_count into v_date, v_cnt from public.orders where id = v_oid;
  if v_date <= test.sx_today() or v_cnt <> 1 then
    raise exception 'TEST11 FAILED: วันใหม่ % postponed_count % (ต้องอยู่หลังวันนี้)', v_date, v_cnt;
  end if;
  perform test.logout();

  raise notice 'TEST11 PASSED: เจ้าหน้าที่เลื่อนรอบออเดอร์ที่ยังไม่ได้รับของ และนับ postponed_count';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST12: unclaimed / mark_unclaimed — ออเดอร์ K พ้นวันนัด ⇒ unclaimed; ออเดอร์วันพรุ่งนี้ NOT_DUE
-- ---------------------------------------------------------------------------
do $t$
declare
  v_k integer;
  v_i integer;
  v_res jsonb;
  v_status text;
begin
  perform test.as_owner();
  v_k := test.sx_new_school_order('sx_buyer');
  perform test.sx_make_ready(v_k, test.sx_today() - 1);
  perform test.put('sx_K', v_k::text);

  v_i := test.get('sx_future')::integer;

  perform test.login_as('sx_staff', true);
  v_res := public.staff_mark_unclaimed(array[v_k, v_i]);
  perform test.logout();

  if not (v_res->'updated' @> to_jsonb(array[v_k])) then
    raise exception 'TEST12 FAILED: K ไม่ถูกทำเป็น unclaimed %', v_res;
  end if;
  if not exists (select 1 from jsonb_array_elements(v_res->'skipped') x
                 where (x->>'order_id')::integer = v_i and x->>'reason' = 'NOT_DUE') then
    raise exception 'TEST12 FAILED: ออเดอร์วันพรุ่งนี้ควรได้ NOT_DUE %', v_res;
  end if;

  perform test.as_owner();
  select status into v_status from public.orders where id = v_k;
  if v_status <> 'unclaimed' then
    raise exception 'TEST12 FAILED: สถานะ K = %', v_status;
  end if;
  perform test.logout();

  raise notice 'TEST12 PASSED: mark_unclaimed ทำเฉพาะออเดอร์ที่พ้นวันนัด (อื่นได้ NOT_DUE)';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST13: ออเดอร์ unclaimed เลื่อนรอบด้วยมือไม่ได้ (INVALID_STATE)
-- ---------------------------------------------------------------------------
do $t$
declare
  v_k integer := test.get('sx_K')::integer;
begin
  perform test.login_as('sx_staff', true);
  perform test.expect_fail(format('select public.staff_postpone_order(%s)', v_k), 'P0001', 'INVALID_STATE');
  perform test.logout();

  raise notice 'TEST13 PASSED: unclaimed ไม่ถูกเลื่อนรอบ (ไม่มีการยกเลิก/เลื่อนอัตโนมัติ)';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST14: cron svc_close_pickup_day — ready ที่พ้นวันนัดและไม่ได้ส่งมอบ ⇒ unclaimed (รวม C/D);
--         ของยังไม่ถึง (paid พ้นวัน, postponed<3) ⇒ เลื่อน + แจ้งผู้ซื้อ; ครบ 3 ครั้ง ⇒ แจ้งแอดมิน
--         ออเดอร์ A ที่ส่งมอบแล้วไม่ถูกแตะ
-- ---------------------------------------------------------------------------
do $t$
declare
  v_c integer;
  v_d integer;
  v_f integer;
  v_g integer;
  v_a integer := test.get('sx_A')::integer;
  v_res jsonb;
  v_status text;
  v_pd date;
  v_cnt integer;
  v_notif integer;
begin
  perform test.as_owner();
  v_c := test.sx_new_school_order('sx_buyer');
  perform test.sx_make_ready(v_c, test.sx_today() - 1);
  perform test.put('sx_C', v_c::text);
  perform test.put('sx_code_C', test.sx_code(v_c));

  v_d := test.sx_new_school_order('sx_buyer2');
  perform test.sx_make_ready(v_d, test.sx_today() - 1);
  perform test.put('sx_D', v_d::text);

  v_f := test.sx_new_school_order('sx_buyer2');
  update public.orders set pickup_date = test.sx_today() - 1 where id = v_f;
  perform test.put('sx_F', v_f::text);

  v_g := test.sx_new_school_order('sx_buyer');
  update public.orders set pickup_date = test.sx_today() - 1, postponed_count = 3 where id = v_g;
  perform test.put('sx_G', v_g::text);

  v_res := public.svc_close_pickup_day();

  select status into v_status from public.orders where id = v_c;
  if v_status <> 'unclaimed' or (select unclaimed_at from public.orders where id = v_c) is null then
    raise exception 'TEST14 FAILED: C ไม่เป็น unclaimed (%)', v_status;
  end if;
  select status into v_status from public.orders where id = v_d;
  if v_status <> 'unclaimed' then
    raise exception 'TEST14 FAILED: D ไม่เป็น unclaimed (%)', v_status;
  end if;
  -- A ส่งมอบและผู้ซื้อยืนยันแล้ว (TEST9) ⇒ cron ต้องไม่แตะ
  select status into v_status from public.orders where id = v_a;
  if v_status <> 'completed' then
    raise exception 'TEST14 FAILED: A ที่ปิดแล้วถูกแตะ (%)', v_status;
  end if;

  select pickup_date, postponed_count into v_pd, v_cnt from public.orders where id = v_f;
  if v_pd <= test.sx_today() or v_cnt <> 1 then
    raise exception 'TEST14 FAILED: F ไม่ถูกเลื่อนอัตโนมัติ (date=% count=%)', v_pd, v_cnt;
  end if;
  if not exists (select 1 from public.pickup_events where order_id = v_f and event = 'auto_postponed') then
    raise exception 'TEST14 FAILED: F ไม่มีเหตุการณ์ auto_postponed';
  end if;
  select count(*) into v_notif from public.notification_outbox
    where user_id = (select user_id from public.orders where id = v_f) and kind = 'pickup_postponed'
      and data->>'order_id' = v_f::text;
  if v_notif < 1 then
    raise exception 'TEST14 FAILED: ผู้ซื้อ F ไม่ได้รับแจ้งเตือนการเลื่อนรอบ';
  end if;

  select status, pickup_date into v_status, v_pd from public.orders where id = v_g;
  if v_status <> 'paid' or v_pd <> test.sx_today() - 1 then
    raise exception 'TEST14 FAILED: G (ครบ 3 ครั้ง) ไม่ควรถูกเลื่อน (% %)', v_status, v_pd;
  end if;
  select count(*) into v_notif from public.notification_outbox
    where kind = 'pickup_admin_review' and dedupe_key like 'pickup_review:' || v_g::text || ':%';
  if v_notif < 1 then
    raise exception 'TEST14 FAILED: ไม่มีการแจ้งแอดมินสำหรับ G';
  end if;

  if (v_res->>'escalated')::integer < 1 or (v_res->>'auto_postponed')::integer < 1 then
    raise exception 'TEST14 FAILED: ผลรวม cron %', v_res;
  end if;
  perform test.as_owner();
  perform test.put('sx_notif_G', v_notif::text);
  raise notice 'TEST14 PASSED: cron ทำ unclaimed (ไม่แตะที่ส่งมอบแล้ว), เลื่อนอัตโนมัติพร้อมแจ้งผู้ซื้อ, แจ้งแอดมินเมื่อครบ 3 ครั้ง';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST15: cron ทำซ้ำได้ — รอบที่สองไม่เลื่อน F ซ้ำ และไม่แจ้งแอดมิน G ซ้ำ
-- ---------------------------------------------------------------------------
do $t$
declare
  v_f integer := test.get('sx_F')::integer;
  v_g integer := test.get('sx_G')::integer;
  v_cnt integer;
  v_before integer;
  v_after integer;
begin
  perform test.as_owner();
  perform public.svc_close_pickup_day();

  select postponed_count into v_cnt from public.orders where id = v_f;
  if v_cnt <> 1 then
    raise exception 'TEST15 FAILED: F ถูกเลื่อนซ้ำ (count=%)', v_cnt;
  end if;
  select count(*) into v_after from public.notification_outbox
    where kind = 'pickup_admin_review' and dedupe_key like 'pickup_review:' || v_g::text || ':%';
  v_before := test.get('sx_notif_G')::integer;
  if v_after <> v_before then
    raise exception 'TEST15 FAILED: แจ้งแอดมิน G ซ้ำ (% -> %)', v_before, v_after;
  end if;

  raise notice 'TEST15 PASSED: cron รันซ้ำไม่เลื่อนซ้ำและไม่แจ้งแอดมินซ้ำ';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST16: ส่งมอบ unclaimed ในวันถัดไปด้วยรหัสเดิม (ออเดอร์ C) ⇒ ยัง unclaimed จนกว่าผู้ซื้อยืนยัน;
--         auto_complete ปิดหลัง school_auto_close_days นับจากวันส่งมอบ; D (ไม่ส่งมอบ) ไม่ถูกปิด
-- ---------------------------------------------------------------------------
do $t$
declare
  v_c integer := test.get('sx_C')::integer;
  v_d integer := test.get('sx_D')::integer;
  v_code text := test.get('sx_code_C');
  v_res jsonb;
  v_status text;
  v_type text;
  v_n integer;
begin
  perform test.login_as('sx_staff', true);
  v_res := public.staff_handover_order(v_c, v_code);
  if (v_res->>'ok')::boolean is not true or v_res->>'status' <> 'unclaimed' then
    raise exception 'TEST16 FAILED: ส่งมอบ unclaimed ไม่ได้ %', v_res;
  end if;
  perform test.logout();

  perform test.as_owner();
  select status into v_status from public.orders where id = v_c;
  if v_status <> 'unclaimed' then
    raise exception 'TEST16 FAILED: ส่งมอบแล้วสถานะเปลี่ยนเป็น %', v_status;
  end if;

  -- ยังไม่ครบเกณฑ์วัน ⇒ ไม่ปิด
  v_n := public.auto_complete_orders();
  select status into v_status from public.orders where id = v_c;
  if v_status <> 'unclaimed' then
    raise exception 'TEST16 FAILED: ปิดก่อนครบกำหนด (%)', v_status;
  end if;

  -- ย้อนวันส่งมอบ 10 วัน ⇒ ปิดอัตโนมัติ (auto)
  update public.orders set handed_over_at = now() - interval '10 days' where id = v_c;
  perform public.auto_complete_orders();
  select status, completion_type into v_status, v_type from public.orders where id = v_c;
  if v_status <> 'completed' or v_type <> 'auto' then
    raise exception 'TEST16 FAILED: C หลังครบกำหนด status=% type=%', v_status, v_type;
  end if;

  select status into v_status from public.orders where id = v_d;
  if v_status <> 'unclaimed' then
    raise exception 'TEST16 FAILED: D (ไม่ส่งมอบ) ถูกปิดอัตโนมัติ (%)', v_status;
  end if;

  raise notice 'TEST16 PASSED: unclaimed ส่งมอบภายหลังด้วยรหัสเดิม; auto_complete นับจากวันส่งมอบ; unclaimed ที่ไม่ส่งมอบไม่ถูกปิด';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST17: ทะเบียน RPC และสิทธิ์ — ลงทะเบียนครบ 5 ตัว (anon_ok=false); svc_close_pickup_day เรียกจาก client ไม่ได้
-- ---------------------------------------------------------------------------
do $t$
declare
  v_n integer;
begin
  perform test.as_owner();
  select count(*) into v_n from app.client_rpc_registry
    where sig in (
      'public.staff_list_pickup_orders(date,text,text,integer,integer)',
      'public.staff_pack_list(date)',
      'public.staff_handover_order(integer,text)',
      'public.staff_mark_unclaimed(integer[])',
      'public.staff_postpone_order(integer,text)'
    ) and anon_ok = false;
  if v_n <> 5 then
    raise exception 'TEST17 FAILED: ลงทะเบียนได้ % จาก 5', v_n;
  end if;

  perform test.login_as('sx_staff', true);
  perform test.expect_fail('select public.svc_close_pickup_day()', '42501', null);
  perform test.logout();

  raise notice 'TEST17 PASSED: ลงทะเบียน RPC เจ้าหน้าที่ 5 ตัวครบ และ svc_close_pickup_day ไม่เปิดให้ client';
end
$t$;
