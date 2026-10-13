-- ============================================================================
-- pre_smoke_consents.sql — runs AFTER all migrations and BEFORE smoke.sql.
-- create_order_v2 (V3 M7b) requires current terms + privacy consent, but the
-- V2 smoke test buys as user 2 before smoke_v3_00_fixtures.sql runs. This file
-- grants the current consents to the seeded users 1–3 only. User 4 (staff1) is
-- deliberately left without consent so smoke_v3_07 TEST 23a can check
-- CONSENT_REQUIRED. No server-side check is weakened.
-- ============================================================================

do $$
begin
  if to_regclass('public.user_consents') is not null and to_regclass('public.legal_documents') is not null then
    insert into public.user_consents (user_id, doc_type, version, content_sha256, accepted_at, source)
    select u.uid, d.doc_type, d.version, d.content_sha256, now(), 'signup'
    from (values (1), (2), (3)) as u(uid)
    cross join public.legal_documents d
    where d.doc_type in ('terms', 'privacy')
      and d.version = (select max(x.version) from public.legal_documents x where x.doc_type = d.doc_type)
    on conflict (user_id, doc_type, version) do nothing;
  end if;
end;
$$;
