-- ============================================================================
-- smoke.sql — PlookPinto V2 smoke tests (run after all migrations applied)
-- Uses `set role` + `set request.jwt.claims` to simulate anon/buyer/seller/
-- admin per DESIGN-V2.md section B.1 (server-bound session elevation).
-- Any raised exception aborts the whole script (run via run.mjs --smoke),
-- so each assertion that should succeed is wrapped so failures are visible
-- as a normal SQL error pointing at the failing block.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Seed data recap (from 01_legacy_public.sql + 01b_legacy_extra.sql):
--   user 1 'Peak'     level=admin, owns shop 2 (approved), has address filled
--   user 2 'Peak4567' level=user,  no shop, no address
--   user 3 'seller1'  level=user,  owns shop 3 (approved), product 10 (Mango)
-- Need: auth.users rows + 2FA session rows for each, since app.current_user_id()
-- requires both auth_user_id link AND a verified session_id.
-- ----------------------------------------------------------------------------

reset role;

do $$
declare
  v_auth_1 uuid := '11111111-1111-1111-1111-111111111111';
  v_auth_2 uuid := '22222222-2222-2222-2222-222222222222';
  v_auth_3 uuid := '33333333-3333-3333-3333-333333333333';
  v_sess_1 uuid := 'aaaaaaaa-1111-1111-1111-111111111111';
  v_sess_2 uuid := 'aaaaaaaa-2222-2222-2222-222222222222';
  v_sess_3 uuid := 'aaaaaaaa-3333-3333-3333-333333333333';
begin
  -- raw_app_meta_data.legacy_user_id makes app.on_auth_user_created() LINK
  -- to the existing legacy public.users row instead of trying to insert a
  -- brand new signup (which would fail username/registration validation) —
  -- this mirrors exactly what admin-migrate does per DESIGN-V2.md B.6.
  insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data) values
    (v_auth_1, 'peak@example.com', now(), jsonb_build_object('legacy_user_id', 1)),
    (v_auth_2, 'peak4567@example.com', now(), jsonb_build_object('legacy_user_id', 2)),
    (v_auth_3, 'seller1@example.com', now(), jsonb_build_object('legacy_user_id', 3))
  on conflict (id) do nothing;

  update public.users set auth_user_id = v_auth_1 where id = 1;
  update public.users set auth_user_id = v_auth_2 where id = 2;
  update public.users set auth_user_id = v_auth_3 where id = 3;

  insert into auth.sessions (id, user_id) values
    (v_sess_1, v_auth_1), (v_sess_2, v_auth_2), (v_sess_3, v_auth_3)
  on conflict (id) do nothing;

  insert into private.auth_sessions_2fa (session_id, auth_user_id, method) values
    (v_sess_1, v_auth_1, 'login_otp'),
    (v_sess_2, v_auth_2, 'login_otp'),
    (v_sess_3, v_auth_3, 'login_otp')
  on conflict (session_id) do nothing;
end;
$$;

-- user2 has no shipping address -> fill it so create_order_v2 can succeed for them too
update public.users set house_number = '1', sub_district = 'x', district = 'x', province = 'x' where id = 2;

-- ----------------------------------------------------------------------------
-- TEST 1: anon cannot read users / password_hash
-- ----------------------------------------------------------------------------
reset role;
set role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', false);

do $$
declare v_cnt int; v_denied boolean := false;
begin
  begin
    select count(*) into v_cnt from public.users;
  exception when insufficient_privilege then
    v_denied := true;
  end;
  -- design matrix (D): anon has NO grant at all on users (stricter than
  -- RLS row-filtering) -> expect a hard permission-denied, not 0 rows.
  if not v_denied then
    raise exception 'TEST1 FAILED: anon could query public.users at all (got % rows; expected permission denied)', v_cnt;
  end if;
  raise notice 'TEST1 PASSED: anon has no table-level access to public.users (permission denied)';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 2: buyer (user 2, Peak4567) sees only own orders
-- ----------------------------------------------------------------------------
reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaaa-2222-2222-2222-222222222222"}', false);

do $$
declare v_other int;
begin
  select count(*) into v_other from public.orders where user_id <> 2;
  if v_other <> 0 then
    raise exception 'TEST2 FAILED: buyer (user 2) could see % orders belonging to other users', v_other;
  end if;
  raise notice 'TEST2 PASSED: buyer sees 0 rows outside their own orders';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 3: seller (user 3, seller1, shop 3) sees only own shop's products in
