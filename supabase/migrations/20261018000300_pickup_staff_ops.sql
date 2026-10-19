-- ============================================================================
-- Migration: 20261018000300_pickup_staff_ops.sql  (BE-2 · รับที่โรงเรียน ส่วน B: เจ้าหน้าที่/รอบปิดวัน)
-- วันที่: 2026-10-18
-- ที่มา: V3 20261013000900_pickup_staff_ops.sql (+ V3-REVIEW-FIXES C1/C2/C8) ปรับเป็นสถานะของ escrow
-- เอกสาร: docs/PORT-V3-PLAN.md §1, §3.2, §8 (ข้อ 1, 2, 5, 6, 7 เป็นข้อผูกมัด)
--
-- ผูกกับ escrow / BE-1:
--   * วิธีรับ = orders.delivery_method = 'school'; เจ้าหน้าที่รับของเข้าระบบด้วย staff_receive_order เดิม (ปล่อยเงินตรงนั้น)
--   * รหัส 4 หลักอยู่ที่ public.pickup_codes เท่านั้น (ไม่อยู่บน orders) — ไม่ส่งรหัสในรายการใดของเจ้าหน้าที่
--   * staff_handover_order ไม่ปิดออเดอร์ — บันทึก handed_over_at/handed_over_by แล้วผู้ซื้อกดยืนยันเอง
--   * buyer_confirm_received (school) ต้องผ่านการส่งมอบแล้วเมื่อออเดอร์มีรหัส (ออเดอร์เก่าไม่มีรหัสเดิมทุกประการ)
--   * auto_complete_orders (school): นับจากวันส่งมอบ (หรือวันนัดรับถ้ายังไม่ส่งมอบ) + school_auto_close_days
--     การปล่อยเงินร้านค้า (school) ไม่เปลี่ยน: ปล่อยตอน staff_receive_order เหมือนเดิม
--   * unclaimed: ไม่มีการยกเลิกอัตโนมัติ; ยังส่งมอบได้ในวันทำการถัดไปด้วยรหัสเดิม
--   * ของยังไม่ถึงโรงเรียนก่อนวันนัด: เลื่อนอัตโนมัติไม่เกิน 3 ครั้ง (นับ orders.postponed_count) แล้วแจ้งแอดมิน
--   * การแจ้งผู้ซื้อเมื่อเลื่อนวัน = trigger pickup_events ใน …000650 (ไม่ทำซ้ำที่นี่)
--
-- ฟังก์ชันภายใน (app.*, ไม่ลงทะเบียน): pickup_postpone_order, pickup_notify_admins
-- ฟังก์ชันที่แก้ (คงชื่อ/อาร์กิวเมนต์/สิทธิ์เดิม): buyer_confirm_received(int,int), auto_complete_orders()
-- RPC ของ client (ลงทะเบียนท้ายไฟล์, ไม่มีพารามิเตอร์ตัวตน):
--   staff_list_pickup_orders(date,text,text,integer,integer) (มี buyer_phone; ไม่มีที่อยู่/รหัส), staff_pack_list(date),
--   staff_handover_order(integer,text), staff_mark_unclaimed(integer[]), staff_postpone_order(integer,text)
-- service (cron ตั้งเวลาใน …001400): svc_close_pickup_day()
--
-- Idempotent: create or replace / drop policy if exists; สิทธิ์ตั้งซ้ำได้
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. app.pickup_notify_admins — แจ้งแอดมินทุกคนให้ตัดสินใจรอบรับ (internal)
--    dedupe ต่อ (ออเดอร์, วันนัด, แอดมิน) ⇒ รันซ้ำไม่ส่งซ้ำ
-- ----------------------------------------------------------------------------
create or replace function app.pickup_notify_admins(
  p_order_id integer,
  p_pickup_date date,
  p_body text
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  v_n integer := 0;
begin
  for r in
    select u.id
    from public.users u
    where u.level::text = 'admin'
      and u.status = 'active'
    order by u.id
  loop
    perform app.enqueue_notification(
      r.id,
      'pickup_admin_review',
      'ต้องตัดสินใจรอบรับสินค้า',
      p_body,
      jsonb_build_object('order_id', p_order_id::text, 'route', '/admin/orders'),
      'pickup_review:' || p_order_id::text || ':'
        || coalesce(to_char(p_pickup_date, 'YYYY-MM-DD'), 'none') || ':' || r.id::text
    );
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;
comment on function app.pickup_notify_admins(integer, date, text) is
  'แจ้งแอดมินทุกคนให้ตัดสินใจเรื่องรอบรับของออเดอร์ (internal; dedupe ต่อออเดอร์/วันนัด/แอดมิน)';
revoke all on function app.pickup_notify_admins(integer, date, text) from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 2. app.pickup_postpone_order — เลื่อนออเดอร์ school ไปรอบถัดไป (internal)
--    ใช้ร่วมกันระหว่าง staff_postpone_order และ svc_close_pickup_day
--    วันนัดในอดีต (cron หยุดทำงานช่วงหนึ่ง) ยึดวันนี้เป็นฐานก่อน มิฉะนั้นวันใหม่ยังอยู่ในอดีต
--    และจะถูกเลื่อนซ้ำทุกรอบ (from_date ของ pickup_events จึงเป็นวันนี้ในกรณีนั้น)
--    คืนวันนัดใหม่; ไม่มีรอบว่างจาก pickup_reschedule_next ⇒ raise PICKUP_FULL
-- ----------------------------------------------------------------------------
create or replace function app.pickup_postpone_order(
  p_order_id integer,
  p_actor integer,
  p_event text,
  p_reason text
)
returns date
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_o public.orders%rowtype;
  v_today date := app.bkk_today();
  v_new date;
begin
  select * into v_o from public.orders where id = p_order_id for update;
  if not found then
    raise exception using errcode = 'P0001', message = 'ไม่พบออเดอร์', detail = 'NOT_FOUND';
  end if;

  if v_o.pickup_date is not null and v_o.pickup_date < v_today then
    update public.orders set pickup_date = v_today where id = p_order_id;
  end if;

  v_new := app.pickup_reschedule_next(p_order_id, p_actor, p_event, p_reason);

  update public.orders
    set postponed_count = postponed_count + 1
    where id = p_order_id;

  return v_new;
end;
$$;
comment on function app.pickup_postpone_order(integer, integer, text, text) is
  'เลื่อนออเดอร์ school ไปรอบถัดไป นับ postponed_count +1 (internal; ล็อกแถวเอง; raise PICKUP_FULL เมื่อไม่มีรอบว่าง)';
revoke all on function app.pickup_postpone_order(integer, integer, text, text) from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 3. public.buyer_confirm_received(p_order_id, p_user_id) — แก้เฉพาะ school (แผน §8 ข้อ 1)
--    home: เหมือนเดิมทุกประการ (shipped / ready_for_pickup, ปล่อยเงินเมื่อ held)
--    school: ready_for_pickup หรือ unclaimed; ถ้ามีรหัส (ออเดอร์หลัง BE-1) ต้องผ่านการส่งมอบแล้ว
--            ไม่แตะการปล่อยเงิน (school ปล่อยตอน staff_receive_order)
-- ----------------------------------------------------------------------------
create or replace function public.buyer_confirm_received(p_order_id integer, p_user_id integer)
returns json
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_order public.orders%rowtype;
  v_has_code boolean;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'ไม่พบคำสั่งซื้อนี้';
  end if;
  if v_order.user_id is distinct from p_user_id then
    raise exception 'คำสั่งซื้อนี้ไม่ใช่ของคุณ';
  end if;

  if v_order.delivery_method = 'school' then
    if v_order.status not in ('ready_for_pickup', 'unclaimed') then
      raise exception 'ยังไม่สามารถยืนยันการรับสินค้าได้ (สินค้ายังไม่พร้อมรับ หรือคำสั่งซื้อปิดไปแล้ว)';
    end if;

    select exists (select 1 from public.pickup_codes pc where pc.order_id = p_order_id) into v_has_code;
    if v_has_code and v_order.handed_over_at is null then
      raise exception using errcode = 'P0001',
        message = 'ยังไม่ได้รับมอบสินค้าที่โรงเรียน กรุณาให้เจ้าหน้าที่ยืนยันรหัสรับของก่อน',
        detail = 'NOT_HANDED_OVER';
    end if;
  else
    if v_order.status not in ('shipped', 'ready_for_pickup') then
      raise exception 'ยังไม่สามารถยืนยันการรับสินค้าได้ (สินค้ายังไม่ถูกจัดส่ง/ยังไม่พร้อมรับ หรือคำสั่งซื้อปิดไปแล้ว)';
    end if;
  end if;

  if v_order.return_status = 'open' then
    raise exception 'มีคำขอคืนสินค้าที่รอแอดมินตรวจสอบ ไม่สามารถยืนยันการรับสินค้าได้';
  end if;

  update public.orders
    set status = 'completed', completed_at = now(), completion_type = 'buyer'
    where id = p_order_id
    returning * into v_order;

  -- home เท่านั้นที่ปล่อยเงินตอนยืนยัน (school ปล่อยไปแล้วตอน staff_receive_order)
  if v_order.delivery_method = 'home' and v_order.escrow_status = 'held' then
    perform public.release_order_payment(p_order_id);
    select * into v_order from public.orders where id = p_order_id;
  end if;

  return json_build_object('success', true, 'order', to_jsonb(v_order));
end;
$fn$;
comment on function public.buyer_confirm_received(integer, integer) is
  'ผู้ซื้อยืนยันรับสินค้า (home: ปล่อยเงินร้านถ้ายังพัก; school: ต้องผ่านการส่งมอบด้วยรหัสก่อนเมื่อมีรหัส)';
-- impl รับเฉพาะ service_role (client เรียกผ่าน wrapper buyer_confirm_received(int) ที่ใช้ตัวตนจาก JWT)
revoke all on function public.buyer_confirm_received(integer, integer) from public, anon, authenticated;
grant execute on function public.buyer_confirm_received(integer, integer) to service_role;

-- ----------------------------------------------------------------------------
-- 4. public.auto_complete_orders() — ปิดอัตโนมัติ (service only, pg_cron รายชั่วโมง)
--    home: เหมือนเดิมทุกประการ
--    school: ready_for_pickup (หรือ unclaimed ที่ส่งมอบแล้ว) และ
--            วันฐาน + school_auto_close_days < วันนี้ (Asia/Bangkok)
--            วันฐาน = วันส่งมอบ ถ้ามี; ไม่เช่นนั้นวันนัดรับ; ไม่เช่นนั้นวันที่เจ้าหน้าที่รับของ
--            unclaimed ที่ยังไม่ส่งมอบไม่ถูกปิดอัตโนมัติ (ไม่ยกเลิกอัตโนมัติ ตามแผน §8 ข้อ 2)
-- ----------------------------------------------------------------------------
create or replace function public.auto_complete_orders()
returns integer
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_home_days integer;
  v_school_days integer;
  v_count integer := 0;
  v_n integer;
  r record;
  v_order public.orders%rowtype;
begin
  select coalesce(s.home_auto_close_days, 7), coalesce(s.school_auto_close_days, 3)
    into v_home_days, v_school_days
    from public.system_settings s where s.id = 1;
  v_home_days := coalesce(v_home_days, 7);
  v_school_days := coalesce(v_school_days, 3);

  for r in
    select o.id from public.orders o
    where o.status = 'shipped'
      and o.delivery_method = 'home'
      and o.return_status is distinct from 'open'
      and now() >= coalesce(o.auto_close_at, o.shipped_at + make_interval(days => v_home_days))
    order by o.id
  loop
    begin
      select * into v_order from public.orders o where o.id = r.id for update;
      if v_order.status = 'shipped' and v_order.return_status is distinct from 'open' then
        update public.orders
          set status = 'completed', completed_at = now(), completion_type = 'auto'
          where id = r.id;
        if v_order.escrow_status = 'held' then
          perform public.release_order_payment(r.id);
        end if;
        v_count := v_count + 1;
      end if;
    exception when others then
      raise warning 'auto_complete_orders: order % failed: %', r.id, sqlerrm;
    end;
  end loop;

  update public.orders o
    set status = 'completed', completed_at = now(), completion_type = 'auto'
    where o.delivery_method = 'school'
      and o.return_status is distinct from 'open'
      and (
        o.status = 'ready_for_pickup'
        or (o.status = 'unclaimed' and o.handed_over_at is not null)
      )
      and coalesce(
            (o.handed_over_at at time zone 'Asia/Bangkok')::date,
            o.pickup_date,
            (o.arrived_at at time zone 'Asia/Bangkok')::date
          ) + v_school_days < app.bkk_today()
      -- ออเดอร์ที่มีรหัสรับของต้องผ่านการส่งมอบ (handed_over_at) ก่อน ไม่ปิดอัตโนมัติ (ผู้ซื้อยังไม่ได้รับของ)
      and (
        o.handed_over_at is not null
        or not exists (select 1 from public.pickup_codes pc where pc.order_id = o.id)
      );
  get diagnostics v_n = row_count;

  return v_count + v_n;
end;
$fn$;
comment on function public.auto_complete_orders() is
  'ปิดออเดอร์อัตโนมัติ: home หลังจัดส่ง; school นับจากวันส่งมอบ/วันนัดรับ + school_auto_close_days (service only)';
revoke all on function public.auto_complete_orders() from public, anon, authenticated;
grant execute on function public.auto_complete_orders() to service_role;

-- ----------------------------------------------------------------------------
-- 5. public.staff_list_pickup_orders — รายการรับของ (เจ้าหน้าที่)
--    เห็นเฉพาะชื่อผู้ซื้อและรายการสินค้า (ไม่มีเบอร์/ที่อยู่ และไม่มีรหัสรับของ)
--    ค้นด้วยเลขที่ออเดอร์หรือชื่อผู้ซื้อเท่านั้น (ไม่ค้นด้วยรหัสรับของ กันการไล่เดารหัส)
--    ออเดอร์ unclaimed แสดงในรายการของวันนี้เท่านั้น (รับได้ในวันเปิดถัดไป)
-- ----------------------------------------------------------------------------
create or replace function public.staff_list_pickup_orders(
  p_date date default null,
  p_status text default null,
  p_search text default null,
  p_limit integer default 200,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid integer;
  v_today date;
  v_day date;
  v_search text;
  v_orders jsonb;
  v_total integer;
  v_awaiting integer;
  v_ready integer;
  v_completed integer;
  v_unclaimed integer;
  v_arrived integer;
  v_handed integer;
begin
  v_uid := app.require_user();
  perform app.require_staff();

  if p_status is not null and p_status not in ('paid', 'preparing', 'to_school', 'ready_for_pickup', 'unclaimed', 'completed') then
    raise exception using errcode = 'P0001', message = 'สถานะไม่ถูกต้อง', detail = 'VALIDATION_ERROR';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 500 or p_offset is null or p_offset < 0 then
    raise exception using errcode = 'P0001', message = 'ค่าแบ่งหน้าไม่ถูกต้อง', detail = 'VALIDATION_ERROR';
  end if;

  v_search := nullif(btrim(coalesce(p_search, '')), '');
  if v_search is not null and char_length(v_search) > 50 then
    raise exception using errcode = 'P0001', message = 'คำค้นหายาวเกิน 50 ตัวอักษร', detail = 'VALIDATION_ERROR';
  end if;

  v_today := app.bkk_today();
  v_day := coalesce(p_date, v_today);

  with base as (
    select o.id, o.status, o.buyer_arrived_at, o.handed_over_at
    from public.orders o
    where o.delivery_method = 'school'
      and o.status in ('paid', 'preparing', 'to_school', 'ready_for_pickup', 'unclaimed', 'completed')
      and (o.pickup_date = v_day or (o.status = 'unclaimed' and v_day = v_today))
  )
  select
    count(*),
    count(*) filter (where b.status in ('paid', 'preparing', 'to_school')),
    count(*) filter (where b.status = 'ready_for_pickup'),
    count(*) filter (where b.status = 'completed'),
    count(*) filter (where b.status = 'unclaimed'),
    count(*) filter (where b.buyer_arrived_at is not null and b.status <> 'completed'),
    count(*) filter (where b.handed_over_at is not null and b.status in ('ready_for_pickup', 'unclaimed'))
    into v_total, v_awaiting, v_ready, v_completed, v_unclaimed, v_arrived, v_handed
  from base b;

  select coalesce(jsonb_agg(x.j order by x.rk, x.id), '[]'::jsonb)
    into v_orders
  from (
    select
      o.id,
      case
        when o.status = 'ready_for_pickup' and o.buyer_arrived_at is not null then 0
        when o.status = 'ready_for_pickup' then 1
        when o.status = 'unclaimed' then 2
        when o.status in ('paid', 'preparing', 'to_school') then 3
        else 4
      end as rk,
      jsonb_build_object(
        'order_id', o.id,
        'order_no', o.order_no,
        'status', o.status,
        'buyer_name', coalesce(nullif(btrim(concat(u.first_name, ' ', u.last_name)), ''), u.username),
        'buyer_phone', u.phone,
        'shop_name', sh.shop_name,
        'item_count', (select coalesce(sum(oi.qty), 0) from public.order_items oi where oi.order_id = o.id),
        'items', (
          select coalesce(jsonb_agg(
                   jsonb_build_object('product_name', oi.product_name, 'qty', oi.qty)
                   order by oi.id), '[]'::jsonb)
          from public.order_items oi
          where oi.order_id = o.id
        ),
        'pickup_date', to_char(o.pickup_date, 'YYYY-MM-DD'),
        'buyer_arrived_at', o.buyer_arrived_at,
        'handed_over_at', o.handed_over_at,
        'unclaimed_at', o.unclaimed_at,
        'postponed_count', o.postponed_count,
        'completed_at', o.completed_at
      ) as j
    from public.orders o
    join public.users u on u.id = o.user_id
    left join public.users su on su.username = o.seller_username
    left join lateral (
      select s.shop_name
      from public.shops s
      where s.user_id = su.id
      order by (s.status::text = 'approved') desc, s.created_at desc
      limit 1
    ) sh on true
    where o.delivery_method = 'school'
      and o.status in ('paid', 'preparing', 'to_school', 'ready_for_pickup', 'unclaimed', 'completed')
      and (o.pickup_date = v_day or (o.status = 'unclaimed' and v_day = v_today))
      and (p_status is null or o.status = p_status)
      and (
        v_search is null
        or position(lower(v_search) in lower(coalesce(o.order_no, ''))) > 0
        or position(lower(v_search) in lower(coalesce(u.first_name, '') || ' ' || coalesce(u.last_name, ''))) > 0
      )
    order by rk, o.id
    limit p_limit offset p_offset
  ) x;

  return jsonb_build_object(
    'date', to_char(v_day, 'YYYY-MM-DD'),
    'counts', jsonb_build_object(
      'total', v_total,
      'awaiting_goods', v_awaiting,
      'ready_for_pickup', v_ready,
      'completed', v_completed,
      'unclaimed', v_unclaimed,
      'arrived', v_arrived,
      'handed_over', v_handed
    ),
    'orders', v_orders
  );
end;
$$;
comment on function public.staff_list_pickup_orders(date, text, text, integer, integer) is
  'เจ้าหน้าที่: รายการรับของที่โรงเรียนตามวัน (ชื่อผู้ซื้อและรายการสินค้าเท่านั้น ไม่มีที่อยู่/รหัสรับของ) ค้นด้วยเลขออเดอร์/ชื่อเท่านั้น';
revoke all on function public.staff_list_pickup_orders(date, text, text, integer, integer) from public, anon;
grant execute on function public.staff_list_pickup_orders(date, text, text, integer, integer) to authenticated;

-- ----------------------------------------------------------------------------
-- 6. public.staff_pack_list — รายการจัดของรวมตามสินค้า/ร้าน (เจ้าหน้าที่)
--    ออเดอร์ school สถานะ paid, preparing, to_school, ready_for_pickup ของวันนัดนั้น
--    received_qty = จำนวนที่เจ้าหน้าที่รับเข้าแล้ว (ready_for_pickup)
-- ----------------------------------------------------------------------------
create or replace function public.staff_pack_list(p_date date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid integer;
  v_day date;
  v_total integer;
  v_by_product jsonb;
  v_by_shop jsonb;
begin
  v_uid := app.require_user();
  perform app.require_staff();

  v_day := coalesce(p_date, app.bkk_today());

  select count(*) into v_total
  from public.orders o
  where o.delivery_method = 'school'
    and o.status in ('paid', 'preparing', 'to_school', 'ready_for_pickup')
    and o.pickup_date = v_day;

  select coalesce(jsonb_agg(x.j order by x.shop_name nulls last, x.product_name, x.product_id), '[]'::jsonb)
    into v_by_product
  from (
    select
      l.product_id,
      l.product_name,
      l.shop_id,
      l.shop_name,
      jsonb_build_object(
        'product_id', l.product_id,
        'product_name', l.product_name,
        'shop_id', l.shop_id,
        'shop_name', l.shop_name,
        'total_qty', sum(l.qty),
        'order_count', count(distinct l.order_id),
        'received_qty', coalesce(sum(l.qty) filter (where l.status = 'ready_for_pickup'), 0)
      ) as j
    from (
      select o.id as order_id, o.status, oi.product_id, oi.product_name, oi.qty, sh.shop_id, sh.shop_name
      from public.orders o
      join public.order_items oi on oi.order_id = o.id
      left join public.users su on su.username = o.seller_username
      left join lateral (
        select s.id as shop_id, s.shop_name
        from public.shops s
        where s.user_id = su.id
        order by (s.status::text = 'approved') desc, s.created_at desc
        limit 1
      ) sh on true
      where o.delivery_method = 'school'
        and o.status in ('paid', 'preparing', 'to_school', 'ready_for_pickup')
        and o.pickup_date = v_day
    ) l
    group by l.product_id, l.product_name, l.shop_id, l.shop_name
  ) x;

  select coalesce(jsonb_agg(x.j order by x.shop_name nulls last, x.shop_id), '[]'::jsonb)
    into v_by_shop
  from (
    select
      l.shop_id,
      l.shop_name,
      jsonb_build_object(
        'shop_id', l.shop_id,
        'shop_name', l.shop_name,
        'total_qty', sum(l.qty)
      ) as j
    from (
      select oi.qty, sh.shop_id, sh.shop_name
      from public.orders o
      join public.order_items oi on oi.order_id = o.id
      left join public.users su on su.username = o.seller_username
      left join lateral (
        select s.id as shop_id, s.shop_name
        from public.shops s
        where s.user_id = su.id
        order by (s.status::text = 'approved') desc, s.created_at desc
        limit 1
      ) sh on true
      where o.delivery_method = 'school'
        and o.status in ('paid', 'preparing', 'to_school', 'ready_for_pickup')
        and o.pickup_date = v_day
    ) l
    group by l.shop_id, l.shop_name
  ) x;

  return jsonb_build_object(
    'date', to_char(v_day, 'YYYY-MM-DD'),
    'total_orders', v_total,
    'by_product', v_by_product,
    'by_shop', v_by_shop
  );
end;
$$;
comment on function public.staff_pack_list(date) is
  'เจ้าหน้าที่: รายการจัดของรับที่โรงเรียนของวันนัด รวมตามสินค้าและร้านค้า (ไม่มีข้อมูลผู้ซื้อ)';
revoke all on function public.staff_pack_list(date) from public, anon;
grant execute on function public.staff_pack_list(date) to authenticated;

-- ----------------------------------------------------------------------------
-- 7. public.staff_handover_order(p_order_id, p_code) — ส่งมอบด้วยรหัส 4 หลัก
--    ไม่ปิดออเดอร์ (ผู้ซื้อกด "ได้รับสินค้าแล้ว" เอง; auto_complete เป็นตัวปิดสำรอง)
--    ออเดอร์ ready_for_pickup: ต้องเป็นวันนัดหรือก่อนหน้า; unclaimed: ส่งมอบได้ทุกวัน
--    รหัสผิด: ไม่ raise → {ok:false, error:'CODE_MISMATCH', attempts_left} + event handover_failed
--    ผิดครบ 5 ครั้งภายใน 15 นาทีต่อออเดอร์ → raise HANDOVER_LOCKED (ตรวจก่อนเทียบรหัส)
-- ----------------------------------------------------------------------------
create or replace function public.staff_handover_order(p_order_id integer, p_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid integer;
  v_o public.orders%rowtype;
  v_today date := app.bkk_today();
  v_code text;
  v_recent_fails integer;
  v_now timestamptz := now();
begin
  v_uid := app.require_user();
  perform app.require_staff();

  if p_code is null or p_code !~ '^[0-9]{4}$' then
    raise exception using errcode = 'P0001', message = 'รหัสรับของต้องเป็นตัวเลข 4 หลัก', detail = 'VALIDATION_ERROR';
  end if;

  select * into v_o from public.orders where id = p_order_id for update;
  if not found then
    raise exception using errcode = 'P0001', message = 'ไม่พบออเดอร์', detail = 'NOT_FOUND';
  end if;

  if v_o.delivery_method <> 'school' then
    raise exception using errcode = 'P0001', message = 'ออเดอร์นี้ไม่ใช่การรับสินค้าที่โรงเรียน', detail = 'WRONG_FULFILLMENT';
  end if;

  if v_o.status not in ('ready_for_pickup', 'unclaimed') then
    raise exception using errcode = 'P0001', message = 'ออเดอร์นี้ไม่อยู่ในสถานะที่ส่งมอบได้', detail = 'INVALID_STATE';
  end if;

  if v_o.escrow_status is distinct from 'released' then
    raise exception using errcode = 'P0001', message = 'ออเดอร์นี้ยังไม่ได้รับเข้าจุดรับสินค้า', detail = 'INVALID_STATE';
  end if;

  select pc.code into v_code from public.pickup_codes pc where pc.order_id = p_order_id;
  if v_code is null then
    raise exception using errcode = 'P0001', message = 'ออเดอร์นี้ไม่มีรหัสรับของ', detail = 'INVALID_STATE';
  end if;

  if v_o.status = 'ready_for_pickup' and (v_o.pickup_date is null or v_o.pickup_date > v_today) then
    raise exception using errcode = 'P0001', message = 'ยังไม่ถึงวันรับสินค้าของออเดอร์นี้', detail = 'INVALID_STATE';
  end if;

  select count(*) into v_recent_fails
    from public.pickup_events e
    where e.order_id = p_order_id
      and e.event = 'handover_failed'
      and e.created_at > now() - interval '15 minutes';

  if v_recent_fails >= 5 then
    raise exception using errcode = 'P0001',
      message = 'ใส่รหัสผิดเกินกำหนด กรุณารอ 15 นาทีหรือให้แอดมินตรวจสอบ',
      detail = 'HANDOVER_LOCKED';
  end if;

  if v_code is distinct from p_code then
    insert into public.pickup_events (order_id, event, pickup_date, actor_user_id, reason)
      values (p_order_id, 'handover_failed', v_o.pickup_date, v_uid, 'CODE_MISMATCH');

    perform app.write_audit(v_uid, 'user', 'pickup.handover_failed', 'order', p_order_id::text,
      jsonb_build_object('attempts_in_window', v_recent_fails + 1));

    return jsonb_build_object(
      'ok', false,
      'error', 'CODE_MISMATCH',
      'attempts_left', greatest(4 - v_recent_fails, 0)
    );
  end if;

  -- รหัสถูกต้องแต่เคยส่งมอบแล้ว ⇒ คืนค่าเดิม ไม่บันทึกซ้ำ
  if v_o.handed_over_at is not null then
    return jsonb_build_object(
      'ok', true,
      'order_id', p_order_id,
      'status', v_o.status,
      'handed_over_at', v_o.handed_over_at,
      'was_unclaimed', v_o.status = 'unclaimed',
      'already_handed_over', true
    );
  end if;

  update public.orders
    set handed_over_at = v_now,
        handed_over_by = v_uid
    where id = p_order_id;

  insert into public.pickup_events (order_id, event, pickup_date, actor_user_id)
    values (p_order_id, 'handed_over', v_o.pickup_date, v_uid);

  perform app.write_audit(v_uid, 'user', 'pickup.handed_over', 'order', p_order_id::text,
    jsonb_build_object('was_unclaimed', v_o.status = 'unclaimed', 'status', v_o.status));

  return jsonb_build_object(
    'ok', true,
    'order_id', p_order_id,
    'status', v_o.status,
    'handed_over_at', v_now,
    'was_unclaimed', v_o.status = 'unclaimed',
    'already_handed_over', false
  );
end;
$$;
comment on function public.staff_handover_order(integer, text) is
  'เจ้าหน้าที่: ส่งมอบสินค้าด้วยรหัส 4 หลัก (ไม่ปิดออเดอร์ — ผู้ซื้อยืนยันเอง) รหัสผิดคืน ok:false CODE_MISMATCH; ผิดครบ 5 ครั้งใน 15 นาทีคือ HANDOVER_LOCKED';
revoke all on function public.staff_handover_order(integer, text) from public, anon;
grant execute on function public.staff_handover_order(integer, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 8. public.staff_mark_unclaimed(p_order_ids) — ทำเครื่องหมายไม่มารับ (bulk, เจ้าหน้าที่)
--    ใช้ได้กับ ready_for_pickup ที่ยังไม่ส่งมอบ และพ้นวันนัด/พ้นเวลาปิดรับของวันนี้แล้ว
--    รายงานผลรายรหัส (ไม่ยกเลิกทั้งชุดเพราะรหัสเดียวผิด)
-- ----------------------------------------------------------------------------
create or replace function public.staff_mark_unclaimed(p_order_ids integer[])
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid integer;
  v_today date;
  v_now_time time;
  v_deadline time;
  v_id integer;
  v_o public.orders%rowtype;
  v_reason text;
  v_updated integer[] := '{}';
  v_skipped jsonb := '[]'::jsonb;
begin
  v_uid := app.require_user();
  perform app.require_staff();

  if p_order_ids is null or cardinality(p_order_ids) < 1 or cardinality(p_order_ids) > 100 then
    raise exception using errcode = 'P0001', message = 'ต้องระบุออเดอร์ 1–100 รายการ', detail = 'VALIDATION_ERROR';
  end if;

  v_today := app.bkk_today();
  v_now_time := app.bkk_now_time();
  select s.pickup_deadline_time into v_deadline from public.system_settings s where s.id = 1;

  foreach v_id in array p_order_ids loop
    if v_id is null then
      v_skipped := v_skipped || jsonb_build_array(jsonb_build_object('order_id', null, 'reason', 'NOT_FOUND'));
      continue;
    end if;

    v_reason := null;
    begin
      select * into v_o from public.orders where id = v_id for update skip locked;
      if not found then
        if exists (select 1 from public.orders where id = v_id) then
          v_reason := 'BUSY';
        else
          v_reason := 'NOT_FOUND';
        end if;
      elsif v_o.delivery_method <> 'school' then
        v_reason := 'WRONG_FULFILLMENT';
      elsif v_o.status <> 'ready_for_pickup' then
        v_reason := 'NOT_READY';
      elsif v_o.handed_over_at is not null then
        v_reason := 'HANDED_OVER';
      elsif v_o.pickup_date is null
            or not (v_o.pickup_date < v_today
                    or (v_o.pickup_date = v_today and v_now_time >= v_deadline)) then
        v_reason := 'NOT_DUE';
      else
        update public.orders
          set status = 'unclaimed', unclaimed_at = now()
          where id = v_id;

        insert into public.pickup_events (order_id, event, pickup_date, actor_user_id)
          values (v_id, 'unclaimed', v_o.pickup_date, v_uid);

        v_reason := null;
      end if;
    exception when others then
      v_reason := 'ERROR';
    end;

    if v_reason is null then
      v_updated := v_updated || v_id;
    else
      v_skipped := v_skipped || jsonb_build_array(jsonb_build_object('order_id', v_id, 'reason', v_reason));
    end if;
  end loop;

  perform app.write_audit(v_uid, 'user', 'pickup.marked_unclaimed', 'order', 'bulk',
    jsonb_build_object('order_ids', to_jsonb(p_order_ids), 'updated', to_jsonb(v_updated)));

  return jsonb_build_object('updated', to_jsonb(v_updated), 'skipped', v_skipped);
end;
$$;
comment on function public.staff_mark_unclaimed(integer[]) is
  'เจ้าหน้าที่: ทำเครื่องหมายไม่มารับ (ready_for_pickup ที่ยังไม่ส่งมอบและพ้นวันนัด/เวลาปิดรับ) รายงานผลรายรหัส';
revoke all on function public.staff_mark_unclaimed(integer[]) from public, anon;
grant execute on function public.staff_mark_unclaimed(integer[]) to authenticated;

-- ----------------------------------------------------------------------------
-- 9. public.staff_postpone_order(p_order_id, p_reason) — เลื่อนรอบรับ (เจ้าหน้าที่)
--    ใช้ได้ก่อนส่งมอบ: paid/preparing/to_school/ready_for_pickup (ไม่รวม unclaimed ตามแผน §8 ข้อ 2)
--    ไม่คืนรหัสใหม่ให้เจ้าหน้าที่ (ผู้ซื้อดูรหัสได้จาก get_order_pickup)
-- ----------------------------------------------------------------------------
create or replace function public.staff_postpone_order(p_order_id integer, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid integer;
  v_o public.orders%rowtype;
  v_reason text;
  v_new date;
  v_from date;
  v_count integer;
begin
  v_uid := app.require_user();
  perform app.require_staff();

  if p_reason is not null and char_length(p_reason) > 200 then
    raise exception using errcode = 'P0001', message = 'เหตุผลยาวเกิน 200 ตัวอักษร', detail = 'VALIDATION_ERROR';
  end if;
  v_reason := nullif(btrim(coalesce(p_reason, '')), '');

  select * into v_o from public.orders where id = p_order_id for update;
  if not found then
    raise exception using errcode = 'P0001', message = 'ไม่พบออเดอร์', detail = 'NOT_FOUND';
  end if;

  if v_o.delivery_method <> 'school' then
    raise exception using errcode = 'P0001', message = 'ออเดอร์นี้ไม่ใช่การรับสินค้าที่โรงเรียน', detail = 'WRONG_FULFILLMENT';
  end if;

  if v_o.status not in ('paid', 'preparing', 'to_school', 'ready_for_pickup')
     or v_o.handed_over_at is not null
     or v_o.pickup_date is null then
    raise exception using errcode = 'P0001', message = 'ออเดอร์นี้ไม่อยู่ในสถานะที่เลื่อนรอบรับได้', detail = 'INVALID_STATE';
  end if;

  v_from := v_o.pickup_date;
  v_new := app.pickup_postpone_order(p_order_id, v_uid, 'postponed', v_reason);

  select o.postponed_count into v_count from public.orders o where o.id = p_order_id;

  perform app.write_audit(v_uid, 'user', 'pickup.postponed', 'order', p_order_id::text,
    jsonb_build_object('from_date', v_from, 'to_date', v_new, 'reason', v_reason));

  return jsonb_build_object(
    'order_id', p_order_id,
    'from_date', to_char(v_from, 'YYYY-MM-DD'),
    'pickup_date', to_char(v_new, 'YYYY-MM-DD'),
    'postponed_count', v_count
  );
end;
$$;
comment on function public.staff_postpone_order(integer, text) is
  'เจ้าหน้าที่: เลื่อนออเดอร์รับที่โรงเรียนไปรอบถัดไปที่ไม่เต็มโควตา (ก่อนส่งมอบเท่านั้น)';
revoke all on function public.staff_postpone_order(integer, text) from public, anon;
grant execute on function public.staff_postpone_order(integer, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 10. public.svc_close_pickup_day() — cron ปิดวันรับของ (service only)
--    (a) ready_for_pickup ที่ยังไม่ส่งมอบ และพ้นวันนัด/พ้นเวลาปิดรับ ⇒ unclaimed (ไม่ยกเลิก)
--    (b) paid/preparing/to_school ที่พ้นวันนัด/พ้นเวลาปิดรับ (ของยังไม่ถึงโรงเรียน):
--        postponed_count < 3 ⇒ เลื่อนอัตโนมัติ; ครบ 3 แล้ว หรือเลื่อนไม่ได้ ⇒ แจ้งแอดมิน
--    ทำซ้ำได้: เงื่อนไขสถานะ + dedupe ของการแจ้งแอดมิน
-- ----------------------------------------------------------------------------
create or replace function public.svc_close_pickup_day()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date;
  v_now_time time;
  v_deadline time;
  v_row record;
  v_unclaimed integer := 0;
  v_auto integer := 0;
  v_escalated integer := 0;
  v_failed integer := 0;
  v_err text;
begin
  v_today := app.bkk_today();
  v_now_time := app.bkk_now_time();
  select s.pickup_deadline_time into v_deadline from public.system_settings s where s.id = 1;

  -- (a) ไม่มารับ
  for v_row in
    select o.id, o.pickup_date
    from public.orders o
    where o.delivery_method = 'school'
      and o.status = 'ready_for_pickup'
      and o.handed_over_at is null
      and o.pickup_date is not null
      and (o.pickup_date < v_today or (o.pickup_date = v_today and v_now_time >= v_deadline))
    order by o.id
    for update skip locked
  loop
    update public.orders
      set status = 'unclaimed', unclaimed_at = now()
      where id = v_row.id;

    insert into public.pickup_events (order_id, event, pickup_date, actor_user_id)
      values (v_row.id, 'unclaimed', v_row.pickup_date, null);

    v_unclaimed := v_unclaimed + 1;
  end loop;

  -- (b) ของยังไม่ถึงโรงเรียนก่อนวันนัด
  for v_row in
    select o.id, o.pickup_date, o.postponed_count, o.order_no
    from public.orders o
    where o.delivery_method = 'school'
      and o.status in ('paid', 'preparing', 'to_school')
      and o.pickup_date is not null
      and (o.pickup_date < v_today or (o.pickup_date = v_today and v_now_time >= v_deadline))
    order by o.id
    for update skip locked
  loop
    if v_row.postponed_count >= 3 then
      v_escalated := v_escalated + 1;
      perform app.pickup_notify_admins(v_row.id, v_row.pickup_date,
        'ออเดอร์ ' || coalesce(v_row.order_no, v_row.id::text) || ' ยังไม่ได้รับของที่โรงเรียนก่อนวันรับ และเลื่อนครบ 3 ครั้งแล้ว กรุณาตัดสินใจ');
      continue;
    end if;

    begin
      perform app.pickup_postpone_order(v_row.id, null, 'auto_postponed', 'ของยังไม่ถึงโรงเรียนก่อนวันรับ');
      v_auto := v_auto + 1;
    exception when others then
      get stacked diagnostics v_err = message_text;
      v_failed := v_failed + 1;
      perform app.write_audit(null, 'system', 'pickup.auto_postpone_failed', 'order', v_row.id::text,
        jsonb_build_object('error', v_err));
      perform app.pickup_notify_admins(v_row.id, v_row.pickup_date,
        'ออเดอร์ ' || coalesce(v_row.order_no, v_row.id::text) || ' เลื่อนรอบรับอัตโนมัติไม่ได้ กรุณาตัดสินใจ');
    end;
  end loop;

  if v_unclaimed + v_auto + v_escalated + v_failed > 0 then
    perform app.write_audit(null, 'system', 'pickup.day_closed', 'system', 'pickup_day',
      jsonb_build_object('unclaimed', v_unclaimed, 'auto_postponed', v_auto,
                         'escalated', v_escalated, 'failed', v_failed,
                         'bkk_today', to_char(v_today, 'YYYY-MM-DD')));
  end if;

  return jsonb_build_object(
    'unclaimed', v_unclaimed,
    'auto_postponed', v_auto,
    'escalated', v_escalated,
    'failed', v_failed
  );
end;
$$;
comment on function public.svc_close_pickup_day() is
  'service (cron ทุก 5 นาที): ready ที่ไม่มารับเป็น unclaimed; ของยังไม่ถึงโรงเรียนเลื่อนอัตโนมัติไม่เกิน 3 ครั้งแล้วแจ้งแอดมิน (ทำซ้ำได้)';
revoke all on function public.svc_close_pickup_day() from public, anon, authenticated;
grant execute on function public.svc_close_pickup_day() to service_role;

-- ----------------------------------------------------------------------------
-- 11. ลงทะเบียน RPC ของ client (registry) — ไม่มีพารามิเตอร์ตัวตน
-- ----------------------------------------------------------------------------
select app.register_client_rpc(p_sig => 'public.staff_list_pickup_orders(date,text,text,integer,integer)', p_anon_ok => false, p_supersedes => null);
select app.register_client_rpc(p_sig => 'public.staff_pack_list(date)', p_anon_ok => false, p_supersedes => null);
select app.register_client_rpc(p_sig => 'public.staff_handover_order(integer,text)', p_anon_ok => false, p_supersedes => null);
select app.register_client_rpc(p_sig => 'public.staff_mark_unclaimed(integer[])', p_anon_ok => false, p_supersedes => null);
select app.register_client_rpc(p_sig => 'public.staff_postpone_order(integer,text)', p_anon_ok => false, p_supersedes => null);

commit;
