-- ============================================================================
-- Migration: 20261018000200_pickup_core.sql  (BE-1 · รับที่โรงเรียน ส่วน A — ฟังก์ชัน)
-- วันที่: 2026-10-18
-- ที่มา: V3 20261013000700_pickup_core.sql (+ C3/C4 จาก V3-REVIEW-FIXES) ปรับเป็นสถานะของ escrow
-- เอกสาร: docs/PORT-V3-PLAN.md §3.2, §8
--
-- ผูกกับ escrow:
--   * ชื่อวิธีรับ = orders.delivery_method = 'school' (ไม่ใช่ fulfillment_method)
--   * ผู้ซื้อกด "ฉันถึงแล้ว" -> orders.buyer_arrived_at (arrived_at เดิมคือเวลาเจ้าหน้าที่รับของ คงไว้)
--   * รหัส 4 หลักอยู่ในตาราง public.pickup_codes (ดูเหตุผลใน …000100)
--   * confirm_payment (service_role) กำหนดวัน/รหัสให้ออเดอร์ school หลังชำระสำเร็จ (ทางปกติและทางกู้คืน)
--
-- ฟังก์ชันภายใน (app.*, ไม่ลงทะเบียน): next_open_day_after, next_open_day_on_or_after,
--   pickup_day_with_capacity, next_pickup_slot, gen_pickup_code, assign_pickup_slot, pickup_reschedule_next
-- RPC ของ client (ลงทะเบียน registry ท้ายไฟล์):
--   preview_pickup_date(), mark_order_arrived(int), get_order_pickup(int),
--   admin_set_pickup_date(int,date,text), admin_list_unscheduled_pickups(),
--   list_closed_dates(date,date) [anon], admin_set_closed_date(date,text),
--   admin_remove_closed_date(date), get_public_settings() [anon]
--
-- Idempotent: ทุกฟังก์ชันใช้ create or replace; สิทธิ์ตั้งซ้ำได้
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. helper วันทำการ/โควตา (internal)
-- ----------------------------------------------------------------------------
create or replace function app.next_open_day_after(p_date date)
returns date
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_day date := p_date;
  v_steps integer := 0;
begin
  if p_date is null then
    return null;
  end if;
  loop
    exit when v_steps >= 400;
    v_day := v_day + 1;
    if app.is_open_day(v_day) then
      return v_day;
    end if;
    v_steps := v_steps + 1;
  end loop;
  return null;
end;
$$;
comment on function app.next_open_day_after(date) is 'วันทำการถัดไปหลัง p_date (internal, ไม่เกิน 400 วัน)';

create or replace function app.next_open_day_on_or_after(p_date date)
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select case when app.is_open_day(p_date) then p_date else app.next_open_day_after(p_date) end;
$$;
comment on function app.next_open_day_on_or_after(date) is 'วันทำการแรกที่ >= p_date (internal)';

-- วันทำการแรกที่ >= p_first ที่ยังมีโควตาเหลือ (นับออเดอร์ school ที่ยังไม่ยกเลิก)
create or replace function app.pickup_day_with_capacity(p_first date, p_ignore_cap boolean default false)
returns date
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_cap integer;
  v_cand date;
  v_count integer;
  v_steps integer := 0;
begin
  if p_first is null then
    return null;
  end if;

  select s.daily_order_cap into v_cap from public.system_settings s where s.id = 1;

  v_cand := app.next_open_day_on_or_after(p_first);
  while v_cand is not null loop
    if coalesce(p_ignore_cap, false) or v_cap is null then
      return v_cand;
    end if;

    select count(*) into v_count
      from public.orders o
      where o.delivery_method = 'school'
        and o.pickup_date = v_cand
        and o.status in ('paid', 'preparing', 'to_school', 'ready_for_pickup', 'unclaimed', 'completed');

    if v_count < v_cap then
      return v_cand;
    end if;

    v_steps := v_steps + 1;
    exit when v_steps >= 366;
    v_cand := app.next_open_day_after(v_cand);
  end loop;

  return null;
end;
$$;
comment on function app.pickup_day_with_capacity(date, boolean) is 'วันทำการแรกที่ >= p_first ที่มีโควตาว่าง (internal, อ่านอย่างเดียว)';

-- รอบรับที่ออเดอร์ซึ่งชำระเงิน ณ p_at จะได้รับ (กฎ cut-off + วันหยุด + โควตา)
create or replace function app.next_pickup_slot(p_at timestamptz, p_ignore_cap boolean default false)
returns date
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_cutoff time;
  v_day date;
  v_first date;
begin
  if p_at is null then
    return null;
  end if;

  select s.order_cutoff_time into v_cutoff from public.system_settings s where s.id = 1;

  v_day := (p_at at time zone 'Asia/Bangkok')::date;
  v_first := app.next_open_day_after(v_day);

  -- วันทำการและหลังตัดรอบ ⇒ ข้ามไปอีกหนึ่งวันทำการ
  if app.is_open_day(v_day)
     and (p_at at time zone 'Asia/Bangkok')::time >= v_cutoff then
    v_first := app.next_open_day_after(v_first);
  end if;

  return app.pickup_day_with_capacity(v_first, p_ignore_cap);
