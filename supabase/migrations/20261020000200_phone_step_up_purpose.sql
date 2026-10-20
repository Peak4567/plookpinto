-- ============================================================================
-- 20261020000200_phone_step_up_purpose.sql
-- 1) แยก step-up purpose ของการเปลี่ยนเบอร์โทรเป็น 'phone_change'
--    (เดิม change_my_phone ยืม purpose 'email_change' ของการเปลี่ยนอีเมล)
--    - private.auth_challenges: เพิ่ม 'step_up_phone_change'
--    - private.step_up_grants: เพิ่ม 'phone_change'
--    - svc_step_up_grant / svc_step_up_consume / app.require_step_up: รับ purpose ใหม่
--    - change_my_phone(): ใช้ app.require_step_up('phone_change')
-- 2) admin_set_user_phone(): ให้แอดมินแก้เบอร์ของผู้ใช้ได้ผ่าน RPC (ไม่ใช่ UPDATE ตรง)
--    หลัง cutover คอลัมน์ phone จะไม่อยู่ใน UPDATE grant ของ authenticated แล้ว
--    (ผู้ใช้เปลี่ยนเบอร์ของตัวเองได้ทาง change_my_phone + OTP เท่านั้น)
--
-- รันซ้ำได้ (drop+add constraint / create or replace / register_client_rpc)
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1) ขยาย CHECK ของ purpose (ตั้งชื่อ constraint ให้ตรงของเดิม)
-- ----------------------------------------------------------------------------

alter table private.auth_challenges drop constraint if exists auth_challenges_purpose_check;
alter table private.auth_challenges add constraint auth_challenges_purpose_check
  check (purpose in (
    'login', 'legacy_email',
    'step_up_bank_account', 'step_up_email_change', 'step_up_phone_change',
    'change_email'
  ));

alter table private.step_up_grants drop constraint if exists step_up_grants_purpose_check;
alter table private.step_up_grants add constraint step_up_grants_purpose_check
  check (purpose in ('bank_account', 'email_change', 'phone_change'));

-- ----------------------------------------------------------------------------
-- 2) ฟังก์ชัน step-up: เพิ่ม 'phone_change' ในรายการที่ยอมรับ
--    (create or replace คงสิทธิ์ execute เดิมไว้)
-- ----------------------------------------------------------------------------

create or replace function public.svc_step_up_grant(p_user_id integer, p_purpose text, p_session_id uuid)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_expires timestamptz := now() + interval '10 minutes';
begin
  if p_purpose not in ('bank_account', 'email_change', 'phone_change') then
    raise exception using errcode = '22023', message = 'ประเภทการยืนยันตัวตนไม่ถูกต้อง', detail = 'INVALID_PURPOSE';
  end if;
  if p_session_id is null then
    raise exception using errcode = '22023', message = 'เซสชันไม่ถูกต้อง', detail = 'SESSION_REQUIRED';
  end if;

  -- ใบเก่าที่ยังไม่ได้ใช้ของ purpose เดียวกันถูกยกเลิก (มีผลเฉพาะใบล่าสุด)
  update private.step_up_grants
     set used_at = now()
   where user_id = p_user_id
     and purpose = p_purpose
     and used_at is null;

  insert into private.step_up_grants (user_id, purpose, granted_at, expires_at, session_id)
  values (p_user_id, p_purpose, now(), v_expires, p_session_id);

  return v_expires;
end;
$$;
comment on function public.svc_step_up_grant(integer, text, uuid) is
  'ออกใบยืนยัน step-up ผูกกับ session ที่ยืนยัน OTP (service only) อายุ 10 นาที; purpose: bank_account/email_change/phone_change';

create or replace function public.svc_step_up_consume(p_user_id integer, p_purpose text, p_session_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_grant_id uuid;
begin
  if p_purpose not in ('bank_account', 'email_change', 'phone_change') then
    raise exception using errcode = '22023', message = 'ประเภทการยืนยันตัวตนไม่ถูกต้อง', detail = 'INVALID_PURPOSE';
  end if;
  if p_session_id is null then
    return false;
  end if;

  select g.id into v_grant_id
  from private.step_up_grants g
  where g.user_id = p_user_id
    and g.purpose = p_purpose
    and g.session_id = p_session_id
    and g.used_at is null
    and g.expires_at > now()
  order by g.granted_at desc
  limit 1
  for update;

  if v_grant_id is null then
    return false;
  end if;

  update private.step_up_grants set used_at = now() where id = v_grant_id;
  return true;
end;
$$;
comment on function public.svc_step_up_consume(integer, text, uuid) is
  'ใช้ step-up grant ใบล่าสุดของผู้ใช้ที่ผูกกับ session นี้ (ครั้งเดียว, 10 นาที) คืน true/false (service only)';

create or replace function app.require_step_up(p_purpose text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid integer := app.require_user();
  v_grant_id uuid;
begin
  if p_purpose not in ('bank_account', 'email_change', 'phone_change') then
    raise exception using errcode = '22023', message = 'ประเภทการยืนยันตัวตนไม่ถูกต้อง', detail = 'INVALID_PURPOSE';
  end if;

  select g.id into v_grant_id
  from private.step_up_grants g
  where g.user_id = v_uid
    and g.purpose = p_purpose
    and g.session_id = app.session_id()
    and g.used_at is null
    and g.expires_at > now()
  order by g.granted_at desc
  limit 1
  for update;

  if v_grant_id is null then
    raise exception using errcode = 'P0001',
      message = 'ต้องยืนยันรหัส OTP อีกครั้งก่อนทำรายการนี้',
      detail = 'STEP_UP_REQUIRED';
  end if;

  update private.step_up_grants set used_at = now() where id = v_grant_id;
  return v_uid;
end;
$$;
comment on function app.require_step_up(text) is
  'ตรวจและใช้ step-up grant (ครั้งเดียว, 10 นาที, ผูกกับ session ปัจจุบัน) ของผู้เรียก; purpose: bank_account/email_change/phone_change; ไม่มี => P0001 STEP_UP_REQUIRED';

-- ----------------------------------------------------------------------------
-- 3) change_my_phone(): ใช้ purpose เฉพาะ 'phone_change'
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
  v_uid := app.require_step_up('phone_change');

  if v_phone !~ '^0[0-9]{8,9}$' then
    raise exception 'เบอร์โทรศัพท์ต้องเป็นตัวเลข 9-10 หลัก ขึ้นต้นด้วย 0'
      using errcode = '22023', detail = 'VALIDATION_ERROR';
  end if;

  update public.users set phone = v_phone where id = v_uid;

  return jsonb_build_object('phone', v_phone);
end;
$fn$;

comment on function public.change_my_phone(text) is
  'เปลี่ยนเบอร์โทรของผู้เรียก (ต้อง step-up OTP ทางอีเมล purpose phone_change ภายใน 10 นาที ใช้ครั้งเดียว; เบอร์ 9-10 หลักขึ้นต้น 0)';

-- ----------------------------------------------------------------------------
-- 4) admin_set_user_phone(): แอดมินแก้/ล้างเบอร์ของผู้ใช้ (ห้ามแก้ของตัวเอง)
-- ----------------------------------------------------------------------------

