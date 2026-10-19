-- ============================================================================
-- Migration: 20261018001400_cron_v3.sql  (BE-13 · pg_cron ของ V3)
-- วันที่: 2026-10-18
-- เอกสาร: docs/PORT-V3-PLAN.md §3.10, §5 (BE-13)
-- รูปแบบเดียวกับ 20261017000600_auth_cron.sql
--
-- งานที่ตั้ง (ชื่อไม่ชนกับ plookpinto-* ของ escrow และ plk_cleanup_auth / plk_rate_limit_cleanup):
--   - plk_close_pickup_day   */5 * * * *   -> public.svc_close_pickup_day()        (BE-2)
--   - plk_pickup_reminders   */5 * * * *   -> public.svc_enqueue_pickup_reminders() (BE-7)
--   - plk_push_dispatch      * * * * *     -> public.svc_invoke_push_dispatch()   (pg_net -> Edge push-dispatch)
--   - plk_cleanup_v3         37 3 * * *    -> public.svc_outbox_cleanup()          (BE-7)
--   หมายเหตุ: ไม่มี svc_* สำหรับล้าง inbox / คูปองหมดอายุ / ai_chat_sessions ใน migration ที่มีอยู่ จึงไม่ตั้งงานให้
--
-- เวลา: pg_cron ทำงานตามเวลา UTC (ฟังก์ชันภายในใช้ Asia/Bangkok เอง)
--
-- ความปลอดภัย/ความทนทาน:
--   - ถ้าไม่มี pg_cron => raise notice แล้วข้าม ไม่ทำให้ migration ล้ม
--   - unschedule ก่อน schedule ทุกครั้ง (idempotent) และครอบ exception ทีละงาน
--   - svc_invoke_push_dispatch: ถ้าไม่มี pg_net / Vault secret (plk.project_url, plk.cron.secret) => คืน skipped ไม่ error
--   - ไม่เก็บ secret ในตาราง/migration: อ่านจาก Vault ตอนรันเท่านั้น; ห้ามส่งค่า secret ไปที่ log
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1) svc_invoke_push_dispatch() — เรียก Edge push-dispatch ผ่าน pg_net (service-only)
--    Vault: plk.project_url (เช่น https://<ref>.supabase.co), plk.cron.secret (ตรงกับ Edge secret CRON_SECRET)
-- ----------------------------------------------------------------------------
create or replace function public.svc_invoke_push_dispatch()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_secret text;
  v_request_id bigint;
begin
  if to_regnamespace('net') is null
     or to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is null then
    return jsonb_build_object('skipped', 'PG_NET_MISSING');
  end if;

  if to_regclass('vault.decrypted_secrets') is null then
    return jsonb_build_object('skipped', 'VAULT_MISSING');
  end if;

  select ds.decrypted_secret into v_url
    from vault.decrypted_secrets ds
   where ds.name = 'plk.project_url';
  if v_url is null or btrim(v_url) = '' then
    return jsonb_build_object('skipped', 'PROJECT_URL_MISSING');
  end if;

  select ds.decrypted_secret into v_secret
    from vault.decrypted_secrets ds
   where ds.name = 'plk.cron.secret';
  if v_secret is null or btrim(v_secret) = '' then
    return jsonb_build_object('skipped', 'CRON_SECRET_MISSING');
  end if;

  v_request_id := net.http_post(
    rtrim(btrim(v_url), '/') || '/functions/v1/push-dispatch',
    '{}'::jsonb,
    '{}'::jsonb,
    jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', v_secret),
    10000
  );

  return jsonb_build_object('request_id', v_request_id);
end;
$$;

comment on function public.svc_invoke_push_dispatch() is
  'service (pg_cron ทุกนาที): เรียก Edge push-dispatch ด้วย x-cron-secret จาก Vault; ข้ามเมื่อยังไม่มี pg_net/Vault/secret (service_role only)';

revoke all on function public.svc_invoke_push_dispatch() from public, anon, authenticated;
grant execute on function public.svc_invoke_push_dispatch() to service_role;

-- ----------------------------------------------------------------------------
-- 2) ตั้งงาน pg_cron (guard: ไม่มี pg_cron => notice แล้วข้าม)
-- ----------------------------------------------------------------------------

do $setup$
begin
  if to_regnamespace('cron') is null or to_regclass('cron.job') is null then
    raise notice 'cron_v3: ข้ามการตั้งงาน plk_close_pickup_day เพราะยังไม่มี pg_cron';
    return;
  end if;
  if exists (select 1 from cron.job where jobname = 'plk_close_pickup_day') then
    perform cron.unschedule('plk_close_pickup_day');
  end if;
  perform cron.schedule('plk_close_pickup_day', '*/5 * * * *', 'select public.svc_close_pickup_day();');
exception when others then
  raise warning 'cron_v3: ไม่สามารถตั้งงาน plk_close_pickup_day ได้ (%) — ตรวจสอบว่า extension pg_cron เปิดใช้งานแล้ว', sqlerrm;
end;
$setup$;

do $setup$
begin
  if to_regnamespace('cron') is null or to_regclass('cron.job') is null then
    raise notice 'cron_v3: ข้ามการตั้งงาน plk_pickup_reminders เพราะยังไม่มี pg_cron';
    return;
  end if;
  if exists (select 1 from cron.job where jobname = 'plk_pickup_reminders') then
    perform cron.unschedule('plk_pickup_reminders');
  end if;
  perform cron.schedule('plk_pickup_reminders', '*/5 * * * *', 'select public.svc_enqueue_pickup_reminders();');
exception when others then
  raise warning 'cron_v3: ไม่สามารถตั้งงาน plk_pickup_reminders ได้ (%) — ตรวจสอบว่า extension pg_cron เปิดใช้งานแล้ว', sqlerrm;
end;
$setup$;

do $setup$
begin
  if to_regnamespace('cron') is null or to_regclass('cron.job') is null then
    raise notice 'cron_v3: ข้ามการตั้งงาน plk_push_dispatch เพราะยังไม่มี pg_cron';
    return;
  end if;
  if exists (select 1 from cron.job where jobname = 'plk_push_dispatch') then
    perform cron.unschedule('plk_push_dispatch');
  end if;
  perform cron.schedule('plk_push_dispatch', '* * * * *', 'select public.svc_invoke_push_dispatch();');
exception when others then
  raise warning 'cron_v3: ไม่สามารถตั้งงาน plk_push_dispatch ได้ (%) — ตรวจสอบว่า extension pg_cron เปิดใช้งานแล้ว', sqlerrm;
end;
$setup$;

do $setup$
begin
  if to_regnamespace('cron') is null or to_regclass('cron.job') is null then
    raise notice 'cron_v3: ข้ามการตั้งงาน plk_cleanup_v3 เพราะยังไม่มี pg_cron';
    return;
  end if;
  if exists (select 1 from cron.job where jobname = 'plk_cleanup_v3') then
    perform cron.unschedule('plk_cleanup_v3');
  end if;
  perform cron.schedule('plk_cleanup_v3', '37 3 * * *', 'select public.svc_outbox_cleanup();');
exception when others then
  raise warning 'cron_v3: ไม่สามารถตั้งงาน plk_cleanup_v3 ได้ (%) — ตรวจสอบว่า extension pg_cron เปิดใช้งานแล้ว', sqlerrm;
end;
$setup$;

commit;
