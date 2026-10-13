-- ============================================================================
-- Migration: coupons (V3 M6, package BE-3)
-- วันที่: 2026-10-13
--
-- เนื้อหา (ตาม supabase/DESIGN-V3.md ส่วน A13, B.9, C.0, C.4, C.5, F.1)
-- -----------------------------------------------------------------------
--   - public.coupons (ใหม่) + RLS + index + constraints
--   - public.refund_requests.refund_method CHECK ขยายเป็น ('wallet','manual_transfer','coupon')
--   - app.issue_coupon / app.release_coupon (ภายใน)
--   - RPCs: list_my_coupons, admin_issue_coupon, admin_list_coupons, admin_void_coupon
--   - แทนที่ (replace) app.apply_refund และ public.admin_decide_refund
--     โดยคัดลอกนิยามล่าสุดจาก 20261010000500_orders_wallet_refunds.sql
--     (ไม่มี migration ถัดมาที่แก้ทั้งสองฟังก์ชัน) และเปลี่ยนเฉพาะตาม C.5:
--       * รองรับ p_method = 'coupon' (ไม่เครดิตกระเป๋า เหมือน manual_transfer)
--       * approve + coupon ⇒ ออกคูปองให้ผู้ใช้ 1 ใบ
--       * ส่ง notification refund_decided (ทั้งอนุมัติและปฏิเสธ) และ coupon_issued
--     พฤติกรรมเส้นทาง wallet / manual_transfer / การคืนสต็อก ไม่เปลี่ยน
--
-- ต้องรันหลัง M4 (system_settings.coupon_valid_days) และ M5 (app.enqueue_notification)
--
-- Idempotent: ปลอดภัยที่จะรันซ้ำได้หลายครั้ง
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. public.coupons — คูปองส่วนลด (แยกจาก promo_codes)
-- ----------------------------------------------------------------------------
create table if not exists public.coupons (
  id uuid primary key default gen_random_uuid(),
  code text not null check (code ~ '^CP-[A-HJ-NP-Z2-9]{8}$'),
  owner_user_id integer not null references public.users(id),
  amount numeric(12,2) not null check (amount > 0 and amount <= 100000),
  expires_at timestamptz not null,
  used_order_id integer null references public.orders(id),
  used_at timestamptz null,
  issued_by integer null references public.users(id),
  refund_request_id uuid null references public.refund_requests(id),
  note text null,
  voided_at timestamptz null,
  void_reason text null,
  created_at timestamptz not null default now()
);

comment on table public.coupons is 'คูปองส่วนลดของผู้ใช้ (ออกโดยแอดมินหรือจากการอนุมัติคืนเงินแบบคูปอง) ใช้ได้ 1 ใบต่อ 1 ออเดอร์ ใช้ครั้งเดียว';
comment on column public.coupons.code is 'รหัสคูปอง รูปแบบ CP-XXXXXXXX (ไม่มี I O 0 1) ไม่ซ้ำ (ไม่สนตัวพิมพ์เล็กใหญ่)';
comment on column public.coupons.owner_user_id is 'เจ้าของคูปอง — ใช้ได้เฉพาะผู้ใช้คนนี้';
comment on column public.coupons.amount is 'มูลค่าคูปองเป็นบาท ถ้าเกินยอดที่ต้องชำระจะถูกตัดทิ้ง (ไม่ทอนเงิน)';
comment on column public.coupons.expires_at is 'เวลาหมดอายุคูปอง';
comment on column public.coupons.used_order_id is 'ออเดอร์ที่ใช้คูปองนี้ (NULL = ยังไม่ได้ใช้ หรือถูกปลดคืนเมื่อยกเลิกออเดอร์ที่ยังไม่ชำระ)';
comment on column public.coupons.used_at is 'เวลาที่ใช้คูปอง (คู่กับ used_order_id)';
comment on column public.coupons.issued_by is 'แอดมินที่ออกคูปอง (NULL = ระบบ)';
comment on column public.coupons.refund_request_id is 'คำขอคืนเงินที่เป็นต้นทางของคูปอง (ถ้ามาจากการคืนเงินแบบคูปอง)';
comment on column public.coupons.voided_at is 'เวลาที่แอดมินยกเลิกคูปอง (ยกเลิกแล้วใช้ไม่ได้)';
comment on column public.coupons.void_reason is 'เหตุผลการยกเลิกคูปอง';
comment on column public.coupons.id is 'รหัสคูปอง (uuid)';
comment on column public.coupons.note is 'หมายเหตุจากแอดมิน (ไม่เกิน 200 ตัวอักษร ตรวจใน RPC)';
comment on column public.coupons.created_at is 'เวลาที่ออกคูปอง';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.coupons'::regclass and conname = 'coupons_used_chk'
  ) then
    alter table public.coupons
      add constraint coupons_used_chk check ((used_order_id is null) = (used_at is null));
  end if;
