-- ============================================================================
-- smoke_v3_08_orders_integration.sql — V3 BE-6 (M8 orders_integration)
-- Tests 27–29 of DESIGN-V3.md §F.3.
--
-- Runs after smoke_v3_00_fixtures.sql (users 1 admin, 2 buyer, 3 seller with
-- shop 3 + product 10, 4 staff; system_settings defaults). Orders are created
-- directly (raw insert + stock reservation through the same ledger GUCs that
-- create_order_v2 uses) so the test does not depend on checkout (M7b).
-- Each assertion runs under the real role/claims (set role authenticated).
-- ============================================================================

reset role;
select set_config('request.jwt.claims', '', false);

-- ----------------------------------------------------------------------------
-- Fixture helper (temporary, session-only): creates an order for product 10
-- (shop 3, price 50, qty 1) and reserves stock exactly like create_order_v2.
-- ----------------------------------------------------------------------------
create function pg_temp.t8_order(
  p_user_id integer,
  p_status text,
  p_fulfillment text,
  p_payment_due_at timestamptz default null,
  p_picked_up_at timestamptz default null,
  p_completed_at timestamptz default null
) returns integer
language plpgsql
as $$
declare
  v_order_id integer;
  v_item_id integer;
  v_price numeric(10,2) := 50;
  v_pickup_date date := null;
  v_code text := null;
  v_name text;
  v_image text;
begin
  if p_fulfillment = 'pickup' then
    v_pickup_date := app.bkk_today();
    v_code := app.gen_pickup_code(v_pickup_date);
  end if;

  select p.name, p.image_url into v_name, v_image from public.products p where p.id = 10;

  insert into public.orders (
    user_id, order_no, status, subtotal, discount_amount, total_amount,
    shipping_address, payment_method, payment_due_at, created_at, paid_at,
    fulfillment_method, pickup_date, pickup_code, ready_at, picked_up_at, completed_at
  ) values (
    p_user_id, 'T8' || lpad(nextval('public.order_no_seq')::text, 6, '0'), p_status, v_price, 0, v_price,
    case when p_fulfillment = 'pickup' then 'ประตู 7' else 'ที่อยู่ทดสอบ 1' end,
    'wallet', p_payment_due_at, now(),
    case when p_status = 'awaiting_payment' then null else now() end,
    p_fulfillment, v_pickup_date, v_code,
    case when p_status in ('ready_for_pickup', 'picked_up') then now() else null end,
    p_picked_up_at, p_completed_at
  ) returning id into v_order_id;

  insert into public.order_items (order_id, product_id, shop_id, qty, price, subtotal, product_name, image_url)
  values (v_order_id, 10, 3, 1, v_price, v_price, v_name, v_image)
  returning id into v_item_id;

  perform set_config('plk.stock_reason', 'order_reserve', true);
  perform set_config('plk.stock_order_id', v_order_id::text, true);
  perform set_config('plk.stock_order_item_id', v_item_id::text, true);
  update public.products set stock = stock - 1 where id = 10;
  perform set_config('plk.stock_reason', '', true);
  perform set_config('plk.stock_order_id', '', true);
  perform set_config('plk.stock_order_item_id', '', true);

  return v_order_id;
end;
$$;

-- ----------------------------------------------------------------------------
-- Setup (superuser): settings snapshot + orders used by TEST 27
-- ----------------------------------------------------------------------------
do $$
declare
  v_hours integer;
  v_location text;
  v_start text;
  v_deadline text;
  v_o integer;
