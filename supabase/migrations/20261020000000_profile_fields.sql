-- ============================================================================
-- Migration: profile_fields — ข้อมูลโปรไฟล์เสริม (เพศ / วันเกิด / คำแนะนำตัว) + เปลี่ยนเบอร์โทรด้วย step-up
-- วันที่: 2026-10-20
--
-- PDPA (วัตถุประสงค์ของข้อมูล): gender, birth_date, bio เป็นข้อมูลที่ผู้ใช้ "เลือกกรอกเอง" (ไม่บังคับ)
--   เพื่อแสดงผลบนโปรไฟล์ของตนเองเท่านั้น ไม่ใช้ในการตัดสินใจอัตโนมัติ ไม่เปิดให้ผู้ใช้อื่น/ผู้ขายเห็น
--   และถูกล้างเป็น NULL เมื่อบัญชีถูกลบ (status = 'deleted') ผ่าน trigger ด้านล่าง
--
-- การเข้าถึง (ตั้งใจให้ทำงานได้ทั้งก่อนและหลัง cutover):
--   * คอลัมน์ใหม่ "ไม่ถูก grant" ให้ anon/authenticated ทั้ง SELECT และ UPDATE
--     (cutover/rollback เป็นผู้กำหนดรายการคอลัมน์ของ users ด้วย REVOKE ALL + GRANT รายคอลัมน์ จึงไม่เพิ่มที่นั่น)
--   * อ่าน: get_my_profile() (security definer) คืน gender/birth_date/bio เฉพาะของผู้เรียก
--   * เขียน: update_my_profile_fields() (security definer, ผู้เรียกจาก JWT) — ลงทะเบียนใน app.client_rpc_registry
--     เพื่อให้ cutover เปิดสิทธิ์ authenticated ให้อัตโนมัติ
--   * เปลี่ยนเบอร์โทร: change_my_phone() ต้อง step-up OTP ทางอีเมลภายใน 10 นาที (ใช้ครั้งเดียว)
--
-- ทุกคำสั่งรันซ้ำได้ (add column if not exists / drop+add constraint / create or replace / drop trigger if exists)
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1) คอลัมน์ + CHECK
-- ----------------------------------------------------------------------------

alter table public.users
  add column if not exists gender text null,
  add column if not exists birth_date date null,
  add column if not exists bio text null;

alter table public.users drop constraint if exists users_gender_chk;
alter table public.users add constraint users_gender_chk
  check (gender in ('male', 'female', 'other', 'unspecified'));

alter table public.users drop constraint if exists users_birth_date_min_chk;
alter table public.users add constraint users_birth_date_min_chk
  check (birth_date >= date '1900-01-01');

alter table public.users drop constraint if exists users_bio_len_chk;
alter table public.users add constraint users_bio_len_chk
  check (char_length(bio) <= 500);

comment on column public.users.gender is 'เพศ (เลือกกรอก): male / female / other / unspecified — ไม่เปิดให้ client อ่านตรง ใช้ get_my_profile()';
comment on column public.users.birth_date is 'วันเกิด (เลือกกรอก) ห้ามอยู่ในอนาคต (trigger users_profile_fields_guard) — ไม่เปิดให้ client อ่านตรง';
comment on column public.users.bio is 'คำแนะนำตัวสั้น ๆ (เลือกกรอก) ไม่เกิน 500 ตัวอักษร — ไม่เปิดให้ client อ่านตรง';

-- ----------------------------------------------------------------------------
-- 2) Trigger: วันเกิดห้ามเป็นอนาคต (CHECK ใช้ current_date ไม่ได้) + ล้างข้อมูลเมื่อบัญชีถูกลบ
--    เทียบกับวันที่ในเขตเวลาไทย เพื่อไม่ให้ผู้ใช้ที่เกิด "วันนี้" ถูกปฏิเสธช่วงเช้ามืด (UTC ยังเป็นเมื่อวาน)
-- ----------------------------------------------------------------------------

create or replace function app.users_profile_fields_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status = 'deleted' then
    new.gender := null;
    new.birth_date := null;
    new.bio := null;
    return new;
  end if;

  if new.birth_date is not null
     and (tg_op = 'INSERT' or new.birth_date is distinct from old.birth_date)
     and new.birth_date > (now() at time zone 'Asia/Bangkok')::date then
    raise exception 'วันเกิดต้องไม่เป็นวันในอนาคต'
      using errcode = '22023', detail = 'VALIDATION_ERROR';
  end if;

  return new;
end;
$$;

comment on function app.users_profile_fields_guard() is
  'Trigger BEFORE INSERT/UPDATE ON users: birth_date ห้ามเป็นอนาคต (เขตเวลาไทย); ล้าง gender/birth_date/bio เมื่อ status = deleted';

revoke all on function app.users_profile_fields_guard() from public, anon, authenticated;

drop trigger if exists users_profile_fields_guard on public.users;
create trigger users_profile_fields_guard
before insert or update on public.users
for each row execute function app.users_profile_fields_guard();

-- ----------------------------------------------------------------------------
-- 3) get_my_profile() — แทนที่ (คัดจาก 20261018000400_legal_consent + gender, birth_date, bio)
-- ----------------------------------------------------------------------------

create or replace function public.get_my_profile()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid integer := app.require_user();
  v_result jsonb;
