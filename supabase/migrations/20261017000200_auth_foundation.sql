-- ============================================================================
-- Migration: auth_foundation (WP-1, SQL-A) — ported from V2 foundation +
--            security_hardening §1/§5 + ratelimit_cleanup (function only)
-- Owner: WP-1 (backend-dev)  วันที่: 2026-10-17
-- เอกสารอ้างอิง: docs/AUTH-MIGRATION-DESIGN.md §B.1–B.4, §K (Q2 trusted device, Q6 step-up)
--
-- ขอบเขต: โครงสร้างพื้นฐาน auth (ยังไม่มี RLS / ยังไม่เพิกถอนสิทธิ์ฟังก์ชันเดิม —
--         นั่นคือ cutover WP-5). ทุก object ใหม่เป็น expand-only และไม่ชนกับ escrow
--         (ไม่สร้าง public.payments / wallet / slip ของ V2)
--
-- ===================== สัญญา (exact signatures) =====================
-- [helpers: app.*]  (security definer, search_path = '')
--   app.session_id() returns uuid
--   app.is_2fa_session() returns boolean
--   app.current_user_id() returns integer            -- null = anon/ไม่ elevate/suspended
--   app.current_username() returns text              -- anon/ไม่ elevate => null          [anon, authenticated]
--   app.is_admin() returns boolean
--   app.is_staff() returns boolean                   -- level in ('staff','admin')       [anon, authenticated]
--   app.require_user() returns integer               -- 28000 'กรุณาเข้าสู่ระบบ' DETAIL NOT_AUTHENTICATED
--   app.require_staff() returns text                 -- 42501 DETAIL FORBIDDEN; returns username   [authenticated]
--   app.require_admin() returns text                 -- 42501 DETAIL FORBIDDEN; returns username   [authenticated]
--   app.require_step_up(p_purpose text) returns integer
--        -- check-and-consume: ต้องมี step-up grant ที่ยังไม่ใช้ และ expires_at > now()
--        -- purpose: 'bank_account' | 'email_change'; ไม่มี => P0001
--        -- message 'ต้องยืนยันรหัส OTP อีกครั้งก่อนทำรายการนี้' DETAIL 'STEP_UP_REQUIRED'
--        -- คืน user id ของผู้เรียก; เรียกภายในทรานแซกชันเดียวกับงานจริง (error => rollback การใช้ grant)  [authenticated]
--   app.can_view_order(p_order_id integer) returns boolean
--   app.owns_shop(p_shop_id integer) / app.current_shop_id() / app.my_shop_id_any()
--
-- [service-only: public.svc_*]  (grant execute ให้ service_role เท่านั้น)
--   svc_session_user(p_auth_user_id uuid, p_session_id uuid)
--        returns table(user_id integer, username text, level text)   -- 0 แถว = ไม่ผ่าน
--   svc_resolve_login_identifier(p_identifier text)  returns table(id, auth_user_id, username, email, status, level, legacy_needs_email)
--   svc_rate_limit_hit(p_bucket text, p_window_seconds int, p_max int) returns boolean
--   svc_rate_limit_cleanup() returns integer          -- cron ตั้งใน WP-4 (…000600)
--   svc_revoke_user_sessions(p_auth_user_id uuid) returns jsonb
--   svc_challenge_create(p_auth_user_id uuid, p_purpose text, p_email text, p_ip inet) returns jsonb
--   svc_challenge_get(p_id uuid) returns jsonb / svc_challenge_update(p_id uuid, p_patch jsonb) returns void
--   svc_2fa_session_bind(p_session_id uuid, p_auth_user_id uuid, p_method text, p_ip inet, p_user_agent text) returns void
--   svc_2fa_session_exists(p_session_id uuid) returns boolean
--   svc_write_audit(p_actor_user_id int, p_actor_kind text, p_action text, p_entity_type text, p_entity_id text, p_details jsonb, p_ip inet) returns void
--   svc_trusted_device_issue(p_user_id integer, p_device_hash text, p_label text default null)
--        returns jsonb {device_id, expires_at}  -- p_device_hash = hex SHA-256 ของ secret 32 ไบต์ (64 ตัวอักษร lower-case)
--        -- Edge สุ่ม secret + แฮช แล้วส่ง "เฉพาะ hash" มาที่นี่; secret ดิบไม่เคยเข้า DB; hard expiry 30 วันจาก created_at
--   svc_trusted_device_verify(p_user_id integer, p_device_hash text) returns uuid
--        -- device_id ถ้า: ตรง user, ไม่ revoke, ยังไม่หมดอายุ, user active; อัปเดต last_used_at; ไม่ตรง => null
--   svc_trusted_device_list(p_user_id integer)
--        returns table(device_id uuid, label text, created_at timestamptz, last_used_at timestamptz, expires_at timestamptz)
--   svc_trusted_device_revoke(p_user_id integer, p_device_id uuid) returns boolean
--   svc_trusted_device_revoke_all(p_user_id integer) returns integer   -- จำนวนที่ revoke
--   svc_step_up_consume(p_user_id integer, p_purpose text, p_session_id uuid) returns boolean  -- service only; grant ใบล่าสุดของ session นี้ (ครั้งเดียว); true/false
--   svc_step_up_grant(p_user_id integer, p_purpose text, p_session_id uuid) returns timestamptz  -- หลัง OTP สำเร็จ; อายุ 10 นาที; ผูก session
--        -- grant ที่ยังไม่ใช้ของ purpose เดียวกันถูกทำเครื่องหมายว่าใช้แล้ว (มีผลเฉพาะใบล่าสุด)
--
-- [identity wrappers (WP-2/3)] ใช้ app.require_user()/require_staff()/require_admin() และ app.require_step_up(...)
--
-- ===================== errors (D5) =====================
--   28000 = ไม่ได้เข้าสู่ระบบ / 42501 = ไม่มีสิทธิ์ / P0001 = STEP_UP_REQUIRED (ดู DETAIL)
--
-- ===================== break-glass (แอดมินถูกล็อกเอาต์) =====================
--   1) รีเซ็ตรหัสผ่านที่ Supabase Dashboard  2) รัน:
--      update public.users set legacy_needs_email = true where username = '<name>';
--   (ผู้ใช้จะถูกขอเพิ่มอีเมลจริงตอนล็อกอิน ตาม design A.4)
--
-- Migration นี้ปลอดภัยที่จะรันซ้ำได้หลายครั้ง (idempotent)
-- ============================================================================


begin;

-- ----------------------------------------------------------------------------
-- 0) Extensions (ครอบ try/catch ทีละตัว เพราะบางโปรเจกต์อาจไม่มีสิทธิ์เปิด
--    extension บางตัวเอง — VERIFY: เปิดใช้งานได้บน Supabase hosted โดยปริยาย)
-- ----------------------------------------------------------------------------

