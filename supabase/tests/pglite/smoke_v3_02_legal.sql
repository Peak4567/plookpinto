-- ============================================================================
-- smoke_v3_02_legal.sql — V3 BE-2: legal documents & consent (DESIGN-V3 F.3 7, 8, 9, 10, 11, 12)
-- Runs after smoke.sql (and the V3 fixtures file). Each assertion is a
-- `do $$ ... raise notice 'TESTn PASSED' ... $$` block; any failure aborts the file.
--
-- Fixture users created here (not shared with other files):
--   v3_legal_a  (TU_A) — signup/consent flow, svc_record_consents
--   v3_legal_b  (TU_B) — shop application / MOU
-- Publishing new terms/privacy/MOU versions changes "current" for everybody, so
-- the final block re-accepts current versions for the shared fixture users 1-4
-- (and checks consents_ok for 2 and 3) so later files that call create_order_v2 still pass.
-- ============================================================================

reset role;

-- ----------------------------------------------------------------------------
-- Fixtures: two fresh 2FA-bound users. Creating auth.users runs the V2 trigger
-- on_auth_user_created, which creates the public.users row from raw_user_meta_data.
-- ----------------------------------------------------------------------------
do $$
begin
  insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
    ('0000aaaa-0000-4000-8000-000000000001', 'v3_legal_a@example.com', now(), jsonb_build_object('username', 'v3_legal_a')),
    ('0000aaaa-0000-4000-8000-000000000002', 'v3_legal_b@example.com', now(), jsonb_build_object('username', 'v3_legal_b'))
  on conflict (id) do nothing;

  insert into auth.sessions (id, user_id) values
    ('bbbb0001-0000-4000-8000-000000000001', '0000aaaa-0000-4000-8000-000000000001'),
    ('bbbb0002-0000-4000-8000-000000000002', '0000aaaa-0000-4000-8000-000000000002')
  on conflict (id) do nothing;

  insert into private.auth_sessions_2fa (session_id, auth_user_id, method) values
    ('bbbb0001-0000-4000-8000-000000000001', '0000aaaa-0000-4000-8000-000000000001', 'login_otp'),
    ('bbbb0002-0000-4000-8000-000000000002', '0000aaaa-0000-4000-8000-000000000002', 'login_otp')
  on conflict (session_id) do nothing;
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 7: seeds (Appendix 1) — one row per doc_type at v1, placeholders as specified
-- ----------------------------------------------------------------------------
reset role;

do $$
declare
  v_n integer;
  v_title text;
begin
  for v_n in select 1 from (values ('terms'), ('privacy'), ('seller_mou')) t(dt)
             where (select count(*) from public.legal_documents d where d.doc_type = t.dt and d.version = 1) <> 1
  loop
    raise exception 'TEST7 FAILED: expected exactly one v1 row for a doc_type';
  end loop;

  select title into v_title from public.legal_documents where doc_type = 'terms' and version = 1;
  if v_title not like 'ฉบับร่าง%' then
    raise exception 'TEST7 FAILED: terms v1 title does not start with ฉบับร่าง (%)', v_title;
  end if;

  select title into v_title from public.legal_documents where doc_type = 'privacy' and version = 1;
  if v_title not like 'ฉบับร่าง%' then
    raise exception 'TEST7 FAILED: privacy v1 title does not start with ฉบับร่าง (%)', v_title;
  end if;

  if not exists (
    select 1 from public.legal_documents
    where doc_type = 'seller_mou' and version = 1 and content_md like '%ค่าทดสอบ%'
  ) then
    raise exception 'TEST7 FAILED: seller_mou v1 is not the test placeholder';
  end if;

  if exists (
    select 1 from public.legal_documents
    where content_sha256 <> encode(sha256(convert_to(content_md, 'UTF8')), 'hex')
  ) then
    raise exception 'TEST7 FAILED: content_sha256 does not match content_md for a seed';
  end if;

  raise notice 'TEST7 PASSED: seeds present (terms/privacy drafts, MOU placeholder) and hashes match';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 12 (anon part): anon reads current docs; table access is denied
