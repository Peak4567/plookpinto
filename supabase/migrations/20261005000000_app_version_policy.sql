-- ============================================================================
-- Migration: app_version_policy
-- วันที่: 2026-10-05
--
-- วัตถุประสงค์
-- ------------
-- เพิ่มคอลัมน์สำหรับควบคุมเวอร์ชันแอป PlookPinto เข้าไปในตาราง
-- public.system_settings (ตารางเดิมมีแถวเดียว id = 1) เพื่อให้แอป
-- (plookpinto-frontend) สามารถเช็คว่าเวอร์ชันที่ติดตั้งอยู่บนมือถือผู้ใช้
-- เก่าเกินไปหรือไม่ โดยไม่ต้องแก้สคีมาตารางอื่น:
--
--   - latest_version         เวอร์ชันล่าสุดที่แนะนำให้อัปเดต (soft prompt)
--   - min_supported_version  เวอร์ชันต่ำสุดที่ยังใช้งานได้ ต่ำกว่านี้บล็อก
--                            การใช้งาน (force update)
--   - android_store_url      ลิงก์ Play Store ทางเลือก (ถ้าไม่ตั้งค่า แอปจะ
--                            ใช้ค่า default
--                            https://play.google.com/store/apps/details?id=com.peak.plookpinto)
--   - update_message         ข้อความภาษาไทยที่จะโชว์ในหน้าแจ้งอัปเดต
--
-- ถ้าคอลัมน์เหล่านี้เป็น NULL (ค่าเริ่มต้นหลัง migration) แอปจะ "ไม่ทำอะไร"
-- เลย คือไม่มีการแจ้งอัปเดต/บล็อกใด ๆ เกิดขึ้นกับผู้ใช้ปัจจุบัน
-- ปลอดภัยที่จะรัน migration นี้ได้ทันทีโดยไม่กระทบผู้ใช้จริง
--
-- Migration นี้ปลอดภัยที่จะรันซ้ำได้หลายครั้ง (idempotent)
--
-- หมายเหตุด้านความปลอดภัย (ไม่ได้แก้ในไฟล์นี้)
-- --------------------------------------------
-- แอปอ่านตาราง system_settings ด้วย anon key (select '*') ซึ่งใช้งานได้อยู่แล้ว
-- ในปัจจุบัน ไฟล์นี้ไม่แก้ RLS/policy ใด ๆ — งานด้าน RLS/สิทธิ์การเขียนตาราง
-- นี้เป็นงานด้านความปลอดภัยแยกต่างหาก (ดู SETUP-BACKEND.md หัวข้อ
-- "งานหลังบ้านที่ค้าง" ข้อ MEDIUM: system_settings เขียนได้โดย anon)
-- ============================================================================

begin;

alter table public.system_settings
  add column if not exists latest_version text,
  add column if not exists min_supported_version text,
  add column if not exists android_store_url text,
  add column if not exists update_message text;

-- CHECK constraints: ต้องเป็น NULL หรือตรงรูปแบบ semver "x.y.z" เท่านั้น
-- (ลบทิ้งก่อนแล้วเพิ่มใหม่ เพื่อให้รันซ้ำได้โดยไม่ error)
alter table public.system_settings
  drop constraint if exists system_settings_latest_version_semver_chk;

alter table public.system_settings
  add constraint system_settings_latest_version_semver_chk
  check (latest_version is null or latest_version ~ '^\d+\.\d+\.\d+$');

alter table public.system_settings
  drop constraint if exists system_settings_min_supported_version_semver_chk;

alter table public.system_settings
  add constraint system_settings_min_supported_version_semver_chk
  check (min_supported_version is null or min_supported_version ~ '^\d+\.\d+\.\d+$');

commit;

-- ----------------------------------------------------------------------------
-- ตัวอย่างการตั้งค่า (คอมเมนต์ไว้ ไม่ได้รันอัตโนมัติ)
-- รันเองหลังจากที่ปล่อยเวอร์ชันแอปที่มี expo-updates + ระบบเช็คเวอร์ชันขึ้น
-- สโตร์เรียบร้อยแล้วเท่านั้น (ดู SETUP-BACKEND.md หัวข้อ "คู่มือออกเวอร์ชัน")
-- ----------------------------------------------------------------------------
-- update public.system_settings
--   set latest_version = '1.0.0',
--       min_supported_version = '1.0.0'
--   where id = 1;

-- ----------------------------------------------------------------------------
-- Rollback (กรณีต้องการย้อนกลับ ไม่ได้รันอัตโนมัติ)
-- ----------------------------------------------------------------------------
-- begin;
-- alter table public.system_settings drop constraint if exists system_settings_latest_version_semver_chk;
-- alter table public.system_settings drop constraint if exists system_settings_min_supported_version_semver_chk;
-- alter table public.system_settings drop column if exists latest_version;
-- alter table public.system_settings drop column if exists min_supported_version;
-- alter table public.system_settings drop column if exists android_store_url;
-- alter table public.system_settings drop column if exists update_message;
-- commit;
