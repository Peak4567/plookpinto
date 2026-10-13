-- ============================================================================
-- Migration: 20261013000700_pickup_core.sql  (V3 M7, package BE-4 "Pickup core")
-- วันที่: 2026-10-13
--
-- เนื้อหา (ตาม supabase/DESIGN-V3.md B.10, C.6, A8/A9, A10, F.1):
--   - public.orders: คอลัมน์รับที่โรงเรียน + คูปอง, constraints, indexes,
--     ขยาย CHECK status (9 สถานะ) และ payment_method ('free')
--   - public.pickup_events (append-only log, RLS: admin select)
--   - app.orders_guard_transition            (replaced: state machine ฉบับ V3)
--   - app.pickup_date_th(date)               (internal: วันที่ภาษาไทยสำหรับแจ้งเตือน)
--   - app.next_open_day_after(date)          (internal)
--   - app.next_pickup_slot(timestamptz, bool) (internal: กฎ A8/A9 แบบ pure read)
--   - app.gen_pickup_code(date)              (internal: รหัส 4 หลักไม่ซ้ำในวันเดียวกัน)
--   - app.assign_pickup_slot(int, timestamptz) (internal: advisory lock + กำหนดวัน/รหัส)
--   - public.preview_pickup_date()           (user)
--   - public.mark_order_arrived(int)         (buyer)
--   - public.admin_set_pickup_date(int, date, text) (admin)
--   - public.svc_mark_order_paid(int, uuid)  (replaced: กำหนดรอบรับ + แจ้งเตือน payment_confirmed)
--
-- Dependencies (สร้างโดย migration ก่อนหน้า ตามชื่อใน DESIGN-V3):
--   M4: app.bkk_today(), app.bkk_now_time(), app.is_open_day(date),
--       system_settings pickup_* / order_cutoff_time / daily_order_cap / ...,
--       public.closed_dates
--   M5: app.enqueue_notification(...), public.notification_outbox
--   M6: public.coupons (FK ของ orders.coupon_id)
--
-- ความปลอดภัย: definer + set search_path = '' + schema-qualified ทั้งหมด,
-- ตรวจสิทธิ์ใน function, app.* internal revoke จากทุก role,
-- ล็อก advisory ของการกำหนดรอบ = hashtext('plk.pickup_slot') เสมอ
-- (ล็อกแถวออเดอร์ก่อน แล้วค่อยล็อก advisory เพื่อลำดับการล็อกเดียวกันทุกเส้นทาง)
--
-- Idempotent: ทุก DDL ใช้ if not exists / drop if exists / catalog lookup
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. public.orders — คอลัมน์ใหม่ (B.10)
-- ----------------------------------------------------------------------------
alter table public.orders
  add column if not exists fulfillment_method text not null default 'shipping',
  add column if not exists pickup_date date null,
  add column if not exists pickup_code text null,
  add column if not exists ready_at timestamptz null,
  add column if not exists arrived_at timestamptz null,
  add column if not exists picked_up_at timestamptz null,
  add column if not exists unclaimed_at timestamptz null,
  add column if not exists handed_over_by integer null references public.users(id),
  add column if not exists postponed_count integer not null default 0,
  add column if not exists coupon_id uuid null references public.coupons(id),
  add column if not exists coupon_discount_amount numeric(12,2) not null default 0;

