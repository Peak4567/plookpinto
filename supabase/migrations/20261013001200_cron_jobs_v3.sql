-- ============================================================================
-- Migration: cron_jobs_v3 (V3, M12)
-- Package: BE-1 (Foundation V3)
-- วันที่: 2026-10-13
-- ทำซ้ำได้ (idempotent: unschedule ก่อน schedule ใหม่เสมอ)
--
-- งาน pg_cron ของ V3 (DESIGN-V3 D.1) — pg_cron ทำงานเป็น UTC แต่ทุกฟังก์ชัน
-- แปลงเวลาเป็น Asia/Bangkok ภายในเอง จึงไม่ต้องคำนวณเขตเวลาในตาราง schedule
--
--   - plk_close_pickup_day   ทุก 5 นาที   svc_close_pickup_day()        (ปิดวันรับของ)
--   - plk_pickup_reminders   ทุก 5 นาที   svc_enqueue_pickup_reminders() (เตือนรับของ)
--   - plk_push_dispatch      ทุกนาที       ยิง Edge Function push-dispatch ผ่าน pg_net
--   - plk_cleanup_v3         03:37 ทุกวัน  svc_outbox_cleanup()         (ล้างคิวแจ้งเตือน)
--
-- หมายเหตุ: คำสั่งของ cron เก็บเป็น text ใน cron.job และถูก resolve ตอนรันจริง
-- ดังนั้นฟังก์ชันที่อ้างถึงจะถูกสร้างใน migration ก่อนหน้า (M7/M9/M5) ตามลำดับ
-- ถ้า pg_cron / pg_net / vault ยังไม่เปิด จะเตือนและข้าม ไม่ทำให้ migration ล้ม
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- plk_close_pickup_day
-- ----------------------------------------------------------------------------

do $setup$
begin
  if exists (select 1 from cron.job where jobname = 'plk_close_pickup_day') then
    perform cron.unschedule('plk_close_pickup_day');
  end if;

  perform cron.schedule(
    'plk_close_pickup_day',
    '*/5 * * * *',
    'select public.svc_close_pickup_day();'
  );
exception when others then
  raise warning 'cron_jobs_v3: ไม่สามารถตั้งงาน plk_close_pickup_day ได้ (%) — ตรวจสอบว่า extension pg_cron เปิดใช้งานแล้ว', sqlerrm;
end;
$setup$;

-- ----------------------------------------------------------------------------
-- plk_pickup_reminders
-- ----------------------------------------------------------------------------

do $setup$
begin
  if exists (select 1 from cron.job where jobname = 'plk_pickup_reminders') then
    perform cron.unschedule('plk_pickup_reminders');
  end if;

  perform cron.schedule(
    'plk_pickup_reminders',
    '*/5 * * * *',
    'select public.svc_enqueue_pickup_reminders();'
  );
exception when others then
  raise warning 'cron_jobs_v3: ไม่สามารถตั้งงาน plk_pickup_reminders ได้ (%) — ตรวจสอบว่า extension pg_cron เปิดใช้งานแล้ว', sqlerrm;
end;
$setup$;

-- ----------------------------------------------------------------------------
-- plk_push_dispatch — ยิง Edge Function push-dispatch ผ่าน pg_net โดยอ่าน
-- URL โปรเจกต์และ cron secret จาก Vault (ข้ามรอบถ้ายังไม่ได้ตั้งค่า)
-- ----------------------------------------------------------------------------

do $setup$
begin
  if exists (select 1 from cron.job where jobname = 'plk_push_dispatch') then
    perform cron.unschedule('plk_push_dispatch');
  end if;

  perform cron.schedule(
    'plk_push_dispatch',
    '* * * * *',
    $cmd$
    do $job$
    declare
      v_url text;
      v_secret text;
    begin
      select decrypted_secret into v_url from vault.decrypted_secrets where name = 'plk.project_url';
      select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'plk.cron.secret';

      if v_url is null or v_secret is null then
        raise notice 'plk_push_dispatch: ข้ามรอบนี้ เพราะยังไม่ได้ตั้งค่า plk.project_url หรือ plk.cron.secret ใน Vault';
        return;
      end if;

      perform net.http_post(
        url := v_url || '/functions/v1/push-dispatch',
        headers := jsonb_build_object('x-cron-secret', v_secret, 'Content-Type', 'application/json'),
        body := '{}'::jsonb
      );
    end;
    $job$;
    $cmd$
  );
exception when others then
  raise warning 'cron_jobs_v3: ไม่สามารถตั้งงาน plk_push_dispatch ได้ (%) — ตรวจสอบว่า extension pg_cron/pg_net เปิดใช้งานแล้ว', sqlerrm;
end;
$setup$;

-- ----------------------------------------------------------------------------
-- plk_cleanup_v3 — ล้างคิวแจ้งเตือน/โทเคนหมดอายุ (svc_outbox_cleanup)
-- ----------------------------------------------------------------------------

do $setup$
begin
  if exists (select 1 from cron.job where jobname = 'plk_cleanup_v3') then
    perform cron.unschedule('plk_cleanup_v3');
  end if;

  perform cron.schedule(
    'plk_cleanup_v3',
    '37 3 * * *',
    'select public.svc_outbox_cleanup();'
  );
exception when others then
  raise warning 'cron_jobs_v3: ไม่สามารถตั้งงาน plk_cleanup_v3 ได้ (%) — ตรวจสอบว่า extension pg_cron เปิดใช้งานแล้ว', sqlerrm;
end;
$setup$;

commit;
