-- ============================================================================
-- smoke_v3_10_qc.sql — BE-8 QC tests 38–45 (DESIGN-V3 F.3; 44–45 = C5 replay, C6 scope)
-- Roles/claims switched with `execute 'set role …'` + set_config(), the same
-- mechanism smoke.sql uses. Fixtures from smoke_v3_00_fixtures (user 4 staff1).
--   user 1 Peak (admin, session aaaaaaaa-1111-…)
--   user 2 Peak4567 (buyer, session aaaaaaaa-2222-…)
--   user 3 seller1 (owns shop 3, session aaaaaaaa-3333-…)
--   user 4 staff1 (staff, session aaaaaaaa-4444-…)
-- Products created here: 9101 (shop 3, stock 20, sold 7), 9102 (shop 3, stock 3),
-- 9103 (shop 3, stock 0), 9104 (shop 2, stock 5).
-- NOTE: each file runs as one transaction, so raw inserts into products run with
-- plk.stock_reason = 'initial' (an empty GUC would violate stock_movements.reason).
-- ============================================================================

reset role;
select set_config('request.jwt.claims', '', false);

-- Self-contained session setup for users 1–3 (same pattern as smoke.sql). If smoke.sql
-- aborted, its auth/2FA rows were rolled back, so this file must not depend on them.
do $$
declare
  v_auth_1 uuid := '11111111-1111-1111-1111-111111111111';
  v_auth_2 uuid := '22222222-2222-2222-2222-222222222222';
  v_auth_3 uuid := '33333333-3333-3333-3333-333333333333';
  v_sess_1 uuid := 'aaaaaaaa-1111-1111-1111-111111111111';
  v_sess_2 uuid := 'aaaaaaaa-2222-2222-2222-222222222222';
  v_sess_3 uuid := 'aaaaaaaa-3333-3333-3333-333333333333';
begin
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

do $$
begin
  perform set_config('plk.stock_reason', 'initial', true);
  perform set_config('plk.stock_note', '', true);

  insert into public.products (id, name, price, stock, sold, status, added_by, shop_id)
  values
    (9101, 'QC ทดสอบ ผักกาด', 50, 20, 7, 'อนุมัติ', 'seller1', 3),
    (9102, 'QC ทดสอบ มะนาว', 10, 3, 0, 'อนุมัติ', 'seller1', 3),
    (9103, 'QC ทดสอบ หมดสต็อก', 10, 0, 0, 'อนุมัติ', 'seller1', 3),
    (9104, 'QC ทดสอบ ร้านอื่น', 10, 5, 0, 'อนุมัติ', 'Peak', 2);

  perform set_config('plk.stock_reason', '', true);
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 38: staff_record_qc accepted-only → no stock change, no ledger row;
--          reject with enough stock → stock down, ledger reason qc_reject with
--          note 'QC #<id>', invariant sum(change_qty) = stock holds for all products
-- ----------------------------------------------------------------------------
reset role;
do $$
declare
  v_res jsonb;
  v_before integer;
  v_after integer;
  v_ledger record;
  v_bad_count integer;