-- ----------------------------------------------------------------------------
reset role;
set role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', false);

do $$
declare
  v_docs jsonb;
  v_denied boolean := false;
  v_dummy integer;
begin
  v_docs := public.get_current_legal_documents();
  if jsonb_array_length(v_docs) <> 3 then
    raise exception 'TEST12 FAILED: get_current_legal_documents() returned % rows (expected 3)', jsonb_array_length(v_docs);
  end if;

  begin
    select count(*) into v_dummy from public.legal_documents;
  exception when insufficient_privilege then
    v_denied := true;
  end;
  if not v_denied then
    raise exception 'TEST12 FAILED: anon could select from legal_documents directly';
  end if;

  raise notice 'TEST12 PASSED (anon): current docs = 3 rows, direct table select = permission denied';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 8: admin_publish_legal_document
-- ----------------------------------------------------------------------------

-- 8a: buyer (user 2) -> FORBIDDEN
reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaaa-2222-2222-2222-222222222222"}', false);

do $$
declare v_msg text := '';
begin
  begin
    perform public.admin_publish_legal_document('terms', 'ทดสอบ', '# ทดสอบเนื้อหาสำหรับผู้ซื้อ เกินยี่สิบตัวอักษร');
  exception when others then
    v_msg := sqlerrm;
  end;
  if v_msg <> 'FORBIDDEN' then
    raise exception 'TEST8a FAILED: buyer publish returned "%" (expected FORBIDDEN)', v_msg;
  end if;
  raise notice 'TEST8a PASSED: buyer cannot publish legal documents (FORBIDDEN)';
end;
$$;

-- 8b..8e: admin (user 1)
reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"11111111-1111-1111-1111-111111111111","session_id":"aaaaaaaa-1111-1111-1111-111111111111"}', false);

-- 8b: 204 801 bytes -> CONTENT_TOO_LARGE
do $$
declare v_msg text := '';
begin
  begin
    perform public.admin_publish_legal_document('privacy', 'ทดสอบเกินขนาด', repeat('a', 204801));
  exception when others then
    v_msg := sqlerrm;
  end;
  if v_msg <> 'CONTENT_TOO_LARGE' then
    raise exception 'TEST8b FAILED: 204801 bytes returned "%" (expected CONTENT_TOO_LARGE)', v_msg;
  end if;
  raise notice 'TEST8b PASSED: 204801 bytes rejected with CONTENT_TOO_LARGE';
end;
$$;

-- 8c: exactly 204 800 bytes -> privacy v2 OK
do $$
declare v_res jsonb;
begin
  v_res := public.admin_publish_legal_document('privacy', 'นโยบายความเป็นส่วนตัว ทดสอบขนาดสูงสุด', '# ' || repeat('a', 204798));
  if (v_res->>'version')::int <> 2 or (v_res->>'size_bytes')::int <> 204800 then
    raise exception 'TEST8c FAILED: publish at 204800 bytes returned %', v_res;
  end if;
  raise notice 'TEST8c PASSED: 204800 bytes accepted as privacy v2';
end;
$$;

-- 8d: CRLF + BOM + trailing whitespace normalised; hash equals hash of normalised text
do $$
declare
  v_raw text;
  v_expected text;
  v_res jsonb;
  v_stored text;
  v_hash text;
begin
  v_raw := chr(65279) || '# ข้อกำหนดทดสอบ' || chr(13) || chr(10)
        || 'บรรทัดที่สอง ของการทดสอบ' || chr(13) || chr(10)
        || chr(13) || chr(10) || '   ';
  v_expected := '# ข้อกำหนดทดสอบ' || chr(10) || 'บรรทัดที่สอง ของการทดสอบ';

  v_res := public.admin_publish_legal_document('terms', 'ข้อกำหนดทดสอบ v2', v_raw);
  v_hash := encode(sha256(convert_to(v_expected, 'UTF8')), 'hex');

  select content_md into v_stored from public.legal_documents where doc_type = 'terms' and version = (v_res->>'version')::int;
  if v_stored is distinct from v_expected then
    raise exception 'TEST8d FAILED: stored content not normalised (BOM/CRLF/trailing ws)';
  end if;
  if (v_res->>'content_sha256') <> v_hash then
    raise exception 'TEST8d FAILED: hash of normalised text mismatch';
  end if;
  if (v_res->>'version')::int <> 2 then
    raise exception 'TEST8d FAILED: terms version = % (expected 2)', v_res->>'version';
  end if;
  raise notice 'TEST8d PASSED: BOM/CRLF/trailing whitespace normalised; sha256 matches';
