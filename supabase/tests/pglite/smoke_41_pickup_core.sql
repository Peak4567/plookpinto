-- stage: pre
-- ============================================================================
-- smoke_41_pickup_core.sql (BE-1) — รับที่โรงเรียน ส่วน A
--   migrations: 20261018000100_v3_orders_columns.sql, 20261018000200_pickup_core.sql
--   ครอบคลุม: วันทำการ/cut-off/วันหยุด/โควตา, confirm_payment กำหนดวัน+รหัส, รหัสไม่ซ้ำต่อวัน,
--   guard คอลัมน์ใหม่, preview, mark_order_arrived, get_order_pickup (รหัสไม่ไปถึงผู้ขาย),
--   admin_set_pickup_date / admin_list_unscheduled_pickups, วันหยุดและการเลื่อนออเดอร์,
--   get_public_settings (anon) และสิทธิ์ anon/authenticated
-- ใช้วันที่คงที่ปี 2030 เพื่อไม่ขึ้นกับนาฬิกาจริง; ทุกการทดสอบที่ปรับ system_settings คืนค่าเดิม
-- ============================================================================

set client_min_messages = notice;

-- ---------------------------------------------------------------------------
-- Fixtures (prefix pk_)
-- ---------------------------------------------------------------------------
insert into users (username, password_hash, level, first_name, last_name, phone)
values
  ('pk_admin',  'x', 'admin', 'Admin',  'Pk', '0800001101'),
  ('pk_seller', 'x', 'user',  'Seller', 'Pk', '0800001102'),
  ('pk_buyer',  'x', 'user',  'Buyer',  'Pk', '0800001103'),
  ('pk_buyer2', 'x', 'user',  'Buyer2', 'Pk', '0800001104')
on conflict do nothing;

insert into products (name, price, stock, status, added_by)
values ('pk_p1', 100, 1000, 'อนุมัติ', 'pk_seller');

-- ---------------------------------------------------------------------------
-- TEST1: ค่าเริ่มต้นของ system_settings + CHECK ช่วงเวลารับ
-- ---------------------------------------------------------------------------
do $t$
declare
  v_ok boolean;
begin
  select school_delivery_enabled and not orders_paused and daily_order_cap is null and weekends_closed
    into v_ok
    from public.system_settings where id = 1;
  if v_ok is not true then
    raise exception 'TEST1 FAILED: ค่าเริ่มต้นของ system_settings ไม่ถูกต้อง';
  end if;

  perform test.expect_fail($$update public.system_settings set pickup_deadline_time = '15:00' where id = 1$$, '23514', null);
  raise notice 'TEST1 PASSED: ค่าเริ่มต้น (รับที่โรงเรียนเปิด, ไม่หยุดรับ, ไม่จำกัดโควตา) และ CHECK ช่วงเวลารับ';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST2: กฎวันรับ (cut-off 20:00, เสาร์-อาทิตย์, วันหยุดที่แอดมินกำหนด)
--   ศุกร์ 4 ม.ค. 2030 (ก่อน 20:00) => จันทร์ 7 ม.ค.
--   ศุกร์ 4 ม.ค. 2030 (หลัง 20:00) => อังคาร 8 ม.ค.
--   เสาร์ 5 ม.ค. 2030 => จันทร์ 7 ม.ค.
--   จันทร์ 7 ม.ค. ปิด => ศุกร์ 4 ม.ค. 10:00 ไปอังคาร 8 ม.ค.
-- ---------------------------------------------------------------------------
do $t$
declare
  v_fri_am timestamptz := '2030-01-04 10:00:00+07';
  v_fri_pm timestamptz := '2030-01-04 21:00:00+07';
  v_sat    timestamptz := '2030-01-05 10:00:00+07';