begin
  -- accepted-only
  select count(*) into v_before from public.stock_movements where product_id = 9101;

  execute 'set role authenticated';
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"44444444-4444-4444-4444-444444444444","session_id":"aaaaaaaa-4444-4444-4444-444444444444"}', false);
  v_res := public.staff_record_qc(9101, 10, 0, null, null, '{}', null);
  execute 'reset role';

  if (v_res->>'stock_deducted')::int <> 0 or (v_res->>'shortfall_qty')::int <> 0 then
    raise exception 'TEST38 FAILED: accepted-only deducted stock: %', v_res;
  end if;
  if (select stock from public.products where id = 9101) <> 20 then
    raise exception 'TEST38 FAILED: accepted-only changed stock (expected 20)';
  end if;
  select count(*) into v_after from public.stock_movements where product_id = 9101;
  if v_after <> v_before then
    raise exception 'TEST38 FAILED: accepted-only wrote % ledger row(s)', v_after - v_before;
  end if;

  -- reject 4 with stock 20
  execute 'set role authenticated';
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"44444444-4444-4444-4444-444444444444","session_id":"aaaaaaaa-4444-4444-4444-444444444444"}', false);
  v_res := public.staff_record_qc(9101, 6, 4, 'bruised', 'ทดสอบ 38', array['44444444-4444-4444-4444-444444444444/qc/t38-a.jpg'], null);
  execute 'reset role';

  if (v_res->>'stock_before')::int <> 20 or (v_res->>'stock_after')::int <> 16
     or (v_res->>'stock_deducted')::int <> 4 or (v_res->>'shortfall_qty')::int <> 0
     or (v_res->>'warning') is not null then
    raise exception 'TEST38 FAILED: reject result unexpected: %', v_res;
  end if;
  if (select stock from public.products where id = 9101) <> 16 then
    raise exception 'TEST38 FAILED: stock after reject is not 16';
  end if;

  select sm.* into v_ledger
  from public.stock_movements sm
  where sm.product_id = 9101 and sm.reason = 'qc_reject'
  order by sm.id desc limit 1;

  if v_ledger.id is null then
    raise exception 'TEST38 FAILED: no qc_reject ledger row';
  end if;
  if v_ledger.change_qty <> -4 or v_ledger.balance_after <> 16
     or v_ledger.note is distinct from ('QC #' || (v_res->>'qc_id')) then
    raise exception 'TEST38 FAILED: ledger row wrong: qty=% balance=% note=%', v_ledger.change_qty, v_ledger.balance_after, v_ledger.note;
  end if;

  select count(*) into v_bad_count
  from public.products p
  where p.stock <> coalesce((select sum(sm.change_qty) from public.stock_movements sm where sm.product_id = p.id), 0);
  if v_bad_count <> 0 then
    raise exception 'TEST38 FAILED: % products break sum(change_qty)=stock', v_bad_count;
  end if;

  raise notice 'TEST38 PASSED: accepted-only has no stock/ledger change; reject 4 deducts via qc_reject ledger (note QC #id); invariant holds';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 39: reject > stock → stock 0, shortfall correct, warning set;
--          stock already 0 → no ledger row, shortfall = rejected
-- ----------------------------------------------------------------------------
reset role;
do $$
declare
  v_res jsonb;
  v_before integer;
  v_after integer;
  v_qc_id bigint;
  v_sum integer;
begin
  execute 'set role authenticated';
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"44444444-4444-4444-4444-444444444444","session_id":"aaaaaaaa-4444-4444-4444-444444444444"}', false);
  v_res := public.staff_record_qc(9102, 0, 5, 'rotten', null, array['44444444-4444-4444-4444-444444444444/qc/t39-a.jpg'], null);
  execute 'reset role';

  if (v_res->>'stock_deducted')::int <> 3 or (v_res->>'shortfall_qty')::int <> 2 or (v_res->>'stock_after')::int <> 0 then
    raise exception 'TEST39 FAILED: reject > stock result unexpected: %', v_res;
  end if;
  if (v_res->>'warning') is null then
    raise exception 'TEST39 FAILED: shortfall warning missing';
  end if;
  if (select stock from public.products where id = 9102) <> 0 then
    raise exception 'TEST39 FAILED: stock not 0 after reject > stock';
  end if;

  -- stock already 0 now
  select count(*) into v_before from public.stock_movements where product_id = 9102;

  execute 'set role authenticated';
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"44444444-4444-4444-4444-444444444444","session_id":"aaaaaaaa-4444-4444-4444-444444444444"}', false);
  v_res := public.staff_record_qc(9102, 1, 2, 'rotten', null, array['44444444-4444-4444-4444-444444444444/qc/t39-b.jpg'], null);
  execute 'reset role';

  v_qc_id := (v_res->>'qc_id')::bigint;
  select count(*) into v_after from public.stock_movements where product_id = 9102;

  if (v_res->>'stock_deducted')::int <> 0 or (v_res->>'shortfall_qty')::int <> 2 then
    raise exception 'TEST39 FAILED: zero-stock reject result unexpected: %', v_res;
  end if;
  if v_after <> v_before then
    raise exception 'TEST39 FAILED: zero-stock reject wrote a ledger row';
  end if;
  if (select shortfall_qty from public.qc_records where id = v_qc_id) <> 2 then
    raise exception 'TEST39 FAILED: qc_records.shortfall_qty not stored';
  end if;

  select coalesce(sum(change_qty), 0) into v_sum
  from public.stock_movements where product_id = 9102 and reason = 'qc_reject';
  if v_sum <> -3 then
    raise exception 'TEST39 FAILED: qc_reject ledger sum for 9102 is % (expected -3)', v_sum;
  end if;

  raise notice 'TEST39 PASSED: reject > stock leaves 0 with shortfall 2 + warning; zero stock writes no ledger row and shortfall = rejected';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 40: validation — no photo, 6 photos, invalid path, reject without
