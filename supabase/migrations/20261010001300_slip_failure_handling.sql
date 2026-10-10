-- ============================================================================
-- Migration: slip_failure_handling
-- Owner: BE-3
-- วันที่: 2026-10-11
--
-- ปัญหา: payment-slip-verify บันทึกสลิปเป็น 'accepted' ก่อน แล้วเรียก
-- svc_confirm_payment; ถ้าการยืนยันล้มเหลว เดิมจะ rollback payment เป็น pending
-- แต่แถวสลิปยังเป็น 'accepted' -> ผู้ใช้ส่งสลิปเดิมซ้ำจะชน unique index
-- payment_slips_trans_ref_live_unique (23505) -> SLIP_REUSED ตลอดไป
--
-- แนวทางแก้: ย้ายแถวสลิปนั้นเป็น 'manual_review' และย้าย payment เป็น
-- 'manual_review' ให้แอดมินตัดสิน แทนการ rollback เป็น pending
--   - 'manual_review' ยังอยู่ใน partial unique index จึงยังจองเลขอ้างอิงธุรกรรม
--     ไว้ (กันโอนเงินใบเดียวกันไปยืนยันให้ payment อื่น = double-spend)
--   - payments.status = 'manual_review' ไม่ถูก svc_expire_stale_orders /
--     cancel sweep ปล่อยหลุดไป (ดู 20261010000500 / 20261010001100)
--
-- Function ใหม่ (service-only): public.svc_payment_confirm_failed
-- idempotent: เรียกซ้ำได้ — รอบที่ 2 ไม่มีแถว 'accepted' ให้แก้แล้วจึงเป็น no-op
-- ============================================================================

begin;

create or replace function public.svc_payment_confirm_failed(
  p_payment_id uuid,
  p_slip_id    uuid,
  p_reason     text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- 1) สลิปที่ถูกบันทึกเป็น accepted ทั้งที่ยืนยันไม่สำเร็จ -> manual_review
  --    (ยังอยู่ใน unique index จึงยังจองเลขอ้างอิงไว้)
  update public.payment_slips
     set result = 'manual_review',
         reject_code = null
   where id = p_slip_id
     and payment_id = p_payment_id
     and result = 'accepted';

  -- 2) payment -> manual_review (ไม่แตะ payment ที่ paid แล้ว)
  update public.payments
     set status = 'manual_review',
         updated_at = now()
   where id = p_payment_id
     and status <> 'paid';

  -- p_reason ใช้สำหรับ audit ฝั่ง Edge Function (ไม่เก็บลงตารางที่นี่)
end;
$$;

comment on function public.svc_payment_confirm_failed(uuid, uuid, text) is
  'เรียกเมื่อ svc_confirm_payment ล้มเหลวหลังบันทึกสลิปเป็น accepted: สลิป -> manual_review และ payment -> manual_review (idempotent, service_role only)';

revoke all on function public.svc_payment_confirm_failed(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.svc_payment_confirm_failed(uuid, uuid, text) to service_role;

commit;
