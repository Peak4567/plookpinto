-- ============================================================================
-- Migration: auth_cron (WP-4, SQL-B3) — งาน pg_cron สำหรับล้างข้อมูล auth ที่หมดอายุ
-- Owner: WP-4 (backend-dev)  วันที่: 2026-10-17
-- เอกสารอ้างอิง: docs/AUTH-MIGRATION-DESIGN.md §B.1 (cron), §K (Q2 trusted device, Q6 step-up)
--
-- งานที่ตั้ง (ชื่อไม่ชนกับงานของ escrow: plookpinto-auto-complete-orders, plookpinto-expire-payments):
--   - plk_cleanup_auth        03:17 ทุกวัน   -> public.svc_auth_cleanup()
--   - plk_rate_limit_cleanup  นาทีที่ 7 ทุกชั่วโมง -> public.svc_rate_limit_cleanup() (สร้างใน WP-1)
--
-- ความปลอดภัย/ความทนทาน:
--   - ถ้าไม่มี pg_cron (cron schema / cron.job) => raise notice แล้วข้าม ไม่ทำให้ migration ล้ม
--   - unschedule ก่อน schedule ทุกครั้ง (idempotent) และครอบ exception ทีละงาน
--   - งานไม่ต้องใช้ Vault/pg_net (ทำงานล้วนภายในฐานข้อมูล)
--   - svc_auth_cleanup เป็น service-only (ไม่ได้ grant ให้ anon/authenticated)
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1) svc_auth_cleanup() — ล้างข้อมูล auth ที่หมดอายุแล้ว (service-only)
--    - private.auth_challenges เก่ากว่า 1 วัน
--    - private.auth_sessions_2fa ที่ session ใน auth.sessions หายไปแล้ว (เซสชันถูกเพิกถอน/หมดอายุ)
--    - private.trusted_devices ที่หมดอายุแล้ว (> 1 วัน) หรือถูกเพิกถอนแล้ว (> 1 วัน)
--    - private.step_up_grants ที่หมดอายุแล้ว (> 1 วัน)
--    rate_limits ล้างโดย svc_rate_limit_cleanup() (งานแยก)
--    คืน jsonb จำนวนแถวที่ลบของแต่ละตาราง
-- ----------------------------------------------------------------------------

create or replace function public.svc_auth_cleanup()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_challenges integer := 0;
  v_sessions integer := 0;
  v_devices integer := 0;
  v_grants integer := 0;
begin
  delete from private.auth_challenges
   where created_at < now() - interval '1 day';
  get diagnostics v_challenges = row_count;

  delete from private.auth_sessions_2fa s
   where not exists (select 1 from auth.sessions a where a.id = s.session_id);
  get diagnostics v_sessions = row_count;

  delete from private.trusted_devices
   where expires_at < now() - interval '1 day'
      or (revoked_at is not null and revoked_at < now() - interval '1 day');
  get diagnostics v_devices = row_count;

  delete from private.step_up_grants
   where expires_at < now() - interval '1 day';
  get diagnostics v_grants = row_count;

  return jsonb_build_object(
    'auth_challenges', v_challenges,
    'auth_sessions_2fa', v_sessions,
    'trusted_devices', v_devices,
    'step_up_grants', v_grants
  );
end;
$$;

comment on function public.svc_auth_cleanup() is
  'ล้างข้อมูล auth ที่หมดอายุ: challenge เก่า, 2FA session ที่ไม่มีเซสชันแล้ว, trusted device หมดอายุ/ถูกเพิกถอน, step-up grant หมดอายุ (service_role / pg_cron เท่านั้น)';

revoke all on function public.svc_auth_cleanup() from public, anon, authenticated;
grant execute on function public.svc_auth_cleanup() to service_role;

-- ----------------------------------------------------------------------------
-- 2) plk_cleanup_auth — ทุกวัน 03:17
-- ----------------------------------------------------------------------------

do $setup$
begin
  if to_regnamespace('cron') is null or to_regclass('cron.job') is null then
    raise notice 'auth_cron: ข้ามการตั้งงาน plk_cleanup_auth เพราะยังไม่มี pg_cron (เปิด extension pg_cron จาก Dashboard แล้วรัน migration นี้ซ้ำ)';
    return;
  end if;

  if exists (select 1 from cron.job where jobname = 'plk_cleanup_auth') then
    perform cron.unschedule('plk_cleanup_auth');
  end if;

  perform cron.schedule(
    'plk_cleanup_auth',
    '17 3 * * *',
    'select public.svc_auth_cleanup();'
  );
exception when others then
  raise warning 'auth_cron: ไม่สามารถตั้งงาน plk_cleanup_auth ได้ (%) — ตรวจสอบว่า extension pg_cron เปิดใช้งานแล้ว', sqlerrm;
end;
$setup$;

-- ----------------------------------------------------------------------------
-- 3) plk_rate_limit_cleanup — ทุกชั่วโมง นาทีที่ 7 (ฟังก์ชันจาก WP-1)
-- ----------------------------------------------------------------------------

do $setup$
begin
  if to_regnamespace('cron') is null or to_regclass('cron.job') is null then
    raise notice 'auth_cron: ข้ามการตั้งงาน plk_rate_limit_cleanup เพราะยังไม่มี pg_cron';
    return;
  end if;

  if exists (select 1 from cron.job where jobname = 'plk_rate_limit_cleanup') then
    perform cron.unschedule('plk_rate_limit_cleanup');
  end if;

  perform cron.schedule(
    'plk_rate_limit_cleanup',
    '7 * * * *',
    'select public.svc_rate_limit_cleanup();'
  );
exception when others then
  raise warning 'auth_cron: ไม่สามารถตั้งงาน plk_rate_limit_cleanup ได้ (%) — ตรวจสอบว่า extension pg_cron เปิดใช้งานแล้ว', sqlerrm;
end;
$setup$;

commit;
