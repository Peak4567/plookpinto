-- stage: pre
-- ============================================================================
-- smoke_45b_coupon_payout_fixes.sql — ทดสอบการแก้รีวิว (PORT-V3-PLAN §8 MUST/SHOULD)
--   migrations: 20261018000700_coupons_checkout.sql, 20261015000000_order_fulfillment.sql (payouts)
--   ครอบคลุม:
--     - คืนสิทธิ์คูปอง released -> used เมื่อ payment ที่หมดอายุถูกชำระภายหลัง (ไม่ทำให้ confirm_payment ล้มเหลว, overrun + audit)
--     - ยกเลิกหลังส่งมอบแล้ว (handed_over_at) -> INVALID_STATE
--     - order_cancel_costs.amount (school) = ยอดคืนผู้ซื้อ (total_amount)
--     - รายการจ่ายร้านที่ยังไม่โอนถูกยกเลิก; claim_payouts ข้าม/ admin_mark_payout_paid ปฏิเสธ escrow refunded
--     - คืนยอด clawback ที่เคยหักจากรายการที่ถูกยกเลิก
--     - preview_coupon: ไม่มี funder/sponsor_name, จำกัดอัตรา; list_my_coupons ไม่มี funder/sponsor_name
--     - get_public_settings().fulfillment.school_auto_close_days
-- Fixtures: prefix rv_
-- ============================================================================

set client_min_messages = notice;

update public.system_settings
set orders_paused = false, school_delivery_enabled = true
where id = 1;

insert into public.users (username, level, first_name) values
  ('rv_admin',  'admin', 'Admin'),
  ('rv_seller', 'user',  'Seller'),
  ('rv_buyer',  'user',  'Buyer'),
  ('rv_buyer2', 'user',  'Buyer2'),
  ('rv_buyer3', 'user',  'Buyer3'),
  ('rv_buyer4', 'user',  'Buyer4');

insert into public.shops (user_id, shop_name, status) values
  ((select id from public.users where username = 'rv_seller'), 'rv ร้าน', 'approved');

insert into public.products (name, price, stock, status, added_by) values
  ('rv_a', 100, 1000, 'อนุมัติ', 'rv_seller');

insert into public.user_bank_accounts (user_id, bank_code, account_no, account_name)
values ((select id from public.users where username = 'rv_seller'), 'KBANK', '0123456789', 'RV Seller');

-- ผู้ซื้อและแอดมินยอมรับเอกสารปัจจุบัน (create_order ผ่าน wrapper ต้อง require_consent)
do $t$
declare
  v_items jsonb;
  v_user text;
begin
  foreach v_user in array array['rv_buyer', 'rv_buyer2', 'rv_buyer3', 'rv_buyer4', 'rv_admin'] loop
    perform test.login_as(v_user, true);
    select jsonb_agg(jsonb_build_object('doc_type', d ->> 'doc_type', 'version', (d ->> 'version')::int))
      into v_items
    from jsonb_array_elements(public.get_current_legal_documents()) d;
    perform public.accept_legal_documents(v_items, 'reaccept');
  end loop;
  perform test.logout();
end
$t$;

-- คูปองโรงเรียนสำหรับการทดสอบ (เปิดแบบ all_shops)
do $t$
declare
  v_res json;
  v_code text;
  v_cfg record;
begin
  perform test.login_as('rv_admin', true);
  for v_cfg in
    select * from (values
      ('RVSCH', 1000::numeric, null::integer, 'มูลนิธิ RV'),
      ('RVQ1',  1000::numeric, 1,              null),
      ('RVBUD', 30::numeric,   null,           null)
    ) as t(code, budget, max_uses, sponsor)
  loop
    v_res := public.admin_create_coupon(jsonb_build_object(
      'funder', 'school', 'code', v_cfg.code, 'discount_type', 'amount', 'discount_value', 20,
      'budget_amount', v_cfg.budget, 'max_uses_total', v_cfg.max_uses,
      'sponsor_name', v_cfg.sponsor, 'expires_at', now() + interval '30 days'));
    perform public.admin_set_coupon_enabled((v_res->>'id')::uuid, true, 'all_shops', null);
  end loop;
  perform test.logout();
end
$t$;