--          reason, 0/0 quantities, buyer FORBIDDEN
-- ----------------------------------------------------------------------------
reset role;
do $$
declare
  v_msg text;
  v_staff_photo text := '44444444-4444-4444-4444-444444444444/qc/t40.jpg';
begin
  execute 'set role authenticated';
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"44444444-4444-4444-4444-444444444444","session_id":"aaaaaaaa-4444-4444-4444-444444444444"}', false);

  -- no photo
  v_msg := null;
  begin
    perform public.staff_record_qc(9101, 0, 1, 'bruised', null, '{}', null);
  exception when others then v_msg := sqlerrm; end;
  if v_msg is distinct from 'QC_PHOTO_REQUIRED' then
    execute 'reset role';
    raise exception 'TEST40 FAILED: no photo returned % (expected QC_PHOTO_REQUIRED)', v_msg;
  end if;

  -- 6 photos
  v_msg := null;
  begin
    perform public.staff_record_qc(9101, 0, 1, 'bruised', null, array[
      v_staff_photo, v_staff_photo, v_staff_photo, v_staff_photo, v_staff_photo, v_staff_photo], null);
  exception when others then v_msg := sqlerrm; end;
  if v_msg is distinct from 'QC_PHOTO_REQUIRED' then
    execute 'reset role';
    raise exception 'TEST40 FAILED: 6 photos returned % (expected QC_PHOTO_REQUIRED)', v_msg;
  end if;

  -- path under another user's folder
  v_msg := null;
  begin
    perform public.staff_record_qc(9101, 0, 1, 'bruised', null, array['11111111-1111-1111-1111-111111111111/qc/x.jpg'], null);
  exception when others then v_msg := sqlerrm; end;
  if v_msg is distinct from 'INVALID_PATH' then
    execute 'reset role';
    raise exception 'TEST40 FAILED: foreign path returned % (expected INVALID_PATH)', v_msg;
  end if;

  -- path in own folder but not under qc/ (refund folder)
  v_msg := null;
  begin
    perform public.staff_record_qc(9101, 0, 1, 'bruised', null, array['44444444-4444-4444-4444-444444444444/refunds/x.jpg'], null);
  exception when others then v_msg := sqlerrm; end;
  if v_msg is distinct from 'INVALID_PATH' then
    execute 'reset role';
    raise exception 'TEST40 FAILED: refunds path returned % (expected INVALID_PATH)', v_msg;
  end if;

  -- path traversal inside own qc/ prefix
  v_msg := null;
  begin
    perform public.staff_record_qc(9101, 0, 1, 'bruised', null, array['44444444-4444-4444-4444-444444444444/qc/../../x.jpg'], null);
  exception when others then v_msg := sqlerrm; end;
  if v_msg is distinct from 'INVALID_PATH' then
    execute 'reset role';
    raise exception 'TEST40 FAILED: traversal path returned % (expected INVALID_PATH)', v_msg;
  end if;

  -- reject without reason
  v_msg := null;
  begin
    perform public.staff_record_qc(9101, 0, 1, null, null, array[v_staff_photo], null);
  exception when others then v_msg := sqlerrm; end;
  if v_msg is distinct from 'QC_REASON_REQUIRED' then
    execute 'reset role';
    raise exception 'TEST40 FAILED: reject without reason returned % (expected QC_REASON_REQUIRED)', v_msg;
  end if;

  -- 0 / 0
  v_msg := null;
  begin
    perform public.staff_record_qc(9101, 0, 0, null, null, '{}', null);
  exception when others then v_msg := sqlerrm; end;
  if v_msg is distinct from 'QC_QTY_INVALID' then
    execute 'reset role';
    raise exception 'TEST40 FAILED: 0/0 returned % (expected QC_QTY_INVALID)', v_msg;
  end if;

  -- buyer -> FORBIDDEN
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaaa-2222-2222-2222-222222222222"}', false);
  v_msg := null;
  begin
    perform public.staff_record_qc(9101, 1, 0, null, null, '{}', null);
  exception when others then v_msg := sqlerrm; end;
  if v_msg is distinct from 'FORBIDDEN' then
    execute 'reset role';
    raise exception 'TEST40 FAILED: buyer returned % (expected FORBIDDEN)', v_msg;
  end if;

  execute 'reset role';
  raise notice 'TEST40 PASSED: QC_PHOTO_REQUIRED (none / 6), INVALID_PATH (foreign, refunds, traversal), QC_REASON_REQUIRED, QC_QTY_INVALID, buyer FORBIDDEN';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 41: trigger rules — seller cannot write stock directly; the QC deduction
