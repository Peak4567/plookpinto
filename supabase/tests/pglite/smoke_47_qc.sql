-- stage: pre
-- ============================================================================
-- smoke_47_qc.sql (BE-10) — QC รับ/ตีกลับสินค้าระดับสต็อก
--   migrations: 20261018001000_qc.sql (+ 20261016000200 ledger, 20261017000500 storage, 20261018000050 registry)
--   ครอบคลุม: สิทธิ์ EXECUTE/ทะเบียน RPC และ RLS/ไม่มี grant ตาราง, เกณฑ์ (seed/แอดมิน/รูปตัวอย่าง public-media),
--   ค้นสินค้า (escape LIKE), รับโดยไม่ตีกลับ, ตรวจเหตุผล/รูป/พาธ (ของคนอื่น/ไม่มีไฟล์/ใช้ซ้ำ/..),
--   ตีกลับตัดสต็อกผ่าน ledger (reason qc_reject, note, actor), ยอดขาดสต็อก + แอดมินรับทราบ,
--   idempotency (C5), ขอบเขตการดู (C6), สถิติรายร้าน
-- Each TESTn prints "TESTn PASSED: ..." as a NOTICE; failures RAISE and abort.
-- ============================================================================

set client_min_messages = notice;

-- ---------------------------------------------------------------------------
-- Fixtures (qc_ prefix)
-- ---------------------------------------------------------------------------
insert into users (username, password_hash, level, first_name, last_name, phone)
values
  ('qc_admin',  'x', 'admin', 'Admin', 'Qc', '0800004701'),
  ('qc_staff',  'x', 'staff', 'Staff', 'Qc', '0800004702'),
  ('qc_staff2', 'x', 'staff', 'Staff2', 'Qc', '0800004703'),
  ('qc_seller', 'x', 'user',  'Seller', 'Qc', '0800004704'),
  ('qc_buyer',  'x', 'user',  'Buyer', 'Qc', '0800004705')
on conflict do nothing;

insert into shops (user_id, shop_name, status)
select u.id, 'qc_shop', 'approved'
from users u
where u.username = 'qc_seller'
  and not exists (select 1 from shops s where s.user_id = u.id);

insert into products (name, price, stock, status, added_by)
values
  ('qc_p1', 50, 20, 'อนุมัติ', 'qc_seller'),
  ('qc_p2', 30,  2, 'อนุมัติ', 'qc_seller'),
  ('qc_p3', 30,  0, 'อนุมัติ', 'qc_seller');