end;
$$;

-- 8e: admin history list is newest first with is_current on the top row
do $$
declare v_list jsonb;
begin
  v_list := public.admin_list_legal_versions('terms');
  if jsonb_array_length(v_list) < 2 then
    raise exception 'TEST8e FAILED: terms history has % rows (expected >= 2)', jsonb_array_length(v_list);
  end if;
  if (v_list->0->>'version')::int <> 2 or (v_list->0->>'is_current')::boolean is not true then
    raise exception 'TEST8e FAILED: newest terms version is not current: %', v_list->0;
  end if;
  raise notice 'TEST8e PASSED: admin_list_legal_versions newest-first with is_current';
end;
$$;

-- 8f: direct UPDATE / DELETE as table owner -> FORBIDDEN (append-only trigger)
reset role;

do $$
declare v_msg text := '';
begin
  begin
    update public.legal_documents set title = 'แก้ไขไม่ได้ทดสอบ' where doc_type = 'terms' and version = 1;
  exception when others then
    v_msg := sqlerrm;
  end;
  if v_msg <> 'FORBIDDEN' then
    raise exception 'TEST8f FAILED: direct UPDATE returned "%" (expected FORBIDDEN)', v_msg;
  end if;

  v_msg := '';
  begin
    delete from public.legal_documents where doc_type = 'terms' and version = 1;
  exception when others then
    v_msg := sqlerrm;
  end;
  if v_msg <> 'FORBIDDEN' then
    raise exception 'TEST8f FAILED: direct DELETE returned "%" (expected FORBIDDEN)', v_msg;
  end if;

  raise notice 'TEST8f PASSED: direct UPDATE/DELETE on legal_documents rejected (FORBIDDEN)';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 9: consent flow for a fresh user (TU_A)
-- ----------------------------------------------------------------------------
reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"0000aaaa-0000-4000-8000-000000000001","session_id":"bbbb0001-0000-4000-8000-000000000001"}', false);

-- 9a: fresh user needs consent; pending lists terms + privacy
do $$
declare
  v_profile jsonb;
  v_types text[];
begin
  v_profile := public.get_my_profile();
  if (v_profile->>'needs_consent')::boolean is not true then
    raise exception 'TEST9a FAILED: fresh user needs_consent = % (expected true)', v_profile->>'needs_consent';
  end if;
  select array_agg(p->>'doc_type' order by p->>'doc_type') into v_types
  from jsonb_array_elements(v_profile->'pending_consents') p;
  if v_types is distinct from array['privacy', 'terms'] then
    raise exception 'TEST9a FAILED: pending_consents = % (expected terms + privacy)', v_profile->'pending_consents';
  end if;
  raise notice 'TEST9a PASSED: fresh user needs_consent=true, pending = terms + privacy';
end;
$$;

-- 9b: old version -> CONSENT_OUTDATED (terms v1 is no longer current)
do $$
declare v_msg text := '';
begin
  begin
    perform public.accept_legal_documents(
      '[{"doc_type":"terms","version":1},{"doc_type":"privacy","version":2}]'::jsonb, 'reaccept');
  exception when others then
    v_msg := sqlerrm;
  end;
  if v_msg <> 'CONSENT_OUTDATED' then
    raise exception 'TEST9b FAILED: stale version returned "%" (expected CONSENT_OUTDATED)', v_msg;
  end if;
  if exists (select 1 from public.user_consents c join public.users u on u.id = c.user_id where u.username = 'v3_legal_a') then
    raise exception 'TEST9b FAILED: a rejected accept wrote consent rows';
  end if;
  raise notice 'TEST9b PASSED: stale version -> CONSENT_OUTDATED, nothing written';
