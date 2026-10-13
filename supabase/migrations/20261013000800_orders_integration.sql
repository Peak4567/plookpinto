-- ============================================================================
-- Migration: 20261013000800_orders_integration.sql  (V3 M8, package BE-6)
-- วันที่: 2026-10-13
-- idempotent: ใช่ (create or replace ทุกฟังก์ชัน, grant/revoke ซ้ำได้)
--
-- เนื้อหา (ตาม supabase/DESIGN-V3.md §B.10, §C.7, §F.1):
--   - app.order_refund_deadline(int)  (ใหม่, internal) — เส้นตายขอเคลมตาม refund_window_hours
--   - app.order_refund_open(int)      (ใหม่, internal) — เปิดให้ขอเคลมหรือไม่ (shipping / pickup)
--   - public.get_order_detail(int)    (replaced) — คีย์รับที่โรงเรียน + can_request_refund ใหม่
--   - public.request_refund(...)      (replaced) — ใช้ app.order_refund_open (refund_window_hours)
--   - public.cancel_my_order(...)     (replaced) — ปลดคูปองเมื่อยกเลิกออเดอร์ที่ยังไม่ชำระ
--   - public.admin_cancel_order(...)  (replaced) — ปลดคูปอง / ยกเลิกจากสถานะรับที่โรงเรียนได้ / picked_up ไม่ได้
--   - public.svc_expire_stale_orders()(replaced) — ฐานจาก security-hardening (20261010001100) + ปลดคูปอง
--   - public.upsert_shipment(...)     (replaced) — ออเดอร์รับที่โรงเรียนใช้ไม่ได้ (WRONG_FULFILLMENT)
--
-- ฐานของแต่ละฟังก์ชันคัดลอกจากนิยามล่าสุดในไฟล์ migration ตามลำดับ:
--   get_order_detail / request_refund / cancel_my_order / admin_cancel_order
--     → 20261010000500_orders_wallet_refunds.sql (ไม่มีไฟล์หลังจากนั้นแก้)
--   svc_expire_stale_orders → 20261010001100_security_hardening.sql
--   upsert_shipment         → 20261010000700_shipping.sql
--   app.release_coupon      → 20261013000600_coupons.sql (V3 M6)
--
-- หมายเหตุ: refund_window_days ไม่ถูกใช้ในตรรกะใดแล้ว (ใช้ refund_window_hours)
--   นับจาก picked_up_at (ออเดอร์รับที่โรงเรียน) หรือ completed_at (ออเดอร์จัดส่ง)
--
-- ความปลอดภัย: definer + set search_path = '' + schema-qualified ทั้งหมด,
--   internal app.* revoke จากทุก role, ฟังก์ชันผู้ใช้ grant เฉพาะ authenticated
--   (svc_* grant เฉพาะ service_role)
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. app.order_refund_deadline — เส้นตายขอเคลม
--    picked_up  → picked_up_at + refund_window_hours
--    completed  → completed_at + refund_window_hours
--    อื่นๆ      → NULL (ยังไม่มีนาฬิกา)
-- ----------------------------------------------------------------------------
create or replace function app.order_refund_deadline(p_order_id integer)
returns timestamptz
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_status text;
  v_picked_up_at timestamptz;
  v_completed_at timestamptz;
  v_hours integer;
begin
  select o.status, o.picked_up_at, o.completed_at
    into v_status, v_picked_up_at, v_completed_at
  from public.orders o
  where o.id = p_order_id;

  select coalesce(s.refund_window_hours, 24) into v_hours
  from public.system_settings s
  where s.id = 1;

  if v_status = 'picked_up' then
    return v_picked_up_at + make_interval(hours => coalesce(v_hours, 24));
  elsif v_status = 'completed' then
    return v_completed_at + make_interval(hours => coalesce(v_hours, 24));
  end if;

  return null;
end;
$$;

comment on function app.order_refund_deadline(integer) is 'ใช้ภายใน: เส้นตายขอเคลมของออเดอร์ = รับสินค้าแล้ว (picked_up_at) หรือจัดส่งสำเร็จ (completed_at) + refund_window_hours; สถานะอื่นคืน NULL';

revoke all on function app.order_refund_deadline(integer) from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 2. app.order_refund_open — ออเดอร์นี้ยังขอคืนเงิน/เคลมได้หรือไม่
--    shipping: paid/shipped หรือ completed และยังไม่เลยเส้นตาย
--    pickup:   paid/ready_for_pickup/unclaimed หรือ picked_up และยังไม่เลยเส้นตาย
--    และยังคืนไม่ครบ และไม่มีคำขอ pending
-- ----------------------------------------------------------------------------
create or replace function app.order_refund_open(p_order_id integer)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_order record;
  v_deadline timestamptz;
  v_status_ok boolean;