begin
  if app.next_pickup_slot(v_fri_am, false) is distinct from date '2030-01-07' then
    raise exception 'TEST2 FAILED: ศุกร์ก่อน cut-off ได้ %', app.next_pickup_slot(v_fri_am, false);
  end if;
  if app.next_pickup_slot(v_fri_pm, false) is distinct from date '2030-01-08' then
    raise exception 'TEST2 FAILED: ศุกร์หลัง cut-off ได้ %', app.next_pickup_slot(v_fri_pm, false);
  end if;
  if app.next_pickup_slot(v_sat, false) is distinct from date '2030-01-07' then
    raise exception 'TEST2 FAILED: เสาร์ได้ %', app.next_pickup_slot(v_sat, false);
  end if;

  insert into public.closed_dates (closed_date, reason) values ('2030-01-07', 'ทดสอบ');
  if app.next_pickup_slot(v_fri_am, false) is distinct from date '2030-01-08' then
    raise exception 'TEST2 FAILED: วันหยุดไม่ถูกข้าม ได้ %', app.next_pickup_slot(v_fri_am, false);
  end if;
  delete from public.closed_dates where closed_date = '2030-01-07';

  raise notice 'TEST2 PASSED: cut-off 20:00, ข้ามเสาร์-อาทิตย์ และข้ามวันหยุดที่แอดมินกำหนด';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST3: โควตาต่อวัน (daily_order_cap) — วันที่เต็มถูกข้าม
-- ---------------------------------------------------------------------------
do $t$
declare
  v_buyer integer := (select id from users where username = 'pk_buyer');
  v_p1 integer := (select id from products where name = 'pk_p1');
  v_res json;
  v_oid integer;
  v_pid integer;
  v_at timestamptz := '2030-05-06 10:00:00+07';
begin
  v_res := public.create_order(v_buyer, jsonb_build_array(jsonb_build_object('product_id', v_p1, 'qty', 1)), null, null, 'school');
  v_oid := (v_res->'orders'->0->>'id')::integer;
  v_pid := (v_res->'payment'->>'id')::integer;
  perform public.confirm_payment(v_pid, (select amount from payments where id = v_pid), 'PK-CAP-1', '{"test":true}'::jsonb);

  -- จำลองว่าออเดอร์นี้ถูกจัดไว้วันอังคาร 7 พ.ค. 2030 (ค่าเริ่มต้นวันนั้นมีโควตาว่างเสมอ)
  update public.orders set pickup_date = '2030-05-07' where id = v_oid;

  update public.system_settings set daily_order_cap = 1 where id = 1;
  if app.next_pickup_slot(v_at, true) is distinct from date '2030-05-07' then
    raise exception 'TEST3 FAILED: ignore_cap ควรได้ 7 พ.ค. ได้ %', app.next_pickup_slot(v_at, true);
  end if;
  if app.next_pickup_slot(v_at, false) is distinct from date '2030-05-08' then
    raise exception 'TEST3 FAILED: วันที่เต็มไม่ถูกข้าม ได้ %', app.next_pickup_slot(v_at, false);
  end if;
  update public.system_settings set daily_order_cap = null where id = 1;

  raise notice 'TEST3 PASSED: วันที่โควตาเต็มถูกข้ามไปวันทำการถัดไป (ignore_cap ยังคืนวันเดิม)';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST4: confirm_payment กำหนดวัน+รหัสให้ออเดอร์ school; ออเดอร์ home ไม่มีรหัส; ซ้ำแล้วคงเดิม
-- ---------------------------------------------------------------------------
do $t$
declare
  v_buyer integer := (select id from users where username = 'pk_buyer');
  v_p1 integer := (select id from products where name = 'pk_p1');
  v_res json;
  v_oid integer;
  v_pid integer;
  v_home_oid integer;
  v_home_pid integer;
  v_expected date;
  v_pdate date;
  v_code text;
  v_cnt integer;
  v_again json;