do $$
declare
  v_ext text;
begin
  foreach v_ext in array array['pgcrypto', 'pg_trgm', 'pg_cron', 'pg_net', 'supabase_vault']
  loop
    begin
      execute format('create extension if not exists %I', v_ext);
    exception when others then
      raise warning 'foundation: ไม่สามารถเปิดใช้งาน extension % ได้ (%) — Peak4567 ต้องเปิดเองจาก Database > Extensions ก่อน go-live', v_ext, sqlerrm;
    end;
  end loop;
end;
$$;

-- ----------------------------------------------------------------------------
-- 1) Schemas
-- ----------------------------------------------------------------------------

create schema if not exists app;
create schema if not exists private;

comment on schema app is 'ฟังก์ชันช่วยสำหรับ RLS/สิทธิ์ (ไม่มีตารางข้อมูลจริง)';
comment on schema private is 'ข้อมูลภายในที่ห้าม PostgREST เข้าถึง (2FA session, challenge, rate limit, carrier token)';

grant usage on schema app to anon, authenticated;
revoke all on schema private from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 2) public.users: คอลัมน์ใหม่สำหรับเชื่อมกับ Supabase Auth (C.1)
-- ----------------------------------------------------------------------------

alter table public.users
  add column if not exists auth_user_id uuid null,
  add column if not exists status text not null default 'active',
  add column if not exists email_verified_at timestamptz null,
  add column if not exists legacy_needs_email boolean not null default false,
  add column if not exists signup_bound_at timestamptz null,
  add column if not exists updated_at timestamptz not null default now();

comment on column public.users.auth_user_id is 'เชื่อมไปยัง auth.users(id) ของ Supabase Auth (V2) — NULL ถ้ายังไม่ย้ายมา';
comment on column public.users.status is 'สถานะผู้ใช้: active (ใช้งานได้) / suspended (ถูกระงับ)';
comment on column public.users.email_verified_at is 'เวลายืนยันอีเมล ซิงก์มาจาก auth.users.email_confirmed_at';
comment on column public.users.legacy_needs_email is 'true = เป็นผู้ใช้เก่าที่ยังไม่มีอีเมลจริง (ใช้อีเมลปลอม) ต้องให้เพิ่มอีเมลก่อนใช้งานต่อ';
comment on column public.users.signup_bound_at is 'เวลาที่ผูกเซสชันแรกหลังสมัครสมาชิกสำเร็จ (ยืนยัน OTP สมัครสมาชิก)';
comment on column public.users.updated_at is 'เวลาแก้ไขล่าสุด อัปเดตอัตโนมัติด้วย trigger app.touch_updated_at';

-- password_hash: เลิกบังคับ NOT NULL (ผู้ใช้ V2 ไม่มี password_hash แล้ว ใช้ Supabase Auth แทน)
alter table public.users alter column password_hash drop not null;

-- status ต้องเป็นค่าที่กำหนดเท่านั้น
alter table public.users drop constraint if exists users_status_chk;
alter table public.users add constraint users_status_chk check (status in ('active', 'suspended'));

-- auth_user_id ต้อง unique และอ้าง auth.users (on delete set null ตาม design)
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'users_auth_user_id_key'
  ) then
    alter table public.users add constraint users_auth_user_id_key unique (auth_user_id);
  end if;
exception when duplicate_table or duplicate_object then
  null;
end;
$$;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'users_auth_user_id_fkey'
  ) then
    alter table public.users
      add constraint users_auth_user_id_fkey
      foreign key (auth_user_id) references auth.users(id) on delete set null;
  end if;
end;
$$;

-- username ไม่ซ้ำกัน (case-insensitive) — ถ้ามีข้อมูลซ้ำในระบบจริงอยู่แล้ว
-- (VERIFY) ให้สร้าง index แบบไม่ unique แทน และแจ้งเตือนให้ไปแก้ข้อมูลก่อน
do $$
declare
  v_dupe_count integer;
begin
  select count(*) into v_dupe_count
  from (
    select lower(username) from public.users group by lower(username) having count(*) > 1
  ) d;

  if v_dupe_count = 0 then
    if not exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'users_lower_username_key') then
      create unique index users_lower_username_key on public.users (lower(username));
    end if;
  else
    raise warning 'foundation: พบ username ซ้ำกัน (ไม่สนตัวพิมพ์เล็ก/ใหญ่) % กลุ่ม — สร้าง index แบบไม่บังคับ unique ไปก่อน กรุณาแก้ข้อมูลซ้ำแล้วสร้าง unique index เองด้วยมือ', v_dupe_count;
    if not exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'users_lower_username_idx') then
      create index users_lower_username_idx on public.users (lower(username));
    end if;
  end if;
end;
$$;

create unique index if not exists users_lower_email_key on public.users (lower(email)) where auth_user_id is not null;

-- ----------------------------------------------------------------------------
-- 3) app.touch_updated_at — trigger function ทั่วไปสำหรับ updated_at
-- ----------------------------------------------------------------------------

create or replace function app.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

comment on function app.touch_updated_at() is 'Trigger ทั่วไป: ตั้งค่า updated_at = now() ก่อนบันทึกทุกครั้งที่มีการ UPDATE';

drop trigger if exists users_touch_updated_at on public.users;
create trigger users_touch_updated_at
before update on public.users
for each row execute function app.touch_updated_at();

-- ----------------------------------------------------------------------------
-- 4) private.* tables (B.2, C.1)
-- ----------------------------------------------------------------------------

create table if not exists private.auth_sessions_2fa (
  session_id uuid primary key,
  auth_user_id uuid not null,
  method text not null check (method in ('login_otp', 'signup_otp', 'trusted_device')),
  verified_at timestamptz not null default now(),
  ip inet,
  user_agent text
);
create index if not exists auth_sessions_2fa_auth_user_idx on private.auth_sessions_2fa (auth_user_id);
comment on table private.auth_sessions_2fa is
  'เซสชันที่ผ่านการยืนยัน 2FA (OTP ทางอีเมล) แล้ว — ใช้โดย app.is_2fa_session() เท่านั้น ไม่มี FK ไปยัง auth.sessions ตามคำแนะนำของ Supabase แถวเก่าถูกล้างโดย cron job plk_cleanup_auth';

