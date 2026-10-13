-- ============================================================================
-- smoke_v3_03_deletion.sql — V3 BE-2: account deletion (DESIGN-V3 F.3 13)
-- Runs after smoke.sql / the V3 fixtures / smoke_v3_02_legal.sql.
-- Only dedicated fixture users are anonymized here (shared users 1-4 are never deleted).
--
-- Fixture users:
--   v3_del_blocked (TU_C) — has an active order            -> DELETION_BLOCKED
--   v3_del_clean   (TU_D) — completed order, wallet credit -> full approve path
--   v3_del_shop    (TU_E) — reject path, then SHOP_ACTIVE
-- ============================================================================

reset role;

do $$
begin
  insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
    ('0000bbbb-0000-4000-8000-000000000003', 'v3_del_blocked@example.com', now(), jsonb_build_object('username', 'v3_del_blocked')),
    ('0000bbbb-0000-4000-8000-000000000004', 'v3_del_clean@example.com',   now(), jsonb_build_object('username', 'v3_del_clean')),
    ('0000bbbb-0000-4000-8000-000000000005', 'v3_del_shop@example.com',    now(), jsonb_build_object('username', 'v3_del_shop'))
  on conflict (id) do nothing;

  insert into auth.sessions (id, user_id) values
    ('cccc0003-0000-4000-8000-000000000003', '0000bbbb-0000-4000-8000-000000000003'),
    ('cccc0004-0000-4000-8000-000000000004', '0000bbbb-0000-4000-8000-000000000004'),
    ('cccc0005-0000-4000-8000-000000000005', '0000bbbb-0000-4000-8000-000000000005')
  on conflict (id) do nothing;

  insert into private.auth_sessions_2fa (session_id, auth_user_id, method) values
    ('cccc0003-0000-4000-8000-000000000003', '0000bbbb-0000-4000-8000-000000000003', 'login_otp'),
    ('cccc0004-0000-4000-8000-000000000004', '0000bbbb-0000-4000-8000-000000000004', 'login_otp'),
    ('cccc0005-0000-4000-8000-000000000005', '0000bbbb-0000-4000-8000-000000000005', 'login_otp')
  on conflict (session_id) do nothing;

  -- orders: C has an active (paid) order; D has a completed order; E has none
  insert into public.orders (order_no, user_id, subtotal, total_amount, status, shipping_address)
  select 'V3DEL-C1', u.id, 100, 100, 'paid', 'บ้านเลขที่ 9 ถนนทดสอบ'
  from public.users u where u.username = 'v3_del_blocked';

  insert into public.orders (order_no, user_id, subtotal, total_amount, status, shipping_address)
  select 'V3DEL-D1', u.id, 80, 80, 'completed', 'บ้านเลขที่ 7 ถนนทดสอบ'
  from public.users u where u.username = 'v3_del_clean';

  -- a wallet-topup payment for D (must survive anonymization)
  insert into public.payments (purpose, user_id, amount, qr_payload, expires_at, status, paid_at)
  select 'wallet_topup', u.id, 100, 'v3-del-smoke', now() + interval '1 day', 'paid', now()
  from public.users u where u.username = 'v3_del_clean';

  -- D: former staff member with a rejected shop holding PII + an ID-card document
  -- (rejected does not block deletion; anonymization must scrub all of it and set level = user)
  update public.users set level = 'staff' where username = 'v3_del_clean';

  insert into public.shops (id, user_id, shop_name, category, description, address, age, member_count, id_card_url, status, reason)
  select (select coalesce(max(s.id), 0) + 1 from public.shops s), u.id, 'ร้านทดสอบลบ', 'ผักสด',
         'ขายผักปลอดสาร', '99 ถนนลับ ตำบลทดสอบ', 40, 3, 'https://legacy.example/id-card.jpg', 'rejected', 'เอกสารทดสอบ'
  from public.users u where u.username = 'v3_del_clean';

  -- explicit id (legacy seed style) — advance the sequence so later shop inserts do not collide
  perform setval('public.shops_id_seq', (select max(s.id) from public.shops s));

  insert into public.shop_documents (shop_id, doc_type, storage_path, legacy_public_url)
  select s.id, 'id_card', '0000bbbb-0000-4000-8000-000000000004/shop-docs/t13-id.jpg', 'https://legacy.example/id-card.jpg'
  from public.shops s join public.users u on u.id = s.user_id
  where u.username = 'v3_del_clean';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 13a: user with an active order cannot request deletion -> DELETION_BLOCKED