end;
$$;
comment on function app.next_pickup_slot(timestamptz, boolean) is 'วันรับสินค้าถัดไปตามกฎ cut-off และโควตา (internal, อ่านอย่างเดียว)';

-- รหัส 4 หลักที่ไม่ซ้ำในวัน p_date (สุ่มจาก gen_random_uuid; ไล่ 0000-9999 ถ้าสุ่มไม่เจอ)
create or replace function app.gen_pickup_code(p_date date)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code text;
  v_i integer;
  v_bytes bytea;
  v_rand bigint;
begin
  for v_i in 1..200 loop
    loop
      v_bytes := decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
      v_rand := get_byte(v_bytes, 0)::bigint * 16777216
              + get_byte(v_bytes, 1)::bigint * 65536
              + get_byte(v_bytes, 2)::bigint * 256
              + get_byte(v_bytes, 3)::bigint;
      exit when v_rand < 4294960000;
    end loop;
    v_code := lpad((v_rand % 10000)::text, 4, '0');
    if not exists (select 1 from public.pickup_codes pc where pc.pickup_date = p_date and pc.code = v_code) then
      return v_code;
    end if;
  end loop;

  for v_i in 0..9999 loop
    v_code := lpad(v_i::text, 4, '0');
    if not exists (select 1 from public.pickup_codes pc where pc.pickup_date = p_date and pc.code = v_code) then
      return v_code;
    end if;
  end loop;

  return null;
end;
$$;
comment on function app.gen_pickup_code(date) is 'รหัสรับของ 4 หลักที่ไม่ซ้ำในวันนัดเดียวกัน (internal; ผู้เรียกต้องถือ advisory lock plk.pickup_slot)';

-- ----------------------------------------------------------------------------
-- 2. กำหนดวัน/รหัสให้ออเดอร์ school (internal; เรียกจาก confirm_payment)
--    ล็อกแถวออเดอร์ก่อน แล้วค่อย advisory lock (ลำดับเดียวกันทุกเส้นทาง)
--    หาวันไม่เจอ => บันทึก slot_failed + audit แล้วคืน NULL (ไม่ raise)
-- ----------------------------------------------------------------------------
create or replace function app.assign_pickup_slot(p_order_id integer, p_at timestamptz default now())
returns date
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order record;
  v_date date;
  v_code text;
  v_guard integer := 0;
begin
  select * into v_order from public.orders where id = p_order_id for update;

  if not found then
    raise exception using errcode = 'P0001', message = 'ไม่พบออเดอร์', detail = 'NOT_FOUND';
  end if;

  if v_order.delivery_method <> 'school' then
    raise exception using errcode = 'P0001', message = 'ออเดอร์นี้ไม่ใช่การรับสินค้าที่โรงเรียน', detail = 'WRONG_FULFILLMENT';
  end if;

  -- idempotent: มีวันนัดแล้ว คืนค่าเดิม
  if v_order.pickup_date is not null then
    return v_order.pickup_date;
  end if;

  perform pg_advisory_xact_lock(hashtext('plk.pickup_slot'));

  v_date := app.next_pickup_slot(p_at, false);
  while v_date is not null loop
    v_code := app.gen_pickup_code(v_date);
    exit when v_code is not null;

    v_guard := v_guard + 1;
    if v_guard > 400 then
      v_date := null;
      exit;
    end if;
    v_date := app.pickup_day_with_capacity(app.next_open_day_after(v_date), false);
  end loop;

  if v_date is null then
    insert into public.pickup_events (order_id, event, reason)
      values (p_order_id, 'slot_failed', 'NO_SLOT');
    perform app.write_audit(null, 'system', 'pickup.slot_failed', 'order', p_order_id::text,
      jsonb_build_object('at', p_at));
    return null;
  end if;

  update public.orders set pickup_date = v_date where id = p_order_id;

  insert into public.pickup_codes (order_id, pickup_date, code)
    values (p_order_id, v_date, v_code)
    on conflict (order_id) do update
      set pickup_date = excluded.pickup_date, code = excluded.code;

  insert into public.pickup_events (order_id, event, pickup_date)
    values (p_order_id, 'assigned', v_date);

  return v_date;
end;
$$;
comment on function app.assign_pickup_slot(integer, timestamptz) is 'กำหนดวันนัดรับและรหัสให้ออเดอร์ school ภายใต้ advisory lock (internal) คืน NULL เมื่อหาวันไม่เจอ';