create table if not exists private.auth_challenges (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid not null,
  purpose text not null check (purpose in ('login', 'legacy_email', 'step_up_bank_account', 'step_up_email_change', 'change_email')),
  status text not null default 'pending' check (status in ('pending', 'otp_sent', 'completed', 'expired', 'locked')),
  email text,
  otp_sends integer not null default 0,
  last_otp_sent_at timestamptz,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '10 minutes'),
  completed_session_id uuid,
  ip inet
);
create index if not exists auth_challenges_user_idx on private.auth_challenges (auth_user_id, created_at desc);
comment on table private.auth_challenges is
  'คำขอยืนยันตัวตนระหว่างขั้นตอนล็อกอิน (ส่ง OTP ครั้งที่สอง) หรือเพิ่มอีเมลให้ผู้ใช้เก่า';

create table if not exists private.rate_limits (
  bucket text not null,
  window_start timestamptz not null,
  count integer not null default 0,
  primary key (bucket, window_start)
);
comment on table private.rate_limits is
  'ตัวนับ rate limit แบบ fixed window ต่อ bucket (เช่น login:id:<identifier>, login:ip:<ip>, ai:<user>:min) ใช้โดย public.svc_rate_limit_hit เท่านั้น';

-- ----------------------------------------------------------------------------
-- 5) app.* helper functions (B.2) — grant execute ให้ anon, authenticated
-- ----------------------------------------------------------------------------

create or replace function app.session_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select nullif(auth.jwt() ->> 'session_id', '')::uuid;
$$;
comment on function app.session_id() is 'คืนค่า session_id จาก JWT claim ของผู้เรียก หรือ null ถ้าไม่มี';

create or replace function app.is_2fa_session()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from private.auth_sessions_2fa s
    join auth.sessions a on a.id = s.session_id
    where s.session_id = app.session_id()
      and s.auth_user_id = auth.uid()
  );
$$;
comment on function app.is_2fa_session() is 'true เมื่อเซสชันปัจจุบันผ่านการยืนยัน 2FA (OTP อีเมล) แล้ว และเซสชันยังมีอยู่ใน auth.sessions';

create or replace function app.current_user_id()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select u.id
  from public.users u
  where u.auth_user_id = auth.uid()
    and u.status = 'active'
    and app.is_2fa_session();
$$;
comment on function app.current_user_id() is 'คืนค่า public.users.id ของผู้เรียก เฉพาะเมื่อเซสชันผ่าน 2FA และผู้ใช้ active; เซสชันที่ไม่ผ่าน 2FA จะถือเหมือน anon ทุกประการ';

create or replace function app.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.users where id = app.current_user_id() and level = 'admin'
  );
$$;
comment on function app.is_admin() is 'true เมื่อผู้เรียกปัจจุบัน (ผ่าน 2FA แล้ว) มี level = admin';

create or replace function app.current_shop_id()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select s.id
  from public.shops s
  where s.user_id = app.current_user_id()
    and s.status = 'approved'
  limit 1;
$$;
comment on function app.current_shop_id() is 'id ร้านค้าของผู้เรียก เฉพาะร้านที่ได้รับการอนุมัติแล้ว (approved) เท่านั้น มิฉะนั้นคืน null';

create or replace function app.my_shop_id_any()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select s.id
  from public.shops s
  where s.user_id = app.current_user_id()
  limit 1;
$$;
comment on function app.my_shop_id_any() is 'id ร้านค้าของผู้เรียก ไม่ว่าสถานะใด (pending/approved/rejected)';

create or replace function app.owns_shop(p_shop_id integer)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.shops where id = p_shop_id and user_id = app.current_user_id()
  );
$$;
comment on function app.owns_shop(integer) is 'true เมื่อผู้เรียกเป็นเจ้าของร้าน p_shop_id (ไม่ว่าสถานะร้านใด)';

-- หมายเหตุ: ปรับจาก V2 (V2 อ้าง order_items.shop_id ซึ่งไม่มีในสคีมา escrow)
-- ผู้ขาย = orders.seller_username ตรงกับ username ของผู้เรียก (ดู B.2)
create or replace function app.can_view_order(p_order_id integer)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid integer := app.current_user_id();
  v_username text;
begin
  if v_uid is null then
    return false;
  end if;

  if app.is_admin() then
    return true;
  end if;

  if exists (select 1 from public.orders o where o.id = p_order_id and o.user_id = v_uid) then
    return true;
  end if;

  v_username := app.current_username();
  if v_username is not null and exists (
    select 1 from public.orders o
    where o.id = p_order_id and o.seller_username = v_username
  ) then
    return true;
  end if;

  return false;
end;
$$;
comment on function app.can_view_order(integer) is 'true เมื่อผู้เรียกเป็นผู้ซื้อของออเดอร์ หรือเป็นผู้ขาย (seller_username) ของออเดอร์นั้น หรือเป็นแอดมิน';

grant execute on function app.session_id() to anon, authenticated;
grant execute on function app.is_2fa_session() to anon, authenticated;
grant execute on function app.current_user_id() to anon, authenticated;
grant execute on function app.is_admin() to anon, authenticated;
grant execute on function app.current_shop_id() to anon, authenticated;
grant execute on function app.my_shop_id_any() to anon, authenticated;
grant execute on function app.owns_shop(integer) to anon, authenticated;
grant execute on function app.can_view_order(integer) to anon, authenticated;

-- ----------------------------------------------------------------------------
-- 6) auth.users triggers (B.6, C.1) — สมัครสมาชิกใหม่ / เชื่อมผู้ใช้เก่า /
--    ซิงก์อีเมล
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
    -- ผู้ใช้เก่าที่ถูกสร้างผ่าน admin-migrate: เชื่อมแทนการสร้างแถวใหม่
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
    username, password_hash, level, first_name, last_name, email,
    auth_user_id, status, email_verified_at
  ) values (
    v_username, null, 'user', v_first_name, v_last_name, new.email,
    new.id, 'active', new.email_confirmed_at
  );

  return new;
end;
$$;
comment on function app.on_auth_user_created() is
  'Trigger AFTER INSERT ON auth.users: สมัครใหม่ ⇒ สร้างแถว public.users (ตรวจ username/การเปิดรับสมัคร); ผู้ใช้เก่าที่ migrate มา (มี app_metadata.legacy_user_id) ⇒ เชื่อม auth_user_id เข้ากับแถวเดิมแทน';

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function app.on_auth_user_created();

create or replace function app.on_auth_user_updated()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.users
     set email = new.email,
         email_verified_at = new.email_confirmed_at
   where auth_user_id = new.id;
  return new;
end;
$$;
comment on function app.on_auth_user_updated() is
  'Trigger AFTER UPDATE OF email, email_confirmed_at ON auth.users: ซิงก์อีเมล/เวลายืนยันอีเมลเข้า public.users';

drop trigger if exists on_auth_user_updated on auth.users;
create trigger on_auth_user_updated
after update of email, email_confirmed_at on auth.users
for each row execute function app.on_auth_user_updated();

-- ----------------------------------------------------------------------------
-- 7) Audit log (C.2)
-- ----------------------------------------------------------------------------

