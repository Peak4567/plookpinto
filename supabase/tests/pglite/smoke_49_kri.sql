-- stage: pre
-- ============================================================================
-- smoke_49_kri.sql (BE-13) — KRI (อ่านอย่างเดียว) + ติดตามพัสดุ (แสดงผลอย่างเดียว) + cron ของ V3 + view shop_id
--   migrations: 20261018001300_kri_tracking.sql, 20261018001400_cron_v3.sql
--   ครอบคลุม: ทะเบียน RPC/สิทธิ์/RLS ตารางแคช, สิทธิ์ admin, ช่วงวันผิด, ไม่มีข้อมูล = null,
--   เวลาส่งมอบ (handed_over_at − buyer_arrived_at, school เท่านั้น), อัตราไม่มารับ (คู่ order+pickup_date),
--   อัตราตีกลับ QC รวม/รายร้าน, กลุ่มรายสัปดาห์, get_order_tracking_target (ผู้ซื้อ/ผู้ขาย/แอดมิน/อื่น),
--   แคชพัสดุ (service only, ≤50 เหตุการณ์), svc_invoke_push_dispatch (ข้ามเมื่อไม่มี secret), ตาราง cron, shop_id ของ view
-- ช่วงวันที่ใช้ใน test นี้ = พฤษภาคม 2044 (ไม่ชนกับ smoke อื่น)
-- ============================================================================

set client_min_messages = notice;

-- ---------------------------------------------------------------------------
-- Fixtures (kri13_ prefix)
-- ---------------------------------------------------------------------------
insert into users (username, password_hash, level, first_name, last_name, phone)
values
  ('kri13_admin',  'x', 'admin', 'Admin', 'Kri', '0800013001'),
  ('kri13_seller', 'x', 'user',  'Seller', 'Kri', '0800013002'),
  ('kri13_buyer',  'x', 'user',  'Buyer', 'Kri', '0800013003'),
  ('kri13_other',  'x', 'user',  'Other', 'Kri', '0800013004')
on conflict do nothing;

insert into shops (user_id, shop_name, status)
select u.id, 'kri13_shop', 'approved'
from users u
where u.username = 'kri13_seller'
  and not exists (select 1 from shops s where s.user_id = u.id);

insert into products (name, price, stock, status, added_by)
values ('kri13_p1', 40, 50, 'อนุมัติ', 'kri13_seller');

do $$
begin
  perform test.login_as('kri13_admin', true);
  perform test.login_as('kri13_buyer', true);
  perform test.login_as('kri13_seller', true);
  perform test.login_as('kri13_other', true);
  perform test.as_owner();
end;
$$;

-- ---------------------------------------------------------------------------
-- TEST1: ทะเบียน RPC + สิทธิ์ + ตาราง/ฟังก์ชันแคชไม่มีสิทธิ์ให้ client
-- ---------------------------------------------------------------------------
do $$
declare
  v_sigs text[] := array[
    'public.admin_kri_dashboard(date,date,text)',
    'public.get_order_tracking_target(integer)'
  ];
  v_s text;
  v_n integer;