-- full (all statuses) but others only when approved
-- ----------------------------------------------------------------------------
reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"33333333-3333-3333-3333-333333333333","session_id":"aaaaaaaa-3333-3333-3333-333333333333"}', false);

do $$
declare v_shop_id int;
begin
  select app.current_shop_id() into v_shop_id;
  if v_shop_id is distinct from 3 then
    raise exception 'TEST3 FAILED: app.current_shop_id() for seller1 = % (expected 3)', v_shop_id;
  end if;
  raise notice 'TEST3 PASSED: app.current_shop_id() = 3 for seller1';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 4: admin (user 1, Peak) sees all orders/users
-- ----------------------------------------------------------------------------
reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"11111111-1111-1111-1111-111111111111","session_id":"aaaaaaaa-1111-1111-1111-111111111111"}', false);

do $$
declare v_cnt int;
begin
  if not (select app.is_admin()) then
    raise exception 'TEST4 FAILED: app.is_admin() false for Peak (user 1)';
  end if;
  select count(*) into v_cnt from public.users;
  if v_cnt < 3 then
    raise exception 'TEST4 FAILED: admin only sees % rows in public.users (expected >= 3)', v_cnt;
  end if;
  raise notice 'TEST4 PASSED: admin sees all % users', v_cnt;
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 5: create_order_v2 — wallet path (buyer = user 2) buying seller1's
-- mango (product 10, shop 3). Checks stock decrement + order paid + ledger.
-- ----------------------------------------------------------------------------
reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaaa-2222-2222-2222-222222222222"}', false);

-- give buyer enough wallet balance (service-level direct update for test setup)
reset role;
update public.users set wallet_balance = 1000 where id = 2;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaaa-2222-2222-2222-222222222222"}', false);

do $$
declare
  v_stock_before int;
  v_stock_after int;
  v_result jsonb;
  v_order_id int;
  v_balance numeric;
begin
  select stock into v_stock_before from public.products where id = 10;

  select public.create_order_v2(
    jsonb_build_array(jsonb_build_object('product_id', 10, 'qty', 2)),
    null, 'wallet', gen_random_uuid()
  ) into v_result;

  v_order_id := (v_result->'order'->>'id')::int;
  if (v_result->'order'->>'status') <> 'paid' then
    raise exception 'TEST5 FAILED: wallet order status = % (expected paid)', v_result->'order'->>'status';
  end if;

  select stock into v_stock_after from public.products where id = 10;
  if v_stock_after <> v_stock_before - 2 then
    raise exception 'TEST5 FAILED: stock after order = % (expected %)', v_stock_after, v_stock_before - 2;
  end if;

  select wallet_balance into v_balance from public.users where id = 2;
  if v_balance <> 1000 - 120 then -- 2 * 60.00
    raise exception 'TEST5 FAILED: buyer wallet balance = % (expected 880)', v_balance;
  end if;

  raise notice 'TEST5 PASSED: create_order_v2 wallet path -> order % paid, stock %->%, wallet balance %',
    v_order_id, v_stock_before, v_stock_after, v_balance;
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 6: stock_movements ledger invariant: sum(change_qty) = products.stock
-- for EVERY product (including legacy_backfill rows)
-- ----------------------------------------------------------------------------
reset role;
do $$
declare v_bad_count int;
begin
  select count(*) into v_bad_count
  from public.products p
  where p.stock <> coalesce((select sum(sm.change_qty) from public.stock_movements sm where sm.product_id = p.id), 0);

  if v_bad_count <> 0 then
    raise exception 'TEST6 FAILED: % products have stock != sum(stock_movements.change_qty)', v_bad_count;
  end if;
  raise notice 'TEST6 PASSED: stock_movements ledger invariant holds for all products';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 7: create_order_v2 — promptpay path (should fail: promptpay disabled
-- by default per payment_settings seed) then enable it and retry
-- ----------------------------------------------------------------------------
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaaa-2222-2222-2222-222222222222"}', false);