create table if not exists public.audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor_user_id integer null references public.users(id) on delete set null,
  actor_kind text not null check (actor_kind in ('user', 'admin', 'system', 'service')),
  action text not null,
  entity_type text,
  entity_id text,
  ip inet,
  details jsonb not null default '{}'::jsonb
);
create index if not exists audit_log_entity_idx on public.audit_log (entity_type, entity_id);
create index if not exists audit_log_actor_idx on public.audit_log (actor_user_id, at desc);
create index if not exists audit_log_action_idx on public.audit_log (action, at desc);
comment on table public.audit_log is
  'บันทึกตรวจสอบ (audit trail) การกระทำสำคัญของระบบ — ห้ามเก็บรหัสผ่าน/OTP/secret ใด ๆ ไว้ใน details เด็ดขาด';

alter table public.audit_log enable row level security;
revoke all on table public.audit_log from anon, authenticated;
grant select on table public.audit_log to authenticated;

drop policy if exists audit_log_select_admin on public.audit_log;
create policy audit_log_select_admin on public.audit_log
  for select to authenticated
  using ((select app.is_admin()));

-- BUGFIX (found by PGlite harness, supabase/tests/pglite): every call site
-- written by BE-2/BE-3/BE-4 across the other migration files (orders,
-- refunds, wallet, shops, shipments — ~20 call sites) passes only 6
-- positional args and relies on p_ip defaulting to NULL, matching the
-- sibling function public.svc_write_audit(...) which already has
-- `p_ip default null`. Without a default here, every one of those RPCs
-- raised "function app.write_audit(...) does not exist" at call time —
-- i.e. audit logging (and therefore the whole RPC, since these are
-- `perform app.write_audit(...)` calls inline in the main transaction)
-- was broken for order creation/cancellation/completion, refunds, wallet
-- admin adjustments, shop applications/approvals, and more.
create or replace function app.write_audit(
  p_actor_user_id integer,
  p_actor_kind text,
  p_action text,
  p_entity_type text,
  p_entity_id text,
  p_details jsonb default '{}'::jsonb,
  p_ip inet default null
) returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.audit_log (actor_user_id, actor_kind, action, entity_type, entity_id, details, ip)
  values (p_actor_user_id, p_actor_kind, p_action, p_entity_type, p_entity_id, coalesce(p_details, '{}'::jsonb), p_ip);
$$;
comment on function app.write_audit(integer, text, text, text, text, jsonb, inet) is
  'เขียน audit log (internal, definer) ใช้งานจาก SQL RPC/trigger อื่น ๆ ภายในฐานข้อมูล';

create or replace function public.svc_write_audit(
  p_actor_user_id integer,
  p_actor_kind text,
  p_action text,
  p_entity_type text default null,
  p_entity_id text default null,
  p_details jsonb default '{}'::jsonb,
  p_ip inet default null
) returns void
language sql
security definer
set search_path = ''
as $$
  select app.write_audit(p_actor_user_id, p_actor_kind, p_action, p_entity_type, p_entity_id, p_details, p_ip);
$$;
comment on function public.svc_write_audit(integer, text, text, text, text, jsonb, inet) is
  'เขียน audit log จาก Edge Function / pg_cron (service role เท่านั้น) — ห้ามเรียกจาก anon/authenticated';

revoke execute on function public.svc_write_audit(integer, text, text, text, text, jsonb, inet) from public, anon, authenticated;
grant execute on function public.svc_write_audit(integer, text, text, text, text, jsonb, inet) to service_role;

create or replace function app.audit_row_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_action text;
  v_details jsonb := '{}'::jsonb;
  v_entity_id text;
  v_actor integer := app.current_user_id();
  v_actor_kind text := case when v_actor is not null then 'user' else 'service' end;
  v_skip boolean := false;
begin
  v_entity_id := coalesce(to_jsonb(new) ->> 'id', to_jsonb(old) ->> 'id');

  if TG_TABLE_NAME = 'users' then
    if TG_OP = 'UPDATE' and new.level is distinct from old.level then
      v_details := jsonb_build_object('field', 'level', 'old', old.level, 'new', new.level);
    elsif TG_OP = 'UPDATE' and new.status is distinct from old.status then
      v_details := jsonb_build_object('field', 'status', 'old', old.status, 'new', new.status);
    else
      v_skip := true;
    end if;
    v_action := 'users.changed';
  elsif TG_TABLE_NAME = 'shops' then
    if TG_OP = 'UPDATE' and new.status is distinct from old.status then
      v_details := jsonb_build_object('field', 'status', 'old', old.status, 'new', new.status, 'reason', new.reason);
    elsif TG_OP = 'UPDATE' and new.reason is distinct from old.reason then
      v_details := jsonb_build_object('field', 'reason', 'old', old.reason, 'new', new.reason);
    else
      v_skip := true;
    end if;
    v_action := 'shops.changed';
  elsif TG_TABLE_NAME = 'products' then
    if TG_OP = 'UPDATE' and (new.status is distinct from old.status or new.price is distinct from old.price) then
      v_details := jsonb_build_object('old_status', old.status, 'new_status', new.status, 'old_price', old.price, 'new_price', new.price);
    else
      v_skip := true;
    end if;
    v_action := 'products.changed';
  else
    v_action := TG_TABLE_NAME || '.' || lower(TG_OP);
    v_details := jsonb_build_object('op', TG_OP);
  end if;

  if not v_skip then
    perform app.write_audit(v_actor, v_actor_kind, v_action, TG_TABLE_NAME, v_entity_id, v_details, null);
  end if;

  return coalesce(new, old);
end;
$$;
comment on function app.audit_row_change() is
  'Trigger ตรวจสอบการเปลี่ยนแปลงแถวสำคัญ ติดไว้กับ system_settings, users, shops, products, promo_codes';

drop trigger if exists audit_system_settings on public.system_settings;
create trigger audit_system_settings
after update on public.system_settings
for each row execute function app.audit_row_change();

drop trigger if exists audit_users on public.users;
create trigger audit_users
after update on public.users
for each row execute function app.audit_row_change();

drop trigger if exists audit_shops on public.shops;
create trigger audit_shops
after update on public.shops
for each row execute function app.audit_row_change();

drop trigger if exists audit_products on public.products;
create trigger audit_products
after update on public.products
for each row execute function app.audit_row_change();

drop trigger if exists audit_promo_codes on public.promo_codes;
create trigger audit_promo_codes
after insert or update or delete on public.promo_codes
for each row execute function app.audit_row_change();


-- ----------------------------------------------------------------------------
-- 9) svc_rate_limit_hit (C.1) — service role เท่านั้น
-- ----------------------------------------------------------------------------

