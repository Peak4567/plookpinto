-- ============================================================================
-- Migration: 20261210000200_disable_otp_temporarily.sql
-- Purpose:   Temporarily disable OTP / 2FA / step-up verification across DB
--            RPCs and RLS helpers (original OTP logic is preserved in comments
--            so it can be re-enabled later).
-- ============================================================================

-- 1) Allow any valid Supabase Auth session without requiring private.auth_sessions_2fa
CREATE OR REPLACE FUNCTION app.is_2fa_session()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  /* [OTP DISABLED TEMPORARILY] Original 2FA session check:
  select exists (
    select 1
    from private.auth_sessions_2fa s
    join auth.sessions a on a.id = s.session_id
    where s.session_id = app.session_id()
      and s.auth_user_id = auth.uid()
  );
  */
  select exists (
    select 1
    from auth.sessions a
    where a.id = app.session_id()
      and a.user_id = auth.uid()
  );
$function$;

-- 2) Allow backend JWT session resolution without private.auth_sessions_2fa
CREATE OR REPLACE FUNCTION public.svc_session_user(p_auth_user_id uuid, p_session_id uuid)
 RETURNS TABLE(user_id integer, username text, level text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select u.id, u.username::text, u.level::text
  from public.users u
  where u.auth_user_id = p_auth_user_id
    and u.status = 'active'
    and exists (
      /* [OTP DISABLED TEMPORARILY] Original 2FA session check:
      select 1
      from private.auth_sessions_2fa s
      join auth.sessions a on a.id = s.session_id
      where s.session_id = p_session_id
        and s.auth_user_id = p_auth_user_id
      */
      select 1
      from auth.sessions a
      where a.id = p_session_id
        and a.user_id = p_auth_user_id
    );
$function$;

-- 3) Bypass step-up OTP grant requirement for phone_change / bank_account / email_change
CREATE OR REPLACE FUNCTION app.require_step_up(p_purpose text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid integer := app.require_user();
  -- v_grant_id uuid;
begin
  if p_purpose not in ('bank_account', 'email_change', 'phone_change') then
    raise exception using errcode = '22023', message = 'ประเภทการยืนยันตัวตนไม่ถูกต้อง', detail = 'INVALID_PURPOSE';
  end if;

  /* [OTP DISABLED TEMPORARILY] Original step-up OTP grant enforcement:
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
  */
  return v_uid;
end;
$function$;

-- 4) Direct email change RPC without OTP (updates both auth.users and public.users)
CREATE OR REPLACE FUNCTION public.change_my_email(p_new_email text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid integer := app.require_user();
  v_auth_uid uuid;
  v_email text := lower(btrim(coalesce(p_new_email, '')));
begin
  if v_email = '' or v_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'รูปแบบอีเมลไม่ถูกต้อง'
      using errcode = '22023', detail = 'VALIDATION_ERROR';
  end if;

  select u.auth_user_id into v_auth_uid
  from public.users u
  where u.id = v_uid;

  if v_auth_uid is null then
    raise exception 'ไม่พบบัญชีผู้ใช้'
      using errcode = 'P0001', detail = 'NOT_FOUND';
  end if;

  if exists (
    select 1 from public.users u
    where lower(u.email) = v_email and u.id <> v_uid
  ) or exists (
    select 1 from auth.users a
    where lower(a.email) = v_email and a.id <> v_auth_uid
  ) then
    raise exception 'อีเมลนี้ถูกใช้งานแล้ว'
      using errcode = 'P0001', detail = 'EMAIL_TAKEN';
  end if;

  update auth.users
  set email = v_email,
      email_confirmed_at = coalesce(email_confirmed_at, now()),
      updated_at = now()
  where id = v_auth_uid;

  update auth.identities
  set identity_data = jsonb_set(coalesce(identity_data, '{}'::jsonb), '{email}', to_jsonb(v_email), true),
      updated_at = now()
  where user_id = v_auth_uid and provider = 'email';

  update public.users
  set email = v_email,
      email_verified_at = now(),
      updated_at = now()
  where id = v_uid;

  return jsonb_build_object('email', v_email);
end;
$function$;

REVOKE ALL ON FUNCTION public.change_my_email(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.change_my_email(text) TO authenticated;