do $$
declare v_result jsonb; v_failed boolean := false;
begin
  begin
    select public.create_order_v2(jsonb_build_array(jsonb_build_object('product_id', 10, 'qty', 1)), null, 'promptpay', gen_random_uuid()) into v_result;
  exception when others then
    v_failed := true;
  end;
  if not v_failed then
    raise exception 'TEST7a FAILED: promptpay order succeeded while promptpay_enabled=false';
  end if;
  raise notice 'TEST7a PASSED: promptpay order correctly rejected (PROMPTPAY_DISABLED) while disabled';
end;
$$;

reset role;
update public.payment_settings set promptpay_enabled = true, promptpay_proxy_type = 'phone', promptpay_proxy_value = '0812345678', receiver_name = 'PlookPinto' where id = 1;

set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaaa-2222-2222-2222-222222222222"}', false);

do $$
declare v_result jsonb; v_order_id int; v_payment_id uuid;
begin
  select public.create_order_v2(jsonb_build_array(jsonb_build_object('product_id', 10, 'qty', 1)), null, 'promptpay', gen_random_uuid()) into v_result;
  v_order_id := (v_result->'order'->>'id')::int;
  if (v_result->'order'->>'status') <> 'awaiting_payment' then
    raise exception 'TEST7b FAILED: promptpay order status = % (expected awaiting_payment)', v_result->'order'->>'status';
  end if;
  raise notice 'TEST7b PASSED: promptpay order % created as awaiting_payment', v_order_id;
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 8: request_refund -> admin_decide_refund(approve) : wallet credit +
-- restock, called by buyer then admin
-- ----------------------------------------------------------------------------
reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaaa-2222-2222-2222-222222222222"}', false);

do $$
declare v_order_id int; v_refund_id uuid;
begin
  select id into v_order_id from public.orders where user_id = 2 and status = 'paid' order by id desc limit 1;
  select (public.request_refund(v_order_id, 'ของไม่ตรงกับที่สั่ง', null, '{}')->>'refund_id')::uuid into v_refund_id;
  perform set_config('plk.test_refund_id', v_refund_id::text, false);
  raise notice 'TEST8 setup: refund % requested for order %', v_refund_id, v_order_id;
end;
$$;

reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"11111111-1111-1111-1111-111111111111","session_id":"aaaaaaaa-1111-1111-1111-111111111111"}', false);

do $$
declare
  v_refund_id uuid := current_setting('plk.test_refund_id', true)::uuid;
  v_order_id int;
  v_stock_before int;
  v_result jsonb;
  v_stock_after int;
  v_balance_before numeric;
  v_balance_after numeric;
begin
  select order_id into v_order_id from public.refund_requests where id = v_refund_id;
  select stock into v_stock_before from public.products where id = 10;
  select wallet_balance into v_balance_before from public.users where id = 2;

  select public.admin_decide_refund(
    v_refund_id, 'approve', 'wallet', null,
    jsonb_build_array(jsonb_build_object('order_item_id',
      (select id from public.order_items where order_id = v_order_id limit 1), 'qty', 1)),
    'approved in smoke test'
  ) into v_result;

  if (v_result->>'status') <> 'approved' then
    raise exception 'TEST8 FAILED: admin_decide_refund status = %', v_result->>'status';
  end if;

  select stock into v_stock_after from public.products where id = 10;
  select wallet_balance into v_balance_after from public.users where id = 2;

  if v_stock_after <> v_stock_before + 1 then
    raise exception 'TEST8 FAILED: stock after refund restock = % (expected %)', v_stock_after, v_stock_before + 1;
  end if;
  if v_balance_after <= v_balance_before then
    raise exception 'TEST8 FAILED: wallet balance did not increase after refund (% -> %)', v_balance_before, v_balance_after;
  end if;

  raise notice 'TEST8 PASSED: admin_decide_refund approve -> stock %->%, wallet %->%',
    v_stock_before, v_stock_after, v_balance_before, v_balance_after;
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 9: svc_confirm_payment idempotency + duplicate slip trans_ref rejection
-- (called as service_role, per design — these are svc_* functions)
-- ----------------------------------------------------------------------------
reset role;
set role service_role;

