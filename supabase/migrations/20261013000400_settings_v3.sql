-- ============================================================================
-- Migration: settings_v3 (V3, M4)
-- Package: BE-1 (Foundation V3)
-- วันที่: 2026-10-13
-- ทำซ้ำได้ (idempotent)
--
-- ขอบเขต
--   1) system_settings: คอลัมน์ใหม่สำหรับการรับสินค้าที่โรงเรียน (ประตู 7),
--      การปิดรับออเดอร์ชั่วคราว, เวลาเคลม และอายุคูปอง (DESIGN-V3 B.6)
--   2) public.closed_dates (วันหยุด/วันปิดรับสินค้า) + RLS + grants (B.7)
--   3) helpers: app.bkk_today, app.bkk_now_time, app.is_open_day,
--      app.is_onsite_staff (B.7, C.3)
--   4) RPC: list_closed_dates, admin_set_closed_date, admin_remove_closed_date
--   5) แทนที่ (replace): admin_set_user_level (รองรับ staff),
--      get_public_settings (เพิ่ม key ใหม่ คง key เดิมของ V2 ไว้ทั้งหมด)
--
-- เวลาทั้งหมดของทางธุรกิจใช้ Asia/Bangkok (ดู app.bkk_today / app.bkk_now_time)
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1) system_settings: คอลัมน์ใหม่ (B.6)
-- ----------------------------------------------------------------------------

alter table public.system_settings
  add column if not exists pickup_enabled boolean not null default true,
  add column if not exists shipping_enabled boolean not null default true,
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
  add column if not exists coupon_valid_days integer not null default 30;

comment on column public.system_settings.pickup_enabled is 'เปิด/ปิดการรับสินค้าที่โรงเรียน (ประตู 7)';
comment on column public.system_settings.shipping_enabled is 'เปิด/ปิดการจัดส่งพัสดุ (ต้องมีอย่างน้อยหนึ่งวิธีเปิดอยู่เสมอ)';
comment on column public.system_settings.order_cutoff_time is 'เวลาตัดรอบสั่งซื้อ (Asia/Bangkok) ชำระหลังเวลานี้จะได้รับในวันทำการถัดไปอีกวัน';
comment on column public.system_settings.pickup_start_time is 'เวลาเริ่มรับสินค้าที่ประตู 7 (Asia/Bangkok)';
comment on column public.system_settings.pickup_deadline_time is 'เวลาปิดรับสินค้าที่ประตู 7 ของวันนั้น (Asia/Bangkok) หลังเวลานี้สินค้าที่ยังไม่รับจะถูกนับเป็นไม่มารับ';
comment on column public.system_settings.pickup_reminder_minutes is 'ส่งการแจ้งเตือนเตือนรับสินค้ากี่นาทีก่อนเวลาปิดรับ';
comment on column public.system_settings.pickup_location_text is 'ข้อความจุดรับสินค้า (แสดงในแอปและใช้เป็นที่อยู่ของออเดอร์รับเอง)';
comment on column public.system_settings.daily_order_cap is 'จำนวนออเดอร์สูงสุดต่อวันรับสินค้า (นับเป็นออเดอร์ ไม่ใช่จำนวนชิ้น) NULL = ไม่จำกัด';
comment on column public.system_settings.weekends_closed is 'ปิดรับสินค้าวันเสาร์-อาทิตย์';
comment on column public.system_settings.pickup_max_advance_days is 'จองรับสินค้าล่วงหน้าได้สูงสุดกี่วัน';
comment on column public.system_settings.orders_paused is 'หยุดรับออเดอร์ใหม่ชั่วคราว (ออเดอร์เดิมยังดำเนินต่อ, แอดมินยังสั่งซื้อได้)';
comment on column public.system_settings.orders_paused_message is 'ข้อความที่แสดงเมื่อหยุดรับออเดอร์ชั่วคราว (≤ 200 ตัวอักษร)';
comment on column public.system_settings.refund_window_hours is 'จำนวนชั่วโมงหลังรับสินค้า/ออเดอร์เสร็จสิ้นที่ยังขอเคลมได้';
comment on column public.system_settings.coupon_valid_days is 'อายุคูปองที่ออกจากการคืนเงิน/ชดเชย (วัน)';
comment on column public.system_settings.refund_window_days is 'เลิกใช้ ใช้ refund_window_hours แทน (คงไว้เพื่อความเข้ากันได้)';

alter table public.system_settings drop constraint if exists system_settings_fulfillment_chk;
alter table public.system_settings add constraint system_settings_fulfillment_chk
  check (pickup_enabled or shipping_enabled);

alter table public.system_settings drop constraint if exists system_settings_pickup_window_chk;
alter table public.system_settings add constraint system_settings_pickup_window_chk
  check (pickup_deadline_time > pickup_start_time);

