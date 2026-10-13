-- ============================================================================
-- Migration: 20261013000900_pickup_staff_ops.sql  (V3 M9, package BE-7 "Staff ops")
-- วันที่: 2026-10-13
--
-- เนื้อหา (ตาม supabase/DESIGN-V3.md C.8, B.10, A10, F.1):
--   - app.pickup_reschedule_next(...)   (internal) เลื่อนออเดอร์ไปรอบถัดไป ใช้ร่วมกันระหว่าง
--                                       staff_postpone_order และ svc_close_pickup_day
--   - public.staff_list_pickup_orders(...)  (staff) รายการรับของ (ชื่อผู้ซื้อ + รายการสินค้าเท่านั้น)
--   - public.staff_pack_list(...)           (staff) รายการจัดของรวมตามสินค้า/ร้าน
--   - public.staff_mark_ready(int[])        (staff) พร้อมรับ (bulk, รายงานผลรายรหัส)
--   - public.staff_handover_order(int, text) (staff) ส่งมอบสินค้า (ต้องกรอกรหัส 4 หลัก)
--   - public.staff_mark_unclaimed(int[])    (staff) ไม่มารับ (bulk, รายงานผลรายรหัส)
--   - public.staff_postpone_order(int, text) (staff) เลื่อนรอบรับ
--   - public.svc_close_pickup_day()         (service, cron) ปิดวันรับของ
--   - public.svc_enqueue_pickup_reminders() (service, cron) เตือนรับของ
--
-- Dependencies (ไม่แก้ไข):
--   M4: app.bkk_today(), app.bkk_now_time(), app.is_onsite_staff(), system_settings
--   M5: app.enqueue_notification(...)
--   M7: app.next_pickup_slot, app.gen_pickup_code, app.pickup_date_th,
--       pickup_events, orders.* pickup columns, orders_guard_transition
--
-- กฎสำคัญ
--   - ผลลัพธ์ฝั่งเจ้าหน้าที่ไม่มีเบอร์โทร/ที่อยู่ของผู้ซื้อ (มีเฉพาะชื่อ-นามสกุล และรายการสินค้า)
--   - ฟังก์ชันแบบ bulk ไม่ยกเลิกทั้งชุดเพราะ id เดียวผิด: รายงานผลเป็นรายรหัส
--   - ลำดับการล็อก: ล็อกแถวออเดอร์ก่อน แล้วจึง pg_advisory_xact_lock(hashtext('plk.pickup_slot'))
--   - ฟังก์ชัน cron ทำซ้ำได้ (idempotent) ผ่านเงื่อนไขสถานะ + dedupe_key
--   - ทุกการเปลี่ยนสถานะผ่าน trigger orders_guard_transition (B.10)
--
-- Idempotent: create or replace / drop policy if exists / on conflict ฯลฯ
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. app.pickup_reschedule_next — เลื่อนออเดอร์ pickup ไปรอบถัดไป (internal)
--    ผู้เรียกต้องล็อกแถวออเดอร์ (for update) ไว้แล้วในธุรกรรมเดียวกัน
--    คืน jsonb {order_id, from_date, pickup_date, pickup_code}; ไม่พบรอบว่าง ⇒ PICKUP_FULL
-- ----------------------------------------------------------------------------
create or replace function app.pickup_reschedule_next(
  p_order_id integer,
  p_actor integer,
  p_event text,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_o public.orders%rowtype;
  v_today date;
  v_from date;
  v_base date;
  v_to date;
  v_code text;
  v_guard integer := 0;
begin
  select * into v_o from public.orders where id = p_order_id;
  if not found then
    raise exception using errcode = 'P0001', message = 'NOT_FOUND', detail = 'ไม่พบออเดอร์';
  end if;

  -- ล็อก advisory หลังล็อกแถวออเดอร์ (ลำดับเดียวกับ assign_pickup_slot / admin_set_pickup_date)
  perform pg_advisory_xact_lock(hashtext('plk.pickup_slot'));

  v_today := app.bkk_today();
  v_from := v_o.pickup_date;
  v_base := greatest(v_today, coalesce(v_from, v_today));

  -- เวลา 01:00 ของวันฐาน ⇒ กฎตัดรอบไม่มีผล ได้ "วันทำการถัดไปหลังวันฐาน" (ข้ามวันเต็มโควตา)
  v_to := app.next_pickup_slot((v_base::timestamp + interval '1 hour') at time zone 'Asia/Bangkok', false);
  v_code := null;
  while v_to is not null loop
    v_code := app.gen_pickup_code(v_to);
    exit when v_code is not null;

    -- วันนั้นไม่มีรหัสว่างแล้ว ⇒ ถือว่าเต็ม ย้ายไปวันถัดไป
    v_guard := v_guard + 1;
    if v_guard > 400 then
      v_to := null;
      exit;
    end if;
    v_to := app.next_pickup_slot((v_to::timestamp + interval '1 hour') at time zone 'Asia/Bangkok', false);
  end loop;

  if v_to is null then
    raise exception using errcode = 'P0001', message = 'PICKUP_FULL',
      detail = 'ขณะนี้ไม่มีรอบรับสินค้าว่างในช่วงที่เปิดให้จอง';
  end if;

  update public.orders
    set status = 'paid',
        pickup_date = v_to,
        pickup_code = v_code,
        ready_at = null,
        arrived_at = null,
        postponed_count = postponed_count + 1
    where id = p_order_id;

  insert into public.pickup_events (order_id, event, pickup_date, from_date, to_date, actor_user_id, reason)
    values (p_order_id, p_event, v_to, v_from, v_to, p_actor, p_reason);

  perform app.enqueue_notification(
    v_o.user_id,
    'pickup_postponed',
    'เลื่อนวันรับสินค้า',
    'ออเดอร์ ' || v_o.order_no || ' เลื่อนเป็นวันที่ ' || app.pickup_date_th(v_to),
    jsonb_build_object('route', '/order/track/' || p_order_id::text, 'order_id', p_order_id::text),
    'postpone:' || p_order_id::text || ':' || to_char(v_to, 'YYYY-MM-DD')
  );

  return jsonb_build_object(
    'order_id', p_order_id,
    'from_date', to_char(v_from, 'YYYY-MM-DD'),
    'pickup_date', to_char(v_to, 'YYYY-MM-DD'),
    'pickup_code', v_code
  );
end;
$$;

comment on function app.pickup_reschedule_next(integer, integer, text, text) is
  'เลื่อนออเดอร์ pickup ไปวันทำการถัดไปที่ไม่เต็มโควตา พร้อมรหัสใหม่ (internal; ผู้เรียกต้องล็อกแถวออเดอร์ก่อน)';
revoke all on function app.pickup_reschedule_next(integer, integer, text, text) from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 2. public.staff_list_pickup_orders — รายการรับของ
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
  v_paid integer;
  v_ready integer;
  v_picked integer;
  v_unclaimed integer;
  v_arrived integer;
begin
  v_uid := app.current_user_id();
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'NOT_AUTHENTICATED', detail = 'กรุณาเข้าสู่ระบบก่อนดำเนินการ';
  end if;
  if not app.is_onsite_staff() then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'เฉพาะเจ้าหน้าที่หน้างาน';
  end if;

  if p_status is not null and p_status not in ('paid', 'ready_for_pickup', 'picked_up', 'unclaimed') then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'สถานะไม่ถูกต้อง';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 500 or p_offset is null or p_offset < 0 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'ค่าแบ่งหน้าไม่ถูกต้อง';
  end if;

  v_search := nullif(trim(coalesce(p_search, '')), '');
  if v_search is not null and char_length(v_search) > 50 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'คำค้นหายาวเกิน 50 ตัวอักษร';
  end if;

  v_today := app.bkk_today();
  v_day := coalesce(p_date, v_today);

  -- ตัวนับ: นับตามวันอย่างเดียว ไม่สนใจ status/search
  select
    count(*),
    count(*) filter (where o.status = 'paid'),
    count(*) filter (where o.status = 'ready_for_pickup'),
    count(*) filter (where o.status = 'picked_up'),
    count(*) filter (where o.status = 'unclaimed'),
    count(*) filter (where o.arrived_at is not null and o.status <> 'picked_up')
    into v_total, v_paid, v_ready, v_picked, v_unclaimed, v_arrived
  from public.orders o
  where o.fulfillment_method = 'pickup'
    and o.status in ('paid', 'ready_for_pickup', 'picked_up', 'unclaimed')
    and (o.pickup_date = v_day or (o.status = 'unclaimed' and v_day = v_today));

  select coalesce(jsonb_agg(x.j order by x.rk, x.arrived_at asc nulls last, x.id), '[]'::jsonb)
    into v_orders
  from (
    select
      o.id,
      o.arrived_at,
      case
        when o.arrived_at is not null and o.status <> 'picked_up' then 0
        when o.status = 'ready_for_pickup' then 1
        when o.status = 'paid' then 2
        when o.status = 'unclaimed' then 3
        else 4
      end as rk,
      jsonb_build_object(
        'order_id', o.id,
        'order_no', o.order_no,
        'status', o.status,
        'buyer_name', coalesce(nullif(trim(coalesce(u.first_name, '') || ' ' || coalesce(u.last_name, '')), ''), 'ไม่ระบุชื่อ'),
        'item_count', (select coalesce(sum(oi.qty), 0) from public.order_items oi where oi.order_id = o.id),
        'items', (
          select coalesce(jsonb_agg(
                   jsonb_build_object('product_name', oi.product_name, 'qty', oi.qty, 'shop_name', s.shop_name)
                   order by oi.id), '[]'::jsonb)
          from public.order_items oi
          left join public.shops s on s.id = oi.shop_id
          where oi.order_id = o.id
        ),
        'arrived_at', o.arrived_at,
        'ready_at', o.ready_at,
        'picked_up_at', o.picked_up_at,
        'unclaimed_at', o.unclaimed_at,
        'postponed_count', o.postponed_count,
        'pickup_date', to_char(o.pickup_date, 'YYYY-MM-DD'),
        'is_late_pickup', (o.status = 'picked_up' and o.unclaimed_at is not null)
      ) as j
    from public.orders o
    join public.users u on u.id = o.user_id
    where o.fulfillment_method = 'pickup'
      and o.status in ('paid', 'ready_for_pickup', 'picked_up', 'unclaimed')
      and (o.pickup_date = v_day or (o.status = 'unclaimed' and v_day = v_today))
      and (p_status is null or o.status = p_status)
      and (
        v_search is null
        or o.pickup_code = v_search
        or position(lower(v_search) in lower(o.order_no)) > 0
        or position(lower(v_search) in lower(coalesce(u.first_name, '') || ' ' || coalesce(u.last_name, ''))) > 0
      )
    order by rk, o.arrived_at asc nulls last, o.id
    limit p_limit offset p_offset
  ) x;

  return jsonb_build_object(
    'date', to_char(v_day, 'YYYY-MM-DD'),
    'counts', jsonb_build_object(
      'total', v_total,
      'paid', v_paid,
      'ready_for_pickup', v_ready,
      'picked_up', v_picked,
      'unclaimed', v_unclaimed,
      'arrived', v_arrived
    ),
    'orders', v_orders
  );
end;
$$;

comment on function public.staff_list_pickup_orders(date, text, text, integer, integer) is
  'เจ้าหน้าที่: รายการรับของตามวัน (ชื่อผู้ซื้อและรายการสินค้าเท่านั้น ไม่มีเบอร์/ที่อยู่) ค้นหาได้ด้วยรหัสรับของ เลขออเดอร์ หรือชื่อ';
revoke all on function public.staff_list_pickup_orders(date, text, text, integer, integer) from public, anon;
grant execute on function public.staff_list_pickup_orders(date, text, text, integer, integer) to authenticated;

-- ----------------------------------------------------------------------------
-- 3. public.staff_pack_list — รายการจัดของ (รวมตามสินค้า/ร้าน)
-- ----------------------------------------------------------------------------
create or replace function public.staff_pack_list(p_date date default null)
returns jsonb
language plpgsql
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
  v_uid := app.current_user_id();
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'NOT_AUTHENTICATED', detail = 'กรุณาเข้าสู่ระบบก่อนดำเนินการ';
  end if;
  if not app.is_onsite_staff() then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'เฉพาะเจ้าหน้าที่หน้างาน';
  end if;

  v_day := coalesce(p_date, app.bkk_today());

  select count(*) into v_total
  from public.orders o
  where o.fulfillment_method = 'pickup'
    and o.status in ('paid', 'ready_for_pickup')
    and o.pickup_date = v_day;

  select coalesce(jsonb_agg(x.j order by x.shop_name nulls last, x.product_name, x.product_id), '[]'::jsonb)
    into v_by_product
  from (
    select
      oi.product_id,
      oi.product_name,
      oi.shop_id,
      s.shop_name,
      jsonb_build_object(
        'product_id', oi.product_id,
        'product_name', oi.product_name,
        'shop_id', oi.shop_id,
        'shop_name', s.shop_name,
        'total_qty', sum(oi.qty),
        'order_count', count(distinct o.id)
      ) as j
    from public.orders o
    join public.order_items oi on oi.order_id = o.id
    left join public.shops s on s.id = oi.shop_id
    where o.fulfillment_method = 'pickup'
      and o.status in ('paid', 'ready_for_pickup')
      and o.pickup_date = v_day
    group by oi.product_id, oi.product_name, oi.shop_id, s.shop_name
  ) x;

  select coalesce(jsonb_agg(x.j order by x.shop_name nulls last, x.shop_id), '[]'::jsonb)
    into v_by_shop
  from (
    select
      oi.shop_id,
      s.shop_name,
      jsonb_build_object(
        'shop_id', oi.shop_id,
        'shop_name', s.shop_name,
        'total_qty', sum(oi.qty)
      ) as j
    from public.orders o
    join public.order_items oi on oi.order_id = o.id
    left join public.shops s on s.id = oi.shop_id
    where o.fulfillment_method = 'pickup'
      and o.status in ('paid', 'ready_for_pickup')
      and o.pickup_date = v_day
    group by oi.shop_id, s.shop_name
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
  'เจ้าหน้าที่: รายการจัดของรับที่โรงเรียนของวันนั้น รวมตามสินค้าและร้านค้า (ออเดอร์ paid / ready_for_pickup)';
revoke all on function public.staff_pack_list(date) from public, anon;
grant execute on function public.staff_pack_list(date) to authenticated;

-- ----------------------------------------------------------------------------
-- 4. public.staff_mark_ready(p_order_ids int[]) — พร้อมรับ (bulk, ไม่ยกเลิกทั้งชุด)
-- ----------------------------------------------------------------------------
create or replace function public.staff_mark_ready(p_order_ids integer[])
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid integer;
  v_today date;
  v_deadline text;
  v_id integer;
  v_o public.orders%rowtype;
  v_reason text;
  v_updated integer[] := '{}';
  v_skipped jsonb := '[]'::jsonb;
begin
  v_uid := app.current_user_id();
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'NOT_AUTHENTICATED', detail = 'กรุณาเข้าสู่ระบบก่อนดำเนินการ';
  end if;
  if not app.is_onsite_staff() then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'เฉพาะเจ้าหน้าที่หน้างาน';
  end if;
  if p_order_ids is null or cardinality(p_order_ids) < 1 or cardinality(p_order_ids) > 100 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'ต้องระบุออเดอร์ 1–100 รายการ';
  end if;

  v_today := app.bkk_today();
  select left(s.pickup_deadline_time::text, 5) into v_deadline from public.system_settings s where s.id = 1;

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
      elsif v_o.fulfillment_method <> 'pickup' then
        v_reason := 'WRONG_FULFILLMENT';
      elsif v_o.status <> 'paid' then
        v_reason := 'NOT_PAID';
      elsif v_o.pickup_date is distinct from v_today then
        v_reason := 'NOT_TODAY';
      else
        update public.orders
          set status = 'ready_for_pickup',
              ready_at = now()
          where id = v_id;

        insert into public.pickup_events (order_id, event, pickup_date, actor_user_id)
          values (v_id, 'ready', v_o.pickup_date, v_uid);

        perform app.enqueue_notification(
          v_o.user_id,
          'order_ready',
          'สินค้าพร้อมรับแล้ว',
          'ออเดอร์ ' || v_o.order_no || ' พร้อมรับที่ประตู 7 ภายใน ' || v_deadline || ' น.',
          jsonb_build_object('route', '/order/track/' || v_id::text, 'order_id', v_id::text),
          'ready:' || v_id::text || ':' || to_char(v_o.pickup_date, 'YYYY-MM-DD')
        );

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

  perform app.write_audit(v_uid, 'user', 'pickup.marked_ready', 'order', 'bulk',
    jsonb_build_object('order_ids', to_jsonb(p_order_ids), 'updated', to_jsonb(v_updated)));

  return jsonb_build_object('updated', to_jsonb(v_updated), 'skipped', v_skipped);
end;
$$;

comment on function public.staff_mark_ready(integer[]) is
  'เจ้าหน้าที่: ทำเครื่องหมายว่าสินค้าพร้อมรับ (ออเดอร์ paid ของวันนี้เท่านั้น) รายงานผลรายรหัส ไม่ยกเลิกทั้งชุดเพราะรหัสเดียวผิด';
revoke all on function public.staff_mark_ready(integer[]) from public, anon;
grant execute on function public.staff_mark_ready(integer[]) to authenticated;

-- ----------------------------------------------------------------------------
-- 5. public.staff_handover_order(p_order_id, p_code) — ส่งมอบสินค้า (contract C1)
--    รหัสผิด: ไม่ raise; บันทึก pickup_events 'handover_failed' แล้วคืน
--             {ok:false, error:'CODE_MISMATCH', attempts_left}
--    ผิดครบ 5 ครั้งภายใน 15 นาที ⇒ raise HANDOVER_LOCKED (ตรวจก่อนเทียบรหัส)
--    สำเร็จ: คืน ok:true พร้อมข้อมูลเดิม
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
  v_now timestamptz := now();
  v_today date;
  v_was_unclaimed boolean;
  v_seconds integer := null;
  v_recent_fails integer;
begin
  v_uid := app.current_user_id();
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'NOT_AUTHENTICATED', detail = 'กรุณาเข้าสู่ระบบก่อนดำเนินการ';
  end if;
  if not app.is_onsite_staff() then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'เฉพาะเจ้าหน้าที่หน้างาน';
  end if;

  if p_code is null or p_code !~ '^[0-9]{4}$' then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'รหัสรับของต้องเป็นตัวเลข 4 หลัก';
  end if;

  select * into v_o from public.orders where id = p_order_id for update;
  if not found then
    raise exception using errcode = 'P0001', message = 'NOT_FOUND', detail = 'ไม่พบออเดอร์';
  end if;

  if v_o.fulfillment_method <> 'pickup' then
    raise exception using errcode = 'P0001', message = 'WRONG_FULFILLMENT', detail = 'ออเดอร์นี้ไม่ใช่การรับสินค้าที่โรงเรียน';
  end if;

  if v_o.status not in ('paid', 'ready_for_pickup', 'unclaimed') then
    raise exception using errcode = 'P0001', message = 'INVALID_STATE', detail = 'ออเดอร์นี้ไม่อยู่ในสถานะที่ส่งมอบได้';
  end if;

  v_today := app.bkk_today();
  if v_o.status = 'paid' and (v_o.pickup_date is null or v_o.pickup_date > v_today) then
    raise exception using errcode = 'P0001', message = 'INVALID_STATE', detail = 'ยังไม่ถึงวันรับสินค้าของออเดอร์นี้';
  end if;

  -- ล็อกการลองรหัส: ผิดเกิน 5 ครั้งใน 15 นาทีต่อออเดอร์ ⇒ ล็อก (ตรวจก่อนเทียบรหัส)
  select count(*) into v_recent_fails
    from public.pickup_events e
    where e.order_id = p_order_id
      and e.event = 'handover_failed'
      and e.created_at > now() - interval '15 minutes';

  if v_recent_fails >= 5 then
    raise exception using errcode = 'P0001', message = 'HANDOVER_LOCKED',
      detail = 'ใส่รหัสผิดเกินกำหนด กรุณารอ 15 นาทีหรือให้แอดมินตรวจสอบ';
  end if;

  if v_o.pickup_code is distinct from p_code then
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

  v_was_unclaimed := (v_o.status = 'unclaimed');

  update public.orders
    set status = 'picked_up',
        picked_up_at = v_now,
        handed_over_by = v_uid
    where id = p_order_id;

  insert into public.pickup_events (order_id, event, pickup_date, actor_user_id)
    values (p_order_id, 'picked_up', v_o.pickup_date, v_uid);

  if v_o.arrived_at is not null and v_now >= v_o.arrived_at then
    v_seconds := round(extract(epoch from (v_now - v_o.arrived_at)))::integer;
  end if;

  perform app.write_audit(v_uid, 'user', 'pickup.handed_over', 'order', p_order_id::text,
    jsonb_build_object('was_unclaimed', v_was_unclaimed, 'handover_seconds', v_seconds));

  return jsonb_build_object(
    'ok', true,
    'order_id', p_order_id,
    'picked_up_at', v_now,
    'handover_seconds', v_seconds,
    'was_unclaimed', v_was_unclaimed
  );
end;
$$;

comment on function public.staff_handover_order(integer, text) is
  'เจ้าหน้าที่: ส่งมอบสินค้าหลังตรวจรหัสรับของ 4 หลัก รหัสผิดคืน ok:false CODE_MISMATCH + attempts_left (บันทึก handover_failed) ผิดครบ 5 ครั้งใน 15 นาทีคือ HANDOVER_LOCKED';
revoke all on function public.staff_handover_order(integer, text) from public, anon;
grant execute on function public.staff_handover_order(integer, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 6. public.staff_mark_unclaimed(p_order_ids int[]) — ไม่มารับ (bulk)
--    ใช้ได้กับออเดอร์ ready_for_pickup ที่พ้นวันรับ หรือพ้นเวลาปิดรับของวันนี้แล้ว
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
  v_uid := app.current_user_id();
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'NOT_AUTHENTICATED', detail = 'กรุณาเข้าสู่ระบบก่อนดำเนินการ';
  end if;
  if not app.is_onsite_staff() then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'เฉพาะเจ้าหน้าที่หน้างาน';
  end if;
  if p_order_ids is null or cardinality(p_order_ids) < 1 or cardinality(p_order_ids) > 100 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'ต้องระบุออเดอร์ 1–100 รายการ';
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
      elsif v_o.fulfillment_method <> 'pickup' then
        v_reason := 'WRONG_FULFILLMENT';
      elsif v_o.status <> 'ready_for_pickup' then
        v_reason := 'NOT_READY';
      elsif not (v_o.pickup_date < v_today
                 or (v_o.pickup_date = v_today and v_now_time >= v_deadline)) then
        v_reason := 'NOT_DUE';
      else
        update public.orders
          set status = 'unclaimed',
              unclaimed_at = now()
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
  'เจ้าหน้าที่: ทำเครื่องหมายว่าไม่ได้มารับ (ออเดอร์ ready_for_pickup ที่พ้นวันรับหรือพ้นเวลาปิดรับแล้ว) รายงานผลรายรหัส';
revoke all on function public.staff_mark_unclaimed(integer[]) from public, anon;
grant execute on function public.staff_mark_unclaimed(integer[]) to authenticated;

-- ----------------------------------------------------------------------------
-- 7. public.staff_postpone_order(p_order_id, p_reason) — เลื่อนรอบรับ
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
  v_res jsonb;
  v_reason text;
begin
  v_uid := app.current_user_id();
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'NOT_AUTHENTICATED', detail = 'กรุณาเข้าสู่ระบบก่อนดำเนินการ';
  end if;
  if not app.is_onsite_staff() then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'เฉพาะเจ้าหน้าที่หน้างาน';
  end if;

  if p_reason is not null and char_length(p_reason) > 200 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'เหตุผลยาวเกิน 200 ตัวอักษร';
  end if;
  v_reason := nullif(trim(coalesce(p_reason, '')), '');

  select * into v_o from public.orders where id = p_order_id for update;
  if not found then
    raise exception using errcode = 'P0001', message = 'NOT_FOUND', detail = 'ไม่พบออเดอร์';
  end if;

  if v_o.fulfillment_method <> 'pickup' then
    raise exception using errcode = 'P0001', message = 'WRONG_FULFILLMENT', detail = 'ออเดอร์นี้ไม่ใช่การรับสินค้าที่โรงเรียน';
  end if;

  if v_o.status not in ('paid', 'ready_for_pickup', 'unclaimed') then
    raise exception using errcode = 'P0001', message = 'INVALID_STATE', detail = 'ออเดอร์นี้ไม่อยู่ในสถานะที่เลื่อนรอบรับได้';
  end if;

  v_res := app.pickup_reschedule_next(p_order_id, v_uid, 'postponed', v_reason);

  perform app.write_audit(v_uid, 'user', 'pickup.postponed', 'order', p_order_id::text,
    jsonb_build_object('from_date', v_res->>'from_date', 'to_date', v_res->>'pickup_date', 'reason', v_reason));

  return jsonb_build_object(
    'order_id', p_order_id,
    'pickup_date', v_res->>'pickup_date',
    'pickup_code', v_res->>'pickup_code'
  );
end;
$$;

comment on function public.staff_postpone_order(integer, text) is
  'เจ้าหน้าที่: เลื่อนออเดอร์ไปวันทำการถัดไปที่ไม่เต็มโควตา พร้อมรหัสใหม่ และแจ้งผู้ซื้อ';
revoke all on function public.staff_postpone_order(integer, text) from public, anon;
grant execute on function public.staff_postpone_order(integer, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 8. public.svc_close_pickup_day() — cron ปิดวันรับของ (service)
--    (a) ready_for_pickup พ้นวัน/พ้นเวลาปิดรับ ⇒ unclaimed
--    (b) paid พ้นวัน/พ้นเวลาปิดรับ ⇒ เลื่อนอัตโนมัติ (actor = system)
--    ทำซ้ำได้: รอบที่สองไม่พบแถวที่เข้าเงื่อนไข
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
  v_id integer;
  v_unclaimed integer := 0;
  v_auto integer := 0;
  v_failed integer := 0;
  v_err text;
begin
  v_today := app.bkk_today();
  v_now_time := app.bkk_now_time();
  select s.pickup_deadline_time into v_deadline from public.system_settings s where s.id = 1;

  -- (a) ไม่มารับ
  for v_id in
    select o.id
    from public.orders o
    where o.fulfillment_method = 'pickup'
      and o.status = 'ready_for_pickup'
      and (o.pickup_date < v_today or (o.pickup_date = v_today and v_now_time >= v_deadline))
    order by o.id
    for update skip locked
  loop
    with u as (
      update public.orders
        set status = 'unclaimed',
            unclaimed_at = now()
        where id = v_id
      returning id, pickup_date
    )
    insert into public.pickup_events (order_id, event, pickup_date, actor_user_id)
      select u.id, 'unclaimed', u.pickup_date, null from u;

    v_unclaimed := v_unclaimed + 1;
  end loop;

  -- (b) เลื่อนอัตโนมัติ (ยังไม่ได้เตรียมของ)
  for v_id in
    select o.id
    from public.orders o
    where o.fulfillment_method = 'pickup'
      and o.status = 'paid'
      and (o.pickup_date < v_today or (o.pickup_date = v_today and v_now_time >= v_deadline))
    order by o.id
    for update skip locked
  loop
    begin
      perform app.pickup_reschedule_next(v_id, null, 'auto_postponed', 'ไม่ได้เตรียมของทันภายในวันรับ');
      v_auto := v_auto + 1;
    exception when others then
      v_err := sqlerrm;
      v_failed := v_failed + 1;
      perform app.write_audit(null, 'system', 'pickup.auto_postpone_failed', 'order', v_id::text,
        jsonb_build_object('error', v_err));
    end;
  end loop;

  if v_unclaimed + v_auto + v_failed > 0 then
    perform app.write_audit(null, 'system', 'pickup.day_closed', 'system', 'pickup_day',
      jsonb_build_object('unclaimed', v_unclaimed, 'auto_postponed', v_auto, 'failed', v_failed,
                         'bkk_today', to_char(v_today, 'YYYY-MM-DD')));
  end if;

  return jsonb_build_object('unclaimed', v_unclaimed, 'auto_postponed', v_auto);
end;
$$;

comment on function public.svc_close_pickup_day() is
  'service (cron ทุก 5 นาที): ปิดวันรับของ — ready ที่พ้นกำหนดเป็น unclaimed, paid ที่พ้นกำหนดถูกเลื่อนอัตโนมัติ (ทำซ้ำได้)';
revoke all on function public.svc_close_pickup_day() from public, anon, authenticated;
grant execute on function public.svc_close_pickup_day() to service_role;

-- ----------------------------------------------------------------------------
-- 9. public.svc_enqueue_pickup_reminders() — cron เตือนรับของ (service)
--    ช่วง: deadline - pickup_reminder_minutes ≤ เวลาปัจจุบัน ≤ deadline (Asia/Bangkok)
--    dedupe_key ทำให้รันซ้ำไม่ส่งซ้ำ
-- ----------------------------------------------------------------------------
create or replace function public.svc_enqueue_pickup_reminders()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_s record;
  v_today date;
  v_now_secs numeric;
  v_deadline_secs numeric;
  v_start_secs numeric;
  v_deadline_txt text;
  v_key text;
  v_n integer := 0;
  r record;
begin
  select * into v_s from public.system_settings s where s.id = 1;

  v_today := app.bkk_today();
  v_now_secs := extract(epoch from app.bkk_now_time());
  v_deadline_secs := extract(epoch from v_s.pickup_deadline_time);
  v_start_secs := v_deadline_secs - v_s.pickup_reminder_minutes * 60;
  v_deadline_txt := left(v_s.pickup_deadline_time::text, 5);

  if v_now_secs < v_start_secs or v_now_secs > v_deadline_secs then
    return jsonb_build_object('enqueued', 0);
  end if;

  for r in
    select o.id, o.user_id, o.order_no, o.pickup_date
    from public.orders o
    where o.fulfillment_method = 'pickup'
      and o.status = 'ready_for_pickup'
      and o.pickup_date = v_today
      and o.arrived_at is null
    order by o.id
  loop
    v_key := 'remind:' || r.id::text || ':' || to_char(r.pickup_date, 'YYYY-MM-DD');
    if exists (select 1 from public.notification_outbox n where n.dedupe_key = v_key) then
      continue;
    end if;

    perform app.enqueue_notification(
      r.user_id,
      'pickup_reminder',
      'ใกล้หมดเวลารับสินค้า',
      'ออเดอร์ ' || r.order_no || ' ต้องรับภายใน ' || v_deadline_txt || ' น.',
      jsonb_build_object('route', '/order/track/' || r.id::text, 'order_id', r.id::text),
      v_key
    );
    v_n := v_n + 1;
  end loop;

  return jsonb_build_object('enqueued', v_n);
end;
$$;

comment on function public.svc_enqueue_pickup_reminders() is
  'service (cron ทุก 5 นาที): แจ้งเตือนผู้ซื้อที่ยังไม่มาถึง ในช่วงก่อนเวลาปิดรับของ (ทำซ้ำได้ด้วย dedupe_key)';
revoke all on function public.svc_enqueue_pickup_reminders() from public, anon, authenticated;
grant execute on function public.svc_enqueue_pickup_reminders() to service_role;

-- ----------------------------------------------------------------------------
-- 11. public.admin_list_unscheduled_pickups() — ออเดอร์รับที่โรงเรียนที่ยังไม่มีวันรับ (C3)
--     สถานะ paid/ready_for_pickup และ pickup_date is null (แอดมินเท่านั้น)
--     คืน jsonb array: [{order_id, buyer_name, total_amount, paid_at, created_at}]
-- ----------------------------------------------------------------------------
create or replace function public.admin_list_unscheduled_pickups()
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
    raise exception using errcode = 'P0001', message = 'NOT_AUTHENTICATED', detail = 'กรุณาเข้าสู่ระบบก่อนดำเนินการ';
  end if;
  if not app.is_admin() then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'ไม่มีสิทธิ์เข้าถึง';
  end if;

  select coalesce(jsonb_agg(x.j order by x.paid_at asc nulls last, x.oid), '[]'::jsonb)
    into v_result
  from (
    select
      o.id as oid,
      o.paid_at,
      jsonb_build_object(
        'order_id', o.id,
        'buyer_name', coalesce(nullif(trim(coalesce(u.first_name, '') || ' ' || coalesce(u.last_name, '')), ''), 'ไม่ระบุชื่อ'),
        'total_amount', o.total_amount,
        'paid_at', o.paid_at,
        'created_at', o.created_at
      ) as j
    from public.orders o
    join public.users u on u.id = o.user_id
    where o.fulfillment_method = 'pickup'
      and o.status in ('paid', 'ready_for_pickup')
      and o.pickup_date is null
  ) x;

  return v_result;
end;
$$;

comment on function public.admin_list_unscheduled_pickups() is
  'แอดมิน: ออเดอร์รับที่โรงเรียนที่ชำระแล้วแต่ยังไม่มีวันรับ (pickup_date ว่าง) เรียงตามเวลาชำระเงิน';
revoke all on function public.admin_list_unscheduled_pickups() from public, anon;
grant execute on function public.admin_list_unscheduled_pickups() to authenticated;

commit;