comment on column public.orders.fulfillment_method is 'วิธีรับสินค้า: shipping (จัดส่งพัสดุ) หรือ pickup (รับที่โรงเรียน ประตู 7)';
comment on column public.orders.pickup_date is 'วันที่นัดรับสินค้าที่โรงเรียน (เฉพาะ pickup) กำหนดตอนชำระเงินสำเร็จ';
comment on column public.orders.pickup_code is 'รหัสรับของ 4 หลัก ไม่ซ้ำภายในวันนัดรับเดียวกัน (เฉพาะ pickup) แสดงให้ผู้ซื้อและแอดมินเท่านั้น';
comment on column public.orders.ready_at is 'เวลาที่เจ้าหน้าที่ทำเครื่องหมายว่าพร้อมรับ';
comment on column public.orders.arrived_at is 'เวลาที่ผู้ปกครองกดถึงแล้ว (เก็บเฉพาะครั้งแรก)';
comment on column public.orders.picked_up_at is 'เวลาที่ส่งมอบสินค้าให้ผู้รับแล้ว (ใช้เริ่มนับเวลาเคลม)';
comment on column public.orders.unclaimed_at is 'เวลาที่ออเดอร์ถูกทำเครื่องหมายว่าไม่ได้มารับ';
comment on column public.orders.handed_over_by is 'เจ้าหน้าที่ที่ส่งมอบสินค้า';
comment on column public.orders.postponed_count is 'จำนวนครั้งที่ถูกเลื่อนไปรอบถัดไป';
comment on column public.orders.coupon_id is 'คูปองที่ใช้กับออเดอร์นี้ (ใช้ได้ 1 ใบต่อออเดอร์)';
comment on column public.orders.coupon_discount_amount is 'ส่วนลดจากคูปอง (บาท) เก็บไว้เป็นประวัติ';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'orders_fulfillment_method_chk' and conrelid = 'public.orders'::regclass) then
    alter table public.orders
      add constraint orders_fulfillment_method_chk
      check (fulfillment_method in ('shipping', 'pickup'));
  end if;
end $$;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'orders_pickup_fields_chk' and conrelid = 'public.orders'::regclass) then
    alter table public.orders
      add constraint orders_pickup_fields_chk
      check (fulfillment_method = 'pickup' or (pickup_date is null and pickup_code is null));
  end if;
end $$;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'orders_pickup_code_chk' and conrelid = 'public.orders'::regclass) then
    alter table public.orders
      add constraint orders_pickup_code_chk
      check (pickup_code is null or pickup_code ~ '^[0-9]{4}$');
  end if;
end $$;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'orders_postponed_count_chk' and conrelid = 'public.orders'::regclass) then
    alter table public.orders
      add constraint orders_postponed_count_chk
      check (postponed_count >= 0);
  end if;
end $$;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'orders_coupon_discount_chk' and conrelid = 'public.orders'::regclass) then
    alter table public.orders
      add constraint orders_coupon_discount_chk
      check (coupon_discount_amount >= 0);
  end if;
end $$;

-- payment_method: เพิ่มค่า 'free' (ออเดอร์ที่คูปองครอบยอดทั้งหมด ไม่มีการชำระเงิน)
alter table public.orders drop constraint if exists orders_payment_method_chk;
alter table public.orders
  add constraint orders_payment_method_chk
  check (payment_method in ('wallet', 'promptpay', 'free'));

-- status: ลบ CHECK เดิมทุกตัวที่อ้างคอลัมน์ status (ไม่ว่าชื่อใด) แล้วเพิ่ม 9 สถานะ
do $$
declare
  v_col_num smallint;
  v_con record;
begin
  select attnum into v_col_num from pg_attribute
  where attrelid = 'public.orders'::regclass and attname = 'status';

  for v_con in
    select conname from pg_constraint
    where conrelid = 'public.orders'::regclass and contype = 'c' and v_col_num = any(conkey)
  loop
    execute format('alter table public.orders drop constraint %I', v_con.conname);
  end loop;
end $$;

alter table public.orders
  add constraint orders_status_chk
  check (status in (
    'awaiting_payment', 'paid', 'shipped', 'completed', 'cancelled', 'refunded',
    'ready_for_pickup', 'picked_up', 'unclaimed'
  ));

comment on constraint orders_status_chk on public.orders is 'สถานะออเดอร์ V3: 9 สถานะ (ready_for_pickup/picked_up/unclaimed เฉพาะออเดอร์รับที่โรงเรียน)';

-- ดัชนี: กันรหัสซ้ำในวันเดียวกัน และค้นรายการรับของตามวัน
create unique index if not exists orders_pickup_date_code_key
  on public.orders (pickup_date, pickup_code)
  where pickup_code is not null;

create index if not exists orders_pickup_date_status_idx
  on public.orders (pickup_date, status)
  where fulfillment_method = 'pickup';

-- ----------------------------------------------------------------------------
-- 2. public.pickup_events — log การเปลี่ยนแปลงรอบรับ (append-only)
-- ----------------------------------------------------------------------------
create table if not exists public.pickup_events (
  id bigint generated by default as identity primary key,
  order_id integer not null references public.orders(id) on delete cascade,
  event text not null check (event in (
    'assigned', 'ready', 'arrived', 'picked_up', 'unclaimed',
    'postponed', 'auto_postponed', 'admin_set', 'handover_failed'
  )),
  pickup_date date null,
  from_date date null,
  to_date date null,
  actor_user_id integer null references public.users(id) on delete set null,
  reason text null,
  created_at timestamptz not null default now()
);