begin
  select s.refund_window_hours, s.pickup_location_text,
         to_char(s.pickup_start_time, 'HH24:MI'), to_char(s.pickup_deadline_time, 'HH24:MI')
    into v_hours, v_location, v_start, v_deadline
  from public.system_settings s where s.id = 1;

  perform set_config('plk.t8_hours', v_hours::text, false);
  perform set_config('plk.t8_location', v_location, false);
  perform set_config('plk.t8_start', v_start, false);
  perform set_config('plk.t8_deadline', v_deadline, false);

  -- ready_for_pickup pickup order for buyer 2 (today's date, generated code)
  v_o := pg_temp.t8_order(2, 'ready_for_pickup', 'pickup');
  perform set_config('plk.t8_o_ready', v_o::text, false);
  perform set_config('plk.t8_code_ready', (select o.pickup_code from public.orders o where o.id = v_o), false);

  -- picked_up 1 hour ago (inside the window)
  v_o := pg_temp.t8_order(2, 'picked_up', 'pickup', null, now() - interval '1 hour', null);
  perform set_config('plk.t8_o_picked', v_o::text, false);
  perform set_config('plk.t8_picked_at', (select o.picked_up_at::text from public.orders o where o.id = v_o), false);

  -- shipping completed 1 hour ago (inside the window)
  v_o := pg_temp.t8_order(2, 'completed', 'shipping', null, null, now() - interval '1 hour');
  perform set_config('plk.t8_o_ship_ok', v_o::text, false);

  -- shipping completed well past the window
  v_o := pg_temp.t8_order(2, 'completed', 'shipping', null, null, now() - make_interval(hours => v_hours + 1));
  perform set_config('plk.t8_o_ship_old', v_o::text, false);
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 27a: get_order_detail as buyer — pickup keys, buyer sees pickup_code,
--           pickup object, can_request_refund for ready_for_pickup
-- ----------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaaa-2222-2222-2222-222222222222"}', false);
set role authenticated;

do $$
declare
  v_detail jsonb;
  v_id integer := current_setting('plk.t8_o_ready')::integer;
begin
  v_detail := public.get_order_detail(v_id);

  if not (v_detail->'order' ?& array['fulfillment_method','pickup_date','pickup_code','ready_at','arrived_at',
      'picked_up_at','unclaimed_at','postponed_count','coupon_discount_amount','refund_deadline_at']) then
    raise exception 'TEST27a FAILED: order keys missing: %', v_detail->'order';
  end if;
  if v_detail->'order'->>'fulfillment_method' <> 'pickup' then
    raise exception 'TEST27a FAILED: fulfillment_method = %', v_detail->'order'->>'fulfillment_method';
  end if;
  if v_detail->'order'->>'pickup_code' is distinct from current_setting('plk.t8_code_ready') then
    raise exception 'TEST27a FAILED: buyer pickup_code = % (expected %)',
      v_detail->'order'->>'pickup_code', current_setting('plk.t8_code_ready');
  end if;
  if jsonb_typeof(v_detail->'pickup') is distinct from 'object' then
    raise exception 'TEST27a FAILED: pickup object missing for pickup order: %', v_detail->'pickup';
  end if;
  if v_detail->'pickup'->>'location' is distinct from current_setting('plk.t8_location')
     or v_detail->'pickup'->>'start_time' is distinct from current_setting('plk.t8_start')
     or v_detail->'pickup'->>'deadline_time' is distinct from current_setting('plk.t8_deadline') then
    raise exception 'TEST27a FAILED: pickup location/time wrong: %', v_detail->'pickup';
  end if;
  if (v_detail->'pickup'->>'can_mark_arrived')::boolean is not true then
    raise exception 'TEST27a FAILED: can_mark_arrived should be true for buyer today';
  end if;
  if (v_detail->>'can_request_refund')::boolean is not true then
    raise exception 'TEST27a FAILED: can_request_refund should be true for ready_for_pickup';
  end if;

  raise notice 'TEST27a PASSED: buyer sees pickup_code, pickup object and can_request_refund for ready_for_pickup';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 27b: seller (shop 3) never sees pickup_code; cannot request refund
-- ----------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"33333333-3333-3333-3333-333333333333","session_id":"aaaaaaaa-3333-3333-3333-333333333333"}', false);
set role authenticated;

do $$
declare
  v_detail jsonb;
  v_id integer := current_setting('plk.t8_o_ready')::integer;