--          leaves sold / status / price untouched
-- ----------------------------------------------------------------------------
reset role;
do $$
declare
  v_err text;
  v_stock_before integer;
  v_stock_after integer;
  v_sold integer;
  v_status text;
  v_price numeric;
  v_res jsonb;
begin
  -- seller1 (user 3) cannot update stock directly
  select stock into v_stock_before from public.products where id = 9101;

  execute 'set role authenticated';
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"33333333-3333-3333-3333-333333333333","session_id":"aaaaaaaa-3333-3333-3333-333333333333"}', false);
  begin
    update public.products set stock = 999 where id = 9101;
  exception when others then v_err := sqlerrm; end;
  execute 'reset role';

  select stock into v_stock_after from public.products where id = 9101;
  if v_stock_after is distinct from v_stock_before or v_stock_after = 999 then
    raise exception 'TEST41 FAILED: seller changed stock directly (stock now %)', v_stock_after;
  end if;

  -- QC deduction keeps sold / status / price
  select sold, status, price into v_sold, v_status, v_price from public.products where id = 9101;
  if v_sold <> 7 or v_status <> 'อนุมัติ' or v_price <> 50 then
    raise exception 'TEST41 FAILED: precondition sold/status/price changed before QC (sold %, status %, price %)', v_sold, v_status, v_price;
  end if;

  execute 'set role authenticated';
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"44444444-4444-4444-4444-444444444444","session_id":"aaaaaaaa-4444-4444-4444-444444444444"}', false);
  v_res := public.staff_record_qc(9101, 0, 1, 'packaging', null, array['44444444-4444-4444-4444-444444444444/qc/t41.jpg'], null);
  execute 'reset role';

  select stock, sold, status, price into v_stock_after, v_sold, v_status, v_price from public.products where id = 9101;
  if v_stock_after <> v_stock_before - 1 then
    raise exception 'TEST41 FAILED: QC reject 1 did not reduce stock (% -> %)', v_stock_before, v_stock_after;
  end if;
  if v_sold <> 7 or v_status <> 'อนุมัติ' or v_price <> 50 then
    raise exception 'TEST41 FAILED: QC deduction changed sold/status/price (sold %, status %, price %)', v_sold, v_status, v_price;
  end if;

  raise notice 'TEST41 PASSED: seller cannot set stock directly (%); QC deduction only changes stock (sold/status/price kept)', coalesce(v_err, 'no error, stock unchanged');
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 42: criteria — admin upsert OK, staff FORBIDDEN, bad image URL
--          VALIDATION_ERROR, buyer sees only active rows
-- ----------------------------------------------------------------------------
reset role;
do $$
declare
  v_msg text;
  v_res jsonb;
  v_id integer;
  v_list jsonb;
  v_active_in_table integer;
  v_inactive_id integer;
  v_has_inactive boolean;
