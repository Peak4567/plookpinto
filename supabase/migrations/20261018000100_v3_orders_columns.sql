-- ============================================================================
-- Migration: 20261018000100_v3_orders_columns.sql  (BE-1 · รับที่โรงเรียน ส่วน A)
-- วันที่: 2026-10-18
-- ที่มา: V3 20261013000400_settings_v3.sql + 20261013000700_pickup_core.sql (ส่วนโครงสร้าง)
-- เอกสาร: docs/PORT-V3-PLAN.md §1, §2, §3.2, §8
--
-- เนื้อหา (ส่วนโครงสร้าง ไม่มีฟังก์ชันรอบรับ — อยู่ใน …000200):
--   1) system_settings: คอลัมน์รับที่โรงเรียน (เวลา/เพดาน/ปิดรับชั่วคราว/อายุคูปอง/AI/คูปองผู้ขาย)
--      + school_delivery_enabled (สวิตช์แยกจาก orders_paused ตามแผน §8 ข้อ 6)
--   2) public.closed_dates (RPC-only) + helpers app.bkk_today / app.bkk_now_time / app.is_open_day
--   3) orders: pickup_date, buyer_arrived_at, unclaimed_at, handed_over_by/at, postponed_count,
--      coupon_* (coupon_id ยังไม่มี FK — FK เพิ่มใน BE-5 เมื่อมีตาราง coupons)
--      status CHECK + 'unclaimed'; completion_type CHECK + 'staff'
--   4) public.pickup_codes (RPC-only): รหัสรับของ 4 หลักแยกตาราง
--      เหตุผล: cutover (20261017000900 ข้อ 5) grant SELECT ทั้งตาราง orders ให้ authenticated
--      และ policy orders_select ให้ผู้ขายอ่านแถวของตนได้ → ถ้าเก็บรหัสเป็นคอลัมน์ orders ผู้ขายจะเห็นรหัส
--   5) public.pickup_events (RPC-only): บันทึกเหตุการณ์รอบรับ
--   6) guard_order_protected_columns: เพิ่มคอลัมน์ใหม่ที่แอปห้ามแก้ตรง (คัดนิยามล่าสุดจาก 20261015000000 + เพิ่ม)
--
-- เวลาทางธุรกิจทั้งหมดใช้ Asia/Bangkok
-- Idempotent: ทุกคำสั่งรันซ้ำได้
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1) system_settings: คอลัมน์ใหม่
-- ----------------------------------------------------------------------------
alter table public.system_settings
  add column if not exists school_delivery_enabled boolean not null default true,
  add column if not exists order_cutoff_time time not null default '20:00',
  add column if not exists pickup_start_time time not null default '15:30',
  add column if not exists pickup_deadline_time time not null default '17:30',
  add column if not exists pickup_reminder_minutes integer not null default 15,
  add column if not exists pickup_location_text text not null default 'ประตู 7 โรงเรียนชลประทานวิทยา',
  add column if not exists daily_order_cap integer null default null,
  add column if not exists weekends_closed boolean not null default true,
  add column if not exists pickup_max_advance_days integer not null default 14,
  add column if not exists orders_paused boolean not null default false,
  add column if not exists orders_paused_message text null default null,
  add column if not exists refund_window_hours integer not null default 24,
  add column if not exists coupon_valid_days integer not null default 30,
  add column if not exists ai_chat_enabled boolean not null default false,
  add column if not exists seller_coupons_enabled boolean not null default true,
  add column if not exists seller_coupon_max_active integer not null default 10,
  add column if not exists seller_coupon_max_percent numeric(5,2) not null default 30,
  add column if not exists seller_coupon_max_amount numeric(10,2) not null default 100;