begin
  v_detail := public.get_order_detail(v_id);

  if (v_detail->'order'->>'pickup_code') is not null then
    raise exception 'TEST27b FAILED: seller must not see pickup_code';
  end if;
  if (v_detail->>'can_request_refund')::boolean is not false then
    raise exception 'TEST27b FAILED: seller must not get can_request_refund = true';
  end if;
  if jsonb_typeof(v_detail->'pickup') is distinct from 'object' then
    raise exception 'TEST27b FAILED: seller should still get the pickup object';
  end if;
  if (v_detail->'pickup'->>'can_mark_arrived')::boolean is not false then
    raise exception 'TEST27b FAILED: only the buyer can mark arrived';
  end if;

  raise notice 'TEST27b PASSED: seller gets no pickup_code and no refund flag';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 27c: admin sees pickup_code
-- ----------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"11111111-1111-1111-1111-111111111111","session_id":"aaaaaaaa-1111-1111-1111-111111111111"}', false);
set role authenticated;

do $$
declare
  v_detail jsonb;
  v_id integer := current_setting('plk.t8_o_ready')::integer;
begin
  v_detail := public.get_order_detail(v_id);
  if v_detail->'order'->>'pickup_code' is distinct from current_setting('plk.t8_code_ready') then
    raise exception 'TEST27c FAILED: admin pickup_code = %', v_detail->'order'->>'pickup_code';
  end if;

  raise notice 'TEST27c PASSED: admin sees pickup_code';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 27d: picked_up inside window -> refund_deadline_at = picked_up_at +
--           refund_window_hours and can_request_refund = true (buyer)
-- ----------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaaa-2222-2222-2222-222222222222"}', false);
set role authenticated;

do $$
declare
  v_detail jsonb;
  v_id integer := current_setting('plk.t8_o_picked')::integer;
  v_expected timestamptz;
begin
  v_detail := public.get_order_detail(v_id);
  v_expected := current_setting('plk.t8_picked_at')::timestamptz
    + make_interval(hours => current_setting('plk.t8_hours')::integer);

  if (v_detail->'order'->>'refund_deadline_at')::timestamptz is distinct from v_expected then
    raise exception 'TEST27d FAILED: refund_deadline_at = % (expected %)',
      v_detail->'order'->>'refund_deadline_at', v_expected;
  end if;
  if (v_detail->>'can_request_refund')::boolean is not true then
    raise exception 'TEST27d FAILED: picked_up inside window should be refundable';
  end if;

  raise notice 'TEST27d PASSED: picked_up inside window is refundable, deadline = picked_up_at + refund_window_hours';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 27e: picked_up beyond the window -> can_request_refund false and
--           request_refund raises INVALID_STATE with the Thai detail
-- ----------------------------------------------------------------------------
reset role;
update public.orders
   set picked_up_at = now() - make_interval(hours => current_setting('plk.t8_hours')::integer + 1)
 where id = current_setting('plk.t8_o_picked')::integer;

reset role;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaaa-2222-2222-2222-222222222222"}', false);
set role authenticated;

do $$
declare
  v_id integer := current_setting('plk.t8_o_picked')::integer;
  v_detail jsonb;
  v_msg text := 'NO_ERROR';
  v_err_detail text := '';
begin
  v_detail := public.get_order_detail(v_id);
  if (v_detail->>'can_request_refund')::boolean is not false then
    raise exception 'TEST27e FAILED: can_request_refund should be false past the window';
  end if;

  begin
    perform public.request_refund(v_id, 'ทดสอบเกินเวลาเคลม', null, '{}');
  exception when others then
    get stacked diagnostics v_err_detail = pg_exception_detail;
    v_msg := sqlerrm;
  end;

  if v_msg is distinct from 'INVALID_STATE' or v_err_detail not like '%เกินเวลาขอเคลมที่กำหนด%' then
    raise exception 'TEST27e FAILED: request_refund returned % / %', v_msg, v_err_detail;
  end if;

  raise notice 'TEST27e PASSED: picked_up past window -> not refundable, request_refund INVALID_STATE';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 27f: refund_window_hours = 48 makes the same order refundable again
--           (setting restored afterwards)
-- ----------------------------------------------------------------------------
reset role;
update public.system_settings set refund_window_hours = 48 where id = 1;

reset role;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaaa-2222-2222-2222-222222222222"}', false);
set role authenticated;

do $$
declare
  v_detail jsonb;