begin
  perform test.as_owner();

  select count(*) into v_n from app.client_rpc_registry where sig = any(v_sigs);
  if v_n <> 2 then
    raise exception 'TEST1 FAILED: registry rows = % (คาดว่า 2)', v_n;
  end if;

  foreach v_s in array v_sigs loop
    if has_function_privilege('anon', v_s, 'EXECUTE') then
      raise exception 'TEST1 FAILED: anon execute ได้ %', v_s;
    end if;
    if not has_function_privilege('authenticated', v_s, 'EXECUTE') then
      raise exception 'TEST1 FAILED: authenticated execute ไม่ได้ %', v_s;
    end if;
  end loop;

  if has_function_privilege('authenticated', 'public.svc_tracking_cache_get(integer,text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.svc_tracking_cache_put(integer,text,text,text,jsonb)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.svc_invoke_push_dispatch()', 'EXECUTE') then
    raise exception 'TEST1 FAILED: authenticated execute svc_* ได้';
  end if;
  if not has_function_privilege('service_role', 'public.svc_tracking_cache_put(integer,text,text,text,jsonb)', 'EXECUTE') then
    raise exception 'TEST1 FAILED: service_role execute svc_tracking_cache_put ไม่ได้';
  end if;

  if has_table_privilege('anon', 'public.order_tracking_cache', 'SELECT')
     or has_table_privilege('authenticated', 'public.order_tracking_cache', 'SELECT')
     or has_table_privilege('authenticated', 'public.order_tracking_cache', 'INSERT') then
    raise exception 'TEST1 FAILED: client มีสิทธิ์บน order_tracking_cache';
  end if;
  if not exists (select 1 from pg_class c where c.oid = 'public.order_tracking_cache'::regclass and c.relrowsecurity) then
    raise exception 'TEST1 FAILED: ไม่ได้เปิด RLS บน order_tracking_cache';
  end if;

  raise notice 'TEST1 PASSED: ลงทะเบียน 2 RPC, anon ไม่มีสิทธิ์, svc_* เฉพาะ service_role, ตารางแคชไม่มี grant ให้ client และเปิด RLS';
end
$$;

-- ---------------------------------------------------------------------------
-- Fixtures: ออเดอร์ KRI (ช่วงวัน 2044-05)
--   K1 school: arrived 10:00, handed 10:01:30 → 90 วินาที
--   K2 school: arrived 10:00, handed 10:03:00 → 180 วินาที
--   K3 school: handed ก่อน arrived (ไม่นับ)     K4 home: มีเวลาครบ (ไม่นับ)
--   P1 handed_over, P2 unclaimed, P3 unclaimed + handed_over (วันนัด 2044-05-05) → คู่ 3 คู่ ไม่มารับ 2
--   H1 home + เลขพัสดุ (ผู้ซื้อ kri13_buyer, ร้าน kri13_seller), H2 home ไม่มีเลข, S1 school
-- ---------------------------------------------------------------------------
do $$
declare
  v_buyer integer := (select id from users where username = 'kri13_buyer');
  v_seller_name text := 'kri13_seller';
  v_k1 integer;
  v_k2 integer;
  v_k3 integer;
  v_k4 integer;
  v_p1 integer;
  v_p2 integer;
  v_p3 integer;