comment on table public.pickup_events is 'บันทึกเหตุการณ์รอบรับสินค้า (กำหนดวัน, พร้อมรับ, ถึงแล้ว, ส่งมอบ, ไม่มารับ, เลื่อนรอบ) ใช้เป็นหลักฐานการเลื่อนและตัวชี้วัด KRI';
comment on column public.pickup_events.pickup_date is 'วันนัดรับที่เหตุการณ์นี้เกี่ยวข้อง';
comment on column public.pickup_events.from_date is 'วันนัดเดิม (กรณีเลื่อน)';
comment on column public.pickup_events.to_date is 'วันนัดใหม่ (กรณีเลื่อน)';
comment on column public.pickup_events.actor_user_id is 'ผู้กระทำ (NULL = ระบบ)';

create index if not exists pickup_events_order_created_idx on public.pickup_events (order_id, created_at);
create index if not exists pickup_events_event_date_idx on public.pickup_events (event, pickup_date);

alter table public.pickup_events enable row level security;

revoke all on table public.pickup_events from anon, authenticated;
grant select on table public.pickup_events to authenticated;

drop policy if exists pickup_events_select_admin on public.pickup_events;
create policy pickup_events_select_admin on public.pickup_events
  for select to authenticated
  using (app.is_admin());

-- ----------------------------------------------------------------------------
-- 3. app.orders_guard_transition — state machine ฉบับ V3 (B.10)
-- ----------------------------------------------------------------------------
create or replace function app.orders_guard_transition()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_allowed boolean;
begin
  if new.status is distinct from old.status then
    v_allowed := (old.status, new.status) in (
      ('awaiting_payment', 'paid'),
      ('awaiting_payment', 'cancelled'),
      ('paid', 'cancelled'),
      ('paid', 'shipped'),              -- เฉพาะ shipping (ตรวจด้านล่าง)
      ('shipped', 'completed'),
      ('paid', 'ready_for_pickup'),     -- เฉพาะ pickup
      ('paid', 'picked_up'),            -- เฉพาะ pickup
      ('ready_for_pickup', 'picked_up'),-- เฉพาะ pickup
      ('unclaimed', 'picked_up'),       -- เฉพาะ pickup
      ('ready_for_pickup', 'unclaimed'),-- เฉพาะ pickup
      ('ready_for_pickup', 'paid'),     -- เฉพาะ pickup (เลื่อนรอบ)
      ('unclaimed', 'paid'),            -- เฉพาะ pickup (เลื่อนรอบ)
      ('paid', 'refunded'),
      ('ready_for_pickup', 'refunded'),
      ('unclaimed', 'refunded'),
      ('picked_up', 'refunded'),
      ('shipped', 'refunded'),
      ('completed', 'refunded')
    );

    -- C8 (BF-1): ออเดอร์ฟรี (total_amount = 0 จากคูปองครอบยอด) ยกเลิกได้จากสถานะที่รับของแล้ว/ส่งแล้ว
    -- เฉพาะ total_amount = 0 เท่านั้น ออเดอร์ที่มียอดชำระยังยกเลิกจากสถานะเหล่านี้ไม่ได้
    if not v_allowed and new.total_amount = 0 then
      v_allowed := (old.status, new.status) in (
        ('ready_for_pickup', 'cancelled'),
        ('unclaimed', 'cancelled'),
        ('shipped', 'cancelled')
      );
    end if;

    if not v_allowed then
      raise exception using errcode = 'P0001', message = 'INVALID_STATE',
        detail = format('ไม่สามารถเปลี่ยนสถานะออเดอร์จาก %s เป็น %s ได้', old.status, new.status);
    end if;

    if (old.status, new.status) = ('paid', 'shipped') and new.fulfillment_method <> 'shipping' then
      raise exception using errcode = 'P0001', message = 'INVALID_STATE',
        detail = 'การเปลี่ยนสถานะนี้ใช้ได้เฉพาะออเดอร์จัดส่งพัสดุ';
    end if;

    if (old.status, new.status) in (
      ('paid', 'ready_for_pickup'),
      ('paid', 'picked_up'),
      ('ready_for_pickup', 'picked_up'),
      ('unclaimed', 'picked_up'),
      ('ready_for_pickup', 'unclaimed'),
      ('ready_for_pickup', 'paid'),
      ('unclaimed', 'paid')
    ) and new.fulfillment_method <> 'pickup' then
      raise exception using errcode = 'P0001', message = 'INVALID_STATE',
        detail = 'การเปลี่ยนสถานะนี้ใช้ได้เฉพาะออเดอร์รับที่โรงเรียน';
    end if;
  end if;
  return new;