-- ตัวช่วย: สร้างออเดอร์ 1 ชิ้น (rv_a) ให้ผู้ซื้อ คืน order_id / payment_id
create or replace function test.rv_order(p_buyer text, p_coupon text, p_delivery text default 'school')
returns jsonb
language plpgsql
as $$
declare
  v_res json;
  v_pid integer := (select id from public.products where name = 'rv_a');
begin
  perform test.login_as(p_buyer, true);
  v_res := public.create_order(jsonb_build_array(jsonb_build_object('product_id', v_pid, 'qty', 1)),
    null, null, p_delivery, p_coupon);
  perform test.logout();
  return jsonb_build_object('order_id', (v_res->'order'->>'id')::integer,
                            'payment_id', (v_res->'payment'->>'id')::integer);
end;
$$;

-- ---------------------------------------------------------------------------
-- TEST1: payment หมดอายุแล้วชำระภายหลัง -> คูปอง released กลับเป็น used และนับโควตา/งบใหม่
-- ---------------------------------------------------------------------------
do $t$
declare
  v jsonb;
  v_pay integer;
  v_amt numeric;
  v_red record;
  v_cid uuid := (select id from public.coupons where code = 'RVSCH');
  v_c record;
begin
  v := test.rv_order('rv_buyer', 'RVSCH');
  v_pay := (v->>'payment_id')::integer;
  select * into v_red from public.coupon_redemptions where payment_id = v_pay;
  if v_red.status <> 'reserved' then
    raise exception 'TEST1 FAILED: การจองต้องเป็น reserved (ได้ %)', v_red.status;
  end if;

  update public.payments set status = 'expired' where id = v_pay;
  select * into v_red from public.coupon_redemptions where payment_id = v_pay;
  select * into v_c from public.coupons where id = v_cid;
  if v_red.status <> 'released' or v_c.uses_count <> 0 or v_c.budget_used <> 0 then
    raise exception 'TEST1 FAILED: หมดอายุต้องคืนสิทธิ์ (status=%, uses=%, budget=%)', v_red.status, v_c.uses_count, v_c.budget_used;
  end if;

  select amount into v_amt from public.payments where id = v_pay;
  perform public.confirm_payment(v_pay, v_amt, 'REF-RV-T1', '{"test":true}'::jsonb);

  select * into v_red from public.coupon_redemptions where payment_id = v_pay;
  select * into v_c from public.coupons where id = v_cid;
  if v_red.status <> 'used' or v_red.overrun then
    raise exception 'TEST1 FAILED: ชำระภายหลังต้องกลับเป็น used ไม่ overrun (status=%, overrun=%)', v_red.status, v_red.overrun;
  end if;
  if v_c.uses_count <> 1 or v_c.budget_used <> v_red.amount then
    raise exception 'TEST1 FAILED: ต้องนับโควตา/งบกลับ (uses=%, budget=%, amount=%)', v_c.uses_count, v_c.budget_used, v_red.amount;
  end if;
  raise notice 'TEST1 PASSED: ชำระหลังหมดอายุ -> คูปอง released กลับเป็น used และนับโควตา/งบกลับ';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST2: ชำระภายหลังแต่โควตาเต็มแล้ว -> ไม่ล้มเหลว (clamp), overrun = true, มี audit
-- ---------------------------------------------------------------------------
do $t$
declare
  va jsonb;
  vb jsonb;
  v_amt numeric;
  v_red record;
  v_c record;
  v_cid uuid := (select id from public.coupons where code = 'RVQ1');
  v_n integer;