begin
  insert into orders (order_no, user_id, subtotal, total_amount, status, delivery_method, seller_username, pickup_date, buyer_arrived_at, handed_over_at)
    values ('KRI13-K1', v_buyer, 100, 100, 'completed', 'school', v_seller_name, date '2044-05-05',
            timestamptz '2044-05-05 10:00:00+07', timestamptz '2044-05-05 10:01:30+07')
    returning id into v_k1;
  insert into orders (order_no, user_id, subtotal, total_amount, status, delivery_method, seller_username, pickup_date, buyer_arrived_at, handed_over_at)
    values ('KRI13-K2', v_buyer, 100, 100, 'completed', 'school', v_seller_name, date '2044-05-05',
            timestamptz '2044-05-05 10:00:00+07', timestamptz '2044-05-05 10:03:00+07')
    returning id into v_k2;
  insert into orders (order_no, user_id, subtotal, total_amount, status, delivery_method, seller_username, pickup_date, buyer_arrived_at, handed_over_at)
    values ('KRI13-K3', v_buyer, 100, 100, 'completed', 'school', v_seller_name, date '2044-05-05',
            timestamptz '2044-05-05 10:05:00+07', timestamptz '2044-05-05 10:00:00+07')
    returning id into v_k3;
  insert into orders (order_no, user_id, subtotal, total_amount, status, delivery_method, seller_username, pickup_date, buyer_arrived_at, handed_over_at)
    values ('KRI13-K4', v_buyer, 100, 100, 'completed', 'home', v_seller_name, null,
            timestamptz '2044-05-05 10:00:00+07', timestamptz '2044-05-05 10:00:10+07')
    returning id into v_k4;

  insert into orders (order_no, user_id, subtotal, total_amount, status, delivery_method, seller_username, pickup_date)
    values ('KRI13-P1', v_buyer, 100, 100, 'completed', 'school', v_seller_name, date '2044-05-05') returning id into v_p1;
  insert into orders (order_no, user_id, subtotal, total_amount, status, delivery_method, seller_username, pickup_date)
    values ('KRI13-P2', v_buyer, 100, 100, 'unclaimed', 'school', v_seller_name, date '2044-05-05') returning id into v_p2;
  insert into orders (order_no, user_id, subtotal, total_amount, status, delivery_method, seller_username, pickup_date)
    values ('KRI13-P3', v_buyer, 100, 100, 'completed', 'school', v_seller_name, date '2044-05-05') returning id into v_p3;

  insert into pickup_events (order_id, event, pickup_date) values
    (v_p1, 'handed_over', date '2044-05-05'),
    (v_p2, 'unclaimed', date '2044-05-05'),
    (v_p3, 'unclaimed', date '2044-05-05'),
    (v_p3, 'handed_over', date '2044-05-05');

  insert into orders (order_no, user_id, subtotal, total_amount, status, delivery_method, seller_username, tracking_number, carrier)
    values ('KRI13-H1', v_buyer, 100, 100, 'shipped', 'home', v_seller_name, 'EF123456789TH', 'thailandpost');
  insert into orders (order_no, user_id, subtotal, total_amount, status, delivery_method, seller_username)
    values ('KRI13-H2', v_buyer, 100, 100, 'preparing', 'home', v_seller_name);
  insert into orders (order_no, user_id, subtotal, total_amount, status, delivery_method, seller_username, pickup_date)
    values ('KRI13-S1', v_buyer, 100, 100, 'ready_for_pickup', 'school', v_seller_name, date '2044-05-12');
end
$$;

-- QC: 2044-05-10 (ร้าน kri13_shop) รับ 8 ตีกลับ 2 + รับ 10 ⇒ รับ 18 ตีกลับ 2 อัตรา 0.1
do $$
declare
  v_admin integer := (select id from users where username = 'kri13_admin');
  v_pid integer := (select id from products where name = 'kri13_p1');
  v_shop integer := (select id from shops where shop_name = 'kri13_shop');
begin
  insert into qc_records (product_id, shop_id, accepted_qty, rejected_qty, reason, photo_paths, recorded_by, recorded_at)
    values (v_pid, v_shop, 8, 2, 'bruised', array['kri13/p1.jpg'], v_admin, timestamptz '2044-05-10 10:00:00+07');
  insert into qc_records (product_id, shop_id, accepted_qty, rejected_qty, recorded_by, recorded_at)
    values (v_pid, v_shop, 10, 0, v_admin, timestamptz '2044-05-10 11:00:00+07');
end
$$;

-- ---------------------------------------------------------------------------
-- TEST2: สิทธิ์ — ผู้ซื้อเรียก KRI ไม่ได้; ผู้อื่นเห็นออเดอร์ของผู้ซื้อเป็น NOT_FOUND
-- ---------------------------------------------------------------------------
do $$
declare
  v_h1 integer := (select id from orders where order_no = 'KRI13-H1');
begin
  perform test.login_as('kri13_buyer', true);
  perform test.expect_fail('select public.admin_kri_dashboard(date ''2044-05-01'', date ''2044-05-31'', ''day'')', '42501', null);
  perform test.as_owner();

  perform test.login_as('kri13_other', true);
  perform test.expect_fail(format('select public.get_order_tracking_target(%s)', v_h1), 'P0001', 'NOT_FOUND');
  perform test.as_owner();

  perform test.as_anon();
  perform test.expect_fail('select public.admin_kri_dashboard(date ''2044-05-01'', date ''2044-05-31'', ''day'')', '42501', null);
  perform test.expect_fail(format('select public.get_order_tracking_target(%s)', v_h1), '42501', null);
  perform test.as_owner();

  raise notice 'TEST2 PASSED: KRI เฉพาะแอดมิน; ผู้ไม่เกี่ยวข้องเห็นพัสดุเป็น NOT_FOUND; anon ไม่มีสิทธิ์';
