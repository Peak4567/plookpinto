-- ============================================================================
-- Migration: 20261018000650_order_notify_triggers.sql  (BE-7 · แจ้งเตือน ส่วน C: trigger + เตือนรับของ)
-- วันที่: 2026-10-18
-- เอกสาร: docs/PORT-V3-PLAN.md §1 (แจ้งเตือน: trigger ไม่แก้ฟังก์ชัน escrow), §3.5, §8
--
-- หลักการ:
--   * แจ้งเตือนมาจาก TRIGGER บนตารางของ escrow (ไม่แก้ฟังก์ชัน escrow):
--       - orders.status / orders.return_status  (AFTER UPDATE)
--       - payouts.status                         (AFTER UPDATE)
--       - pickup_events (postponed / auto_postponed / admin_set ที่เปลี่ยนวันจริง) (AFTER INSERT)
--   * ทุก trigger เรียก app.enqueue_notification เท่านั้น และกลืน error (ไม่ทำให้ธุรกรรมหลักล้ม)
--   * ไม่ใส่รหัสรับของลงใน push/inbox
--   * wallet / refund_requests / shipments ไม่มีในขอบเขต escrow — ไม่มี trigger ของสองตัวนั้น
--
-- เนื้อหา:
--   1) app.on_order_notify / trigger orders_notify_outbox
--   2) app.on_payout_notify / trigger payouts_notify_outbox
--   3) app.on_pickup_event_notify / trigger pickup_events_notify_outbox
--   4) public.svc_enqueue_pickup_reminders()  (service_role; เรียกจาก cron ของ BE-13)
--   5) public.admin_update_system_settings(jsonb)  (แอดมิน; แทนการเขียน system_settings ตรงหลัง cutover)
--
-- Idempotent: create or replace, drop trigger if exists
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1) orders: สถานะ / ผลคำขอคืน → แจ้งผู้ซื้อ (และผู้ขายตอนชำระเงิน)
-- ----------------------------------------------------------------------------
create or replace function app.on_order_notify()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_oid text := new.id::text;
  v_no text := coalesce(new.order_no, new.id::text);
  v_date text := coalesce(to_char(new.pickup_date, 'DD/MM/YYYY'), '-');
  v_route text := '/order/track/' || new.id::text;
  v_data jsonb := jsonb_build_object('order_id', new.id::text, 'route', v_route);
  v_kind text;
  v_title text;
  v_body text;
  v_dedupe text;
  v_seller integer;