create or replace function public.svc_rate_limit_hit(p_bucket text, p_window_seconds integer, p_max integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_window_start timestamptz;
  v_count integer;
begin
  v_window_start := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);

  insert into private.rate_limits (bucket, window_start, count)
  values (p_bucket, v_window_start, 1)
  on conflict (bucket, window_start)
  do update set count = private.rate_limits.count + 1
  returning count into v_count;

  return v_count <= p_max;
end;
$$;
comment on function public.svc_rate_limit_hit(text, integer, integer) is
  'true = อนุญาต (ยังไม่เกินโควตา), false = เกินโควตาแล้ว; เพิ่มตัวนับทุกครั้งที่เรียก (fixed window ตาม p_window_seconds)';

revoke execute on function public.svc_rate_limit_hit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.svc_rate_limit_hit(text, integer, integer) to service_role;

-- ----------------------------------------------------------------------------
-- 10) svc_revoke_user_sessions (B.4, E.2) — service role เท่านั้น
--     VERIFY: สิทธิ์ลบแถวใน auth.sessions จาก SECURITY DEFINER function
-- ----------------------------------------------------------------------------

create or replace function public.svc_revoke_user_sessions(p_auth_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  delete from private.auth_sessions_2fa where auth_user_id = p_auth_user_id;

  delete from auth.sessions where user_id = p_auth_user_id;
  get diagnostics v_count = row_count;

  return jsonb_build_object('revoked', v_count);
end;
$$;
comment on function public.svc_revoke_user_sessions(uuid) is
  'เพิกถอนเซสชันทั้งหมดของผู้ใช้ (ลบ auth.sessions + private.auth_sessions_2fa) ใช้ตอนระงับผู้ใช้/เปลี่ยนรหัสผ่าน/sign out ทุกที่';

revoke execute on function public.svc_revoke_user_sessions(uuid) from public, anon, authenticated;
grant execute on function public.svc_revoke_user_sessions(uuid) to service_role;

-- ----------------------------------------------------------------------------
-- 10.5) Service-only wrapper RPC สำหรับ private.auth_challenges /
--       private.auth_sessions_2fa — เรียกจาก auth-flow Edge Function เท่านั้น
--       (จำเป็นเพราะ schema "private" ไม่ถูก expose ผ่าน PostgREST เลย แม้แต่
--       service_role ก็ไม่สามารถ .from('auth_challenges') ได้ตรง ๆ ต้องผ่าน
--       RPC ในสคีมา public เท่านั้น — เป็นฟังก์ชันภายในของ BE-1 ไม่ใช่ส่วนหนึ่ง
--       ของ contract คงที่ใน B.2/E.6 แต่จำเป็นต่อการทำงานของ auth-flow)
-- ----------------------------------------------------------------------------

create or replace function public.svc_challenge_create(
  p_auth_user_id uuid,
  p_purpose text,
  p_email text default null,
  p_ip inet default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_expires timestamptz;
begin
  insert into private.auth_challenges (auth_user_id, purpose, status, email, ip)
  values (p_auth_user_id, p_purpose, 'pending', p_email, p_ip)
  returning id, expires_at into v_id, v_expires;

  return jsonb_build_object('id', v_id, 'expires_at', v_expires);
end;
$$;
comment on function public.svc_challenge_create(uuid, text, text, inet) is 'สร้าง challenge ใน private.auth_challenges (service only) — ใช้โดย auth-flow';

create or replace function public.svc_challenge_get(p_id uuid)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', id,
    'auth_user_id', auth_user_id,
    'purpose', purpose,
    'status', status,
    'email', email,
    'otp_sends', otp_sends,
    'last_otp_sent_at', last_otp_sent_at,
    'created_at', created_at,
    'expires_at', expires_at,
    'completed_session_id', completed_session_id
  )
  from private.auth_challenges
  where id = p_id;
$$;
comment on function public.svc_challenge_get(uuid) is 'อ่าน challenge จาก private.auth_challenges เป็น jsonb (null ถ้าไม่พบ) — ใช้โดย auth-flow';

create or replace function public.svc_challenge_update(p_id uuid, p_patch jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update private.auth_challenges set
    status = coalesce(p_patch ->> 'status', status),
    purpose = coalesce(p_patch ->> 'purpose', purpose),
    email = coalesce(p_patch ->> 'email', email),
    otp_sends = coalesce((p_patch ->> 'otp_sends')::int, otp_sends),
    last_otp_sent_at = coalesce((p_patch ->> 'last_otp_sent_at')::timestamptz, last_otp_sent_at),
    completed_session_id = coalesce((p_patch ->> 'completed_session_id')::uuid, completed_session_id)
  where id = p_id;
end;
$$;
comment on function public.svc_challenge_update(uuid, jsonb) is 'แก้ไข challenge แบบ partial patch (jsonb) ใน private.auth_challenges — ใช้โดย auth-flow';

create or replace function public.svc_2fa_session_bind(
  p_session_id uuid,
  p_auth_user_id uuid,
  p_method text,
  p_ip inet default null,
  p_user_agent text default null
) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into private.auth_sessions_2fa (session_id, auth_user_id, method, ip, user_agent)
  values (p_session_id, p_auth_user_id, p_method, p_ip, p_user_agent)
  on conflict (session_id) do nothing;
end;
$$;
comment on function public.svc_2fa_session_bind(uuid, uuid, text, inet, text) is 'บันทึกว่าเซสชันนี้ผ่าน 2FA แล้ว (insert ลง private.auth_sessions_2fa) — ใช้โดย auth-flow เท่านั้น';

create or replace function public.svc_2fa_session_exists(p_session_id uuid)
returns boolean
language sql
security definer
set search_path = ''
as $$
  select exists (select 1 from private.auth_sessions_2fa where session_id = p_session_id);
$$;
comment on function public.svc_2fa_session_exists(uuid) is 'ตรวจว่าเซสชันนี้ผ่าน 2FA ไปแล้วหรือยัง (ใช้ทำ idempotency ใน signup_complete)';

revoke execute on function public.svc_challenge_create(uuid, text, text, inet) from public, anon, authenticated;
revoke execute on function public.svc_challenge_get(uuid) from public, anon, authenticated;
revoke execute on function public.svc_challenge_update(uuid, jsonb) from public, anon, authenticated;
revoke execute on function public.svc_2fa_session_bind(uuid, uuid, text, inet, text) from public, anon, authenticated;
revoke execute on function public.svc_2fa_session_exists(uuid) from public, anon, authenticated;
grant execute on function public.svc_challenge_create(uuid, text, text, inet) to service_role;
grant execute on function public.svc_challenge_get(uuid) to service_role;
grant execute on function public.svc_challenge_update(uuid, jsonb) to service_role;
grant execute on function public.svc_2fa_session_bind(uuid, uuid, text, inet, text) to service_role;
grant execute on function public.svc_2fa_session_exists(uuid) to service_role;


-- ----------------------------------------------------------------------------
-- 9b) svc_resolve_login_identifier (V2 security_hardening §1) — exact match เท่านั้น
-- ----------------------------------------------------------------------------