end $$;

create unique index if not exists coupons_code_upper_key on public.coupons (upper(code));
create unique index if not exists coupons_used_order_key
  on public.coupons (used_order_id) where used_order_id is not null;
create index if not exists coupons_owner_created_idx on public.coupons (owner_user_id, created_at desc);

comment on index public.coupons_code_upper_key is 'รหัสคูปองต้องไม่ซ้ำ (ไม่สนตัวพิมพ์เล็กใหญ่)';
comment on index public.coupons_used_order_key is 'ออเดอร์หนึ่งใช้คูปองได้ไม่เกิน 1 ใบ';
comment on index public.coupons_owner_created_idx is 'ค้นคูปองของผู้ใช้เรียงตามวันที่ออก';

-- RLS: อ่านได้เฉพาะของตนเอง (หรือแอดมิน) — เขียนผ่าน RPC เท่านั้น
alter table public.coupons enable row level security;

drop policy if exists coupons_select_own on public.coupons;
create policy coupons_select_own on public.coupons
  for select
  using (owner_user_id = (select app.current_user_id()));

drop policy if exists coupons_select_admin on public.coupons;
create policy coupons_select_admin on public.coupons
  for select
  using ((select app.is_admin()));

revoke all on public.coupons from anon, authenticated;
grant select on public.coupons to authenticated;

-- ----------------------------------------------------------------------------
-- 1b. public.orders.refunded_amount — C8: ออเดอร์ฟรี (total_amount = 0) ขอเคลมด้วยคูปองได้
--     CHECK เดิม (V2) refunded <= total ทำให้เคลมออเดอร์ฟรีไม่ได้ ⇒ ผ่อนเฉพาะกรณี total = 0
--     เพดานจริง (มูลค่าคูปองที่ใช้) บังคับในฟังก์ชัน app.apply_refund / request_refund
--     (ไม่อ้าง coupon_discount_amount ที่ M7 เพิ่มทีหลังเพื่อให้ลำดับ migration ถูกต้อง)
-- ----------------------------------------------------------------------------
alter table public.orders drop constraint if exists orders_refunded_amount_chk;
alter table public.orders
  add constraint orders_refunded_amount_chk
  check (refunded_amount >= 0 and (refunded_amount <= total_amount or total_amount = 0));

comment on constraint orders_refunded_amount_chk on public.orders is 'ยอดคืนเงินต้องไม่ติดลบ และไม่เกินยอดออเดอร์ (ออเดอร์ฟรี total=0 เพดานอยู่ที่มูลค่าคูปองในฟังก์ชัน)';

-- ----------------------------------------------------------------------------
-- 2. public.refund_requests.refund_method — ขยาย CHECK ให้รองรับ 'coupon'
--    (ค้นหา CHECK เดิมด้วย catalog lookup เพราะชื่อที่ Postgres generate ให้ไม่แน่นอน)
-- ----------------------------------------------------------------------------
do $$
declare
  v_col_num smallint;
  v_con record;
begin
  select attnum into v_col_num from pg_attribute
  where attrelid = 'public.refund_requests'::regclass and attname = 'refund_method';

  for v_con in
    select conname from pg_constraint
    where conrelid = 'public.refund_requests'::regclass
      and contype = 'c'
      and v_col_num = any(conkey)
      and conname <> 'refund_requests_method_chk'
  loop
    execute format('alter table public.refund_requests drop constraint %I', v_con.conname);
  end loop;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.refund_requests'::regclass and conname = 'refund_requests_method_chk'
  ) then
    alter table public.refund_requests
      add constraint refund_requests_method_chk
      check (refund_method in ('wallet', 'manual_transfer', 'coupon'));
  end if;
end $$;

comment on constraint refund_requests_method_chk on public.refund_requests is 'วิธีคืนเงิน: wallet (เครดิตกระเป๋า), manual_transfer (โอนเงินนอกระบบ), coupon (ออกคูปองชดเชย)';

