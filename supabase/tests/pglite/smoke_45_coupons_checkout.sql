-- stage: pre
-- ============================================================================
-- smoke_45_coupons_checkout.sql (BE-5) — คูปอง 2 ผู้ออกค่าใช้จ่าย + create_order / cancel_order / รายงาน
--   migrations: 20261018000700_coupons_checkout.sql
--   ครอบคลุม: สูตร payout/total (shop, school, หลายร้าน, percent + max_discount), คูปองร้านข้ามร้านไม่ได้,
--   คูปองโรงเรียนซ่อนจนเปิด + ขอบเขต, โควตาต่อผู้ใช้, งบโรงเรียนหมด/ถูกตัดตามงบ, PROMO_COUPON_EXCLUSIVE,
--   การคืนโควตา/งบเมื่อ payment หมดอายุ/ยกเลิก, การจองเป็น used เมื่อจ่าย, payout ตอนปล่อยเงิน,
--   คืนเงินหลังจ่าย (ไม่คืนสิทธิ์คูปอง), รายงาน subsidy, เพดานคูปองผู้ขาย, orders_paused,
--   school_delivery_enabled, consent, แอดมินยกเลิกออเดอร์ school ที่ ready_for_pickup, สิทธิ์ตารางคูปอง,
--   คูปองส่วนตัว, ทดสอบ void
-- Fixtures: prefix t45_ ; ปรับ system_settings แล้วคืนค่าเดิมทุกครั้ง
-- ============================================================================

set client_min_messages = notice;

-- ตัวช่วยอ่านรหัสสินค้า/ร้านจากบทบาทที่ login แล้ว (authenticated อ่านตาราง products/shops ตรงไม่ได้)
create or replace function test.pid(p_name text)
returns integer language sql stable security definer set search_path = ''
as $$ select id from public.products where name = p_name $$;

create or replace function test.sid(p_name text)
returns integer language sql stable security definer set search_path = ''
as $$ select id from public.shops where shop_name = p_name $$;

-- ---------------------------------------------------------------------------
-- Fixtures
-- ---------------------------------------------------------------------------
insert into public.users (username, level, first_name) values
  ('t45_admin',   'admin', 'Admin'),
  ('t45_staff',   'staff', 'Staff'),
  ('t45_seller1', 'user',  'Seller1'),
  ('t45_seller2', 'user',  'Seller2'),
  ('t45_buyer',   'user',  'Buyer'),
  ('t45_buyer2',  'user',  'Buyer2'),
  ('t45_buyer3',  'user',  'Buyer3'),
  ('t45_nocons',  'user',  'NoConsent');

insert into public.shops (user_id, shop_name, status) values
  ((select id from public.users where username = 't45_seller1'), 't45 ร้านหนึ่ง', 'approved'),
  ((select id from public.users where username = 't45_seller2'), 't45 ร้านสอง', 'approved');

insert into public.products (name, price, stock, status, added_by) values
  ('t45_a', 100, 100, 'อนุมัติ', 't45_seller1'),
  ('t45_b',  50, 100, 'อนุมัติ', 't45_seller1'),
  ('t45_c', 200, 100, 'อนุมัติ', 't45_seller2');

-- ผู้ซื้อและแอดมินยอมรับเอกสารปัจจุบัน (create_order ผ่าน wrapper ต้อง require_consent)
do $t$
declare
  v_items jsonb;
  v_user text;
begin
  foreach v_user in array array['t45_buyer', 't45_buyer2', 't45_buyer3', 't45_admin'] loop
    perform test.login_as(v_user, true);
    select jsonb_agg(jsonb_build_object('doc_type', d ->> 'doc_type', 'version', (d ->> 'version')::int))
      into v_items
    from jsonb_array_elements(public.get_current_legal_documents()) d;
    perform public.accept_legal_documents(v_items, 'reaccept');
  end loop;
  perform test.logout();
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST1: คูปองโรงเรียนค่าเริ่มต้นปิดและซ่อน (ผู้ซื้อตรวจไม่เจอ / ใช้ไม่ได้)
-- ---------------------------------------------------------------------------
do $t$
declare
  v_res json;
  v_items text;
begin
  perform test.login_as('t45_admin', true);
  v_res := public.admin_create_coupon(jsonb_build_object(
    'funder', 'school', 'code', 't45sch', 'discount_type', 'amount', 'discount_value', 50,
    'budget_amount', 120, 'sponsor_name', 'มูลนิธิทดสอบ', 'expires_at', now() + interval '30 days'));
  if (v_res->>'is_active')::boolean or v_res->>'scope' is not null or v_res->>'status' <> 'inactive' then
    raise exception 'TEST1 FAILED: คูปองโรงเรียนต้องปิดและยังไม่มี scope เป็นค่าเริ่มต้น: %', v_res;
  end if;
  perform test.put('coupon_sch', v_res->>'id');
  perform test.logout();

  perform test.login_as('t45_buyer', true);
  v_res := public.preview_coupon('T45SCH', jsonb_build_array(jsonb_build_object('product_id',
    test.pid('t45_a'), 'qty', 1)));
  if (v_res->>'valid')::boolean or v_res->>'reason' <> 'COUPON_INVALID' then
    raise exception 'TEST1 FAILED: คูปองโรงเรียนที่ปิดอยู่ต้องซ่อน (ได้ %)', v_res;
  end if;
  if public.list_my_coupons()::text <> '[]' then
    raise exception 'TEST1 FAILED: list_my_coupons ไม่ควรแสดงคูปองโรงเรียนที่ซ่อน';
  end if;
  v_items := jsonb_build_array(jsonb_build_object('product_id',
    test.pid('t45_a'), 'qty', 1))::text;
  perform test.expect_fail(format('select public.create_order(%L::jsonb, null, null, ''school'', ''T45SCH'')', v_items),
    'P0001', 'COUPON_INVALID');
  perform test.logout();
  raise notice 'TEST1 PASSED: คูปองโรงเรียนค่าเริ่มต้นปิดและซ่อน (preview/list/create_order ไม่เห็น)';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST2: คูปองร้าน (percent 20, max 15) — สูตร total/payout/subsidy และการจอง
--   ตะกร้า: a x1 (100) + b x2 (100) = 200 ของร้าน 1 ; D = min(40, 15) = 15
--   total = 185 ; payout = 200 - 15 = 185 ; subsidy = 0
-- ---------------------------------------------------------------------------
do $t$
declare
  v_res json;
  v_pa integer := test.pid('t45_a');
  v_pb integer := test.pid('t45_b');
  v_order record;
  v_cid uuid;
  v_status text;
  v_uses integer;