begin
  select * into v_order from public.orders where id = p_order_id;
  if v_order.id is null then
    return false;
  end if;

  v_deadline := app.order_refund_deadline(p_order_id);

  if v_order.fulfillment_method = 'pickup' then
    v_status_ok := v_order.status in ('paid', 'ready_for_pickup', 'unclaimed')
      or (v_order.status = 'picked_up' and v_deadline is not null and now() <= v_deadline);
  else
    v_status_ok := v_order.status in ('paid', 'shipped')
      or (v_order.status = 'completed' and v_deadline is not null and now() <= v_deadline);
  end if;

  -- C8: ออเดอร์ฟรี (total = 0) ขอเคลมได้จนถึงมูลค่าคูปองที่ใช้ (coupon_discount_amount)
  return coalesce(v_status_ok, false)
    and (case when v_order.total_amount > 0
              then v_order.refunded_amount < v_order.total_amount
              else v_order.refunded_amount < v_order.coupon_discount_amount end)
    and not exists (
      select 1 from public.refund_requests r
      where r.order_id = p_order_id and r.status = 'pending'
    );
end;
$$;

comment on function app.order_refund_open(integer) is 'ใช้ภายใน: ออเดอร์นี้ยังขอคืนเงิน/เคลมได้หรือไม่ (ตามวิธีรับสินค้า, เส้นตาย refund_window_hours, ยอดคงเหลือ, และไม่มีคำขอ pending)';

revoke all on function app.order_refund_open(integer) from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 3. get_order_detail — REPLACED
--    + fulfillment/pickup keys, pickup_code เฉพาะผู้ซื้อหรือแอดมิน,
--    + pickup object (null สำหรับออเดอร์จัดส่ง), can_request_refund = app.order_refund_open
-- ----------------------------------------------------------------------------
create or replace function public.get_order_detail(p_order_id int)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid integer;
  v_order record;
  v_items jsonb;
  v_payment jsonb := null;
  v_shipments jsonb := '[]'::jsonb;
  v_refunds jsonb;
  v_can_refund boolean := false;
  v_is_buyer boolean;
  v_is_admin boolean;
  v_pickup jsonb := null;
  v_location text;
  v_start_time text;
  v_deadline_time text;
  v_can_mark_arrived boolean := false;
begin
  v_uid := app.current_user_id();
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'NOT_AUTHENTICATED', detail = 'กรุณาเข้าสู่ระบบ';
  end if;

  if not (select app.can_view_order(p_order_id)) then
    raise exception using errcode = 'P0001', message = 'NOT_FOUND', detail = 'ไม่พบออเดอร์';
  end if;

  select * into v_order from public.orders where id = p_order_id;

  v_is_buyer := v_order.user_id = v_uid;
  v_is_admin := (select app.is_admin());

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', oi.id, 'product_id', oi.product_id, 'product_name', p.name, 'image_url', p.image_url,
    'price', oi.price, 'qty', oi.qty, 'subtotal', oi.subtotal, 'refunded_qty', oi.refunded_qty,
    'shop_id', oi.shop_id, 'shop_name', s.shop_name
  ) order by oi.id), '[]'::jsonb) into v_items
  from public.order_items oi
  join public.products p on p.id = oi.product_id
  left join public.shops s on s.id = oi.shop_id
  where oi.order_id = p_order_id
    and (v_order.user_id = v_uid or (select app.is_admin()) or oi.shop_id = (select app.my_shop_id_any()));

  if to_regclass('public.payments') is not null then
    execute $q$
      select to_jsonb(x) from (
        select id, status, amount, expires_at from public.payments
        where order_id = $1
        order by created_at desc limit 1
      ) x
    $q$ into v_payment using p_order_id;
  end if;

  if to_regclass('public.shipments') is not null then
    execute $q$
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', sh.id, 'shop_id', sh.shop_id, 'carrier_code', sh.carrier_code,
        'carrier_name', c.name_th, 'tracking_no', sh.tracking_no, 'status', sh.status,
        'tracking_url', replace(coalesce(c.tracking_url_template, ''), '{tracking_no}', sh.tracking_no)
      )), '[]'::jsonb)
      from public.shipments sh
      left join public.carriers c on c.code = sh.carrier_code
      where sh.order_id = $1
    $q$ into v_shipments using p_order_id;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', r.id, 'status', r.status, 'requested_amount', r.requested_amount, 'approved_amount', r.approved_amount,
    'refund_method', r.refund_method, 'created_at', r.created_at, 'decided_at', r.decided_at
  ) order by r.created_at desc), '[]'::jsonb) into v_refunds
  from public.refund_requests r where r.order_id = p_order_id;

  if v_order.fulfillment_method = 'pickup' then
    select s.pickup_location_text,
           to_char(s.pickup_start_time, 'HH24:MI'),
           to_char(s.pickup_deadline_time, 'HH24:MI')
      into v_location, v_start_time, v_deadline_time
    from public.system_settings s
    where s.id = 1;

    v_can_mark_arrived := v_is_buyer
      and v_order.arrived_at is null
      and (
        (v_order.status in ('paid', 'ready_for_pickup') and v_order.pickup_date = app.bkk_today())
        or v_order.status = 'unclaimed'
      );

    v_pickup := jsonb_build_object(
      'location', v_location,
      'start_time', v_start_time,
      'deadline_time', v_deadline_time,
      'can_mark_arrived', v_can_mark_arrived
    );
  end if;

  if v_is_buyer then
    v_can_refund := app.order_refund_open(p_order_id);
  end if;

  return jsonb_build_object(
    'order', jsonb_build_object(
      'id', v_order.id, 'order_no', v_order.order_no, 'status', v_order.status, 'payment_method', v_order.payment_method,
      'subtotal', v_order.subtotal, 'discount_amount', v_order.discount_amount, 'total_amount', v_order.total_amount,
      'refunded_amount', v_order.refunded_amount, 'shipping_address', v_order.shipping_address,
      'created_at', v_order.created_at, 'paid_at', v_order.paid_at, 'payment_due_at', v_order.payment_due_at,
      'shipped_at', v_order.shipped_at, 'completed_at', v_order.completed_at, 'cancelled_at', v_order.cancelled_at,
      'fulfillment_method', v_order.fulfillment_method,
      'pickup_date', v_order.pickup_date,
      'pickup_code', case when v_is_buyer or v_is_admin then v_order.pickup_code else null end,
      'ready_at', v_order.ready_at,
      'arrived_at', v_order.arrived_at,
      'picked_up_at', v_order.picked_up_at,
      'unclaimed_at', v_order.unclaimed_at,
      'postponed_count', v_order.postponed_count,
      'coupon_discount_amount', v_order.coupon_discount_amount,
      'refund_deadline_at', app.order_refund_deadline(p_order_id)
    ),
    'items', v_items,
    'payment', v_payment,
    'shipments', v_shipments,
    'refunds', v_refunds,
    'pickup', v_pickup,
    'can_request_refund', v_can_refund
  );