begin
  va := test.rv_order('rv_buyer2', 'RVQ1');
  update public.payments set status = 'expired' where id = (va->>'payment_id')::integer;
  vb := test.rv_order('rv_buyer3', 'RVQ1');  -- ใช้โควตาจนเต็ม (max_uses_total = 1)

  select count(*) into v_n from public.coupons where id = v_cid and uses_count = 1;
  if v_n <> 1 then
    raise exception 'TEST2 FAILED: ก่อนชำระต้องเต็มโควตา (1)';
  end if;

  select amount into v_amt from public.payments where id = (va->>'payment_id')::integer;
  perform public.confirm_payment((va->>'payment_id')::integer, v_amt, 'REF-RV-T2', '{"test":true}'::jsonb);

  select * into v_red from public.coupon_redemptions where payment_id = (va->>'payment_id')::integer;
  select * into v_c from public.coupons where id = v_cid;
  if v_red.status <> 'used' or not v_red.overrun then
    raise exception 'TEST2 FAILED: ต้อง used + overrun=true (status=%, overrun=%)', v_red.status, v_red.overrun;
  end if;
  if v_c.uses_count <> 1 then
    raise exception 'TEST2 FAILED: uses_count ต้องไม่เกิน max (ได้ %)', v_c.uses_count;
  end if;
  select count(*) into v_n from public.audit_log
   where action = 'coupon.revive_overrun' and entity_id = v_cid::text;
  if v_n < 1 then
    raise exception 'TEST2 FAILED: ต้องบันทึก audit coupon.revive_overrun';
  end if;
  raise notice 'TEST2 PASSED: ชำระหลังโควตาเต็มไม่ล้มเหลว (clamp) บันทึก overrun และ audit';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST3: งบโรงเรียนไม่พอ -> งบที่คืนถูก clamp ตามงบคงเหลือ (budget_used ไม่เกิน budget_amount)
-- ---------------------------------------------------------------------------
do $t$
declare
  va jsonb;
  vb jsonb;
  v_amt numeric;
  v_red record;
  v_c record;
  v_cid uuid := (select id from public.coupons where code = 'RVBUD');
begin
  va := test.rv_order('rv_buyer4', 'RVBUD');       -- budget_used 20
  update public.payments set status = 'expired' where id = (va->>'payment_id')::integer;  -- 0
  vb := test.rv_order('rv_buyer', 'RVBUD');        -- budget_used 20

  select amount into v_amt from public.payments where id = (va->>'payment_id')::integer;
  perform public.confirm_payment((va->>'payment_id')::integer, v_amt, 'REF-RV-T3', '{"test":true}'::jsonb);

  select * into v_red from public.coupon_redemptions where payment_id = (va->>'payment_id')::integer;
  select * into v_c from public.coupons where id = v_cid;
  if v_c.budget_used <> 30 or v_c.budget_used > v_c.budget_amount then
    raise exception 'TEST3 FAILED: งบต้องถูก clamp ที่ 30 (ได้ %)', v_c.budget_used;
  end if;
  if v_red.status <> 'used' or not v_red.overrun then
    raise exception 'TEST3 FAILED: งบไม่พอต้อง overrun (status=%, overrun=%)', v_red.status, v_red.overrun;
  end if;
  raise notice 'TEST3 PASSED: งบไม่พอตอนชำระภายหลัง -> clamp ตามงบคงเหลือ + overrun';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST4: ยกเลิกหลังผู้ซื้อได้รับของแล้ว (handed_over_at) -> INVALID_STATE; ไม่มีการ handover -> ยกเลิกได้
-- ---------------------------------------------------------------------------
do $t$
declare
  v_admin integer := (select id from public.users where username = 'rv_admin');
  va jsonb;
  vb jsonb;
  v_amt numeric;
  v_status text;
begin
  va := test.rv_order('rv_buyer3', null);
  select amount into v_amt from public.payments where id = (va->>'payment_id')::integer;
  perform public.confirm_payment((va->>'payment_id')::integer, v_amt, 'REF-RV-T4A', '{"test":true}'::jsonb);
  update public.orders set status = 'ready_for_pickup', handed_over_at = now()
   where id = (va->>'order_id')::integer;

  perform test.expect_fail(format('select public.cancel_order(%s, %s, %L, %L)',
    (va->>'order_id')::integer, v_admin, 'ทดสอบ', 'school'), 'P0001', 'INVALID_STATE');
  select status into v_status from public.orders where id = (va->>'order_id')::integer;
  if v_status <> 'ready_for_pickup' then
    raise exception 'TEST4 FAILED: ออเดอร์ที่ส่งมอบแล้วต้องไม่ถูกยกเลิก (status=%)', v_status;
  end if;

  vb := test.rv_order('rv_buyer2', null);
  select amount into v_amt from public.payments where id = (vb->>'payment_id')::integer;
  perform public.confirm_payment((vb->>'payment_id')::integer, v_amt, 'REF-RV-T4B', '{"test":true}'::jsonb);
  update public.orders set status = 'ready_for_pickup' where id = (vb->>'order_id')::integer;
  perform public.cancel_order((vb->>'order_id')::integer, v_admin, 'ทดสอบ ยังไม่ส่งมอบ', 'school');
  select status into v_status from public.orders where id = (vb->>'order_id')::integer;
  if v_status <> 'cancelled' then
    raise exception 'TEST4 FAILED: ออเดอร์ที่ยังไม่ส่งมอบต้องยกเลิกได้ (status=%)', v_status;
  end if;
  raise notice 'TEST4 PASSED: ยกเลิกหลังส่งมอบ -> INVALID_STATE; ก่อนส่งมอบยกเลิกได้';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST5: order_cancel_costs.amount (school) = ยอดที่คืนให้ผู้ซื้อ (total_amount) ไม่ใช่ยอดจ่ายร้าน