begin
  select jsonb_build_object(
    'id', u.id,
    'username', u.username,
    'level', u.level::text,
    'status', u.status,
    'first_name', u.first_name,
    'last_name', u.last_name,
    'email', u.email,
    'email_verified_at', u.email_verified_at,
    'legacy_needs_email', u.legacy_needs_email,
    'phone', u.phone,
    'avatar_url', u.avatar_url,
    'gender', u.gender,
    'birth_date', u.birth_date,
    'bio', u.bio,
    'has_bank_account', exists (select 1 from public.user_bank_accounts b where b.user_id = u.id),
    'address', jsonb_build_object(
      'house_number', u.house_number,
      'village', u.village,
      'soi', u.soi,
      'road', u.road,
      'sub_district', u.sub_district,
      'district', u.district,
      'province', u.province,
      'postal_code', u.postal_code
    ),
    'shop', (
      select jsonb_build_object('id', s.id, 'status', s.status, 'shop_name', s.shop_name)
      from public.shops s
      where s.user_id = u.id
      order by s.id desc
      limit 1
    ),
    'needs_consent', not app.consents_ok(u.id),
    'pending_consents', app.pending_consents(u.id)
  )
  into v_result
  from public.users u
  where u.id = v_uid;

  return v_result;
end;
$$;

comment on function public.get_my_profile() is
  'คืนโปรไฟล์ของผู้เรียก — ต้องเป็นเซสชันที่ผ่าน 2FA แล้วเท่านั้น (ไม่ผ่าน => 28000); มี needs_consent, pending_consents และ gender/birth_date/bio';

revoke all on function public.get_my_profile() from public, anon;
grant execute on function public.get_my_profile() to authenticated;

-- ----------------------------------------------------------------------------
-- 4) update_my_profile_fields(gender, birth_date, bio) — ตั้งค่าทั้งสามช่องของผู้เรียก
--    ส่ง NULL (หรือ bio ว่าง) = ล้างค่า; ตรวจรูปแบบที่นี่เพื่อให้ได้ข้อความไทย (CHECK เป็นด่านสำรอง)
-- ----------------------------------------------------------------------------

create or replace function public.update_my_profile_fields(
  p_gender text,
  p_birth_date date,
  p_bio text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_uid integer := app.require_user();
  v_bio text := nullif(btrim(p_bio), '');
  v_gender text;
  v_birth date;
begin
  if p_gender is not null and p_gender not in ('male', 'female', 'other', 'unspecified') then
    raise exception 'เพศไม่ถูกต้อง' using errcode = '22023', detail = 'VALIDATION_ERROR';
  end if;
  if p_birth_date is not null and p_birth_date < date '1900-01-01' then
    raise exception 'วันเกิดไม่ถูกต้อง' using errcode = '22023', detail = 'VALIDATION_ERROR';
  end if;
  if v_bio is not null and char_length(v_bio) > 500 then
    raise exception 'คำแนะนำตัวต้องไม่เกิน 500 ตัวอักษร' using errcode = '22023', detail = 'VALIDATION_ERROR';
  end if;

  -- วันเกิดในอนาคตถูกปฏิเสธโดย trigger users_profile_fields_guard
  update public.users
     set gender = p_gender,
         birth_date = p_birth_date,
         bio = v_bio
   where id = v_uid
  returning gender, birth_date, bio into v_gender, v_birth, v_bio;

  return jsonb_build_object('gender', v_gender, 'birth_date', v_birth, 'bio', v_bio);
end;
$fn$;

comment on function public.update_my_profile_fields(text, date, text) is
  'ตั้ง gender/birth_date/bio ของผู้เรียก (NULL = ล้าง); gender ∈ male/female/other/unspecified, birth_date ไม่เกินวันนี้ (เวลาไทย) และ >= 1900-01-01, bio ≤ 500 ตัวอักษร';

revoke all on function public.update_my_profile_fields(text, date, text) from public, anon;
grant execute on function public.update_my_profile_fields(text, date, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 5) change_my_phone(phone) — ต้อง step-up OTP ทางอีเมล (ใช้ใบ 'email_change' ซึ่งเป็น purpose ที่มีอยู่
--    สำหรับการเปลี่ยนช่องทางติดต่อ; ยังไม่มี SMS OTP) เรียกใน transaction เดียวกับงานจริง
--    ถ้า validate ล้มเหลว grant จะไม่ถูกใช้ไป (rollback)
-- ----------------------------------------------------------------------------

create or replace function public.change_my_phone(p_phone text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_uid integer;
  v_phone text := regexp_replace(coalesce(p_phone, ''), '[\s-]', '', 'g');
begin
  v_uid := app.require_step_up('email_change');

  if v_phone !~ '^0[0-9]{8,9}$' then
    raise exception 'เบอร์โทรศัพท์ต้องเป็นตัวเลข 9-10 หลัก ขึ้นต้นด้วย 0'
      using errcode = '22023', detail = 'VALIDATION_ERROR';
  end if;

  update public.users set phone = v_phone where id = v_uid;

  return jsonb_build_object('phone', v_phone);
end;
$fn$;

comment on function public.change_my_phone(text) is
  'เปลี่ยนเบอร์โทรของผู้เรียก (ต้อง step-up OTP ทางอีเมลภายใน 10 นาที ใช้ครั้งเดียว; เบอร์ 9-10 หลักขึ้นต้น 0)';

revoke all on function public.change_my_phone(text) from public, anon;
grant execute on function public.change_my_phone(text) to authenticated;

-- ----------------------------------------------------------------------------
-- 6) ลงทะเบียน RPC ที่ client เรียกได้ (cutover ใช้เป็น allow-list)
-- ----------------------------------------------------------------------------

select app.register_client_rpc('public.update_my_profile_fields(text,date,text)', p_anon_ok => false, p_supersedes => null);
select app.register_client_rpc('public.change_my_phone(text)', p_anon_ok => false, p_supersedes => null);

commit;