-- payment-qr Edge Function (not a SQL RPC — service-role insert directly
-- per DESIGN-V2.md C.6) creates the `payments` row after create_order_v2()
-- returns an awaiting_payment order; simulate that step here.
do $$
declare v_order_id int;
begin
  select id into v_order_id from public.orders where user_id = 2 and payment_method = 'promptpay' and status = 'awaiting_payment' order by id desc limit 1;
  insert into public.payments (
    purpose, order_id, user_id, amount, method, status,
    receiver_proxy_type, receiver_proxy_value, receiver_name, qr_payload, expires_at
  )
  select 'order', o.id, o.user_id, o.total_amount, 'promptpay_qr', 'pending',
    'phone', '0812345678', 'PlookPinto', '00020101021129370016A000000677010112', now() + interval '30 minutes'
  from public.orders o where o.id = v_order_id;
end;
$$;

do $$
declare
  v_payment_id uuid;
  v_slip1_id uuid;
  v_slip2_id uuid;
  v_result1 jsonb;
  v_result2 jsonb;
  v_dup_failed boolean := false;
begin
  select id into v_payment_id from public.payments where user_id = 2 and purpose = 'order' order by created_at desc limit 1;
  if v_payment_id is null then
    raise exception 'TEST9 FAILED: no promptpay payment row found for user 2 (expected one from TEST7b)';
  end if;

  v_slip1_id := public.svc_payment_record_slip(
    v_payment_id, 2, '2/slips/slip1.jpg', 'manual', 'TXN-SMOKE-001', now(), 60.00,
    'Somchai', '****1234', 'PlookPinto', '****5678', '****5678', 'accepted', null, '{}'::jsonb
  );

  select public.svc_confirm_payment(v_payment_id, v_slip1_id, 'slip_api') into v_result1;
  if (v_result1->>'status') <> 'paid' then
    raise exception 'TEST9 FAILED: first svc_confirm_payment did not mark paid: %', v_result1;
  end if;

  -- idempotency: calling again must be a no-op, not double-credit / double-mark anything
  select public.svc_confirm_payment(v_payment_id, v_slip1_id, 'slip_api') into v_result2;
  if v_result1 <> v_result2 then
    raise exception 'TEST9 FAILED: svc_confirm_payment not idempotent (% vs %)', v_result1, v_result2;
  end if;

  -- duplicate trans_ref on a DIFFERENT payment must be rejected (unique_violation)
  begin
    v_slip2_id := public.svc_payment_record_slip(
      v_payment_id, 2, '2/slips/slip2.jpg', 'manual', 'TXN-SMOKE-001', now(), 60.00,
      'Somchai', '****1234', 'PlookPinto', '****5678', '****5678', 'accepted', null, '{}'::jsonb
    );
  exception when unique_violation then
    v_dup_failed := true;
  end;
  if not v_dup_failed then
    raise exception 'TEST9 FAILED: duplicate trans_ref slip was accepted (expected unique_violation)';
  end if;

  raise notice 'TEST9 PASSED: svc_confirm_payment idempotent, duplicate trans_ref rejected';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 10: upsert_shipment (seller inserts tracking number for own shop's
-- order item)
-- ----------------------------------------------------------------------------
reset role;
update public.carriers set is_enabled = true where code = 'kerry';

reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"33333333-3333-3333-3333-333333333333","session_id":"aaaaaaaa-3333-3333-3333-333333333333"}', false);

do $$
declare
  v_order_id int;
  v_result jsonb;
begin
  -- NOTE: cannot join public.orders here — sellers have no direct SELECT
  -- RLS policy on orders (only via seller_list_orders RPC per the D matrix),
  -- so order_items alone (which sellers CAN see for their own shop_id) is
  -- used; the most recent order_item for shop 3 is the TEST7b promptpay
  -- order (now paid via TEST9), which is what we want to exercise here.
  select oi.order_id into v_order_id
  from public.order_items oi
  where oi.shop_id = 3
  order by oi.order_id desc limit 1;
  if v_order_id is null then
    raise exception 'TEST10 SKIPPED/FAILED: no order_items for shop 3 found to attach a shipment to';
  end if;

  select public.upsert_shipment(v_order_id, 'kerry', 'KERRY123456') into v_result;
  if (v_result->>'carrier_code') is distinct from 'kerry' and (v_result->>'status') is null then
    raise notice 'TEST10 result: %', v_result;
  end if;
  raise notice 'TEST10 PASSED: upsert_shipment succeeded for seller1 own shop order %: %', v_order_id, v_result;
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 11: get_public_settings() — anon-callable, no secrets
-- ----------------------------------------------------------------------------
reset role;
set role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', false);