create or replace function public.svc_resolve_login_identifier(p_identifier text)
returns table (
  id integer,
  auth_user_id uuid,
  username text,
  email text,
  status text,
  level text,
  legacy_needs_email boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select u.id, u.auth_user_id, u.username::text, u.email::text, u.status, u.level::text, u.legacy_needs_email
  from public.users u
  where u.auth_user_id is not null
    and (lower(u.username) = lower(p_identifier) or lower(u.email) = lower(p_identifier))
  limit 1;
$$;
comment on function public.svc_resolve_login_identifier(text) is
  'แปลง identifier (username หรือ email) เป็นผู้ใช้แบบ exact match (case-insensitive) เท่านั้น — ไม่รับรูปแบบ pattern/wildcard ใด ๆ เพื่อป้องกัน filter injection; ใช้โดย auth-flow เท่านั้น';

revoke all on function public.svc_resolve_login_identifier(text) from public, anon, authenticated;
grant execute on function public.svc_resolve_login_identifier(text) to service_role;


-- ----------------------------------------------------------------------------
-- 9c) revoke execute write_audit (V2 security_hardening §5)
-- ----------------------------------------------------------------------------

revoke execute on function app.write_audit(integer, text, text, text, text, jsonb, inet) from public, anon, authenticated;


-- ----------------------------------------------------------------------------
-- 9d) svc_rate_limit_cleanup (V2 ratelimit_cleanup — ฟังก์ชันเท่านั้น; cron อยู่ใน WP-4 …000600)
-- ----------------------------------------------------------------------------



create or replace function public.svc_rate_limit_cleanup()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deleted integer;
begin
  delete from private.rate_limits
   where window_start < now() - interval '1 day';
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

comment on function public.svc_rate_limit_cleanup() is
  'ลบแถว rate limit ที่หมดอายุแล้ว (window_start เก่ากว่า 1 วัน) คืนจำนวนแถวที่ลบ (service_role only; cron plk_rate_limit_cleanup เรียกทุกชั่วโมง)';

revoke all on function public.svc_rate_limit_cleanup() from public, anon, authenticated;
grant execute on function public.svc_rate_limit_cleanup() to service_role;


-- ----------------------------------------------------------------------------
-- 11) get_my_profile() — ปรับจาก V2: ตัด wallet_balance/needs_consent,
--     level อาจเป็น staff, เพิ่ม has_bank_account, ใช้ app.require_user() (28000)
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
    )
  )
  into v_result
  from public.users u
  where u.id = v_uid;

  return v_result;
end;
$$;
comment on function public.get_my_profile() is 'คืนโปรไฟล์ของผู้เรียก — ต้องเป็นเซสชันที่ผ่าน 2FA แล้วเท่านั้น (ไม่ผ่าน => 28000)';

revoke all on function public.get_my_profile() from public, anon;
grant execute on function public.get_my_profile() to authenticated;

-- ----------------------------------------------------------------------------
-- 12) audit ของบัญชีธนาคาร (B.2 / C.1 แถว 9): บันทึกเฉพาะ bank_code และเลขท้าย 4 หลัก
--     ห้ามบันทึกเลขบัญชีเต็ม
-- ----------------------------------------------------------------------------

create or replace function app.audit_bank_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor integer := app.current_user_id();
begin
  perform app.write_audit(
    v_actor,
    case when v_actor is not null then 'user' else 'service' end,
    'bank_account.changed',
    'user_bank_accounts',
    new.user_id::text,
    jsonb_build_object(
      'op', tg_op,
      'old_bank_code', case when tg_op = 'UPDATE' then old.bank_code end,
      'new_bank_code', new.bank_code,
      'old_last4', case when tg_op = 'UPDATE' then right(old.account_no, 4) end,
      'new_last4', right(new.account_no, 4)
    ),
    null
  );
  return new;
end;
$$;
comment on function app.audit_bank_change() is 'Trigger AFTER INSERT/UPDATE ON public.user_bank_accounts: บันทึก bank.changed (bank_code + เลขท้าย 4 หลักเท่านั้น)';

drop trigger if exists audit_user_bank_accounts on public.user_bank_accounts;
create trigger audit_user_bank_accounts
after insert or update on public.user_bank_accounts
for each row execute function app.audit_bank_change();

-- ----------------------------------------------------------------------------
-- 13) Helper ฝั่ง identity: username / staff / require_* (B.4)
-- ----------------------------------------------------------------------------

create or replace function app.current_username()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select u.username::text
  from public.users u
  where u.id = app.current_user_id();
$$;
comment on function app.current_username() is 'username ของผู้เรียก (ผ่าน 2FA + active) หรือ null — ใช้เป็นคีย์ผู้ขาย (products.added_by, orders.seller_username)';

create or replace function app.is_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.users u
    where u.id = app.current_user_id()
      and u.level::text in ('staff', 'admin')
  );
$$;
comment on function app.is_staff() is 'true เมื่อผู้เรียกมี level staff หรือ admin (เทียบผ่าน ::text เพราะ enum staff ถูกเพิ่มในไฟล์ก่อนหน้า)';

create or replace function app.require_user()
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid integer := app.current_user_id();
begin
  if v_uid is null then
    raise exception using errcode = '28000', message = 'กรุณาเข้าสู่ระบบ', detail = 'NOT_AUTHENTICATED';
  end if;
  return v_uid;
end;
$$;
comment on function app.require_user() is 'คืน id ผู้เรียก หรือ 28000 NOT_AUTHENTICATED (ไม่ได้ elevate 2FA / suspended / anon)';

create or replace function app.require_staff()
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid integer := app.require_user();
  v_username text;
  v_level text;
begin
  select u.username::text, u.level::text into v_username, v_level
  from public.users u where u.id = v_uid;

  if v_level not in ('staff', 'admin') then
    raise exception using errcode = '42501',
      message = 'เฉพาะเจ้าหน้าที่หรือผู้ดูแลระบบเท่านั้นที่ทำรายการนี้ได้',
      detail = 'FORBIDDEN';
  end if;
  return v_username;
end;
$$;
comment on function app.require_staff() is 'ต้องเป็น staff หรือ admin; คืน username (42501 FORBIDDEN ถ้าไม่ใช่)';

create or replace function app.require_admin()
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid integer := app.require_user();
  v_username text;
  v_level text;