-- เลื่อนออเดอร์ที่จัดไว้ในวันหนึ่งไปวันทำการถัดไปที่มีโควตา (internal; ผู้เรียกต้องล็อกแถวแล้ว)
-- ไม่มีรอบว่าง => raise PICKUP_FULL
create or replace function app.pickup_reschedule_next(
  p_order_id integer,
  p_actor_user_id integer,
  p_event text,
  p_reason text
)
returns date
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order record;
  v_old date;
  v_date date;
  v_code text;
  v_guard integer := 0;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception using errcode = 'P0001', message = 'ไม่พบออเดอร์', detail = 'NOT_FOUND';
  end if;

  v_old := v_order.pickup_date;

  perform pg_advisory_xact_lock(hashtext('plk.pickup_slot'));

  v_date := app.pickup_day_with_capacity(app.next_open_day_after(v_old), false);
  while v_date is not null loop
    v_code := app.gen_pickup_code(v_date);
    exit when v_code is not null;
    v_guard := v_guard + 1;
    if v_guard > 400 then
      v_date := null;
      exit;
    end if;
    v_date := app.pickup_day_with_capacity(app.next_open_day_after(v_date), false);
  end loop;

  if v_date is null then
    raise exception using errcode = 'P0001', message = 'ไม่มีรอบรับว่างสำหรับเลื่อนออเดอร์', detail = 'PICKUP_FULL';
  end if;

  update public.orders
    set pickup_date = v_date,
        buyer_arrived_at = null
    where id = p_order_id;

  insert into public.pickup_codes (order_id, pickup_date, code)
    values (p_order_id, v_date, v_code)
    on conflict (order_id) do update
      set pickup_date = excluded.pickup_date, code = excluded.code;

  insert into public.pickup_events (order_id, event, pickup_date, from_date, to_date, actor_user_id, reason)
    values (p_order_id, p_event, v_date, v_old, v_date, p_actor_user_id, p_reason);

  return v_date;
end;
$$;
comment on function app.pickup_reschedule_next(integer, integer, text, text) is 'เลื่อนออเดอร์ school ไปรอบถัดไปพร้อมรหัสใหม่ (internal) raise PICKUP_FULL เมื่อไม่มีรอบว่าง';