begin
  perform test.login_as('t45_seller1', true);
  v_res := public.seller_create_coupon(jsonb_build_object(
    'code', 't45shop1', 'discount_type', 'percent', 'discount_value', 20, 'max_discount', 15,
    'expires_at', now() + interval '30 days'));
  if v_res->>'funder' <> 'shop' or not (v_res->>'is_active')::boolean then
    raise exception 'TEST2 FAILED: คูปองที่ผู้ขายสร้างต้องเป็น funder=shop และเปิดใช้งาน: %', v_res;
  end if;
  v_cid := (v_res->>'id')::uuid;
  perform test.put('coupon_shop1', v_cid::text);
  perform test.logout();

  perform test.login_as('t45_buyer', true);
  v_res := public.create_order(
    jsonb_build_array(jsonb_build_object('product_id', v_pa, 'qty', 1), jsonb_build_object('product_id', v_pb, 'qty', 2)),
    null, null, 'school', 'T45SHOP1');
  if (v_res->'coupon'->>'discount')::numeric <> 15 or v_res->'coupon'->>'funder' <> 'shop' then
    raise exception 'TEST2 FAILED: ส่วนลดคูปองร้านต้องเป็น 15: %', v_res->'coupon';
  end if;
  if (v_res->'payment'->>'amount')::numeric <> 185 then
    raise exception 'TEST2 FAILED: ยอดชำระต้องเป็น 185 (ได้ %)', v_res->'payment'->>'amount';
  end if;

  perform test.as_owner();
  select total_amount, payout_amount, coupon_discount_amount, coupon_funder, coupon_id
    into v_order
  from orders where id = (v_res->'order'->>'id')::integer;
  if v_order.total_amount <> 185 or v_order.payout_amount <> 185 or v_order.coupon_discount_amount <> 15
     or v_order.coupon_funder <> 'shop' or v_order.coupon_id <> v_cid then
    raise exception 'TEST2 FAILED: สูตร shop coupon ไม่ถูกต้อง total=% payout=% disc=% funder=%',
      v_order.total_amount, v_order.payout_amount, v_order.coupon_discount_amount, v_order.coupon_funder;
  end if;

  select status into v_status from coupon_redemptions
  where payment_id = (v_res->'payment'->>'id')::integer and coupon_id = v_cid;
  select uses_count into v_uses from coupons where id = v_cid;
  if v_status <> 'reserved' or v_uses <> 1 then
    raise exception 'TEST2 FAILED: ต้องจองคูปอง (reserved, uses=1) ได้ status=% uses=%', v_status, v_uses;
  end if;
  perform test.put('pay_shop1', v_res->'payment'->>'id');
  perform test.put('ord_shop1', v_res->'order'->>'id');
  perform test.logout();
  raise notice 'TEST2 PASSED: คูปองร้าน percent+max -> discount 15, total 185, payout 185, จองแล้ว';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST3: คูปองร้านใช้กับสินค้าของร้านนั้นเท่านั้น (หลายร้านในตะกร้า)
--   ตะกร้า: a x1 (ร้าน 1, 100) + c x1 (ร้าน 2, 200) ; D = min(20, 15) = 15 (เฉพาะร้าน 1)
--   ร้าน 1: total 85 payout 85 ; ร้าน 2: total 200 payout 200 ; ยอดชำระ 285
-- ---------------------------------------------------------------------------
do $t$
declare
  v_res json;
  v_pa integer := test.pid('t45_a');
  v_pc integer := test.pid('t45_c');
  v_sum numeric;
  v_s1 record;
  v_s2 record;
begin
  perform test.login_as('t45_buyer2', true);
  v_res := public.preview_coupon('T45SHOP1', jsonb_build_array(jsonb_build_object('product_id', v_pc, 'qty', 1)));
  if (v_res->>'valid')::boolean or v_res->>'reason' <> 'COUPON_NOT_APPLICABLE' then
    raise exception 'TEST3 FAILED: คูปองร้าน 1 ใช้กับสินค้าร้าน 2 ไม่ได้ (ได้ %)', v_res;
  end if;

  v_res := public.create_order(
    jsonb_build_array(jsonb_build_object('product_id', v_pa, 'qty', 1), jsonb_build_object('product_id', v_pc, 'qty', 1)),
    null, null, 'school', 'T45SHOP1');
  if (v_res->'coupon'->>'discount')::numeric <> 15 or (v_res->'payment'->>'amount')::numeric <> 285 then
    raise exception 'TEST3 FAILED: ได้ส่วนลด %, ยอดชำระ % (คาด 15, 285)', v_res->'coupon', v_res->'payment'->>'amount';
  end if;

  perform test.as_owner();
  select * into v_s1 from orders where seller_username = 't45_seller1' and payment_id = (v_res->'payment'->>'id')::integer;
  select * into v_s2 from orders where seller_username = 't45_seller2' and payment_id = (v_res->'payment'->>'id')::integer;
  if v_s1.total_amount <> 85 or v_s1.payout_amount <> 85 or v_s1.coupon_funder <> 'shop'
     or v_s2.total_amount <> 200 or v_s2.payout_amount <> 200 or v_s2.coupon_id is not null then
    raise exception 'TEST3 FAILED: แบ่งส่วนลดหลายร้านไม่ถูกต้อง s1(%,%) s2(%,%)',
      v_s1.total_amount, v_s1.payout_amount, v_s2.total_amount, v_s2.payout_amount;
  end if;
  perform test.as_owner();
  select sum(total_amount) into v_sum from orders where payment_id = (v_res->'payment'->>'id')::integer;
  if v_sum <> 285 then
    raise exception 'TEST3 FAILED: ผลรวม total ต้องเท่ายอดชำระ (ได้ %)', v_sum;
  end if;
  perform test.put('pay_shop2', v_res->'payment'->>'id');
  perform test.put('ord_shop2_s1', v_s1.id::text);
  perform test.put('ord_shop2_s2', v_s2.id::text);
  perform test.logout();
  raise notice 'TEST3 PASSED: คูปองร้านใช้ได้เฉพาะร้านนั้น; หลายร้าน total/payout ถูกต้อง (85/85, 200/200)';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST4: คูปองโรงเรียน (amount 50, งบ 120) เปิดแบบ all_shops — แบ่งตามสัดส่วนหลายร้าน
--   ตะกร้า a(100, ร้าน 1) + c(200, ร้าน 2) = 300 ; D = 50
--   ร้าน 1 share 16.67 -> total 83.33 payout 100 ; ร้าน 2 share 33.33 -> total 166.67 payout 200
--   ยอดชำระ 250 ; งบใช้ไป 50 ; subsidy = 50
-- ---------------------------------------------------------------------------
do $t$
declare
  v_res json;
  v_cid uuid := (test.get('coupon_sch'))::uuid;
  v_pa integer := test.pid('t45_a');
  v_pc integer := test.pid('t45_c');
  v_s1 record;
  v_s2 record;
  v_budget numeric;
  v_uses integer;