comment on column public.system_settings.school_delivery_enabled is 'เปิด/ปิดการรับสินค้าที่โรงเรียน (ประตู 7) — แยกจาก orders_paused';
comment on column public.system_settings.order_cutoff_time is 'เวลาตัดรอบ (Asia/Bangkok) ชำระหลังเวลานี้นับเป็นวันทำการถัดไปอีกวัน';
comment on column public.system_settings.pickup_start_time is 'เวลาเริ่มรับสินค้าที่ประตู 7 (Asia/Bangkok)';
comment on column public.system_settings.pickup_deadline_time is 'เวลาปิดรับสินค้าของวันนั้น (Asia/Bangkok) หลังเวลานี้ที่ยังไม่รับ = ไม่รับ (unclaimed)';
comment on column public.system_settings.pickup_reminder_minutes is 'แจ้งเตือนเตือนรับสินค้ากี่นาทีก่อนเวลาปิดรับ';
comment on column public.system_settings.pickup_location_text is 'ข้อความจุดรับสินค้า (≤ 120 ตัวอักษร)';
comment on column public.system_settings.daily_order_cap is 'จำนวนออเดอร์รับที่โรงเรียนสูงสุดต่อวัน (นับออเดอร์ ไม่ใช่ชิ้น) NULL = ไม่จำกัด';
comment on column public.system_settings.weekends_closed is 'ปิดรับสินค้าวันเสาร์-อาทิตย์';
comment on column public.system_settings.pickup_max_advance_days is 'จองรับสินค้าล่วงหน้าได้สูงสุดกี่วัน';
comment on column public.system_settings.orders_paused is 'หยุดรับออเดอร์ใหม่ชั่วคราวทุกช่องทาง (ออเดอร์เดิมยังดำเนินต่อ)';
comment on column public.system_settings.orders_paused_message is 'ข้อความเมื่อหยุดรับออเดอร์ชั่วคราว (≤ 200 ตัวอักษร)';
comment on column public.system_settings.refund_window_hours is 'จำนวนชั่วโมงหลังรับสินค้าที่ยังขอเคลมได้ (แสดงผลในแอป)';
comment on column public.system_settings.coupon_valid_days is 'อายุคูปองที่ออกจากการคืนเงิน/ชดเชย (วัน)';
comment on column public.system_settings.ai_chat_enabled is 'เปิดผู้ช่วย AI (ต้องมีการตั้งค่าโมเดลและคีย์ฝั่งเซิร์ฟเวอร์ด้วย)';
comment on column public.system_settings.seller_coupons_enabled is 'อนุญาตให้ผู้ขายสร้างคูปองลดราคาของร้านตนเอง';
comment on column public.system_settings.seller_coupon_max_active is 'จำนวนคูปองผู้ขายที่ใช้งานอยู่ได้สูงสุดต่อร้าน';
comment on column public.system_settings.seller_coupon_max_percent is 'เพดานส่วนลดเป็นเปอร์เซ็นต์ของคูปองผู้ขาย';
comment on column public.system_settings.seller_coupon_max_amount is 'เพดานส่วนลดเป็นบาทของคูปองผู้ขาย';

alter table public.system_settings drop constraint if exists system_settings_pickup_window_chk;
alter table public.system_settings add constraint system_settings_pickup_window_chk
  check (pickup_deadline_time > pickup_start_time);

alter table public.system_settings drop constraint if exists system_settings_pickup_reminder_chk;
alter table public.system_settings add constraint system_settings_pickup_reminder_chk
  check (pickup_reminder_minutes between 1 and 120);

alter table public.system_settings drop constraint if exists system_settings_pickup_location_chk;
alter table public.system_settings add constraint system_settings_pickup_location_chk
  check (char_length(pickup_location_text) between 1 and 120);

alter table public.system_settings drop constraint if exists system_settings_daily_cap_chk;
alter table public.system_settings add constraint system_settings_daily_cap_chk
  check (daily_order_cap is null or daily_order_cap between 1 and 5000);

alter table public.system_settings drop constraint if exists system_settings_pickup_advance_chk;
alter table public.system_settings add constraint system_settings_pickup_advance_chk
  check (pickup_max_advance_days between 1 and 60);

alter table public.system_settings drop constraint if exists system_settings_paused_message_chk;
alter table public.system_settings add constraint system_settings_paused_message_chk
  check (orders_paused_message is null or char_length(orders_paused_message) <= 200);

alter table public.system_settings drop constraint if exists system_settings_refund_hours_chk;
alter table public.system_settings add constraint system_settings_refund_hours_chk
  check (refund_window_hours between 1 and 720);