begin
  v_detail := public.get_order_detail(current_setting('plk.t8_o_picked')::integer);
  if (v_detail->>'can_request_refund')::boolean is not true then
    raise exception 'TEST27f FAILED: refund_window_hours=48 should reopen the claim window';
  end if;

  raise notice 'TEST27f PASSED: refund_window_hours=48 reopens a 25-hour-old pickup';
end;
$$;

reset role;
update public.system_settings set refund_window_hours = current_setting('plk.t8_hours')::integer where id = 1;

-- ----------------------------------------------------------------------------
-- TEST 27g: shipping completed — inside window true, beyond window false;
--           pickup object is null for shipping orders
-- ----------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaaa-2222-2222-2222-222222222222"}', false);
set role authenticated;

do $$
declare
  v_ok jsonb;
  v_old jsonb;
begin
  v_ok := public.get_order_detail(current_setting('plk.t8_o_ship_ok')::integer);
  v_old := public.get_order_detail(current_setting('plk.t8_o_ship_old')::integer);

  if (v_ok->>'can_request_refund')::boolean is not true then
    raise exception 'TEST27g FAILED: shipping completed 1 h ago should be refundable';
  end if;
  if (v_old->>'can_request_refund')::boolean is not false then
    raise exception 'TEST27g FAILED: shipping completed beyond window should not be refundable';
  end if;
  if v_ok->'pickup' is distinct from 'null'::jsonb or v_old->'pickup' is distinct from 'null'::jsonb then
    raise exception 'TEST27g FAILED: pickup must be null for shipping orders';
  end if;
  if v_ok->'order'->>'fulfillment_method' <> 'shipping' then
    raise exception 'TEST27g FAILED: fulfillment_method should be shipping';
  end if;

  raise notice 'TEST27g PASSED: shipping refund window uses completed_at; pickup is null for shipping';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 28a: cancel_my_order releases the coupon of an unpaid order
-- ----------------------------------------------------------------------------
reset role;

do $$
declare
  v_order integer;
  v_coupon uuid;
begin
  v_order := pg_temp.t8_order(2, 'awaiting_payment', 'pickup', now() + interval '1 hour');
  insert into public.coupons (code, owner_user_id, amount, expires_at, used_order_id, used_at)
  values ('CP-T8KQRX27', 2, 20, now() + interval '30 days', v_order, now())
  returning id into v_coupon;
  update public.orders set coupon_id = v_coupon, coupon_discount_amount = 20 where id = v_order;

  perform set_config('plk.t8_o_cancel', v_order::text, false);
  perform set_config('plk.t8_c_cancel', v_coupon::text, false);
end;
$$;

reset role;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaaa-2222-2222-2222-222222222222"}', false);
set role authenticated;

do $$
begin
  perform public.cancel_my_order(current_setting('plk.t8_o_cancel')::integer, 'ทดสอบยกเลิก');
end;
$$;

reset role;

do $$
declare
  v_status text;
  v_used timestamptz;
  v_used_order integer;
begin
  select status into v_status from public.orders where id = current_setting('plk.t8_o_cancel')::integer;
  select used_order_id, used_at into v_used_order, v_used from public.coupons where id = current_setting('plk.t8_c_cancel')::uuid;

  if v_status <> 'cancelled' then
    raise exception 'TEST28a FAILED: order status = %', v_status;
  end if;
  if v_used_order is not null or v_used is not null then
    raise exception 'TEST28a FAILED: coupon still bound to order % after cancel', v_used_order;
  end if;

  raise notice 'TEST28a PASSED: cancel_my_order cancels the unpaid order and frees its coupon';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 28b: admin_cancel_order on an unpaid order frees the coupon
-- ----------------------------------------------------------------------------
do $$
declare
  v_order integer;
  v_coupon uuid;
begin
  v_order := pg_temp.t8_order(2, 'awaiting_payment', 'shipping', now() + interval '1 hour');
  insert into public.coupons (code, owner_user_id, amount, expires_at, used_order_id, used_at)
  values ('CP-T8AB2345', 2, 20, now() + interval '30 days', v_order, now())
  returning id into v_coupon;
  update public.orders set coupon_id = v_coupon, coupon_discount_amount = 20 where id = v_order;

  perform set_config('plk.t8_o_admin_aw', v_order::text, false);
  perform set_config('plk.t8_c_admin_aw', v_coupon::text, false);
