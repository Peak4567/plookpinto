-- ============================================================================
-- Manual script: legacy_auth_import
-- Owner: BE-1
-- Fallback สำหรับ: DESIGN-V2.md B.6 ขั้นตอน 3 — ใช้เฉพาะกรณี
-- `auth.admin.createUser({ password_hash })` ผ่าน Admin API ของโปรเจกต์จริง
-- "ไม่รองรับ" พารามิเตอร์ password_hash (VERIFY ก่อนใช้ไฟล์นี้: ให้ลองทาง
-- Edge Function `admin-migrate {action:"users"}` ก่อนเสมอ เพราะปลอดภัยกว่า
-- และทดสอบง่ายกว่า — ใช้ไฟล์นี้เมื่อแนวทางนั้นล้มเหลวจริง ๆ เท่านั้น)
--
-- สิ่งที่ไฟล์นี้ทำ: INSERT ตรงเข้า auth.users + auth.identities ของ
-- Supabase Auth (GoTrue) ให้กับผู้ใช้เก่าที่ auth_user_id ยังเป็น null โดยใส่
-- app_metadata.legacy_user_id ไว้ ทำให้ trigger app.on_auth_user_created
-- (สร้างใน migration #2 "foundation") เชื่อม auth_user_id กลับเข้า
-- public.users แถวเดิมให้อัตโนมัติ (เหมือนขั้นตอนปกติของ admin-migrate)
--
-- *** คำเตือนสำคัญ ***
-- - การเขียนตรงเข้า auth.users/auth.identities เป็นการทำสิ่งที่ Supabase
--   ไม่ได้ออกแบบ/รองรับอย่างเป็นทางการ (VERIFY ทุกคอลัมน์กับเวอร์ชัน GoTrue
--   ของโปรเจกต์จริงก่อนใช้งาน — สคีมา auth.* อาจเปลี่ยนแปลงระหว่างเวอร์ชัน)
-- - bcrypt hash ที่ใช้ต้องมี prefix ที่ GoTrue เวอร์ชันของโปรเจกต์ยอมรับ
--   ปกติ GoTrue รองรับ $2a$/$2b$; ถ้า hash เดิมเป็น $2y$ (PHP) ให้เปลี่ยน
--   prefix เป็น $2a$ หรือ $2b$ ก่อน (อัลกอริทึมเดียวกัน ใช้ได้จริง)
-- - รันบน staging/โปรเจกต์ทดสอบก่อนเสมอ ห้ามรันตรงกับ production โดยไม่ทดสอบ
-- - สำรองข้อมูล (pg_dump) ก่อนรันเสมอ
-- - ควรรันทีละ batch เล็ก ๆ (p_limit) แล้วตรวจผลก่อนรันรอบถัดไป
-- ============================================================================

-- ----------------------------------------------------------------------------
-- ขั้นที่ 1 (dry run): ดูว่าจะ import ใครบ้าง
-- ----------------------------------------------------------------------------

select
  u.id,
  u.username,
  u.email,
  u.password_hash is not null as has_password_hash,
  case
    when u.email is null or u.email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
      'legacy-' || u.id || '@users.plookpinto.invalid'  -- VERIFY: GoTrue ยอมรับโดเมน .invalid หรือไม่
    else lower(trim(u.email))
  end as resolved_email,
  (u.email is null or u.email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') as is_synthetic_email
from public.users u
where u.auth_user_id is null
order by u.id
limit 50;

-- ----------------------------------------------------------------------------
-- ขั้นที่ 2: import จริง ทีละ batch (ปรับ p_limit ตามความเหมาะสม)
-- ใช้ instance_id เดียวกับแถวอื่นใน auth.users ที่มีอยู่แล้ว (ปกติเป็น
-- '00000000-0000-0000-0000-000000000000' สำหรับโปรเจกต์ที่ไม่ได้ทำ
-- multi-tenant — VERIFY กับโปรเจกต์จริงก่อนรัน)
-- ----------------------------------------------------------------------------

do $$
declare
  v_instance_id uuid;
  v_limit integer := 20; -- ปรับจำนวนต่อรอบตรงนี้
  r record;
  v_new_id uuid;
  v_email text;
  v_is_synthetic boolean;
  v_hash text;
begin
  select instance_id into v_instance_id from auth.users limit 1;
  if v_instance_id is null then
    v_instance_id := '00000000-0000-0000-0000-000000000000'::uuid; -- VERIFY ค่า default
  end if;

  for r in
    select u.id, u.username, u.email, u.password_hash, u.first_name, u.last_name
    from public.users u
    where u.auth_user_id is null
    order by u.id
    limit v_limit
  loop
    v_is_synthetic := (r.email is null or r.email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$');
    v_email := case
      when v_is_synthetic then 'legacy-' || r.id || '@users.plookpinto.invalid'
      else lower(trim(r.email))
    end;

    -- แก้ prefix bcrypt จาก $2y$ (PHP) เป็น $2b$ ถ้าจำเป็น (VERIFY ว่าจำเป็นจริง)
    v_hash := r.password_hash;
    if v_hash is not null and left(v_hash, 4) = '$2y$' then
      v_hash := '$2b$' || substr(v_hash, 5);
    end if;

    v_new_id := gen_random_uuid();

    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password,
      email_confirmed_at, confirmation_token, recovery_token, email_change_token_new, email_change,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at, is_super_admin
    ) values (
      v_instance_id, v_new_id, 'authenticated', 'authenticated', v_email, v_hash,
      now(), '', '', '', '',
      jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'legacy_user_id', r.id),
      jsonb_build_object('username', r.username, 'first_name', r.first_name, 'last_name', r.last_name),
      now(), now(), false
    );

    insert into auth.identities (
      id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at
    ) values (
      gen_random_uuid(), v_new_id, v_new_id::text,
      jsonb_build_object('sub', v_new_id::text, 'email', v_email),
      'email', now(), now(), now()
    );

    -- app.on_auth_user_created (trigger AFTER INSERT ON auth.users จาก migration
    -- #2) จะเชื่อม auth_user_id กลับเข้า public.users แถวนี้ให้อัตโนมัติ
    -- เพราะ raw_app_meta_data มี legacy_user_id ตั้งไว้แล้วข้างบน

    if v_is_synthetic then
      update public.users set legacy_needs_email = true where id = r.id and auth_user_id is not null;
    end if;

    raise notice 'legacy_auth_import: imported user id=% email=% synthetic=%', r.id, v_email, v_is_synthetic;
  end loop;
end;
$$;

-- ----------------------------------------------------------------------------
-- ขั้นที่ 3: ตรวจผลหลัง import
-- ----------------------------------------------------------------------------

select id, username, auth_user_id, legacy_needs_email
from public.users
where auth_user_id is not null
order by id desc
limit 50;