alter table public.system_settings drop constraint if exists system_settings_coupon_days_chk;
alter table public.system_settings add constraint system_settings_coupon_days_chk
  check (coupon_valid_days between 1 and 365);

alter table public.system_settings drop constraint if exists system_settings_seller_coupon_chk;
alter table public.system_settings add constraint system_settings_seller_coupon_chk
  check (
    seller_coupon_max_active between 1 and 50
    and seller_coupon_max_percent between 1 and 100
    and seller_coupon_max_amount > 0
  );

-- ----------------------------------------------------------------------------
-- 2) public.closed_dates — วันหยุด/วันปิดรับสินค้า (RPC-only)
-- ----------------------------------------------------------------------------
create table if not exists public.closed_dates (
  closed_date date primary key,
  reason text not null check (char_length(reason) between 1 and 120),
  created_by integer null references public.users(id) on delete set null,
  created_at timestamptz not null default now()
);

comment on table public.closed_dates is 'วันหยุด/วันปิดรับสินค้าที่แอดมินกำหนด (วันเสาร์-อาทิตย์ไม่เก็บในตารางนี้) เข้าถึงผ่าน RPC เท่านั้น';
comment on column public.closed_dates.closed_date is 'วันที่ปิดรับสินค้า';
comment on column public.closed_dates.reason is 'เหตุผลการปิด (≤ 120 ตัวอักษร)';
comment on column public.closed_dates.created_by is 'แอดมินที่กำหนดวันหยุด (NULL เมื่อผู้ใช้ถูกลบ)';

alter table public.closed_dates enable row level security;
revoke all on table public.closed_dates from anon, authenticated;

-- ----------------------------------------------------------------------------
-- 3) helpers ด้านเวลา (Asia/Bangkok) — ภายใน ไม่เปิดให้ client
-- ----------------------------------------------------------------------------
create or replace function app.bkk_today()
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select (now() at time zone 'Asia/Bangkok')::date;
$$;
comment on function app.bkk_today() is 'วันที่ปัจจุบันตามเวลาประเทศไทย (Asia/Bangkok) (internal)';

create or replace function app.bkk_now_time()
returns time
language sql
stable
security definer
set search_path = ''
as $$
  select (now() at time zone 'Asia/Bangkok')::time;
$$;
comment on function app.bkk_now_time() is 'เวลาปัจจุบันตามเวลาประเทศไทย (Asia/Bangkok) (internal)';

create or replace function app.is_open_day(p_date date)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_date is not null
     and not exists (
           select 1 from public.closed_dates c where c.closed_date = p_date
         )
     and (
           not coalesce((select s.weekends_closed from public.system_settings s where s.id = 1), true)
           or extract(isodow from p_date) < 6
         );
$$;
comment on function app.is_open_day(date) is 'true เมื่อวันนั้นเปิดรับสินค้า: ไม่อยู่ใน closed_dates และ (ไม่ปิดเสาร์-อาทิตย์ หรือเป็นวันทำการ) (internal)';

revoke all on function app.bkk_today() from public, anon, authenticated;
revoke all on function app.bkk_now_time() from public, anon, authenticated;
revoke all on function app.is_open_day(date) from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 4) orders: คอลัมน์รับที่โรงเรียน / คูปอง / ส่งมอบ
-- ----------------------------------------------------------------------------
alter table public.orders
  add column if not exists pickup_date date null,
  add column if not exists buyer_arrived_at timestamptz null,
  add column if not exists unclaimed_at timestamptz null,
  add column if not exists handed_over_by integer null references public.users(id) on delete set null,
  add column if not exists handed_over_at timestamptz null,
  add column if not exists postponed_count integer not null default 0,
  add column if not exists coupon_id uuid null,
  add column if not exists coupon_discount_amount numeric(10,2) not null default 0,
  add column if not exists coupon_funder varchar(10) null;