begin
  perform test.login_as('t45_admin', true);
  v_res := public.admin_set_coupon_enabled(v_cid, true, 'all_shops', null);
  if not (v_res->>'is_active')::boolean or v_res->>'scope' <> 'all_shops' then
    raise exception 'TEST4 FAILED: เปิดคูปองโรงเรียนไม่สำเร็จ: %', v_res;
  end if;
  perform test.logout();

  perform test.login_as('t45_buyer', true);
  v_res := public.create_order(
    jsonb_build_array(jsonb_build_object('product_id', v_pa, 'qty', 1), jsonb_build_object('product_id', v_pc, 'qty', 1)),
    null, null, 'school', 'T45SCH');
  if (v_res->'coupon'->>'discount')::numeric <> 50 or (v_res->'payment'->>'amount')::numeric <> 250 then
    raise exception 'TEST4 FAILED: ได้ส่วนลด %, ยอดชำระ % (คาด 50, 250)', v_res->'coupon', v_res->'payment'->>'amount';
  end if;
  perform test.as_owner();
  select * into v_s1 from orders where seller_username = 't45_seller1' and payment_id = (v_res->'payment'->>'id')::integer;
  select * into v_s2 from orders where seller_username = 't45_seller2' and payment_id = (v_res->'payment'->>'id')::integer;
  if v_s1.total_amount <> 83.33 or v_s1.payout_amount <> 100 or v_s1.coupon_discount_amount <> 16.67
     or v_s2.total_amount <> 166.67 or v_s2.payout_amount <> 200 or v_s2.coupon_discount_amount <> 33.33
     or v_s1.coupon_funder <> 'school' then
    raise exception 'TEST4 FAILED: สูตร school coupon หลายร้านไม่ถูกต้อง s1(%,%) s2(%,%)',
      v_s1.total_amount, v_s1.payout_amount, v_s2.total_amount, v_s2.payout_amount;
  end if;
  perform test.as_owner();
  select budget_used, uses_count into v_budget, v_uses from coupons where id = v_cid;
  if v_budget <> 50 or v_uses <> 1 then
    raise exception 'TEST4 FAILED: งบ/โควตาไม่ถูกต้อง budget=% uses=%', v_budget, v_uses;
  end if;
  perform test.put('pay_sch1', v_res->'payment'->>'id');
  perform test.put('ord_sch1_s1', v_s1.id::text);
  perform test.put('ord_sch1_s2', v_s2.id::text);
  perform test.logout();
  raise notice 'TEST4 PASSED: คูปองโรงเรียนแบ่งตามสัดส่วน (83.33/100, 166.67/200), งบใช้ 50';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST5: โควตาต่อผู้ใช้ (ผู้ซื้อคนเดิมใช้ T45SCH ซ้ำไม่ได้)
-- ---------------------------------------------------------------------------
do $t$
declare
  v_items text := jsonb_build_array(jsonb_build_object('product_id',
    test.pid('t45_a'), 'qty', 1))::text;
begin
  perform test.login_as('t45_buyer', true);
  perform test.expect_fail(format('select public.create_order(%L::jsonb, null, null, ''school'', ''T45SCH'')', v_items),
    'P0001', 'COUPON_USED_BY_USER');
  perform test.logout();
  raise notice 'TEST5 PASSED: โควตาต่อผู้ใช้ (COUPON_USED_BY_USER)';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST6: งบโรงเรียนหมด — ส่วนลดถูกตัดตามงบคงเหลือ แล้วหยุดให้เมื่อหมด
--   T45SMALL amount 50 งบ 60 ; buyer2 ได้ 50 (เหลือ 10) ; buyer3 ได้ 10 (ครบ 60) ; buyer ถูกปฏิเสธ
-- ---------------------------------------------------------------------------
do $t$
declare
  v_res json;
  v_cid uuid;
  v_pa integer := test.pid('t45_a');
  v_pc integer := test.pid('t45_c');
  v_items text := jsonb_build_array(
    jsonb_build_object('product_id', v_pa, 'qty', 1), jsonb_build_object('product_id', v_pc, 'qty', 1))::text;
begin
  perform test.login_as('t45_admin', true);
  v_res := public.admin_create_coupon(jsonb_build_object(
    'funder', 'school', 'code', 't45small', 'discount_type', 'amount', 'discount_value', 50,
    'budget_amount', 60, 'expires_at', now() + interval '30 days'));
  v_cid := (v_res->>'id')::uuid;
  perform test.put('coupon_small', v_cid::text);
  v_res := public.admin_set_coupon_enabled(v_cid, true, 'all_shops', null);
  perform test.logout();

  perform test.login_as('t45_buyer2', true);
  v_res := public.create_order(
    jsonb_build_array(jsonb_build_object('product_id', v_pa, 'qty', 1), jsonb_build_object('product_id', v_pc, 'qty', 1)),
    null, null, 'school', 'T45SMALL');
  if (v_res->'coupon'->>'discount')::numeric <> 50 then
    raise exception 'TEST6 FAILED: buyer2 ควรได้ส่วนลด 50 (ได้ %)', v_res->'coupon';
  end if;
  perform test.logout();

  perform test.login_as('t45_buyer3', true);
  v_res := public.create_order(
    jsonb_build_array(jsonb_build_object('product_id', v_pa, 'qty', 1), jsonb_build_object('product_id', v_pc, 'qty', 1)),
    null, null, 'school', 'T45SMALL');
  if (v_res->'coupon'->>'discount')::numeric <> 10 or (v_res->'payment'->>'amount')::numeric <> 290 then
    raise exception 'TEST6 FAILED: buyer3 ควรได้ส่วนลดตามงบคงเหลือ 10 (ได้ %, ยอด %)',
      v_res->'coupon', v_res->'payment'->>'amount';
  end if;
  perform test.put('pay_small3', v_res->'payment'->>'id');
  perform test.logout();

  perform test.login_as('t45_buyer', true);
  perform test.expect_fail(format('select public.create_order(%L::jsonb, null, null, ''school'', ''T45SMALL'')', v_items),
    'P0001', 'COUPON_BUDGET_EXHAUSTED');
  perform test.logout();
  raise notice 'TEST6 PASSED: งบโรงเรียนถูกตัดตามคงเหลือ (50, 10) แล้วหยุดให้ส่วนลด (COUPON_BUDGET_EXHAUSTED)';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST7: โค้ดส่วนลดเดิม (promo) กับคูปองใช้พร้อมกันไม่ได้
-- ---------------------------------------------------------------------------
do $t$
declare
  v_items text := jsonb_build_array(jsonb_build_object('product_id',
    test.pid('t45_a'), 'qty', 1))::text;
begin
  insert into public.promo_codes (code, title, discount_type, discount_value, min_order_amount, is_active)
  values ('T45PROMO', 'ทดสอบ promo', 'fixed', 10, 0, true);

  perform test.login_as('t45_buyer3', true);
  perform test.expect_fail(format(
    'select public.create_order(%L::jsonb, ''T45PROMO'', null, ''school'', ''T45SMALL'')', v_items),
    'P0001', 'PROMO_COUPON_EXCLUSIVE');
  perform test.logout();
  raise notice 'TEST7 PASSED: promo + คูปองพร้อมกัน -> PROMO_COUPON_EXCLUSIVE';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST8: การคืนโควตา/งบเมื่อ payment หมดอายุหรือยกเลิกก่อนจ่าย
