-- ============================================================================
-- Manual script: auth_contract (WP-5) — ระยะ X (ไม่อยู่ใน supabase/migrations/ โดยตั้งใจ)
-- Owner: WP-5 (backend-dev)  วันที่ที่ตั้งใจให้รัน: อย่างน้อย 1 รีลีสหลัง cutover
-- เอกสารอ้างอิง: docs/AUTH-MIGRATION-DESIGN.md §A.3 (X Contract), §C.2, §B.1
--
-- *** ก่อนรัน ***
-- 1. cutover (20261017000900) ทำสำเร็จและไม่มีแอปเวอร์ชันเก่าอยู่ในระบบแล้ว
-- 2. สำรองข้อมูล (pg_dump) — การ DROP คอลัมน์/ฟังก์ชันย้อนกลับไม่ได้
-- 3. รันด้วยมือทีละส่วนใน SQL Editor ไม่ผ่าน `supabase db push`
--
-- รายการ:
--   a) ยกเลิก public.users.password_hash (ข้อมูลรหัสผ่านถูกย้ายไป auth.users แล้ว)
--      + เขียน app.on_auth_user_created ใหม่โดยไม่ระบุคอลัมน์นี้ (ไม่เช่นนั้นสมัครสมาชิกใหม่จะพัง)
--   b) ลบ RPC legacy ที่ถูกแทนที่ด้วย Edge auth-flow: login_user, register_user,
--      forgot_password_reset, adjust_wallet_balance (ทุก overload, ไม่ผูกกับ signature)
--      หมายเหตุ: overload แบบ p_user_id ของ RPC escrow (เช่น create_order(p_user_id,...))
--      คงไว้เป็น internal ตามการตัดสินใจ D3 — ไม่ลบ
--   c) ลบ system_settings.max_upload_size (ใช้ product_image_max_kb แทน)
--   d) ไฟล์ใน bucket "uploads" ที่เป็นสำเนาเอกสารร้านค้า: ลบด้วยมือ (ไม่ลบอัตโนมัติ)
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 0) ตรวจว่า cutover ทำแล้ว (ถ้ายังไม่ทำ จะหยุดทันที)
-- ----------------------------------------------------------------------------

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'users' and policyname = 'users_select') then
    raise exception 'contract: ยังไม่พบ policy ของ cutover (users_select) — รัน 20261017000900_auth_cutover_rls.sql ก่อน';
  end if;
end;
$$;

-- ----------------------------------------------------------------------------
-- a) users.password_hash: นิยาม trigger สมัครสมาชิกใหม่โดยไม่ใช้คอลัมน์นี้ (สำเนาจาก foundation ตัด password_hash ออก)
-- ----------------------------------------------------------------------------

create or replace function app.on_auth_user_created()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_legacy_id integer;
  v_username text;
  v_first_name text;
  v_last_name text;
  v_allow boolean;
begin
  v_legacy_id := nullif(new.raw_app_meta_data ->> 'legacy_user_id', '')::integer;

  if v_legacy_id is not null then
    -- ผู้ใช้เก่าที่ถูก import: เชื่อม auth_user_id เข้ากับแถวเดิม
    update public.users
       set auth_user_id = new.id
     where id = v_legacy_id
       and auth_user_id is null;
    return new;
  end if;

  -- สมัครสมาชิกใหม่ผ่าน signUp ปกติ
  select allow_new_registrations into v_allow from public.system_settings where id = 1;
  if coalesce(v_allow, true) = false then
    raise exception 'REGISTRATION_CLOSED';
  end if;

  v_username := new.raw_user_meta_data ->> 'username';
  v_first_name := new.raw_user_meta_data ->> 'first_name';
  v_last_name := new.raw_user_meta_data ->> 'last_name';

  if v_username is null or v_username !~ '^[A-Za-z0-9_.-]{3,30}$' then
    raise exception 'USERNAME_INVALID';
  end if;

  if exists (select 1 from public.users where lower(username) = lower(v_username)) then
    raise exception 'USERNAME_TAKEN';
  end if;

  insert into public.users (
    username, level, first_name, last_name, email,
    auth_user_id, status, email_verified_at
  ) values (
    v_username, 'user', v_first_name, v_last_name, new.email,
    new.id, 'active', new.email_confirmed_at
  );

  return new;
end;
$$;

comment on function app.on_auth_user_created() is
  'Trigger AFTER INSERT ON auth.users: สมัครใหม่ ⇒ สร้างแถว public.users; ผู้ใช้เก่า (app_metadata.legacy_user_id) ⇒ เชื่อม auth_user_id (ไม่ใช้ password_hash แล้วหลัง contract)';

-- ยืนยันว่าทุกผู้ใช้ถูกย้ายเข้า Supabase Auth แล้ว ก่อนลบ password_hash (ถ้ายังมีแถวค้าง => หยุด)
do $$
declare
  v_n integer;
begin
  select count(*) into v_n from public.users where auth_user_id is null;
  if v_n > 0 then
    raise exception 'contract: ยังมีผู้ใช้ % คนที่ไม่มี auth_user_id — import ให้ครบก่อน (admin-migrate users / legacy_auth_import) แล้วค่อยรันไฟล์นี้', v_n
      using errcode = 'P0001', detail = 'UNMIGRATED_USERS';
  end if;
end;
$$;

alter table public.users drop column if exists password_hash;

-- ----------------------------------------------------------------------------
-- b) RPC legacy (ชื่อเดิม ทุก overload) — ไม่ลบ overload ที่มี p_user_id ของ escrow
-- ----------------------------------------------------------------------------

do $$
declare
  r record;
begin
  for r in
    select p.proname::text as fname, pg_get_function_identity_arguments(p.oid) as fargs
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('login_user', 'register_user', 'forgot_password_reset', 'adjust_wallet_balance')
  loop
    execute format('drop function if exists public.%I(%s)', r.fname, r.fargs);
    raise notice 'contract: dropped function public.%(%)', r.fname, r.fargs;
  end loop;
end;
$$;

-- ----------------------------------------------------------------------------
-- c) system_settings.max_upload_size
-- ----------------------------------------------------------------------------

alter table public.system_settings drop column if exists max_upload_size;

-- ----------------------------------------------------------------------------
-- self-check: คอลัมน์ password_hash หายแล้ว, wrapper ยังอยู่, trigger สมัครใหม่ยังติดอยู่
-- ----------------------------------------------------------------------------

do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'users' and column_name = 'password_hash') then
    raise exception 'contract self-check FAILED: users.password_hash ยังอยู่';
  end if;
  if to_regprocedure('public.create_order(jsonb,text,text,text,text)') is null
     or to_regprocedure('public.get_my_profile()') is null then
    raise exception 'contract self-check FAILED: wrapper หายไป';
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'on_auth_user_created') then
    raise exception 'contract self-check FAILED: trigger on_auth_user_created หายไป';
  end if;
  raise notice 'contract self-check OK';
end;
$$;

commit;