-- ---------------------------------------------------------------------------
do $t$
declare
  v_admin integer := (select id from public.users where username = 'rv_admin');
  v jsonb;
  v_amt numeric;
  v_oid integer;
  v_total numeric;
  v_payout numeric;
  v_cost numeric;
begin
  v := test.rv_order('rv_buyer4', 'RVSCH');
  v_oid := (v->>'order_id')::integer;
  select amount into v_amt from public.payments where id = (v->>'payment_id')::integer;
  perform public.confirm_payment((v->>'payment_id')::integer, v_amt, 'REF-RV-T5', '{"test":true}'::jsonb);
  update public.orders set status = 'ready_for_pickup' where id = v_oid;
  perform public.release_order_payment(v_oid);

  select total_amount into v_total from public.orders where id = v_oid;
  select amount into v_payout from public.payouts where order_id = v_oid and kind = 'seller_payout';
  if v_payout is null or v_payout <= v_total then
    raise exception 'TEST5 FAILED: ตั้งต้นผิด (payout=%, total=%)', v_payout, v_total;
  end if;

  perform public.cancel_order(v_oid, v_admin, 'ทดสอบต้นทุนโรงเรียน', 'school');
  select amount into v_cost from public.order_cancel_costs where order_id = v_oid;
  if v_cost is distinct from v_total or v_cost = v_payout then
    raise exception 'TEST5 FAILED: ต้นทุนโรงเรียนต้องเท่ากับยอดคืนผู้ซื้อ %, ได้ %', v_total, v_cost;
  end if;
  raise notice 'TEST5 PASSED: order_cancel_costs (school) = total_amount (% ไม่ใช่ payout %)', v_total, v_payout;
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST6: ยกเลิกรายการจ่ายร้านที่ยังไม่โอน -> cancelled; claim_payouts ข้าม; mark_paid ปฏิเสธ (ORDER_REFUNDED)
-- ---------------------------------------------------------------------------
do $t$
declare
  v_admin integer := (select id from public.users where username = 'rv_admin');
  v jsonb;
  v_amt numeric;
  v_oid integer;
  v_pid integer;
  v_status text;
  v_n integer;
  v_ok boolean := false;
begin
  v := test.rv_order('rv_buyer2', null);
  v_oid := (v->>'order_id')::integer;
  select amount into v_amt from public.payments where id = (v->>'payment_id')::integer;
  perform public.confirm_payment((v->>'payment_id')::integer, v_amt, 'REF-RV-T6', '{"test":true}'::jsonb);
  update public.orders set status = 'ready_for_pickup' where id = v_oid;
  perform public.release_order_payment(v_oid);

  select id, status into v_pid, v_status from public.payouts where order_id = v_oid and kind = 'seller_payout';
  if v_status <> 'pending' then
    raise exception 'TEST6 FAILED: ตั้งต้นต้องเป็น pending (ได้ %)', v_status;
  end if;

  perform public.cancel_order(v_oid, v_admin, 'ทดสอบยกเลิกก่อนโอน', 'school');
  select status into v_status from public.payouts where id = v_pid;
  if v_status <> 'cancelled' then
    raise exception 'TEST6 FAILED: รายการจ่ายร้านที่ยังไม่โอนต้องถูกยกเลิก (ได้ %)', v_status;
  end if;

  -- จำลองสถานะผิดพลาด (pending) ของรายการที่ออเดอร์ถูกคืนเงินแล้ว: claim ต้องข้าม
  update public.payouts set status = 'pending' where id = v_pid;
  begin
    select count(*) into v_n from public.claim_payouts(1000) where order_id = v_oid;
    v_ok := v_n = 0;
    raise exception using errcode = 'P0001', message = 'rv_rollback', detail = 'RV_ROLLBACK';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'rv_rollback' then raise; end if;
  end;
  if not v_ok then
    raise exception 'TEST6 FAILED: claim_payouts ต้องข้ามรายการของออเดอร์ที่ escrow refunded';
  end if;

  perform test.expect_fail(format('select public.admin_mark_payout_paid(%s, %s, %L)', v_pid, v_admin, 'REF'),
    'P0001', 'ORDER_REFUNDED');
  update public.payouts set status = 'cancelled' where id = v_pid;
  raise notice 'TEST6 PASSED: ยกเลิกรายการจ่ายที่ยังไม่โอน; claim ข้าม; mark_paid ปฏิเสธ ORDER_REFUNDED';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST7: shop_clawback กับรายการที่ยังไม่โอน -> ไม่สร้างหนี้ clawback; และคืนยอดที่ถูกหักจากออเดอร์อื่นกลับ