--   pay_shop1 หมดอายุ -> T45SHOP1 uses 2->1, redemption released
--   pay_small3 ยกเลิก -> T45SMALL budget 60->50 ; buyer ใช้ใหม่ได้ 10 -> budget 60
-- ---------------------------------------------------------------------------
do $t$
declare
  v_res json;
  v_items text := jsonb_build_array(
    jsonb_build_object('product_id', test.pid('t45_a'), 'qty', 1),
    jsonb_build_object('product_id', test.pid('t45_c'), 'qty', 1))::text;
  v_uses integer;
  v_budget numeric;
  v_status text;
begin
  update public.payments set status = 'expired' where id = (test.get('pay_shop1'))::integer;
  select uses_count into v_uses from coupons where id = (test.get('coupon_shop1'))::uuid;
  select status into v_status from coupon_redemptions where payment_id = (test.get('pay_shop1'))::integer;
  if v_uses <> 1 or v_status <> 'released' then
    raise exception 'TEST8 FAILED: หมดอายุต้องคืนโควตา (uses=%, status=%)', v_uses, v_status;
  end if;

  update public.payments set status = 'cancelled' where id = (test.get('pay_small3'))::integer;
  select budget_used, uses_count into v_budget, v_uses from coupons where id = (test.get('coupon_small'))::uuid;
  if v_budget <> 50 or v_uses <> 1 then
    raise exception 'TEST8 FAILED: ยกเลิกต้องคืนงบ 10 (budget=%, uses=%)', v_budget, v_uses;
  end if;

  perform test.login_as('t45_buyer', true);
  v_res := public.create_order(
    jsonb_build_array(jsonb_build_object('product_id', test.pid('t45_a'), 'qty', 1),
                      jsonb_build_object('product_id', test.pid('t45_c'), 'qty', 1)),
    null, null, 'school', 'T45SMALL');
  if (v_res->'coupon'->>'discount')::numeric <> 10 then
    raise exception 'TEST8 FAILED: งบที่คืนแล้วต้องให้ส่วนลด 10 (ได้ %)', v_res->'coupon';
  end if;
  perform test.logout();
  select budget_used into v_budget from coupons where id = (test.get('coupon_small'))::uuid;
  if v_budget <> 60 then
    raise exception 'TEST8 FAILED: งบต้องกลับมาเต็ม 60 (ได้ %)', v_budget;
  end if;
  raise notice 'TEST8 PASSED: payment หมดอายุ/ยกเลิก คืนโควตาและงบ; ใช้ซ้ำได้ตามงบที่คืน';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST9: จ่ายแล้ว -> การจองเป็น used ; คืนเงินหลังจ่าย (paid+held) คืนยอด total ไม่คืนสิทธิ์คูปอง
--        ร้าน 1 ของ pay_sch1 ถูกยกเลิก: payout buyer_refund = total 83.33 (ไม่ใช่ payout 100)
-- ---------------------------------------------------------------------------
do $t$
declare
  v_pay integer := (test.get('pay_sch1'))::integer;
  v_cid uuid := (test.get('coupon_sch'))::uuid;
  v_admin integer := (select id from users where username = 't45_admin');
  v_refund numeric;
  v_budget numeric;
  v_uses integer;
  v_status text;
  v_esc text;
begin
  perform public.confirm_payment(v_pay, 250, 'REF-T45-SCH1', '{"test":true}'::jsonb);
  select status into v_status from coupon_redemptions where payment_id = v_pay and coupon_id = v_cid;
  if v_status <> 'used' then
    raise exception 'TEST9 FAILED: จ่ายแล้วการจองต้องเป็น used (ได้ %)', v_status;
  end if;

  perform public.cancel_order((test.get('ord_sch1_s1'))::integer, v_admin, 'ทดสอบคืนเงินหลังจ่าย');
  select amount into v_refund from payouts
  where order_id = (test.get('ord_sch1_s1'))::integer and kind = 'buyer_refund';
  select status, escrow_status into v_status, v_esc from orders where id = (test.get('ord_sch1_s1'))::integer;
  if v_refund <> 83.33 or v_status <> 'cancelled' or v_esc <> 'refunded' then
    raise exception 'TEST9 FAILED: คืนเงินต้องเท่า total 83.33 (ได้ %), status=% escrow=%', v_refund, v_status, v_esc;
  end if;
  perform test.as_owner();
  select budget_used, uses_count into v_budget, v_uses from coupons where id = v_cid;
  if v_budget <> 50 or v_uses <> 1 then
    raise exception 'TEST9 FAILED: หลังคืนเงินต้องไม่คืนสิทธิ์คูปอง (budget=%, uses=%)', v_budget, v_uses;
  end if;
  raise notice 'TEST9 PASSED: จ่ายแล้ว -> used; คืนเงินยอด total 83.33 และไม่คืนงบ/โควตา';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST10: ปล่อยเงินร้าน = payout_amount (ร้าน 2 ของ pay_sch1 = 200 ; ร้าน 1/ร้าน 2 ของ pay_shop2 = 85 / 200)
-- ---------------------------------------------------------------------------
do $t$
declare
  v_pay2 integer := (test.get('pay_shop2'))::integer;
  v_r json;
  v_amt numeric;
begin
  perform public.confirm_payment(v_pay2, 285, 'REF-T45-SHOP2', '{"test":true}'::jsonb);

  update public.orders set status = 'ready_for_pickup' where id in ((test.get('ord_sch1_s2'))::integer, (test.get('ord_shop2_s1'))::integer, (test.get('ord_shop2_s2'))::integer);

  v_r := public.release_order_payment((test.get('ord_sch1_s2'))::integer);
  select amount into v_amt from payouts where order_id = (test.get('ord_sch1_s2'))::integer and kind = 'seller_payout';
  if v_amt <> 200 then
    raise exception 'TEST10 FAILED: ร้าน 2 (school coupon) ต้องได้ payout 200 (ได้ %)', v_amt;
  end if;

  v_r := public.release_order_payment((test.get('ord_shop2_s1'))::integer);
  select amount into v_amt from payouts where order_id = (test.get('ord_shop2_s1'))::integer and kind = 'seller_payout';
  if v_amt <> 85 then
    raise exception 'TEST10 FAILED: ร้าน 1 (shop coupon) ต้องได้ payout 85 (ได้ %)', v_amt;
  end if;

  v_r := public.release_order_payment((test.get('ord_shop2_s2'))::integer);
  select amount into v_amt from payouts where order_id = (test.get('ord_shop2_s2'))::integer and kind = 'seller_payout';
  if v_amt <> 200 then
    raise exception 'TEST10 FAILED: ร้าน 2 (ไม่มีคูปอง) ต้องได้ payout 200 (ได้ %)', v_amt;
  end if;
  raise notice 'TEST10 PASSED: payout ตอนปล่อยเงิน = payout_amount (200 / 85 / 200)';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST11: รายงาน subsidy: แอดมินเห็น subsidy ตามผู้สนับสนุนและคูปองร้าน (ตรงกับออเดอร์ที่ปล่อยเงินแล้ว)
