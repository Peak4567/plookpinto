-- ============================================================================
-- Migration: auth_storage (WP-4, SQL-B3) — buckets + storage policies
-- Owner: WP-4 (backend-dev)  วันที่: 2026-10-17
-- เอกสารอ้างอิง: docs/AUTH-MIGRATION-DESIGN.md §B.1, §D (storage.objects)
--
-- พอร์ตจาก V2 `20261010000300_storage.sql` (verbatim policies) + hardening §11
-- (storage_private_docs_select ต้องเป็นเซสชันที่ผ่าน 2FA: app.current_user_id() not null)
--
-- ต่างจาก V2 เพียงจุดเดียว: file_size_limit ของ bucket product-images ดึงจาก
-- system_settings.product_image_max_kb (ผ่าน trigger ของ 20261016000200) เพื่อไม่ให้
-- การรัน migration ซ้ำไปรีเซ็ตค่าที่แอดมินตั้งไว้
--
-- ไม่แตะ bucket 'uploads' (legacy) — คงพฤติกรรมเดิมจนถึง cutover (WP-5)
-- ไม่มี policy UPDATE สำหรับ private-docs โดยเจตนา (ห้ามแก้ไฟล์ที่อัปโหลดแล้ว)
--
-- Path convention (ฝั่งแอป):
--   product-images: <uid>/products/<uuid>.<ext>
--   public-media:   <uid>/{avatars,videos}/..., admin/{banners,logos}/...
--   private-docs:   <uid>/{shop-docs,slips,refunds}/<uuid>.<ext>
--
-- Migration นี้ปลอดภัยที่จะรันซ้ำได้หลายครั้ง (idempotent)
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1) Buckets (D.1)
-- ----------------------------------------------------------------------------

do $$
declare
  v_product_image_limit bigint := 1048576;
begin
  -- ขนาดรูปสินค้าตามค่าแอดมิน (ถ้ามีแถว system_settings และคอลัมน์นี้); มิฉะนั้นใช้ 1 MB
  begin
    select product_image_max_kb::bigint * 1024 into v_product_image_limit
    from public.system_settings where id = 1;
  exception when others then
    v_product_image_limit := 1048576;
  end;
  v_product_image_limit := coalesce(v_product_image_limit, 1048576);

  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values
    ('product-images', 'product-images', true, v_product_image_limit,
      array['image/jpeg', 'image/png', 'image/webp']),
    ('public-media', 'public-media', true, 52428800,
      array['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/quicktime']),
    ('private-docs', 'private-docs', false, 10485760,
      array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
  on conflict (id) do update set
    public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;
exception when others then
  raise warning 'storage: ไม่สามารถ insert/update storage.buckets ได้ (%) — ตรวจสอบสิทธิ์ของ role ที่รัน migration หรือสร้างบัคเก็ตเองผ่าน Dashboard', sqlerrm;
end;
$$;

do $$
begin
  comment on table storage.buckets is 'บัคเก็ตไฟล์: product-images (public, จำกัดขนาดตาม system_settings), public-media (public, avatar/วิดีโอ/แบนเนอร์), private-docs (private, เอกสารยืนยันตัวตน/สลิป/หลักฐานคืนเงิน), uploads (legacy, public, อ่านอย่างเดียวหลัง cutover)';
exception when insufficient_privilege then
  raise notice 'storage: ไม่มีสิทธิ์ COMMENT บน storage.buckets (ไม่ใช่ปัญหา เป็นตารางระบบของ Supabase Storage)';
end;
$$;

-- ----------------------------------------------------------------------------
-- 2) Policies: product-images — อ่านได้ทุกคน, เขียนได้เฉพาะโฟลเดอร์ของตัวเอง
--    หรือแอดมิน (path: <auth.uid()>/products/<uuid>.<ext>)
-- ----------------------------------------------------------------------------

drop policy if exists storage_product_images_select on storage.objects;
create policy storage_product_images_select on storage.objects
  for select
  using (bucket_id = 'product-images');

drop policy if exists storage_product_images_insert on storage.objects;
create policy storage_product_images_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'product-images'
    and (select app.current_user_id()) is not null
    and ((storage.foldername(name))[1] = auth.uid()::text or (select app.is_admin()))
  );

drop policy if exists storage_product_images_update on storage.objects;
create policy storage_product_images_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'product-images'
    and (select app.current_user_id()) is not null
    and ((storage.foldername(name))[1] = auth.uid()::text or (select app.is_admin()))
  )
  with check (
    bucket_id = 'product-images'
    and (select app.current_user_id()) is not null
    and ((storage.foldername(name))[1] = auth.uid()::text or (select app.is_admin()))
  );

drop policy if exists storage_product_images_delete on storage.objects;
create policy storage_product_images_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'product-images'
    and (select app.current_user_id()) is not null
    and ((storage.foldername(name))[1] = auth.uid()::text or (select app.is_admin()))
  );

-- ----------------------------------------------------------------------------
-- 3) Policies: public-media — อ่านได้ทุกคน, เขียนได้เฉพาะโฟลเดอร์ของตัวเอง
--    หรือแอดมิน (path: <auth.uid()>/{avatars,videos}/..., admin/{banners,logos}/...)
-- ----------------------------------------------------------------------------

drop policy if exists storage_public_media_select on storage.objects;
create policy storage_public_media_select on storage.objects
  for select
  using (bucket_id = 'public-media');

drop policy if exists storage_public_media_insert on storage.objects;
create policy storage_public_media_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'public-media'
    and (select app.current_user_id()) is not null
    and ((storage.foldername(name))[1] = auth.uid()::text or (select app.is_admin()))
  );

drop policy if exists storage_public_media_update on storage.objects;
create policy storage_public_media_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'public-media'
    and (select app.current_user_id()) is not null
    and ((storage.foldername(name))[1] = auth.uid()::text or (select app.is_admin()))
  )
  with check (
    bucket_id = 'public-media'
    and (select app.current_user_id()) is not null
    and ((storage.foldername(name))[1] = auth.uid()::text or (select app.is_admin()))
  );

drop policy if exists storage_public_media_delete on storage.objects;
create policy storage_public_media_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'public-media'
    and (select app.current_user_id()) is not null
    and ((storage.foldername(name))[1] = auth.uid()::text or (select app.is_admin()))
  );

-- ----------------------------------------------------------------------------
-- 4) Policies: private-docs — ไม่ public; อ่านได้เฉพาะเจ้าของโฟลเดอร์หรือแอดมิน
--    และต้องเป็นเซสชันที่ผ่าน 2FA (hardening §11); ใช้ createSignedUrl ฝั่ง client
--    เขียนได้เฉพาะโฟลเดอร์ตัวเอง; ห้าม UPDATE ใด ๆ; ลบได้เฉพาะแอดมิน
--    (path: <auth.uid()>/{shop-docs,slips,refunds}/<uuid>.<ext>)
-- ----------------------------------------------------------------------------

drop policy if exists storage_private_docs_select on storage.objects;
create policy storage_private_docs_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'private-docs'
    and (select app.current_user_id()) is not null
    and ((storage.foldername(name))[1] = auth.uid()::text or (select app.is_admin()))
  );

drop policy if exists storage_private_docs_insert on storage.objects;
create policy storage_private_docs_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'private-docs'
    and (select app.current_user_id()) is not null
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- ไม่มี policy UPDATE สำหรับ private-docs โดยเจตนา (ห้ามแก้ไฟล์ที่อัปโหลดแล้ว)

drop policy if exists storage_private_docs_delete on storage.objects;
create policy storage_private_docs_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'private-docs'
    and (select app.is_admin())
  );

commit;