end;
$$;

-- 9c: current versions -> needs_consent = false
do $$
declare v_res jsonb; v_profile jsonb;
begin
  v_res := public.accept_legal_documents(
    '[{"doc_type":"terms","version":2},{"doc_type":"privacy","version":2}]'::jsonb, 'reaccept');
  if (v_res->>'needs_consent')::boolean is not false then
    raise exception 'TEST9c FAILED: needs_consent after accept = % (expected false)', v_res->>'needs_consent';
  end if;
  v_profile := public.get_my_profile();
  if (v_profile->>'needs_consent')::boolean is not false or jsonb_array_length(v_profile->'pending_consents') <> 0 then
    raise exception 'TEST9c FAILED: profile after accept = %', v_profile;
  end if;
  raise notice 'TEST9c PASSED: current versions accepted -> needs_consent=false';
end;
$$;

-- 9d: publish terms v3 (admin) -> user needs consent again; pending lists only terms
reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"11111111-1111-1111-1111-111111111111","session_id":"aaaaaaaa-1111-1111-1111-111111111111"}', false);

do $$
declare v_res jsonb;
begin
  v_res := public.admin_publish_legal_document('terms', 'ข้อกำหนดการใช้งาน v3 ทดสอบ', '# ข้อกำหนด v3 ทดสอบ' || chr(10) || 'เนื้อหาทดสอบสำหรับการยอมรับเวอร์ชันใหม่');
  if (v_res->>'version')::int <> 3 then
    raise exception 'TEST9d FAILED: terms publish returned version % (expected 3)', v_res->>'version';
  end if;
  raise notice 'TEST9d-publish: terms v3 published';
end;
$$;

reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"0000aaaa-0000-4000-8000-000000000001","session_id":"bbbb0001-0000-4000-8000-000000000001"}', false);

do $$
declare
  v_profile jsonb;
  v_pending jsonb;
begin
  v_profile := public.get_my_profile();
  v_pending := v_profile->'pending_consents';
  if (v_profile->>'needs_consent')::boolean is not true then
    raise exception 'TEST9d FAILED: needs_consent after new terms = % (expected true)', v_profile->>'needs_consent';
  end if;
  if jsonb_array_length(v_pending) <> 1 or v_pending->0->>'doc_type' <> 'terms' or (v_pending->0->>'version')::int <> 3 then
    raise exception 'TEST9d FAILED: pending after new terms = % (expected only terms v3)', v_pending;
  end if;
  raise notice 'TEST9d PASSED: publishing terms v3 -> needs_consent=true, pending = terms v3 only';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 10: svc_record_consents (service role) + authenticated has no execute
-- ----------------------------------------------------------------------------
reset role;
set role service_role;

do $$
declare
  v_uid integer := (select id from public.users where username = 'v3_legal_a');
  v_msg text := '';
  v_res jsonb;
  v_row record;