begin
  v_expected := app.next_pickup_slot(now(), false);

  v_res := public.create_order(v_buyer, jsonb_build_array(jsonb_build_object('product_id', v_p1, 'qty', 1)), null, null, 'school');
  v_oid := (v_res->'orders'->0->>'id')::integer;
  v_pid := (v_res->'payment'->>'id')::integer;
  perform public.confirm_payment(v_pid, (select amount from payments where id = v_pid), 'PK-SCH-1', '{"test":true}'::jsonb);

  select o.pickup_date into v_pdate from orders o where o.id = v_oid;
  select pc.code into v_code from pickup_codes pc where pc.order_id = v_oid and pc.pickup_date = v_pdate;
  if v_pdate is distinct from v_expected then
    raise exception 'TEST4 FAILED: pickup_date % (คาดว่า %)', v_pdate, v_expected;
  end if;
  if v_code is null or v_code !~ '^[0-9]{4}$' then
    raise exception 'TEST4 FAILED: ไม่มีรหัส 4 หลักของออเดอร์ school (ได้ %)', v_code;
  end if;

  -- ออเดอร์ home: ไม่มีวันรับและไม่มีรหัส
  v_res := public.create_order(v_buyer, jsonb_build_array(jsonb_build_object('product_id', v_p1, 'qty', 1)),
                               null, '99/1 หมู่ 1 ต.ทดสอบ', 'home');
  v_home_oid := (v_res->'orders'->0->>'id')::integer;
  v_home_pid := (v_res->'payment'->>'id')::integer;
  perform public.confirm_payment(v_home_pid, (select amount from payments where id = v_home_pid), 'PK-HOME-1', '{"test":true}'::jsonb);
  select count(*) into v_cnt from pickup_codes where order_id = v_home_oid;
  if v_cnt <> 0 or (select pickup_date from orders where id = v_home_oid) is not null then
    raise exception 'TEST4 FAILED: ออเดอร์ home ได้วันรับ/รหัส';
  end if;

  -- ซ้ำ: already_paid ไม่เปลี่ยนวัน/รหัส
  v_again := public.confirm_payment(v_pid, (select amount from payments where id = v_pid), 'PK-SCH-1', '{"test":true}'::jsonb);
  if (v_again->>'already_paid')::boolean is not true
     or (select pickup_date from orders where id = v_oid) is distinct from v_pdate then
    raise exception 'TEST4 FAILED: confirm ซ้ำเปลี่ยนผลลัพธ์';
  end if;

  raise notice 'TEST4 PASSED: confirm_payment กำหนดวัน %/รหัส 4 หลักให้ school, home ไม่มีรหัส, confirm ซ้ำคงเดิม', v_pdate;
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST5: รหัสไม่ซ้ำในวันเดียวกัน (unique), รูปแบบ 4 หลัก, guard กันแอปแก้คอลัมน์รอบรับตรง
-- ---------------------------------------------------------------------------
do $t$
declare
  v_buyer integer := (select id from users where username = 'pk_buyer');
  v_oid integer;
  v_code text;
  v_date date;
  v_home integer;
  v_msg text;
begin
  select pc.order_id, pc.code, pc.pickup_date into v_oid, v_code, v_date
    from pickup_codes pc join orders o on o.id = pc.order_id
    where o.user_id = v_buyer and o.delivery_method = 'school'
    order by pc.order_id limit 1;
  select o.id into v_home from orders o where o.user_id = v_buyer and o.delivery_method = 'home' order by o.id limit 1;

  perform test.expect_fail(format('insert into public.pickup_codes (order_id, pickup_date, code) values (%s, %L, %L)', v_home, v_date, v_code), '23505', null);
  perform test.expect_fail(format('insert into public.pickup_codes (order_id, pickup_date, code) values (%s, %L, %L)', v_home, v_date, 'ab12'), '23514', null);
  if app.gen_pickup_code(v_date) !~ '^[0-9]{4}$' or app.gen_pickup_code(v_date) = v_code then
    raise exception 'TEST5 FAILED: gen_pickup_code ไม่ถูกต้อง';
  end if;

  -- บทบาททดสอบที่มีสิทธิ์ UPDATE ตารางออเดอร์ (ไม่ใช่เจ้าของ) เพื่อให้ trigger guard ทำงานจริง
  if not exists (select 1 from pg_roles where rolname = 'pk_guard_probe') then
    create role pk_guard_probe;
  end if;
  grant usage on schema public to pk_guard_probe;
  grant select, update on public.orders to pk_guard_probe;
  execute 'set role pk_guard_probe';
  begin
    update public.orders set pickup_date = '2030-06-03' where id = v_oid;
    v_msg := 'NO_ERROR';
  exception when others then
    v_msg := sqlerrm;
  end;
  execute 'reset role';
  revoke select, update on public.orders from pk_guard_probe;
  if v_msg not like '%ไม่สามารถแก้ไข%' then
    raise exception 'TEST5 FAILED: guard ไม่ได้ปฏิเสธการแก้ pickup_date ตรง (%)', v_msg;
  end if;

  raise notice 'TEST5 PASSED: รหัสซ้ำในวันเดียวกันถูกกัน, รูปแบบ 4 หลัก, แอปแก้ pickup_date ตรงไม่ได้';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST6: preview_pickup_date — ผู้ใช้ล็อกอินเท่านั้น, ปิดด้วย school_delivery_enabled / orders_paused