begin
  if new.status is distinct from old.status then
    case new.status
      when 'paid' then
        v_kind := 'payment_confirmed';
        v_title := 'ชำระเงินสำเร็จ';
        v_body := 'ออเดอร์ ' || v_no || ' ชำระเงินเรียบร้อยแล้ว';
        v_dedupe := 'order:paid:' || v_oid || ':buyer';
        -- ผู้ขาย: มีคำสั่งซื้อใหม่ (ไม่มี route ไปหน้าที่ผู้ขายอาจเข้าไม่ได้)
        select u.id into v_seller
          from public.users u
         where new.seller_username is not null
           and u.username = new.seller_username
         limit 1;
        if v_seller is not null then
          perform app.enqueue_notification(
            v_seller, 'new_order', 'มีคำสั่งซื้อใหม่',
            'ออเดอร์ ' || v_no || ' ชำระเงินแล้ว กรุณาเตรียมสินค้า',
            jsonb_build_object('order_id', v_oid),
            'order:paid:' || v_oid || ':seller'
          );
        end if;
      when 'shipped' then
        v_kind := 'order_shipped';
        v_title := 'ร้านค้าจัดส่งสินค้าแล้ว';
        v_body := 'ออเดอร์ ' || v_no || ' อยู่ระหว่างจัดส่ง';
        v_dedupe := 'order:shipped:' || v_oid || ':buyer';
      when 'to_school' then
        v_kind := 'order_to_school';
        v_title := 'ร้านค้าจัดส่งสินค้าไปโรงเรียนแล้ว';
        v_body := 'ออเดอร์ ' || v_no || ' กำลังเดินทางไปยังโรงเรียน';
        v_dedupe := 'order:to_school:' || v_oid || ':buyer';
      when 'ready_for_pickup' then
        v_kind := 'order_ready';
        v_title := 'สินค้ามาถึงโรงเรียนแล้ว';
        v_body := 'ออเดอร์ ' || v_no || ' พร้อมรับแล้ว วันรับ ' || v_date || '.';
        v_dedupe := 'order:ready:' || v_oid || ':' || v_date || ':buyer';
      when 'unclaimed' then
        v_kind := 'order_unclaimed';
        v_title := 'ยังไม่ได้มารับสินค้า';
        v_body := 'ออเดอร์ ' || v_no || ' ยังไม่ได้รับ คุณยังสามารถมารับได้ในวันทำการถัดไป';
        v_dedupe := 'order:unclaimed:' || v_oid || ':' || v_date || ':buyer';
      when 'completed' then
        v_kind := 'order_completed';
        v_title := 'ออเดอร์เสร็จสมบูรณ์';
        v_body := 'ขอบคุณที่ใช้บริการ ออเดอร์ ' || v_no || ' เสร็จสมบูรณ์แล้ว';
        v_dedupe := 'order:completed:' || v_oid || ':buyer';
      when 'cancelled' then
        v_kind := 'order_cancelled';
        v_title := 'ออเดอร์ถูกยกเลิก';
        v_body := 'ออเดอร์ ' || v_no || ' ถูกยกเลิกแล้ว';
        v_dedupe := 'order:cancelled:' || v_oid || ':buyer';
      else
        v_kind := null;
    end case;
  elsif new.return_status is distinct from old.return_status
        and new.return_status in ('refunded', 'rejected') then
    v_dedupe := 'order:return:' || v_oid || ':' || new.return_status || ':buyer';
    if new.return_status = 'refunded' then
      v_kind := 'return_decided';
      v_title := 'คำขอคืนสินค้าได้รับการอนุมัติ';
      v_body := 'ออเดอร์ ' || v_no || ' ได้รับการอนุมัติการคืนสินค้าแล้ว';
    else
      v_kind := 'return_decided';
      v_title := 'คำขอคืนสินค้าไม่ได้รับการอนุมัติ';
      v_body := 'ออเดอร์ ' || v_no || ' ไม่ได้รับการอนุมัติการคืนสินค้า ดูรายละเอียดในหน้าคำสั่งซื้อ';
    end if;
  end if;

  if v_kind is not null then
    perform app.enqueue_notification(new.user_id, v_kind, v_title, v_body, v_data, v_dedupe);
  end if;

  return new;
exception when others then
  -- trigger แจ้งเตือนต้องไม่ทำให้การเปลี่ยนสถานะออเดอร์ล้ม
  raise warning 'order notify skipped (sqlstate %)', sqlstate;
  return new;
end;
$$;

comment on function app.on_order_notify() is
  'แจ้งผู้ซื้อ/ผู้ขายเมื่อสถานะออเดอร์หรือผลคำขอคืนเปลี่ยน (เรียก enqueue เท่านั้น ไม่ raise) (internal)';

drop trigger if exists orders_notify_outbox on public.orders;
create trigger orders_notify_outbox
  after update of status, return_status on public.orders
  for each row
  when (old.status is distinct from new.status or old.return_status is distinct from new.return_status)
  execute function app.on_order_notify();

-- ----------------------------------------------------------------------------
-- 2) payouts: โอนเงินให้ร้าน / คืนเงินให้ผู้ซื้อสำเร็จ → แจ้งผู้รับ
-- ----------------------------------------------------------------------------
create or replace function app.on_payout_notify()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_no text;
  v_dedupe text := 'payout:' || new.id::text || ':sent';
begin
  if new.status not in ('succeeded', 'manual_paid') then
    return new;
  end if;

  select coalesce(o.order_no, o.id::text) into v_no
    from public.orders o
   where o.id = new.order_id;

  if new.kind = 'seller_payout' then
    perform app.enqueue_notification(
      new.recipient_user_id, 'payout_sent', 'โอนเงินแล้ว',
      'ยอดขายออเดอร์ ' || coalesce(v_no, '') || ' ถูกโอนเข้าบัญชีของคุณแล้ว',
      jsonb_build_object('order_id', new.order_id::text),
      v_dedupe
    );
  elsif new.kind = 'buyer_refund' then
    perform app.enqueue_notification(
      new.recipient_user_id, 'refund_sent', 'คืนเงินแล้ว',
      'ออเดอร์ ' || coalesce(v_no, '') || ' ถูกคืนเงินเข้าบัญชีธนาคารของคุณแล้ว',
      jsonb_build_object('order_id', new.order_id::text, 'route', '/order/track/' || new.order_id::text),
      v_dedupe
    );
  end if;

  return new;
