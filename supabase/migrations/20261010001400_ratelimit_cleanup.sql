-- ============================================================================
-- Migration: ratelimit_cleanup
-- Owner: BE-1
-- วันที่: 2026-10-11
--
-- ปัญหา: bucket ที่ผูกกับ identifier ดิบ (เช่น login:id:anon:<identifier>) สร้าง
-- แถวใหม่ใน private.rate_limits ต่อ identifier ที่ผู้โจมตีสุ่มมา และแถวเก่า
-- ไม่ถูกลบจนกว่า plk_cleanup_auth (ทุกวัน, เก็บย้อนหลัง 2 วัน) จะทำงาน
--
-- แก้ 2 ส่วน:
--   (a) Edge Function ไม่ผูก bucket กับ identifier ที่ resolve ไม่เจอผู้ใช้อีกแล้ว
--       (ใช้ bucket ระดับ IP แทน) — แก้ในโค้ด auth-flow ไม่ใช่ใน migration นี้
--   (b) migration นี้: ฟังก์ชัน public.svc_rate_limit_cleanup() + pg_cron job
--       plk_rate_limit_cleanup รันทุกชั่วโมง ลบแถวที่หมดอายุแล้ว
--
-- "หมดอายุ" = window_start < now() - 1 วัน  เพราะ window ที่ยาวที่สุดที่ใช้ใน
-- ระบบคือ 86400 วินาที (resend:signup:day) ดังนั้นแถวที่ window_start เก่ากว่า
-- 1 วัน สิ้นสุดช่วงเวลาไปแล้วสำหรับทุก bucket
--
-- Idempotent: ใช้ create or replace + unschedule ก่อน schedule ใหม่เสมอ
-- ============================================================================

begin;

create or replace function public.svc_rate_limit_cleanup()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deleted integer;
begin
  delete from private.rate_limits
   where window_start < now() - interval '1 day';
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

comment on function public.svc_rate_limit_cleanup() is
  'ลบแถว rate limit ที่หมดอายุแล้ว (window_start เก่ากว่า 1 วัน) คืนจำนวนแถวที่ลบ (service_role only; cron plk_rate_limit_cleanup เรียกทุกชั่วโมง)';

revoke all on function public.svc_rate_limit_cleanup() from public, anon, authenticated;
grant execute on function public.svc_rate_limit_cleanup() to service_role;

-- ----------------------------------------------------------------------------
-- plk_rate_limit_cleanup — ทุกชั่วโมง นาทีที่ 7
-- ----------------------------------------------------------------------------

do $setup$
begin
  if exists (select 1 from cron.job where jobname = 'plk_rate_limit_cleanup') then
    perform cron.unschedule('plk_rate_limit_cleanup');
  end if;

  perform cron.schedule(
    'plk_rate_limit_cleanup',
    '7 * * * *',
    'select public.svc_rate_limit_cleanup();'
  );
exception when others then
  raise warning 'ratelimit_cleanup: ไม่สามารถตั้งงาน plk_rate_limit_cleanup ได้ (%) — ตรวจสอบว่า extension pg_cron เปิดใช้งานแล้ว', sqlerrm;
end;
$setup$;

commit;