end
$$;

-- ---------------------------------------------------------------------------
-- TEST3: อินพุตไม่ถูกต้อง (แอดมิน)
-- ---------------------------------------------------------------------------
do $$
begin
  perform test.login_as('kri13_admin', true);
  perform test.expect_fail('select public.admin_kri_dashboard(date ''2044-05-31'', date ''2044-05-01'', ''day'')', 'P0001', 'DATE_INVALID');
  perform test.expect_fail('select public.admin_kri_dashboard(date ''2044-01-01'', date ''2045-06-01'', ''day'')', 'P0001', 'DATE_INVALID');
  perform test.expect_fail('select public.admin_kri_dashboard(date ''2044-05-01'', date ''2044-05-31'', ''month'')', 'P0001', 'VALIDATION_ERROR');
  perform test.as_owner();

  raise notice 'TEST3 PASSED: ช่วงวันผิด/กลุ่มผิดถูกปฏิเสธ (DATE_INVALID / VALIDATION_ERROR)';
end
$$;

-- ---------------------------------------------------------------------------
-- TEST4: ไม่มีข้อมูล → ค่าเป็น null ไม่หารศูนย์
-- ---------------------------------------------------------------------------
do $$
declare
  v_r jsonb;
begin
  perform test.login_as('kri13_admin', true);
  select public.admin_kri_dashboard(date '2043-01-01', date '2043-01-07', 'day') into v_r;
  perform test.as_owner();

  if (v_r->'handover'->>'avg_seconds') is not null or (v_r->'handover'->>'samples')::int <> 0 then
    raise exception 'TEST4 FAILED: handover ควรว่าง (%)', v_r->'handover';
  end if;
  if (v_r->'unclaimed'->>'rate') is not null or (v_r->'unclaimed'->>'meets_target') is not null then
    raise exception 'TEST4 FAILED: unclaimed ควร null (%)', v_r->'unclaimed';
  end if;
  if (v_r->'qc'->>'reject_rate') is not null or jsonb_array_length(v_r->'qc'->'by_shop') <> 0 then
    raise exception 'TEST4 FAILED: qc ควรว่าง (%)', v_r->'qc';
  end if;
  if jsonb_array_length(v_r->'series') <> 7 then
    raise exception 'TEST4 FAILED: series ควรมี 7 วัน (%)', jsonb_array_length(v_r->'series');
  end if;

  raise notice 'TEST4 PASSED: ช่วงที่ไม่มีข้อมูลคืน null และ series ต่อเนื่อง';
end
$$;

-- ---------------------------------------------------------------------------
-- TEST5: เวลาส่งมอบ = handed_over_at − buyer_arrived_at (school, ค่าไม่ติดลบ)
--   ตัวอย่าง: 90 และ 180 วินาที ⇒ เฉลี่ย 135 มัธยฐาน 135 ไม่ผ่านเป้า 120
-- ---------------------------------------------------------------------------
do $$
declare
  v_r jsonb;
begin
  perform test.login_as('kri13_admin', true);
  select public.admin_kri_dashboard(date '2044-05-01', date '2044-05-31', 'day') into v_r;
  perform test.as_owner();

  if (v_r->'handover'->>'samples')::int <> 2 then
    raise exception 'TEST5 FAILED: samples = % (คาดว่า 2: K1,K2)', v_r->'handover'->>'samples';
  end if;
  if (v_r->'handover'->>'avg_seconds')::int <> 135 or (v_r->'handover'->>'median_seconds')::int <> 135 then
    raise exception 'TEST5 FAILED: avg/median = % / % (คาดว่า 135)', v_r->'handover'->>'avg_seconds', v_r->'handover'->>'median_seconds';
  end if;
  if (v_r->'handover'->>'meets_target')::boolean is not false or (v_r->'handover'->>'target_seconds')::int <> 120 then
    raise exception 'TEST5 FAILED: meets_target ควรเป็น false';
  end if;

  raise notice 'TEST5 PASSED: เวลาส่งมอบเฉพาะ school ที่มีเวลาครบและไม่ติดลบ (avg 135 วินาที)';