-- ---------------------------------------------------------------------------
do $t$
declare
  v_p jsonb;
begin
  perform test.login_as('pk_buyer', true);
  v_p := public.preview_pickup_date();
  perform test.logout();
  if (v_p->>'enabled')::boolean is not true or v_p->>'pickup_date' is null
     or not (v_p ? 'cap_remaining') or not (v_p ? 'location') or v_p->>'is_estimate' <> 'true' then
    raise exception 'TEST6 FAILED: preview ปกติ = %', v_p;
  end if;

  update public.system_settings set school_delivery_enabled = false where id = 1;
  perform test.login_as('pk_buyer', true);
  v_p := public.preview_pickup_date();
  perform test.logout();
  update public.system_settings set school_delivery_enabled = true where id = 1;
  if (v_p->>'enabled')::boolean is not false or v_p->>'pickup_date' is not null then
    raise exception 'TEST6 FAILED: school_delivery_enabled=false แต่ enabled = %', v_p->>'enabled';
  end if;

  update public.system_settings set orders_paused = true where id = 1;
  perform test.login_as('pk_buyer', true);
  v_p := public.preview_pickup_date();
  perform test.logout();
  update public.system_settings set orders_paused = false where id = 1;
  if (v_p->>'enabled')::boolean is not false then
    raise exception 'TEST6 FAILED: orders_paused=true แต่ enabled = %', v_p->>'enabled';
  end if;

  perform test.as_anon();
  perform test.expect_fail('select public.preview_pickup_date()', '42501', null);
  perform test.logout();

  raise notice 'TEST6 PASSED: preview คืนค่าครบ, ปิดตาม school_delivery_enabled/orders_paused, anon เรียกไม่ได้';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST7: mark_order_arrived — เจ้าของเท่านั้น, ต้องเป็นวันนัด/ready_for_pickup หรือ unclaimed, idempotent
-- ---------------------------------------------------------------------------
do $t$
declare
  v_buyer integer := (select id from users where username = 'pk_buyer');
  v_oid integer;
  v_home integer;
  v_r1 jsonb;
  v_r2 jsonb;
begin
  select o.id into v_oid from orders o
    where o.user_id = v_buyer and o.delivery_method = 'school' and o.pickup_date is not null
    order by o.id limit 1;
  update public.orders set status = 'ready_for_pickup', pickup_date = app.bkk_today(), buyer_arrived_at = null where id = v_oid;
  select o.id into v_home from orders o where o.user_id = v_buyer and o.delivery_method = 'home' order by o.id limit 1;

  perform test.login_as('pk_buyer2', true);
  perform test.expect_fail(format('select public.mark_order_arrived(%s)', v_oid), 'P0001', 'NOT_FOUND');
  perform test.logout();

  perform test.login_as('pk_buyer', true);
  v_r1 := public.mark_order_arrived(v_oid);
  v_r2 := public.mark_order_arrived(v_oid);
  perform test.expect_fail(format('select public.mark_order_arrived(%s)', v_home), 'P0001', 'WRONG_FULFILLMENT');
  perform test.logout();
  if v_r1->>'buyer_arrived_at' is null or v_r1->>'buyer_arrived_at' <> v_r2->>'buyer_arrived_at' then
    raise exception 'TEST7 FAILED: mark ไม่ idempotent (% / %)', v_r1, v_r2;
  end if;

  update public.orders set pickup_date = app.bkk_today() + 1, buyer_arrived_at = null where id = v_oid;
  perform test.login_as('pk_buyer', true);
  perform test.expect_fail(format('select public.mark_order_arrived(%s)', v_oid), 'P0001', 'NOT_PICKUP_DAY');
  perform test.logout();

  update public.orders set pickup_date = app.bkk_today(), status = 'paid' where id = v_oid;
  perform test.login_as('pk_buyer', true);
  perform test.expect_fail(format('select public.mark_order_arrived(%s)', v_oid), 'P0001', 'INVALID_STATE');
  perform test.logout();

  update public.orders set status = 'unclaimed', buyer_arrived_at = null, unclaimed_at = now() where id = v_oid;
  perform test.login_as('pk_buyer', true);
  v_r1 := public.mark_order_arrived(v_oid);
  perform test.logout();
  if v_r1->>'buyer_arrived_at' is null then
    raise exception 'TEST7 FAILED: unclaimed แจ้งถึงแล้วไม่ได้';
  end if;

  raise notice 'TEST7 PASSED: mark_order_arrived เจ้าของเท่านั้น, idempotent, ตรวจวัน/สถานะ, unclaimed รับย้อนหลังได้';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST8: get_order_pickup — ผู้ซื้อ/แอดมินเห็นรหัส, ผู้ขายไม่เห็น, คนนอกเห็นออเดอร์ไม่ได้
