-- ============================================================================
-- Migration: security_hardening
-- Phase: E
-- Owner: backend-dev (security review follow-up)
-- วันที่: 2026-10-10
--
-- แก้ประเด็นความปลอดภัยที่พบจากการรีวิว supabase/DESIGN-V2.md:
--   1. [Critical] filter injection ใน resolveUser (auth-flow) -> เพิ่ม
--      public.svc_resolve_login_identifier(...) ที่ทำ exact match เท่านั้น
--      (service-only; ฝั่ง Edge Function ตรวจรูปแบบ identifier เองด้วย)
--   5. [Medium] app.wallet_apply / app.apply_refund / app.write_audit เป็น
--      SECURITY DEFINER แต่ PUBLIC มี EXECUTE โดย default -> revoke
--   9. admin_resolve_payment ต้องไม่ reject/override payment ที่ paid แล้ว
--  11. storage_private_docs_select ต้องเป็นเซสชันที่ผ่าน 2FA เท่านั้น
--  12. payment ที่ confirm สำเร็จแต่ order ถูกยกเลิกไปก่อน -> ไม่ rollback
--      เงินแบบเงียบ ๆ ต้อง route ไป manual_review
--   4c. svc_expire_stale_orders ต้อง reset payment ที่ค้างสถานะ verifying
--       นานเกิน 5 นาที ไม่ให้ stock reservation ค้างตลอดไป
--
-- Migration นี้ปลอดภัยที่จะรันซ้ำได้หลายครั้ง (idempotent)
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1) svc_resolve_login_identifier — service-only, exact (case-insensitive)
--    match เท่านั้น (ไม่ใช่ ilike/pattern) ป้องกัน filter injection + wildcard
--    guessing ที่ auth-flow/index.ts เคยทำผ่าน `.or('username.ilike.<raw>,...')`
-- ----------------------------------------------------------------------------

create or replace function public.svc_resolve_login_identifier(p_identifier text)
returns table (
  id integer,
  auth_user_id uuid,
  username text,
  email text,
  status text,
  level text,
  legacy_needs_email boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select u.id, u.auth_user_id, u.username, u.email, u.status, u.level, u.legacy_needs_email
  from public.users u
  where u.auth_user_id is not null
    and (lower(u.username) = lower(p_identifier) or lower(u.email) = lower(p_identifier))
  limit 1;
$$;
comment on function public.svc_resolve_login_identifier(text) is
  'แปลง identifier (username หรือ email) เป็นผู้ใช้แบบ exact match (case-insensitive) เท่านั้น — ไม่รับรูปแบบ pattern/wildcard ใด ๆ เพื่อป้องกัน filter injection; ใช้โดย auth-flow เท่านั้น';

revoke all on function public.svc_resolve_login_identifier(text) from public, anon, authenticated;
grant execute on function public.svc_resolve_login_identifier(text) to service_role;

-- ----------------------------------------------------------------------------
-- 5) Revoke EXECUTE ที่ PUBLIC ได้มาโดย default จากฟังก์ชันภายในที่เรียกได้
--    โดยตรง (ไม่ใช่ trigger function — trigger function เรียกตรงไม่ได้อยู่แล้ว
--    จึงไม่ต้อง revoke: app.touch_updated_at, app.on_auth_user_created,
--    app.on_auth_user_updated, app.audit_row_change, app.apply_image_limit,
--    app.orders_guard_transition, app.products_before_write,
--    app.products_stock_ledger)
--    RLS helper function (app.session_id ... app.can_view_order) ต้องคง
--    grant ให้ anon/authenticated ไว้เหมือนเดิม เพราะ policy เรียกใช้ตรง ๆ
-- ----------------------------------------------------------------------------

revoke execute on function app.wallet_apply(int, numeric, text, text, text, text, int) from public, anon, authenticated;
revoke execute on function app.apply_refund(integer, uuid, numeric, text, jsonb, int) from public, anon, authenticated;
revoke execute on function app.write_audit(integer, text, text, text, text, jsonb, inet) from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 11) storage_private_docs_select ต้องเป็นเซสชันที่ผ่าน 2FA เท่านั้น (เหมือน
--     policy อื่น ๆ บน private-docs) ไม่ใช่แค่ auth.uid() ตรงกับโฟลเดอร์
-- ----------------------------------------------------------------------------

