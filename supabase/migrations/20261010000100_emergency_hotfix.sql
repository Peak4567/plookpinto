-- ============================================================================
-- Migration: emergency_hotfix
-- Phase: E (ต้องรันทันที ก่อน migration อื่น ๆ ทั้งหมดของ V2)
-- Owner: BE-1
-- วันที่: 2026-10-10
--
-- วัตถุประสงค์
-- ------------
-- ปิดช่องโหว่ความปลอดภัยเร่งด่วน 2 ข้อ ที่พบในระบบเดิม (ดู DESIGN-V2.md ส่วน G.1):
--   1) ตาราง public.users ยอมให้ anon/authenticated SELECT คอลัมน์
--      password_hash ได้ (รหัสผ่านแบบ hash หลุดผ่าน PostgREST)
--   2) ฟังก์ชัน public.forgot_password_reset และ public.adjust_wallet_balance
--      (ไม่ว่าจะมี signature ใด ๆ) ยัง EXECUTE ได้จาก anon/authenticated ทำให้
--      ใครก็ตั้งรหัสผ่านใหม่ให้ผู้ใช้คนอื่น หรือเติมเงินกระเป๋าตัวเองปลอมได้
--
-- ผลกระทบต่อแอปเดิม (ตั้งใจ / INTENDED):
--   - หน้า "ลืมรหัสผ่าน" (forgot-password) ของแอปเดิมจะใช้งานไม่ได้อีกต่อไป
--   - ฟังก์ชันเติมเงินปลอม (ถ้ามีการเรียกใช้จากฝั่ง client) จะใช้งานไม่ได้
--   - ฟีเจอร์อื่น ๆ ของแอปเดิมที่ไม่ได้ใช้สองฟังก์ชันนี้และไม่ได้ SELECT
--     password_hash จะยังทำงานได้ตามปกติ
--
-- Migration นี้ปลอดภัยที่จะรันซ้ำได้หลายครั้ง (idempotent)
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1) ซ่อน password_hash จาก anon และ authenticated
--    - revoke เฉพาะสิทธิ์ SELECT ระดับตาราง (ไม่แตะ INSERT/UPDATE/DELETE เดิม
--      เพื่อไม่ให้ฟีเจอร์อื่นของแอปเดิมพัง)
--    - grant SELECT กลับเฉพาะคอลัมน์ที่ไม่ใช่ password_hash
-- ----------------------------------------------------------------------------

revoke select on table public.users from anon, authenticated;

grant select (
  id,
  username,
  created_at,
  level,
  first_name,
  last_name,
  address,
  email,
  phone,
  avatar_url,
  sub_district,
  district,
  province,
  house_number,
  village,
  soi,
  road,
  postal_code,
  wallet_balance
) on table public.users to anon, authenticated;

comment on column public.users.password_hash is
  'รหัสผ่านแบบ hash ของระบบเดิม (ก่อน V2) — ห้าม SELECT จาก anon/authenticated เด็ดขาด (ปิดช่องโหว่โดย emergency_hotfix); จะถูกยกเลิกใช้งาน (เลิกบังคับ NOT NULL) ใน foundation migration และลบทิ้งใน contract phase';

-- ----------------------------------------------------------------------------
-- 2) revoke execute บนฟังก์ชันเสี่ยง ไม่ว่าจะมี signature ใด ๆ
--    (ไม่รู้ signature ที่แน่นอนในโปรเจกต์จริง จึงไล่หาจาก pg_proc แทนการเขียน
--    "revoke execute on function public.foo(...)" ตรง ๆ ซึ่งอาจพังถ้า
--    signature ไม่ตรง)
-- ----------------------------------------------------------------------------

do $$
declare
  r record;
begin
  for r in
    select p.oid,
           n.nspname as schema_name,
           p.proname as func_name,
           pg_get_function_identity_arguments(p.oid) as args
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('forgot_password_reset', 'adjust_wallet_balance')
  loop
    execute format(
      'revoke execute on function %I.%I(%s) from public, anon, authenticated',
      r.schema_name, r.func_name, r.args
    );
    raise notice 'revoked execute on %.%(%)', r.schema_name, r.func_name, r.args;
  end loop;

  if not found then
    raise notice 'emergency_hotfix: ไม่พบฟังก์ชัน forgot_password_reset / adjust_wallet_balance ในฐานข้อมูลนี้ (ข้ามขั้นตอนนี้ได้ ถ้ายังไม่เคยสร้างฟังก์ชันเหล่านี้)';
  end if;
end;
$$;

commit;