end
$$;

-- ---------------------------------------------------------------------------
-- TEST6: อัตราไม่มารับ = คู่ (ออเดอร์, วันนัด) ที่ unclaimed ÷ คู่ที่มีผลลัพธ์ ⇒ 2/3
-- ---------------------------------------------------------------------------
do $$
declare
  v_r jsonb;
begin
  perform test.login_as('kri13_admin', true);
  select public.admin_kri_dashboard(date '2044-05-01', date '2044-05-31', 'day') into v_r;
  perform test.as_owner();

  if (v_r->'unclaimed'->>'handled')::int <> 3 or (v_r->'unclaimed'->>'unclaimed')::int <> 2 then
    raise exception 'TEST6 FAILED: handled/unclaimed = % / % (คาดว่า 3 / 2)', v_r->'unclaimed'->>'handled', v_r->'unclaimed'->>'unclaimed';
  end if;
  if (v_r->'unclaimed'->>'rate')::numeric <> 0.6667 or (v_r->'unclaimed'->>'meets_target')::boolean is not false then
    raise exception 'TEST6 FAILED: rate/meets_target ไม่ถูกต้อง (%)', v_r->'unclaimed';
  end if;

  raise notice 'TEST6 PASSED: อัตราไม่มารับนับเป็นคู่ (ออเดอร์, วันนัด) และไม่ปัดเศษผิด';
end
$$;

-- ---------------------------------------------------------------------------
-- TEST7: QC รวมและรายร้าน ⇒ รับ 18 ตีกลับ 2 อัตรา 0.1
-- ---------------------------------------------------------------------------
do $$
declare
  v_r jsonb;
  v_shop integer := (select id from shops where shop_name = 'kri13_shop');
  v_row jsonb;
begin
  perform test.login_as('kri13_admin', true);
  select public.admin_kri_dashboard(date '2044-05-01', date '2044-05-31', 'day') into v_r;
  perform test.as_owner();

  if (v_r->'qc'->>'accepted_qty')::bigint <> 18 or (v_r->'qc'->>'rejected_qty')::bigint <> 2
     or (v_r->'qc'->>'reject_rate')::numeric <> 0.1 then
    raise exception 'TEST7 FAILED: qc รวม ไม่ถูกต้อง (%)', v_r->'qc';
  end if;

  select e into v_row from jsonb_array_elements(v_r->'qc'->'by_shop') e where (e->>'shop_id')::int = v_shop;
  if v_row is null or v_row->>'shop_name' <> 'kri13_shop' or (v_row->>'reject_rate')::numeric <> 0.1
     or (v_row->>'records')::int <> 2 then
    raise exception 'TEST7 FAILED: qc รายร้านไม่ถูกต้อง (%)', v_row;
  end if;

  raise notice 'TEST7 PASSED: อัตราตีกลับ QC รวม 0.1 และรายร้านตรงกับ qc_records';
end
$$;

-- ---------------------------------------------------------------------------
-- TEST8: กลุ่มรายสัปดาห์ — คีย์เป็นวันจันทร์ และค่าตรงกลุ่ม
-- ---------------------------------------------------------------------------
do $$
declare
  v_r jsonb;
  v_mon date := (date_trunc('week', date '2044-05-05'))::date;
  v_row jsonb;