drop policy if exists storage_private_docs_select on storage.objects;
create policy storage_private_docs_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'private-docs'
    and (select app.current_user_id()) is not null
    and ((storage.foldername(name))[1] = auth.uid()::text or (select app.is_admin()))
  );

-- ----------------------------------------------------------------------------
-- 9) admin_resolve_payment: ห้าม reject/override payment ที่ status = 'paid'
--    อยู่แล้ว (ไม่ว่า decision ใด ๆ)
-- ----------------------------------------------------------------------------

create or replace function public.admin_resolve_payment(
  p_payment_id uuid,
  p_decision text,
  p_note text default null,
  p_credit_wallet_if_late boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin_id integer;
  v_payment public.payments;
  v_order_status text;
  v_result jsonb;
begin
  if not (select app.is_admin()) then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'ไม่มีสิทธิ์เข้าถึง';
  end if;
  v_admin_id := (select app.current_user_id());

  if p_decision not in ('approve','reject') then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'ค่า decision ไม่ถูกต้อง';
  end if;

  select * into v_payment from public.payments where id = p_payment_id for update;
  if v_payment.id is null then
    raise exception using errcode = 'P0001', message = 'NOT_FOUND', detail = 'ไม่พบรายการชำระเงิน';
  end if;

  -- SECURITY FIX (#9): ห้าม reject/override payment ที่ paid ไปแล้วไม่ว่า
  -- decision ใด ๆ — approve สำหรับ payment ที่ paid แล้วควรเป็น no-op ผ่าน
  -- svc_confirm_payment (idempotent) อยู่แล้วก็จริง แต่ reject เดิมไม่มีการ
  -- ตรวจสอบนี้เลย ทำให้แอดมินพลาดกด reject แล้วพลิกสถานะ paid -> rejected ได้
  if v_payment.status = 'paid' and p_decision = 'reject' then
    raise exception using errcode = 'P0001', message = 'ALREADY_PAID', detail = 'รายการนี้ชำระเงินสำเร็จไปแล้ว ไม่สามารถปฏิเสธได้';
  end if;

  if p_decision = 'reject' then
    update public.payments
       set status = 'rejected', admin_note = p_note, updated_at = now()
     where id = p_payment_id;

    perform public.svc_write_audit(
      v_admin_id, 'admin', 'payment.resolved_reject', 'payment', p_payment_id::text,
      jsonb_build_object('note', p_note), null
    );

    return jsonb_build_object('payment_id', p_payment_id, 'status', 'rejected', 'order_status', null);
  end if;

  -- approve
  if v_payment.purpose = 'order' then
    select status into v_order_status from public.orders where id = v_payment.order_id;
  end if;

  if v_payment.purpose = 'order' and v_order_status is distinct from 'awaiting_payment' and v_payment.status <> 'paid' then
    -- ออเดอร์ไม่อยู่ในสถานะรอชำระเงินแล้ว (เช่นถูกยกเลิก/หมดอายุไปแล้ว) = กรณี "late"
    if not p_credit_wallet_if_late then
      raise exception using errcode = 'P0001', message = 'LATE_PAYMENT_REVIEW', detail = 'ออเดอร์หมดเวลาชำระเงินไปแล้ว ต้องยืนยันการเติมเงินคืนกระเป๋าด้วย p_credit_wallet_if_late';
    end if;
    perform app.wallet_apply(
      v_payment.user_id, v_payment.amount, 'credit', 'คืนเงินกรณีชำระเงินล่าช้าหลังออเดอร์ถูกยกเลิก',
      'topup', v_payment.id::text, v_admin_id
    );
    update public.payments
       set status = 'paid', paid_at = now(), confirmed_by = 'admin', admin_note = p_note, updated_at = now()
     where id = p_payment_id;

    perform public.svc_write_audit(
      v_admin_id, 'admin', 'payment.resolved_late_credit', 'payment', p_payment_id::text,
      jsonb_build_object('note', p_note, 'amount', v_payment.amount), null
    );

    return jsonb_build_object('payment_id', p_payment_id, 'status', 'paid', 'order_status', v_order_status);
  end if;

  v_result := public.svc_confirm_payment(p_payment_id, v_payment.confirmed_slip_id, 'admin');

  perform public.svc_write_audit(
    v_admin_id, 'admin', 'payment.resolved_approve', 'payment', p_payment_id::text,
    jsonb_build_object('note', p_note), null
  );

  return v_result;
end;
$$;

revoke all on function public.admin_resolve_payment(uuid, text, text, boolean) from public, anon;
grant execute on function public.admin_resolve_payment(uuid, text, text, boolean) to authenticated;

-- ----------------------------------------------------------------------------
-- 12) svc_confirm_payment: ถ้า order ถูกปิดไปแล้ว (ยกเลิก/หมดเวลา) ระหว่างที่
--     กำลัง confirm payment (เคสหายากมาก เพราะ svc_expire_stale_orders ข้าม
--     order ที่มี payment กำลัง verifying/manual_review อยู่แล้ว แต่ยังคงมี
--     ช่องโหว่เล็ก ๆ ที่ race กันได้) ต้อง "ไม่เครดิตเงินให้ผู้ซื้อแบบเงียบ ๆ
--     โดยไม่มีใครรู้" และไม่ปล่อยให้ exception ดิบหลุดออกไปทำให้ admin/ผู้ซื้อ
--     งงว่าเกิดอะไรขึ้น — ให้ย้อน payment ไปที่ manual_review แทน เพื่อให้แอดมิน
--     ตัดสินใจ (คืนเงินเข้ากระเป๋าตาม "late payment" path) อย่างชัดเจน
-- ----------------------------------------------------------------------------

create or replace function public.svc_confirm_payment(p_payment_id uuid, p_slip_id uuid, p_by text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payment public.payments;
  v_order_status text;
  v_order_closed boolean := false;
begin
  select * into v_payment from public.payments where id = p_payment_id for update;

  if v_payment.id is null then
    raise exception using errcode = 'P0001', message = 'NOT_FOUND', detail = 'ไม่พบรายการชำระเงิน';
  end if;

  if v_payment.status = 'paid' then
    -- idempotent no-op: ยืนยันไปแล้ว ไม่เครดิตซ้ำ
    if v_payment.purpose = 'order' then
      select status into v_order_status from public.orders where id = v_payment.order_id;
    end if;
    return jsonb_build_object(
      'payment_id', v_payment.id,
      'status', v_payment.status,
      'order_id', v_payment.order_id,
      'order_status', v_order_status
    );
  end if;

  -- SECURITY FIX (#12): ตรวจสถานะออเดอร์ก่อนตัดสินใจ mark paid จริง ถ้าออเดอร์
  -- ไม่ได้อยู่ในสถานะ awaiting_payment แล้ว (ถูกยกเลิก/หมดเวลาไปก่อนหน้า)
  -- ห้ามเครดิต/mark paid ให้เงียบ ๆ — ส่งไป manual_review ให้แอดมินตัดสินใจ
  -- ตาม "late payment" path แทน (credit wallet หรือปฏิเสธ)
  if v_payment.purpose = 'order' then
    select status into v_order_status from public.orders where id = v_payment.order_id for update;
    if v_order_status is distinct from 'awaiting_payment' then
      v_order_closed := true;
    end if;
  end if;

  if v_order_closed then
    update public.payments
       set status = 'manual_review', updated_at = now()
     where id = p_payment_id;

    perform public.svc_write_audit(
      null, 'service', 'payment.confirm_blocked_order_closed', 'payment', v_payment.id::text,
      jsonb_build_object('purpose', v_payment.purpose, 'order_id', v_payment.order_id, 'order_status', v_order_status, 'by', p_by),
      null
    );

    return jsonb_build_object(
      'payment_id', v_payment.id,
      'status', 'manual_review',
      'order_id', v_payment.order_id,
      'order_status', v_order_status
    );
  end if;

  update public.payments
     set status = 'paid',
         paid_at = now(),
         confirmed_by = p_by,
         confirmed_slip_id = p_slip_id,
         updated_at = now()
   where id = p_payment_id
   returning * into v_payment;

  if v_payment.purpose = 'order' then
    select (public.svc_mark_order_paid(v_payment.order_id, v_payment.id)->>'status') into v_order_status;
  else
    perform app.wallet_apply(
      v_payment.user_id,
      v_payment.amount,
      'credit',
      'เติมเงินผ่านพร้อมเพย์',
      'topup',
      v_payment.id::text,
      null
    );
  end if;

  perform public.svc_write_audit(
    null, 'service', 'payment.confirmed', 'payment', v_payment.id::text,
    jsonb_build_object('purpose', v_payment.purpose, 'order_id', v_payment.order_id, 'amount', v_payment.amount, 'by', p_by),
    null
  );

  return jsonb_build_object(
    'payment_id', v_payment.id,
    'status', v_payment.status,
    'order_id', v_payment.order_id,
    'order_status', v_order_status
  );
end;
$$;

revoke all on function public.svc_confirm_payment(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.svc_confirm_payment(uuid, uuid, text) to service_role;

-- ----------------------------------------------------------------------------
-- 4c) svc_expire_stale_orders: เพิ่มการ reset payment ที่ค้างสถานะ 'verifying'
--     นานเกิน 5 นาที (เช่น Edge Function ล้มกลางทางหลัง CAS เป็น verifying
--     แล้วไม่เคย rollback) กลับเป็น 'pending' ไม่ให้ stock reservation/การ
--     ตรวจสลิปค้างตลอดไป — รวมของเดิมทั้งหมดไว้ (create or replace ทั้งฟังก์ชัน)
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
    v_orders_cancelled := v_orders_cancelled + 1;
  end loop;

  perform app.write_audit(null, 'system', 'order.expired_batch', null, null,
    jsonb_build_object('payments_expired', v_payments_expired, 'verifying_reset', v_verifying_reset, 'orders_cancelled', v_orders_cancelled));

  return jsonb_build_object('payments_expired', v_payments_expired, 'verifying_reset', v_verifying_reset, 'orders_cancelled', v_orders_cancelled);
end;
$$;

comment on function public.svc_expire_stale_orders() is 'service-only (cron plk_expire_orders): หมดเวลาชำระเงิน -> ยกเลิกออเดอร์ + คืนสต็อก, ทำเครื่องหมาย payment ที่หมดเวลาแบบ expired, และ reset payment ที่ค้าง verifying เกิน 5 นาที';
revoke all on function public.svc_expire_stale_orders() from public, anon, authenticated;
grant execute on function public.svc_expire_stale_orders() to service_role;

-- ----------------------------------------------------------------------------
-- B) Audit trigger (coordinator follow-up): payment_settings, carriers,
--    ai_settings — ไม่มีการ log ค่า secret ใด ๆ (secret อยู่ใน Vault แยกต่าง
--    หาก ไม่เคยอยู่ในตารางเหล่านี้) ใช้ trigger function เดิม
--    app.audit_row_change() (ใช้ branch "else" ทั่วไป: log แค่ TG_OP ไม่ log
--    ค่าฟิลด์ใด ๆ ของแถว จึงปลอดภัยโดยอัตโนมัติ)
-- ----------------------------------------------------------------------------

do $$
begin
  if to_regclass('public.payment_settings') is not null then
    execute 'drop trigger if exists audit_payment_settings on public.payment_settings';
    execute 'create trigger audit_payment_settings after update on public.payment_settings for each row execute function app.audit_row_change()';
  end if;
end;
$$;

do $$
begin
  if to_regclass('public.carriers') is not null then
    execute 'drop trigger if exists audit_carriers on public.carriers';
    execute 'create trigger audit_carriers after update on public.carriers for each row execute function app.audit_row_change()';
  end if;
end;
$$;

do $$
begin
  if to_regclass('public.ai_settings') is not null then
    execute 'drop trigger if exists audit_ai_settings on public.ai_settings';
    execute 'create trigger audit_ai_settings after update on public.ai_settings for each row execute function app.audit_row_change()';
  end if;
end;
$$;

commit;