comment on column public.orders.pickup_date is 'วันนัดรับสินค้าที่โรงเรียน (เฉพาะ delivery_method = school) กำหนดตอนชำระเงินสำเร็จ';
comment on column public.orders.buyer_arrived_at is 'เวลาที่ผู้ซื้อกด "ฉันถึงแล้ว" (ของวันนั้น/ครั้งล่าสุด)';
comment on column public.orders.unclaimed_at is 'เวลาที่ออเดอร์ถูกทำเครื่องหมายว่าไม่ได้มารับ (หลังเวลาปิดรับ)';
comment on column public.orders.handed_over_by is 'เจ้าหน้าที่ที่ยืนยันรหัสส่งมอบสินค้า';
comment on column public.orders.handed_over_at is 'เวลาที่เจ้าหน้าที่ยืนยันรหัสส่งมอบสำเร็จ (ไม่ใช่การปิดออเดอร์ — ผู้ซื้อกดยืนยันรับเอง)';
comment on column public.orders.postponed_count is 'จำนวนครั้งที่ถูกเลื่อนวันรับโดยระบบ';
comment on column public.orders.coupon_id is 'คูปองที่ใช้กับออเดอร์นี้ (FK เพิ่มใน BE-5)';
comment on column public.orders.coupon_discount_amount is 'ส่วนลดจากคูปอง (บาท) เก็บไว้เป็นประวัติ';
comment on column public.orders.coupon_funder is 'ผู้ออกค่าคูปอง: shop (หักจากร้าน) หรือ school (โรงเรียน/ผู้สนับสนุน)';

alter table public.orders drop constraint if exists orders_pickup_fields_chk;
alter table public.orders add constraint orders_pickup_fields_chk
  check (delivery_method = 'school' or pickup_date is null);

alter table public.orders drop constraint if exists orders_postponed_count_chk;
alter table public.orders add constraint orders_postponed_count_chk
  check (postponed_count >= 0);

alter table public.orders drop constraint if exists orders_coupon_discount_chk;
alter table public.orders add constraint orders_coupon_discount_chk
  check (coupon_discount_amount >= 0);

alter table public.orders drop constraint if exists orders_coupon_funder_chk;
alter table public.orders add constraint orders_coupon_funder_chk
  check (coupon_funder is null or coupon_funder in ('shop', 'school'));

alter table public.orders drop constraint if exists orders_status_check;
alter table public.orders add constraint orders_status_check
  check (status in (
    'pending_payment', 'paid', 'preparing', 'to_school', 'ready_for_pickup', 'unclaimed',
    'shipped', 'completed', 'cancelled'
  ));

alter table public.orders drop constraint if exists orders_completion_type_check;
alter table public.orders add constraint orders_completion_type_check
  check (completion_type is null or completion_type in ('buyer', 'auto', 'staff'));

create index if not exists orders_pickup_date_status_idx
  on public.orders (pickup_date, status)
  where delivery_method = 'school';

-- ----------------------------------------------------------------------------
-- 5) public.pickup_codes — รหัสรับของ 4 หลัก (RPC-only, ไม่มีสิทธิ์ให้ client)
--    unique (pickup_date, code) = ไม่ซ้ำในวันนัดรับเดียวกัน (ทุกสถานะ)
-- ----------------------------------------------------------------------------
create table if not exists public.pickup_codes (
  order_id integer primary key references public.orders(id) on delete cascade,
  pickup_date date not null,
  code text not null check (code ~ '^[0-9]{4}$'),
  created_at timestamptz not null default now(),
  constraint pickup_codes_date_code_key unique (pickup_date, code)
);

comment on table public.pickup_codes is 'รหัสรับของ 4 หลักของออเดอร์รับที่โรงเรียน — ให้เฉพาะผู้ซื้อ/แอดมิน (get_order_pickup) และเจ้าหน้าที่ตอนส่งมอบ ห้ามส่งให้ผู้ขาย';

alter table public.pickup_codes enable row level security;
revoke all on table public.pickup_codes from anon, authenticated;