-- ---------------------------------------------------------------------------
do $t$
declare
  v_admin integer := (select id from public.users where username = 'rv_admin');
  v_seller integer := (select id from public.users where username = 'rv_seller');
  v_held integer;
  v jsonb;
  v_amt numeric;
  v_oid integer;
  v_pid integer;
  v_rem numeric;
  v_adjst text;
  v_app integer;
  v_status text;
  v_n integer;
begin
  -- ออเดอร์ held ที่ยกเลิกแล้ว (TEST4B) เป็นที่มาของยอดหักค้าง 30
  select id into v_held from public.orders
   where user_id = (select id from public.users where username = 'rv_buyer2') and status = 'cancelled'
     and escrow_status = 'refunded' order by id asc limit 1;
  insert into public.payout_adjustments (seller_user_id, order_id, amount, remaining, reason, created_by)
  values (v_seller, v_held, 30, 30, 'ทดสอบหักค้าง', v_admin);

  v := test.rv_order('rv_buyer3', null);
  v_oid := (v->>'order_id')::integer;
  select amount into v_amt from public.payments where id = (v->>'payment_id')::integer;
  perform public.confirm_payment((v->>'payment_id')::integer, v_amt, 'REF-RV-T7', '{"test":true}'::jsonb);
  update public.orders set status = 'ready_for_pickup' where id = v_oid;
  perform public.release_order_payment(v_oid);

  select id, status, amount into v_pid, v_status, v_amt from public.payouts where order_id = v_oid and kind = 'seller_payout';
  if v_amt <> 70 then
    raise exception 'TEST7 FAILED: payout ต้องถูกหัก 30 ค้างแล้วเหลือ 70 (ได้ %)', v_amt;
  end if;
  select remaining, status into v_rem, v_adjst from public.payout_adjustments where order_id = v_held;
  if v_rem <> 0 or v_adjst <> 'settled' then
    raise exception 'TEST7 FAILED: ยอดค้างต้องถูกหักแล้ว settled';
  end if;

  perform public.cancel_order(v_oid, v_admin, 'ทดสอบ clawback ก่อนโอน', 'shop_clawback');

  select status into v_status from public.payouts where id = v_pid;
  if v_status <> 'cancelled' then
    raise exception 'TEST7 FAILED: payout ที่ยังไม่โอนต้อง cancelled (ได้ %)', v_status;
  end if;
  select count(*) into v_n from public.payout_adjustments where order_id = v_oid;
  if v_n <> 0 then
    raise exception 'TEST7 FAILED: ร้านยังไม่ได้รับเงิน จึงไม่ควรมีหนี้ clawback';
  end if;
  select count(*) into v_n from public.order_cancel_costs where order_id = v_oid;
  if v_n <> 0 then
    raise exception 'TEST7 FAILED: ไม่ควรมีต้นทุน shop_clawback เมื่อยังไม่ได้โอน';
  end if;
  select remaining, status into v_rem, v_adjst from public.payout_adjustments where order_id = v_held;
  if v_rem <> 30 or v_adjst <> 'open' then
    raise exception 'TEST7 FAILED: ยอดหักที่เคยใช้กับรายการที่ยกเลิกต้องคืนกลับ (remaining=%, status=%)', v_rem, v_adjst;
  end if;
  select count(*) into v_app from public.payout_adjustment_applications where payout_id = v_pid;
  if v_app <> 0 then
    raise exception 'TEST7 FAILED: การหักของรายการที่ยกเลิกต้องถูกลบ';
  end if;
  raise notice 'TEST7 PASSED: shop_clawback ของรายการที่ยังไม่โอนไม่สร้างหนี้; คืนยอดหักค้างกลับ';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST8: preview_coupon ไม่คืน funder/sponsor_name, จำกัดอัตรา; list_my_coupons ไม่คืน funder/sponsor_name
