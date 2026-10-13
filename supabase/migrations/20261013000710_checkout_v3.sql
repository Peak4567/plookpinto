-- ============================================================================
-- Migration: 20261013000710_checkout_v3.sql  (V3 M7b, package BE-5 "Checkout & seller views")
-- วันที่: 2026-10-13
--
-- เนื้อหา (ตาม supabase/DESIGN-V3.md C.6 แถว [M7b], A3, A5, A13, A17, F.1):
--   - drop function if exists public.create_order_v2(jsonb, text, text, uuid)  (signature เดิม 4 อาร์กิวเมนต์)
--   - public.create_order_v2(p_items, p_promo_code, p_payment_method, p_client_request_id,
--       p_coupon_code, p_fulfillment_method)  (replaced: คัดลอกนิยาม V2 จาก
--       20261010000500_orders_wallet_refunds.sql — ไม่มี migration ถัดมาแก้ไขฟังก์ชันนี้ —
--       แล้วเปลี่ยนเฉพาะตาม C.6 ตามลำดับขั้น (1)–(11))
--
-- ลำดับการทำงาน (C.6, ตรงตามเอกสาร):
--   auth → ตรวจ payment method → (1) idempotent replay → (2) CONSENT_REQUIRED →
--   maintenance → (3) ORDERS_PAUSED (admin ผ่านได้) → ตรวจรายการสินค้า →
--   (4) fulfillment method → (5) ADDRESS_REQUIRED (เฉพาะ shipping) / ที่อยู่รับ (pickup) →
--   ล็อกและตรวจสินค้า → (6) PICKUP_FULL → ราคา/โปรโมชัน → (7) คูปอง (row lock) →
--   (8) insert ออเดอร์ (total = 0 ⇒ payment_method 'free') → (9) ผูกคูปองแบบ atomic →
--   (10) wallet/free ⇒ paid + sold + assign_pickup_slot → (11) promptpay ⇒ awaiting_payment
--
-- ความปลอดภัย: definer + set search_path = '' + schema-qualified ทั้งหมด,
-- grant execute ให้ authenticated เท่านั้น, ไม่มีการเขียนตรงจาก client
--
-- Dependencies: M2 (app.consents_ok), M4 (system_settings V3 columns, app.bkk_today),
--   M6 (public.coupons), M7 (app.next_pickup_slot, app.assign_pickup_slot,
--   orders V3 columns / payment_method 'free' / status ใหม่)
--
-- Idempotent: drop if exists + create or replace + grant/revoke ซ้ำได้
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 0. ลบ signature เดิม (4 อาร์กิวเมนต์) ไม่เช่นนั้น PostgREST แยกไม่ออก
-- ----------------------------------------------------------------------------
drop function if exists public.create_order_v2(jsonb, text, text, uuid);