-- ----------------------------------------------------------------------------
-- 6) public.pickup_events — บันทึกเหตุการณ์รอบรับ (append-only, RPC-only)
-- ----------------------------------------------------------------------------
create table if not exists public.pickup_events (
  id bigint generated by default as identity primary key,
  order_id integer not null references public.orders(id) on delete cascade,
  event text not null check (event in (
    'assigned', 'arrived', 'received', 'handed_over', 'unclaimed', 'postponed',
    'auto_postponed', 'admin_set', 'handover_failed', 'slot_failed'
  )),
  pickup_date date null,
  from_date date null,
  to_date date null,
  actor_user_id integer null references public.users(id) on delete set null,
  reason text null,
  created_at timestamptz not null default now()
);

comment on table public.pickup_events is 'บันทึกเหตุการณ์รอบรับสินค้า (กำหนดวัน, ถึงแล้ว, รับเข้า, ส่งมอบ, ไม่มารับ, เลื่อนรอบ) ใช้เป็นหลักฐานและตัวชี้วัด KRI';
comment on column public.pickup_events.from_date is 'วันนัดเดิม (กรณีเลื่อน)';
comment on column public.pickup_events.to_date is 'วันนัดใหม่ (กรณีเลื่อน)';
comment on column public.pickup_events.actor_user_id is 'ผู้กระทำ (NULL = ระบบ)';

create index if not exists pickup_events_order_created_idx on public.pickup_events (order_id, created_at);
create index if not exists pickup_events_event_date_idx on public.pickup_events (event, pickup_date);

alter table public.pickup_events enable row level security;
revoke all on table public.pickup_events from anon, authenticated;

-- ----------------------------------------------------------------------------
-- 7) guard_order_protected_columns — คัดนิยามล่าสุดจาก 20261015000000 + คอลัมน์ใหม่
--    (RPC แบบ SECURITY DEFINER รันด้วยสิทธิ์ postgres จึงผ่านได้)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_order_protected_columns()
RETURNS trigger
LANGUAGE plpgsql
AS $fn$
BEGIN
  IF current_user NOT IN ('postgres', 'service_role', 'supabase_admin')
     AND (NEW.status IS DISTINCT FROM OLD.status
          OR NEW.tracking_number IS DISTINCT FROM OLD.tracking_number
          OR NEW.escrow_status IS DISTINCT FROM OLD.escrow_status
          OR NEW.payout_amount IS DISTINCT FROM OLD.payout_amount
          OR NEW.auto_close_at IS DISTINCT FROM OLD.auto_close_at
          OR NEW.return_status IS DISTINCT FROM OLD.return_status
          OR NEW.return_ticket_id IS DISTINCT FROM OLD.return_ticket_id
          OR NEW.payment_id IS DISTINCT FROM OLD.payment_id
          OR NEW.total_amount IS DISTINCT FROM OLD.total_amount
          OR NEW.subtotal IS DISTINCT FROM OLD.subtotal
          OR NEW.discount_amount IS DISTINCT FROM OLD.discount_amount
          OR NEW.shipping_fee IS DISTINCT FROM OLD.shipping_fee
          OR NEW.user_id IS DISTINCT FROM OLD.user_id
          OR NEW.seller_username IS DISTINCT FROM OLD.seller_username
          OR NEW.delivery_method IS DISTINCT FROM OLD.delivery_method
          OR NEW.pickup_date IS DISTINCT FROM OLD.pickup_date
          OR NEW.buyer_arrived_at IS DISTINCT FROM OLD.buyer_arrived_at
          OR NEW.unclaimed_at IS DISTINCT FROM OLD.unclaimed_at
          OR NEW.handed_over_by IS DISTINCT FROM OLD.handed_over_by
          OR NEW.handed_over_at IS DISTINCT FROM OLD.handed_over_at
          OR NEW.postponed_count IS DISTINCT FROM OLD.postponed_count
          OR NEW.coupon_id IS DISTINCT FROM OLD.coupon_id
          OR NEW.coupon_discount_amount IS DISTINCT FROM OLD.coupon_discount_amount
          OR NEW.coupon_funder IS DISTINCT FROM OLD.coupon_funder) THEN
    RAISE EXCEPTION 'ไม่สามารถแก้ไขสถานะ เลขพัสดุ หรือข้อมูลการเงินของคำสั่งซื้อโดยตรงได้ กรุณาทำรายการผ่านเมนูในแอป';
  END IF;
  RETURN NEW;
END;
$fn$;

commit;
