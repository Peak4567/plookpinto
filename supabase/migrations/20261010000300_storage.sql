-- ============================================================================
-- Migration: storage
-- Phase: E
-- Owner: BE-1
-- วันที่: 2026-10-10
--
-- สร้าง storage buckets ใหม่ 3 ตัว (product-images, public-media,
-- private-docs) พร้อม RLS policy บน storage.objects ตาม DESIGN-V2.md D.1
-- ไม่แตะ bucket 'uploads' เดิม (ยังคงพฤติกรรมเดิมจนถึง cutover migration #9)
--
-- Migration นี้ปลอดภัยที่จะรันซ้ำได้หลายครั้ง (idempotent)
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1) Buckets (D.1)
-- ----------------------------------------------------------------------------

do $$
begin
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values
    ('product-images', 'product-images', true, 1048576,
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
--    (ใช้ createSignedUrl ฝั่ง client, TTL 300s); เขียนได้เฉพาะโฟลเดอร์ตัวเอง;
--    ห้าม UPDATE ใด ๆ; ลบได้เฉพาะแอดมิน
--    (path: <auth.uid()>/{shop-docs,slips,refunds}/<uuid>.<ext>)
-- ----------------------------------------------------------------------------

drop policy if exists storage_private_docs_select on storage.objects;
create policy storage_private_docs_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'private-docs'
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