end;
$$;

reset role;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"11111111-1111-1111-1111-111111111111","session_id":"aaaaaaaa-1111-1111-1111-111111111111"}', false);
set role authenticated;

do $$
declare
  v_result jsonb;
begin
  v_result := public.admin_cancel_order(current_setting('plk.t8_o_admin_aw')::integer, 'ทดสอบ admin ยกเลิก', true);
  if v_result->>'status' <> 'cancelled' then
    raise exception 'TEST28b FAILED: admin_cancel_order status = %', v_result->>'status';
  end if;
end;
$$;

reset role;

do $$
declare
  v_used_order integer;
begin
  select used_order_id into v_used_order from public.coupons where id = current_setting('plk.t8_c_admin_aw')::uuid;
  if v_used_order is not null then
    raise exception 'TEST28b FAILED: coupon still bound to order % after admin cancel', v_used_order;
  end if;

  raise notice 'TEST28b PASSED: admin_cancel_order on unpaid order frees the coupon';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 28c: svc_expire_stale_orders releases the coupon of an expired order
--           (cron path, service role)
-- ----------------------------------------------------------------------------
do $$
declare
  v_order integer;
  v_coupon uuid;
begin
  v_order := pg_temp.t8_order(2, 'awaiting_payment', 'pickup', now() - interval '2 hours');
  insert into public.coupons (code, owner_user_id, amount, expires_at, used_order_id, used_at)
  values ('CP-T8ZZ2345', 2, 20, now() + interval '30 days', v_order, now())
  returning id into v_coupon;
  update public.orders set coupon_id = v_coupon, coupon_discount_amount = 20 where id = v_order;

  perform set_config('plk.t8_o_expire', v_order::text, false);
  perform set_config('plk.t8_c_expire', v_coupon::text, false);
end;
$$;

do $$
declare
  v_result jsonb;
  v_status text;
  v_used_order integer;
begin
  v_result := public.svc_expire_stale_orders();

  if (v_result->>'orders_cancelled')::integer < 1 then
    raise exception 'TEST28c FAILED: svc_expire_stale_orders cancelled nothing: %', v_result;
  end if;

  select status into v_status from public.orders where id = current_setting('plk.t8_o_expire')::integer;
  select used_order_id into v_used_order from public.coupons where id = current_setting('plk.t8_c_expire')::uuid;

  if v_status <> 'cancelled' then
    raise exception 'TEST28c FAILED: expired order status = %', v_status;
  end if;
  if v_used_order is not null then
    raise exception 'TEST28c FAILED: coupon still bound to expired order %', v_used_order;
  end if;

  raise notice 'TEST28c PASSED: svc_expire_stale_orders cancels expired unpaid order and frees its coupon';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 28d: svc_expire_stale_orders still resets a payment stuck in 'verifying'
--           (security-hardening behaviour kept in the replacement)
-- ----------------------------------------------------------------------------
do $$
declare
  v_order integer;
  v_payment uuid;
begin
  v_order := pg_temp.t8_order(2, 'awaiting_payment', 'shipping', now() + interval '1 hour');
  insert into public.payments (purpose, order_id, user_id, amount, qr_payload, expires_at, status, updated_at)
  values ('order', v_order, 2, 50, 'T8-VERIFYING', now() + interval '1 hour', 'verifying', now() - interval '10 minutes')
  returning id into v_payment;

  perform set_config('plk.t8_pay_verifying', v_payment::text, false);
end;
$$;

do $$
declare
  v_result jsonb;
  v_status text;
begin
  v_result := public.svc_expire_stale_orders();

  if (v_result->>'verifying_reset')::integer < 1 then
    raise exception 'TEST28d FAILED: verifying_reset = % (expected >= 1)', v_result->>'verifying_reset';
  end if;

  select status into v_status from public.payments where id = current_setting('plk.t8_pay_verifying')::uuid;
  if v_status <> 'pending' then
    raise exception 'TEST28d FAILED: stuck verifying payment status = % (expected pending)', v_status;
  end if;

  raise notice 'TEST28d PASSED: svc_expire_stale_orders resets stale verifying payment to pending';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 28e: admin_cancel_order on ready_for_pickup -> refunded + restock