-- ----------------------------------------------------------------------------
-- 1. public.create_order_v2 (V3)
-- ----------------------------------------------------------------------------
create or replace function public.create_order_v2(
  p_items jsonb,
  p_promo_code text default null,
  p_payment_method text default 'wallet',
  p_client_request_id uuid default null,
  p_coupon_code text default null,
  p_fulfillment_method text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid integer;
  v_user record;
  v_settings record;
  v_existing_order record;
  v_item jsonb;
  v_ids integer[];
  v_count integer;
  v_product record;
  v_price numeric(12,2);
  v_subtotal numeric(12,2) := 0;
  v_discount numeric(12,2) := 0;
  v_coupon record;
  v_coupon_id uuid := null;
  v_coupon_discount numeric(12,2) := 0;
  v_total numeric(12,2);
  v_promo record;
  v_fulfillment text;
  v_shipping_address text;
  v_order_id integer;
  v_order_no text;
  v_status text;
  v_payment_method text;
  v_payment_due_at timestamptz;
  v_timeout_minutes integer;
  v_my_shop_id integer;
  v_oi_id integer;
  v_unavailable_names text;
  v_next_date date;
begin
  -- ---- auth ---------------------------------------------------------------
  v_uid := app.current_user_id();
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'NOT_AUTHENTICATED', detail = 'กรุณาเข้าสู่ระบบ';
  end if;

  if p_payment_method not in ('wallet', 'promptpay') then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'ช่องทางชำระเงินไม่ถูกต้อง';
  end if;

  -- ---- (1) idempotency: ถ้าเคยสร้างด้วย client_request_id นี้แล้ว คืนออเดอร์เดิม ----
  if p_client_request_id is not null then
    select * into v_existing_order from public.orders
    where user_id = v_uid and client_request_id = p_client_request_id;
    if v_existing_order.id is not null then
      return jsonb_build_object('order', jsonb_build_object(
        'id', v_existing_order.id,
        'order_no', v_existing_order.order_no,
        'status', v_existing_order.status,
        'subtotal', v_existing_order.subtotal,
        'discount_amount', v_existing_order.discount_amount,
        'coupon_discount_amount', v_existing_order.coupon_discount_amount,
        'total_amount', v_existing_order.total_amount,
        'payment_method', v_existing_order.payment_method,
        'payment_due_at', v_existing_order.payment_due_at,
        'fulfillment_method', v_existing_order.fulfillment_method,
        'pickup_date', case when v_existing_order.status = 'paid' and v_existing_order.pickup_date is not null
                            then to_char(v_existing_order.pickup_date, 'YYYY-MM-DD') end,
        'pickup_code', case when v_existing_order.status = 'paid' then v_existing_order.pickup_code end
      ));
    end if;
  end if;

  -- ---- (2) ต้องยอมรับเอกสารปัจจุบันก่อน ----------------------------------
  if not app.consents_ok(v_uid) then
    raise exception using errcode = 'P0001', message = 'CONSENT_REQUIRED',
      detail = 'กรุณายอมรับเงื่อนไขการใช้งานและนโยบายความเป็นส่วนตัวก่อนดำเนินการ';
  end if;

  if exists (select 1 from public.system_settings where id = 1 and coalesce(is_maintenance_mode, false) and not (select app.is_admin())) then
    raise exception using errcode = 'P0001', message = 'MAINTENANCE_MODE', detail = 'ระบบอยู่ระหว่างปรับปรุง กรุณาลองใหม่อีกครั้ง';
  end if;

  select * into v_settings from public.system_settings where id = 1;

  -- ---- (3) ปิดรับออเดอร์ใหม่ชั่วคราว (แอดมินผ่านได้) ----------------------
  if coalesce(v_settings.orders_paused, false) and not (select app.is_admin()) then
    raise exception using errcode = 'P0001', message = 'ORDERS_PAUSED',
      detail = coalesce(nullif(trim(v_settings.orders_paused_message), ''), 'ขณะนี้ปิดรับออเดอร์ใหม่ชั่วคราว');
  end if;

  -- ---- ตรวจรายการสินค้า (เหมือน V2) ---------------------------------------
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception using errcode = 'P0001', message = 'CART_EMPTY', detail = 'ตะกร้าสินค้าว่าง';
  end if;
  if jsonb_array_length(p_items) > 50 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'สั่งซื้อได้ไม่เกิน 50 รายการต่อออเดอร์';
  end if;

  select array_agg((i->>'product_id')::integer) into v_ids from jsonb_array_elements(p_items) i;
  select count(distinct x) into v_count from unnest(v_ids) x;
  if v_count <> array_length(v_ids, 1) then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'มีสินค้าซ้ำกันในรายการสั่งซื้อ';
  end if;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    if (v_item->>'qty')::integer is null or (v_item->>'qty')::integer < 1 or (v_item->>'qty')::integer > 999 then
      raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'จำนวนสินค้าต้องอยู่ระหว่าง 1 ถึง 999';
    end if;
  end loop;

  -- ---- (4) วิธีรับสินค้า ---------------------------------------------------
  if p_fulfillment_method is null then
    v_fulfillment := case when v_settings.shipping_enabled then 'shipping' else 'pickup' end;
  elsif p_fulfillment_method in ('shipping', 'pickup') then
    v_fulfillment := p_fulfillment_method;
  else
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'วิธีรับสินค้าไม่ถูกต้อง';
  end if;

  if (v_fulfillment = 'shipping' and not v_settings.shipping_enabled)
     or (v_fulfillment = 'pickup' and not v_settings.pickup_enabled) then
    raise exception using errcode = 'P0001', message = 'FULFILLMENT_DISABLED', detail = 'วิธีรับสินค้านี้ยังไม่เปิดให้บริการ';
  end if;

  -- ---- (5) ที่อยู่: shipping ต้องมีที่อยู่ / pickup ใช้สถานที่รับของ -------
  select * into v_user from public.users where id = v_uid;
  if v_fulfillment = 'shipping' then
    if v_user.house_number is null or v_user.sub_district is null or v_user.district is null or v_user.province is null then
      raise exception using errcode = 'P0001', message = 'ADDRESS_REQUIRED', detail = 'กรุณาเพิ่มที่อยู่จัดส่งก่อนทำการสั่งซื้อ';
    end if;
    v_shipping_address := concat_ws(' ',
      'บ้านเลขที่ ' || v_user.house_number,
      case when v_user.village is not null then 'หมู่บ้าน ' || v_user.village end,
      case when v_user.soi is not null then 'ซอย ' || v_user.soi end,
      case when v_user.road is not null then 'ถนน ' || v_user.road end,
      'ตำบล' || v_user.sub_district,
      'อำเภอ' || v_user.district,
      'จังหวัด' || v_user.province,
      v_user.postal_code
    );
  else
    v_shipping_address := v_settings.pickup_location_text;
  end if;

  v_my_shop_id := app.current_shop_id();

  -- ล็อกสินค้าทุกแถวตามลำดับ id เพื่อกัน deadlock
  for v_product in
    select * from public.products where id = any(v_ids) order by id for update
  loop
    if v_product.status <> 'อนุมัติ' or v_product.stock < 0 then
      v_unavailable_names := coalesce(v_unavailable_names || ', ', '') || v_product.name;
    end if;
  end loop;

  if v_unavailable_names is not null then
    raise exception using errcode = 'P0001', message = 'PRODUCT_UNAVAILABLE', detail = ('สินค้าต่อไปนี้ไม่พร้อมขาย: ' || v_unavailable_names);
  end if;

  if (select count(*) from public.products where id = any(v_ids)) <> array_length(v_ids, 1) then
    raise exception using errcode = 'P0001', message = 'PRODUCT_UNAVAILABLE', detail = 'พบสินค้าที่ไม่มีอยู่ในระบบ';
  end if;

  if v_my_shop_id is not null and exists (select 1 from public.products where id = any(v_ids) and shop_id = v_my_shop_id) then
    raise exception using errcode = 'P0001', message = 'CANNOT_BUY_OWN_PRODUCT', detail = 'ไม่สามารถสั่งซื้อสินค้าของร้านตัวเองได้';
  end if;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    select * into v_product from public.products where id = (v_item->>'product_id')::integer;
    if v_product.stock < (v_item->>'qty')::integer then
      raise exception using errcode = 'P0001', message = 'OUT_OF_STOCK', detail = format('สินค้า "%s" มีสต็อกไม่พอ', v_product.name);
    end if;
  end loop;

  -- ---- (6) รับที่โรงเรียน: ต้องมีรอบว่างภายในขอบเขตล่วงหน้า ----------------
  if v_fulfillment = 'pickup' then
    v_next_date := app.next_pickup_slot(now(), false);
    if v_next_date is null or v_next_date > app.bkk_today() + v_settings.pickup_max_advance_days then
      raise exception using errcode = 'P0001', message = 'PICKUP_FULL', detail = 'ขณะนี้ไม่มีรอบรับสินค้าว่างในช่วงที่เปิดให้จอง';
    end if;
  end if;

  -- คำนวณราคา (ใช้ sale_price ถ้ามี)
  for v_item in select * from jsonb_array_elements(p_items)
  loop
    select * into v_product from public.products where id = (v_item->>'product_id')::integer;
    v_price := coalesce(v_product.sale_price, v_product.price);
    v_subtotal := v_subtotal + (v_price * (v_item->>'qty')::integer);
  end loop;

  if p_promo_code is not null and length(trim(p_promo_code)) > 0 then
    select * into v_promo from public.promo_codes
    where upper(code) = upper(trim(p_promo_code)) and is_active
      and (expires_at is null or expires_at > now());
    if v_promo.code is null then
      raise exception using errcode = 'P0001', message = 'PROMO_INVALID', detail = 'โค้ดส่วนลดไม่ถูกต้องหรือหมดอายุแล้ว';
    end if;
    if v_subtotal < v_promo.min_order_amount then
      raise exception using errcode = 'P0001', message = 'PROMO_MIN_NOT_MET', detail = format('ยอดสั่งซื้อขั้นต่ำ ฿%s จึงจะใช้โค้ดนี้ได้', v_promo.min_order_amount);
    end if;
    v_discount := case when v_promo.discount_type = 'percent'
      then round(v_subtotal * v_promo.discount_value / 100, 2)
      else v_promo.discount_value end;
    v_discount := least(v_discount, v_subtotal);
  end if;

  v_total := greatest(v_subtotal - v_discount, 0);

  -- ---- (7) คูปอง: ล็อกแถวคูปองก่อนคำนวณยอด --------------------------------
  if p_coupon_code is not null and length(trim(p_coupon_code)) > 0 then
    select * into v_coupon from public.coupons
    where upper(code) = upper(trim(p_coupon_code))
    for update;

    if v_coupon.id is null or v_coupon.owner_user_id <> v_uid or v_coupon.voided_at is not null then
      raise exception using errcode = 'P0001', message = 'COUPON_INVALID', detail = 'ไม่พบคูปองนี้';
    end if;
    if v_coupon.used_order_id is not null then
      raise exception using errcode = 'P0001', message = 'COUPON_USED', detail = 'คูปองนี้ถูกใช้ไปแล้ว';
    end if;
    if v_coupon.expires_at <= now() then
      raise exception using errcode = 'P0001', message = 'COUPON_EXPIRED', detail = 'คูปองหมดอายุแล้ว';
    end if;

    -- มูลค่าเกินยอดที่ต้องชำระจะถูกตัดทิ้ง (ไม่ทอนเงิน)
    v_coupon_discount := least(v_coupon.amount, v_total);
    v_coupon_id := v_coupon.id;
  end if;

  v_total := v_total - v_coupon_discount;

  -- ---- (8) ช่องทางชำระเงิน: ยอด 0 ⇒ 'free' (ไม่หักกระเป๋า ไม่มี QR) ----------
  if v_total = 0 then
    v_payment_method := 'free';
    v_status := 'awaiting_payment'; -- ยืนยันเป็น paid ในขั้น (10)
    v_payment_due_at := null;
  elsif p_payment_method = 'promptpay' then
    if not exists (select 1 from public.payment_settings where id = 1 and promptpay_enabled) then
      raise exception using errcode = 'P0001', message = 'PROMPTPAY_DISABLED', detail = 'ยังไม่เปิดใช้งานการชำระด้วยพร้อมเพย์';
    end if;
    select coalesce(payment_timeout_minutes, 30) into v_timeout_minutes from public.system_settings where id = 1;
    v_payment_method := 'promptpay';
    v_status := 'awaiting_payment';
    v_payment_due_at := now() + (v_timeout_minutes || ' minutes')::interval;
  else
    v_payment_method := 'wallet';
    v_status := 'awaiting_payment'; -- จะถูกยืนยันเป็น paid ด้านล่างหลังตัดเงินสำเร็จ
    v_payment_due_at := null;
  end if;

  insert into public.orders (
    user_id, order_no, status, subtotal, discount_amount, total_amount,
    shipping_address, payment_method, payment_due_at, client_request_id, created_at,
    fulfillment_method, coupon_id, coupon_discount_amount
  ) values (
    v_uid,
    'ORD' || to_char(now() at time zone 'Asia/Bangkok', 'YYMMDD') || '-' || lpad(nextval('public.order_no_seq')::text, 6, '0'),
    v_status, v_subtotal, v_discount, v_total,
    v_shipping_address, v_payment_method, v_payment_due_at, p_client_request_id, now(),
    v_fulfillment, v_coupon_id, v_coupon_discount
  ) returning id, order_no into v_order_id, v_order_no;

  -- ---- (9) ผูกคูปองกับออเดอร์แบบ atomic (ไม่ใช้ซ้ำ / ไม่ผูกคูปองที่ถูกยกเลิก) ----
  if v_coupon_id is not null then
    update public.coupons
      set used_order_id = v_order_id, used_at = now()
      where id = v_coupon_id and used_order_id is null and voided_at is null;
    if not found then
      raise exception using errcode = 'P0001', message = 'COUPON_USED', detail = 'คูปองนี้ถูกใช้ไปแล้ว';
    end if;
  end if;

  -- ตัดสต็อกทันที (order_reserve) ทั้งสองช่องทางชำระเงิน + สร้าง order_items
  for v_item in select * from jsonb_array_elements(p_items)
  loop
    select * into v_product from public.products where id = (v_item->>'product_id')::integer;
    v_price := coalesce(v_product.sale_price, v_product.price);

    -- legacy snapshot columns (product_name, image_url) ต้องมีค่า (NOT NULL ใน schema เดิม)
    insert into public.order_items (order_id, product_id, shop_id, qty, price, subtotal, product_name, image_url)
    values (v_order_id, v_product.id, v_product.shop_id, (v_item->>'qty')::integer, v_price, v_price * (v_item->>'qty')::integer, v_product.name, v_product.image_url)
    returning id into v_oi_id;

    perform set_config('plk.stock_reason', 'order_reserve', true);
    perform set_config('plk.stock_order_id', v_order_id::text, true);
    perform set_config('plk.stock_order_item_id', v_oi_id::text, true);

    update public.products set stock = stock - (v_item->>'qty')::integer where id = v_product.id;

    perform set_config('plk.stock_reason', '', true);
    perform set_config('plk.stock_order_id', '', true);
    perform set_config('plk.stock_order_item_id', '', true);
  end loop;

  -- ---- (10) wallet / free ⇒ paid ทันที ---------------------------------------
  if v_payment_method = 'wallet' then
    perform app.wallet_apply(v_uid, v_total, 'debit', 'ชำระค่าสินค้า', 'order', v_order_id::text, v_uid);
  end if;

  if v_payment_method in ('wallet', 'free') then
    update public.orders set status = 'paid', paid_at = now() where id = v_order_id;

    update public.products p set sold = p.sold + oi.qty
    from public.order_items oi
    where oi.order_id = v_order_id and oi.product_id = p.id;

    if v_fulfillment = 'pickup' then
      perform app.assign_pickup_slot(v_order_id, now());
    end if;
  end if;
  -- (11) promptpay: คงสถานะ awaiting_payment; ยอด QR = total_amount หลังหักคูปอง

  perform app.write_audit(v_uid, 'user', 'order.created', 'order', v_order_id::text,
    jsonb_build_object('order_no', v_order_no, 'total_amount', v_total, 'payment_method', v_payment_method,
                       'fulfillment_method', v_fulfillment, 'coupon_discount', v_coupon_discount));

  select * into v_existing_order from public.orders where id = v_order_id;

  return jsonb_build_object('order', jsonb_build_object(
    'id', v_existing_order.id,
    'order_no', v_existing_order.order_no,
    'status', v_existing_order.status,
    'subtotal', v_existing_order.subtotal,
    'discount_amount', v_existing_order.discount_amount,
    'coupon_discount_amount', v_existing_order.coupon_discount_amount,
    'total_amount', v_existing_order.total_amount,
    'payment_method', v_existing_order.payment_method,
    'payment_due_at', v_existing_order.payment_due_at,
    'fulfillment_method', v_existing_order.fulfillment_method,
    'pickup_date', case when v_existing_order.status = 'paid' and v_existing_order.pickup_date is not null
                        then to_char(v_existing_order.pickup_date, 'YYYY-MM-DD') end,
    'pickup_code', case when v_existing_order.status = 'paid' then v_existing_order.pickup_code end
  ));
end;
$$;

comment on function public.create_order_v2(jsonb, text, text, uuid, text, text) is
  'สร้างออเดอร์ใหม่ (V3): ล็อกสต็อก/ราคาฝั่งเซิร์ฟเวอร์, idempotent ด้วย client_request_id, ตรวจยินยอม/ปิดรับออเดอร์, วิธีรับ shipping|pickup, คูปองแบบ atomic, ยอด 0 = free';

revoke all on function public.create_order_v2(jsonb, text, text, uuid, text, text) from public, anon;
grant execute on function public.create_order_v2(jsonb, text, text, uuid, text, text) to authenticated;

commit;