exception when others then
  raise warning 'payout notify skipped (sqlstate %)', sqlstate;
  return new;
end;
$$;

comment on function app.on_payout_notify() is
  'แจ้งผู้รับเมื่อการโอนให้ร้าน/คืนเงินผู้ซื้อสำเร็จ (เรียก enqueue เท่านั้น ไม่ raise) (internal)';

drop trigger if exists payouts_notify_outbox on public.payouts;
create trigger payouts_notify_outbox
  after update of status on public.payouts
  for each row
  when (old.status is distinct from new.status)
  execute function app.on_payout_notify();

-- ----------------------------------------------------------------------------
-- 3) pickup_events: เลื่อนวันรับจริง (ระบบหรือแอดมิน) → แจ้งผู้ซื้อ
-- ----------------------------------------------------------------------------
create or replace function app.on_pickup_event_notify()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid integer;
  v_no text;
  v_route text;
begin
  if new.event not in ('postponed', 'auto_postponed', 'admin_set')
     or new.from_date is null or new.to_date is null
     or new.from_date = new.to_date then
    return new;
  end if;

  select o.user_id, coalesce(o.order_no, o.id::text)
    into v_uid, v_no
    from public.orders o
   where o.id = new.order_id;

  if v_uid is null then
    return new;
  end if;

  v_route := '/order/track/' || new.order_id::text;

  perform app.enqueue_notification(
    v_uid, 'pickup_postponed', 'เลื่อนวันรับสินค้า',
    'ออเดอร์ ' || v_no || ' เลื่อนวันรับเป็นวันที่ ' || to_char(new.to_date, 'DD/MM/YYYY')
      || coalesce(' (' || new.reason || ')', ''),
    jsonb_build_object('order_id', new.order_id::text, 'route', v_route),
    'pickup_event:' || new.id::text
  );

  return new;
exception when others then
  raise warning 'pickup event notify skipped (sqlstate %)', sqlstate;
  return new;
end;
$$;

comment on function app.on_pickup_event_notify() is
  'แจ้งผู้ซื้อเมื่อวันรับถูกเลื่อน (auto_postponed / postponed / admin_set ที่เปลี่ยนวันจริง) (internal)';

drop trigger if exists pickup_events_notify_outbox on public.pickup_events;
create trigger pickup_events_notify_outbox
  after insert on public.pickup_events
  for each row
  when (new.event in ('postponed', 'auto_postponed', 'admin_set'))
  execute function app.on_pickup_event_notify();

-- ----------------------------------------------------------------------------
-- 4) svc_enqueue_pickup_reminders — เตือนรับของวันนี้ก่อนปิดรับ (service_role; เรียกจาก cron)
--    เงื่อนไข: school + ready_for_pickup + pickup_date = วันนี้ (Bangkok) + ยังไม่กดถึงแล้ว
--              + เวลาอยู่ในช่วง [deadline - pickup_reminder_minutes, deadline)
--    dedupe ต่อ (ออเดอร์, วันนัด) ⇒ เรียกซ้ำกี่ครั้งก็ส่งครั้งเดียว
-- ----------------------------------------------------------------------------
create or replace function public.svc_enqueue_pickup_reminders()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  s record;
  r record;
  v_today date := app.bkk_today();
  v_now time := app.bkk_now_time();
  v_from time;
  v_candidates integer := 0;