end;
$$;

comment on function public.get_order_detail(int) is 'รายละเอียดออเดอร์ (ผู้ซื้อเจ้าของ/ผู้ขายที่มีสินค้าในออเดอร์/แอดมิน) รวมข้อมูลรับที่โรงเรียนและเส้นตายขอเคลม';
revoke all on function public.get_order_detail(int) from public, anon;
grant execute on function public.get_order_detail(int) to authenticated;

-- ----------------------------------------------------------------------------
-- 4. request_refund — REPLACED
--    เดิม: สถานะ + refund_window_days  ->  ใหม่: app.order_refund_open (refund_window_hours)
--    ลำดับ: คำขอ pending ที่มีอยู่แล้ว -> REFUND_PENDING_EXISTS (ตามเดิม)
--           ไม่เปิดให้ขอ -> INVALID_STATE (เกินเวลาขอเคลม หรือข้อความเดิม)
-- ----------------------------------------------------------------------------
create or replace function public.request_refund(
  p_order_id int, p_reason text, p_amount numeric default null, p_evidence_paths text[] default '{}'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid integer;
  v_order record;
  v_hours integer;
  v_deadline timestamptz;
  v_remaining numeric(12,2);
  v_amount numeric(12,2);
  v_cap numeric(12,2);
  v_refund_id uuid;
  v_path text;
begin
  v_uid := app.current_user_id();
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'NOT_AUTHENTICATED', detail = 'กรุณาเข้าสู่ระบบ';
  end if;

  if p_reason is null or char_length(trim(p_reason)) < 5 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'กรุณาระบุเหตุผลอย่างน้อย 5 ตัวอักษร';
  end if;

  select * into v_order from public.orders where id = p_order_id and user_id = v_uid for update;
  if v_order.id is null then
    raise exception using errcode = 'P0001', message = 'NOT_FOUND', detail = 'ไม่พบออเดอร์';
  end if;

  if not app.order_refund_open(p_order_id) then
    if exists (select 1 from public.refund_requests where order_id = p_order_id and status = 'pending') then
      raise exception using errcode = 'P0001', message = 'REFUND_PENDING_EXISTS', detail = 'มีคำขอคืนเงินที่รอดำเนินการอยู่แล้วสำหรับออเดอร์นี้';
    end if;

    v_deadline := app.order_refund_deadline(p_order_id);
    if v_order.status in ('picked_up', 'completed') and v_deadline is not null and now() > v_deadline then
      select coalesce(s.refund_window_hours, 24) into v_hours from public.system_settings s where s.id = 1;
      raise exception using errcode = 'P0001', message = 'INVALID_STATE',
        detail = format('เกินเวลาขอเคลมที่กำหนด (%s ชั่วโมงหลังรับสินค้า)', v_hours);
    end if;

    raise exception using errcode = 'P0001', message = 'INVALID_STATE', detail = 'ออเดอร์นี้ไม่สามารถขอคืนเงินได้ (สถานะไม่ถูกต้องหรือเกินระยะเวลาที่กำหนด)';
  end if;

  -- C8: ออเดอร์ฟรีเพดานคือ coupon_discount_amount (total_amount = 0)
  v_cap := case when v_order.total_amount > 0 then v_order.total_amount else v_order.coupon_discount_amount end;
  v_remaining := v_cap - v_order.refunded_amount;
  v_amount := coalesce(p_amount, v_remaining);
  if v_amount <= 0 or v_amount > v_remaining then
    raise exception using errcode = 'P0001', message = 'AMOUNT_INVALID', detail = 'จำนวนเงินที่ขอคืนไม่ถูกต้อง';
  end if;

  foreach v_path in array coalesce(p_evidence_paths, '{}')
  loop
    if v_path not like (auth.uid()::text || '/refunds/%') then
      raise exception using errcode = 'P0001', message = 'INVALID_PATH', detail = 'พาธหลักฐานไม่ถูกต้อง';
    end if;
  end loop;

  insert into public.refund_requests (order_id, user_id, status, reason, requested_amount, evidence_paths, requested_by)
  values (p_order_id, v_uid, 'pending', p_reason, v_amount, coalesce(p_evidence_paths, '{}'), v_uid)
  returning id into v_refund_id;

  perform app.write_audit(v_uid, 'user', 'refund.requested', 'refund_request', v_refund_id::text,
    jsonb_build_object('order_id', p_order_id, 'amount', v_amount));

  return jsonb_build_object('refund_id', v_refund_id, 'status', 'pending');
end;
$$;

comment on function public.request_refund(int, text, numeric, text[]) is 'ผู้ซื้อยื่นคำขอคืนเงินสำหรับออเดอร์ของตนเอง (ภายใน refund_window_hours หลังรับสินค้า/จัดส่งสำเร็จ)';
revoke all on function public.request_refund(int, text, numeric, text[]) from public, anon;
grant execute on function public.request_refund(int, text, numeric, text[]) to authenticated;

-- ----------------------------------------------------------------------------
-- 5. cancel_my_order — REPLACED (+ ปลดคูปองเมื่อยกเลิกออเดอร์ที่ยังไม่ชำระ)
-- ----------------------------------------------------------------------------
create or replace function public.cancel_my_order(p_order_id int, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid integer;
  v_order record;
  v_item record;
begin
  v_uid := app.current_user_id();
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'NOT_AUTHENTICATED', detail = 'กรุณาเข้าสู่ระบบ';
  end if;

  select * into v_order from public.orders where id = p_order_id and user_id = v_uid for update;
  if v_order.id is null then
    raise exception using errcode = 'P0001', message = 'NOT_FOUND', detail = 'ไม่พบออเดอร์';
  end if;

  if v_order.status = 'cancelled' then
    return jsonb_build_object('order_id', v_order.id, 'status', 'cancelled');
  end if;

  if v_order.status <> 'awaiting_payment' then
    raise exception using errcode = 'P0001', message = 'INVALID_STATE', detail = 'ออเดอร์นี้ชำระเงินแล้ว กรุณาใช้การขอคืนเงินแทน';
  end if;

  for v_item in select * from public.order_items where order_id = v_order.id
  loop
    perform set_config('plk.stock_reason', 'order_release', true);
    perform set_config('plk.stock_order_id', v_order.id::text, true);
    perform set_config('plk.stock_order_item_id', v_item.id::text, true);
    update public.products set stock = stock + v_item.qty where id = v_item.product_id;
    perform set_config('plk.stock_reason', '', true);
    perform set_config('plk.stock_order_id', '', true);
    perform set_config('plk.stock_order_item_id', '', true);
  end loop;

  if to_regclass('public.payments') is not null then
    execute 'update public.payments set status = ''cancelled'' where order_id = $1 and status in (''pending'',''verifying'',''manual_review'')' using v_order.id;
  end if;

  update public.orders set status = 'cancelled', cancelled_at = now(), cancel_reason = p_reason where id = v_order.id;

  -- V3: ปลดคูปองให้กลับมาใช้ได้ (ออเดอร์ยังไม่ชำระ จึงไม่มีเงินคืนเกิดขึ้น)
  perform app.release_coupon(v_order.id);

  perform app.write_audit(v_uid, 'user', 'order.cancelled', 'order', v_order.id::text, jsonb_build_object('reason', p_reason));

  return jsonb_build_object('order_id', v_order.id, 'status', 'cancelled');
end;
$$;

comment on function public.cancel_my_order(int, text) is 'ผู้ซื้อยกเลิกออเดอร์ของตัวเอง (ได้เฉพาะสถานะ awaiting_payment) และปลดคูปองที่ใช้';
revoke all on function public.cancel_my_order(int, text) from public, anon;
grant execute on function public.cancel_my_order(int, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 6. admin_cancel_order — REPLACED
--    - awaiting_payment: ปลดคูปอง
--    - paid / shipped / ready_for_pickup / unclaimed: คืนเงินเต็มจำนวนที่เหลือ (แบบเดิม)
--    - picked_up: INVALID_STATE (หลังรับสินค้าให้ใช้การขอคืนเงิน)
-- ----------------------------------------------------------------------------
create or replace function public.admin_cancel_order(p_order_id int, p_reason text, p_restock boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin_id integer;
  v_order record;
  v_item record;
  v_remaining numeric(12,2);
  v_restock_items jsonb := '[]'::jsonb;
  v_refund_id uuid;
  v_free_remaining numeric(12,2);
  v_free_valid_days integer;
  v_free_coupon_id uuid;
  v_free_code text;
  v_free_expires timestamptz;
begin
  v_admin_id := app.current_user_id();
  if v_admin_id is null or not (select app.is_admin()) then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'ไม่มีสิทธิ์เข้าถึง';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if v_order.id is null then
    raise exception using errcode = 'P0001', message = 'NOT_FOUND', detail = 'ไม่พบออเดอร์';
  end if;

  if v_order.status in ('completed', 'refunded', 'cancelled', 'picked_up') then
    raise exception using errcode = 'P0001', message = 'INVALID_STATE', detail = 'ไม่สามารถยกเลิกออเดอร์ในสถานะนี้ได้';
  end if;

  if to_regclass('public.payments') is not null then
    execute 'update public.payments set status = ''cancelled'' where order_id = $1 and status in (''pending'',''verifying'',''manual_review'')' using v_order.id;
  end if;

  if v_order.status = 'awaiting_payment' then
    for v_item in select * from public.order_items where order_id = v_order.id
    loop
      perform set_config('plk.stock_reason', 'order_release', true);
      perform set_config('plk.stock_order_id', v_order.id::text, true);
      perform set_config('plk.stock_order_item_id', v_item.id::text, true);
      update public.products set stock = stock + v_item.qty where id = v_item.product_id;
      perform set_config('plk.stock_reason', '', true);
      perform set_config('plk.stock_order_id', '', true);
      perform set_config('plk.stock_order_item_id', '', true);
    end loop;

    update public.orders set status = 'cancelled', cancelled_at = now(), cancel_reason = p_reason where id = v_order.id;

    -- V3: ปลดคูปองของออเดอร์ที่ยังไม่ชำระ (คูปองกลับมาใช้ได้)
    perform app.release_coupon(v_order.id);

    perform app.write_audit(v_admin_id, 'admin', 'order.admin_cancelled', 'order', v_order.id::text, jsonb_build_object('reason', p_reason));
    return jsonb_build_object('order_id', v_order.id, 'status', 'cancelled', 'refunded_amount', v_order.refunded_amount);
  end if;

  -- C8: ออเดอร์ฟรี (total = 0, ชำระด้วยคูปองเต็มจำนวน) — ไม่มีเงินคืนและไม่สร้าง refund_requests
  --     ⇒ คืนสต็อก (ตามที่เหลือ) + ยกเลิกออเดอร์ + ออกคูปองทดแทนมูลค่าที่เหลือของคูปอง + แจ้งเตือน
  if v_order.total_amount = 0 then
    if p_restock then
      for v_item in
        select * from public.order_items where order_id = v_order.id and qty - refunded_qty > 0
      loop
        update public.order_items set refunded_qty = qty where id = v_item.id;

        perform set_config('plk.stock_reason', 'refund_restock', true);
        perform set_config('plk.stock_order_id', v_order.id::text, true);
        perform set_config('plk.stock_order_item_id', v_item.id::text, true);
        update public.products
          set stock = stock + (v_item.qty - v_item.refunded_qty),
              sold = greatest(sold - (v_item.qty - v_item.refunded_qty), 0)
          where id = v_item.product_id;
        perform set_config('plk.stock_reason', '', true);
        perform set_config('plk.stock_order_id', '', true);
        perform set_config('plk.stock_order_item_id', '', true);
      end loop;
    end if;

    update public.orders set status = 'cancelled', cancelled_at = now(), cancel_reason = p_reason where id = v_order.id;

    -- มูลค่าคูปองทดแทน = มูลค่าที่ใช้ในออเดอร์ − ส่วนที่เคยคืนไปแล้ว (กรณีเคลมบางส่วนมาก่อน)
    v_free_remaining := v_order.coupon_discount_amount - v_order.refunded_amount;
    if v_free_remaining > 0 then
      select coalesce(s.coupon_valid_days, 30) into v_free_valid_days from public.system_settings s where s.id = 1;

      v_free_coupon_id := app.issue_coupon(v_order.user_id, v_free_remaining, coalesce(v_free_valid_days, 30), v_admin_id, null,
        'คูปองทดแทนจากการยกเลิกออเดอร์ฟรี');

      select c.code, c.expires_at into v_free_code, v_free_expires from public.coupons c where c.id = v_free_coupon_id;

      perform app.write_audit(v_admin_id, 'admin', 'coupon.issued', 'coupon', v_free_coupon_id::text,
        jsonb_build_object('order_id', v_order.id, 'amount', v_free_remaining, 'valid_days', coalesce(v_free_valid_days, 30)));

      perform app.enqueue_notification(
        v_order.user_id,
        'coupon_issued',
        'คุณได้รับคูปองส่วนลด',
        'ออเดอร์ ' || coalesce(v_order.order_no, '#' || v_order.id::text) || ' ถูกยกเลิก — คูปอง ฿' ||
          to_char(v_free_remaining, 'FM999,999,990.00') || ' ใช้ได้ถึง ' || to_char(v_free_expires at time zone 'Asia/Bangkok', 'DD/MM/YYYY'),
        jsonb_build_object('route', '/coupons'),
        'coupon:' || v_free_coupon_id::text
      );
    end if;

    perform app.enqueue_notification(
      v_order.user_id,
      'refund_decided',
      'ออเดอร์ถูกยกเลิก',
      'ออเดอร์ ' || coalesce(v_order.order_no, '#' || v_order.id::text) || ' ถูกยกเลิกโดยทีมงาน ดูรายละเอียดในแอป',
      jsonb_build_object('route', '/order/track/' || v_order.id::text, 'order_id', v_order.id::text),
      'cancel:' || v_order.id::text
    );

    perform app.write_audit(v_admin_id, 'admin', 'order.admin_cancelled', 'order', v_order.id::text,
      jsonb_build_object('reason', p_reason, 'free_order', true, 'restock', p_restock, 'replacement_coupon_id', v_free_coupon_id));

    return jsonb_build_object('order_id', v_order.id, 'status', 'cancelled', 'refunded_amount', v_order.refunded_amount,
      'coupon', case when v_free_coupon_id is null then null
        else jsonb_build_object('id', v_free_coupon_id, 'code', v_free_code, 'amount', v_free_remaining, 'expires_at', v_free_expires) end);
  end if;

  -- paid / shipped / ready_for_pickup / unclaimed: คืนเงินเต็มจำนวนที่เหลือ + (ถ้า p_restock) คืนสต็อกทุกรายการที่ยังไม่ถูกคืน
  -- (คูปองไม่คืนเมื่อออเดอร์ชำระแล้ว — ตามนโยบาย A13)
  v_remaining := v_order.total_amount - v_order.refunded_amount;

  if p_restock then
    select coalesce(jsonb_agg(jsonb_build_object('order_item_id', oi.id, 'qty', oi.qty - oi.refunded_qty)), '[]'::jsonb)
      into v_restock_items
    from public.order_items oi
    where oi.order_id = v_order.id and oi.qty - oi.refunded_qty > 0;
  end if;

  insert into public.refund_requests (
    order_id, user_id, status, reason, requested_amount, approved_amount, refund_method,
    restock_items, requested_by, decided_by, decided_at, admin_note
  ) values (
    v_order.id, v_order.user_id, 'approved', coalesce(p_reason, 'แอดมินยกเลิกออเดอร์'), v_remaining, v_remaining, 'wallet',
    v_restock_items, v_admin_id, v_admin_id, now(), p_reason
  ) returning id into v_refund_id;

  perform app.apply_refund(v_order.id, v_refund_id, v_remaining, 'wallet', v_restock_items, v_admin_id);

  perform app.write_audit(v_admin_id, 'admin', 'order.admin_cancelled', 'order', v_order.id::text,
    jsonb_build_object('reason', p_reason, 'refunded_amount', v_remaining));

  select status, refunded_amount into v_order.status, v_order.refunded_amount from public.orders where id = v_order.id;

  return jsonb_build_object('order_id', v_order.id, 'status', v_order.status, 'refunded_amount', v_order.refunded_amount);
end;
$$;

comment on function public.admin_cancel_order(int, text, boolean) is 'แอดมินยกเลิกออเดอร์ (ก่อนชำระ=ยกเลิกและปลดคูปอง, หลังชำระ=คืนเงินเต็มจำนวนที่เหลือเข้ากระเป๋า; picked_up ใช้การขอคืนเงินแทน)';
revoke all on function public.admin_cancel_order(int, text, boolean) from public, anon, authenticated;
grant execute on function public.admin_cancel_order(int, text, boolean) to authenticated;

-- ----------------------------------------------------------------------------
-- 7. svc_expire_stale_orders — REPLACED
--    ฐาน = 20261010001100_security_hardening.sql (รวม reset payment verifying)
--    + ปลดคูปองของออเดอร์ที่ถูกยกเลิกเพราะหมดเวลาชำระเงิน
-- ----------------------------------------------------------------------------
create or replace function public.svc_expire_stale_orders()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payments_expired integer := 0;
  v_verifying_reset integer := 0;
  v_orders_cancelled integer := 0;
  v_grace_minutes integer;
  v_order record;
  v_item record;
begin
  select coalesce(payment_grace_minutes, 15) into v_grace_minutes from public.system_settings where id = 1;

  if to_regclass('public.payments') is not null then
    execute $q$
      update public.payments
      set status = 'expired'
      where status = 'pending' and expires_at + ($1 || ' minutes')::interval < now()
    $q$ using v_grace_minutes;
    get diagnostics v_payments_expired = row_count;

    -- SECURITY FIX (#4c): payment ที่ค้างอยู่ใน 'verifying' นานเกิน 5 นาที
    -- (ปรกติ svc_payment_begin_verify + payment-slip-verify ควรจบไว ๆ ภายใน
    -- วินาที) แปลว่า Edge Function ล้มกลางทางหลัง CAS แล้วไม่ได้
    -- rollback_attempt — reset กลับเป็น pending (ไม่หักจำนวนครั้งที่พยายาม
    -- เพิ่ม เพราะไม่รู้ผลจริง) เพื่อไม่ให้ค้างตรวจสลิปไม่ได้ตลอดไป
    update public.payments
       set status = 'pending', updated_at = now()
     where status = 'verifying' and updated_at < now() - interval '5 minutes';
    get diagnostics v_verifying_reset = row_count;
  end if;

  for v_order in
    select * from public.orders
    where status = 'awaiting_payment'
      and payment_due_at is not null
      and payment_due_at + (v_grace_minutes || ' minutes')::interval < now()
      and (
        to_regclass('public.payments') is null
        or not exists (
          select 1 from public.payments pay
          where pay.order_id = orders.id and pay.status in ('verifying', 'manual_review')
        )
      )
    for update
  loop
    for v_item in select * from public.order_items where order_id = v_order.id
    loop
      perform set_config('plk.stock_reason', 'order_release', true);
      perform set_config('plk.stock_order_id', v_order.id::text, true);
      perform set_config('plk.stock_order_item_id', v_item.id::text, true);
      update public.products set stock = stock + v_item.qty where id = v_item.product_id;
      perform set_config('plk.stock_reason', '', true);
      perform set_config('plk.stock_order_id', '', true);
      perform set_config('plk.stock_order_item_id', '', true);
    end loop;

    update public.orders set status = 'cancelled', cancelled_at = now(), cancel_reason = 'หมดเวลาชำระเงิน' where id = v_order.id;

    -- V3: ปลดคูปองของออเดอร์ที่หมดเวลาชำระ
    perform app.release_coupon(v_order.id);

    v_orders_cancelled := v_orders_cancelled + 1;
  end loop;

  perform app.write_audit(null, 'system', 'order.expired_batch', null, null,
    jsonb_build_object('payments_expired', v_payments_expired, 'verifying_reset', v_verifying_reset, 'orders_cancelled', v_orders_cancelled));

  return jsonb_build_object('payments_expired', v_payments_expired, 'verifying_reset', v_verifying_reset, 'orders_cancelled', v_orders_cancelled);
end;
$$;

comment on function public.svc_expire_stale_orders() is 'service-only (cron plk_expire_orders): หมดเวลาชำระเงิน -> ยกเลิกออเดอร์ + คืนสต็อก + ปลดคูปอง, ทำเครื่องหมาย payment ที่หมดเวลาแบบ expired, และ reset payment ที่ค้าง verifying เกิน 5 นาที';
revoke all on function public.svc_expire_stale_orders() from public, anon, authenticated;
grant execute on function public.svc_expire_stale_orders() to service_role;

-- ----------------------------------------------------------------------------
-- 8. upsert_shipment — REPLACED
--    + ออเดอร์ที่ไม่ใช่การจัดส่ง (รับที่โรงเรียน) ⇒ WRONG_FULFILLMENT
-- ----------------------------------------------------------------------------
create or replace function public.upsert_shipment(
  p_order_id integer,
  p_carrier_code text,
  p_tracking_no text,
  p_shop_id integer default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_uid integer := app.current_user_id();
  v_is_admin boolean := app.is_admin();
  v_order record;
  v_shop_id integer;
  v_carrier record;
  v_conflict record;
  v_existing record;
  v_shipment_id bigint;
  v_group record;
  v_all_shipped boolean;
  v_new_status text;
begin
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'NOT_AUTHENTICATED', detail = 'กรุณาเข้าสู่ระบบ';
  end if;

  select o.* into v_order from public.orders o where o.id = p_order_id for update;
  if v_order is null then
    raise exception using errcode = 'P0001', message = 'NOT_FOUND', detail = 'ไม่พบคำสั่งซื้อ';
  end if;
  if v_order.fulfillment_method <> 'shipping' then
    raise exception using errcode = 'P0001', message = 'WRONG_FULFILLMENT', detail = 'ออเดอร์นี้ไม่ใช่วิธีรับสินค้าแบบจัดส่งพัสดุ';
  end if;
  if v_order.status not in ('paid', 'shipped') then
    raise exception using errcode = 'P0001', message = 'INVALID_STATE', detail = 'คำสั่งซื้อนี้ยังไม่พร้อมจัดส่ง หรือจัดส่งไปแล้ว';
  end if;

  if v_is_admin then
    v_shop_id := p_shop_id;
  else
    v_shop_id := app.current_shop_id();
    if v_shop_id is null then
      raise exception using errcode = 'P0001', message = 'SHOP_NOT_APPROVED', detail = 'ร้านค้าของคุณยังไม่ได้รับการอนุมัติ';
    end if;
    if not exists (
      select 1 from public.order_items oi where oi.order_id = p_order_id and oi.shop_id = v_shop_id
    ) then
      raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'คุณไม่มีสินค้าในคำสั่งซื้อนี้';
    end if;
  end if;

  select c.* into v_carrier from public.carriers c where c.code = p_carrier_code;
  if v_carrier is null or not v_carrier.is_enabled then
    raise exception using errcode = 'P0001', message = 'CARRIER_DISABLED', detail = 'ผู้ให้บริการขนส่งนี้ยังไม่พร้อมใช้งาน';
  end if;

  if p_tracking_no is null or p_tracking_no !~ '^[A-Za-z0-9-]{6,40}$' then
    raise exception using errcode = 'P0001', message = 'TRACKING_INVALID', detail = 'เลขพัสดุไม่ถูกต้อง';
  end if;

  select s.* into v_conflict
  from public.shipments s
  where s.carrier_code = p_carrier_code
    and s.tracking_no = p_tracking_no
    and not (s.order_id = p_order_id and s.shop_id is not distinct from v_shop_id)
  limit 1;

  if v_conflict is not null then
    raise exception using errcode = 'P0001', message = 'TRACKING_IN_USE', detail = 'เลขพัสดุนี้ถูกใช้โดยคำสั่งซื้ออื่นแล้ว';
  end if;

  select s.* into v_existing
  from public.shipments s
  where s.order_id = p_order_id and s.shop_id is not distinct from v_shop_id
  for update;

  if v_existing is null then
    insert into public.shipments (order_id, shop_id, carrier_code, tracking_no, status, created_by)
    values (p_order_id, v_shop_id, p_carrier_code, p_tracking_no, 'pending', v_uid)
    returning id into v_shipment_id;
  else
    v_shipment_id := v_existing.id;
    if v_existing.carrier_code is distinct from p_carrier_code
       or v_existing.tracking_no is distinct from p_tracking_no then
      delete from public.shipment_events where shipment_id = v_existing.id;
      update public.shipments
        set carrier_code = p_carrier_code,
            tracking_no = p_tracking_no,
            status = 'pending',
            last_event_at = null,
            last_polled_at = null,
            delivered_at = null,
            updated_at = now()
        where id = v_existing.id;
    end if;
  end if;

  v_all_shipped := true;
  for v_group in
    select distinct oi.shop_id as grp_shop_id from public.order_items oi where oi.order_id = p_order_id
  loop
    if not exists (
      select 1 from public.shipments s2
      where s2.order_id = p_order_id and s2.shop_id is not distinct from v_group.grp_shop_id
    ) then
      v_all_shipped := false;
      exit;
    end if;
  end loop;

  v_new_status := v_order.status;
  if v_order.status = 'paid' and (v_all_shipped or (v_is_admin and p_shop_id is null)) then
    update public.orders
      set status = 'shipped', shipped_at = now(), updated_at = now()
      where id = p_order_id;
    v_new_status := 'shipped';
  end if;

  begin
    perform app.write_audit(
      v_uid,
      case when v_is_admin then 'admin' else 'user' end,
      'shipment.upserted',
      'shipment',
      v_shipment_id::text,
      jsonb_build_object('order_id', p_order_id, 'shop_id', v_shop_id, 'carrier_code', p_carrier_code, 'tracking_no', p_tracking_no),
      null
    );
  exception when undefined_function then
    -- VERIFY: app.write_audit(...) exact signature is defined by BE-1 (migration #2);
    -- swallow so a signature mismatch never blocks the shipment update itself.
    null;
  end;

  return jsonb_build_object('shipment_id', v_shipment_id, 'order_status', v_new_status);
end;
$fn$;

comment on function public.upsert_shipment(integer, text, text, integer) is 'ผู้ขาย/แอดมินกรอกหรือแก้เลขพัสดุของออเดอร์จัดส่ง (ออเดอร์รับที่โรงเรียนใช้ไม่ได้)';
revoke all on function public.upsert_shipment(integer, text, text, integer) from public, anon;
grant execute on function public.upsert_shipment(integer, text, text, integer) to authenticated;

commit;