begin
  -- admin upsert OK (active)
  execute 'set role authenticated';
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"11111111-1111-1111-1111-111111111111","session_id":"aaaaaaaa-1111-1111-1111-111111111111"}', false);
  v_res := public.admin_upsert_qc_criteria(null, 'ทดสอบ', 'หัวข้อทดสอบ 42', 'คำอธิบาย', 'https://example.supabase.co/storage/v1/object/public/public-media/11111111-1111-1111-1111-111111111111/qc-criteria/a.jpg', 9, true);
  v_id := (v_res->>'id')::integer;
  execute 'reset role';

  if v_id is null then
    raise exception 'TEST42 FAILED: admin upsert returned %', v_res;
  end if;

  -- admin upsert inactive row (for visibility check below)
  execute 'set role authenticated';
  v_res := public.admin_upsert_qc_criteria(null, 'ทดสอบ', 'หัวข้อซ่อน 42', null, null, 10, false);
  v_inactive_id := (v_res->>'id')::integer;
  execute 'reset role';

  -- staff -> FORBIDDEN
  execute 'set role authenticated';
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"44444444-4444-4444-4444-444444444444","session_id":"aaaaaaaa-4444-4444-4444-444444444444"}', false);
  v_msg := null;
  begin
    perform public.admin_upsert_qc_criteria(null, 'ทดสอบ', 'staff', null, null, 0, true);
  exception when others then v_msg := sqlerrm; end;
  execute 'reset role';
  if v_msg is distinct from 'FORBIDDEN' then
    raise exception 'TEST42 FAILED: staff upsert returned % (expected FORBIDDEN)', v_msg;
  end if;

  -- image URL outside public-media -> VALIDATION_ERROR
  execute 'set role authenticated';
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"11111111-1111-1111-1111-111111111111","session_id":"aaaaaaaa-1111-1111-1111-111111111111"}', false);
  v_msg := null;
  begin
    perform public.admin_upsert_qc_criteria(null, 'ทดสอบ', 'bad url', null, 'https://evil.example.com/img.jpg', 0, true);
  exception when others then v_msg := sqlerrm; end;
  execute 'reset role';
  if v_msg is distinct from 'VALIDATION_ERROR' then
    raise exception 'TEST42 FAILED: bad image URL returned % (expected VALIDATION_ERROR)', v_msg;
  end if;

  -- buyer sees only active rows
  execute 'set role authenticated';
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaaa-2222-2222-2222-222222222222"}', false);
  v_list := public.list_qc_criteria();
  v_has_inactive := exists (
    select 1 from jsonb_array_elements(v_list) e where (e->>'id')::integer = v_inactive_id
  );
  execute 'reset role';

  select count(*) into v_active_in_table from public.qc_criteria where is_active;
  if v_has_inactive then
    raise exception 'TEST42 FAILED: buyer sees inactive criteria %', v_inactive_id;
  end if;
  if jsonb_array_length(v_list) <> v_active_in_table then
    raise exception 'TEST42 FAILED: buyer list has % rows, active rows = %', jsonb_array_length(v_list), v_active_in_table;
  end if;

  -- admin with include_inactive sees the hidden row
  execute 'set role authenticated';
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"11111111-1111-1111-1111-111111111111","session_id":"aaaaaaaa-1111-1111-1111-111111111111"}', false);
  v_list := public.list_qc_criteria(true);
  execute 'reset role';
  if not exists (select 1 from jsonb_array_elements(v_list) e where (e->>'id')::integer = v_inactive_id) then
    raise exception 'TEST42 FAILED: admin include_inactive does not show the hidden row';
  end if;

  raise notice 'TEST42 PASSED: admin upsert OK; staff FORBIDDEN; non-public-media URL VALIDATION_ERROR; buyer sees only active criteria';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 43: admin_qc_shop_stats rates (5 rejected of 100 accepted → 0.0476),
--          admin_ack_qc_shortfall, seller can read own-shop qc_records only
-- ----------------------------------------------------------------------------
reset role;
do $$
declare
  v_stats jsonb;
  v_shop3 jsonb;
  v_shop2 jsonb;
  v_raw_shop2_id bigint;
  v_shortfall_id bigint;
  v_accepted_only_id bigint;
  v_msg text;
  v_res jsonb;
  v_count_own bigint;
  v_count_other bigint;
  v_count_by_id bigint;
  v_rows jsonb;