end;
$$;

comment on function app.orders_guard_transition() is 'บังคับ state machine ของสถานะออเดอร์ V3 (รวมเส้นทางรับที่โรงเรียนและการจัดส่ง) ป้องกันการเปลี่ยนสถานะที่ไม่ถูกต้องจากทุกเส้นทางเขียน';

drop trigger if exists orders_guard_transition on public.orders;
create trigger orders_guard_transition
  before update of status on public.orders
  for each row execute function app.orders_guard_transition();

-- ----------------------------------------------------------------------------
-- 4. Internal helpers
-- ----------------------------------------------------------------------------

-- วันที่แบบไทย เช่น "15 ต.ค. 2569" (ปี พ.ศ.) ใช้ในข้อความแจ้งเตือน
create or replace function app.pickup_date_th(p_date date)
returns text
language sql
immutable
set search_path = ''
as $$
  select extract(day from p_date)::int::text || ' '
    || (array['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.'])[extract(month from p_date)::int]
    || ' ' || (extract(year from p_date)::int + 543)::text;
$$;

comment on function app.pickup_date_th(date) is 'แปลงวันที่เป็นข้อความไทยแบบย่อ เช่น 15 ต.ค. 2569 (internal)';
revoke all on function app.pickup_date_th(date) from public, anon, authenticated;

-- วันทำการถัดไปหลัง p_date (เลื่อนไปข้างหน้าทีละวัน ไม่เกิน 400 วัน)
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

comment on function app.next_open_day_after(date) is 'วันทำการถัดไปที่หลังจาก p_date (internal, ไม่เกิน 400 วัน คืน NULL ถ้าไม่พบ)';
revoke all on function app.next_open_day_after(date) from public, anon, authenticated;

-- รอบรับสินค้าที่ออเดอร์ซึ่งชำระเงิน ณ p_at จะได้รับ (กฎ A8/A9)
--   - วันที่ชำระ = bkk(p_at); ถ้าเป็นวันทำการและเวลา < cut-off ⇒ วันทำการถัดไป
--   - ถ้าเป็นวันทำการและเวลา >= cut-off ⇒ วันทำการถัดไปอีกวัน
--   - ถ้าเป็นวันหยุด ⇒ วันทำการถัดไป (cut-off ไม่มีผล)
--   - ข้ามวันที่เต็มโควตา daily_order_cap (นับออเดอร์ pickup ที่ยังไม่ยกเลิก) เว้นแต่ p_ignore_cap
--   - อ่านอย่างเดียว ไม่ล็อก ไม่เขียนข้อมูล; ไม่พบภายใน 366 รอบ ⇒ NULL
create or replace function app.next_pickup_slot(p_at timestamptz, p_ignore_cap boolean default false)
returns date
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_cap integer;
  v_cutoff time;
  v_day date;
  v_cand date;
  v_steps integer := 0;
  v_count integer;
begin
  if p_at is null then
    return null;
  end if;

  select s.daily_order_cap, s.order_cutoff_time
    into v_cap, v_cutoff
    from public.system_settings s
    where s.id = 1;

  v_day := (p_at at time zone 'Asia/Bangkok')::date;
  v_cand := app.next_open_day_after(v_day);

  if app.is_open_day(v_day)
     and (p_at at time zone 'Asia/Bangkok')::time >= v_cutoff then
    v_cand := app.next_open_day_after(v_cand);
  end if;

  while v_cand is not null loop
    if p_ignore_cap or v_cap is null then
      return v_cand;
    end if;

    select count(*) into v_count
      from public.orders o
      where o.fulfillment_method = 'pickup'
        and o.pickup_date = v_cand
        and o.status in ('paid', 'ready_for_pickup', 'picked_up', 'unclaimed');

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