begin
  perform test.login_as('kri13_admin', true);
  select public.admin_kri_dashboard(date '2044-05-01', date '2044-05-31', 'week') into v_r;
  perform test.as_owner();

  select e into v_row from jsonb_array_elements(v_r->'series') e where e->>'period' = to_char(v_mon, 'YYYY-MM-DD');
  if v_row is null then
    raise exception 'TEST8 FAILED: ไม่พบกลุ่มสัปดาห์ที่เริ่ม % (%)', v_mon, v_r->'series';
  end if;
  if (v_row->>'handled')::int <> 3 or (v_row->>'unclaimed')::int <> 2 or (v_row->>'handover_samples')::int <> 2 then
    raise exception 'TEST8 FAILED: ค่าในกลุ่มสัปดาห์ไม่ถูกต้อง (%)', v_row;
  end if;
  -- QC บันทึกวันที่ 2044-05-10 ซึ่งอยู่คนละสัปดาห์กับวันนัด 2044-05-05
  select e into v_row from jsonb_array_elements(v_r->'series') e
   where e->>'period' = to_char(date_trunc('week', date '2044-05-10')::date, 'YYYY-MM-DD');
  if v_row is null or (v_row->>'qc_rejected')::bigint <> 2 or (v_row->>'qc_accepted')::bigint <> 18 then
    raise exception 'TEST8 FAILED: qc ในกลุ่มสัปดาห์ไม่ถูกต้อง (%)', v_row;
  end if;
  if (select count(*) from jsonb_array_elements(v_r->'series') e where (e->>'period')::date <> date_trunc('week', (e->>'period')::date)::date) <> 0 then
    raise exception 'TEST8 FAILED: คีย์สัปดาห์ไม่ใช่วันจันทร์';
  end if;

  raise notice 'TEST8 PASSED: กลุ่มรายสัปดาห์ใช้วันจันทร์เป็นคีย์และรวมค่าถูกต้อง';
end
$$;

-- ---------------------------------------------------------------------------
-- TEST9: get_order_tracking_target — ผู้ซื้อ/ผู้ขาย/แอดมินเห็นเลขพัสดุ; ไม่มีเลข/ไม่ใช่ home ⇒ trackable false
--        และไม่เปลี่ยนสถานะออเดอร์
-- ---------------------------------------------------------------------------
do $$
declare
  v_h1 integer := (select id from orders where order_no = 'KRI13-H1');
  v_h2 integer := (select id from orders where order_no = 'KRI13-H2');
  v_s1 integer := (select id from orders where order_no = 'KRI13-S1');
  v_r jsonb;
  v_user text;
begin
  foreach v_user in array array['kri13_buyer', 'kri13_seller', 'kri13_admin'] loop
    perform test.login_as(v_user, true);
    select public.get_order_tracking_target(v_h1) into v_r;
    perform test.as_owner();
    if (v_r->>'trackable')::boolean is not true or v_r->>'tracking_number' <> 'EF123456789TH' or v_r->>'carrier' <> 'thailandpost' then
      raise exception 'TEST9 FAILED: % ควรเห็นเลขพัสดุ (%)', v_user, v_r;
    end if;
  end loop;

  perform test.login_as('kri13_buyer', true);
  select public.get_order_tracking_target(v_h2) into v_r;
  perform test.as_owner();
  if (v_r->>'trackable')::boolean is not false or v_r->'tracking_number' <> 'null'::jsonb then
    raise exception 'TEST9 FAILED: ออเดอร์ที่ไม่มีเลขพัสดุควร trackable=false (%)', v_r;
  end if;

  perform test.login_as('kri13_buyer', true);
  select public.get_order_tracking_target(v_s1) into v_r;
  perform test.as_owner();
  if (v_r->>'trackable')::boolean is not false then
    raise exception 'TEST9 FAILED: ออเดอร์ school ไม่ควร trackable (%)', v_r;
  end if;

  if (select status from orders where id = v_h1) <> 'shipped' then
    raise exception 'TEST9 FAILED: การติดตามเปลี่ยนสถานะออเดอร์';
  end if;

  raise notice 'TEST9 PASSED: เลขพัสดุแสดงให้ผู้ซื้อ/ผู้ขาย/แอดมิน; ไม่มีเลขหรือ school ⇒ trackable=false; สถานะออเดอร์ไม่เปลี่ยน';
end
$$;