-- ----------------------------------------------------------------------------
reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"0000bbbb-0000-4000-8000-000000000003","session_id":"cccc0003-0000-4000-8000-000000000003"}', false);

do $$
declare
  v_msg text := '';
  v_detail text := '';
begin
  begin
    perform public.request_account_deletion('ทดสอบ');
  exception when others then
    get stacked diagnostics v_detail = pg_exception_detail;
    v_msg := sqlerrm;
  end;
  if v_msg <> 'DELETION_BLOCKED' then
    raise exception 'TEST13a FAILED: active order -> "%" (expected DELETION_BLOCKED)', v_msg;
  end if;
  if v_detail not like '%มีออเดอร์ที่ยังไม่เสร็จสิ้น 1 รายการ%' then
    raise exception 'TEST13a FAILED: detail does not list the blocking order: %', v_detail;
  end if;
  if exists (select 1 from public.account_deletion_requests r join public.users u on u.id = r.user_id where u.username = 'v3_del_blocked') then
    raise exception 'TEST13a FAILED: a blocked request was persisted';
  end if;
  raise notice 'TEST13a PASSED: active order -> DELETION_BLOCKED (listed in detail), nothing persisted';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 13b: clean user (D) with wallet credit -> pending with a wallet warning
-- ----------------------------------------------------------------------------
reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"11111111-1111-1111-1111-111111111111","session_id":"aaaaaaaa-1111-1111-1111-111111111111"}', false);

do $$
declare v_uid integer := (select id from public.users where username = 'v3_del_clean');
begin
  perform public.admin_adjust_wallet(v_uid, 100, 'credit', 'smoke: เติมยอดทดสอบก่อนลบบัญชี');
end;
$$;

reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"0000bbbb-0000-4000-8000-000000000004","session_id":"cccc0004-0000-4000-8000-000000000004"}', false);

do $$
declare
  v_res jsonb;
  v_items jsonb;
begin
  -- accept the current legal versions first (so consent rows exist and survive anonymization)
  select jsonb_agg(jsonb_build_object('doc_type', d->>'doc_type', 'version', (d->>'version')::int))
  into v_items
  from jsonb_array_elements(public.get_current_legal_documents()) d;
  perform public.accept_legal_documents(v_items, 'reaccept');

  v_res := public.request_account_deletion('ไม่ใช้งานแล้ว');
  if v_res->>'status' <> 'pending' then
    raise exception 'TEST13b FAILED: request returned %', v_res;
  end if;
  if jsonb_array_length(v_res->'warnings') <> 1 or (v_res->'warnings'->>0) not like '%ยอดเงินในกระเป๋า%' then
    raise exception 'TEST13b FAILED: warnings = % (expected one wallet warning)', v_res->'warnings';
  end if;
  raise notice 'TEST13b PASSED: clean user -> pending with wallet warning';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 13c: second request while pending -> DELETION_PENDING
-- ----------------------------------------------------------------------------
do $$
declare
  v_msg text := '';
begin
  begin
    perform public.request_account_deletion(null);
  exception when others then
    v_msg := sqlerrm;
  end;
  if v_msg <> 'DELETION_PENDING' then
    raise exception 'TEST13c FAILED: second request -> "%" (expected DELETION_PENDING)', v_msg;
  end if;
  raise notice 'TEST13c PASSED: second request while pending -> DELETION_PENDING';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 13d: cancel -> cancelled; a new request is allowed afterwards
-- ----------------------------------------------------------------------------
do $$
declare v_res jsonb; v_mine jsonb;
begin
  v_res := public.cancel_account_deletion_request();
  if v_res->>'status' <> 'cancelled' then
    raise exception 'TEST13d FAILED: cancel returned %', v_res;
  end if;

  v_mine := public.get_my_deletion_request();
  if v_mine->>'status' <> 'cancelled' then
    raise exception 'TEST13d FAILED: latest request = %', v_mine;
  end if;

  v_res := public.request_account_deletion('ยืนยันอีกครั้ง');
  if v_res->>'status' <> 'pending' then
    raise exception 'TEST13d FAILED: re-request returned %', v_res;
  end if;
  raise notice 'TEST13d PASSED: cancel -> cancelled, re-request allowed';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 13e: admin approve while wallet > 0 -> WALLET_NOT_EMPTY
-- ----------------------------------------------------------------------------
reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"11111111-1111-1111-1111-111111111111","session_id":"aaaaaaaa-1111-1111-1111-111111111111"}', false);

