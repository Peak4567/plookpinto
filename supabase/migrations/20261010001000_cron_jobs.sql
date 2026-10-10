-- ============================================================================
-- Migration: cron_jobs
-- Phase: E
-- Owner: BE-1
-- วันที่: 2026-10-10
--
-- ตั้งงาน pg_cron ตาม DESIGN-V2.md E.10:
--   - plk_expire_orders   ทุก 5 นาที   ยกเลิกออเดอร์/payment ที่หมดเวลา
--   - plk_poll_shipments  ทุก 2 ชั่วโมง เรียก Edge Function shipment-poll
--   - plk_cleanup_auth    03:17 ทุกวัน  ล้าง challenge/2FA session/rate limit ที่หมดอายุ
--   - plk_cleanup_ai      03:27 ทุกวัน  ล้างห้องแชต AI ที่ไม่ได้ใช้นาน
--
-- job เหล่านี้อ้างถึงฟังก์ชัน/ตารางของ BE-2/BE-3/BE-4 บางส่วน (เช่น
-- svc_expire_stale_orders, ai_chat_sessions) ซึ่งจะถูกสร้างใน migration
-- ลำดับถัดไป — ไม่เป็นปัญหาเพราะ "คำสั่ง" ของ cron job ถูกเก็บเป็น text
-- เฉย ๆ ใน cron.job และจะถูก resolve ตอน "รันจริง" เท่านั้น (ไม่ใช่ตอน
-- schedule) ตราบใดที่ migration ทั้งหมดถูกรันครบก่อนเปิดใช้งานจริง
--
-- Migration นี้ปลอดภัยที่จะรันซ้ำได้หลายครั้ง (idempotent: unschedule ก่อน
-- schedule ใหม่เสมอ) และจะไม่ทำให้ migration อื่นล้มถ้า pg_cron/pg_net ยังไม่
-- ถูกเปิดใช้งาน (ครอบด้วย exception handler พร้อม warning)
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- plk_expire_orders
-- ----------------------------------------------------------------------------

do $setup$
begin
  if exists (select 1 from cron.job where jobname = 'plk_expire_orders') then
    perform cron.unschedule('plk_expire_orders');
  end if;

  perform cron.schedule(
    'plk_expire_orders',
    '*/5 * * * *',
    'select public.svc_expire_stale_orders();'
  );
exception when others then
  raise warning 'cron_jobs: ไม่สามารถตั้งงาน plk_expire_orders ได้ (%) — ตรวจสอบว่า extension pg_cron เปิดใช้งานแล้ว', sqlerrm;
end;
$setup$;

-- ----------------------------------------------------------------------------
-- plk_poll_shipments — ยิง Edge Function shipment-poll ผ่าน pg_net โดยอ่าน
-- URL โปรเจกต์และ cron secret จาก Vault (ข้ามรอบถ้ายังไม่ได้ตั้งค่า)
-- ----------------------------------------------------------------------------

do $setup$
begin
  if exists (select 1 from cron.job where jobname = 'plk_poll_shipments') then
    perform cron.unschedule('plk_poll_shipments');
  end if;

  perform cron.schedule(
    'plk_poll_shipments',
    '0 */2 * * *',
    $cmd$
    do $job$
    declare
      v_url text;
      v_secret text;
    begin
      select decrypted_secret into v_url from vault.decrypted_secrets where name = 'plk.project_url';
      select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'plk.cron.secret';

      if v_url is null or v_secret is null then
        raise notice 'plk_poll_shipments: ข้ามรอบนี้ เพราะยังไม่ได้ตั้งค่า plk.project_url หรือ plk.cron.secret ใน Vault';
        return;
      end if;

      perform net.http_post(
        url := v_url || '/functions/v1/shipment-poll',
        headers := jsonb_build_object('x-cron-secret', v_secret, 'Content-Type', 'application/json'),
        body := '{}'::jsonb
      );
    end;
    $job$;
    $cmd$
  );
exception when others then
  raise warning 'cron_jobs: ไม่สามารถตั้งงาน plk_poll_shipments ได้ (%) — ตรวจสอบว่า extension pg_cron/pg_net เปิดใช้งานแล้ว', sqlerrm;
end;
$setup$;

-- ----------------------------------------------------------------------------
-- plk_cleanup_auth — ล้าง challenge หมดอายุ, 2FA session ที่ session หายไป
-- แล้ว, rate_limits เก่า
-- ----------------------------------------------------------------------------

do $setup$
begin
  if exists (select 1 from cron.job where jobname = 'plk_cleanup_auth') then
    perform cron.unschedule('plk_cleanup_auth');
  end if;

  perform cron.schedule(
    'plk_cleanup_auth',
    '17 3 * * *',
    $cmd$
    delete from private.auth_challenges where created_at < now() - interval '1 day';
    delete from private.auth_sessions_2fa s where not exists (
      select 1 from auth.sessions a where a.id = s.session_id
    );
    delete from private.rate_limits where window_start < now() - interval '2 days';
    $cmd$
  );
exception when others then
  raise warning 'cron_jobs: ไม่สามารถตั้งงาน plk_cleanup_auth ได้ (%) — ตรวจสอบว่า extension pg_cron เปิดใช้งานแล้ว', sqlerrm;
end;
$setup$;

-- ----------------------------------------------------------------------------
-- plk_cleanup_ai — ล้างห้องแชต AI ที่ไม่มีการใช้งานนาน (เจ้าของตาราง: BE-4)
-- ----------------------------------------------------------------------------

do $setup$
begin
  if exists (select 1 from cron.job where jobname = 'plk_cleanup_ai') then
    perform cron.unschedule('plk_cleanup_ai');
  end if;

  perform cron.schedule(
    'plk_cleanup_ai',
    '27 3 * * *',
    $cmd$
    delete from public.ai_chat_sessions where last_message_at < now() - interval '90 days';
    $cmd$
  );
exception when others then
  raise warning 'cron_jobs: ไม่สามารถตั้งงาน plk_cleanup_ai ได้ (%) — ตรวจสอบว่า extension pg_cron เปิดใช้งานแล้ว และตาราง public.ai_chat_sessions ถูกสร้างแล้ว (migration #8)', sqlerrm;
end;
$setup$;

commit;