-- ---------------------------------------------------------------------------
-- TEST10: แคชพัสดุ — service_role เท่านั้น, upsert, จำกัด 50 เหตุการณ์
-- ---------------------------------------------------------------------------
do $$
declare
  v_h1 integer := (select id from orders where order_no = 'KRI13-H1');
  v_ev jsonb := '[{"at":"2044-05-06T02:00:00Z","status":"in_transit","description":"ถึงศูนย์คัดแยก","location":"กรุงเทพ"},{"at":"2044-05-06T01:00:00Z","status":"info_received","description":"รับพัสดุ","location":null}]'::jsonb;
  v_r jsonb;
  v_big jsonb;
begin
  perform test.as_owner();
  perform public.svc_tracking_cache_put(v_h1, 'EF123456789TH', 'thailandpost', 'in_transit', v_ev);
  select public.svc_tracking_cache_get(v_h1, 'EF123456789TH') into v_r;
  if v_r->>'status' <> 'in_transit' or jsonb_array_length(v_r->'events') <> 2 then
    raise exception 'TEST10 FAILED: แคชอ่านไม่ได้ตามที่เขียน (%)', v_r;
  end if;

  perform public.svc_tracking_cache_put(v_h1, 'EF123456789TH', 'thailandpost', 'delivered', v_ev);
  if (select status from public.order_tracking_cache where order_id = v_h1) <> 'delivered'
     or (select count(*) from public.order_tracking_cache where order_id = v_h1) <> 1 then
    raise exception 'TEST10 FAILED: upsert แคชไม่ถูกต้อง';
  end if;
  if public.svc_tracking_cache_get(v_h1, 'OTHER000000TH') is not null then
    raise exception 'TEST10 FAILED: แคชต้องตรงกับเลขพัสดุ';
  end if;

  select jsonb_agg(jsonb_build_object('at', '2044-05-06T00:00:00Z', 'status', 'in_transit', 'description', 'x', 'location', null))
    into v_big from generate_series(1, 51);
  perform test.expect_fail(format($q$select public.svc_tracking_cache_put(%s, 'EF123456789TH', 'thailandpost', 'in_transit', %L::jsonb)$q$, v_h1, v_big), 'P0001', null);

  perform test.login_as('kri13_buyer', true);
  perform test.expect_fail('select public.svc_tracking_cache_get(1, ''EF123456789TH'')', '42501', null);
  perform test.expect_fail('select count(*) from public.order_tracking_cache', '42501', null);
  perform test.as_owner();

  raise notice 'TEST10 PASSED: แคชเขียน/อ่านได้เฉพาะ service_role, upsert ต่อออเดอร์, ปฏิเสธเกิน 50 เหตุการณ์';
end
$$;

-- ---------------------------------------------------------------------------
-- TEST11: svc_invoke_push_dispatch — ข้ามเมื่อไม่มี Vault secret; ยิง pg_net เมื่อครบ (service only)
-- ---------------------------------------------------------------------------
do $$
declare
  v_r jsonb;
  v_log record;
begin
  perform test.as_owner();
  delete from vault.secrets where name in ('plk.project_url', 'plk.cron.secret');

  select public.svc_invoke_push_dispatch() into v_r;
  if v_r->>'skipped' <> 'PROJECT_URL_MISSING' then
    raise exception 'TEST11 FAILED: ควรข้ามเมื่อไม่มี project_url (%)', v_r;
  end if;

  perform vault.create_secret('https://kri13.example.supabase.co/', 'plk.project_url', 'kri13 test');
  select public.svc_invoke_push_dispatch() into v_r;
  if v_r->>'skipped' <> 'CRON_SECRET_MISSING' then
    raise exception 'TEST11 FAILED: ควรข้ามเมื่อไม่มี cron secret (%)', v_r;
  end if;

  perform vault.create_secret('kri13-cron-secret', 'plk.cron.secret', 'kri13 test');
  select public.svc_invoke_push_dispatch() into v_r;
  if v_r->>'request_id' is null then
    raise exception 'TEST11 FAILED: ไม่ได้ยิง pg_net (%)', v_r;
  end if;

  select url, headers into v_log from net.http_request_log order by id desc limit 1;
  if v_log.url <> 'https://kri13.example.supabase.co/functions/v1/push-dispatch'
     or v_log.headers->>'x-cron-secret' <> 'kri13-cron-secret' then
    raise exception 'TEST11 FAILED: คำขอ push-dispatch ไม่ถูกต้อง (%)', v_log.url;
  end if;

  delete from vault.secrets where name in ('plk.project_url', 'plk.cron.secret');

  perform test.login_as('kri13_admin', true);
  perform test.expect_fail('select public.svc_invoke_push_dispatch()', '42501', null);
  perform test.as_owner();

  raise notice 'TEST11 PASSED: push invoker ข้ามเมื่อไม่มี Vault/secret, ยิง pg_net พร้อม x-cron-secret เมื่อครบ, เรียกได้เฉพาะ service_role';