-- ---------------------------------------------------------------------------
do $t$
declare
  v_buyer integer := (select id from users where username = 'pk_buyer');
  v_oid integer;
  v_code text;
  v_r jsonb;
begin
  select o.id, pc.code into v_oid, v_code from orders o
    join pickup_codes pc on pc.order_id = o.id
    where o.user_id = v_buyer and o.delivery_method = 'school'
    order by o.id limit 1;

  perform test.login_as('pk_buyer', true);
  v_r := public.get_order_pickup(v_oid);
  perform test.logout();
  if v_r->>'pickup_code' is distinct from v_code then
    raise exception 'TEST8 FAILED: ผู้ซื้อไม่เห็นรหัส (%)', v_r;
  end if;

  perform test.login_as('pk_seller', true);
  v_r := public.get_order_pickup(v_oid);
  perform test.logout();
  if v_r->>'pickup_code' is not null or v_r->>'pickup_date' is null then
    raise exception 'TEST8 FAILED: ผู้ขายเห็นรหัสหรือไม่เห็นวันนัด (%)', v_r;
  end if;

  perform test.login_as('pk_admin', true);
  v_r := public.get_order_pickup(v_oid);
  perform test.logout();
  if v_r->>'pickup_code' is distinct from v_code then
    raise exception 'TEST8 FAILED: แอดมินไม่เห็นรหัส';
  end if;

  perform test.login_as('pk_buyer2', true);
  perform test.expect_fail(format('select public.get_order_pickup(%s)', v_oid), 'P0001', 'NOT_FOUND');
  perform test.logout();

  raise notice 'TEST8 PASSED: get_order_pickup — รหัสให้ผู้ซื้อและแอดมิน ไม่ให้ผู้ขาย คนนอกเห็นไม่ได้';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST9: admin — รายการยังไม่มีวันรับ, กำหนดวันใหม่ (ออกรหัสใหม่), unclaimed -> ready_for_pickup, ตรวจสิทธิ์/อินพุต
-- ---------------------------------------------------------------------------
do $t$
declare
  v_buyer integer := (select id from users where username = 'pk_buyer');
  v_c integer;
  v_r jsonb;
  v_list jsonb;