comment on function app.next_pickup_slot(timestamptz, boolean) is 'คำนวณวันรับสินค้าถัดไปตามกฎ cut-off และโควตาต่อวัน (internal, อ่านอย่างเดียว ไม่ล็อก)';
revoke all on function app.next_pickup_slot(timestamptz, boolean) from public, anon, authenticated;

-- รหัส 4 หลักที่ไม่ซ้ำกับออเดอร์อื่นในวัน p_date: สุ่ม 200 ครั้ง แล้วไล่ 0000-9999
-- คืน NULL เมื่อไม่มีรหัสว่างเลย (ผู้เรียกต้องย้ายไปวันถัดไป)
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
    -- B5: สุ่มจาก gen_random_uuid() (CSPRNG ในตัว PostgreSQL 13+ ไม่ต้องพึ่ง pgcrypto/random())
    -- ใช้ 4 ไบต์แรก (0..2^32-1) แล้วปฏิเสธค่าที่เกิน 429496*10000 เพื่อไม่ให้เอียงเมื่อ mod 10000
    loop
      v_bytes := decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
      v_rand := get_byte(v_bytes, 0)::bigint * 16777216
              + get_byte(v_bytes, 1)::bigint * 65536
              + get_byte(v_bytes, 2)::bigint * 256
              + get_byte(v_bytes, 3)::bigint;
      exit when v_rand < 4294960000;
    end loop;
    v_code := lpad((v_rand % 10000)::text, 4, '0');
    if not exists (
      select 1 from public.orders o
      where o.pickup_date = p_date and o.pickup_code = v_code
    ) then
      return v_code;
    end if;
  end loop;

  for v_i in 0..9999 loop
    v_code := lpad(v_i::text, 4, '0');
    if not exists (
      select 1 from public.orders o
      where o.pickup_date = p_date and o.pickup_code = v_code
    ) then
      return v_code;
    end if;
  end loop;

  return null;
end;
$$;

comment on function app.gen_pickup_code(date) is 'สร้างรหัสรับของ 4 หลักที่ไม่ซ้ำในวันนัดรับเดียวกัน (internal; ผู้เรียกต้องถือ advisory lock plk.pickup_slot)';
revoke all on function app.gen_pickup_code(date) from public, anon, authenticated;

-- กำหนดวันนัดรับ + รหัสให้ออเดอร์ pickup (ใช้ตอนชำระเงินสำเร็จ)
-- ล็อก advisory ทั้งระบบก่อนอ่านโควตา ⇒ ไม่มีออเดอร์สองรายการแย่งโควตาวันเดียวกัน
-- หาไม่เจอ ⇒ เขียน audit pickup.slot_failed แล้วคืน NULL (ออเดอร์คง pickup_date = NULL)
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
  select * into v_order
    from public.orders
    where id = p_order_id
    for update;

  if not found then
    raise exception using errcode = 'P0001', message = 'NOT_FOUND', detail = 'ไม่พบออเดอร์';
  end if;

  if v_order.fulfillment_method <> 'pickup' then
    raise exception using errcode = 'P0001', message = 'WRONG_FULFILLMENT', detail = 'ออเดอร์นี้ไม่ใช่การรับสินค้าที่โรงเรียน';
  end if;

  perform pg_advisory_xact_lock(hashtext('plk.pickup_slot'));

  v_date := app.next_pickup_slot(p_at, false);
  while v_date is not null loop
    v_code := app.gen_pickup_code(v_date);
    exit when v_code is not null;

    -- วันนั้นไม่มีรหัสว่างแล้ว ⇒ ถือว่าเต็ม ย้ายไปวันทำการถัดไป
    v_guard := v_guard + 1;
    if v_guard > 400 then
      v_date := null;
      exit;
    end if;
    v_date := app.next_pickup_slot((v_date::timestamp + interval '1 hour') at time zone 'Asia/Bangkok', false);
  end loop;

  if v_date is null then
    perform app.write_audit(null, 'system', 'pickup.slot_failed', 'order', p_order_id::text,
      jsonb_build_object('at', p_at));

    -- C3: แจ้งผู้ซื้อทุกเส้นทาง (promptpay / wallet / free) ว่ายังไม่มีวันรับ
    perform app.enqueue_notification(
      v_order.user_id,
      'payment_confirmed',
      'ชำระเงินสำเร็จ',
      'ออเดอร์ ' || v_order.order_no || ' ชำระเงินแล้ว ทีมงานจะแจ้งวันรับสินค้าให้ทราบอีกครั้ง',
      jsonb_build_object('route', '/order/track/' || p_order_id::text, 'order_id', p_order_id::text),
      'slot_failed:' || p_order_id::text
    );
    return null;
  end if;

  update public.orders
    set pickup_date = v_date,
        pickup_code = v_code
    where id = p_order_id;

  insert into public.pickup_events (order_id, event, pickup_date)
    values (p_order_id, 'assigned', v_date);

  return v_date;
