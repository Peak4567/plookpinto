-- ============================================================================
-- Migration: foundation
-- Phase: E (ปลอดภัยกับแอปเดิมที่ยังใช้งานอยู่)
-- Owner: BE-1
-- วันที่: 2026-10-10
--
-- สร้างโครงสร้างพื้นฐานทั้งหมดสำหรับระบบ auth แบบใหม่ (2FA ด้วย OTP อีเมล),
-- audit log, rate limit, Vault wrapper, และ RPC พื้นฐานที่ระบุใน
-- DESIGN-V2.md ส่วน B.2, B.6, C.1, C.2, C.3, E.2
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
  method text not null check (method in ('login_otp', 'signup_otp')),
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
  purpose text not null check (purpose in ('login', 'legacy_email')),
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

-- หมายเหตุ (deviation): app.can_view_order ใช้ภาษา plpgsql (ไม่ใช่ sql) โดยตั้งใจ
-- เพราะอ้างถึง public.order_items.shop_id ซึ่งถูกเพิ่มใน migration #4/#5
-- (เจ้าของ BE-2) ที่รันหลังไฟล์นี้ — ฟังก์ชัน plpgsql ไม่ตรวจสอบคอลัมน์ที่อ้างถึง
-- ณ เวลาสร้างฟังก์ชัน (ต่างจาก language sql) จึงสร้างในไฟล์นี้ได้โดยไม่ error
-- และจะทำงานถูกต้องเมื่อ migration ทั้งหมดถูกรันครบก่อนเปิดใช้งานจริง
create or replace function app.can_view_order(p_order_id integer)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid integer := app.current_user_id();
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

  if exists (
    select 1 from public.order_items oi
    where oi.order_id = p_order_id
      and oi.shop_id = app.my_shop_id_any()
      and app.my_shop_id_any() is not null
  ) then
    return true;
  end if;

  return false;
end;
$$;
comment on function app.can_view_order(integer) is 'true เมื่อผู้เรียกเป็นผู้ซื้อของออเดอร์ หรือเป็นผู้ขายที่มีสินค้าอยู่ในออเดอร์นั้น หรือเป็นแอดมิน';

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
    elsif TG_OP = 'UPDATE' and new.wallet_balance is distinct from old.wallet_balance then
      v_details := jsonb_build_object('field', 'wallet_balance', 'old', old.wallet_balance, 'new', new.wallet_balance);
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
  'Trigger ตรวจสอบการเปลี่ยนแปลงแถวสำคัญ ติดไว้กับ system_settings, users, shops, products, promo_codes (และ payment_settings/carriers/ai_settings โดย BE-2/3/4)';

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
-- 8) Secrets wrappers บน Supabase Vault (A.1, E.6) — service_role เท่านั้น
--    VERIFY: ชื่อฟังก์ชัน/พารามิเตอร์ของ vault.create_secret / vault.update_secret
--    อาจต่างกันตามเวอร์ชัน Vault ของโปรเจกต์ ถ้า Vault ใช้ไม่ได้บนโปรเจกต์จริง
--    ให้สลับไปใช้ fallback private.app_secrets (ดู A.1) โดยคง signature เดิม
-- ----------------------------------------------------------------------------