-- อัปโหลดจำลองลง private-docs ภายใต้ <auth uid>/qc/ (ทำงานในฐานะเจ้าของ)
create or replace function test.qc_upload(p_auth uuid, p_name text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := p_auth::text || '/qc/' || p_name;
begin
  insert into storage.objects (bucket_id, name) values ('private-docs', v_name);
  return v_name;
end;
$$;

-- ผูกบัญชี auth ของผู้ใช้ทดสอบทุกคน (login_as จะสร้าง auth user ถ้ายังไม่มี)
do $$
begin
  perform test.login_as('qc_staff', true);
  perform test.login_as('qc_staff2', true);
  perform test.login_as('qc_admin', true);
  perform test.login_as('qc_seller', true);
  perform test.login_as('qc_buyer', true);
  perform test.as_owner();
end;
$$;

-- ---------------------------------------------------------------------------
-- TEST1: ทะเบียน RPC + สิทธิ์ EXECUTE + ตารางไม่มี grant ให้ client และเปิด RLS
-- ---------------------------------------------------------------------------
do $$
declare
  v_sigs text[] := array[
    'public.list_qc_criteria(boolean)',
    'public.admin_upsert_qc_criteria(integer,text,text,text,text,integer,boolean)',
    'public.staff_search_products(text,integer)',
    'public.staff_record_qc(integer,integer,integer,text,text,text[],integer,uuid)',
    'public.staff_list_qc_records(date,date,integer,integer)',
    'public.admin_list_qc_records(date,date,integer,boolean,integer,integer)',
    'public.admin_ack_qc_shortfall(bigint,text)',
    'public.admin_qc_shop_stats(date,date)'
  ];
  v_s text;
  v_n integer;
  v_t text;
begin
  perform test.as_owner();

  select count(*) into v_n from app.client_rpc_registry where sig = any(v_sigs);
  if v_n <> 8 then
    raise exception 'TEST1 FAILED: registry rows = % (คาดว่า 8)', v_n;
  end if;

  foreach v_s in array v_sigs loop
    if has_function_privilege('anon', v_s, 'EXECUTE') then
      raise exception 'TEST1 FAILED: anon execute ได้ %', v_s;
    end if;
    if not has_function_privilege('authenticated', v_s, 'EXECUTE') then
      raise exception 'TEST1 FAILED: authenticated execute ไม่ได้ %', v_s;
    end if;
  end loop;

  foreach v_t in array array['public.qc_criteria', 'public.qc_records'] loop
    if has_table_privilege('anon', v_t, 'SELECT') or has_table_privilege('authenticated', v_t, 'SELECT')
       or has_table_privilege('authenticated', v_t, 'INSERT') or has_table_privilege('authenticated', v_t, 'UPDATE') then
      raise exception 'TEST1 FAILED: client มีสิทธิ์บนตาราง %', v_t;
    end if;
    if not exists (select 1 from pg_class c where c.oid = v_t::regclass and c.relrowsecurity) then
      raise exception 'TEST1 FAILED: ไม่ได้เปิด RLS บน %', v_t;
    end if;
  end loop;

  raise notice 'TEST1 PASSED: ลงทะเบียน 8 RPC, anon ไม่มีสิทธิ์, authenticated มีสิทธิ์เฉพาะที่ลงทะเบียน, ตาราง QC ไม่มี grant และเปิด RLS';
end;
$$;

-- ---------------------------------------------------------------------------
-- TEST2: ผู้ซื้อ/ผู้ไม่ได้เข้าสู่ระบบเรียกฟังก์ชันเจ้าหน้าที่/แอดมินไม่ได้; อ่านตารางตรงไม่ได้
-- ---------------------------------------------------------------------------
do $$
declare
  v_pid integer := (select id from products where name = 'qc_p1');
begin
  perform test.login_as('qc_buyer', true);
  perform test.expect_fail('select count(*) from public.qc_records', '42501', null);
  perform test.expect_fail('select count(*) from public.qc_criteria', '42501', null);
  perform test.expect_fail('select public.staff_search_products(p_query => ''qc'')', '42501', null);
  perform test.expect_fail('select public.staff_list_qc_records()', '42501', null);
  perform test.expect_fail('select public.admin_list_qc_records(p_from => current_date, p_to => current_date)', '42501', null);
  perform test.expect_fail('select public.admin_qc_shop_stats(p_from => current_date, p_to => current_date)', '42501', null);
  perform test.expect_fail(format('select public.staff_record_qc(p_product_id => %s, p_accepted_qty => 1, p_rejected_qty => 0)', v_pid), '42501', null);
  perform test.expect_fail('select public.admin_ack_qc_shortfall(p_qc_id => 1, p_note => ''ทดสอบ'')', '42501', null);

  perform test.as_anon();
  perform test.expect_fail('select public.list_qc_criteria()', '42501', null);

  perform test.as_owner();
  raise notice 'TEST2 PASSED: buyer และ anon เรียก RPC ของ QC ไม่ได้ (42501) และอ่านตารางตรงไม่ได้';
end;
$$;

-- ---------------------------------------------------------------------------
-- TEST3: เกณฑ์ตรวจรับ — seed 5 แถว, ผู้ซื้อเห็นเฉพาะที่เปิดใช้, เจ้าหน้าที่แก้ไม่ได้,
--         รูปตัวอย่างต้องอยู่ใน public-media, แอดมินเห็นรายการที่ปิดอยู่
-- ---------------------------------------------------------------------------
do $$
declare
  v_res jsonb;
  v_new jsonb;
  v_id integer;
  v_seen_inactive boolean;
begin
  perform test.as_owner();
  if (select count(*) from public.qc_criteria where is_active) < 5 then
    raise exception 'TEST3 FAILED: seed เกณฑ์ไม่ครบ 5 แถว';
  end if;

  perform test.login_as('qc_buyer', true);
  v_res := public.list_qc_criteria();
  if jsonb_array_length(v_res) < 5 then
    raise exception 'TEST3 FAILED: ผู้ซื้อเห็นเกณฑ์ไม่ครบ: %', v_res;
  end if;

  perform test.login_as('qc_staff', true);
  perform test.expect_fail('select public.admin_upsert_qc_criteria(p_category => ''ทดสอบ'', p_title => ''ทดสอบ'')', '42501', null);

  perform test.login_as('qc_admin', true);
  perform test.expect_fail('select public.admin_upsert_qc_criteria(p_category => ''ทดสอบ'', p_title => ''ทดสอบ'', p_example_image_url => ''https://evil.example.com/a.jpg'')', 'P0001', 'VALIDATION_ERROR');
  perform test.expect_fail('select public.admin_upsert_qc_criteria(p_category => '''', p_title => ''ทดสอบ'')', 'P0001', 'VALIDATION_ERROR');

  v_new := public.admin_upsert_qc_criteria(
    p_id => null,
    p_category => 'ทดสอบ',
    p_title => 'เกณฑ์ปิดอยู่',
    p_description => 'คำอธิบาย',
    p_example_image_url => 'https://xyz.supabase.co/storage/v1/object/public/public-media/admin/qc-criteria/ex.jpg',
    p_sort_order => 9,
    p_is_active => false
  );
  v_id := (v_new->>'id')::integer;

  perform test.login_as('qc_buyer', true);
  v_res := public.list_qc_criteria();
  select exists (select 1 from jsonb_array_elements(v_res) e where (e->>'id')::integer = v_id) into v_seen_inactive;
  if v_seen_inactive then
    raise exception 'TEST3 FAILED: ผู้ซื้อเห็นเกณฑ์ที่ปิดอยู่';
  end if;
  perform test.login_as('qc_admin', true);
  v_res := public.list_qc_criteria(p_include_inactive => true);
  select exists (select 1 from jsonb_array_elements(v_res) e where (e->>'id')::integer = v_id) into v_seen_inactive;
  if not v_seen_inactive then
    raise exception 'TEST3 FAILED: แอดมินไม่เห็นเกณฑ์ที่ปิดอยู่';
  end if;

  v_new := public.admin_upsert_qc_criteria(
    p_id => v_id, p_category => 'ทดสอบ', p_title => 'เกณฑ์ปิดอยู่ (แก้แล้ว)',
    p_description => null, p_example_image_url => null, p_sort_order => 9, p_is_active => true
  );
  if (v_new->>'id')::integer <> v_id then
    raise exception 'TEST3 FAILED: แก้ไขเกณฑ์ไม่ใช่แถวเดิม';
  end if;

  perform test.expect_fail('select public.admin_upsert_qc_criteria(p_id => 999999, p_category => ''ทดสอบ'', p_title => ''ทดสอบ'')', 'P0001', 'NOT_FOUND');

  perform test.as_owner();
  raise notice 'TEST3 PASSED: seed 5 แถว, ผู้ซื้อเห็นเฉพาะที่เปิดใช้, เจ้าหน้าที่แก้ไม่ได้, รูปตัวอย่างต้องเป็น public-media, แอดมินเห็น/แก้ไขเกณฑ์ที่ปิดอยู่ได้';
end;
$$;

-- ---------------------------------------------------------------------------
-- TEST4: ค้นสินค้าสำหรับเจ้าหน้าที่ — ชื่อบางส่วน, ร้าน, escape อักขระพิเศษของ LIKE
-- ---------------------------------------------------------------------------
do $$
declare
  v_res jsonb;
begin
  perform test.login_as('qc_staff', true);
  v_res := public.staff_search_products(p_query => 'qc_p', p_limit => 10);
  if jsonb_array_length(v_res) < 3 then
    raise exception 'TEST4 FAILED: ค้นไม่พบสินค้า qc_p ครบ: %', v_res;
  end if;
  if v_res->0->>'shop_name' is distinct from 'qc_shop' then
    raise exception 'TEST4 FAILED: ไม่ได้ชื่อร้าน: %', v_res->0;
  end if;

  v_res := public.staff_search_products(p_query => '%');
  if jsonb_array_length(v_res) <> 0 then
    raise exception 'TEST4 FAILED: อักขระ % ไม่ถูก escape: %', '%', v_res;
  end if;

  perform test.as_owner();
  raise notice 'TEST4 PASSED: เจ้าหน้าที่ค้นสินค้าได้พร้อมชื่อร้าน และอักขระ LIKE ถูก escape';
end;
$$;

-- ---------------------------------------------------------------------------
-- TEST5: รับโดยไม่ตีกลับ — ไม่แตะสต็อก ไม่ลง ledger ของ qc_reject
-- ---------------------------------------------------------------------------
do $$
declare
  v_pid integer := (select id from products where name = 'qc_p1');
  v_crit integer := (select id from qc_criteria where category = 'ผักใบ' order by id limit 1);
  v_res jsonb;
begin
  perform test.login_as('qc_staff', true);
  v_res := public.staff_record_qc(
    p_product_id => v_pid, p_accepted_qty => 5, p_rejected_qty => 0,
    p_criteria_id => v_crit
  );
  perform test.as_owner();

  if (v_res->>'stock_after')::integer <> 20 or (v_res->>'stock_deducted')::integer <> 0 or (v_res->>'shortfall_qty')::integer <> 0 then
    raise exception 'TEST5 FAILED: ผลรับ = %', v_res;
  end if;
  if (select stock from products where id = v_pid) <> 20 then
    raise exception 'TEST5 FAILED: สต็อกเปลี่ยนทั้งที่ไม่มีการตีกลับ';
  end if;
  if exists (select 1 from stock_movements where product_id = v_pid and reason = 'qc_reject') then
    raise exception 'TEST5 FAILED: มี ledger qc_reject ทั้งที่ไม่มีการตีกลับ';
  end if;
  raise notice 'TEST5 PASSED: รับของโดยไม่ตีกลับ ไม่แตะสต็อกและไม่มี ledger qc_reject';
end;
$$;

-- ---------------------------------------------------------------------------
-- TEST6: ตรวจความถูกต้องของอินพุต — จำนวน, เหตุผล, จำนวนรูป, พาธ (ของคนอื่น/ไม่ใช่ qc/ /.., ไม่มีไฟล์)
-- ---------------------------------------------------------------------------
do $$
declare
  v_pid integer := (select id from products where name = 'qc_p1');
  v_staff_au uuid;
  v_staff2_au uuid;
begin
  perform test.login_as('qc_staff', true);
  v_staff_au := auth.uid();
  perform test.login_as('qc_staff2', true);
  v_staff2_au := auth.uid();
  perform test.login_as('qc_staff', true);

  perform test.expect_fail(format('select public.staff_record_qc(p_product_id => %s, p_accepted_qty => 0, p_rejected_qty => 0)', v_pid), 'P0001', 'QC_QTY_INVALID');
  perform test.expect_fail(format('select public.staff_record_qc(p_product_id => %s, p_accepted_qty => 1, p_rejected_qty => 3)', v_pid), 'P0001', 'QC_REASON_REQUIRED');
  perform test.expect_fail(format('select public.staff_record_qc(p_product_id => %s, p_accepted_qty => 1, p_rejected_qty => 3, p_reason => ''rotten'')', v_pid), 'P0001', 'QC_PHOTO_REQUIRED');
  perform test.expect_fail(format('select public.staff_record_qc(p_product_id => %s, p_accepted_qty => 1, p_rejected_qty => 3, p_reason => ''nope'', p_photo_paths => array[%L])', v_pid, v_staff_au::text || '/qc/x.jpg'), 'P0001', 'QC_REASON_REQUIRED');
  perform test.expect_fail(format('select public.staff_record_qc(p_product_id => %s, p_accepted_qty => 1, p_rejected_qty => 3, p_reason => ''rotten'', p_photo_paths => array[%L])', v_pid, v_staff2_au::text || '/qc/x.jpg'), 'P0001', 'INVALID_PATH');
  perform test.expect_fail(format('select public.staff_record_qc(p_product_id => %s, p_accepted_qty => 1, p_rejected_qty => 3, p_reason => ''rotten'', p_photo_paths => array[%L])', v_pid, v_staff_au::text || '/shop-docs/x.jpg'), 'P0001', 'INVALID_PATH');
  perform test.expect_fail(format('select public.staff_record_qc(p_product_id => %s, p_accepted_qty => 1, p_rejected_qty => 3, p_reason => ''rotten'', p_photo_paths => array[%L])', v_pid, v_staff_au::text || '/qc/../x.jpg'), 'P0001', 'INVALID_PATH');
  perform test.expect_fail(format('select public.staff_record_qc(p_product_id => %s, p_accepted_qty => 1, p_rejected_qty => 3, p_reason => ''rotten'', p_photo_paths => array[%L])', v_pid, v_staff_au::text || '/qc/missing.jpg'), 'P0001', 'PHOTO_NOT_FOUND');
  perform test.expect_fail(format('select public.staff_record_qc(p_product_id => %s, p_accepted_qty => 1, p_rejected_qty => 0, p_photo_paths => array[%L,%L,%L,%L,%L,%L])', v_pid,
    v_staff_au::text || '/qc/a.jpg', v_staff_au::text || '/qc/b.jpg', v_staff_au::text || '/qc/c.jpg',
    v_staff_au::text || '/qc/d.jpg', v_staff_au::text || '/qc/e.jpg', v_staff_au::text || '/qc/f.jpg'), 'P0001', 'QC_PHOTO_REQUIRED');

  perform test.as_owner();
  if (select count(*) from qc_records where product_id = v_pid) <> 1 then
    raise exception 'TEST6 FAILED: มีการบันทึกทั้งที่อินพุตไม่ผ่าน';
  end if;
  raise notice 'TEST6 PASSED: ตรวจจำนวน/เหตุผล/จำนวนรูป/พาธ (ของคนอื่น, นอก qc/, .., ไม่มีไฟล์) ก่อนบันทึกทุกกรณี';
end;
$$;

-- ---------------------------------------------------------------------------
-- TEST7: ตีกลับมีรูป — ตัดสต็อกผ่าน ledger reason 'qc_reject', note 'QC #id', actor = เจ้าหน้าที่
-- ---------------------------------------------------------------------------
do $$
declare
  v_pid integer := (select id from products where name = 'qc_p1');
  v_crit integer := (select id from qc_criteria where category = 'ผักใบ' order by id limit 1);
  v_staff_id integer := (select id from users where username = 'qc_staff');
  v_shop integer := (select s.id from shops s join users u on u.id = s.user_id where u.username = 'qc_seller');
  v_au uuid;
  v_path text;
  v_res jsonb;
  v_mv record;
begin
  perform test.login_as('qc_staff', true);
  v_au := auth.uid();
  perform test.as_owner();
  v_path := test.qc_upload(v_au, 'r1.jpg');
  perform test.login_as('qc_staff', true);

  v_res := public.staff_record_qc(
    p_product_id => v_pid, p_accepted_qty => 17, p_rejected_qty => 3,
    p_reason => 'bruised', p_note => 'ช้ำ 3 ลูก', p_photo_paths => array[v_path],
    p_criteria_id => v_crit, p_client_request_id => 'a0000000-0000-4000-8000-000000000001'
  );
  perform test.as_owner();

  if (v_res->>'stock_after')::integer <> 17 or (v_res->>'stock_deducted')::integer <> 3
     or (v_res->>'shortfall_qty')::integer <> 0 or v_res->>'warning' is not null
     or (v_res->>'replayed')::boolean then
    raise exception 'TEST7 FAILED: ผลตีกลับ = %', v_res;
  end if;
  if (select stock from products where id = v_pid) <> 17 then
    raise exception 'TEST7 FAILED: สต็อกไม่ลดเป็น 17';
  end if;

  select * into v_mv from stock_movements
  where product_id = v_pid
  order by id desc limit 1;
  if v_mv.reason <> 'qc_reject' or v_mv.delta <> -3 or v_mv.stock_after <> 17
     or v_mv.note <> 'QC #' || (v_res->>'qc_id') or v_mv.actor_user_id <> v_staff_id or v_mv.order_id is not null then
    raise exception 'TEST7 FAILED: ledger = %/%/%/%/%/%', v_mv.reason, v_mv.delta, v_mv.stock_after, v_mv.note, v_mv.actor_user_id, v_mv.order_id;
  end if;

  if not exists (
    select 1 from qc_records r
    where r.id = (v_res->>'qc_id')::bigint
      and r.shop_id = v_shop and r.reason = 'bruised'
      and r.photo_paths = array[v_path] and r.stock_deducted = 3 and r.recorded_by = v_staff_id
  ) then
    raise exception 'TEST7 FAILED: แถว qc_records ไม่ครบถ้วน';
  end if;

  raise notice 'TEST7 PASSED: ตีกลับ 3 ชิ้นตัดสต็อกผ่าน ledger (qc_reject, note QC #id, actor เจ้าหน้าที่) และบันทึกร้าน/รูป';
end;
$$;

-- ---------------------------------------------------------------------------
-- TEST8: ยอดขาดสต็อก — ตีกลับเกินสต็อก/สต็อก 0 ; แอดมินรับทราบพร้อมหมายเหตุ
-- ---------------------------------------------------------------------------
do $$
declare
  v_p2 integer := (select id from products where name = 'qc_p2');
  v_p3 integer := (select id from products where name = 'qc_p3');
  v_au uuid;
  v_path2 text;
  v_path3 text;
  v_res jsonb;
  v_qc_short bigint;
  v_qc_ok bigint;
begin
  perform test.login_as('qc_staff', true);
  v_au := auth.uid();
  perform test.as_owner();
  v_path2 := test.qc_upload(v_au, 's2.jpg');
  v_path3 := test.qc_upload(v_au, 's3.jpg');
  perform test.login_as('qc_staff', true);

  v_res := public.staff_record_qc(
    p_product_id => v_p2, p_accepted_qty => 0, p_rejected_qty => 5,
    p_reason => 'rotten', p_photo_paths => array[v_path2]
  );
  if (v_res->>'stock_deducted')::integer <> 2 or (v_res->>'stock_after')::integer <> 0 or (v_res->>'shortfall_qty')::integer <> 3
     or v_res->>'warning' is null then
    raise exception 'TEST8 FAILED: ตีกลับเกินสต็อก = %', v_res;
  end if;
  v_qc_short := (v_res->>'qc_id')::bigint;

  v_res := public.staff_record_qc(
    p_product_id => v_p3, p_accepted_qty => 1, p_rejected_qty => 2,
    p_reason => 'expired', p_photo_paths => array[v_path3]
  );
  if (v_res->>'stock_deducted')::integer <> 0 or (v_res->>'shortfall_qty')::integer <> 2 then
    raise exception 'TEST8 FAILED: สต็อก 0 = %', v_res;
  end if;

  perform test.as_owner();
  if exists (select 1 from stock_movements where product_id = v_p3 and reason = 'qc_reject') then
    raise exception 'TEST8 FAILED: สต็อก 0 แต่มี ledger qc_reject';
  end if;
  if (select stock from products where id = v_p2) <> 0 then
    raise exception 'TEST8 FAILED: สต็อก qc_p2 ไม่เป็น 0';
  end if;

  perform test.login_as('qc_staff', true);
  perform test.expect_fail(format('select public.admin_ack_qc_shortfall(p_qc_id => %s, p_note => ''ทดสอบ'')', v_qc_short), '42501', null);

  perform test.login_as('qc_admin', true);
  perform test.expect_fail(format('select public.admin_ack_qc_shortfall(p_qc_id => %s, p_note => ''ab'')', v_qc_short), 'P0001', 'VALIDATION_ERROR');
  perform public.admin_ack_qc_shortfall(p_qc_id => v_qc_short, p_note => 'ส่งคืนร้านและแจ้งผู้ซื้อแล้ว');

  perform test.as_owner();
  if (select shortfall_ack_at from qc_records where id = v_qc_short) is null then
    raise exception 'TEST8 FAILED: แอดมินรับทราบแล้วแต่ไม่ถูกบันทึก';
  end if;

  select id into v_qc_ok from qc_records
  where product_id = (select id from products where name = 'qc_p1') and shortfall_qty = 0
  order by id limit 1;
  if v_qc_ok is null then
    raise exception 'TEST8 FAILED: ไม่พบรายการ qc_p1 ที่ไม่มียอดขาด';
  end if;
  perform test.login_as('qc_admin', true);
  perform test.expect_fail(format('select public.admin_ack_qc_shortfall(p_qc_id => %s, p_note => ''ทดสอบ'')', v_qc_ok), 'P0001', 'INVALID_STATE');

  perform test.as_owner();
  raise notice 'TEST8 PASSED: ตีกลับเกินสต็อกตัดได้เท่าที่มี ส่วนขาดบันทึก shortfall; สต็อก 0 ไม่ลง ledger; แอดมินรับทราบพร้อมหมายเหตุ';
end;
$$;

-- ---------------------------------------------------------------------------
-- TEST9: idempotency (C5) — uuid เดิมคืนผลเดิม ไม่ตัดสต็อกซ้ำ; uuid เดียวกันคนละเจ้าหน้าที่ไม่ชนกัน;
--         รูปที่ถูกใช้แล้วใช้ซ้ำไม่ได้
-- ---------------------------------------------------------------------------
do $$
declare
  v_pid integer := (select id from products where name = 'qc_p1');
  v_u uuid := 'b0000000-0000-4000-8000-000000000009';
  v_au uuid;
  v_path text;
  v_r1 jsonb;
  v_r2 jsonb;
  v_r3 jsonb;
  v_before integer;
begin
  perform test.login_as('qc_staff', true);
  v_au := auth.uid();
  perform test.as_owner();
  v_path := test.qc_upload(v_au, 'idem.jpg');
  perform test.login_as('qc_staff', true);

  v_r1 := public.staff_record_qc(
    p_product_id => v_pid, p_accepted_qty => 1, p_rejected_qty => 1,
    p_reason => 'packaging', p_photo_paths => array[v_path], p_client_request_id => v_u
  );
  perform test.as_owner();
  select stock into v_before from products where id = v_pid;
  if v_before <> 16 then
    raise exception 'TEST9 FAILED: สต็อกหลังบันทึกแรก = %', v_before;
  end if;

  perform test.login_as('qc_staff', true);
  v_r2 := public.staff_record_qc(
    p_product_id => v_pid, p_accepted_qty => 1, p_rejected_qty => 1,
    p_reason => 'packaging', p_photo_paths => array[v_path], p_client_request_id => v_u
  );
  if not (v_r2->>'replayed')::boolean or (v_r2->>'qc_id') <> (v_r1->>'qc_id') then
    raise exception 'TEST9 FAILED: replay ไม่คืนผลเดิม: % / %', v_r1, v_r2;
  end if;

  perform test.as_owner();
  if (select stock from products where id = v_pid) <> 16 then
    raise exception 'TEST9 FAILED: replay ตัดสต็อกซ้ำ';
  end if;
  if (select count(*) from qc_records where client_request_id = v_u) <> 1 then
    raise exception 'TEST9 FAILED: replay สร้างแถวซ้ำ';
  end if;

  perform test.login_as('qc_staff', true);
  perform test.expect_fail(format('select public.staff_record_qc(p_product_id => %s, p_accepted_qty => 1, p_rejected_qty => 1, p_reason => ''other'', p_photo_paths => array[%L], p_client_request_id => %L)', v_pid, v_path, 'b0000000-0000-4000-8000-00000000000a'), 'P0001', 'PHOTO_ALREADY_USED');

  perform test.login_as('qc_staff2', true);
  v_r3 := public.staff_record_qc(
    p_product_id => v_pid, p_accepted_qty => 1, p_rejected_qty => 0, p_client_request_id => v_u
  );
  if (v_r3->>'replayed')::boolean then
    raise exception 'TEST9 FAILED: uuid เดียวกันของเจ้าหน้าที่คนอื่นถูกมองเป็น replay';
  end if;

  perform test.as_owner();
  raise notice 'TEST9 PASSED: uuid ซ้ำคืนผลเดิมโดยไม่ตัดสต็อกซ้ำ, แยกตามผู้บันทึก, รูปที่ใช้แล้วใช้ซ้ำไม่ได้';
end;
$$;

-- ---------------------------------------------------------------------------
-- TEST10: ขอบเขตการดู (C6) — เจ้าหน้าที่เห็นเฉพาะของตน; แอดมินเห็นทั้งหมดและกรองยอดขาดได้
-- ---------------------------------------------------------------------------
do $$
declare
  v_res jsonb;
  v_admin jsonb;
  v_short jsonb;
begin
  perform test.login_as('qc_staff', true);
  v_res := public.staff_list_qc_records();
  if jsonb_array_length(v_res) < 1 then
    raise exception 'TEST10 FAILED: เจ้าหน้าที่ไม่เห็นรายการของตัวเอง';
  end if;
  if exists (select 1 from jsonb_array_elements(v_res) e where e->>'recorded_by_name' = 'Staff2 Qc') then
    raise exception 'TEST10 FAILED: เจ้าหน้าที่เห็นรายการของเจ้าหน้าที่คนอื่น';
  end if;

  perform test.login_as('qc_staff2', true);
  v_res := public.staff_list_qc_records();
  if exists (select 1 from jsonb_array_elements(v_res) e where e->>'recorded_by_name' <> 'Staff2 Qc') then
    raise exception 'TEST10 FAILED: staff2 เห็นรายการของคนอื่น';
  end if;

  perform test.login_as('qc_admin', true);
  v_admin := public.admin_list_qc_records(p_from => current_date - 1, p_to => current_date + 1);
  if not exists (select 1 from jsonb_array_elements(v_admin) e where e->>'recorded_by_name' = 'Staff2 Qc')
     or not exists (select 1 from jsonb_array_elements(v_admin) e where e->>'recorded_by_name' = 'Staff Qc') then
    raise exception 'TEST10 FAILED: แอดมินไม่เห็นรายการทั้งหมด';
  end if;

  v_short := public.admin_list_qc_records(p_from => current_date - 1, p_to => current_date + 1, p_only_shortfall => true);
  if jsonb_array_length(v_short) < 2
     or exists (select 1 from jsonb_array_elements(v_short) e where (e->>'shortfall_qty')::integer <= 0) then
    raise exception 'TEST10 FAILED: กรองเฉพาะยอดขาดสต็อกไม่ถูก: %', v_short;
  end if;

  perform test.login_as('qc_staff', true);
  perform test.expect_fail('select public.admin_list_qc_records(p_from => current_date, p_to => current_date)', '42501', null);
  perform test.expect_fail('select public.admin_list_qc_records(p_from => current_date - 400, p_to => current_date)', '42501', null);

  perform test.login_as('qc_admin', true);
  perform test.expect_fail('select public.admin_list_qc_records(p_from => current_date - 400, p_to => current_date)', 'P0001', 'DATE_INVALID');

  perform test.as_owner();
  raise notice 'TEST10 PASSED: เจ้าหน้าที่เห็นเฉพาะของตน, แอดมินเห็นทั้งหมดและกรองยอดขาดได้, ช่วงวันที่ถูกจำกัด';
end;
$$;

-- ---------------------------------------------------------------------------
-- TEST11: สถิติรายร้าน — อัตรา = ตีกลับ ÷ (รับ + ตีกลับ); เจ้าหน้าที่เรียกไม่ได้
-- ---------------------------------------------------------------------------
do $$
declare
  v_shop integer := (select s.id from shops s join users u on u.id = s.user_id where u.username = 'qc_seller');
  v_stats jsonb;
  v_row jsonb;
  v_expected numeric;
begin
  perform test.login_as('qc_admin', true);
  v_stats := public.admin_qc_shop_stats(p_from => current_date - 1, p_to => current_date + 1);
  select e into v_row from jsonb_array_elements(v_stats) e where (e->>'shop_id')::integer = v_shop;
  if v_row is null then
    raise exception 'TEST11 FAILED: ไม่พบแถวสถิติของร้าน: %', v_stats;
  end if;

  v_expected := round((v_row->>'rejected_qty')::numeric / nullif((v_row->>'accepted_qty')::numeric + (v_row->>'rejected_qty')::numeric, 0), 4);
  if (v_row->>'reject_rate')::numeric is distinct from v_expected or (v_row->>'records')::integer < 5
     or (v_row->>'shortfall_qty')::integer < 5 or v_row->>'shop_name' <> 'qc_shop' then
    raise exception 'TEST11 FAILED: แถวสถิติ = %', v_row;
  end if;

  perform test.login_as('qc_staff', true);
  perform test.expect_fail('select public.admin_qc_shop_stats(p_from => current_date, p_to => current_date)', '42501', null);

  perform test.login_as('qc_admin', true);
  perform test.expect_fail('select public.admin_qc_shop_stats(p_from => current_date, p_to => current_date - 1)', 'P0001', 'DATE_INVALID');

  perform test.as_owner();
  raise notice 'TEST11 PASSED: สถิติรายร้านคำนวณอัตราตีกลับถูกต้อง; เจ้าหน้าที่เรียกไม่ได้; ช่วงวันที่ผิดถูกปฏิเสธ';
end;
$$;