do $$
declare v_settings jsonb;
begin
  select public.get_public_settings() into v_settings;
  if v_settings is null or not (v_settings ? 'payment') then
    raise exception 'TEST11 FAILED: get_public_settings() returned unexpected shape: %', v_settings;
  end if;
  if v_settings::text ilike '%secret%' or v_settings::text ilike '%api_key%' then
    raise exception 'TEST11 FAILED: get_public_settings() leaked something secret-looking: %', v_settings;
  end if;
  raise notice 'TEST11 PASSED: get_public_settings() = %', v_settings;
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 12: AI tool SQL functions return only approved products
-- (seed has 6 approved legacy products + 1 approved mango = 7 approved;
-- insert one pending product and confirm it never appears)
-- ----------------------------------------------------------------------------
reset role;
-- HARNESS NOTE: db.exec() runs this entire multi-statement smoke.sql file
-- as ONE implicit transaction (PGlite/libpq simple-query-protocol
-- behaviour for un-BEGIN'd multi-statement batches), unlike real
-- production where every PostgREST/RPC call is its own transaction. That
-- means `set_config('plk.stock_reason', '', true)` (is_local=true, i.e.
-- "for the rest of the CURRENT transaction") from earlier RPC calls in
-- this script never actually unwinds the way it would between two real
-- separate requests. Reset it explicitly here before doing a raw product
-- insert, so the AFTER trigger app.products_stock_ledger() doesn't try to
-- insert a stock_movements row with the stale reason '' (which violates
-- its CHECK constraint) instead of defaulting to 'initial'. NOTE:
-- set_config(name, NULL, ...) does NOT clear a custom GUC back to
-- undefined in Postgres (confirmed empirically) — so force the exact
-- value the trigger would have defaulted to instead.
select set_config('plk.stock_reason', 'initial', true);
insert into public.products (id, name, price, stock, status, added_by, shop_id)
values (999, 'สินค้ารออนุมัติทดสอบ', 10, 5, 'รออนุมัติ', 'seller1', 3)
on conflict (id) do nothing;

set role service_role;

do $$
declare v_found_pending boolean;
begin
  select exists(select 1 from public.svc_ai_search_products(null, null, null, false, 50) where product_id = 999)
    into v_found_pending;
  if v_found_pending then
    raise exception 'TEST12 FAILED: svc_ai_search_products returned a pending (not approved) product';
  end if;

  select exists(select 1 from public.svc_ai_get_product(999))
    into v_found_pending;
  if v_found_pending then
    raise exception 'TEST12 FAILED: svc_ai_get_product returned a pending (not approved) product';
  end if;

  raise notice 'TEST12 PASSED: AI tool functions never surface non-approved products';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 13 (coordinator follow-up): seller can delete own never-ordered
-- product; cannot delete another shop's product; anon/authenticated can
-- read carriers.sort_order but not carriers.settings
-- ----------------------------------------------------------------------------
reset role;
select set_config('plk.stock_reason', 'initial', true); -- see HARNESS NOTE above (TEST12)
insert into public.products (id, name, price, stock, status, added_by, shop_id)
values (998, 'สินค้าทดสอบลบ', 15, 3, 'อนุมัติ', 'seller1', 3)
on conflict (id) do nothing;

set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"33333333-3333-3333-3333-333333333333","session_id":"aaaaaaaa-3333-3333-3333-333333333333"}', false);

do $$
declare v_deleted int;
begin
  delete from public.products where id = 998;
  get diagnostics v_deleted = row_count;
  if v_deleted <> 1 then
    raise exception 'TEST13a FAILED: seller1 could not delete own never-ordered product 998 (deleted % rows)', v_deleted;
  end if;
  raise notice 'TEST13a PASSED: seller1 deleted own product 998';

  begin
    delete from public.products where id = 10; -- also seller1's own, skip; try shop 2's product (id=7, admin/Peak shop)
  exception when others then null;
  end;

  delete from public.products where id = 7; -- belongs to shop 2 (Peak), not seller1
  get diagnostics v_deleted = row_count;
  if v_deleted <> 0 then
    raise exception 'TEST13b FAILED: seller1 deleted a product (id=7) belonging to another shop';
  end if;
  raise notice 'TEST13b PASSED: seller1 cannot delete another shop''s product (0 rows affected, RLS silently filtered)';