-- ----------------------------------------------------------------------------
do $$
declare
  v_order integer;
begin
  v_order := pg_temp.t8_order(2, 'ready_for_pickup', 'pickup');
  perform set_config('plk.t8_o_rdy_cancel', v_order::text, false);
  perform set_config('plk.t8_stock_before_rdy', (select p.stock::text from public.products p where p.id = 10), false);
end;
$$;

reset role;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"11111111-1111-1111-1111-111111111111","session_id":"aaaaaaaa-1111-1111-1111-111111111111"}', false);
set role authenticated;

do $$
declare
  v_result jsonb;
begin
  v_result := public.admin_cancel_order(current_setting('plk.t8_o_rdy_cancel')::integer, 'ทดสอบ admin ยกเลิกหลังพร้อมรับ', true);
  if v_result->>'status' <> 'refunded' then
    raise exception 'TEST28e FAILED: admin_cancel_order(ready_for_pickup) status = %', v_result->>'status';
  end if;
end;
$$;

reset role;

do $$
declare
  v_stock_after integer;
begin
  select p.stock into v_stock_after from public.products p where p.id = 10;
  if v_stock_after <> current_setting('plk.t8_stock_before_rdy')::integer + 1 then
    raise exception 'TEST28e FAILED: restock % -> % (expected +1)',
      current_setting('plk.t8_stock_before_rdy'), v_stock_after;
  end if;

  raise notice 'TEST28e PASSED: admin_cancel_order on ready_for_pickup -> refunded and restocked';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 28f: admin_cancel_order on picked_up -> INVALID_STATE
-- ----------------------------------------------------------------------------
do $$
declare
  v_order integer;
begin
  v_order := pg_temp.t8_order(2, 'picked_up', 'pickup', null, now() - interval '1 hour', null);
  perform set_config('plk.t8_o_picked_admin', v_order::text, false);
end;
$$;

reset role;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"11111111-1111-1111-1111-111111111111","session_id":"aaaaaaaa-1111-1111-1111-111111111111"}', false);
set role authenticated;

do $$
declare
  v_msg text := 'NO_ERROR';
  v_err_detail text := '';
begin
  begin
    perform public.admin_cancel_order(current_setting('plk.t8_o_picked_admin')::integer, 'ทดสอบ picked_up', true);
  exception when others then
    v_msg := sqlerrm;
    get stacked diagnostics v_err_detail = pg_exception_detail;
  end;

  if v_msg is distinct from 'INVALID_STATE' then
    raise exception 'TEST28f FAILED: admin_cancel_order(picked_up) returned % / %', v_msg, v_err_detail;
  end if;

  raise notice 'TEST28f PASSED: admin_cancel_order on picked_up -> INVALID_STATE';
end;
$$;

reset role;

-- ----------------------------------------------------------------------------
-- TEST 29a: upsert_shipment on a pickup order -> WRONG_FULFILLMENT (seller and admin)
-- ----------------------------------------------------------------------------
do $$
declare
  v_order integer;
begin
  v_order := pg_temp.t8_order(2, 'paid', 'pickup');
  perform set_config('plk.t8_o_ship_pickup', v_order::text, false);
end;
$$;

reset role;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"33333333-3333-3333-3333-333333333333","session_id":"aaaaaaaa-3333-3333-3333-333333333333"}', false);
set role authenticated;

do $$
declare
  v_msg text := 'NO_ERROR';
  v_err_detail text := '';
begin
  begin
    perform public.upsert_shipment(current_setting('plk.t8_o_ship_pickup')::integer, 'kerry', 'PKT290001');
  exception when others then
    v_msg := sqlerrm;
    get stacked diagnostics v_err_detail = pg_exception_detail;
  end;

  if v_msg is distinct from 'WRONG_FULFILLMENT' then
    raise exception 'TEST29a FAILED: seller upsert_shipment(pickup) returned % / %', v_msg, v_err_detail;
  end if;

  raise notice 'TEST29a PASSED: upsert_shipment on pickup order -> WRONG_FULFILLMENT for seller';