do $$
declare
  v_req uuid := (
    select r.id from public.account_deletion_requests r
    join public.users u on u.id = r.user_id
    where u.username = 'v3_del_clean' and r.status = 'pending'
  );
  v_msg text := '';
begin
  begin
    perform public.admin_process_deletion(v_req, 'approve', null);
  exception when others then
    v_msg := sqlerrm;
  end;
  if v_msg <> 'WALLET_NOT_EMPTY' then
    raise exception 'TEST13e FAILED: approve with wallet > 0 -> "%" (expected WALLET_NOT_EMPTY)', v_msg;
  end if;

  -- the reject path needs a note
  v_msg := '';
  begin
    perform public.admin_process_deletion(v_req, 'reject', '   ');
  exception when others then
    v_msg := sqlerrm;
  end;
  if v_msg <> 'VALIDATION_ERROR' then
    raise exception 'TEST13e FAILED: reject without note -> "%" (expected VALIDATION_ERROR)', v_msg;
  end if;
  raise notice 'TEST13e PASSED: approve with wallet > 0 -> WALLET_NOT_EMPTY; reject needs a note';
end;
$$;

-- 13f: admin debits the wallet off-system (admin_adjust_wallet), then approves
do $$
declare
  v_uid integer := (select id from public.users where username = 'v3_del_clean');
  v_req uuid := (
    select r.id from public.account_deletion_requests r
    join public.users u on u.id = r.user_id
    where u.username = 'v3_del_clean' and r.status = 'pending'
  );
  v_res jsonb;
begin
  perform public.admin_adjust_wallet(v_uid, 100, 'debit', 'smoke: จ่ายยอดคงเหลือก่อนลบบัญชี');
  v_res := public.admin_process_deletion(v_req, 'approve', 'ตรวจสอบแล้ว');
  if v_res->>'status' <> 'approved' or (v_res->>'cleanup_pending')::boolean is not true then
    raise exception 'TEST13f FAILED: approve returned %', v_res;
  end if;
  if (v_res->>'auth_user_id') is null then
    raise exception 'TEST13f FAILED: approve did not return auth_user_id for cleanup';
  end if;
  raise notice 'TEST13f PASSED: wallet debited, approve -> approved (cleanup_pending)';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 13g: what anonymization keeps / removes (checked as table owner)
-- ----------------------------------------------------------------------------
reset role;

do $$
declare
  v_row record;
  v_uid integer;
  v_auth uuid := '0000bbbb-0000-4000-8000-000000000004';
  v_req_auth uuid;
  v_orders integer;
  v_payments integer;
  v_wallet integer;
  v_consents integer;
begin
  select r.user_id into v_uid
  from public.account_deletion_requests r
  where r.auth_user_id = v_auth and r.status = 'approved';
  if v_uid is null then
    raise exception 'TEST13g FAILED: anonymized user row not found';
  end if;

  select * into v_row from public.users where id = v_uid;
  if v_row.username <> 'deleted-' || v_uid::text
     or v_row.email is not null or v_row.first_name is not null or v_row.last_name is not null
     or v_row.phone is not null or v_row.address is not null or v_row.house_number is not null
     or v_row.auth_user_id is not null or v_row.status <> 'deleted' or v_row.deleted_at is null then
    raise exception 'TEST13g FAILED: PII not wiped on users row: %', to_jsonb(v_row);
  end if;

  select r.auth_user_id into v_req_auth
  from public.account_deletion_requests r
  where r.user_id = v_uid and r.status = 'approved';
  if v_req_auth is distinct from v_auth then
    raise exception 'TEST13g FAILED: request auth_user_id snapshot = % (expected %)', v_req_auth, v_auth;
  end if;

  select count(*) into v_orders from public.orders o
  where o.user_id = v_uid and o.status = 'completed' and o.total_amount = 80
    and o.shipping_address = '[ลบตามคำขอเจ้าของข้อมูล]';
  if v_orders <> 1 then
    raise exception 'TEST13g FAILED: order not kept with redacted shipping_address (count %)', v_orders;
  end if;

  select count(*) into v_payments from public.payments p where p.user_id = v_uid;
  if v_payments < 1 then
    raise exception 'TEST13g FAILED: payments were removed';
  end if;

  select count(*) into v_wallet from public.wallet_transactions w where w.user_id = v_uid;
  if v_wallet < 2 then
    raise exception 'TEST13g FAILED: wallet_transactions were removed (count %)', v_wallet;
  end if;

  select count(*) into v_consents from public.user_consents c where c.user_id = v_uid;
  if v_consents < 1 then
    raise exception 'TEST13g FAILED: user_consents were removed';
  end if;

  if exists (select 1 from auth.sessions s where s.id = 'cccc0004-0000-4000-8000-000000000004') then
    raise exception 'TEST13g FAILED: sessions of the deleted user were not revoked';
  end if;

  raise notice 'TEST13g PASSED: PII wiped, status=deleted, orders/payments/wallet/consents kept, sessions revoked';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 13g-2 (B1): anonymization scrubs shop PII + shop documents, sets level = user