--   subsidy ของ pay_sch1 ร้าน 2 = 200 - 166.67 = 33.33 ; shop_coupon_total จาก pay_shop2 ร้าน 1 = 15
-- ---------------------------------------------------------------------------
do $t$
declare
  v_rec json;
  v_amt numeric;
  v_rep json;
  v_funder_amt numeric;
begin
  perform test.login_as('t45_admin', true);
  v_rec := public.admin_reconciliation(p_date => null::date);
  select (e->>'amount')::numeric into v_amt
  from jsonb_array_elements((v_rec::jsonb)->'subsidy_by_sponsor') e
  where e->>'label' = 'มูลนิธิทดสอบ';
  if v_amt is distinct from 33.33 then
    raise exception 'TEST11 FAILED: subsidy ของผู้สนับสนุน "มูลนิธิทดสอบ" ต้องเป็น 33.33 (ได้ %)', v_amt;
  end if;
  if (v_rec->>'shop_coupon_total')::numeric < 15 then
    raise exception 'TEST11 FAILED: shop_coupon_total ต้องอย่างน้อย 15 (ได้ %)', v_rec->>'shop_coupon_total';
  end if;

  v_rep := public.admin_subsidy_report(current_date - 1, current_date + 1);
  select (e->>'amount')::numeric into v_funder_amt
  from jsonb_array_elements((v_rep::jsonb)->'by_funder') e
  where e->>'funder' = 'school_coupon';
  if v_funder_amt is null or v_funder_amt < 33.33 then
    raise exception 'TEST11 FAILED: by_funder school_coupon ต้องอย่างน้อย 33.33 (ได้ %)', v_funder_amt;
  end if;
  perform test.expect_fail('select public.admin_subsidy_report(current_date, current_date - 5)', 'P0001', 'INVALID_RANGE');
  perform test.logout();
  raise notice 'TEST11 PASSED: admin_reconciliation/admin_subsidy_report แสดง subsidy ตามผู้สนับสนุนและคูปองร้าน';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST12: เพดานคูปองผู้ขาย (ร้านละ 10 ใบ, ส่วนลดไม่เกิน 100 บาท / 30%, อายุไม่เกิน 60 วัน) + สิทธิ์
-- ---------------------------------------------------------------------------
do $t$
declare
  v_res json;
  v_ids uuid[] := array[]::uuid[];
  v_i integer;
begin
  perform test.login_as('t45_seller1', true);
  perform test.expect_fail(format('select public.seller_create_coupon(%L::jsonb)',
    jsonb_build_object('code', 't45big', 'discount_type', 'amount', 'discount_value', 150,
      'expires_at', now() + interval '30 days')::text), 'P0001', 'SELLER_COUPON_LIMIT');
  perform test.expect_fail(format('select public.seller_create_coupon(%L::jsonb)',
    jsonb_build_object('code', 't45pct', 'discount_type', 'percent', 'discount_value', 40,
      'expires_at', now() + interval '30 days')::text), 'P0001', 'SELLER_COUPON_LIMIT');
  perform test.expect_fail(format('select public.seller_create_coupon(%L::jsonb)',
    jsonb_build_object('code', 't45maxd', 'discount_type', 'percent', 'discount_value', 10, 'max_discount', 500,
      'expires_at', now() + interval '30 days')::text), 'P0001', 'SELLER_COUPON_LIMIT');
  perform test.expect_fail(format('select public.seller_create_coupon(%L::jsonb)',
    jsonb_build_object('code', 't45long', 'discount_type', 'amount', 'discount_value', 10,
      'expires_at', now() + interval '90 days')::text), 'P0001', 'EXPIRY_INVALID');

  -- มี T45SHOP1 ใช้งานอยู่ 1 ใบ เพิ่มอีก 9 ใบให้ครบ 10
  for v_i in 1..9 loop
    v_res := public.seller_create_coupon(jsonb_build_object('code', 't45s0' || v_i, 'discount_type', 'amount',
      'discount_value', 10, 'expires_at', now() + interval '30 days'));
    v_ids := v_ids || (v_res->>'id')::uuid;
  end loop;
  perform test.expect_fail(format('select public.seller_create_coupon(%L::jsonb)',
    jsonb_build_object('code', 't45s10', 'discount_type', 'amount', 'discount_value', 10,
      'expires_at', now() + interval '30 days')::text), 'P0001', 'SELLER_COUPON_LIMIT');

  -- ปิดหนึ่งใบแล้วสร้างใหม่ได้ 1 ใบ จากนั้นครบอีกครั้ง
  perform public.seller_set_coupon_active(v_ids[1], false);
  v_res := public.seller_create_coupon(jsonb_build_object('code', 't45s10', 'discount_type', 'amount',
    'discount_value', 10, 'expires_at', now() + interval '30 days'));
  perform test.expect_fail(format('select public.seller_create_coupon(%L::jsonb)',
    jsonb_build_object('code', 't45s11', 'discount_type', 'amount', 'discount_value', 10,
      'expires_at', now() + interval '30 days')::text), 'P0001', 'SELLER_COUPON_LIMIT');
  perform test.logout();

  -- ผู้ขายคนอื่นปิดคูปองของร้านนี้ไม่ได้
  perform test.login_as('t45_seller2', true);
  perform test.expect_fail(format('select public.seller_set_coupon_active(%L::uuid, false)',
    test.get('coupon_shop1')), 'P0002', 'COUPON_NOT_FOUND');
  perform test.logout();

  -- ผู้ซื้อที่ไม่ใช่ร้านสร้างคูปองร้านไม่ได้
  perform test.login_as('t45_buyer', true);
  perform test.expect_fail(format('select public.seller_create_coupon(%L::jsonb)',
    jsonb_build_object('code', 't45buy', 'discount_type', 'amount', 'discount_value', 10,
      'expires_at', now() + interval '30 days')::text), '42501', 'SHOP_NOT_APPROVED');
  perform test.logout();

  -- สวิตช์ปิดการสร้างคูปองผู้ขาย
  update public.system_settings set seller_coupons_enabled = false where id = 1;
  perform test.login_as('t45_seller1', true);
  perform test.expect_fail(format('select public.seller_create_coupon(%L::jsonb)',
    jsonb_build_object('code', 't45off', 'discount_type', 'amount', 'discount_value', 10,
      'expires_at', now() + interval '30 days')::text), 'P0001', 'SELLER_COUPONS_DISABLED');
  perform test.logout();
  update public.system_settings set seller_coupons_enabled = true where id = 1;
  raise notice 'TEST12 PASSED: เพดานผู้ขาย (จำนวน/ส่วนลด/อายุ/max_discount), ผู้ขายอื่นและผู้ซื้อทำไม่ได้, สวิตช์ปิด';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST13: orders_paused (แอดมินยกเว้น), school_delivery_enabled (แยกจาก pause), consent
