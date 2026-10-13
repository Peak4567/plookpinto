-- ============================================================================
-- smoke_v3_00_fixtures.sql — V3 fixtures (BE-1). Runs FIRST among smoke_v3_*.
--
--   * user 4 'staff1' (level='staff') with auth user 44444444-…, session
--     aaaaaaaa-4444-…, and a 2FA row (same pattern as smoke.sql users 1–3)
--   * users 2 and 3 accept the CURRENT terms + privacy (user_consents), so the
--     V2 checkout tests keep passing once create_order_v2 requires consent.
--     Skipped with a notice when M2 (legal_consent) is not applied yet.
--   * system_settings: pickup + shipping enabled, weekends closed, no daily cap,
--     orders not paused (defaults of B.6)
--   * closed_dates emptied so date-dependent tests start from a known state
--
-- Each smoke file runs as one exec() call; this file has no assertions.
-- ============================================================================

reset role;
select set_config('request.jwt.claims', '', false);

do $$
declare
  v_auth_4 uuid := '44444444-4444-4444-4444-444444444444';
  v_sess_4 uuid := 'aaaaaaaa-4444-4444-4444-444444444444';
begin
  insert into public.users (id, username, password_hash, level, first_name, last_name, email, wallet_balance)
  values (4, 'staff1', '$2b$10$abcdefghijklmnopqrstuv', 'staff', 'Onsite', 'Staff', 'staff1@example.com', 0.00)
  on conflict (id) do nothing;

  -- raw_app_meta_data.legacy_user_id links the auth row to the existing users row
  -- (same mechanism as smoke.sql, see app.on_auth_user_created)
  insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
  values (v_auth_4, 'staff1@example.com', now(), jsonb_build_object('legacy_user_id', 4))
  on conflict (id) do nothing;

  update public.users set auth_user_id = v_auth_4 where id = 4;

  insert into auth.sessions (id, user_id) values (v_sess_4, v_auth_4)
  on conflict (id) do nothing;

  insert into private.auth_sessions_2fa (session_id, auth_user_id, method)
  values (v_sess_4, v_auth_4, 'login_otp')
  on conflict (session_id) do nothing;

  perform setval('public.users_id_seq', (select max(id) from public.users));
end;
$$;

do $$
begin
  if to_regclass('public.user_consents') is not null and to_regclass('public.legal_documents') is not null then
    insert into public.user_consents (user_id, doc_type, version, content_sha256, accepted_at, source)
    select u.uid, d.doc_type, d.version, d.content_sha256, now(), 'signup'
    from (values (2), (3)) as u(uid)
    cross join public.legal_documents d
    where d.doc_type in ('terms', 'privacy')
      and d.version = (select max(x.version) from public.legal_documents x where x.doc_type = d.doc_type)
    on conflict (user_id, doc_type, version) do nothing;
  else
    raise notice 'FIXTURE NOTICE: legal tables not present (M2 not applied) — user consents not seeded';
  end if;
end;
$$;

update public.system_settings
   set pickup_enabled = true,
       shipping_enabled = true,
       weekends_closed = true,
       daily_order_cap = null,
       orders_paused = false,
       orders_paused_message = null
 where id = 1;

delete from public.closed_dates;

reset role;