-- ----------------------------------------------------------------------------
-- 3. confirm_payment — คัดนิยามล่าสุดจาก 20261015000000 + กำหนดรอบรับให้ออเดอร์ school
--    (service_role เท่านั้น; ยังคง grant เดิม)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.confirm_payment(
  p_payment_id integer, p_paid_amount numeric, p_provider_ref text, p_raw jsonb
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_pay public.payments;
  v_ref text := NULLIF(btrim(p_provider_ref), '');
  v_ord record;
  v_exp_ids integer[] := '{}';
  v_ok boolean;
  v_outcome text := 'confirmed';
BEGIN
  SELECT * INTO v_pay FROM payments WHERE id = p_payment_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ไม่พบรายการชำระเงิน';
  END IF;

  IF v_pay.status = 'paid' THEN
    RETURN json_build_object('success', true, 'already_paid', true, 'outcome', 'already_paid',
                             'status', 'paid', 'payment_id', v_pay.id);
  END IF;

  IF p_paid_amount IS NULL OR abs(p_paid_amount - v_pay.amount) > 0.001 THEN
    UPDATE payments
    SET status = 'failed',
        paid_amount = p_paid_amount,
        provider_ref = COALESCE(provider_ref, v_ref),
        raw_last_response = p_raw
    WHERE id = p_payment_id;
    RETURN json_build_object('success', false, 'error', 'amount_mismatch', 'status', 'failed',
                             'payment_id', v_pay.id, 'expected_amount', v_pay.amount,
                             'paid_amount', p_paid_amount,
                             'message', 'ยอดเงินที่ได้รับไม่ตรงกับยอดที่ต้องชำระ');
  END IF;

  UPDATE payments
  SET status = 'paid', paid_at = NOW(), paid_amount = p_paid_amount,
      provider_ref = COALESCE(provider_ref, v_ref),
      raw_last_response = p_raw
  WHERE id = p_payment_id;

  FOR v_ord IN
    SELECT id, status, escrow_status, cancel_reason, user_id, total_amount
    FROM orders WHERE payment_id = p_payment_id ORDER BY id FOR UPDATE
  LOOP
    IF v_ord.status = 'pending_payment' THEN
      UPDATE orders SET status = 'paid', escrow_status = 'held' WHERE id = v_ord.id;
    ELSIF v_ord.status = 'cancelled' AND v_ord.escrow_status IS NULL THEN
      IF v_ord.cancel_reason = 'หมดเวลาชำระเงิน' THEN
        v_exp_ids := v_exp_ids || v_ord.id;
      ELSE
        -- ถูกยกเลิกโดยแอดมิน/เจ้าหน้าที่ระหว่างรอชำระ แต่ผู้ซื้อจ่ายมาแล้ว -> คืนเงิน (สต็อกคืนไปแล้ว)
        UPDATE orders SET escrow_status = 'refunded' WHERE id = v_ord.id;
        PERFORM public._create_payout(v_ord.id, 'buyer_refund', v_ord.user_id, v_ord.total_amount);
        v_outcome := 'refunded_after_cancel';
      END IF;
    END IF;
  END LOOP;

  IF array_length(v_exp_ids, 1) IS NOT NULL THEN
    PERFORM 1 FROM products
    WHERE id IN (SELECT product_id FROM order_items WHERE order_id = ANY (v_exp_ids) AND product_id IS NOT NULL)
    ORDER BY id
    FOR UPDATE;

    SELECT NOT EXISTS (
      SELECT 1
      FROM (
        SELECT product_id, SUM(qty) AS q
        FROM order_items
        WHERE order_id = ANY (v_exp_ids) AND product_id IS NOT NULL
        GROUP BY product_id
      ) x
      LEFT JOIN products p ON p.id = x.product_id
      WHERE p.id IS NULL OR p.stock < x.q
    ) INTO v_ok;

    IF v_ok THEN
      UPDATE products p
      SET stock = p.stock - x.q, sold = COALESCE(p.sold, 0) + x.q
      FROM (
        SELECT product_id, SUM(qty) AS q
        FROM order_items
        WHERE order_id = ANY (v_exp_ids) AND product_id IS NOT NULL
        GROUP BY product_id
      ) x
      WHERE p.id = x.product_id;

      UPDATE orders SET status = 'paid', escrow_status = 'held', cancel_reason = NULL
      WHERE id = ANY (v_exp_ids);
      v_outcome := 'revived_after_expiry';
    ELSE
      UPDATE orders
      SET escrow_status = 'refunded',
          cancel_reason = 'หมดเวลาชำระเงิน (ได้รับเงินหลังหมดเวลาและสินค้าหมด จึงคืนเงินให้ผู้ซื้อ)'
      WHERE id = ANY (v_exp_ids);

      FOR v_ord IN
        SELECT id, user_id, total_amount FROM orders WHERE id = ANY (v_exp_ids) ORDER BY id
      LOOP
        PERFORM public._create_payout(v_ord.id, 'buyer_refund', v_ord.user_id, v_ord.total_amount);
      END LOOP;
      v_outcome := 'refunded_after_expiry';
    END IF;
  END IF;

  -- รับที่โรงเรียน: กำหนดวันนัดรับ + รหัส (ออเดอร์ที่เพิ่งเป็น paid ของการชำระครั้งนี้)
  FOR v_ord IN
    SELECT id FROM orders
    WHERE payment_id = p_payment_id
      AND status = 'paid'
      AND delivery_method = 'school'
      AND pickup_date IS NULL
    ORDER BY id
  LOOP
    PERFORM app.assign_pickup_slot(v_ord.id, NOW());
  END LOOP;

  RETURN json_build_object('success', true, 'status', 'paid', 'outcome', v_outcome, 'payment_id', v_pay.id,
    'order_ids', COALESCE((SELECT json_agg(id ORDER BY id) FROM orders WHERE payment_id = p_payment_id), '[]'::json),
    'pickup_dates', COALESCE((
      SELECT json_agg(json_build_object('order_id', o.id, 'pickup_date', o.pickup_date) ORDER BY o.id)
      FROM orders o WHERE o.payment_id = p_payment_id AND o.delivery_method = 'school'
    ), '[]'::json));
END;
$fn$;

-- ----------------------------------------------------------------------------
-- 4. preview_pickup_date() — ประมาณการวันรับ (ผู้ใช้ที่ล็อกอิน; ไม่ล็อก ไม่เขียน)
-- ----------------------------------------------------------------------------
create or replace function public.preview_pickup_date()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid integer;
  v_s record;
  v_today date;
  v_after boolean;
  v_enabled boolean;
  v_date date := null;
  v_count integer;
  v_remaining integer := null;
begin
  v_uid := app.require_user();

  select * into v_s from public.system_settings where id = 1;

  v_today := app.bkk_today();
  v_after := app.is_open_day(v_today) and app.bkk_now_time() >= v_s.order_cutoff_time;
  v_enabled := v_s.school_delivery_enabled and not v_s.orders_paused;

  if v_enabled then
    v_date := app.next_pickup_slot(now(), false);
    if v_date is not null and v_date > v_today + v_s.pickup_max_advance_days then
      v_date := null;
    end if;
  end if;

  if v_date is not null and v_s.daily_order_cap is not null then
    select count(*) into v_count
      from public.orders o
      where o.delivery_method = 'school'
        and o.pickup_date = v_date
        and o.status in ('paid', 'preparing', 'to_school', 'ready_for_pickup', 'unclaimed', 'completed');
    v_remaining := greatest(v_s.daily_order_cap - v_count, 0);
  end if;

  return jsonb_build_object(
    'enabled', v_enabled,
    'pickup_date', case when v_date is null then null else to_char(v_date, 'YYYY-MM-DD') end,
    'is_after_cutoff', v_after,
    'order_cutoff_time', left(v_s.order_cutoff_time::text, 5),
    'pickup_start_time', left(v_s.pickup_start_time::text, 5),
    'pickup_deadline_time', left(v_s.pickup_deadline_time::text, 5),
    'location', v_s.pickup_location_text,
    'cap_remaining', v_remaining,
    'is_estimate', true
  );
end;
$$;
comment on function public.preview_pickup_date() is 'ประมาณการวันรับสินค้าที่โรงเรียนสำหรับตะกร้าปัจจุบัน (ค่าประมาณ วันจริงกำหนดตอนชำระเงินสำเร็จ)';

-- ----------------------------------------------------------------------------
-- 5. mark_order_arrived(p_order_id) — ผู้ซื้อกด "ฉันถึงแล้ว"
--    ทำได้เมื่อ ready_for_pickup และเป็นวันนัดวันนี้ หรือ unclaimed (รับย้อนหลังได้)
-- ----------------------------------------------------------------------------
create or replace function public.mark_order_arrived(p_order_id integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid integer;
  v_order record;
  v_arrived timestamptz;
begin
  v_uid := app.require_user();

  select * into v_order
    from public.orders
    where id = p_order_id and user_id = v_uid
    for update;

  if not found then
    raise exception using errcode = 'P0001', message = 'ไม่พบออเดอร์', detail = 'NOT_FOUND';
  end if;

  if v_order.delivery_method <> 'school' then
    raise exception using errcode = 'P0001', message = 'ออเดอร์นี้ไม่ใช่การรับสินค้าที่โรงเรียน', detail = 'WRONG_FULFILLMENT';
  end if;

  if v_order.status = 'ready_for_pickup' then
    if v_order.pickup_date is distinct from app.bkk_today() then
      raise exception using errcode = 'P0001', message = 'ยังไม่ถึงวันรับสินค้าของออเดอร์นี้', detail = 'NOT_PICKUP_DAY';
    end if;
  elsif v_order.status <> 'unclaimed' then
    raise exception using errcode = 'P0001', message = 'ออเดอร์นี้ไม่อยู่ในสถานะที่แจ้งว่าถึงแล้วได้', detail = 'INVALID_STATE';
  end if;

  -- idempotent: แจ้งซ้ำในวันเดียวกันคืนเวลาเดิม (วันถัดไปที่มารับเองนับเป็นการแจ้งใหม่)
  if v_order.buyer_arrived_at is not null
     and (v_order.buyer_arrived_at at time zone 'Asia/Bangkok')::date = app.bkk_today() then
    return jsonb_build_object('order_id', p_order_id, 'buyer_arrived_at', v_order.buyer_arrived_at);
  end if;

  update public.orders
    set buyer_arrived_at = now()
    where id = p_order_id
    returning buyer_arrived_at into v_arrived;

  insert into public.pickup_events (order_id, event, pickup_date, actor_user_id)
    values (p_order_id, 'arrived', v_order.pickup_date, v_uid);

  perform app.write_audit(v_uid, 'user', 'pickup.arrived', 'order', p_order_id::text,
    jsonb_build_object('pickup_date', v_order.pickup_date, 'status', v_order.status));

  return jsonb_build_object('order_id', p_order_id, 'buyer_arrived_at', v_arrived);
end;
$$;
comment on function public.mark_order_arrived(integer) is 'ผู้ซื้อแจ้งว่ามาถึงที่ประตู 7 แล้ว (idempotent ภายในวันเดียวกัน)';

-- ----------------------------------------------------------------------------
-- 6. get_order_pickup(p_order_id) — รายละเอียดรอบรับ
--    ผู้ซื้อ/แอดมินเห็นรหัส; ผู้ขายเห็นวันนัดแต่ไม่เห็นรหัส
-- ----------------------------------------------------------------------------
create or replace function public.get_order_pickup(p_order_id integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid integer;
  v_order record;
  v_s record;
  v_code text;
  v_is_buyer boolean;
  v_can_see_code boolean;
  v_can_mark boolean;
begin
  v_uid := app.require_user();

  if not app.can_view_order(p_order_id) then
    raise exception using errcode = 'P0001', message = 'ไม่พบออเดอร์', detail = 'NOT_FOUND';
  end if;

  select * into v_order from public.orders where id = p_order_id;
  if not found then
    raise exception using errcode = 'P0001', message = 'ไม่พบออเดอร์', detail = 'NOT_FOUND';
  end if;

  if v_order.delivery_method <> 'school' then
    raise exception using errcode = 'P0001', message = 'ออเดอร์นี้ไม่ใช่การรับสินค้าที่โรงเรียน', detail = 'WRONG_FULFILLMENT';
  end if;

  select * into v_s from public.system_settings where id = 1;

  v_is_buyer := v_order.user_id = v_uid;
  v_can_see_code := v_is_buyer or app.is_admin();

  select pc.code into v_code from public.pickup_codes pc where pc.order_id = p_order_id;

  v_can_mark := v_is_buyer and (
    (v_order.status = 'ready_for_pickup' and v_order.pickup_date = app.bkk_today())
    or v_order.status = 'unclaimed'
  );

  return jsonb_build_object(
    'order_id', p_order_id,
    'status', v_order.status,
    'pickup_date', case when v_order.pickup_date is null then null else to_char(v_order.pickup_date, 'YYYY-MM-DD') end,
    'pickup_code', case when v_can_see_code then v_code else null end,
    'buyer_arrived_at', v_order.buyer_arrived_at,
    'handed_over_at', v_order.handed_over_at,
    'location', v_s.pickup_location_text,
    'pickup_start_time', left(v_s.pickup_start_time::text, 5),
    'pickup_deadline_time', left(v_s.pickup_deadline_time::text, 5),
    'can_mark_arrived', v_can_mark,
    'postponed_count', v_order.postponed_count
  );
end;
$$;
comment on function public.get_order_pickup(integer) is 'รายละเอียดรอบรับของออเดอร์ (รหัสเฉพาะผู้ซื้อและแอดมิน)';

-- ----------------------------------------------------------------------------
-- 7. แอดมิน: แก้วันรับ / รายการยังไม่มีวันรับ
-- ----------------------------------------------------------------------------
create or replace function public.admin_set_pickup_date(p_order_id integer, p_date date, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid integer;
  v_order record;
  v_code text;
  v_old_date date;
  v_new_status text;
begin
  perform app.require_admin();
  v_uid := app.current_user_id();

  if p_reason is null or char_length(btrim(p_reason)) < 3 then
    raise exception using errcode = 'P0001', message = 'กรุณาระบุเหตุผลอย่างน้อย 3 ตัวอักษร', detail = 'VALIDATION_ERROR';
  end if;

  if p_date is null or p_date < app.bkk_today() or not app.is_open_day(p_date) then
    raise exception using errcode = 'P0001', message = 'วันที่รับสินค้าต้องเป็นวันทำการ ไม่ใช่วันหยุด และไม่ย้อนหลัง', detail = 'DATE_INVALID';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception using errcode = 'P0001', message = 'ไม่พบออเดอร์', detail = 'NOT_FOUND';
  end if;

  if v_order.delivery_method <> 'school' then
    raise exception using errcode = 'P0001', message = 'ออเดอร์นี้ไม่ใช่การรับสินค้าที่โรงเรียน', detail = 'WRONG_FULFILLMENT';
  end if;

  if v_order.status not in ('paid', 'preparing', 'to_school', 'ready_for_pickup', 'unclaimed') then
    raise exception using errcode = 'P0001', message = 'ออเดอร์นี้ไม่อยู่ในสถานะที่เปลี่ยนวันรับได้', detail = 'INVALID_STATE';
  end if;

  -- ข้ามโควตา (แอดมินตัดสิน) แต่ต้องมีรหัสว่างในวันนั้น
  perform pg_advisory_xact_lock(hashtext('plk.pickup_slot'));

  v_code := app.gen_pickup_code(p_date);
  if v_code is null then
    raise exception using errcode = 'P0001', message = 'วันที่นี้ไม่มีรหัสรับของว่างแล้ว', detail = 'DATE_INVALID';
  end if;

  v_old_date := v_order.pickup_date;
  v_new_status := case when v_order.status = 'unclaimed' then 'ready_for_pickup' else v_order.status end;

  update public.orders
    set pickup_date = p_date,
        status = v_new_status,
        buyer_arrived_at = null,
        unclaimed_at = case when v_order.status = 'unclaimed' then null else unclaimed_at end
    where id = p_order_id;

  insert into public.pickup_codes (order_id, pickup_date, code)
    values (p_order_id, p_date, v_code)
    on conflict (order_id) do update
      set pickup_date = excluded.pickup_date, code = excluded.code;

  insert into public.pickup_events (order_id, event, pickup_date, from_date, to_date, actor_user_id, reason)
    values (p_order_id, 'admin_set', p_date, v_old_date, p_date, v_uid, btrim(p_reason));

  perform app.write_audit(v_uid, 'admin', 'pickup.admin_set_date', 'order', p_order_id::text,
    jsonb_build_object('from', v_old_date, 'to', p_date, 'reason', btrim(p_reason)));

  return jsonb_build_object(
    'order_id', p_order_id,
    'pickup_date', to_char(p_date, 'YYYY-MM-DD'),
    'pickup_code', v_code,
    'status', v_new_status
  );
end;
$$;
comment on function public.admin_set_pickup_date(integer, date, text) is 'แอดมินกำหนดวันรับใหม่ของออเดอร์ (ออก pickup_code ใหม่; unclaimed กลับเป็น ready_for_pickup)';

create or replace function public.admin_list_unscheduled_pickups()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform app.require_admin();

  return coalesce((
    select jsonb_agg(
      jsonb_build_object(
        'order_id', o.id,
        'order_no', o.order_no,
        'seller_username', o.seller_username,
        'status', o.status,
        'total_amount', o.total_amount,
        'created_at', o.created_at,
        'paid_at', p.paid_at
      )
      order by o.id
    )
    from public.orders o
    left join public.payments p on p.id = o.payment_id
    where o.delivery_method = 'school'
      and o.status in ('paid', 'preparing', 'to_school', 'ready_for_pickup')
      and o.pickup_date is null
  ), '[]'::jsonb);
end;
$$;
comment on function public.admin_list_unscheduled_pickups() is 'ออเดอร์รับที่โรงเรียนที่ยังไม่มีวันนัดรับ (แอดมินต้องกำหนดเอง)';

-- ----------------------------------------------------------------------------
-- 8. วันหยุด (anon อ่านได้) + แอดมินกำหนด/ลบ + เลื่อนออเดอร์ที่ผูกวันนั้น
-- ----------------------------------------------------------------------------
create or replace function public.list_closed_dates(p_from date default null, p_to date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_from date := coalesce(p_from, app.bkk_today());
  v_to date;
  v_result jsonb;
begin
  v_to := coalesce(p_to, v_from + 120);

  if v_to < v_from or v_to - v_from > 366 then
    raise exception using errcode = 'P0001', message = 'ช่วงวันที่ไม่ถูกต้อง (ต้องไม่เกิน 366 วัน)', detail = 'DATE_INVALID';
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object('closed_date', to_char(c.closed_date, 'YYYY-MM-DD'), 'reason', c.reason)
      order by c.closed_date
    ),
    '[]'::jsonb
  )
  into v_result
  from public.closed_dates c
  where c.closed_date between v_from and v_to;

  return v_result;
end;
$$;
comment on function public.list_closed_dates(date, date) is 'รายการวันหยุดรับสินค้า (สาธารณะ) ค่าเริ่มต้น วันนี้ถึง +120 วัน สูงสุด 366 วัน';

create or replace function public.admin_set_closed_date(p_date date, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin integer;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_row record;
  v_rescheduled integer := 0;
  v_failed integer := 0;
  v_detail text;
begin
  perform app.require_admin();
  v_admin := app.current_user_id();

  if p_date is null or p_date < app.bkk_today() then
    raise exception using errcode = 'P0001', message = 'วันที่ไม่ถูกต้อง (ต้องเป็นวันนี้หรือวันในอนาคต)', detail = 'DATE_INVALID';
  end if;

  if char_length(v_reason) < 1 or char_length(v_reason) > 120 then
    raise exception using errcode = 'P0001', message = 'เหตุผลต้องมี 1–120 ตัวอักษร', detail = 'VALIDATION_ERROR';
  end if;

  insert into public.closed_dates (closed_date, reason, created_by)
    values (p_date, v_reason, v_admin)
    on conflict (closed_date) do update set reason = excluded.reason;

  -- เลื่อนออเดอร์ที่จัดไว้ในวันนี้ไปรอบถัดไปทันที (หลัง insert เพื่อไม่ให้เลือกวันนี้ซ้ำ)
  -- ล็อกแถวทั้งหมดตามลำดับ id ก่อน แล้วค่อยเลื่อน
  for v_row in
    select o.id
    from public.orders o
    where o.delivery_method = 'school'
      and o.pickup_date = p_date
      and o.status in ('paid', 'preparing', 'to_school', 'ready_for_pickup')
    order by o.id
    for update
  loop
    begin
      perform app.pickup_reschedule_next(v_row.id, v_admin, 'auto_postponed', 'วันหยุดที่แอดมินกำหนด');
      v_rescheduled := v_rescheduled + 1;
    exception when others then
      get stacked diagnostics v_detail = pg_exception_detail;
      if v_detail is distinct from 'PICKUP_FULL' then
        raise;
      end if;
      v_failed := v_failed + 1;
    end;
  end loop;

  perform app.write_audit(v_admin, 'admin', 'closed_date.set', 'closed_date',
    to_char(p_date, 'YYYY-MM-DD'),
    jsonb_build_object('reason', v_reason, 'rescheduled_count', v_rescheduled, 'failed_count', v_failed), null);

  return jsonb_build_object(
    'closed_date', to_char(p_date, 'YYYY-MM-DD'),
    'reason', v_reason,
    'rescheduled_count', v_rescheduled,
    'failed_count', v_failed
  );
end;
$$;
comment on function public.admin_set_closed_date(date, text) is 'แอดมินกำหนดวันหยุดและเลื่อนออเดอร์รับของที่จัดไว้ในวันนั้นไปรอบถัดไป คืน rescheduled_count / failed_count';

create or replace function public.admin_remove_closed_date(p_date date)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin integer;
  v_removed boolean;
begin
  perform app.require_admin();
  v_admin := app.current_user_id();

  if p_date is null then
    raise exception using errcode = 'P0001', message = 'วันที่ไม่ถูกต้อง', detail = 'DATE_INVALID';
  end if;

  delete from public.closed_dates where closed_date = p_date;
  v_removed := found;

  perform app.write_audit(v_admin, 'admin', 'closed_date.removed', 'closed_date',
    to_char(p_date, 'YYYY-MM-DD'), jsonb_build_object('removed', v_removed), null);

  return jsonb_build_object('removed', v_removed);
end;
$$;
comment on function public.admin_remove_closed_date(date) is 'แอดมินลบวันหยุดรับสินค้า';

-- ----------------------------------------------------------------------------
-- 9. get_public_settings() — ค่าตั้งระบบที่ปลอดภัยสำหรับ client (anon ได้)
--    legal: เรียก app.current_legal_versions() (BE-8 …000400) ตอนรันเท่านั้น; ยังไม่มีไฟล์นั้น => null
-- ----------------------------------------------------------------------------
create or replace function public.get_public_settings()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  s record;
  v_legal jsonb := null;
begin
  select * into s from public.system_settings where id = 1;

  if to_regprocedure('app.current_legal_versions()') is not null then
    execute 'select app.current_legal_versions()' into v_legal;
  end if;

  return jsonb_build_object(
    'is_maintenance_mode', s.is_maintenance_mode,
    'allow_new_registrations', s.allow_new_registrations,
    'allow_customer_reviews', s.allow_customer_reviews,
    'enable_cod', s.enable_cod,
    'image_limit', jsonb_build_object(
      'enabled', true,
      'max_kb', s.product_image_max_kb,
      'max_dimension', s.product_image_max_dimension,
      'jpeg_quality', 80
    ),
    'refund_window_hours', s.refund_window_hours,
    'ai_chat_enabled', s.ai_chat_enabled,
    'orders_paused', s.orders_paused,
    'orders_paused_message', s.orders_paused_message,
    'coupon_valid_days', s.coupon_valid_days,
    'version', jsonb_build_object(
      'latest', s.latest_version,
      'min_supported', s.min_supported_version,
      'store_url', s.android_store_url,
      'message', s.update_message
    ),
    'fulfillment', jsonb_build_object(
      'pickup_enabled', s.school_delivery_enabled,
      'school_delivery_enabled', s.school_delivery_enabled,
      'shipping_enabled', true,
      'pickup_location', s.pickup_location_text,
      'order_cutoff_time', left(s.order_cutoff_time::text, 5),
      'pickup_start_time', left(s.pickup_start_time::text, 5),
      'pickup_deadline_time', left(s.pickup_deadline_time::text, 5),
      'pickup_reminder_minutes', s.pickup_reminder_minutes,
      'pickup_max_advance_days', s.pickup_max_advance_days,
      'daily_order_cap', s.daily_order_cap,
      'weekends_closed', s.weekends_closed
    ),
    'legal', coalesce(v_legal, jsonb_build_object('terms', null, 'privacy', null, 'seller_mou', null))
  );
end;
$$;
comment on function public.get_public_settings() is 'ค่าตั้งระบบที่ปลอดภัยสำหรับ client (anon ได้) — ไม่มีข้อมูลลับ';

-- ----------------------------------------------------------------------------
-- 10. สิทธิ์การเรียก + ลงทะเบียน registry (กติกา BE-0)
-- ----------------------------------------------------------------------------
revoke all on function app.next_open_day_after(date) from public, anon, authenticated;
revoke all on function app.next_open_day_on_or_after(date) from public, anon, authenticated;
revoke all on function app.pickup_day_with_capacity(date, boolean) from public, anon, authenticated;
revoke all on function app.next_pickup_slot(timestamptz, boolean) from public, anon, authenticated;
revoke all on function app.gen_pickup_code(date) from public, anon, authenticated;
revoke all on function app.assign_pickup_slot(integer, timestamptz) from public, anon, authenticated;
revoke all on function app.pickup_reschedule_next(integer, integer, text, text) from public, anon, authenticated;

revoke all on function public.confirm_payment(integer, numeric, text, jsonb) from public, anon, authenticated;
grant execute on function public.confirm_payment(integer, numeric, text, jsonb) to service_role;

revoke all on function public.preview_pickup_date() from public, anon;
grant execute on function public.preview_pickup_date() to authenticated;
revoke all on function public.mark_order_arrived(integer) from public, anon;
grant execute on function public.mark_order_arrived(integer) to authenticated;
revoke all on function public.get_order_pickup(integer) from public, anon;
grant execute on function public.get_order_pickup(integer) to authenticated;
revoke all on function public.admin_set_pickup_date(integer, date, text) from public, anon;
grant execute on function public.admin_set_pickup_date(integer, date, text) to authenticated;
revoke all on function public.admin_list_unscheduled_pickups() from public, anon;
grant execute on function public.admin_list_unscheduled_pickups() to authenticated;
revoke all on function public.admin_set_closed_date(date, text) from public, anon;
grant execute on function public.admin_set_closed_date(date, text) to authenticated;
revoke all on function public.admin_remove_closed_date(date) from public, anon;
grant execute on function public.admin_remove_closed_date(date) to authenticated;

revoke all on function public.list_closed_dates(date, date) from public, anon;
grant execute on function public.list_closed_dates(date, date) to anon, authenticated;
revoke all on function public.get_public_settings() from public, anon;
grant execute on function public.get_public_settings() to anon, authenticated;

select app.register_client_rpc(p_sig => 'public.preview_pickup_date()', p_anon_ok => false, p_supersedes => null);
select app.register_client_rpc(p_sig => 'public.mark_order_arrived(integer)', p_anon_ok => false, p_supersedes => null);
select app.register_client_rpc(p_sig => 'public.get_order_pickup(integer)', p_anon_ok => false, p_supersedes => null);
select app.register_client_rpc(p_sig => 'public.admin_set_pickup_date(integer,date,text)', p_anon_ok => false, p_supersedes => null);
select app.register_client_rpc(p_sig => 'public.admin_list_unscheduled_pickups()', p_anon_ok => false, p_supersedes => null);
select app.register_client_rpc(p_sig => 'public.list_closed_dates(date,date)', p_anon_ok => true, p_supersedes => null);
select app.register_client_rpc(p_sig => 'public.admin_set_closed_date(date,text)', p_anon_ok => false, p_supersedes => null);
select app.register_client_rpc(p_sig => 'public.admin_remove_closed_date(date)', p_anon_ok => false, p_supersedes => null);
select app.register_client_rpc(p_sig => 'public.get_public_settings()', p_anon_ok => true, p_supersedes => null);

commit;