-- ---------------------------------------------------------------------------
do $t$
declare
  v_res json;
  v_items text := jsonb_build_array(jsonb_build_object('product_id',
    test.pid('t45_a'), 'qty', 1))::text;
begin
  update public.system_settings set orders_paused = true, orders_paused_message = 'ปิดทดสอบ' where id = 1;
  perform test.login_as('t45_buyer', true);
  perform test.expect_fail(format('select public.create_order(%L::jsonb, null, null, ''school'', null)', v_items),
    'P0001', 'ORDERS_PAUSED');
  perform test.logout();
  perform test.login_as('t45_admin', true);
  v_res := public.create_order(jsonb_build_array(jsonb_build_object('product_id',
    test.pid('t45_a'), 'qty', 1)), null, null, 'school', null);
  if v_res->'order' is null then
    raise exception 'TEST13 FAILED: แอดมินต้องสั่งซื้อได้ขณะ orders_paused';
  end if;
  perform test.logout();
  update public.system_settings set orders_paused = false, orders_paused_message = null where id = 1;

  update public.system_settings set school_delivery_enabled = false where id = 1;
  perform test.login_as('t45_buyer', true);
  perform test.expect_fail(format('select public.create_order(%L::jsonb, null, null, ''school'', null)', v_items),
    'P0001', 'SCHOOL_DELIVERY_DISABLED');
  v_res := public.create_order(jsonb_build_array(jsonb_build_object('product_id',
    test.pid('t45_a'), 'qty', 1)), null, 'บ้านทดสอบ 45', 'home', null);
  if v_res->'order' is null then
    raise exception 'TEST13 FAILED: จัดส่งถึงบ้านต้องยังสั่งได้เมื่อปิดรับที่โรงเรียน';
  end if;
  perform test.logout();
  update public.system_settings set school_delivery_enabled = true where id = 1;

  perform test.login_as('t45_nocons', true);
  perform test.expect_fail(format('select public.create_order(%L::jsonb, null, null, ''school'', null)', v_items),
    '42501', 'CONSENT_REQUIRED');
  perform test.logout();
  raise notice 'TEST13 PASSED: orders_paused (แอดมินยกเว้น), school_delivery_enabled แยกต่างหาก, consent บังคับ';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST14: แอดมินยกเลิกออเดอร์ school ที่ ready_for_pickup: คืนสต็อก + payout คืนเงินผู้ซื้อเต็มยอด;
--         staff ยกเลิกไม่ได้ (ADMIN_REQUIRED)
-- ---------------------------------------------------------------------------
do $t$
declare
  v_res json;
  v_admin integer := (select id from users where username = 't45_admin');
  v_staff integer := (select id from users where username = 't45_staff');
  v_pa integer := test.pid('t45_a');
  v_before integer;
  v_after integer;
  v_oid integer;
  v_pay integer;
  v_refund numeric;
  v_status text;
begin
  perform test.login_as('t45_buyer3', true);
  v_res := public.create_order(jsonb_build_array(jsonb_build_object('product_id', v_pa, 'qty', 1)), null, null, 'school', null);
  perform test.logout();
  v_oid := (v_res->'order'->>'id')::integer;
  v_pay := (v_res->'payment'->>'id')::integer;
  select stock into v_before from products where id = v_pa;

  perform public.confirm_payment(v_pay, 100, 'REF-T45-B3', '{"test":true}'::jsonb);
  update public.orders set status = 'ready_for_pickup' where id = v_oid;
  perform public.release_order_payment(v_oid);

  perform test.expect_fail(format('select public.cancel_order(%s, %s, %L)', v_oid, v_staff, 'ทดสอบ'),
    '42501', 'ADMIN_REQUIRED');

  perform public.cancel_order(v_oid, v_admin, 'ทดสอบยกเลิกโดยแอดมิน', 'school');
  select status into v_status from orders where id = v_oid;
  select amount into v_refund from payouts where order_id = v_oid and kind = 'buyer_refund';
  select stock into v_after from products where id = v_pa;
  if v_status <> 'cancelled' or v_refund <> 100 or v_after <> v_before + 1 then
    raise exception 'TEST14 FAILED: status=% refund=% stock % -> % (คาด cancelled, 100, +1)',
      v_status, v_refund, v_before, v_after;
  end if;
  raise notice 'TEST14 PASSED: แอดมินยกเลิก ready_for_pickup (released) -> คืนสต็อก +1 และ buyer_refund 100; staff ไม่ได้';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST15: คูปองส่วนตัว (owner) + list_my_coupons + void + admin_list_coupons + ตรวจ void-reason
-- ---------------------------------------------------------------------------
do $t$
declare
  v_res json;
  v_pa integer := test.pid('t45_a');
  v_list json;
begin
  perform test.login_as('t45_admin', true);
  v_res := public.admin_create_coupon(jsonb_build_object('funder', 'shop', 'shop_id',
    test.sid('t45 ร้านสอง'), 'code', 't45my', 'discount_type', 'amount',
    'discount_value', 20, 'owner_username', 't45_buyer2', 'expires_at', now() + interval '30 days'));
  if v_res->>'owner_user_id' is null or v_res->>'funder' <> 'shop' then
    raise exception 'TEST15 FAILED: คูปองส่วนตัวต้องมี owner: %', v_res;
  end if;
  perform test.expect_fail(format('select public.admin_void_coupon(%L::uuid, %L)', (test.get('coupon_small')), '  '),
    'P0001', 'REASON_REQUIRED');
  v_res := public.admin_void_coupon((test.get('coupon_small'))::uuid, 'ทดสอบยกเลิก');
  if v_res->>'voided_at' is null then
    raise exception 'TEST15 FAILED: void ต้องบันทึก voided_at';
  end if;
  v_list := public.admin_list_coupons('voided', 'school', null, 50, 0);
  if (v_list->>'total')::integer < 1 then
    raise exception 'TEST15 FAILED: admin_list_coupons(voided) ต้องเจอคูปองที่ void: %', v_list;
  end if;
  perform test.logout();

  perform test.login_as('t45_buyer', true);
  v_res := public.preview_coupon('T45SMALL', jsonb_build_array(jsonb_build_object('product_id', v_pa, 'qty', 1)));
  if (v_res->>'valid')::boolean then
    raise exception 'TEST15 FAILED: คูปองที่ void แล้วต้องใช้ไม่ได้';
  end if;
  v_res := public.preview_coupon('T45MY', jsonb_build_array(jsonb_build_object('product_id', v_pa, 'qty', 1)));
  if (v_res->>'valid')::boolean then
    raise exception 'TEST15 FAILED: คูปองส่วนตัวของคนอื่นต้องไม่เห็น';
  end if;
  perform test.logout();

  perform test.login_as('t45_buyer2', true);
  v_list := public.list_my_coupons();
  if jsonb_array_length(v_list::jsonb) <> 1 or (v_list::jsonb)->0->>'code' <> 'T45MY' then
    raise exception 'TEST15 FAILED: list_my_coupons ต้องคืน T45MY เท่านั้น: %', v_list;
  end if;
  v_res := public.preview_coupon('T45MY', jsonb_build_array(jsonb_build_object('product_id',
    test.pid('t45_c'), 'qty', 1)));
  if not (v_res->>'valid')::boolean or (v_res->>'discount_total')::numeric <> 20 then
    raise exception 'TEST15 FAILED: เจ้าของต้องใช้คูปองส่วนตัวได้ (ได้ %)', v_res;
  end if;
  perform test.logout();
  raise notice 'TEST15 PASSED: คูปองส่วนตัว (เจ้าของเท่านั้น), void ต้องมีเหตุผล, preview/list ตามสิทธิ์';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST16: เปิดคูปองโรงเรียนต้องเลือกขอบเขต (product scope ต้องมีสินค้า) และตารางคูปองปิดสิทธิ์ client