begin
  -- controlled rows in a far-future window so other tests do not affect the rates
  insert into public.qc_records (product_id, shop_id, accepted_qty, rejected_qty, reason, photo_paths, recorded_by, recorded_at)
  values (9101, 3, 100, 5, 'bruised', array['44444444-4444-4444-4444-444444444444/qc/t43-a.jpg'], 4, timestamptz '2030-01-15 10:00:00+07');

  insert into public.qc_records (product_id, shop_id, accepted_qty, rejected_qty, reason, photo_paths, recorded_by, recorded_at)
  values (9104, 2, 0, 5, 'rotten', array['44444444-4444-4444-4444-444444444444/qc/t43-b.jpg'], 4, timestamptz '2030-01-15 11:00:00+07')
  returning id into v_raw_shop2_id;

  execute 'set role authenticated';
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"11111111-1111-1111-1111-111111111111","session_id":"aaaaaaaa-1111-1111-1111-111111111111"}', false);
  v_stats := public.admin_qc_shop_stats(date '2030-01-15', date '2030-01-15');
  execute 'reset role';

  select e into v_shop3 from jsonb_array_elements(v_stats) e where (e->>'shop_id')::integer = 3;
  select e into v_shop2 from jsonb_array_elements(v_stats) e where (e->>'shop_id')::integer = 2;

  if v_shop3 is null or v_shop2 is null then
    raise exception 'TEST43 FAILED: shop stats missing rows: %', v_stats;
  end if;
  if (v_shop3->>'reject_rate')::numeric <> 0.0476 or (v_shop3->>'rejected_qty')::int <> 5 or (v_shop3->>'accepted_qty')::int <> 100 then
    raise exception 'TEST43 FAILED: shop 3 stats wrong: %', v_shop3;
  end if;
  if (v_shop3->>'top_reason') is distinct from 'bruised' or (v_shop2->>'top_reason') is distinct from 'rotten' then
    raise exception 'TEST43 FAILED: top_reason wrong: % / %', v_shop3->>'top_reason', v_shop2->>'top_reason';
  end if;
  if (v_stats->0->>'shop_id')::int <> 2 then
    raise exception 'TEST43 FAILED: stats not sorted by reject_rate desc: %', v_stats;
  end if;

  -- shortfall: reject 2 on zero-stock product 9102 recorded earlier (TEST 39) and accepted-only record of 9101
  select id into v_shortfall_id from public.qc_records where product_id = 9102 and shortfall_qty > 0 order by id desc limit 1;
  select id into v_accepted_only_id from public.qc_records where product_id = 9101 and rejected_qty = 0 order by id limit 1;

  execute 'set role authenticated';
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"11111111-1111-1111-1111-111111111111","session_id":"aaaaaaaa-1111-1111-1111-111111111111"}', false);
  v_res := public.admin_ack_qc_shortfall(v_shortfall_id, 'รับทราบ ทดสอบ 43');
  v_msg := null;
  begin
    perform public.admin_ack_qc_shortfall(v_accepted_only_id, 'ไม่ควรผ่าน');
  exception when others then v_msg := sqlerrm; end;
  v_rows := public.admin_list_qc_records(current_date - 1, current_date + 1, null, true, 50, 0);
  execute 'reset role';

  if (v_res->>'shortfall_ack_at') is null then
    raise exception 'TEST43 FAILED: ack did not return shortfall_ack_at: %', v_res;
  end if;
  if v_msg is distinct from 'INVALID_STATE' then
    raise exception 'TEST43 FAILED: ack on zero shortfall returned % (expected INVALID_STATE)', v_msg;
  end if;
  if not exists (select 1 from jsonb_array_elements(v_rows) e where (e->>'id')::bigint = v_shortfall_id and e->>'shortfall_ack_at' is not null) then
    raise exception 'TEST43 FAILED: admin list (only shortfall) does not show acked row';
  end if;

  -- seller1 (shop 3) reads own shop rows only
  execute 'set role authenticated';
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"33333333-3333-3333-3333-333333333333","session_id":"aaaaaaaa-3333-3333-3333-333333333333"}', false);
  select count(*) into v_count_own from public.qc_records where shop_id = 3;
  select count(*) into v_count_other from public.qc_records where shop_id = 2;
  select count(*) into v_count_by_id from public.qc_records where id = v_raw_shop2_id;
  execute 'reset role';

  if v_count_own < 1 then
    raise exception 'TEST43 FAILED: seller1 cannot read own shop qc_records';
  end if;
  if v_count_other <> 0 or v_count_by_id <> 0 then
    raise exception 'TEST43 FAILED: seller1 can read another shop qc_records (% / %)', v_count_other, v_count_by_id;
  end if;

  -- staff reads through the RPC (default window = last 7 days)
  execute 'set role authenticated';
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"44444444-4444-4444-4444-444444444444","session_id":"aaaaaaaa-4444-4444-4444-444444444444"}', false);
  v_rows := public.staff_list_qc_records();
  execute 'reset role';
  if jsonb_array_length(v_rows) < 1 then
    raise exception 'TEST43 FAILED: staff_list_qc_records returned no rows';
  end if;

  raise notice 'TEST43 PASSED: shop rate 5/105 = 0.0476, sorted by rate, top_reason; ack OK / INVALID_STATE; seller reads own shop only';