create or replace function public.admin_set_user_phone(p_target_user_id integer, p_phone text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_admin integer;
  v_phone text := regexp_replace(coalesce(p_phone, ''), '[\s-]', '', 'g');
  v_found integer;
begin
  perform app.require_admin();
  v_admin := app.current_user_id();

  if p_target_user_id = v_admin then
    raise exception using errcode = 'P0001',
      message = 'เปลี่ยนเบอร์ของตัวเองผ่านหน้านี้ไม่ได้ กรุณาใช้หน้าตั้งค่าบัญชี (ยืนยัน OTP)',
      detail = 'CANNOT_CHANGE_SELF';
  end if;

  if v_phone <> '' and v_phone !~ '^0[0-9]{8,9}$' then
    raise exception using errcode = 'P0001',
      message = 'เบอร์โทรศัพท์ต้องเป็นตัวเลข 9-10 หลัก ขึ้นต้นด้วย 0',
      detail = 'VALIDATION_ERROR';
  end if;

  select u.id into v_found from public.users u where u.id = p_target_user_id for update;
  if v_found is null then
    raise exception using errcode = 'P0001', message = 'ไม่พบผู้ใช้', detail = 'NOT_FOUND';
  end if;

  update public.users set phone = nullif(v_phone, '') where id = p_target_user_id;

  -- ไม่เก็บเบอร์เต็มใน audit (PDPA): เก็บเฉพาะ 4 หลักท้ายและสถานะล้างค่า
  perform app.write_audit(
    v_admin, 'admin', 'user.phone_changed', 'user', p_target_user_id::text,
    jsonb_build_object('cleared', v_phone = '', 'phone_last4', nullif(right(v_phone, 4), '')),
    null
  );

  return jsonb_build_object('id', p_target_user_id, 'phone', nullif(v_phone, ''));
end;
$fn$;

comment on function public.admin_set_user_phone(integer, text) is
  'แอดมินแก้/ล้างเบอร์โทรของผู้ใช้ (เบอร์ 9-10 หลักขึ้นต้น 0 หรือว่าง = ล้าง); ห้ามแก้ของตัวเอง; บันทึก audit เฉพาะ 4 หลักท้าย';

revoke all on function public.admin_set_user_phone(integer, text) from public, anon;
grant execute on function public.admin_set_user_phone(integer, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 5) ลงทะเบียน RPC ที่ client เรียกได้ (cutover ใช้เป็น allow-list)
-- ----------------------------------------------------------------------------

select app.register_client_rpc(
  p_sig => 'public.admin_set_user_phone(integer,text)',
  p_anon_ok => false,
  p_supersedes => null
);

-- ----------------------------------------------------------------------------
-- 6) ฐานข้อมูลที่รัน cutover รุ่นเก่าไปแล้ว: ยังมี column grant UPDATE(phone) ค้างอยู่
--    (การแก้ไฟล์ cutover ไม่มีผลย้อนหลัง) → ถอนออก เพื่อให้เปลี่ยนเบอร์ต้องผ่าน OTP เสมอ
--    ก่อน cutover สิทธิ์เป็นระดับตาราง (cutover จะจัดการเอง) จึงข้าม
-- ----------------------------------------------------------------------------
create or replace function app.revoke_direct_phone_update()
returns void
language plpgsql
as $fn$
declare
  v_role text;
begin
  foreach v_role in array array['authenticated', 'anon'] loop
    if not exists (select 1 from pg_roles where rolname = v_role) then
      continue;
    end if;
    if has_column_privilege(v_role, 'public.users', 'phone', 'UPDATE')
       and not has_table_privilege(v_role, 'public.users', 'UPDATE') then
      execute format('revoke update (phone) on public.users from %I', v_role);
      raise notice 'revoke_direct_phone_update: ถอน UPDATE(phone) จาก %', v_role;
    end if;
  end loop;
end;
$fn$;

comment on function app.revoke_direct_phone_update() is
  'ถอน column grant UPDATE(phone) ที่ค้างจาก cutover รุ่นก่อน 2026-10-20 (idempotent; ข้ามถ้ายังเป็นสิทธิ์ระดับตาราง)';

select app.revoke_direct_phone_update();

commit;