-- ---------------------------------------------------------------------------
do $t$
declare
  v_res json;
  v_cid uuid;
  v_pa integer := test.pid('t45_a');
  v_pb integer := test.pid('t45_b');
begin
  perform test.login_as('t45_admin', true);
  v_res := public.admin_create_coupon(jsonb_build_object('funder', 'school', 'code', 't45prod',
    'discount_type', 'amount', 'discount_value', 30, 'budget_amount', 100, 'expires_at', now() + interval '30 days'));
  v_cid := (v_res->>'id')::uuid;
  perform test.expect_fail(format('select public.admin_set_coupon_enabled(%L::uuid, true, null, null)', v_cid),
    'P0001', 'SCOPE_REQUIRED');
  perform test.expect_fail(format('select public.admin_set_coupon_enabled(%L::uuid, true, ''products'', null)', v_cid),
    'P0001', 'PRODUCTS_REQUIRED');
  v_res := public.admin_set_coupon_enabled(v_cid, true, 'products', array[v_pa]);
  if (v_res::jsonb)->'product_ids' <> jsonb_build_array(v_pa) then
    raise exception 'TEST16 FAILED: product_ids ไม่ถูกบันทึก: %', v_res;
  end if;
  perform test.logout();

  perform test.login_as('t45_buyer3', true);
  v_res := public.preview_coupon('T45PROD', jsonb_build_array(jsonb_build_object('product_id', v_pb, 'qty', 1)));
  if (v_res->>'valid')::boolean or v_res->>'reason' <> 'COUPON_NOT_APPLICABLE' then
    raise exception 'TEST16 FAILED: สินค้านอกขอบเขตต้องใช้ไม่ได้ (ได้ %)', v_res;
  end if;
  v_res := public.preview_coupon('T45PROD', jsonb_build_array(jsonb_build_object('product_id', v_pa, 'qty', 1)));
  if not (v_res->>'valid')::boolean or (v_res->>'discount_total')::numeric <> 30 then
    raise exception 'TEST16 FAILED: สินค้าในขอบเขตต้องได้ส่วนลด 30 (ได้ %)', v_res;
  end if;
  perform test.expect_fail('select count(*) from public.coupons', '42501');
  perform test.expect_fail('select count(*) from public.coupon_redemptions', '42501');
  perform test.logout();

  perform test.login_as('t45_buyer3', true);
  perform test.expect_fail('select count(*) from public.coupon_products', '42501');
  perform test.logout();

  if (select relrowsecurity from pg_class where oid = 'public.coupons'::regclass) is not true
     or (select relrowsecurity from pg_class where oid = 'public.coupon_redemptions'::regclass) is not true
     or (select relrowsecurity from pg_class where oid = 'public.coupon_products'::regclass) is not true then
    raise exception 'TEST16 FAILED: ตารางคูปองต้องเปิด RLS';
  end if;
  raise notice 'TEST16 PASSED: เปิดขอบเขตผลิตภัณฑ์ (SCOPE/PRODUCTS_REQUIRED), ตารางคูปองปิดสิทธิ์ client, RLS เปิด';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST17: สิทธิ์ของ RPC ใหม่ (anon ไม่ได้, create_order เดิมที่รับ p_user_id ไม่เปิดให้ client)
-- ---------------------------------------------------------------------------
do $t$
begin
  if has_function_privilege('anon', 'public.preview_coupon(text,jsonb)', 'execute')
     or has_function_privilege('anon', 'public.admin_create_coupon(jsonb)', 'execute')
     or has_function_privilege('authenticated', 'public.create_order(integer,jsonb,text,text,text)', 'execute')
     or has_function_privilege('authenticated', 'public.create_order(integer,jsonb,text,text,text,text)', 'execute')
     or not has_function_privilege('authenticated', 'public.create_order(jsonb,text,text,text,text)', 'execute') then
    raise exception 'TEST17 FAILED: สิทธิ์ execute ของ RPC คูปอง/create_order ไม่ถูกต้อง';
  end if;
  raise notice 'TEST17 PASSED: สิทธิ์ execute ของ RPC คูปองและ create_order ถูกต้อง';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST18: ยกเลิกออเดอร์ที่ร้านได้รับเงินแล้ว — ต้องระบุเหตุผลและผู้รับต้นทุน; shop_clawback หักจากการจ่ายครั้งต่อไป
--   ออเดอร์ 1: buyer3 a(100, ร้าน 1) ready+released -> ยกเลิกแบบ shop_clawback -> ค้างหัก 100
--   ออเดอร์ 2: buyer2 a+b(150, ร้าน 1) ready+released -> seller_payout = 150 - 100 = 50 ; ค้างหัก settled
-- ---------------------------------------------------------------------------
do $t$
declare
  v_res json;
  v_admin integer := (select id from users where username = 't45_admin');
  v_seller integer := (select id from users where username = 't45_seller1');
  v_pa integer := test.pid('t45_a');
  v_pb integer := test.pid('t45_b');
  v_oid integer;
  v_pay integer;
  v_adj record;
  v_amt numeric;
  v_cost record;
  v_oid2 integer;
  v_list json;
  v_rec json;
  v_settings jsonb;