end
$$;

-- ---------------------------------------------------------------------------
-- TEST12: ตั้งงาน pg_cron ของ V3 (ชื่อและรอบเวลาตามแผน)
-- ---------------------------------------------------------------------------
do $$
declare
  v_n integer;
begin
  perform test.as_owner();
  select count(*) into v_n from cron.job
   where (jobname = 'plk_close_pickup_day' and schedule = '*/5 * * * *' and command = 'select public.svc_close_pickup_day();')
      or (jobname = 'plk_pickup_reminders' and schedule = '*/5 * * * *' and command = 'select public.svc_enqueue_pickup_reminders();')
      or (jobname = 'plk_push_dispatch' and schedule = '* * * * *' and command = 'select public.svc_invoke_push_dispatch();')
      or (jobname = 'plk_cleanup_v3' and schedule = '37 3 * * *' and command = 'select public.svc_outbox_cleanup();');
  if v_n <> 4 then
    raise exception 'TEST12 FAILED: งาน cron ของ V3 ตั้งได้ % จาก 4', v_n;
  end if;

  raise notice 'TEST12 PASSED: ตั้งงาน pg_cron 4 งาน (close_pickup_day, pickup_reminders, push_dispatch, cleanup_v3)';
end
$$;

-- ---------------------------------------------------------------------------
-- TEST13: v_products_with_shop — เพิ่ม shop_id ท้ายสุด คอลัมน์เดิมไม่เปลี่ยนลำดับ และยังให้ anon/authenticated อ่านได้
-- ---------------------------------------------------------------------------
do $$
declare
  v_cols text;
  v_shop integer := (select id from shops where shop_name = 'kri13_shop');
  v_got integer;
begin
  perform test.as_owner();
  select string_agg(column_name, ',' order by ordinal_position) into v_cols
    from information_schema.columns
   where table_schema = 'public' and table_name = 'v_products_with_shop';
  if v_cols <> 'id,name,price,image_url,sold,shop_name,stock,status,is_promoted,created_at,shop_id' then
    raise exception 'TEST13 FAILED: คอลัมน์ view ไม่ถูกต้อง (%)', v_cols;
  end if;

  select shop_id into v_got from public.v_products_with_shop where name = 'kri13_p1';
  if v_got is distinct from v_shop then
    raise exception 'TEST13 FAILED: shop_id ของสินค้า = % (คาดว่า %)', v_got, v_shop;
  end if;

  if not has_table_privilege('anon', 'public.v_products_with_shop', 'SELECT')
     or not has_table_privilege('authenticated', 'public.v_products_with_shop', 'SELECT') then
    raise exception 'TEST13 FAILED: view ไม่มีสิทธิ์ SELECT ให้ anon/authenticated';
  end if;

  raise notice 'TEST13 PASSED: v_products_with_shop มี shop_id ท้ายสุดและคอลัมน์เดิมคงเดิม';
end
$$;

-- ทำความสะอาดข้อมูลทดสอบ (ไม่ใช่ TESTn)
select test.logout();