end;
$$;

reset role;
select set_config('request.jwt.claims', '', false);

-- ----------------------------------------------------------------------------
-- TEST 44 (C5): same client_request_id replays the original result and does
--               not deduct stock again
-- ----------------------------------------------------------------------------
reset role;
do $$
declare
  v_req uuid := '44440000-0000-4000-8000-000000000044';
  v_stock_start integer;
  v_stock_end integer;
  v_first jsonb;
  v_second jsonb;
  v_qc_rows integer;
  v_ledger_rows integer;
begin
  select stock into v_stock_start from public.products where id = 9101;

  execute 'set role authenticated';
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"44444444-4444-4444-4444-444444444444","session_id":"aaaaaaaa-4444-4444-4444-444444444444"}', false);
  v_first := public.staff_record_qc(9101, 0, 2, 'packaging', null, array['44444444-4444-4444-4444-444444444444/qc/t44.jpg'], null, v_req);
  v_second := public.staff_record_qc(9101, 0, 2, 'packaging', null, array['44444444-4444-4444-4444-444444444444/qc/t44.jpg'], null, v_req);
  execute 'reset role';

  if v_first->>'replayed' <> 'false' then
    raise exception 'TEST44 FAILED: first call replayed = % (expected false)', v_first->>'replayed';
  end if;
  if v_second->>'replayed' <> 'true' then
    raise exception 'TEST44 FAILED: second call replayed = % (expected true)', v_second->>'replayed';
  end if;
  if v_second->>'qc_id' <> v_first->>'qc_id'
     or v_second->>'stock_deducted' <> v_first->>'stock_deducted'
     or v_second->>'stock_before' <> v_first->>'stock_before'
     or v_second->>'stock_after' <> v_first->>'stock_after' then
    raise exception 'TEST44 FAILED: replay result differs from original: % vs %', v_second, v_first;
  end if;

  select stock into v_stock_end from public.products where id = 9101;
  if v_stock_end <> v_stock_start - 2 then
    raise exception 'TEST44 FAILED: stock % -> % (expected deducted once: %)', v_stock_start, v_stock_end, v_stock_start - 2;
  end if;

  select count(*) into v_qc_rows from public.qc_records where client_request_id = v_req;
  if v_qc_rows <> 1 then
    raise exception 'TEST44 FAILED: % qc_records rows for one client_request_id (expected 1)', v_qc_rows;
  end if;

  select count(*) into v_ledger_rows from public.stock_movements sm
  where sm.product_id = 9101 and sm.reason = 'qc_reject' and sm.note = 'QC #' || (v_first->>'qc_id');
  if v_ledger_rows <> 1 then
    raise exception 'TEST44 FAILED: % qc_reject ledger rows for the QC (expected 1)', v_ledger_rows;
  end if;

  raise notice 'TEST44 PASSED: replay returns original result with replayed=true; stock deducted once; one record and one ledger row';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 45 (C6): staff B lists only own QC records; staff A does not see B's;