begin
  select u.username::text, u.level::text into v_username, v_level
  from public.users u where u.id = v_uid;

  if v_level is distinct from 'admin' then
    raise exception using errcode = '42501',
      message = 'เฉพาะผู้ดูแลระบบเท่านั้นที่ทำรายการนี้ได้',
      detail = 'FORBIDDEN';
  end if;
  return v_username;
end;
$$;
comment on function app.require_admin() is 'ต้องเป็น admin; คืน username (42501 FORBIDDEN ถ้าไม่ใช่)';

-- ----------------------------------------------------------------------------
-- 14) Trusted devices (Q2): private.trusted_devices — เก็บเฉพาะ SHA-256 hash
-- ----------------------------------------------------------------------------

create table if not exists private.trusted_devices (
  id uuid primary key default gen_random_uuid(),
  user_id integer not null references public.users(id) on delete cascade,
  device_hash text not null check (device_hash ~ '^[0-9a-f]{64}$'),
  label text,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  expires_at timestamptz not null default (now() + interval '30 days'),
  revoked_at timestamptz,
  constraint trusted_devices_device_hash_key unique (device_hash)
);
create index if not exists trusted_devices_user_idx on private.trusted_devices (user_id);
comment on table private.trusted_devices is
  'อุปกรณ์ที่เชื่อถือได้ (ข้าม OTP ได้ 30 วันจาก created_at) เก็บเฉพาะ SHA-256 ของ device secret — ห้ามเก็บค่าดิบ';

create or replace function public.svc_trusted_device_issue(
  p_user_id integer,
  p_device_hash text,
  p_label text default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_expires timestamptz;
begin
  if p_device_hash is null or p_device_hash !~ '^[0-9a-f]{64}$' then
    raise exception using errcode = '22023', message = 'รูปแบบอุปกรณ์ที่เชื่อถือไม่ถูกต้อง', detail = 'INVALID_DEVICE_HASH';
  end if;

  if not exists (select 1 from public.users u where u.id = p_user_id and u.status = 'active') then
    raise exception using errcode = 'P0002', message = 'ไม่พบผู้ใช้', detail = 'USER_NOT_FOUND';
  end if;

  insert into private.trusted_devices (user_id, device_hash, label, created_at, expires_at)
  values (p_user_id, p_device_hash, left(nullif(p_label, ''), 100), now(), now() + interval '30 days')
  returning id, expires_at into v_id, v_expires;

  return jsonb_build_object('device_id', v_id, 'expires_at', v_expires);
end;
$$;
comment on function public.svc_trusted_device_issue(integer, text, text) is
  'ออกอุปกรณ์ที่เชื่อถือ (service only) รับ hash ของ secret; หมดอายุ 30 วันจากวันที่สร้าง';

create or replace function public.svc_trusted_device_verify(p_user_id integer, p_device_hash text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p_device_hash is null or p_device_hash !~ '^[0-9a-f]{64}$' then
    return null;
  end if;

  select d.id into v_id
  from private.trusted_devices d
  join public.users u on u.id = d.user_id
  where d.user_id = p_user_id
    and d.device_hash = p_device_hash
    and d.revoked_at is null
    and d.expires_at > now()
    and u.status = 'active'
  for update of d;

  if v_id is null then
    return null;
  end if;

  update private.trusted_devices set last_used_at = now() where id = v_id;
  return v_id;
end;
$$;
comment on function public.svc_trusted_device_verify(integer, text) is
  'ตรวจ device hash ของผู้ใช้ (service only): คืน device_id ถ้าใช้ได้ มิฉะนั้น null; อัปเดต last_used_at (hard expiry ไม่เลื่อน)';

create or replace function public.svc_trusted_device_list(p_user_id integer)
returns table (
  device_id uuid,
  label text,
  created_at timestamptz,
  last_used_at timestamptz,
  expires_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select d.id, d.label, d.created_at, d.last_used_at, d.expires_at
  from private.trusted_devices d
  where d.user_id = p_user_id
    and d.revoked_at is null
    and d.expires_at > now()
  order by d.created_at desc;
$$;
comment on function public.svc_trusted_device_list(integer) is 'รายการอุปกรณ์ที่เชื่อถืออยู่ของผู้ใช้ (service only)';

create or replace function public.svc_trusted_device_revoke(p_user_id integer, p_device_id uuid)
returns boolean
language sql
security definer
set search_path = ''
as $$
  with r as (
    update private.trusted_devices d
       set revoked_at = now()
     where d.id = p_device_id
       and d.user_id = p_user_id
       and d.revoked_at is null
    returning 1
  )
  select exists (select 1 from r);
$$;
comment on function public.svc_trusted_device_revoke(integer, uuid) is 'เพิกถอนอุปกรณ์ที่เชื่อถือ 1 เครื่อง (ต้องเป็นของ user นั้น) คืน true ถ้ามีการเพิกถอน (service only)';

create or replace function public.svc_trusted_device_revoke_all(p_user_id integer)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  update private.trusted_devices
     set revoked_at = now()
   where user_id = p_user_id
     and revoked_at is null;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
comment on function public.svc_trusted_device_revoke_all(integer) is 'เพิกถอนอุปกรณ์ที่เชื่อถือทั้งหมดของผู้ใช้ (ใช้ตอน reset รหัส / ออกจากระบบทุกอุปกรณ์) คืนจำนวนที่เพิกถอน (service only)';

-- ----------------------------------------------------------------------------
-- 15) Step-up grants (Q6): private.step_up_grants — ใช้ครั้งเดียว อายุ 10 นาที
-- ----------------------------------------------------------------------------

create table if not exists private.step_up_grants (
  id uuid primary key default gen_random_uuid(),
  user_id integer not null references public.users(id) on delete cascade,
  purpose text not null check (purpose in ('bank_account', 'email_change')),
  granted_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '10 minutes'),
  used_at timestamptz,
  session_id uuid
);
-- grant ผูกกับ session (JWT session_id) ที่ยืนยัน OTP: ใช้ได้เฉพาะ session เดียวกันเท่านั้น
alter table private.step_up_grants add column if not exists session_id uuid;
create index if not exists step_up_grants_lookup_idx
  on private.step_up_grants (user_id, purpose, granted_at desc)
  where used_at is null;
comment on table private.step_up_grants is
  'ใบยืนยัน OTP ซ้ำ (step-up) ก่อนทำรายการเสี่ยง: ใช้ได้ครั้งเดียวภายใน 10 นาที — ตรวจและใช้ผ่าน app.require_step_up';

-- ลบ overload เดิมที่ไม่ผูก session (ทำซ้ำได้)
drop function if exists public.svc_step_up_grant(integer, text);

create or replace function public.svc_step_up_grant(p_user_id integer, p_purpose text, p_session_id uuid)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_expires timestamptz := now() + interval '10 minutes';
begin
  if p_purpose not in ('bank_account', 'email_change') then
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
comment on function public.svc_step_up_grant(integer, text, uuid) is 'ออกใบยืนยัน step-up ผูกกับ session ที่ยืนยัน OTP (service only) อายุ 10 นาที; คืนเวลาหมดอายุ';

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
  if p_purpose not in ('bank_account', 'email_change') then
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
comment on function app.require_step_up(text) is 'ตรวจและใช้ step-up grant (ครั้งเดียว, 10 นาที, ผูกกับ session ปัจจุบัน) ของผู้เรียก; ไม่มี => P0001 STEP_UP_REQUIRED';

-- ----------------------------------------------------------------------------
-- 16) session user สำหรับ Express / Edge (service only) — predicate เดียวกับ
--     app.current_user_id() แต่รับ id มาเป็นพารามิเตอร์
-- ----------------------------------------------------------------------------