begin
  select o.id into v_c from orders o
    where o.user_id = v_buyer and o.delivery_method = 'school' and o.status = 'paid'
    order by o.id desc limit 1;
  update public.orders set pickup_date = null where id = v_c;
  delete from public.pickup_codes where order_id = v_c;

  perform test.login_as('pk_buyer', true);
  perform test.expect_fail('select public.admin_list_unscheduled_pickups()', '42501', 'FORBIDDEN');
  perform test.logout();

  perform test.login_as('pk_admin', true);
  v_list := public.admin_list_unscheduled_pickups();
  if not exists (select 1 from jsonb_array_elements(v_list) e where (e->>'order_id')::integer = v_c) then
    raise exception 'TEST9 FAILED: ออเดอร์ที่ยังไม่มีวันรับไม่อยู่ในรายการ';
  end if;

  perform test.expect_fail(format('select public.admin_set_pickup_date(%s, %L, %L)', v_c, '2030-03-04', 'ab'), 'P0001', 'VALIDATION_ERROR');
  perform test.expect_fail(format('select public.admin_set_pickup_date(%s, %L, %L)', v_c, '2030-03-02', 'ทดสอบวันเสาร์'), 'P0001', 'DATE_INVALID');
  perform test.expect_fail(format('select public.admin_set_pickup_date(%s, %L, %L)', v_c, '2020-01-06', 'ทดสอบย้อนหลัง'), 'P0001', 'DATE_INVALID');

  v_r := public.admin_set_pickup_date(v_c, date '2030-03-04', 'ลูกค้าขอเปลี่ยนวัน');
  perform test.logout();
  if v_r->>'pickup_date' <> '2030-03-04' or v_r->>'pickup_code' !~ '^[0-9]{4}$' or v_r->>'status' <> 'paid' then
    raise exception 'TEST9 FAILED: admin_set_pickup_date = %', v_r;
  end if;
  if (select pickup_date from orders where id = v_c) <> date '2030-03-04' then
    raise exception 'TEST9 FAILED: pickup_date ไม่ถูกบันทึก';
  end if;

  update public.orders set status = 'unclaimed', unclaimed_at = now() where id = v_c;
  perform test.login_as('pk_admin', true);
  v_r := public.admin_set_pickup_date(v_c, date '2030-03-05', 'นัดรับใหม่หลังไม่มารับ');
  perform test.logout();
  if v_r->>'status' <> 'ready_for_pickup' or (select status from orders where id = v_c) <> 'ready_for_pickup' then
    raise exception 'TEST9 FAILED: unclaimed ไม่กลับเป็น ready_for_pickup (%)', v_r;
  end if;

  raise notice 'TEST9 PASSED: รายการยังไม่มีวันรับ, กำหนดวันใหม่พร้อมรหัส, unclaimed กลับเป็น ready_for_pickup, ตรวจสิทธิ์/อินพุต';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST10: วันหยุด — anon อ่านได้, แอดมินกำหนดแล้วเลื่อนออเดอร์ไปรอบถัดไป, ลบได้, ผู้ซื้อกำหนดไม่ได้
-- ---------------------------------------------------------------------------
do $t$
declare
  v_buyer integer := (select id from users where username = 'pk_buyer');
  v_z integer;
  v_res json;
  v_r jsonb;
  v_list jsonb;
  v_ev integer;
begin
  -- ออเดอร์ใหม่ของตัวเอง (ออเดอร์ก่อนหน้าถูกใช้ในเทสต์อื่นแล้ว)
  v_res := public.create_order(v_buyer, jsonb_build_array(jsonb_build_object('product_id', (select id from products where name = 'pk_p1'), 'qty', 1)), null, null, 'school');
  v_z := (v_res->'orders'->0->>'id')::integer;
  perform public.confirm_payment((v_res->'payment'->>'id')::integer,
    (select amount from payments where id = (v_res->'payment'->>'id')::integer), 'PK-Z-1', '{"test":true}'::jsonb);

  perform test.login_as('pk_admin', true);
  v_r := public.admin_set_pickup_date(v_z, date '2030-04-02', 'เตรียมทดสอบวันหยุด');
  perform test.logout();

  perform test.login_as('pk_buyer', true);
  perform test.expect_fail('select public.admin_set_closed_date(date ''2030-04-02'', ''ทดสอบ'')', '42501', 'FORBIDDEN');
  perform test.logout();

  perform test.login_as('pk_admin', true);
  perform test.expect_fail('select public.admin_set_closed_date(date ''2020-01-01'', ''ย้อนหลัง'')', 'P0001', 'DATE_INVALID');
  v_r := public.admin_set_closed_date(date '2030-04-02', 'ปิดปรับปรุง');
  perform test.logout();
  if (v_r->>'rescheduled_count')::integer < 1 then
    raise exception 'TEST10 FAILED: ไม่มีการเลื่อนออเดอร์ (%)', v_r;
  end if;
  if (select pickup_date from orders where id = v_z) <> date '2030-04-03' then
    raise exception 'TEST10 FAILED: ออเดอร์ไม่ถูกเลื่อนไป 3 เม.ย. (ได้ %)', (select pickup_date from orders where id = v_z);
  end if;
  select count(*) into v_ev from pickup_events where order_id = v_z and event = 'auto_postponed' and to_date = date '2030-04-03';
  if v_ev < 1 then
    raise exception 'TEST10 FAILED: ไม่มี pickup_events auto_postponed';
  end if;

  perform test.as_anon();
  v_list := public.list_closed_dates(date '2030-01-01', date '2030-12-31');
  perform test.logout();
  if not exists (select 1 from jsonb_array_elements(v_list) e where e->>'closed_date' = '2030-04-02') then
    raise exception 'TEST10 FAILED: anon อ่านวันหยุดไม่ได้';
  end if;

  perform test.login_as('pk_admin', true);
  v_r := public.admin_remove_closed_date(date '2030-04-02');
  perform test.logout();
  if (v_r->>'removed')::boolean is not true then
    raise exception 'TEST10 FAILED: ลบวันหยุดไม่สำเร็จ';
  end if;

  raise notice 'TEST10 PASSED: วันหยุด — anon อ่านได้, เลื่อนออเดอร์ไป 3 เม.ย. พร้อม event, ผู้ซื้อกำหนดไม่ได้, ลบได้';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST11: get_public_settings — anon เรียกได้, มีคีย์ตาม PublicSettings, legal มาจาก BE-8