begin
  select * into s from public.system_settings where id = 1;
  if not found then
    return jsonb_build_object('candidates', 0);
  end if;

  v_from := s.pickup_deadline_time - (s.pickup_reminder_minutes * interval '1 minute');
  if v_now < v_from or v_now >= s.pickup_deadline_time then
    return jsonb_build_object('candidates', 0);
  end if;

  for r in
    select o.id, o.user_id, o.order_no, o.pickup_date
      from public.orders o
     where o.delivery_method = 'school'
       and o.status = 'ready_for_pickup'
       and o.pickup_date = v_today
       and o.buyer_arrived_at is null
     order by o.id
  loop
    v_candidates := v_candidates + 1;
    perform app.enqueue_notification(
      r.user_id, 'pickup_reminder', 'อย่าลืมรับสินค้าวันนี้',
      'ออเดอร์ ' || coalesce(r.order_no, r.id::text) || ' รับได้ถึง '
        || left(s.pickup_deadline_time::text, 5) || ' น. ที่ ' || s.pickup_location_text,
      jsonb_build_object('order_id', r.id::text, 'route', '/order/track/' || r.id::text),
      'pickup_reminder:' || r.id::text || ':' || to_char(r.pickup_date, 'YYYY-MM-DD')
    );
  end loop;

  return jsonb_build_object('candidates', v_candidates);
end;
$$;

comment on function public.svc_enqueue_pickup_reminders() is
  'เข้าคิวแจ้งเตือนรับของวันนี้ก่อนปิดรับ (ออเดอร์ที่ยังไม่กดถึงแล้ว) dedupe ต่อออเดอร์/วันนัด (service_role only)';

-- ----------------------------------------------------------------------------
-- 5) admin_update_system_settings(jsonb) — แอดมินแก้ค่าตั้งระบบผ่าน RPC (แทนการ update ตรง)
--    รับเฉพาะคีย์ใน whitelist ด้านล่าง; ตรวจชนิดและช่วงค่า; บันทึก audit ค่าที่เปลี่ยน
-- ----------------------------------------------------------------------------
create or replace function public.admin_update_system_settings(p_settings jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_spec constant jsonb := '{
    "is_maintenance_mode": {"t": "bool"},
    "allow_new_registrations": {"t": "bool"},
    "require_shop_verification": {"t": "bool"},
    "auto_approve_products": {"t": "bool"},
    "allow_customer_reviews": {"t": "bool"},
    "enable_cod": {"t": "bool"},
    "school_delivery_enabled": {"t": "bool"},
    "weekends_closed": {"t": "bool"},
    "orders_paused": {"t": "bool"},
    "seller_coupons_enabled": {"t": "bool"},
    "ai_chat_enabled": {"t": "bool"},
    "api_timeout": {"t": "int", "min": 1, "max": 600000},
    "home_auto_close_days": {"t": "int", "min": 1, "max": 60},
    "school_auto_close_days": {"t": "int", "min": 1, "max": 30},
    "payment_expiry_minutes": {"t": "int", "min": 5, "max": 120},
    "pickup_reminder_minutes": {"t": "int", "min": 1, "max": 120},
    "pickup_max_advance_days": {"t": "int", "min": 1, "max": 60},
    "refund_window_hours": {"t": "int", "min": 1, "max": 720},
    "coupon_valid_days": {"t": "int", "min": 1, "max": 365},
    "seller_coupon_max_active": {"t": "int", "min": 1, "max": 50},
    "daily_order_cap": {"t": "int", "min": 1, "max": 5000, "nullable": true},
    "home_delivery_fee": {"t": "num", "min": 0, "max": 1000},
    "market_commission_rate": {"t": "num", "min": 0, "max": 100},
    "min_withdraw_amount": {"t": "num", "min": 0, "max": 100000},
    "seller_coupon_max_percent": {"t": "num", "min": 1, "max": 100},
    "seller_coupon_max_amount": {"t": "num", "min": 0.01, "max": 100000},
    "system_version": {"t": "text", "min": 1, "max": 50},
    "pickup_location_text": {"t": "text", "min": 1, "max": 120},
    "orders_paused_message": {"t": "text", "min": 0, "max": 200, "nullable": true},
    "app_logo_url": {"t": "text", "min": 0, "max": 255, "nullable": true},
    "order_cutoff_time": {"t": "time"},
    "pickup_start_time": {"t": "time"},
    "pickup_deadline_time": {"t": "time"}
  }'::jsonb;
  v_admin integer;
  v_old public.system_settings%rowtype;
  v_rec public.system_settings%rowtype;
  v_key text;
  v_val jsonb;
  v_rule jsonb;
  v_ok boolean;
  v_num numeric;
  v_len integer;
  v_changed jsonb := '[]'::jsonb;
  v_diff jsonb := '{}'::jsonb;