begin
  -- 10a: signup with only terms -> CONSENT_REQUIRED
  begin
    perform public.svc_record_consents(v_uid, '[{"doc_type":"terms","version":3}]'::jsonb, 'signup', '203.0.113.7'::inet, 'ua');
  exception when others then
    v_msg := sqlerrm;
  end;
  if v_msg <> 'CONSENT_REQUIRED' then
    raise exception 'TEST10a FAILED: signup without privacy returned "%" (expected CONSENT_REQUIRED)', v_msg;
  end if;

  -- 10b: stale privacy version -> CONSENT_OUTDATED
  v_msg := '';
  begin
    perform public.svc_record_consents(v_uid,
      '[{"doc_type":"terms","version":3},{"doc_type":"privacy","version":1}]'::jsonb, 'signup', null, null);
  exception when others then
    v_msg := sqlerrm;
  end;
  if v_msg <> 'CONSENT_OUTDATED' then
    raise exception 'TEST10b FAILED: stale version returned "%" (expected CONSENT_OUTDATED)', v_msg;
  end if;

  -- 10c: current versions -> OK, ip + user agent stored (ua truncated to 200)
  v_res := public.svc_record_consents(v_uid,
    '[{"doc_type":"terms","version":3},{"doc_type":"privacy","version":2}]'::jsonb,
    'signup', '203.0.113.7'::inet, repeat('x', 250));
  if (v_res->>'accepted')::int <> 2 then
    raise exception 'TEST10c FAILED: svc_record_consents returned %', v_res;
  end if;

  select host(c.ip) as ip, length(c.user_agent) as ua_len, c.source into v_row
  from public.user_consents c
  where c.user_id = v_uid and c.doc_type = 'terms' and c.version = 3;
  if v_row.ip <> '203.0.113.7' or v_row.ua_len <> 200 or v_row.source <> 'signup' then
    raise exception 'TEST10c FAILED: stored ip/ua/source = % / % / %', v_row.ip, v_row.ua_len, v_row.source;
  end if;

  raise notice 'TEST10a-c PASSED: svc_record_consents CONSENT_REQUIRED / CONSENT_OUTDATED / stores ip + ua';
end;
$$;

-- 10d: authenticated cannot execute svc_record_consents
reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"0000aaaa-0000-4000-8000-000000000001","session_id":"bbbb0001-0000-4000-8000-000000000001"}', false);

do $$
declare v_denied boolean := false;
begin
  begin
    perform public.svc_record_consents(
      (select id from public.users where username = 'v3_legal_a'),
      '[{"doc_type":"terms","version":3},{"doc_type":"privacy","version":2}]'::jsonb, 'signup', null, null);
  exception when insufficient_privilege then
    v_denied := true;
  end;
  if not v_denied then
    raise exception 'TEST10d FAILED: authenticated could execute svc_record_consents';
  end if;
  raise notice 'TEST10d PASSED: authenticated cannot execute svc_record_consents (permission denied)';
end;
$$;

-- user's own consent history: visible through get_my_consents
do $$
declare v_res jsonb;
begin
  v_res := public.get_my_consents();
  if jsonb_array_length(v_res->'accepted') < 2 or jsonb_array_length(v_res->'pending') <> 0 then
    raise exception 'TEST10 FAILED: get_my_consents = %', v_res;
  end if;
  raise notice 'TEST10 PASSED: get_my_consents lists accepted versions and no pending items';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 11: submit_shop_application requires MOU + current consents (TU_B)
-- ----------------------------------------------------------------------------
reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"0000aaaa-0000-4000-8000-000000000002","session_id":"bbbb0002-0000-4000-8000-000000000002"}', false);

-- 11a: no MOU consent -> CONSENT_REQUIRED
do $$
declare v_msg text := '';
begin
  begin
    perform public.submit_shop_application(
      '{"shop_name":"ร้านทดสอบ V3","category":"ผัก","description":"ทดสอบ","address":"ทดสอบ","age":20,"member_count":2}'::jsonb,
      '[]'::jsonb);
  exception when others then
    v_msg := sqlerrm;
  end;
  if v_msg <> 'CONSENT_REQUIRED' then
    raise exception 'TEST11a FAILED: shop application without MOU returned "%"', v_msg;
  end if;
  raise notice 'TEST11a PASSED: shop application without MOU -> CONSENT_REQUIRED';
end;
$$;

-- 11b: accept terms/privacy only -> still CONSENT_REQUIRED (MOU missing)
do $$
declare v_msg text := '';
begin
  perform public.accept_legal_documents(
    '[{"doc_type":"terms","version":3},{"doc_type":"privacy","version":2}]'::jsonb, 'reaccept');
  begin
    perform public.submit_shop_application(
      '{"shop_name":"ร้านทดสอบ V3","category":"ผัก","description":"ทดสอบ","address":"ทดสอบ","age":20,"member_count":2}'::jsonb,
      '[]'::jsonb);
  exception when others then
    v_msg := sqlerrm;
  end;
  if v_msg <> 'CONSENT_REQUIRED' then
    raise exception 'TEST11b FAILED: shop application without MOU (after terms) returned "%"', v_msg;
  end if;
  raise notice 'TEST11b PASSED: terms/privacy alone do not open shop application';
