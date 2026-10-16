-- ============================================================================
-- Migration: app_version_policy (ported from plookpinto/20261005000000_app_version_policy.sql)
-- วันที่: 2026-10-16
--
-- วัตถุประสงค์: ควบคุมการแจ้งอัปเดตแอปแบบ "อัปเดตผ่านสโตร์เท่านั้น" (store-only update gate)
-- เพิ่มคอลัมน์ใน public.system_settings (แถวเดียว id = 1) ให้แอปเช็คได้ว่าเวอร์ชันที่ติดตั้งอยู่
-- เก่าเกินไปหรือไม่ โดยไม่แตะตารางอื่น:
--
--   latest_version         เวอร์ชันล่าสุดที่แนะนำให้อัปเดต (soft prompt)            semver x.y.z
--   min_supported_version  เวอร์ชันต่ำสุดที่ยังใช้งานได้ ต่ำกว่านี้บล็อก (force)  semver x.y.z
--   android_store_url      ลิงก์ Play Store (ถ้าเป็น NULL แอปใช้ค่า default ในโค้ด)  https://...
--   update_message         ข้อความภาษาไทยในหน้าแจ้งอัปเดต
--
-- ค่าเริ่มต้นเป็น NULL ทั้งหมด = แอปไม่แจ้ง/ไม่บล็อกใคร จึงรันได้ทันทีโดยไม่กระทบผู้ใช้จริง
--
-- ไม่พึ่งพาออบเจกต์ของแพ็กเกจ V2 (ไม่มี schema app / ฟังก์ชัน app.*)
-- Idempotent: รันซ้ำได้
--
-- หมายเหตุ: ไม่แก้ RLS/grant ของ system_settings (แอปอ่านด้วย anon key อยู่แล้ว)
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 0) ตารางต้องมีแถว id = 1 (escrow migration เพิ่มให้แล้ว แต่กันพลาดไว้)
-- ---------------------------------------------------------------------------
INSERT INTO public.system_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 1) คอลัมน์ใหม่
-- ---------------------------------------------------------------------------
ALTER TABLE public.system_settings
  ADD COLUMN IF NOT EXISTS latest_version text,
  ADD COLUMN IF NOT EXISTS min_supported_version text,
  ADD COLUMN IF NOT EXISTS android_store_url text,
  ADD COLUMN IF NOT EXISTS update_message text;

COMMENT ON COLUMN public.system_settings.latest_version IS 'เวอร์ชันล่าสุดที่แนะนำให้อัปเดต (semver x.y.z) NULL = ไม่แจ้ง';
COMMENT ON COLUMN public.system_settings.min_supported_version IS 'เวอร์ชันต่ำสุดที่ยังใช้งานได้ (semver x.y.z) ต่ำกว่านี้บล็อกการใช้งาน NULL = ไม่บล็อก';
COMMENT ON COLUMN public.system_settings.android_store_url IS 'ลิงก์ Google Play สำหรับปุ่มอัปเดต (https) NULL = ใช้ค่า default ในแอป';
COMMENT ON COLUMN public.system_settings.update_message IS 'ข้อความภาษาไทยที่แสดงในหน้าแจ้งอัปเดต';

-- ---------------------------------------------------------------------------
-- 2) ฟังก์ชันแปลง semver -> ตัวเลขเพื่อเปรียบเทียบ (ใช้ใน CHECK)
--    major*1e6 + minor*1e3 + patch ; รูปแบบผิดคืน NULL
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._app_version_num(p_version text)
RETURNS bigint
LANGUAGE sql
IMMUTABLE
AS $fn$
  SELECT CASE
    WHEN p_version ~ '^\d+\.\d+\.\d+$' THEN
      split_part(p_version, '.', 1)::bigint * 1000000
      + split_part(p_version, '.', 2)::bigint * 1000
      + split_part(p_version, '.', 3)::bigint
    ELSE NULL
  END
$fn$;

-- ---------------------------------------------------------------------------
-- 3) CHECK constraints (drop แล้ว add ใหม่ -> รันซ้ำได้)
-- ---------------------------------------------------------------------------
ALTER TABLE public.system_settings
  DROP CONSTRAINT IF EXISTS system_settings_latest_version_semver_chk;
ALTER TABLE public.system_settings
  ADD CONSTRAINT system_settings_latest_version_semver_chk
  CHECK (latest_version IS NULL OR latest_version ~ '^\d+\.\d+\.\d+$');

ALTER TABLE public.system_settings
  DROP CONSTRAINT IF EXISTS system_settings_min_supported_version_semver_chk;
ALTER TABLE public.system_settings
  ADD CONSTRAINT system_settings_min_supported_version_semver_chk
  CHECK (min_supported_version IS NULL OR min_supported_version ~ '^\d+\.\d+\.\d+$');

-- min_supported ต้องไม่สูงกว่า latest (ไม่งั้นแอปจะบล็อกทั้งที่ยังไม่มีเวอร์ชันใหม่)
ALTER TABLE public.system_settings
  DROP CONSTRAINT IF EXISTS system_settings_version_order_chk;
ALTER TABLE public.system_settings
  ADD CONSTRAINT system_settings_version_order_chk
  CHECK (latest_version IS NULL OR min_supported_version IS NULL
         OR public._app_version_num(min_supported_version) <= public._app_version_num(latest_version));

-- URL ร้านค้าต้องเป็น https เท่านั้น
ALTER TABLE public.system_settings
  DROP CONSTRAINT IF EXISTS system_settings_android_store_url_chk;
ALTER TABLE public.system_settings
  ADD CONSTRAINT system_settings_android_store_url_chk
  CHECK (android_store_url IS NULL OR android_store_url ~ '^https://[^[:space:]]+$');

-- ---------------------------------------------------------------------------
-- 4) ตัวอย่าง (คอมเมนต์ไว้ ไม่รันอัตโนมัติ) รันเองหลังปล่อยแอปขึ้นสโตร์แล้วเท่านั้น
-- ---------------------------------------------------------------------------
-- UPDATE public.system_settings
--   SET latest_version = '1.0.0', min_supported_version = '1.0.0'
--   WHERE id = 1;

-- ---------------------------------------------------------------------------
-- Rollback (ไม่รันอัตโนมัติ)
-- ---------------------------------------------------------------------------
-- ALTER TABLE public.system_settings DROP CONSTRAINT IF EXISTS system_settings_android_store_url_chk;
-- ALTER TABLE public.system_settings DROP CONSTRAINT IF EXISTS system_settings_version_order_chk;
-- ALTER TABLE public.system_settings DROP CONSTRAINT IF EXISTS system_settings_latest_version_semver_chk;
-- ALTER TABLE public.system_settings DROP CONSTRAINT IF EXISTS system_settings_min_supported_version_semver_chk;
-- ALTER TABLE public.system_settings DROP COLUMN IF EXISTS latest_version, DROP COLUMN IF EXISTS min_supported_version,
--   DROP COLUMN IF EXISTS android_store_url, DROP COLUMN IF EXISTS update_message;
-- DROP FUNCTION IF EXISTS public._app_version_num(text);