-- ----------------------------------------------------------------------------
reset role;

do $$
declare
  v_uid integer;
  v_auth uuid := '0000bbbb-0000-4000-8000-000000000004';
  v_level text;
  v_shop record;
  v_docs integer;
begin
  select r.user_id into v_uid
  from public.account_deletion_requests r
  where r.auth_user_id = v_auth and r.status = 'approved';
  if v_uid is null then
    raise exception 'TEST13m FAILED: anonymized user not found';
  end if;

  select u.level::text into v_level from public.users u where u.id = v_uid;
  if v_level <> 'user' then
    raise exception 'TEST13m FAILED: level after anonymization = % (expected user)', v_level;
  end if;

  select s.* into v_shop from public.shops s where s.user_id = v_uid;
  if v_shop.id is null then
    raise exception 'TEST13m FAILED: shop row of the deleted user was removed';
  end if;
  if v_shop.shop_name <> 'ร้านที่ถูกลบ'
     or v_shop.description is not null or v_shop.address is not null
     or v_shop.age is not null or v_shop.member_count is not null
     or v_shop.id_card_url is not null or v_shop.reason is not null then
    raise exception 'TEST13m FAILED: shop PII not scrubbed: %', to_jsonb(v_shop);
  end if;

  select count(*) into v_docs from public.shop_documents d where d.shop_id = v_shop.id;
  if v_docs <> 0 then
    raise exception 'TEST13m FAILED: % shop_documents row(s) still reference the ID card', v_docs;
  end if;

  raise notice 'TEST13m PASSED: shop PII scrubbed (shop_name = ร้านที่ถูกลบ), shop_documents removed, level = user';
end;
$$;

-- 13h: the deleted user's old session can no longer act
reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"0000bbbb-0000-4000-8000-000000000004","session_id":"cccc0004-0000-4000-8000-000000000004"}', false);

do $$
declare v_msg text := '';
begin
  if app.current_user_id() is not null then
    raise exception 'TEST13h FAILED: app.current_user_id() is still set for the deleted user';
  end if;
  begin
    perform public.request_account_deletion(null);
  exception when others then
    v_msg := sqlerrm;
  end;
  if v_msg <> 'NOT_AUTHENTICATED' then
    raise exception 'TEST13h FAILED: deleted user request -> "%" (expected NOT_AUTHENTICATED)', v_msg;
  end if;
  raise notice 'TEST13h PASSED: app.current_user_id() is NULL for the deleted user';
end;
$$;

-- 13i: a deleted user cannot be reactivated -> INVALID_STATE
reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"11111111-1111-1111-1111-111111111111","session_id":"aaaaaaaa-1111-1111-1111-111111111111"}', false);

do $$
declare
  v_uid integer := (
    select r.user_id from public.account_deletion_requests r
    where r.auth_user_id = '0000bbbb-0000-4000-8000-000000000004' and r.status = 'approved'
  );
  v_msg text := '';
begin
  begin
    perform public.admin_set_user_status(v_uid, 'active', 'ทดสอบ', false);
  exception when others then
    v_msg := sqlerrm;
  end;
  if v_msg <> 'INVALID_STATE' then
    raise exception 'TEST13i FAILED: reactivating deleted user -> "%" (expected INVALID_STATE)', v_msg;
  end if;
  raise notice 'TEST13i PASSED: deleted user cannot be reactivated (INVALID_STATE)';
end;
$$;

-- 13j: admin list shows the approved request with no live blockers; cleanup marker is service-only
do $$
declare
  v_list jsonb;
  v_req uuid := (
    select r.id from public.account_deletion_requests r
    where r.auth_user_id = '0000bbbb-0000-4000-8000-000000000004' and r.status = 'approved'
  );
  v_found boolean;
