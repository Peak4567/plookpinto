-- ============================================================================
-- Manual script: contract_phase
-- Phase: X (manual — ไม่อยู่ใน supabase/migrations/ โดยตั้งใจ, ห้ามรันอัตโนมัติ)
-- Owner: BE-1
-- วันที่ที่ตั้งใจให้รัน: อย่างน้อย 1 รีลีสหลัง cutover (migration #9) สำเร็จ
-- และตรวจสอบแล้วว่าไม่มีแอปเวอร์ชันเก่าเหลืออยู่ในระบบ (ดู SETUP-BACKEND.md /
-- README-DB-TH.md)
--
-- *** ก่อนรันไฟล์นี้ ***
-- 1. ยืนยันว่า migration #1-#10 รันครบและ cutover (#9) สำเร็จมาแล้วอย่างน้อย
--    1 รีลีส โดยไม่มีปัญหา
-- 2. ยืนยันว่าไม่มีผู้ใช้แอปเวอร์ชันเก่าที่ยังพึ่งพา password_hash /
--    legacy URL columns / legacy RPC เหล่านี้อยู่อีกแล้ว
-- 3. สำรองข้อมูล (pg_dump) ก่อนรันเสมอ เพราะเป็นการ DROP ที่ย้อนกลับไม่ได้
-- 4. รันทีละคำสั่งผ่าน SQL Editor ด้วยมือ ไม่ใช่ผ่าน `supabase db push`
--
-- รายการที่ทำในไฟล์นี้:
--   a) ลบคอลัมน์ public.users.password_hash (เลิกใช้ตั้งแต่ Phase E)
--   b) ลบคอลัมน์ URL เอกสารเก่าของร้านค้า (ย้ายไป shop_documents/private-docs
--      แล้วตั้งแต่ Phase E/C): id_card_url, selfie_url, farmer_registration_url
--   c) ลบ RPC เดิมที่ไม่ใช้แล้ว: login_user, register_user, create_order,
--      create_ticket, forgot_password_reset, adjust_wallet_balance
--   d) ลบคอลัมน์ system_settings.max_upload_size (เลิกใช้ ใช้ image_max_kb แทน)
--   e) รายการไฟล์ใน storage bucket "uploads" ที่เป็นสำเนาเอกสารยืนยันตัวตน
--      ร้านค้า (ย้ายไป private-docs แล้ว) ให้ผู้ดูแลระบบลบด้วยมือผ่าน
--      Dashboard หรือ Storage API (ไม่ลบอัตโนมัติในไฟล์นี้ เพื่อความปลอดภัย)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- a) users.password_hash
-- ----------------------------------------------------------------------------

alter table public.users drop column if exists password_hash;

-- ----------------------------------------------------------------------------
-- b) shops: คอลัมน์ URL เอกสารเก่า (ต้องมั่นใจว่า admin-migrate {action:"documents"}
--    ย้ายไฟล์ทั้งหมดไป shop_documents.storage_path เรียบร้อยแล้วก่อนรันบรรทัดนี้)
-- ----------------------------------------------------------------------------

alter table public.shops drop column if exists id_card_url;
alter table public.shops drop column if exists selfie_url;
alter table public.shops drop column if exists farmer_registration_url;

-- ----------------------------------------------------------------------------
-- c) ลบ RPC เดิมที่ถูกแทนที่แล้ว (signature-agnostic เหมือน emergency_hotfix)
-- ----------------------------------------------------------------------------

do $$
declare
  r record;
begin
  for r in
    select p.oid, n.nspname as schema_name, p.proname as func_name, pg_get_function_identity_arguments(p.oid) as args
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in (
        'login_user', 'register_user', 'create_order', 'create_ticket',
        'forgot_password_reset', 'adjust_wallet_balance'
      )
  loop
    execute format('drop function if exists %I.%I(%s)', r.schema_name, r.func_name, r.args);
    raise notice 'contract_phase: dropped function %.%(%)', r.schema_name, r.func_name, r.args;
  end loop;
end;
$$;

-- ----------------------------------------------------------------------------
-- d) system_settings.max_upload_size
-- ----------------------------------------------------------------------------

alter table public.system_settings drop column if exists max_upload_size;

-- ----------------------------------------------------------------------------
-- e) รายการไฟล์ใน uploads ที่ควรลบด้วยมือ (แสดงผลเฉย ๆ ไม่ลบอัตโนมัติ)
--    เงื่อนไข: เป็น URL ที่เคยอยู่ใน shop_documents.legacy_public_url และมี
--    storage_path (ของ private-docs) ตั้งไว้แล้ว แปลว่าย้ายเรียบร้อยแล้ว
-- ----------------------------------------------------------------------------

select
  sd.shop_id,
  sd.doc_type,
  sd.legacy_public_url,
  sd.storage_path
from public.shop_documents sd
where sd.legacy_public_url is not null
  and sd.storage_path is not null
order by sd.shop_id;

-- นำ path จากคอลัมน์ legacy_public_url ข้างบนไปลบออกจาก bucket "uploads" ด้วยมือ
-- ผ่าน Supabase Dashboard > Storage หรือ supabase-js storage.remove([...])
-- ไม่ลบอัตโนมัติในไฟล์นี้เพื่อป้องกันการลบผิดพลาดที่แก้ไขย้อนกลับไม่ได้