alter table public.system_settings drop constraint if exists system_settings_pickup_reminder_chk;
alter table public.system_settings add constraint system_settings_pickup_reminder_chk
  check (pickup_reminder_minutes between 1 and 120);

alter table public.system_settings drop constraint if exists system_settings_pickup_location_chk;
alter table public.system_settings add constraint system_settings_pickup_location_chk
  check (char_length(pickup_location_text) <= 120);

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

-- ----------------------------------------------------------------------------
-- 2) Helpers ด้านเวลา (Asia/Bangkok) — B.7 / C.3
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
comment on function app.bkk_today() is 'วันที่ปัจจุบันตามเวลาประเทศไทย (Asia/Bangkok)';

create or replace function app.bkk_now_time()
returns time
language sql
stable
security definer
set search_path = ''
as $$
  select (now() at time zone 'Asia/Bangkok')::time;
$$;
comment on function app.bkk_now_time() is 'เวลาปัจจุบันตามเวลาประเทศไทย (Asia/Bangkok)';

-- ----------------------------------------------------------------------------
-- 3) public.closed_dates — วันหยุด/วันปิดรับสินค้า (B.7)
-- ----------------------------------------------------------------------------

create table if not exists public.closed_dates (
  closed_date date primary key,
  reason text not null check (char_length(reason) between 1 and 120),
  created_by integer null references public.users(id) on delete set null,
  created_at timestamptz not null default now()
);

comment on table public.closed_dates is 'วันหยุด/วันปิดรับสินค้าที่แอดมินกำหนด (วันหยุดโรงเรียน) — วันเสาร์-อาทิตย์ไม่ได้เก็บในตารางนี้';
comment on column public.closed_dates.closed_date is 'วันที่ปิดรับสินค้า';
comment on column public.closed_dates.reason is 'เหตุผลการปิด (≤ 120 ตัวอักษร)';
comment on column public.closed_dates.created_by is 'แอดมินที่กำหนดวันหยุด (NULL เมื่อผู้ใช้ถูกลบ)';

alter table public.closed_dates enable row level security;

-- B2: ผู้ใช้ทั่วไป (anon/authenticated) อ่านได้เฉพาะ closed_date, reason (ไม่เห็น created_by)
revoke all on table public.closed_dates from anon, authenticated;
grant select (closed_date, reason) on table public.closed_dates to anon, authenticated;

drop policy if exists closed_dates_select_all on public.closed_dates;
create policy closed_dates_select_all on public.closed_dates
  for select to anon, authenticated
  using (true);

-- ----------------------------------------------------------------------------
-- 4) Helpers ที่ต้องใช้ตาราง closed_dates / system_settings
-- ----------------------------------------------------------------------------

create or replace function app.is_open_day(p_date date)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not exists (
           select 1 from public.closed_dates c where c.closed_date = p_date
         )
     and (
           not coalesce((select s.weekends_closed from public.system_settings s where s.id = 1), true)
           or extract(isodow from p_date) < 6
         );
$$;
comment on function app.is_open_day(date) is 'true เมื่อวันนั้นเปิดรับสินค้า: ไม่อยู่ในตาราง closed_dates และ (ไม่ปิดเสาร์-อาทิตย์ หรือเป็นวันทำการ)';

create or replace function app.is_onsite_staff()
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return exists (
    select 1
    from public.users u
    where u.id = app.current_user_id()
      and u.level in ('staff', 'admin')
  );
end;
$$;
comment on function app.is_onsite_staff() is 'true เมื่อผู้เรียก (ผ่าน 2FA แล้ว) เป็นเจ้าหน้าที่หน้างาน (staff) หรือแอดมิน';

revoke all on function app.bkk_today() from public, anon;
revoke all on function app.bkk_now_time() from public, anon;
revoke all on function app.is_open_day(date) from public, anon;
revoke all on function app.is_onsite_staff() from public, anon;
grant execute on function app.bkk_today() to authenticated;
grant execute on function app.bkk_now_time() to authenticated;
grant execute on function app.is_open_day(date) to authenticated;
grant execute on function app.is_onsite_staff() to anon, authenticated;

-- ----------------------------------------------------------------------------
-- 5) list_closed_dates (anon) — C.3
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
    raise exception using errcode = 'P0001', message = 'DATE_INVALID', detail = 'ช่วงวันที่ไม่ถูกต้อง (ต้องไม่เกิน 366 วัน)';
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
comment on function public.list_closed_dates(date, date) is 'รายการวันหยุด/วันปิดรับสินค้า (สาธารณะ) ค่าเริ่มต้น วันนี้ถึงวันนี้+120 วัน, สูงสุด 366 วัน; วันเสาร์-อาทิตย์ไม่อยู่ในผลลัพธ์';

