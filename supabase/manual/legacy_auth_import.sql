-- ============================================================================
-- Manual script: legacy_auth_import (WP-5) — fallback ของ Edge admin-migrate {action:"users"}
-- Owner: WP-5 (backend-dev)  ดัดแปลงจาก V2 supabase/manual/legacy_auth_import.sql
-- เอกสารอ้างอิง: docs/AUTH-MIGRATION-DESIGN.md §A.3 (E-users), §A.4, §J.1 ข้อ 2 และ 4
--
-- ใช้เฉพาะเมื่อ admin-migrate ล้มเหลวจริง (ลองทาง Edge ก่อนเสมอ)
--
-- สิ่งที่ไฟล์นี้ทำ: INSERT ตรงเข้า auth.users + auth.identities สำหรับผู้ใช้เก่าที่ auth_user_id เป็น null
-- โดยใส่ app_metadata.legacy_user_id ทำให้ trigger app.on_auth_user_created เชื่อม auth_user_id กลับเข้าแถวเดิม
--
-- *** คำเตือน ***
-- - การเขียนตรงเข้า auth.* ไม่ได้รับรองอย่างเป็นทางการ (VERIFY คอลัมน์กับ GoTrue ของโปรเจกต์)
-- - bcrypt $2y$ (PHP) ถูกเปลี่ยนเป็น $2b$ (อัลกอริทึมเดียวกัน) — VERIFY ว่า GoTrue รับ
-- - ทดสอบบน staging ก่อนเสมอ และสำรองข้อมูล (pg_dump) ก่อนรัน
-- - รันทีละ batch (v_limit) และตรวจผลก่อนรอบถัดไป; รันซ้ำได้ (แถวที่ import แล้วจะไม่ถูกเลือกอีก)
-- - ผู้ใช้ที่ไม่มีอีเมลจริง หรืออีเมลซ้ำกับบัญชีที่มีอยู่ใน auth.users จะได้อีเมลสังเคราะห์ + legacy_needs_email = true
-- ============================================================================

-- ----------------------------------------------------------------------------
-- ขั้นที่ 1 (dry run): ดูว่าจะ import ใครบ้างและอีเมลที่จะใช้
-- ----------------------------------------------------------------------------

select
  u.id,
  u.username,
  u.email,
  u.password_hash is not null as has_password_hash,
  (u.email is null or u.email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
   or exists (select 1 from auth.users a where lower(a.email) = lower(trim(u.email)))) as is_synthetic_email
from public.users u
where u.auth_user_id is null
order by u.id
limit 50;

-- ----------------------------------------------------------------------------
-- ขั้นที่ 2: import จริง ทีละ batch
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
  select instance_id into v_instance_id from auth.users where instance_id is not null limit 1;
  if v_instance_id is null then
    v_instance_id := '00000000-0000-0000-0000-000000000000'::uuid; -- VERIFY ค่า default
  end if;

  for r in
    select u.id, u.username, u.email, u.password_hash, u.first_name, u.last_name
    from public.users u
    where u.auth_user_id is null
      and u.password_hash is not null
    order by u.id
    limit v_limit
  loop
    v_is_synthetic := (r.email is null or r.email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$');

    if not v_is_synthetic then
      v_email := lower(trim(r.email));
      -- อีเมลซ้ำกับ auth.users (เช่น import รอบก่อนหรือบัญชีที่สมัครเองแล้ว) => ใช้อีเมลสังเคราะห์แทน
      if exists (select 1 from auth.users a where lower(a.email) = v_email) then
        v_is_synthetic := true;
      end if;
    end if;

    if v_is_synthetic then
      v_email := 'legacy-' || r.id || '@users.plookpinto.invalid'; -- VERIFY: GoTrue ยอมรับโดเมน .invalid
    end if;

    -- bcrypt: $2y$ -> $2b$ (VERIFY ว่าจำเป็นกับ GoTrue ของโปรเจกต์)
    v_hash := r.password_hash;
    if left(v_hash, 4) = '$2y$' then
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

    -- trigger app.on_auth_user_created เชื่อม auth_user_id กลับเข้า public.users แถวนี้ให้อัตโนมัติ

    if v_is_synthetic then
      update public.users set legacy_needs_email = true where id = r.id and auth_user_id is not null;
    end if;

    raise notice 'legacy_auth_import: imported user id=% email=% synthetic=%', r.id, v_email, v_is_synthetic;
  end loop;
end;
$$;

-- ----------------------------------------------------------------------------
-- ขั้นที่ 3: ตรวจผลหลัง import (ควรเหลือ 0 เมื่อ import ครบ)
-- ----------------------------------------------------------------------------

select count(*) as users_without_auth_user_id
from public.users
where auth_user_id is null;

select id, username, auth_user_id, legacy_needs_email
from public.users
where auth_user_id is not null
order by id desc
limit 50;