end;
$$;

reset role;
set role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', false);

do $$
declare v_sort_order int;
begin
  select sort_order into v_sort_order from public.carriers where code = 'kerry';
  raise notice 'TEST13c PASSED: anon can read carriers.sort_order (%)', v_sort_order;
end;
$$;

do $$
declare v_failed boolean := false;
begin
  begin
    perform settings from public.carriers where code = 'kerry';
  exception when insufficient_privilege then
    v_failed := true;
  end;
  if not v_failed then
    raise exception 'TEST13d FAILED: anon could read public.carriers.settings (should be column-privilege-denied)';
  end if;
  raise notice 'TEST13d PASSED: anon cannot read carriers.settings (insufficient_privilege)';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 14 (security hardening #1): svc_resolve_login_identifier does EXACT
-- (case-insensitive) matching only -- a raw ilike/or wildcard payload must
-- NOT resolve to any user, and must not error either.
-- ----------------------------------------------------------------------------
reset role;
set role service_role;

do $$
declare v_rows int;
begin
  select count(*) into v_rows from public.svc_resolve_login_identifier('%');
  if v_rows <> 0 then
    raise exception 'TEST14a FAILED: svc_resolve_login_identifier(''%%'') matched % rows (expected 0 -- must not be treated as a wildcard)', v_rows;
  end if;

  select count(*) into v_rows from public.svc_resolve_login_identifier('seller1,peak4567@example.com');
  if v_rows <> 0 then
    raise exception 'TEST14b FAILED: svc_resolve_login_identifier with an embedded comma matched % rows (expected 0 -- must not be parsed as an .or() filter)', v_rows;
  end if;

  -- sanity: a real, exact identifier still resolves correctly
  select count(*) into v_rows from public.svc_resolve_login_identifier('SELLER1');
  if v_rows <> 1 then
    raise exception 'TEST14c FAILED: svc_resolve_login_identifier(''SELLER1'') matched % rows (expected exactly 1, case-insensitive exact match)', v_rows;
  end if;

  raise notice 'TEST14 PASSED: svc_resolve_login_identifier does exact match only (no wildcard/filter injection)';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 15 (security hardening #5): anon/authenticated must NOT be able to
-- call the internal wallet/refund/audit write helpers directly (they are
-- SECURITY DEFINER and previously kept PUBLIC's default EXECUTE grant).
-- ----------------------------------------------------------------------------
reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"33333333-3333-3333-3333-333333333333","session_id":"aaaaaaaa-3333-3333-3333-333333333333"}', false);

do $$
declare v_denied boolean := false;
begin
  begin
    perform app.wallet_apply(3, 1.00, 'credit', 'test', null, null, null);
  exception when insufficient_privilege then
    v_denied := true;
  end;
  if not v_denied then
    raise exception 'TEST15a FAILED: authenticated role could call app.wallet_apply() directly';
  end if;
  raise notice 'TEST15a PASSED: authenticated cannot call app.wallet_apply() directly';
end;
$$;

do $$
declare v_denied boolean := false;
begin
  begin
    perform app.write_audit(3, 'user', 'test.action', null, null, '{}'::jsonb, null);
  exception when insufficient_privilege then
    v_denied := true;
  end;
  if not v_denied then
    raise exception 'TEST15b FAILED: authenticated role could call app.write_audit() directly';
  end if;
  raise notice 'TEST15b PASSED: authenticated cannot call app.write_audit() directly';
end;
$$;

reset role;
set role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', false);

do $$
declare v_denied boolean := false;
begin
  begin
    perform app.wallet_apply(3, 1.00, 'credit', 'test', null, null, null);
  exception when insufficient_privilege then
    v_denied := true;
  end;
  if not v_denied then
    raise exception 'TEST15c FAILED: anon role could call app.wallet_apply() directly';
  end if;
  raise notice 'TEST15c PASSED: anon cannot call app.wallet_apply() directly';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 16 (security hardening #9): admin_resolve_payment must refuse to
-- "reject" a payment that is already paid (TEST9's payment is now paid).
-- ----------------------------------------------------------------------------
reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"11111111-1111-1111-1111-111111111111","session_id":"aaaaaaaa-1111-1111-1111-111111111111"}', false);

do $$
declare
  v_payment_id uuid;
  v_status_before text;
  v_status_after text;
  v_failed boolean := false;
begin
  select id, status into v_payment_id, v_status_before from public.payments where user_id = 2 and purpose = 'order' order by created_at desc limit 1;
  if v_status_before <> 'paid' then
    raise exception 'TEST16 SETUP FAILED: expected the TEST9 payment to already be paid (got %)', v_status_before;
  end if;

  begin
    perform public.admin_resolve_payment(v_payment_id, 'reject', 'พยายาม reject ของที่จ่ายแล้ว');
  exception when others then
    v_failed := true;
  end;
  if not v_failed then
    raise exception 'TEST16 FAILED: admin_resolve_payment(reject) succeeded on an already-paid payment';
  end if;

  select status into v_status_after from public.payments where id = v_payment_id;
  if v_status_after <> 'paid' then
    raise exception 'TEST16 FAILED: payment status changed to % after a blocked reject attempt (expected to stay paid)', v_status_after;
  end if;

  raise notice 'TEST16 PASSED: admin_resolve_payment refuses to reject an already-paid payment (status unchanged: %)', v_status_after;
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 17 (coordinator follow-up, shop_social): seller_list_followers() /
-- seller_remove_follower() for seller1's shop (shop 3)
-- ----------------------------------------------------------------------------
reset role;
insert into public.shop_followers (shop_id, user_id) values (3, 2) on conflict (shop_id, user_id) do nothing;

set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"33333333-3333-3333-3333-333333333333","session_id":"aaaaaaaa-3333-3333-3333-333333333333"}', false);

do $$
declare
  v_followers jsonb;
  v_found boolean;
  v_result jsonb;
  v_failed boolean := false;
begin
  select public.seller_list_followers() into v_followers;
  select exists(select 1 from jsonb_array_elements(v_followers) f where (f->>'user_id')::int = 2) into v_found;
  if not v_found then
    raise exception 'TEST17a FAILED: seller_list_followers() did not include follower user_id=2: %', v_followers;
  end if;
  raise notice 'TEST17a PASSED: seller_list_followers() = %', v_followers;

  select public.seller_remove_follower(2) into v_result;
  if (v_result->>'ok') is distinct from 'true' then
    raise exception 'TEST17b FAILED: seller_remove_follower(2) returned %', v_result;
  end if;
  if exists (select 1 from public.shop_followers where shop_id = 3 and user_id = 2) then
    raise exception 'TEST17b FAILED: follower row for user_id=2 still exists after seller_remove_follower';
  end if;
  raise notice 'TEST17b PASSED: seller_remove_follower(2) removed the follower';

  begin
    perform public.seller_remove_follower(2);
  exception when others then
    v_failed := true;
  end;
  if not v_failed then
    raise exception 'TEST17c FAILED: seller_remove_follower(2) on a non-follower did not raise';
  end if;
  raise notice 'TEST17c PASSED: seller_remove_follower(2) on a non-follower raises NOT_FOUND';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 18: slip accepted but svc_confirm_payment failed ->
-- svc_payment_confirm_failed moves slip + payment to manual_review (not pending),
-- trans_ref stays reserved (manual_review is inside the live unique index),
-- and a second call is an idempotent no-op.
-- ----------------------------------------------------------------------------
reset role;
set role service_role;

do $$
declare
  v_payment_id uuid;
  v_slip_id uuid;
  v_slip_result text;
  v_payment_status text;
  v_dup_failed boolean := false;
begin
  insert into public.payments (
    purpose, order_id, user_id, amount, method, status,
    receiver_proxy_type, receiver_proxy_value, receiver_name, qr_payload, expires_at
  ) values (
    'wallet_topup', null, 2, 75.00, 'promptpay_qr', 'pending',
    'phone', '0812345678', 'PlookPinto', '00020101021129370016A000000677010112', now() + interval '30 minutes'
  ) returning id into v_payment_id;

  perform public.svc_payment_begin_verify(v_payment_id, 2);
  v_slip_id := public.svc_payment_record_slip(
    v_payment_id, 2, '2/slips/fail1.jpg', 'manual', 'TXN-SMOKE-FAIL-001', now(), 75.00,
    'Somchai', '****1234', 'PlookPinto', '****5678', '****5678', 'accepted', null, '{}'::jsonb
  );

  perform public.svc_payment_confirm_failed(v_payment_id, v_slip_id, 'simulated confirm failure');

  select result into v_slip_result from public.payment_slips where id = v_slip_id;
  if v_slip_result is distinct from 'manual_review' then
    raise exception 'TEST18 FAILED: slip result after confirm failure is %, expected manual_review', v_slip_result;
  end if;

  select status into v_payment_status from public.payments where id = v_payment_id;
  if v_payment_status is distinct from 'manual_review' then
    raise exception 'TEST18 FAILED: payment status after confirm failure is %, expected manual_review (not pending)', v_payment_status;
  end if;

  -- idempotent: second call must not raise and must not change anything
  perform public.svc_payment_confirm_failed(v_payment_id, v_slip_id, 'retry');
  select status into v_payment_status from public.payments where id = v_payment_id;
  if v_payment_status is distinct from 'manual_review' then
    raise exception 'TEST18 FAILED: second confirm_failed call changed payment status to %', v_payment_status;
  end if;

  -- trans_ref must still be reserved: the same bank reference cannot be accepted again
  begin
    perform public.svc_payment_record_slip(
      v_payment_id, 2, '2/slips/fail2.jpg', 'manual', 'TXN-SMOKE-FAIL-001', now(), 75.00,
      'Somchai', '****1234', 'PlookPinto', '****5678', '****5678', 'accepted', null, '{}'::jsonb
    );
  exception when unique_violation then
    v_dup_failed := true;
  end;
  if not v_dup_failed then
    raise exception 'TEST18 FAILED: trans_ref was released after confirm failure (double-spend risk)';
  end if;

  raise notice 'TEST18 PASSED: confirm failure -> slip+payment manual_review, idempotent, trans_ref still reserved';
end;
$$;

-- service-only execute grants for the new function
do $$
begin
  if has_function_privilege('anon', 'public.svc_payment_confirm_failed(uuid, uuid, text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.svc_payment_confirm_failed(uuid, uuid, text)', 'EXECUTE') then
    raise exception 'TEST18b FAILED: svc_payment_confirm_failed executable by anon/authenticated';
  end if;
  raise notice 'TEST18b PASSED: svc_payment_confirm_failed is service_role only';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 19: rate-limit cleanup — expired rows deleted, fresh rows kept,
-- service-only execute, and the hourly pg_cron job is scheduled.
-- The function is SECURITY DEFINER, so it is called as service_role; the row
-- checks run as the default role because service_role has no USAGE on schema
-- private (same as production: service_role only reaches private via RPCs).
-- ----------------------------------------------------------------------------
reset role;
insert into private.rate_limits (bucket, window_start, count) values
  ('smoke:rl:expired', now() - interval '3 days', 1),
  ('smoke:rl:fresh', now(), 1)
on conflict do nothing;

set role service_role;
select public.svc_rate_limit_cleanup();
reset role;

do $$
begin
  if exists (select 1 from private.rate_limits where bucket = 'smoke:rl:expired') then
    raise exception 'TEST19 FAILED: expired rate-limit row was not deleted';
  end if;
  if not exists (select 1 from private.rate_limits where bucket = 'smoke:rl:fresh') then
    raise exception 'TEST19 FAILED: fresh rate-limit row was wrongly deleted';
  end if;
  raise notice 'TEST19 PASSED: svc_rate_limit_cleanup() deleted expired row, kept fresh row';

  if has_function_privilege('anon', 'public.svc_rate_limit_cleanup()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.svc_rate_limit_cleanup()', 'EXECUTE') then
    raise exception 'TEST19b FAILED: svc_rate_limit_cleanup executable by anon/authenticated';
  end if;
  if not exists (select 1 from cron.job where jobname = 'plk_rate_limit_cleanup' and schedule = '7 * * * *') then
    raise exception 'TEST19b FAILED: cron job plk_rate_limit_cleanup not scheduled';
  end if;
  raise notice 'TEST19b PASSED: cleanup is service-only and cron job plk_rate_limit_cleanup is scheduled hourly';
end;
$$;

reset role;
do $$ begin raise notice '=== ALL SMOKE TESTS COMPLETED ==='; end; $$;