-- ---------------------------------------------------------------------------
do $t$
declare
  v_s jsonb;
begin
  perform test.as_anon();
  v_s := public.get_public_settings();
  perform test.logout();

  if not (v_s ? 'is_maintenance_mode') or not (v_s ? 'allow_new_registrations')
     or not (v_s ? 'version') or not (v_s ? 'image_limit') or not (v_s ? 'refund_window_hours')
     or not (v_s ? 'ai_chat_enabled') or not (v_s ? 'orders_paused') or not (v_s ? 'orders_paused_message')
     or not (v_s ? 'coupon_valid_days') or not (v_s ? 'fulfillment') or not (v_s ? 'legal') then
    raise exception 'TEST11 FAILED: คีย์ไม่ครบ (%)', v_s;
  end if;
  if not (v_s->'fulfillment' ? 'pickup_enabled') or not (v_s->'fulfillment' ? 'school_delivery_enabled')
     or not (v_s->'fulfillment' ? 'pickup_location') or not (v_s->'fulfillment' ? 'daily_order_cap')
     or not (v_s->'fulfillment' ? 'order_cutoff_time') or not (v_s->'fulfillment' ? 'weekends_closed') then
    raise exception 'TEST11 FAILED: fulfillment ไม่ครบ (%)', v_s->'fulfillment';
  end if;
  if not (v_s->'legal' ? 'terms') or not (v_s->'legal' ? 'privacy') or not (v_s->'legal' ? 'seller_mou') then
    raise exception 'TEST11 FAILED: legal ไม่ครบ';
  end if;

  raise notice 'TEST11 PASSED: get_public_settings anon เรียกได้ คีย์ครบตาม PublicSettings รวม fulfillment/legal';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST12: ตารางรอบรับ/วันหยุดเข้าถึงผ่าน RPC เท่านั้น; anon เรียก RPC ที่ไม่ใช่ anon_ok ไม่ได้
-- ---------------------------------------------------------------------------
do $t$
begin
  perform test.login_as('pk_buyer', true);
  perform test.expect_fail('select count(*) from public.pickup_codes', '42501', null);
  perform test.expect_fail('select count(*) from public.pickup_events', '42501', null);
  perform test.expect_fail('select count(*) from public.closed_dates', '42501', null);
  perform test.logout();

  perform test.as_anon();
  perform test.expect_fail('select count(*) from public.pickup_codes', '42501', null);
  perform test.expect_fail('select public.mark_order_arrived(1)', '42501', null);
  perform test.logout();

  raise notice 'TEST12 PASSED: ตารางรอบรับ/วันหยุดเข้าถึงผ่าน RPC เท่านั้น; anon เรียก RPC ที่ไม่ใช่ anon_ok ไม่ได้';
end
$t$;

-- ---------------------------------------------------------------------------
-- คืนค่าการตั้งค่าที่ทดสอบ
-- ---------------------------------------------------------------------------
update public.system_settings
  set school_delivery_enabled = true, orders_paused = false, daily_order_cap = null
  where id = 1;
delete from public.closed_dates where closed_date between '2030-01-01' and '2030-12-31';