-- ----------------------------------------------------------------------------
-- 3. app.issue_coupon — สร้างคูปองใหม่พร้อมรหัสที่ไม่ซ้ำ (retry เมื่อชนกัน)
-- ----------------------------------------------------------------------------
create or replace function app.issue_coupon(
  p_user_id integer,
  p_amount numeric,
  p_valid_days integer,
  p_issued_by integer,
  p_refund_request_id uuid,
  p_note text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; -- 32 ตัว ไม่มี I O 0 1
  v_raw bytea;
  v_code text;
  v_id uuid;
  v_attempt integer;
  v_i integer;
begin
  if p_valid_days is null or p_valid_days < 1 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'จำนวนวันใช้งานคูปองไม่ถูกต้อง';
  end if;

  for v_attempt in 1..10 loop
    -- 16 ไบต์สุ่มจาก gen_random_uuid() (CSPRNG); ใช้ 8 ไบต์แรก โดย % 32 ไม่มี bias
    v_raw := decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
    v_code := 'CP-';
    for v_i in 0..7 loop
      v_code := v_code || substr(v_alphabet, (get_byte(v_raw, v_i) % 32) + 1, 1);
    end loop;

    begin
      insert into public.coupons (code, owner_user_id, amount, expires_at, issued_by, refund_request_id, note)
      values (
        v_code, p_user_id, p_amount,
        now() + make_interval(days => p_valid_days),
        p_issued_by, p_refund_request_id, p_note
      )
      returning id into v_id;
      return v_id;
    exception when unique_violation then
      -- รหัสชนกับคูปองเดิม (ดัชนี upper(code)) — ลองสร้างรหัสใหม่
      null;
    end;
  end loop;

  raise exception using errcode = 'P0001', message = 'INTERNAL', detail = 'ไม่สามารถสร้างรหัสคูปองได้ กรุณาลองใหม่';
end;
$$;

comment on function app.issue_coupon(integer, numeric, integer, integer, uuid, text) is 'ใช้ภายใน: ออกคูปองใหม่ พร้อมรหัสไม่ซ้ำ (ลองใหม่สูงสุด 10 ครั้งเมื่อรหัสชน) คืนค่า id ของคูปอง';

-- ----------------------------------------------------------------------------
-- 4. app.release_coupon — ปลดคูปองคืนเมื่อออเดอร์ที่ยังไม่ชำระถูกยกเลิก/หมดอายุ
--    (คงค่า orders.coupon_id / coupon_discount_amount ไว้เพื่อประวัติ)
--    ออเดอร์ที่ชำระแล้วที่คืนเงินไม่เรียกฟังก์ชันนี้ — คูปองไม่คืน
-- ----------------------------------------------------------------------------
create or replace function app.release_coupon(p_order_id integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.coupons
  set used_order_id = null,
      used_at = null
  where used_order_id = p_order_id
    and voided_at is null;
end;
$$;

comment on function app.release_coupon(integer) is 'ใช้ภายใน: ปลดคูปองที่ผูกกับออเดอร์ (เฉพาะออเดอร์ที่ยังไม่ชำระ/ถูกยกเลิก) ให้กลับมาใช้ได้อีก';

-- ----------------------------------------------------------------------------
-- 5. app.apply_refund — REPLACED (คัดลอกจาก 20261010000500 + หมายเหตุ coupon)
--    p_method = 'coupon' ทำงานเหมือน 'manual_transfer' (ไม่เครดิตกระเป๋า)
-- ----------------------------------------------------------------------------
create or replace function app.apply_refund(
  p_order_id integer,
  p_refund_request_id uuid,
  p_amount numeric,
  p_method text,
  p_restock jsonb,
  p_actor int
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order record;
  v_item jsonb;
  v_oi record;
  v_qty integer;
  v_cap numeric(12,2);
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if v_order.id is null then
    raise exception using errcode = 'P0001', message = 'NOT_FOUND', detail = 'ไม่พบออเดอร์';
  end if;

  -- C8: ออเดอร์ฟรี (total = 0, ชำระด้วยคูปองเต็มจำนวน) เพดานการคืนคือมูลค่าคูปองที่ใช้ (coupon_discount_amount)
  v_cap := case when v_order.total_amount > 0 then v_order.total_amount else v_order.coupon_discount_amount end;

  if p_amount is null or p_amount <= 0 or (v_order.refunded_amount + p_amount) > v_cap then
    raise exception using errcode = 'P0001', message = 'AMOUNT_INVALID', detail = 'จำนวนเงินคืนไม่ถูกต้อง เกินยอดที่สามารถคืนได้';
  end if;

  for v_item in select * from jsonb_array_elements(coalesce(p_restock, '[]'::jsonb))
  loop
    v_qty := (v_item->>'qty')::integer;
    if v_qty is null or v_qty <= 0 then
      continue;
    end if;

    select * into v_oi from public.order_items where id = (v_item->>'order_item_id')::integer and order_id = p_order_id for update;
    if v_oi.id is null then
      raise exception using errcode = 'P0001', message = 'RESTOCK_INVALID', detail = 'ไม่พบรายการสินค้าในออเดอร์นี้';
    end if;
    if v_qty > (v_oi.qty - v_oi.refunded_qty) then
      raise exception using errcode = 'P0001', message = 'RESTOCK_INVALID', detail = 'จำนวนคืนสต็อกเกินกว่าจำนวนที่เหลือในรายการนี้';
    end if;

    update public.order_items set refunded_qty = refunded_qty + v_qty where id = v_oi.id;

    perform set_config('plk.stock_reason', 'refund_restock', true);
    perform set_config('plk.stock_order_id', p_order_id::text, true);
    perform set_config('plk.stock_order_item_id', v_oi.id::text, true);
    perform set_config('plk.stock_refund_id', p_refund_request_id::text, true);

    update public.products set stock = stock + v_qty, sold = greatest(sold - v_qty, 0) where id = v_oi.product_id;

    perform set_config('plk.stock_reason', '', true);
    perform set_config('plk.stock_order_id', '', true);
    perform set_config('plk.stock_order_item_id', '', true);
    perform set_config('plk.stock_refund_id', '', true);
  end loop;

  -- เฉพาะ wallet เท่านั้นที่เครดิตเข้ากระเป๋า (coupon / manual_transfer ไม่เครดิต)
  if p_method = 'wallet' then
    perform app.wallet_apply(v_order.user_id, p_amount, 'credit', 'คืนเงินค่าสินค้า', 'refund', p_refund_request_id::text, p_actor);
  end if;

  update public.orders
  set refunded_amount = refunded_amount + p_amount,
      status = case when (refunded_amount + p_amount) >= v_cap then 'refunded' else status end
  where id = p_order_id;
end;
$$;

comment on function app.apply_refund(integer, uuid, numeric, text, jsonb, int) is 'ใช้ภายใน: คืนสต็อก (ตาม ledger) + คืนเงินเข้ากระเป๋า (ถ้า method=wallet; coupon/manual_transfer ไม่เครดิต) + อัปเดตยอดคืนเงินของออเดอร์ ในธุรกรรมเดียว';
revoke all on function app.apply_refund(integer, uuid, numeric, text, jsonb, int) from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 6. public.list_my_coupons — คูปองของฉัน (ใหม่ล่าสุดก่อน, สูงสุด 100 ใบ)
-- ----------------------------------------------------------------------------
create or replace function public.list_my_coupons()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid integer;
  v_result jsonb;
begin
  v_uid := app.current_user_id();
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'NOT_AUTHENTICATED', detail = 'กรุณาเข้าสู่ระบบ';
  end if;

  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc, x.id desc), '[]'::jsonb)
  into v_result
  from (
    select c.id, c.code, c.amount, c.expires_at, c.used_at, c.note, c.created_at,
      case
        when c.used_order_id is not null then 'used'
        when c.voided_at is not null then 'void'
        when c.expires_at <= now() then 'expired'
        else 'active'
      end as status
    from public.coupons c
    where c.owner_user_id = v_uid
    order by c.created_at desc, c.id desc
    limit 100
  ) x;

  return v_result;
end;
$$;

comment on function public.list_my_coupons() is 'คูปองของผู้ใช้ปัจจุบัน (สถานะ: active / used / expired / void) ใหม่ล่าสุดก่อน สูงสุด 100 ใบ';
revoke all on function public.list_my_coupons() from public, anon;
grant execute on function public.list_my_coupons() to authenticated;

-- ----------------------------------------------------------------------------
-- 7. public.admin_issue_coupon — แอดมินออกคูปองให้ผู้ใช้
-- ----------------------------------------------------------------------------
create or replace function public.admin_issue_coupon(
  p_user_id integer,
  p_amount numeric,
  p_note text,
  p_valid_days integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin_id integer;
  v_days integer;
  v_amount numeric(12,2);
  v_note text;
  v_coupon_id uuid;
  v_code text;
  v_expires timestamptz;
begin
  v_admin_id := app.current_user_id();
  if v_admin_id is null or not (select app.is_admin()) then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'ไม่มีสิทธิ์เข้าถึง';
  end if;

  if p_amount is null or p_amount < 1 or p_amount > 100000 or p_amount <> round(p_amount, 2) then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'มูลค่าคูปองต้องอยู่ระหว่าง 1 ถึง 100,000 บาท (ทศนิยมไม่เกิน 2 ตำแหน่ง)';
  end if;
  v_amount := p_amount;

  v_note := nullif(trim(coalesce(p_note, '')), '');
  if v_note is not null and char_length(v_note) > 200 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'หมายเหตุยาวเกิน 200 ตัวอักษร';
  end if;

  if not exists (select 1 from public.users where id = p_user_id) then
    raise exception using errcode = 'P0001', message = 'NOT_FOUND', detail = 'ไม่พบผู้ใช้';
  end if;

  if p_valid_days is null then
    select coupon_valid_days into v_days from public.system_settings where id = 1;
  else
    v_days := p_valid_days;
  end if;
  if v_days is null or v_days < 1 or v_days > 365 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'จำนวนวันใช้งานคูปองต้องอยู่ระหว่าง 1 ถึง 365 วัน';
  end if;

  v_coupon_id := app.issue_coupon(p_user_id, v_amount, v_days, v_admin_id, null, v_note);

  select c.code, c.expires_at into v_code, v_expires from public.coupons c where c.id = v_coupon_id;

  perform app.write_audit(v_admin_id, 'admin', 'coupon.issued', 'coupon', v_coupon_id::text,
    jsonb_build_object('user_id', p_user_id, 'amount', v_amount, 'valid_days', v_days));

  perform app.enqueue_notification(
    p_user_id,
    'coupon_issued',
    'คุณได้รับคูปองส่วนลด',
    'คูปอง ฿' || to_char(v_amount, 'FM999,999,990.00') || ' ใช้ได้ถึง ' || to_char(v_expires at time zone 'Asia/Bangkok', 'DD/MM/YYYY'),
    jsonb_build_object('route', '/coupons'),
    'coupon:' || v_coupon_id::text
  );

  return jsonb_build_object('coupon_id', v_coupon_id, 'code', v_code, 'amount', v_amount, 'expires_at', v_expires);
end;
$$;

comment on function public.admin_issue_coupon(integer, numeric, text, integer) is 'แอดมินออกคูปองส่วนลดให้ผู้ใช้ (มูลค่า 1–100,000 บาท; อายุเริ่มต้นตาม system_settings.coupon_valid_days) ส่งแจ้งเตือน coupon_issued';
revoke all on function public.admin_issue_coupon(integer, numeric, text, integer) from public, anon;
grant execute on function public.admin_issue_coupon(integer, numeric, text, integer) to authenticated;

-- ----------------------------------------------------------------------------
-- 8. public.admin_list_coupons — รายการคูปองสำหรับแอดมิน
-- ----------------------------------------------------------------------------
create or replace function public.admin_list_coupons(
  p_status text default null,
  p_search text default null,
  p_limit integer default 50,
  p_offset integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin_id integer;
  v_limit integer;
  v_offset integer;
  v_pattern text;
  v_result jsonb;
begin
  v_admin_id := app.current_user_id();
  if v_admin_id is null or not (select app.is_admin()) then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'ไม่มีสิทธิ์เข้าถึง';
  end if;

  if p_status is not null and p_status not in ('active', 'used', 'expired', 'void') then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'สถานะคูปองไม่ถูกต้อง';
  end if;

  v_limit := least(greatest(coalesce(p_limit, 50), 1), 200);
  v_offset := greatest(coalesce(p_offset, 0), 0);

  -- ค้นหาแบบ literal (escape % _ \) ไม่ให้ผู้ใช้ใส่ wildcard เอง
  if nullif(trim(coalesce(p_search, '')), '') is not null then
    v_pattern := '%' || replace(replace(replace(trim(p_search), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  select coalesce(jsonb_agg(r.item order by r.created_at desc, r.id desc), '[]'::jsonb)
  into v_result
  from (
    select s.id, s.created_at, s.st,
      jsonb_build_object(
        'id', s.id,
        'code', s.code,
        'amount', s.amount,
        'expires_at', s.expires_at,
        'used_order_id', s.used_order_id,
        'used_at', s.used_at,
        'status', s.st,
        'owner', jsonb_build_object('id', s.owner_id, 'username', s.owner_username),
        'issued_by_username', s.issued_by_username,
        'refund_request_id', s.refund_request_id,
        'note', s.note
      ) as item
    from (
      select c.id, c.code, c.amount, c.expires_at, c.used_order_id, c.used_at,
        c.refund_request_id, c.note, c.created_at,
        case
          when c.used_order_id is not null then 'used'
          when c.voided_at is not null then 'void'
          when c.expires_at <= now() then 'expired'
          else 'active'
        end as st,
        u.id as owner_id, u.username as owner_username,
        ia.username as issued_by_username
      from public.coupons c
      join public.users u on u.id = c.owner_user_id
      left join public.users ia on ia.id = c.issued_by
      where v_pattern is null
        or c.code ilike v_pattern
        or u.username ilike v_pattern
    ) s
    where p_status is null or s.st = p_status
    order by s.created_at desc, s.id desc
    limit v_limit offset v_offset
  ) r;

  return v_result;
end;
$$;

comment on function public.admin_list_coupons(text, text, integer, integer) is 'แอดมินดูรายการคูปอง กรองตามสถานะ และค้นหาด้วยรหัสคูปองหรือชื่อผู้ใช้ (แบ่งหน้า สูงสุด 200 ต่อหน้า)';
revoke all on function public.admin_list_coupons(text, text, integer, integer) from public, anon;
grant execute on function public.admin_list_coupons(text, text, integer, integer) to authenticated;

-- ----------------------------------------------------------------------------
-- 9. public.admin_void_coupon — แอดมินยกเลิกคูปอง (ใช้แล้วยกเลิกไม่ได้)
-- ----------------------------------------------------------------------------
create or replace function public.admin_void_coupon(p_coupon_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin_id integer;
  v_coupon public.coupons;
  v_reason text;
begin
  v_admin_id := app.current_user_id();
  if v_admin_id is null or not (select app.is_admin()) then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'ไม่มีสิทธิ์เข้าถึง';
  end if;

  v_reason := trim(coalesce(p_reason, ''));
  if char_length(v_reason) < 3 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'กรุณาระบุเหตุผลอย่างน้อย 3 ตัวอักษร';
  end if;

  select * into v_coupon from public.coupons where id = p_coupon_id for update;
  if v_coupon.id is null then
    raise exception using errcode = 'P0001', message = 'NOT_FOUND', detail = 'ไม่พบคูปอง';
  end if;

  if v_coupon.used_order_id is not null then
    raise exception using errcode = 'P0001', message = 'INVALID_STATE', detail = 'คูปองนี้ถูกใช้ไปแล้ว ยกเลิกไม่ได้';
  end if;

  -- ยกเลิกซ้ำ = ไม่ทำอะไรเพิ่ม (idempotent)
  if v_coupon.voided_at is not null then
    return jsonb_build_object('coupon_id', p_coupon_id, 'status', 'void');
  end if;

  update public.coupons
  set voided_at = now(), void_reason = v_reason
  where id = p_coupon_id;

  perform app.write_audit(v_admin_id, 'admin', 'coupon.voided', 'coupon', p_coupon_id::text,
    jsonb_build_object('reason', v_reason, 'code', v_coupon.code));

  return jsonb_build_object('coupon_id', p_coupon_id, 'status', 'void');
end;
$$;

comment on function public.admin_void_coupon(uuid, text) is 'แอดมินยกเลิกคูปองที่ยังไม่ได้ใช้ (ต้องระบุเหตุผล ≥ 3 ตัวอักษร) คูปองที่ใช้แล้วยกเลิกไม่ได้';
revoke all on function public.admin_void_coupon(uuid, text) from public, anon;
grant execute on function public.admin_void_coupon(uuid, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 10. public.admin_decide_refund — REPLACED (คัดลอกจาก 20261010000500 + C.5)
--     ส่วนที่เปลี่ยน: รับ p_method='coupon', ออกคูปอง, notification
--     เส้นทาง wallet / manual_transfer / ปฏิเสธ ทำงานเหมือนเดิม
-- ----------------------------------------------------------------------------
create or replace function public.admin_decide_refund(
  p_refund_id uuid,
  p_decision text,
  p_method text default 'wallet',
  p_amount numeric default null,
  p_restock jsonb default '[]',
  p_admin_note text default null,
  p_manual_ref text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin_id integer;
  v_refund record;
  v_order record;
  v_amount numeric(12,2);
  v_balance numeric(12,2);
  v_valid_days integer;
  v_coupon_id uuid;
  v_coupon_code text;
  v_coupon_expires timestamptz;
  v_cap numeric(12,2);
begin
  v_admin_id := app.current_user_id();
  if v_admin_id is null or not (select app.is_admin()) then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'ไม่มีสิทธิ์เข้าถึง';
  end if;

  if p_decision not in ('approve', 'reject') then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'คำสั่งต้องเป็น approve หรือ reject';
  end if;

  select * into v_refund from public.refund_requests where id = p_refund_id for update;
  if v_refund.id is null then
    raise exception using errcode = 'P0001', message = 'NOT_FOUND', detail = 'ไม่พบคำขอคืนเงิน';
  end if;
  if v_refund.status <> 'pending' then
    raise exception using errcode = 'P0001', message = 'INVALID_STATE', detail = 'คำขอคืนเงินนี้ถูกดำเนินการไปแล้ว';
  end if;

  if p_decision = 'reject' then
    if p_admin_note is null or length(trim(p_admin_note)) = 0 then
      raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'กรุณาระบุเหตุผลในการปฏิเสธ';
    end if;
    update public.refund_requests
      set status = 'rejected', decided_by = v_admin_id, decided_at = now(), admin_note = p_admin_note
      where id = p_refund_id;

    perform app.write_audit(v_admin_id, 'admin', 'refund.rejected', 'refund_request', p_refund_id::text, jsonb_build_object('note', p_admin_note));

    select * into v_order from public.orders where id = v_refund.order_id;
    perform app.enqueue_notification(
      v_refund.user_id,
      'refund_decided',
      'ไม่อนุมัติคำขอคืนเงิน',
      'ออเดอร์ ' || coalesce(v_order.order_no, '#' || v_order.id::text) || ' — ดูเหตุผลในแอป',
      jsonb_build_object('route', '/order/track/' || v_refund.order_id::text, 'order_id', v_refund.order_id::text),
      'refund:' || p_refund_id::text
    );

    return jsonb_build_object('refund_id', p_refund_id, 'status', 'rejected', 'approved_amount', null);
  end if;

  -- C8: ออเดอร์ฟรี (total = 0) ⇒ อนุมัติเป็นคูปองเสมอ (ไม่มีเงินเข้ากระเป๋า/โอน)
  select * into v_order from public.orders where id = v_refund.order_id;
  if v_order.total_amount = 0 then
    p_method := 'coupon';
  end if;

  if p_method not in ('wallet', 'manual_transfer', 'coupon') then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'วิธีคืนเงินไม่ถูกต้อง';
  end if;
  if p_method = 'manual_transfer' and (p_manual_ref is null or length(trim(p_manual_ref)) = 0) then
    raise exception using errcode = 'P0001', message = 'MANUAL_REF_REQUIRED', detail = 'กรุณาระบุเลขอ้างอิงการโอนเงิน';
  end if;

  select * into v_order from public.orders where id = v_refund.order_id for update;
  v_amount := coalesce(p_amount, v_refund.requested_amount);
  -- C8: เพดานของออเดอร์ฟรีคือ coupon_discount_amount (ไม่ใช่ total_amount ซึ่งเป็น 0)
  v_cap := case when v_order.total_amount > 0 then v_order.total_amount else v_order.coupon_discount_amount end;
  if v_amount <= 0 or (v_order.refunded_amount + v_amount) > v_cap then
    raise exception using errcode = 'P0001', message = 'AMOUNT_INVALID', detail = 'จำนวนเงินคืนไม่ถูกต้อง';
  end if;
  if p_method = 'coupon' and v_amount > 100000 then
    raise exception using errcode = 'P0001', message = 'AMOUNT_INVALID', detail = 'คูปองชดเชยมูลค่าสูงสุด 100,000 บาท';
  end if;

  update public.refund_requests set
    status = 'approved', approved_amount = v_amount, refund_method = p_method,
    manual_transfer_ref = p_manual_ref, restock_items = coalesce(p_restock, '[]'::jsonb),
    decided_by = v_admin_id, decided_at = now(), admin_note = p_admin_note
  where id = p_refund_id;

  perform app.apply_refund(v_refund.order_id, p_refund_id, v_amount, p_method, coalesce(p_restock, '[]'::jsonb), v_admin_id);

  perform app.write_audit(v_admin_id, 'admin', 'refund.approved', 'refund_request', p_refund_id::text,
    jsonb_build_object('amount', v_amount, 'method', p_method));

  select status into v_order.status from public.orders where id = v_refund.order_id;
  if p_method = 'wallet' then
    select wallet_balance into v_balance from public.users where id = v_refund.user_id;
  end if;

  if p_method = 'coupon' then
    select coupon_valid_days into v_valid_days from public.system_settings where id = 1;
    v_valid_days := coalesce(v_valid_days, 30);

    v_coupon_id := app.issue_coupon(v_refund.user_id, v_amount, v_valid_days, v_admin_id, p_refund_id, 'คูปองชดเชยจากคำขอคืนเงิน');

    select c.code, c.expires_at into v_coupon_code, v_coupon_expires from public.coupons c where c.id = v_coupon_id;

    perform app.write_audit(v_admin_id, 'admin', 'coupon.issued', 'coupon', v_coupon_id::text,
      jsonb_build_object('refund_request_id', p_refund_id::text, 'amount', v_amount, 'valid_days', v_valid_days));

    perform app.enqueue_notification(
      v_refund.user_id,
      'coupon_issued',
      'คุณได้รับคูปองส่วนลด',
      'คูปอง ฿' || to_char(v_amount, 'FM999,999,990.00') || ' ใช้ได้ถึง ' || to_char(v_coupon_expires at time zone 'Asia/Bangkok', 'DD/MM/YYYY'),
      jsonb_build_object('route', '/coupons'),
      'coupon:' || v_coupon_id::text
    );
  end if;

  perform app.enqueue_notification(
    v_refund.user_id,
    'refund_decided',
    'อนุมัติคืนเงินแล้ว',
    'ออเดอร์ ' || coalesce(v_order.order_no, '#' || v_order.id::text) || ' ได้รับ' ||
      case p_method when 'wallet' then 'เครดิตกระเป๋า' when 'coupon' then 'คูปอง' else 'เงินโอน' end ||
      ' ฿' || to_char(v_amount, 'FM999,999,990.00'),
    jsonb_build_object('route', '/order/track/' || v_refund.order_id::text, 'order_id', v_refund.order_id::text),
    'refund:' || p_refund_id::text
  );

  return jsonb_build_object('refund_id', p_refund_id, 'status', 'approved', 'approved_amount', v_amount,
    'order_status', v_order.status, 'wallet_balance', v_balance,
    'coupon', case when v_coupon_id is null then null
      else jsonb_build_object('id', v_coupon_id, 'code', v_coupon_code, 'amount', v_amount, 'expires_at', v_coupon_expires) end);
end;
$$;

comment on function public.admin_decide_refund(uuid, text, text, numeric, jsonb, text, text) is 'แอดมินอนุมัติ/ปฏิเสธคำขอคืนเงิน (อนุมัติ=คืนเงิน/ออกคูปอง+คืนสต็อก+อัปเดตยอดออเดอร์ในธุรกรรมเดียว; วิธี wallet | manual_transfer | coupon)';
revoke all on function public.admin_decide_refund(uuid, text, text, numeric, jsonb, text, text) from public, anon, authenticated;
grant execute on function public.admin_decide_refund(uuid, text, text, numeric, jsonb, text, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 11. ปิดสิทธิ์ helper ภายในจากทุกคน (เรียกได้เฉพาะจากฟังก์ชัน definer ด้วยกัน)
-- ----------------------------------------------------------------------------
revoke all on function app.issue_coupon(integer, numeric, integer, integer, uuid, text) from public, anon, authenticated;
revoke all on function app.release_coupon(integer) from public, anon, authenticated;

commit;