create or replace function public.svc_session_user(p_auth_user_id uuid, p_session_id uuid)
returns table (user_id integer, username text, level text)
language sql
stable
security definer
set search_path = ''
as $$
  select u.id, u.username::text, u.level::text
  from public.users u
  where u.auth_user_id = p_auth_user_id
    and u.status = 'active'
    and exists (
      select 1
      from private.auth_sessions_2fa s
      join auth.sessions a on a.id = s.session_id
      where s.session_id = p_session_id
        and s.auth_user_id = p_auth_user_id
    );
$$;
comment on function public.svc_session_user(uuid, uuid) is 'คืนผู้ใช้ของเซสชัน 2FA (0 แถว = ไม่ผ่าน/ถูกเพิกถอน/ถูกระงับ) — service only (Express, Edge)';

-- ----------------------------------------------------------------------------
-- 17) Grants (B.4 / C.2)
-- ----------------------------------------------------------------------------

-- helper ที่ policy/RLS เรียกโดยตรง
grant execute on function app.current_username() to anon, authenticated;
grant execute on function app.is_staff() to anon, authenticated;
grant execute on function app.can_view_order(integer) to anon, authenticated;

-- require_* / step-up: authenticated เท่านั้น
revoke all on function app.require_user() from public, anon;
revoke all on function app.require_staff() from public, anon;
revoke all on function app.require_admin() from public, anon;
revoke all on function app.require_step_up(text) from public, anon;
grant execute on function app.require_user() to authenticated;
grant execute on function app.require_staff() to authenticated;
grant execute on function app.require_admin() to authenticated;
grant execute on function app.require_step_up(text) to authenticated;

-- ตารางใน schema private: ไม่มีสิทธิ์ให้ client role
revoke all on table private.trusted_devices from public, anon, authenticated;
revoke all on table private.step_up_grants from public, anon, authenticated;

-- service-only functions ใหม่
revoke all on function public.svc_session_user(uuid, uuid) from public, anon, authenticated;
grant execute on function public.svc_session_user(uuid, uuid) to service_role;

revoke all on function public.svc_trusted_device_issue(integer, text, text) from public, anon, authenticated;
revoke all on function public.svc_trusted_device_verify(integer, text) from public, anon, authenticated;
revoke all on function public.svc_trusted_device_list(integer) from public, anon, authenticated;
revoke all on function public.svc_trusted_device_revoke(integer, uuid) from public, anon, authenticated;
revoke all on function public.svc_trusted_device_revoke_all(integer) from public, anon, authenticated;
grant execute on function public.svc_trusted_device_issue(integer, text, text) to service_role;
grant execute on function public.svc_trusted_device_verify(integer, text) to service_role;
grant execute on function public.svc_trusted_device_list(integer) to service_role;
grant execute on function public.svc_trusted_device_revoke(integer, uuid) to service_role;
grant execute on function public.svc_trusted_device_revoke_all(integer) to service_role;

revoke all on function public.svc_step_up_grant(integer, text, uuid) from public, anon, authenticated;
grant execute on function public.svc_step_up_grant(integer, text, uuid) to service_role;

-- ----------------------------------------------------------------------------
-- 17b) CHECK ของตารางที่มีอยู่แล้ว: ทำซ้ำได้ (drop + add) ให้ตรงกับนิยามใหม่
-- ----------------------------------------------------------------------------

alter table private.auth_sessions_2fa drop constraint if exists auth_sessions_2fa_method_check;
alter table private.auth_sessions_2fa add constraint auth_sessions_2fa_method_check
  check (method in ('login_otp', 'signup_otp', 'trusted_device'));

alter table private.auth_challenges drop constraint if exists auth_challenges_purpose_check;
alter table private.auth_challenges add constraint auth_challenges_purpose_check
  check (purpose in ('login', 'legacy_email', 'step_up_bank_account', 'step_up_email_change', 'change_email'));

-- ----------------------------------------------------------------------------
-- 17c) svc_step_up_consume (service only) — ใช้ให้ auth-flow (change_email)
--      คืน true ถ้าใช้ grant ใบล่าสุดที่ยังไม่ใช้และยังไม่หมดอายุได้ มิฉะนั้น false
-- ----------------------------------------------------------------------------

-- ลบ overload เดิมที่ไม่ผูก session (ทำซ้ำได้)
drop function if exists public.svc_step_up_consume(integer, text);

create or replace function public.svc_step_up_consume(p_user_id integer, p_purpose text, p_session_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_grant_id uuid;
begin
  if p_purpose not in ('bank_account', 'email_change') then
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
comment on function public.svc_step_up_consume(integer, text, uuid) is 'ใช้ step-up grant ใบล่าสุดของผู้ใช้ที่ผูกกับ session นี้ (ครั้งเดียว, 10 นาที) คืน true/false (service only)';

revoke all on function public.svc_step_up_consume(integer, text, uuid) from public, anon, authenticated;
grant execute on function public.svc_step_up_consume(integer, text, uuid) to service_role;

-- ----------------------------------------------------------------------------
-- 18) wallet_transactions (Q8): admin เท่านั้นอ่านได้ (ประวัติเก่า, ไม่มีเจ้าของเข้าถึง)
-- ----------------------------------------------------------------------------

alter table public.wallet_transactions enable row level security;
revoke all on table public.wallet_transactions from anon, authenticated;
grant select on table public.wallet_transactions to authenticated;

drop policy if exists wallet_transactions_select_admin on public.wallet_transactions;
create policy wallet_transactions_select_admin on public.wallet_transactions
  for select to authenticated
  using ((select app.is_admin()));

comment on table public.wallet_transactions is 'ประวัติกระเป๋าเงินเดิม (ยกเลิกระบบ wallet แล้ว) — อ่านได้เฉพาะ admin (Q8)';

commit;