begin
  perform app.require_admin();
  v_admin := app.current_user_id();

  if p_settings is null or jsonb_typeof(p_settings) <> 'object' then
    raise exception using errcode = 'P0001', message = 'รูปแบบข้อมูลการตั้งค่าไม่ถูกต้อง', detail = 'VALIDATION_ERROR';
  end if;

  -- 1) ตรวจคีย์ + ชนิด + ช่วงค่า ก่อนแตะข้อมูล
  for v_key, v_val in select e.key, e.value from jsonb_each(p_settings) e loop
    v_rule := v_spec -> v_key;
    if v_rule is null then
      raise exception using errcode = 'P0001', message = 'ไม่อนุญาตให้แก้ค่า: ' || v_key, detail = 'SETTING_KEY_NOT_ALLOWED';
    end if;

    if jsonb_typeof(v_val) = 'null' then
      if coalesce((v_rule->>'nullable')::boolean, false) then
        continue;
      end if;
      raise exception using errcode = 'P0001', message = 'ค่าของ ' || v_key || ' ห้ามว่าง', detail = 'SETTING_VALUE_INVALID';
    end if;

    case v_rule->>'t'
      when 'bool' then v_ok := jsonb_typeof(v_val) = 'boolean';
      when 'int' then v_ok := jsonb_typeof(v_val) = 'number' and (v_val #>> '{}') ~ '^-?[0-9]+$';
      when 'num' then v_ok := jsonb_typeof(v_val) = 'number';
      when 'text' then v_ok := jsonb_typeof(v_val) = 'string';
      when 'time' then v_ok := jsonb_typeof(v_val) = 'string' and (v_val #>> '{}') ~ '^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$';
      else v_ok := false;
    end case;

    if not v_ok then
      raise exception using errcode = 'P0001', message = 'รูปแบบค่าของ ' || v_key || ' ไม่ถูกต้อง', detail = 'SETTING_VALUE_INVALID';
    end if;

    if v_rule ? 'min' then
      if v_rule->>'t' in ('int', 'num') then
        v_num := (v_val #>> '{}')::numeric;
        if v_num < (v_rule->>'min')::numeric or v_num > (v_rule->>'max')::numeric then
          raise exception using errcode = 'P0001', message = 'ค่าของ ' || v_key || ' อยู่นอกช่วงที่อนุญาต', detail = 'SETTING_OUT_OF_RANGE';
        end if;
      elsif v_rule->>'t' = 'text' then
        v_len := char_length(v_val #>> '{}');
        if v_len < (v_rule->>'min')::integer or v_len > (v_rule->>'max')::integer then
          raise exception using errcode = 'P0001', message = 'ความยาวของ ' || v_key || ' อยู่นอกช่วงที่อนุญาต', detail = 'SETTING_OUT_OF_RANGE';
        end if;
      end if;
    end if;
  end loop;

  -- 2) ล็อกแถวตั้งค่าแล้วคำนวณค่าใหม่ (คอลัมน์ที่ไม่ได้ส่งมาคงค่าเดิม)
  select * into v_old from public.system_settings where id = 1 for update;
  if not found then
    raise exception using errcode = 'P0001', message = 'ไม่พบการตั้งค่าระบบ', detail = 'NOT_FOUND';
  end if;

  v_rec := jsonb_populate_record(v_old, p_settings);

  for v_key in select jsonb_object_keys(p_settings) loop
    if to_jsonb(v_old) -> v_key is distinct from to_jsonb(v_rec) -> v_key then
      v_changed := v_changed || to_jsonb(v_key);
      v_diff := v_diff || jsonb_build_object(v_key, jsonb_build_object(
        'from', to_jsonb(v_old) -> v_key,
        'to', to_jsonb(v_rec) -> v_key
      ));
    end if;
  end loop;

  -- 3) เขียนค่า (CHECK ของตารางเป็นตาข่ายชั้นสุดท้าย)
  begin
    update public.system_settings s
       set is_maintenance_mode = v_rec.is_maintenance_mode,
           allow_new_registrations = v_rec.allow_new_registrations,
           require_shop_verification = v_rec.require_shop_verification,
           auto_approve_products = v_rec.auto_approve_products,
           allow_customer_reviews = v_rec.allow_customer_reviews,
           enable_cod = v_rec.enable_cod,
           school_delivery_enabled = v_rec.school_delivery_enabled,
           weekends_closed = v_rec.weekends_closed,
           orders_paused = v_rec.orders_paused,
           seller_coupons_enabled = v_rec.seller_coupons_enabled,
           ai_chat_enabled = v_rec.ai_chat_enabled,
           api_timeout = v_rec.api_timeout,
           home_auto_close_days = v_rec.home_auto_close_days,
           school_auto_close_days = v_rec.school_auto_close_days,
           payment_expiry_minutes = v_rec.payment_expiry_minutes,
           pickup_reminder_minutes = v_rec.pickup_reminder_minutes,
           pickup_max_advance_days = v_rec.pickup_max_advance_days,
           refund_window_hours = v_rec.refund_window_hours,
           coupon_valid_days = v_rec.coupon_valid_days,
           seller_coupon_max_active = v_rec.seller_coupon_max_active,
           daily_order_cap = v_rec.daily_order_cap,
           home_delivery_fee = v_rec.home_delivery_fee,
           market_commission_rate = v_rec.market_commission_rate,
           min_withdraw_amount = v_rec.min_withdraw_amount,
           seller_coupon_max_percent = v_rec.seller_coupon_max_percent,
           seller_coupon_max_amount = v_rec.seller_coupon_max_amount,
           system_version = v_rec.system_version,
           pickup_location_text = v_rec.pickup_location_text,
           orders_paused_message = v_rec.orders_paused_message,
           app_logo_url = v_rec.app_logo_url,
           order_cutoff_time = v_rec.order_cutoff_time,
           pickup_start_time = v_rec.pickup_start_time,
           pickup_deadline_time = v_rec.pickup_deadline_time
     where s.id = 1;
  exception when check_violation then
    raise exception using errcode = 'P0001',
      message = 'ค่าที่ตั้งไม่ผ่านเงื่อนไขของระบบ (เช่น เวลาปิดรับต้องหลังเวลาเริ่มรับ)',
      detail = 'SETTING_CONSTRAINT';
  end;

  if jsonb_array_length(v_changed) > 0 then
    perform app.write_audit(v_admin, 'admin', 'system_settings.updated', 'system_settings', '1',
      jsonb_build_object('changes', v_diff), null);
  end if;

  return jsonb_build_object(
    'changed', v_changed,
    'settings', (
      select jsonb_object_agg(kk.key, to_jsonb(s) -> kk.key)
        from public.system_settings s, jsonb_object_keys(v_spec) as kk(key)
       where s.id = 1
    )
  );
end;
$$;

comment on function public.admin_update_system_settings(jsonb) is
  'แอดมินแก้ค่าตั้งระบบตาม whitelist (ชนิด/ช่วงค่าตรวจในฟังก์ชัน) คืน changed = คีย์ที่ค่าเปลี่ยนจริง, settings = ค่าทั้งหมดใน whitelist หลังบันทึก และบันทึก audit';

-- ----------------------------------------------------------------------------
-- 6) สิทธิ์การเรียก + ลงทะเบียน registry (กติกา BE-0)
-- ----------------------------------------------------------------------------
revoke all on function app.on_order_notify() from public, anon, authenticated;
revoke all on function app.on_payout_notify() from public, anon, authenticated;
revoke all on function app.on_pickup_event_notify() from public, anon, authenticated;

revoke all on function public.svc_enqueue_pickup_reminders() from public, anon, authenticated;
grant execute on function public.svc_enqueue_pickup_reminders() to service_role;

revoke all on function public.admin_update_system_settings(jsonb) from public, anon, authenticated;
grant execute on function public.admin_update_system_settings(jsonb) to authenticated;

select app.register_client_rpc(p_sig => 'public.admin_update_system_settings(jsonb)', p_anon_ok => false, p_supersedes => null);

commit;