end;
$$;

comment on function app.assign_pickup_slot(integer, timestamptz) is 'กำหนดวันนัดรับและรหัสรับของให้ออเดอร์ pickup ภายใต้ advisory lock (internal) คืน NULL และ audit pickup.slot_failed เมื่อหาวันไม่เจอ';
revoke all on function app.assign_pickup_slot(integer, timestamptz) from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 5. public.preview_pickup_date() — ประมาณการวันรับ (ไม่ล็อก ไม่เขียน)
-- ----------------------------------------------------------------------------
create or replace function public.preview_pickup_date()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid integer;
  v_s record;
  v_today date;
  v_now_time time;
  v_after boolean;
  v_date date := null;
  v_count integer;
  v_remaining integer := null;
begin
  v_uid := app.current_user_id();
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'NOT_AUTHENTICATED', detail = 'กรุณาเข้าสู่ระบบก่อนดำเนินการ';
  end if;

  select * into v_s from public.system_settings where id = 1;

  v_today := app.bkk_today();
  v_now_time := app.bkk_now_time();
  v_after := app.is_open_day(v_today) and v_now_time >= v_s.order_cutoff_time;

  if v_s.pickup_enabled then
    v_date := app.next_pickup_slot(now(), false);
    if v_date is not null and v_date > v_today + v_s.pickup_max_advance_days then
      v_date := null;
    end if;
  end if;

  if v_date is not null and v_s.daily_order_cap is not null then
    select count(*) into v_count
      from public.orders o
      where o.fulfillment_method = 'pickup'
        and o.pickup_date = v_date
        and o.status in ('paid', 'ready_for_pickup', 'picked_up', 'unclaimed');
    v_remaining := greatest(v_s.daily_order_cap - v_count, 0);
  end if;

  return jsonb_build_object(
    'enabled', v_s.pickup_enabled,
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

comment on function public.preview_pickup_date() is 'ประมาณการวันรับสินค้าที่โรงเรียนสำหรับตะกร้าปัจจุบัน (เป็นค่าประมาณ วันจริงกำหนดตอนชำระเงินสำเร็จ)';
revoke all on function public.preview_pickup_date() from public, anon;
grant execute on function public.preview_pickup_date() to authenticated;

-- ----------------------------------------------------------------------------
-- 6. public.mark_order_arrived(p_order_id) — ผู้ซื้อกด "ถึงแล้ว"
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
  v_uid := app.current_user_id();
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'NOT_AUTHENTICATED', detail = 'กรุณาเข้าสู่ระบบก่อนดำเนินการ';
  end if;

  select * into v_order
    from public.orders
    where id = p_order_id and user_id = v_uid
    for update;

  if not found then
    raise exception using errcode = 'P0001', message = 'NOT_FOUND', detail = 'ไม่พบออเดอร์';
  end if;

  if v_order.fulfillment_method <> 'pickup' then
    raise exception using errcode = 'P0001', message = 'WRONG_FULFILLMENT', detail = 'ออเดอร์นี้ไม่ใช่การรับสินค้าที่โรงเรียน';
  end if;

  if v_order.status in ('paid', 'ready_for_pickup') then
    if v_order.pickup_date is distinct from app.bkk_today() then
      raise exception using errcode = 'P0001', message = 'NOT_PICKUP_DAY', detail = 'ยังไม่ถึงวันรับสินค้าของออเดอร์นี้';
    end if;
  elsif v_order.status <> 'unclaimed' then
    raise exception using errcode = 'P0001', message = 'INVALID_STATE', detail = 'ออเดอร์นี้ไม่อยู่ในสถานะที่แจ้งว่าถึงแล้วได้';
  end if;

  -- idempotent: คงเวลาแรกที่แจ้งไว้
  if v_order.arrived_at is not null then
    return jsonb_build_object('order_id', p_order_id, 'arrived_at', v_order.arrived_at);
  end if;

  update public.orders
    set arrived_at = now()
    where id = p_order_id
    returning arrived_at into v_arrived;

  insert into public.pickup_events (order_id, event, pickup_date, actor_user_id)
    values (p_order_id, 'arrived', v_order.pickup_date, v_uid);

  perform app.write_audit(v_uid, 'user', 'pickup.arrived', 'order', p_order_id::text,
    jsonb_build_object('pickup_date', v_order.pickup_date, 'status', v_order.status));

  return jsonb_build_object('order_id', p_order_id, 'arrived_at', v_arrived);
end;
$$;

comment on function public.mark_order_arrived(integer) is 'ผู้ซื้อแจ้งว่ามาถึงที่ประตู 7 แล้ว (idempotent เก็บเฉพาะเวลาแรก)';
revoke all on function public.mark_order_arrived(integer) from public, anon;
grant execute on function public.mark_order_arrived(integer) to authenticated;

-- ----------------------------------------------------------------------------
-- 7. public.admin_set_pickup_date(p_order_id, p_date, p_reason) — แอดมินแก้วันรับ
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
  v_today date;
begin
  v_uid := app.current_user_id();
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'NOT_AUTHENTICATED', detail = 'กรุณาเข้าสู่ระบบก่อนดำเนินการ';
  end if;
  if not app.is_admin() then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'ไม่มีสิทธิ์เข้าถึง';
  end if;

  if p_reason is null or char_length(trim(p_reason)) < 3 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'กรุณาระบุเหตุผลอย่างน้อย 3 ตัวอักษร';
  end if;

  v_today := app.bkk_today();
  if p_date is null or p_date < v_today or not app.is_open_day(p_date) then
    raise exception using errcode = 'P0001', message = 'DATE_INVALID', detail = 'วันที่รับสินค้าต้องเป็นวันทำการ ไม่ใช่วันหยุด และไม่ย้อนหลัง';
  end if;

  select * into v_order
    from public.orders
    where id = p_order_id
    for update;

  if not found then
    raise exception using errcode = 'P0001', message = 'NOT_FOUND', detail = 'ไม่พบออเดอร์';
  end if;

  if v_order.fulfillment_method <> 'pickup' then
    raise exception using errcode = 'P0001', message = 'WRONG_FULFILLMENT', detail = 'ออเดอร์นี้ไม่ใช่การรับสินค้าที่โรงเรียน';
  end if;

  if v_order.status not in ('paid', 'ready_for_pickup', 'unclaimed') then
    raise exception using errcode = 'P0001', message = 'INVALID_STATE', detail = 'ออเดอร์นี้ไม่อยู่ในสถานะที่เปลี่ยนวันรับได้';
  end if;

  -- ล็อกหลังล็อกแถวออเดอร์ (ลำดับเดียวกับ assign_pickup_slot) ไม่สนใจโควตา
  perform pg_advisory_xact_lock(hashtext('plk.pickup_slot'));

  v_code := app.gen_pickup_code(p_date);
  if v_code is null then
    raise exception using errcode = 'P0001', message = 'DATE_INVALID', detail = 'วันที่นี้ไม่มีรหัสรับของว่างแล้ว';
  end if;

  v_old_date := v_order.pickup_date;

  update public.orders
    set status = 'paid',
        pickup_date = p_date,
        pickup_code = v_code,
        ready_at = null,
        arrived_at = null
    where id = p_order_id;

  insert into public.pickup_events (order_id, event, pickup_date, from_date, to_date, actor_user_id, reason)
    values (p_order_id, 'admin_set', p_date, v_old_date, p_date, v_uid, p_reason);

  perform app.enqueue_notification(
    v_order.user_id,
    'pickup_postponed',
    'เลื่อนวันรับสินค้า',
    'ออเดอร์ ' || v_order.order_no || ' เลื่อนเป็นวันที่ ' || app.pickup_date_th(p_date),
    jsonb_build_object('route', '/order/track/' || p_order_id::text, 'order_id', p_order_id::text),
    'postpone:' || p_order_id::text || ':' || to_char(p_date, 'YYYY-MM-DD')
  );

  perform app.write_audit(v_uid, 'admin', 'pickup.admin_set', 'order', p_order_id::text,
    jsonb_build_object('from_date', v_old_date, 'to_date', p_date, 'reason', p_reason));

  return jsonb_build_object(
    'order_id', p_order_id,
    'pickup_date', to_char(p_date, 'YYYY-MM-DD'),
    'pickup_code', v_code
  );
end;
$$;

comment on function public.admin_set_pickup_date(integer, date, text) is 'แอดมินกำหนดวันรับสินค้าใหม่ให้ออเดอร์ (ข้ามโควตา) สร้างรหัสใหม่ และแจ้งผู้ซื้อ';
revoke all on function public.admin_set_pickup_date(integer, date, text) from public, anon;
grant execute on function public.admin_set_pickup_date(integer, date, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 8. public.svc_mark_order_paid(p_order_id, p_payment_id) — service (replaced)
--    V2 body + กำหนดรอบรับ (pickup) + แจ้งเตือน payment_confirmed
--    idempotent: ออเดอร์ที่จ่ายแล้วคืนค่าเดิม ไม่กำหนดรอบซ้ำและไม่แจ้งเตือนซ้ำ
-- ----------------------------------------------------------------------------
create or replace function public.svc_mark_order_paid(p_order_id int, p_payment_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order record;
  v_pickup_date date;
  v_body text;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception using errcode = 'P0001', message = 'NOT_FOUND', detail = 'ไม่พบออเดอร์';
  end if;

  if v_order.status = 'paid' then
    return jsonb_build_object('order_id', v_order.id, 'status', 'paid', 'pickup_date', v_order.pickup_date);
  end if;

  if v_order.status <> 'awaiting_payment' then
    raise exception using errcode = 'P0001', message = 'INVALID_STATE', detail = 'ออเดอร์นี้ไม่อยู่ในสถานะรอชำระเงิน';
  end if;

  update public.orders set status = 'paid', paid_at = now() where id = p_order_id;

  update public.products p set sold = p.sold + oi.qty
  from public.order_items oi
  where oi.order_id = p_order_id and oi.product_id = p.id;

  v_pickup_date := null;
  if v_order.fulfillment_method = 'pickup' then
    v_pickup_date := app.assign_pickup_slot(p_order_id, now());
  end if;

  perform app.write_audit(null, 'service', 'order.paid', 'order', p_order_id::text,
    jsonb_build_object('payment_id', p_payment_id, 'fulfillment_method', v_order.fulfillment_method,
                       'pickup_date', v_pickup_date));

  -- pickup ที่ยังไม่มีรอบ: app.assign_pickup_slot แจ้งผู้ซื้อไปแล้ว (dedupe slot_failed:<id>) จึงไม่แจ้งซ้ำ
  if not (v_order.fulfillment_method = 'pickup' and v_pickup_date is null) then
    if v_order.fulfillment_method = 'pickup' then
      v_body := 'ออเดอร์ ' || v_order.order_no || ' นัดรับวันที่ ' || app.pickup_date_th(v_pickup_date)
        || ' ที่ประตู 7 (ดูรหัสรับของในแอป)';
    else
      v_body := 'ออเดอร์ ' || v_order.order_no || ' ชำระเงินแล้ว ร้านค้ากำลังเตรียมจัดส่ง';
    end if;

    perform app.enqueue_notification(
      v_order.user_id,
      'payment_confirmed',
      'ชำระเงินสำเร็จ',
      v_body,
      jsonb_build_object('route', '/order/track/' || p_order_id::text, 'order_id', p_order_id::text),
      'paid:' || p_order_id::text
    );
  end if;

  return jsonb_build_object('order_id', p_order_id, 'status', 'paid', 'pickup_date', v_pickup_date);
end;
$$;

comment on function public.svc_mark_order_paid(int, uuid) is 'service-only: ยืนยันการชำระเงินของออเดอร์ (idempotent) กำหนดรอบรับให้ออเดอร์ pickup และแจ้งเตือน payment_confirmed';
revoke all on function public.svc_mark_order_paid(int, uuid) from public, anon, authenticated;
grant execute on function public.svc_mark_order_paid(int, uuid) to service_role;

commit;