end;
$$;

reset role;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"11111111-1111-1111-1111-111111111111","session_id":"aaaaaaaa-1111-1111-1111-111111111111"}', false);
set role authenticated;

do $$
declare
  v_msg text := 'NO_ERROR';
begin
  begin
    perform public.upsert_shipment(current_setting('plk.t8_o_ship_pickup')::integer, 'kerry', 'PKT290002', null);
  exception when others then
    v_msg := sqlerrm;
  end;

  if v_msg is distinct from 'WRONG_FULFILLMENT' then
    raise exception 'TEST29a FAILED: admin upsert_shipment(pickup) returned %', v_msg;
  end if;

  raise notice 'TEST29c PASSED: upsert_shipment on pickup order -> WRONG_FULFILLMENT for admin';
end;
$$;

reset role;

-- ----------------------------------------------------------------------------
-- TEST 29b: upsert_shipment on a shipping order still works (V2 TEST 10 path)
-- ----------------------------------------------------------------------------
update public.carriers set is_enabled = true where code = 'kerry';

do $$
declare
  v_order integer;
begin
  v_order := pg_temp.t8_order(2, 'paid', 'shipping');
  perform set_config('plk.t8_o_ship_ok_parcel', v_order::text, false);
end;
$$;

reset role;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"33333333-3333-3333-3333-333333333333","session_id":"aaaaaaaa-3333-3333-3333-333333333333"}', false);
set role authenticated;

do $$
declare
  v_result jsonb;
begin
  v_result := public.upsert_shipment(current_setting('plk.t8_o_ship_ok_parcel')::integer, 'kerry', 'PKT290003');
  if v_result->>'order_status' <> 'shipped' then
    raise exception 'TEST29b FAILED: shipping order status after upsert_shipment = %', v_result->>'order_status';
  end if;
  if v_result->>'shipment_id' is null then
    raise exception 'TEST29b FAILED: shipment_id missing';
  end if;

  raise notice 'TEST29b PASSED: upsert_shipment on shipping order works and moves order to shipped';
end;
$$;

reset role;

-- ----------------------------------------------------------------------------
-- TEST 28g (C8): admin_cancel_order on a free order (paid fully by coupon)
--   -> restock, status cancelled, replacement coupon worth coupon_discount_amount,
--      notifications, and NO refund_requests row. Buyer cancel_my_order stays INVALID_STATE.
-- ----------------------------------------------------------------------------
reset role;
insert into public.coupons (code, owner_user_id, amount, expires_at)
values ('CP-C8CNLK23', 2, 60, now() + interval '30 days');

reset role;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaaa-2222-2222-2222-222222222222"}', false);
set role authenticated;

do $$
declare
  v_res jsonb;
  v_order integer;
  v_err text;
begin
  perform set_config('plk.t8_stock_before_free', (select p.stock::text from public.products p where p.id = 10), false);
  v_res := public.create_order_v2(jsonb_build_array(jsonb_build_object('product_id', 10, 'qty', 1)),
    null, 'wallet', gen_random_uuid(), 'CP-C8CNLK23', null);
  v_order := (v_res->'order'->>'id')::integer;
  if v_res->'order'->>'payment_method' <> 'free' then
    raise exception 'TEST28g FAILED: setup order is not free (%)', v_res->'order'->>'payment_method';
  end if;
  perform set_config('plk.t8_o_free_cancel', v_order::text, false);

  -- buyer cannot cancel a paid order (existing rule, unchanged)
  begin
    perform public.cancel_my_order(v_order, 'ทดสอบผู้ซื้อยกเลิกออเดอร์ฟรี');
  exception when others then
    v_err := sqlerrm;
  end;
  if v_err is distinct from 'INVALID_STATE' then
    raise exception 'TEST28g FAILED: buyer cancel of paid free order gave % (expected INVALID_STATE)', coalesce(v_err, 'no error');
  end if;
end;
$$;