create or replace function public.svc_secret_set(p_name text, p_value text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if p_name !~ '^plk\.[a-z0-9_.]+$' then
    raise exception 'INVALID_SECRET_NAME';
  end if;

  select id into v_id from vault.secrets where name = p_name;

  if v_id is null then
    if p_value is null or p_value = '' then
      return;
    end if;
    perform vault.create_secret(p_value, p_name);
  else
    if p_value is null or p_value = '' then
      delete from vault.secrets where id = v_id;
    else
      perform vault.update_secret(v_id, p_value);
    end if;
  end if;
end;
$$;
comment on function public.svc_secret_set(text, text) is 'ตั้งค่า/ลบ secret ใน Vault (ค่าว่าง = ลบ); ชื่อต้องเป็นรูปแบบ plk.xxx เท่านั้น';

create or replace function public.svc_secret_get(p_name text)
returns text
language sql
security definer
set search_path = ''
as $$
  select decrypted_secret from vault.decrypted_secrets where name = p_name;
$$;
comment on function public.svc_secret_get(text) is 'อ่านค่า secret ที่ถอดรหัสแล้วจาก Vault — เรียกจาก service role เท่านั้น ห้ามส่งค่านี้ออกไปยัง client';

create or replace function public.svc_secret_status(p_name text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_value text;
  v_updated timestamptz;
begin
  select decrypted_secret, updated_at into v_value, v_updated
  from vault.decrypted_secrets where name = p_name;

  if v_value is null then
    return jsonb_build_object('is_set', false, 'last4', null, 'updated_at', null);
  end if;

  return jsonb_build_object('is_set', true, 'last4', right(v_value, 4), 'updated_at', v_updated);
end;
$$;
comment on function public.svc_secret_status(text) is 'คืนสถานะ secret แบบปลอดภัย (is_set, last4) โดยไม่เปิดเผยค่าเต็ม';

create or replace function public.svc_secret_delete(p_name text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from vault.secrets where name = p_name;
$$;
comment on function public.svc_secret_delete(text) is 'ลบ secret ออกจาก Vault ทั้งหมด';

revoke execute on function public.svc_secret_set(text, text) from public, anon, authenticated;
revoke execute on function public.svc_secret_get(text) from public, anon, authenticated;
revoke execute on function public.svc_secret_status(text) from public, anon, authenticated;
revoke execute on function public.svc_secret_delete(text) from public, anon, authenticated;
grant execute on function public.svc_secret_set(text, text) to service_role;
grant execute on function public.svc_secret_get(text) to service_role;
grant execute on function public.svc_secret_status(text) to service_role;
grant execute on function public.svc_secret_delete(text) to service_role;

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
-- 11) get_my_profile() (E.2)
-- ----------------------------------------------------------------------------

create or replace function public.get_my_profile()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid integer := app.current_user_id();
  v_result jsonb;
begin
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'NOT_AUTHENTICATED', detail = 'กรุณาเข้าสู่ระบบ';
  end if;

  select jsonb_build_object(
    'id', u.id,
    'username', u.username,
    'level', u.level,
    'status', u.status,
    'first_name', u.first_name,
    'last_name', u.last_name,
    'email', u.email,
    'phone', u.phone,
    'avatar_url', u.avatar_url,
    'wallet_balance', u.wallet_balance,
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
comment on function public.get_my_profile() is 'คืนโปรไฟล์ของผู้เรียก (Profile) — ต้องเป็นเซสชันที่ผ่าน 2FA แล้วเท่านั้น';

revoke all on function public.get_my_profile() from public;
grant execute on function public.get_my_profile() to authenticated;

-- ----------------------------------------------------------------------------
-- 12) system_settings: คอลัมน์ใหม่ (C.3) + get_public_settings() (E.2)
-- ----------------------------------------------------------------------------

alter table public.system_settings
  add column if not exists image_limit_enabled boolean not null default true,
  add column if not exists image_max_kb integer not null default 1024,
  add column if not exists image_max_dimension integer not null default 1600,
  add column if not exists image_jpeg_quality numeric(3, 2) not null default 0.80,
  add column if not exists payment_timeout_minutes integer not null default 30,
  add column if not exists payment_grace_minutes integer not null default 15,
  add column if not exists topup_min_amount numeric(12, 2) not null default 20,
  add column if not exists topup_max_amount numeric(12, 2) not null default 50000,
  add column if not exists refund_window_days integer not null default 7,
  add column if not exists ai_chat_enabled boolean not null default false;

comment on column public.system_settings.max_upload_size is 'เลิกใช้ ใช้ image_max_kb แทน';
comment on column public.system_settings.image_limit_enabled is 'เปิด/ปิดการจำกัดขนาดรูปสินค้า';
comment on column public.system_settings.image_max_kb is 'ขนาดไฟล์รูปสูงสุดเป็น KB หลังบีบอัด';
comment on column public.system_settings.image_max_dimension is 'ความกว้าง/ยาวสูงสุดของรูป (พิกเซล) ก่อนอัปโหลด';
comment on column public.system_settings.image_jpeg_quality is 'คุณภาพ JPEG ที่ใช้บีบอัด (0.30–1.00)';
comment on column public.system_settings.payment_timeout_minutes is 'เวลาหมดอายุ QR พร้อมเพย์/คำสั่งซื้อ (นาที)';
comment on column public.system_settings.payment_grace_minutes is 'เวลาผ่อนผันหลังหมดอายุก่อนยกเลิกจริง (นาที)';
comment on column public.system_settings.topup_min_amount is 'จำนวนเงินเติมขั้นต่ำ (บาท)';
comment on column public.system_settings.topup_max_amount is 'จำนวนเงินเติมสูงสุด (บาท)';
comment on column public.system_settings.refund_window_days is 'จำนวนวันหลังออเดอร์เสร็จสิ้นที่ยังขอคืนเงินได้';
comment on column public.system_settings.ai_chat_enabled is 'เปิด/ปิดฟีเจอร์แชตผู้ช่วย AI';

alter table public.system_settings drop constraint if exists system_settings_image_max_kb_chk;
alter table public.system_settings add constraint system_settings_image_max_kb_chk check (image_max_kb between 100 and 20480);

alter table public.system_settings drop constraint if exists system_settings_image_max_dimension_chk;
alter table public.system_settings add constraint system_settings_image_max_dimension_chk check (image_max_dimension between 320 and 4096);

alter table public.system_settings drop constraint if exists system_settings_image_jpeg_quality_chk;
alter table public.system_settings add constraint system_settings_image_jpeg_quality_chk check (image_jpeg_quality between 0.30 and 1.00);

alter table public.system_settings drop constraint if exists system_settings_payment_timeout_chk;
alter table public.system_settings add constraint system_settings_payment_timeout_chk check (payment_timeout_minutes between 5 and 1440);

alter table public.system_settings drop constraint if exists system_settings_payment_grace_chk;
alter table public.system_settings add constraint system_settings_payment_grace_chk check (payment_grace_minutes between 0 and 120);

alter table public.system_settings drop constraint if exists system_settings_topup_min_chk;
alter table public.system_settings add constraint system_settings_topup_min_chk check (topup_min_amount > 0);

alter table public.system_settings drop constraint if exists system_settings_topup_range_chk;
alter table public.system_settings add constraint system_settings_topup_range_chk check (topup_max_amount >= topup_min_amount);

alter table public.system_settings drop constraint if exists system_settings_refund_window_chk;
alter table public.system_settings add constraint system_settings_refund_window_chk check (refund_window_days between 0 and 90);

-- Trigger: ปรับ file_size_limit ของบัคเก็ต product-images ตามค่าที่แอดมินตั้ง
-- (ดูหมายเหตุ VERIFY ใน DESIGN-V2.md C.3 — ถ้า role migration ไม่มีสิทธิ์
-- update storage.buckets จะ raise warning และไม่ขัดขวางการบันทึก system_settings)
create or replace function app.apply_image_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update storage.buckets
     set file_size_limit = case when new.image_limit_enabled then new.image_max_kb * 1024 else 10485760 end
   where id = 'product-images';
  return new;
exception when others then
  raise warning 'apply_image_limit: ไม่สามารถอัปเดต storage.buckets ได้ (%) — ปรับขนาดจำกัดผ่าน Edge Function (service role) แทน ดู supabase/README-DB-TH.md', sqlerrm;
  return new;
end;
$$;
comment on function app.apply_image_limit() is 'Trigger AFTER UPDATE OF image_limit_enabled, image_max_kb ON system_settings: ปรับ storage.buckets.file_size_limit ของ product-images ให้ตรงกับค่าที่แอดมินตั้ง';

drop trigger if exists system_settings_apply_image_limit on public.system_settings;
create trigger system_settings_apply_image_limit
after update of image_limit_enabled, image_max_kb on public.system_settings
for each row execute function app.apply_image_limit();

-- get_public_settings(): ใช้ plpgsql + EXECUTE แบบ dynamic เพื่ออ่าน
-- public.payment_settings อย่างปลอดภัย เพราะตารางนั้นถูกสร้างใน migration #6
-- (เจ้าของ BE-3) ซึ่งรันหลังไฟล์นี้ — ถ้ายังไม่มีตาราง จะถือว่า promptpay
-- ปิดอยู่ (deviation เพื่อความปลอดภัยในการรัน migration ตามลำดับ)
create or replace function public.get_public_settings()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_promptpay_enabled boolean := false;
begin
  begin
    execute 'select promptpay_enabled from public.payment_settings where id = 1' into v_promptpay_enabled;
  exception when undefined_table then
    v_promptpay_enabled := false;
  end;

  return (
    select jsonb_build_object(
      'is_maintenance_mode', s.is_maintenance_mode,
      'allow_new_registrations', s.allow_new_registrations,
      'enable_cod', s.enable_cod,
      'image_limit', jsonb_build_object(
        'enabled', s.image_limit_enabled,
        'max_kb', s.image_max_kb,
        'max_dimension', s.image_max_dimension,
        'jpeg_quality', s.image_jpeg_quality
      ),
      'payment', jsonb_build_object(
        'promptpay_enabled', coalesce(v_promptpay_enabled, false),
        'timeout_minutes', s.payment_timeout_minutes,
        'topup_min', s.topup_min_amount,
        'topup_max', s.topup_max_amount
      ),
      'refund_window_days', s.refund_window_days,
      'ai_chat_enabled', s.ai_chat_enabled,
      'version', jsonb_build_object(
        'latest', s.latest_version,
        'min_supported', s.min_supported_version,
        'store_url', s.android_store_url,
        'message', s.update_message
      )
    )
    from public.system_settings s
    where s.id = 1
  );
end;
$$;
comment on function public.get_public_settings() is 'ค่าตั้งระบบที่ปลอดภัยสำหรับ client (anon/authenticated) ทั้งหมด — ไม่มีข้อมูลลับ';

revoke all on function public.get_public_settings() from public;
grant execute on function public.get_public_settings() to anon, authenticated;

-- ----------------------------------------------------------------------------
-- 13) create_ticket_v2 (E.2)
-- ----------------------------------------------------------------------------

create or replace function public.create_ticket_v2(p_type text, p_subject text, p_message text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid integer := app.current_user_id();
  v_id integer;
  v_ticket_no text;
begin
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'NOT_AUTHENTICATED', detail = 'กรุณาเข้าสู่ระบบ';
  end if;

  if p_subject is null or length(trim(p_subject)) < 3 or length(p_subject) > 255 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'หัวข้อไม่ถูกต้อง (3-255 ตัวอักษร)';
  end if;

  if p_message is null or length(trim(p_message)) < 3 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'รายละเอียดไม่ถูกต้อง';
  end if;

  insert into public.tickets (ticket_no, user_id, type, subject, message, status)
  values ('PENDING', v_uid, coalesce(p_type, 'other'), p_subject, p_message, 'open')
  returning id into v_id;

  v_ticket_no := 'TK' || to_char(now() at time zone 'Asia/Bangkok', 'YYMMDD') || '-' || lpad(v_id::text, 6, '0');

  update public.tickets set ticket_no = v_ticket_no where id = v_id;

  perform app.write_audit(v_uid, 'user', 'ticket.created', 'ticket', v_id::text, jsonb_build_object('type', p_type), null);

  return jsonb_build_object('id', v_id, 'ticket_no', v_ticket_no);
end;
$$;
comment on function public.create_ticket_v2(text, text, text) is 'สร้างตั๋วแจ้งปัญหา/ติดต่อแอดมิน (แทนที่ create_ticket เดิมหลัง cutover)';

revoke all on function public.create_ticket_v2(text, text, text) from public;
grant execute on function public.create_ticket_v2(text, text, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 14) Admin user RPCs (E.2: สถานะ/สิทธิ์ผู้ใช้)
-- ----------------------------------------------------------------------------

create or replace function public.admin_set_user_status(
  p_user_id integer,
  p_status text,
  p_reason text default null,
  p_reset_email boolean default false
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin integer := app.current_user_id();
  v_auth_user_id uuid;
begin
  if not app.is_admin() then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'ต้องเป็นผู้ดูแลระบบ';
  end if;

  if p_user_id = v_admin then
    raise exception using errcode = 'P0001', message = 'CANNOT_SUSPEND_SELF', detail = 'ไม่สามารถระงับบัญชีตัวเองได้';
  end if;

  if p_status not in ('active', 'suspended') then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'สถานะไม่ถูกต้อง';
  end if;

  if not exists (select 1 from public.users where id = p_user_id) then
    raise exception using errcode = 'P0001', message = 'NOT_FOUND', detail = 'ไม่พบผู้ใช้';
  end if;

  select auth_user_id into v_auth_user_id from public.users where id = p_user_id;

  update public.users
     set status = p_status,
         legacy_needs_email = case when p_reset_email then true else legacy_needs_email end
   where id = p_user_id;

  if p_status = 'suspended' and v_auth_user_id is not null then
    perform public.svc_revoke_user_sessions(v_auth_user_id);
  end if;

  perform app.write_audit(v_admin, 'admin', 'user.status_changed', 'user', p_user_id::text,
    jsonb_build_object('status', p_status, 'reason', p_reason, 'reset_email', p_reset_email), null);

  return jsonb_build_object('id', p_user_id, 'status', p_status);
end;
$$;
comment on function public.admin_set_user_status(integer, text, text, boolean) is
  'แอดมินระงับ/ปลดระงับผู้ใช้; ระงับ ⇒ เพิกถอนเซสชันทั้งหมดทันที; p_reset_email = true ⇒ บังคับให้เพิ่มอีเมลใหม่ครั้งถัดไปที่ล็อกอิน';

revoke all on function public.admin_set_user_status(integer, text, text, boolean) from public;
grant execute on function public.admin_set_user_status(integer, text, text, boolean) to authenticated;

create or replace function public.admin_set_user_level(p_user_id integer, p_level text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin integer := app.current_user_id();
begin
  if not app.is_admin() then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'ต้องเป็นผู้ดูแลระบบ';
  end if;

  if p_level not in ('user', 'admin') then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'สิทธิ์ไม่ถูกต้อง';
  end if;

  if p_user_id = v_admin and p_level <> 'admin' then
    raise exception using errcode = 'P0001', message = 'CANNOT_DEMOTE_SELF', detail = 'ไม่สามารถลดสิทธิ์ตัวเองได้';
  end if;

  if not exists (select 1 from public.users where id = p_user_id) then
    raise exception using errcode = 'P0001', message = 'NOT_FOUND', detail = 'ไม่พบผู้ใช้';
  end if;

  update public.users set level = p_level::public.user_level where id = p_user_id;

  perform app.write_audit(v_admin, 'admin', 'user.level_changed', 'user', p_user_id::text,
    jsonb_build_object('level', p_level), null);

  return jsonb_build_object('id', p_user_id, 'level', p_level);
end;
$$;
comment on function public.admin_set_user_level(integer, text) is 'แอดมินเปลี่ยนสิทธิ์ผู้ใช้ (user/admin) ห้ามลดสิทธิ์ตัวเอง';

revoke all on function public.admin_set_user_level(integer, text) from public;
grant execute on function public.admin_set_user_level(integer, text) to authenticated;

commit;