end;
$$;

-- 11c: accept MOU v1 (shop_apply) -> submit OK; shop stores mou_version = 1
do $$
declare
  v_res jsonb;
  v_mou_version integer;
  v_mou_at timestamptz;
begin
  perform public.accept_legal_documents('[{"doc_type":"seller_mou","version":1}]'::jsonb, 'shop_apply');

  v_res := public.submit_shop_application(
    '{"shop_name":"ร้านทดสอบ V3","category":"ผัก","description":"ทดสอบ","address":"ทดสอบ","age":20,"member_count":2}'::jsonb,
    '[]'::jsonb);
  if v_res->>'status' <> 'pending' then
    raise exception 'TEST11c FAILED: submit returned %', v_res;
  end if;

  select s.mou_version, s.mou_accepted_at into v_mou_version, v_mou_at
  from public.shops s
  where s.user_id = (select id from public.users where username = 'v3_legal_b');
  if v_mou_version is distinct from 1 or v_mou_at is null then
    raise exception 'TEST11c FAILED: shop mou_version = %, mou_accepted_at = %', v_mou_version, v_mou_at;
  end if;
  raise notice 'TEST11c PASSED: shop application OK after MOU v1; shops.mou_version = 1';
end;
$$;

-- 11d: publish MOU v2 (admin) -> existing shop keeps mou_version = 1
reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"11111111-1111-1111-1111-111111111111","session_id":"aaaaaaaa-1111-1111-1111-111111111111"}', false);

do $$
declare v_res jsonb; v_mou integer;
begin
  v_res := public.admin_publish_legal_document('seller_mou', 'MOU ทดสอบ v2', '# MOU ทดสอบ v2' || chr(10) || 'เนื้อหาทดสอบเพิ่มเติมสำหรับ smoke test');
  if (v_res->>'version')::int <> 2 then
    raise exception 'TEST11d FAILED: MOU publish returned %', v_res;
  end if;
  select s.mou_version into v_mou
  from public.shops s
  where s.user_id = (select id from public.users where username = 'v3_legal_b');
  if v_mou is distinct from 1 then
    raise exception 'TEST11d FAILED: publishing MOU v2 changed existing shop mou_version to %', v_mou;
  end if;
  raise notice 'TEST11d PASSED: MOU v2 published; existing shop keeps mou_version = 1';
end;
$$;

-- ----------------------------------------------------------------------------
-- Restore: fixture users 1-4 accept the current versions again (for later files)
-- ----------------------------------------------------------------------------
reset role;

insert into public.user_consents (user_id, doc_type, version, content_sha256, accepted_at, source)
select u.id, d.doc_type, d.version, d.content_sha256, now(), 'reaccept'
from public.users u
cross join (
  select d0.* from public.legal_documents d0
  where d0.version = app.current_legal_version(d0.doc_type)
) d
where u.id in (1, 2, 3, 4)
on conflict (user_id, doc_type, version) do nothing;

do $$
begin
  if not (app.consents_ok(2) and app.consents_ok(3)) then
    raise exception 'RESTORE FAILED: buyer/seller fixtures do not accept current terms + privacy';
  end if;
  raise notice 'RESTORE PASSED: fixture users 1-4 accept the current legal versions';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 9e (B3): anon cannot execute get_my_profile; authenticated still can
-- ----------------------------------------------------------------------------
reset role;
do $$
begin
  if has_function_privilege('anon', 'public.get_my_profile()', 'EXECUTE') then
    raise exception 'TEST9e FAILED: anon can execute get_my_profile';
  end if;
  if not has_function_privilege('authenticated', 'public.get_my_profile()', 'EXECUTE') then
    raise exception 'TEST9e FAILED: authenticated lost EXECUTE on get_my_profile';
  end if;
  raise notice 'TEST9e PASSED: anon cannot execute get_my_profile; authenticated can';
end;
$$;