reset role;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"11111111-1111-1111-1111-111111111111","session_id":"aaaaaaaa-1111-1111-1111-111111111111"}', false);
set role authenticated;

do $$
declare
  v_res jsonb;
begin
  v_res := public.admin_cancel_order(current_setting('plk.t8_o_free_cancel')::integer, 'ทดสอบยกเลิกออเดอร์ฟรี', true);
  if v_res->>'status' <> 'cancelled' then
    raise exception 'TEST28g FAILED: admin_cancel_order(free) status = %', v_res->>'status';
  end if;
  if v_res->'coupon' is null or jsonb_typeof(v_res->'coupon') <> 'object' then
    raise exception 'TEST28g FAILED: replacement coupon missing from response: %', v_res;
  end if;
  perform set_config('plk.t8_c_free_repl', v_res->'coupon'->>'id', false);
end;
$$;

reset role;

do $$
declare
  v_order integer := current_setting('plk.t8_o_free_cancel')::integer;
  v_coupon record;
  v_stock integer;
  v_ledger integer;
  v_refunds integer;
  v_outbox integer;
  v_refunded numeric;
begin
  -- restocked exactly once
  select p.stock into v_stock from public.products p where p.id = 10;
  if v_stock <> current_setting('plk.t8_stock_before_free')::integer then
    raise exception 'TEST28g FAILED: stock after free cancel = % (expected %)', v_stock, current_setting('plk.t8_stock_before_free');
  end if;
  select count(*) into v_ledger from public.stock_movements
    where order_id = v_order and reason = 'refund_restock' and product_id = 10;
  if v_ledger < 1 then
    raise exception 'TEST28g FAILED: no refund_restock ledger row for free order %', v_order;
  end if;
  if (select stock from public.products where id = 10)
     <> (select coalesce(sum(change_qty), 0) from public.stock_movements where product_id = 10) then
    raise exception 'TEST28g FAILED: stock ledger invariant broken for product 10';
  end if;

  -- replacement coupon: buyer-owned, full coupon value, valid ~30 days, unused, system-issued by admin
  select * into v_coupon from public.coupons where id = current_setting('plk.t8_c_free_repl')::uuid;
  if v_coupon.owner_user_id <> 2 or v_coupon.amount <> 60 or v_coupon.used_order_id is not null
     or v_coupon.voided_at is not null or v_coupon.expires_at < now() + interval '29 days' then
    raise exception 'TEST28g FAILED: replacement coupon owner=% amount=% used=% expires=%',
      v_coupon.owner_user_id, v_coupon.amount, v_coupon.used_order_id, v_coupon.expires_at;
  end if;

  -- no refund request, no money moved to the order
  select count(*) into v_refunds from public.refund_requests where order_id = v_order;
  if v_refunds <> 0 then
    raise exception 'TEST28g FAILED: free-order cancel created % refund_requests row(s)', v_refunds;
  end if;
  select refunded_amount into v_refunded from public.orders where id = v_order;
  if v_refunded <> 0 then
    raise exception 'TEST28g FAILED: refunded_amount = % (expected 0)', v_refunded;
  end if;

  -- notifications: coupon_issued (dedupe coupon:<id>) and order cancelled (dedupe cancel:<order>)
  select count(*) into v_outbox from public.notification_outbox
    where user_id = 2 and kind = 'coupon_issued' and dedupe_key = 'coupon:' || v_coupon.id::text;
  if v_outbox <> 1 then
    raise exception 'TEST28g FAILED: coupon_issued outbox rows = % (expected 1)', v_outbox;
  end if;
  select count(*) into v_outbox from public.notification_outbox
    where user_id = 2 and kind = 'refund_decided' and dedupe_key = 'cancel:' || v_order::text;
  if v_outbox <> 1 then
    raise exception 'TEST28g FAILED: cancel outbox rows = % (expected 1)', v_outbox;
  end if;

  raise notice 'TEST28g PASSED: free order admin cancel -> restocked (%->%), cancelled, replacement coupon % (%), no refund_requests row, buyer cancel INVALID_STATE',
    current_setting('plk.t8_stock_before_free'), v_stock, v_coupon.code, v_coupon.amount;
end;
$$;