revoke all on function public.list_closed_dates(date, date) from public, anon;
grant execute on function public.list_closed_dates(date, date) to anon, authenticated;

-- ----------------------------------------------------------------------------
-- 6) admin_set_closed_date / admin_remove_closed_date (admin) — C.3
-- ----------------------------------------------------------------------------

create or replace function public.admin_set_closed_date(p_date date, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin integer := app.current_user_id();
  v_reason text := btrim(coalesce(p_reason, ''));
  v_row record;
  v_rescheduled integer := 0;
  v_failed integer := 0;
begin
  if not app.is_admin() then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'ไม่มีสิทธิ์เข้าถึง';
  end if;

  if p_date is null or p_date < app.bkk_today() then
    raise exception using errcode = 'P0001', message = 'DATE_INVALID', detail = 'วันที่ไม่ถูกต้อง (ต้องเป็นวันนี้หรือวันในอนาคต)';
  end if;

  if char_length(v_reason) < 1 or char_length(v_reason) > 120 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'เหตุผลต้องมี 1–120 ตัวอักษร';
  end if;

  insert into public.closed_dates (closed_date, reason, created_by)
  values (p_date, v_reason, v_admin)
  on conflict (closed_date) do update set reason = excluded.reason;

  -- C4: เลื่อนออเดอร์รับของที่จัดรอบไว้แล้วในวันนี้ไปรอบถัดไปทันที (หลัง insert เพื่อให้วันนี้ไม่ถูกเลือกซ้ำ)
  -- ล็อกแถวตามลำดับ id; app.pickup_reschedule_next แจ้งผู้ซื้อ (pickup_postponed) ให้เอง
  -- ไม่มีรอบว่าง (PICKUP_FULL) ⇒ ข้ามออเดอร์นั้น นับใน failed_count ไม่ยกเลิกทั้งชุด
  -- ล็อกแถวทั้งหมดก่อน (ลำดับ id) แล้วค่อยเลื่อน ⇒ advisory lock ได้หลังล็อกแถวครบ (ลำดับเดียวกับเส้นทางอื่น กันดรอปล็อก)
  perform 1
    from public.orders o
    where o.fulfillment_method = 'pickup'
      and o.pickup_date = p_date
      and o.status in ('paid', 'ready_for_pickup')
    order by o.id
    for update;

  for v_row in
    select o.id
    from public.orders o
    where o.fulfillment_method = 'pickup'
      and o.pickup_date = p_date
      and o.status in ('paid', 'ready_for_pickup')
    order by o.id
  loop
    begin
      perform app.pickup_reschedule_next(v_row.id, v_admin, 'auto_postponed', 'วันหยุดที่แอดมินกำหนด');
      v_rescheduled := v_rescheduled + 1;
    exception when others then
      if sqlerrm <> 'PICKUP_FULL' then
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
comment on function public.admin_set_closed_date(date, text) is 'แอดมินกำหนด/แก้ไขเหตุผลของวันหยุด (วันที่ต้องไม่ใช่อดีต) และเลื่อนออเดอร์รับของที่จัดไว้ในวันนั้นไปรอบถัดไป คืน rescheduled_count';

create or replace function public.admin_remove_closed_date(p_date date)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin integer := app.current_user_id();
  v_removed boolean;
begin
  if not app.is_admin() then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'ไม่มีสิทธิ์เข้าถึง';
  end if;

  if p_date is null then
    raise exception using errcode = 'P0001', message = 'DATE_INVALID', detail = 'วันที่ไม่ถูกต้อง';
  end if;

  delete from public.closed_dates where closed_date = p_date;
  v_removed := found;

  perform app.write_audit(v_admin, 'admin', 'closed_date.removed', 'closed_date',
    to_char(p_date, 'YYYY-MM-DD'), jsonb_build_object('removed', v_removed), null);

  return jsonb_build_object('removed', v_removed);
end;
$$;
comment on function public.admin_remove_closed_date(date) is 'แอดมินลบวันหยุด/วันปิดรับสินค้า';

revoke all on function public.admin_set_closed_date(date, text) from public, anon;
grant execute on function public.admin_set_closed_date(date, text) to authenticated;
revoke all on function public.admin_remove_closed_date(date) from public, anon;
grant execute on function public.admin_remove_closed_date(date) to authenticated;

-- ----------------------------------------------------------------------------
-- 7) admin_set_user_level — แทนที่ V2 (รองรับ 'staff', ห้ามเปลี่ยนบัญชีที่ลบแล้ว)
-- ----------------------------------------------------------------------------