--               admin sees all
-- ----------------------------------------------------------------------------
reset role;
do $$
declare
  v_auth_5 uuid := '66666666-6666-6666-6666-666666666666';
  v_sess_5 uuid := 'aaaaaaaa-6666-6666-6666-666666666666';
  v_staff2 integer;
  v_b_qc jsonb;
  v_b_id bigint;
  v_a_id bigint;
  v_list jsonb;
begin
  -- explicit id (earlier fixtures insert explicit ids without advancing the sequence)
  insert into public.users (id, username, password_hash, level, first_name, last_name, email, wallet_balance)
  values ((select coalesce(max(u.id), 0) + 1 from public.users u), 'qc_staff2', '$2b$10$abcdefghijklmnopqrstuv', 'staff', 'Second', 'Staff', 'staff2@example.com', 0.00)
  returning id into v_staff2;
  perform setval('public.users_id_seq', (select max(u.id) from public.users u));

  insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
  values (v_auth_5, 'staff2@example.com', now(), jsonb_build_object('legacy_user_id', v_staff2));
  update public.users set auth_user_id = v_auth_5 where id = v_staff2;
  insert into auth.sessions (id, user_id) values (v_sess_5, v_auth_5);
  insert into private.auth_sessions_2fa (session_id, auth_user_id, method) values (v_sess_5, v_auth_5, 'login_otp');

  select max(id) into v_a_id from public.qc_records where recorded_by = 4;
  if v_a_id is null then
    raise exception 'TEST45 FAILED: staff A has no QC record to compare against';
  end if;

  -- staff B records one accepted-only QC (no stock change)
  execute 'set role authenticated';
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"66666666-6666-6666-6666-666666666666","session_id":"aaaaaaaa-6666-6666-6666-666666666666"}', false);
  v_b_qc := public.staff_record_qc(9101, 1, 0, null, null, '{}', null, null);
  execute 'reset role';
  v_b_id := (v_b_qc->>'qc_id')::bigint;

  -- staff B lists: exactly own record
  execute 'set role authenticated';
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"66666666-6666-6666-6666-666666666666","session_id":"aaaaaaaa-6666-6666-6666-666666666666"}', false);
  v_list := public.staff_list_qc_records(null, null, 200, 0);
  execute 'reset role';
  if jsonb_array_length(v_list) <> 1 or (v_list->0->>'id')::bigint <> v_b_id then
    raise exception 'TEST45 FAILED: staff B list = % (expected only own record %)', v_list, v_b_id;
  end if;

  -- staff A (user 4) lists: must not contain B's record, must contain own
  execute 'set role authenticated';
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"44444444-4444-4444-4444-444444444444","session_id":"aaaaaaaa-4444-4444-4444-444444444444"}', false);
  v_list := public.staff_list_qc_records(null, null, 200, 0);
  execute 'reset role';
  if exists (select 1 from jsonb_array_elements(v_list) e where (e->>'id')::bigint = v_b_id) then
    raise exception 'TEST45 FAILED: staff A can see staff B record %', v_b_id;
  end if;
  if not exists (select 1 from jsonb_array_elements(v_list) e where (e->>'id')::bigint = v_a_id) then
    raise exception 'TEST45 FAILED: staff A cannot see own record %', v_a_id;
  end if;

  -- admin (user 1) sees all records, including both staff members'
  execute 'set role authenticated';
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"11111111-1111-1111-1111-111111111111","session_id":"aaaaaaaa-1111-1111-1111-111111111111"}', false);
  v_list := public.staff_list_qc_records(null, null, 200, 0);
  execute 'reset role';
  if not exists (select 1 from jsonb_array_elements(v_list) e where (e->>'id')::bigint = v_b_id)
     or not exists (select 1 from jsonb_array_elements(v_list) e where (e->>'id')::bigint = v_a_id) then
    raise exception 'TEST45 FAILED: admin list does not include both staff records: %', v_list;
  end if;

  raise notice 'TEST45 PASSED: staff B sees only own record; staff A does not see B; admin sees all';
end;
$$;

reset role;
select set_config('request.jwt.claims', '', false);