begin
  v_list := public.admin_list_deletion_requests('approved', 50, 0);
  select exists (select 1 from jsonb_array_elements(v_list) e where (e->>'id')::uuid = v_req) into v_found;
  if not v_found then
    raise exception 'TEST13j FAILED: approved request not listed for admin';
  end if;
  raise notice 'TEST13j PASSED: admin_list_deletion_requests shows the approved request';
end;
$$;

reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"0000aaaa-0000-4000-8000-000000000001","session_id":"bbbb0001-0000-4000-8000-000000000001"}', false);

do $$
declare
  v_denied boolean := false;
  v_req uuid := (
    select r.id from public.account_deletion_requests r
    where r.auth_user_id = '0000bbbb-0000-4000-8000-000000000004' and r.status = 'approved'
  );
begin
  begin
    perform public.svc_mark_deletion_cleanup_done(v_req);
  exception when insufficient_privilege then
    v_denied := true;
  end;
  if not v_denied then
    raise exception 'TEST13j FAILED: authenticated could call svc_mark_deletion_cleanup_done';
  end if;
  raise notice 'TEST13j-2 PASSED: svc_mark_deletion_cleanup_done is service-role only';
end;
$$;

-- 13k: service role marks cleanup done (sets cleanup_done_at)
reset role;
set role service_role;

do $$
declare
  v_req uuid := (
    select r.id from public.account_deletion_requests r
    where r.auth_user_id = '0000bbbb-0000-4000-8000-000000000004' and r.status = 'approved'
  );
  v_res jsonb;
begin
  if (select cleanup_done_at from public.account_deletion_requests where id = v_req) is not null then
    raise exception 'TEST13k FAILED: cleanup_done_at already set before the call';
  end if;
  v_res := public.svc_mark_deletion_cleanup_done(v_req);
  if v_res->>'cleanup_done_at' is null then
    raise exception 'TEST13k FAILED: svc_mark_deletion_cleanup_done returned %', v_res;
  end if;
  if (select cleanup_done_at from public.account_deletion_requests where id = v_req) is null then
    raise exception 'TEST13k FAILED: cleanup_done_at not stored';
  end if;
  raise notice 'TEST13k PASSED: service role sets cleanup_done_at';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 13l: reject path and SHOP_ACTIVE blocker (user E)
-- ----------------------------------------------------------------------------
reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"0000bbbb-0000-4000-8000-000000000005","session_id":"cccc0005-0000-4000-8000-000000000005"}', false);

do $$
declare v_res jsonb;
begin
  v_res := public.request_account_deletion(null);
  if v_res->>'status' <> 'pending' then
    raise exception 'TEST13l FAILED: request returned %', v_res;
  end if;
  raise notice 'TEST13l-1 PASSED: user E request pending';
end;
$$;

reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"11111111-1111-1111-1111-111111111111","session_id":"aaaaaaaa-1111-1111-1111-111111111111"}', false);

do $$
declare
  v_req uuid := (
    select r.id from public.account_deletion_requests r
    join public.users u on u.id = r.user_id
    where u.username = 'v3_del_shop' and r.status = 'pending'
  );
  v_res jsonb;
begin
  v_res := public.admin_process_deletion(v_req, 'reject', 'ข้อมูลยังไม่ครบ ทดสอบ');
  if v_res->>'status' <> 'rejected' then
    raise exception 'TEST13l FAILED: reject returned %', v_res;
  end if;
  raise notice 'TEST13l-2 PASSED: admin rejects with note -> rejected';
end;
$$;

-- an open shop application blocks a new request -> SHOP_ACTIVE
reset role;

insert into public.shops (user_id, shop_name, status)
select u.id, 'ร้านทดสอบลบบัญชี', 'pending' from public.users u where u.username = 'v3_del_shop';

reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"0000bbbb-0000-4000-8000-000000000005","session_id":"cccc0005-0000-4000-8000-000000000005"}', false);

do $$
declare v_msg text := '';
begin
  begin
    perform public.request_account_deletion(null);
  exception when others then
    v_msg := sqlerrm;
  end;
  if v_msg <> 'SHOP_ACTIVE' then
    raise exception 'TEST13l-3 FAILED: pending shop -> "%" (expected SHOP_ACTIVE)', v_msg;
  end if;
  raise notice 'TEST13l-3 PASSED: pending shop application -> SHOP_ACTIVE';
end;
$$;

-- ----------------------------------------------------------------------------
-- Cleanup for the next files: none needed (only dedicated fixture users changed)
-- ----------------------------------------------------------------------------
reset role;