begin
  perform test.login_as('t45_buyer3', true);
  v_res := public.create_order(jsonb_build_array(jsonb_build_object('product_id', v_pa, 'qty', 1)), null, null, 'school', null);
  perform test.logout();
  v_oid := (v_res->'order'->>'id')::integer;
  v_pay := (v_res->'payment'->>'id')::integer;
  perform public.confirm_payment(v_pay, 100, 'REF-T45-CLAW1', '{"test":true}'::jsonb);
  update public.orders set status = 'ready_for_pickup' where id = v_oid;
  perform public.release_order_payment(v_oid);
  -- ร้านได้รับเงินโอนแล้ว (manual_paid) ก่อนยกเลิก -> ต้องหักคืนจากร้าน (ถ้ายังไม่โอนจะถูกยกเลิกแทน ดู smoke_45b)
  update public.payouts set status = 'manual_paid' where order_id = v_oid and kind = 'seller_payout';

  perform test.expect_fail(format('select public.cancel_order(%s, %s, %L, %L)', v_oid, v_admin, '  ', 'school'),
    'P0001', 'REASON_REQUIRED');
  perform test.expect_fail(format('select public.cancel_order(%s, %s, %L, %L)', v_oid, v_admin, 'ทดสอบ', NULL),
    'P0001', 'COST_BEARER_REQUIRED');
  perform test.expect_fail(format('select public.cancel_order(%s, %s, %L, %L)', v_oid, v_admin, 'ทดสอบ', 'seller'),
    'P0001', 'COST_BEARER_REQUIRED');

  perform public.cancel_order(v_oid, v_admin, 'ร้านส่งของไม่ครบ', 'shop_clawback');
  select * into v_adj from payout_adjustments where order_id = v_oid;
  if v_adj.seller_user_id <> v_seller or v_adj.amount <> 100 or v_adj.remaining <> 100 or v_adj.status <> 'open' then
    raise exception 'TEST18 FAILED: ต้องบันทึกยอดหักร้าน 100 ค้างครบ (ได้ %, %, %)', v_adj.amount, v_adj.remaining, v_adj.status;
  end if;
  select * into v_cost from order_cancel_costs where order_id = v_oid;
  if v_cost.cost_bearer <> 'shop_clawback' or v_cost.amount <> 100 then
    raise exception 'TEST18 FAILED: ต้นทุนต้องเป็น shop_clawback 100 (ได้ %, %)', v_cost.cost_bearer, v_cost.amount;
  end if;
  if (select escrow_status from orders where id = v_oid) <> 'refunded' then
    raise exception 'TEST18 FAILED: escrow_status ต้องเป็น refunded หลังคืนเงินผู้ซื้อ';
  end if;

  -- ออเดอร์ถัดไปของร้านเดิม: หักยอดค้างก่อน
  perform test.login_as('t45_buyer2', true);
  v_res := public.create_order(jsonb_build_array(jsonb_build_object('product_id', v_pa, 'qty', 1),
    jsonb_build_object('product_id', v_pb, 'qty', 1)), null, null, 'school', null);
  perform test.logout();
  v_oid2 := (v_res->'order'->>'id')::integer;
  perform public.confirm_payment((v_res->'payment'->>'id')::integer, 150, 'REF-T45-CLAW2', '{"test":true}'::jsonb);
  update public.orders set status = 'ready_for_pickup' where id = v_oid2;
  perform public.release_order_payment(v_oid2);

  select amount into v_amt from payouts where order_id = v_oid2 and kind = 'seller_payout';
  if v_amt <> 50 then
    raise exception 'TEST18 FAILED: seller_payout ต้องเป็น 150 - 100 = 50 (ได้ %)', v_amt;
  end if;
  select * into v_adj from payout_adjustments where order_id = v_oid;
  if v_adj.remaining <> 0 or v_adj.status <> 'settled' or v_adj.settled_at is null then
    raise exception 'TEST18 FAILED: ยอดหักต้องถูกหักครบและ settled (remaining=%, status=%)', v_adj.remaining, v_adj.status;
  end if;
  if (select coalesce(sum(amount), 0) from payout_adjustment_applications where adjustment_id = v_adj.id and order_id = v_oid2) <> 100 then
    raise exception 'TEST18 FAILED: การหักต้องบันทึกใน payout_adjustment_applications 100';
  end if;

  -- ร้านเห็นยอดหักของตนเอง; แอดมินเห็นรายการ settled
  perform test.login_as('t45_seller1', true);
  v_list := public.seller_list_payout_adjustments();
  if jsonb_array_length(v_list::jsonb) < 1 or (v_list::jsonb)->0->>'status' <> 'settled' then
    raise exception 'TEST18 FAILED: ร้านต้องเห็นรายการหักของตนเอง: %', v_list;
  end if;
  perform test.logout();

  perform test.login_as('t45_admin', true);
  v_list := public.admin_list_payout_adjustments('settled', 50, 0);
  if (v_list->>'total')::integer < 1 then
    raise exception 'TEST18 FAILED: แอดมินต้องเห็นรายการ settled';
  end if;
  perform test.logout();
  raise notice 'TEST18 PASSED: ยกเลิก released ต้องมีเหตุผล+ผู้รับต้นทุน; shop_clawback หักจากการจ่ายครั้งต่อไป (50 = 150-100)';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST19: ต้นทุนโรงเรียน (school) บันทึกและรายงานใน admin_reconciliation; get_public_settings มีเพดานคูปองผู้ขาย
-- ---------------------------------------------------------------------------
do $t$
declare
  v_rec json;
  v_pub jsonb;
begin
  perform test.login_as('t45_admin', true);
  v_rec := public.admin_reconciliation(p_date => null::date);
  perform test.logout();
  if (v_rec::jsonb->>'cancel_school_cost_total')::numeric < 100 then
    raise exception 'TEST19 FAILED: ต้นทุนโรงเรียนจากการยกเลิก (TEST14) ต้องแสดงใน reconciliation: %', v_rec;
  end if;
  if (v_rec::jsonb->>'shop_clawback_created_total')::numeric < 100 or (v_rec::jsonb->>'shop_clawback_outstanding') is null then
    raise exception 'TEST19 FAILED: ต้องมี shop_clawback fields ใน reconciliation';
  end if;

  v_pub := public.get_public_settings();
  if (v_pub->'seller_coupons'->>'enabled')::boolean is not true
     or (v_pub->'seller_coupons'->>'max_amount')::numeric <> 100
     or (v_pub->'seller_coupons'->>'max_percent')::numeric <> 30
     or (v_pub->'seller_coupons'->>'max_active')::integer <> 10 then
    raise exception 'TEST19 FAILED: get_public_settings ต้องมีเพดานคูปองผู้ขาย: %', v_pub->'seller_coupons';
  end if;
  raise notice 'TEST19 PASSED: reconciliation แสดงต้นทุนโรงเรียน/clawback; get_public_settings มี seller_coupons';
end
$t$;

-- ---------------------------------------------------------------------------
-- ทำความสะอาด: คืนค่า system_settings ทั้งหมดที่ทดสอบแล้ว
-- ---------------------------------------------------------------------------
update public.system_settings
set orders_paused = false, orders_paused_message = null, school_delivery_enabled = true,
    seller_coupons_enabled = true
where id = 1;

do $t$
begin
  raise notice 'smoke_45: ครบทุกเคส (BE-5 coupons + checkout)';
end
$t$;