-- ---------------------------------------------------------------------------
do $t$
declare
  v_admin integer := (select id from public.users where username = 'rv_admin');
  v_uid integer := (select id from public.users where username = 'rv_buyer2');
  v_items text := jsonb_build_array(jsonb_build_object('product_id',
    (select id from public.products where name = 'rv_a'), 'qty', 1))::text;
  v_res jsonb;
  v_list jsonb;
  v_sid integer := (select id from public.shops where shop_name = 'rv ร้าน');
  v_bucket text := 'coupon_preview:' || v_uid::text;
begin
  perform test.login_as('rv_admin', true);
  perform public.admin_create_coupon(jsonb_build_object('funder', 'shop', 'shop_id', v_sid,
    'code', 'RVMY', 'discount_type', 'amount', 'discount_value', 10,
    'owner_username', 'rv_buyer2', 'expires_at', now() + interval '30 days'));
  perform test.logout();

  perform test.login_as('rv_buyer2', true);
  v_res := public.preview_coupon('RVSCH', v_items::jsonb)::jsonb;
  if not (v_res->>'valid')::boolean then
    raise exception 'TEST8 FAILED: preview ต้องผ่าน: %', v_res;
  end if;
  if v_res ? 'funder' or v_res ? 'sponsor_name' then
    raise exception 'TEST8 FAILED: preview ต้องไม่มี funder/sponsor_name: %', v_res;
  end if;

  v_list := public.list_my_coupons()::jsonb;
  if jsonb_array_length(v_list) < 1 then
    raise exception 'TEST8 FAILED: ต้องเห็นคูปองส่วนตัว';
  end if;
  if v_list->0 ? 'funder' or v_list->0 ? 'sponsor_name' then
    raise exception 'TEST8 FAILED: list_my_coupons ต้องไม่มี funder/sponsor_name: %', v_list->0;
  end if;
  perform test.logout();

  -- จำลองว่าโควตาของผู้ใช้ในนาทีนี้เต็มแล้ว (20 ครั้ง/นาที)
  insert into private.rate_limits (bucket, window_start, count)
  values (v_bucket, to_timestamp(floor(extract(epoch from now()) / 60) * 60), 20)
  on conflict (bucket, window_start) do update set count = 20;

  perform test.login_as('rv_buyer2', true);
  perform test.expect_fail(format('select public.preview_coupon(%L, %L::jsonb)', 'RVSCH', v_items),
    'P0001', 'RATE_LIMITED');
  perform test.logout();

  delete from private.rate_limits where bucket = v_bucket;
  raise notice 'TEST8 PASSED: preview/list ไม่มี funder/sponsor_name; preview จำกัดอัตราต่อผู้ใช้';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST9: get_public_settings().fulfillment.school_auto_close_days มีค่า (ค่าเริ่มต้น 3)
-- ---------------------------------------------------------------------------
do $t$
declare
  v jsonb := public.get_public_settings()::jsonb;
begin
  if not (v->'fulfillment') ? 'school_auto_close_days' then
    raise exception 'TEST9 FAILED: fulfillment ต้องมี school_auto_close_days: %', v->'fulfillment';
  end if;
  raise notice 'TEST9 PASSED: get_public_settings.fulfillment.school_auto_close_days = %', v->'fulfillment'->>'school_auto_close_days';
end
$t$;

-- ทำความสะอาด
update public.system_settings set orders_paused = false, school_delivery_enabled = true where id = 1;

do $t$
begin
  raise notice 'smoke_45b: ครบทุกเคส (แก้รีวิว coupon/payout)';
end
$t$;