create or replace function public.admin_set_user_level(p_user_id integer, p_level text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin integer := app.current_user_id();
  v_status text;
begin
  if not app.is_admin() then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'ต้องเป็นผู้ดูแลระบบ';
  end if;

  if p_level not in ('user', 'staff', 'admin') then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'สิทธิ์ไม่ถูกต้อง';
  end if;

  if p_user_id = v_admin and p_level <> 'admin' then
    raise exception using errcode = 'P0001', message = 'CANNOT_DEMOTE_SELF', detail = 'ไม่สามารถลดสิทธิ์ตัวเองได้';
  end if;

  select u.status into v_status from public.users u where u.id = p_user_id;
  if not found then
    raise exception using errcode = 'P0001', message = 'NOT_FOUND', detail = 'ไม่พบผู้ใช้';
  end if;

  if v_status = 'deleted' then
    raise exception using errcode = 'P0001', message = 'INVALID_STATE', detail = 'ผู้ใช้นี้ถูกลบบัญชีแล้ว ไม่สามารถเปลี่ยนสิทธิ์ได้';
  end if;

  update public.users set level = p_level::public.user_level where id = p_user_id;

  perform app.write_audit(v_admin, 'admin', 'user.level_changed', 'user', p_user_id::text,
    jsonb_build_object('level', p_level), null);

  return jsonb_build_object('id', p_user_id, 'level', p_level);
end;
$$;
comment on function public.admin_set_user_level(integer, text) is 'แอดมินเปลี่ยนสิทธิ์ผู้ใช้ (user / staff = เจ้าหน้าที่หน้างาน / admin) ห้ามลดสิทธิ์ตัวเอง';

revoke all on function public.admin_set_user_level(integer, text) from public, anon;
grant execute on function public.admin_set_user_level(integer, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 8) get_public_settings — แทนที่ V2 (คง key เดิมทั้งหมด + เพิ่ม key V3)
-- ----------------------------------------------------------------------------

create or replace function public.get_public_settings()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_promptpay_enabled boolean := false;
  v_result jsonb;
begin
  begin
    execute 'select promptpay_enabled from public.payment_settings where id = 1' into v_promptpay_enabled;
  exception when undefined_table then
    v_promptpay_enabled := false;
  end;

  select jsonb_build_object(
    'is_maintenance_mode', s.is_maintenance_mode,
    'allow_new_registrations', s.allow_new_registrations,
    'enable_cod', s.enable_cod,
    'image_limit', jsonb_build_object(
      'enabled', s.image_limit_enabled,
      'max_kb', s.image_max_kb,
      'max_dimension', s.image_max_dimension,
      'jpeg_quality', s.image_jpeg_quality
    ),
    'payment', jsonb_build_object(
      'promptpay_enabled', coalesce(v_promptpay_enabled, false),
      'timeout_minutes', s.payment_timeout_minutes,
      'topup_min', s.topup_min_amount,
      'topup_max', s.topup_max_amount
    ),
    'refund_window_days', ceil(s.refund_window_hours / 24.0)::integer,
    'refund_window_hours', s.refund_window_hours,
    'orders_paused', s.orders_paused,
    'orders_paused_message', s.orders_paused_message,
    'coupon_valid_days', s.coupon_valid_days,
    'ai_chat_enabled', s.ai_chat_enabled,
    'version', jsonb_build_object(
      'latest', s.latest_version,
      'min_supported', s.min_supported_version,
      'store_url', s.android_store_url,
      'message', s.update_message
    ),
    'fulfillment', jsonb_build_object(
      'pickup_enabled', s.pickup_enabled,
      'shipping_enabled', s.shipping_enabled,
      'pickup_location', s.pickup_location_text,
      'order_cutoff_time', to_char(s.order_cutoff_time, 'HH24:MI'),
      'pickup_start_time', to_char(s.pickup_start_time, 'HH24:MI'),
      'pickup_deadline_time', to_char(s.pickup_deadline_time, 'HH24:MI'),
      'daily_order_cap', s.daily_order_cap,
      'weekends_closed', s.weekends_closed
    ),
    'legal', jsonb_build_object(
      'terms', app.current_legal_version('terms'),
      'privacy', app.current_legal_version('privacy'),
      'seller_mou', app.current_legal_version('seller_mou')
    )
  )
  into v_result
  from public.system_settings s
  where s.id = 1;

  return v_result;
end;
$$;
comment on function public.get_public_settings() is 'ค่าตั้งระบบที่ปลอดภัยสำหรับ client (anon/authenticated) ทั้งหมด — ไม่มีข้อมูลลับ';

revoke all on function public.get_public_settings() from public, anon;
grant execute on function public.get_public_settings() to anon, authenticated;

commit;
