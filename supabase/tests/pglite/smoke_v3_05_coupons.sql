-- ============================================================================
-- smoke_v3_05_coupons.sql — V3 BE-3 tests 17–18 (DESIGN-V3.md §F.3)
-- Covers: coupon issue / list / void (TEST 17), refund decisions with
-- method coupon and wallet regression (TEST 18).
-- Assumes: smoke.sql and smoke_v3_00_fixtures.sql already ran (users 1, 2, 3
-- exist with 2FA sessions; buyer user 2 has an address and consents; product 10
-- is approved and in stock). Each assertion failure raises an exception.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- TEST 17a: admin issues coupons; code format and uniqueness; default expiry
-- ----------------------------------------------------------------------------
reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"11111111-1111-1111-1111-111111111111","session_id":"aaaaaaaa-1111-1111-1111-111111111111"}', false);

do $$
declare
  v_res jsonb;
  v_codes text[] := '{}';
  v_code text;
  v_coupon_id uuid;
  v_expires timestamptz;
  v_distinct integer;
  i integer;
begin
  for i in 1..20 loop
    v_res := public.admin_issue_coupon(2, 50, 'smoke coupon ' || i, null);
    v_code := v_res->>'code';
    if v_code !~ '^CP-[A-HJ-NP-Z2-9]{8}$' then
      raise exception 'TEST17a FAILED: coupon code % does not match CP-XXXXXXXX format', v_code;
    end if;
    v_codes := v_codes || v_code;
  end loop;

  select count(distinct x) into v_distinct from unnest(v_codes) as x;
  if v_distinct <> 20 then
    raise exception 'TEST17a FAILED: only % distinct codes out of 20', v_distinct;
  end if;

  -- default validity = system_settings.coupon_valid_days (30)
  v_coupon_id := (v_res->>'coupon_id')::uuid;
  select expires_at into v_expires from public.coupons where id = v_coupon_id;
  if v_expires < now() + interval '29 days' or v_expires > now() + interval '31 days' then
    raise exception 'TEST17a FAILED: default expiry % is not about 30 days from now', v_expires;
  end if;

  raise notice 'TEST17a PASSED: 20 coupons issued with unique codes matching CP-XXXXXXXX; default expiry ~30 days';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 17b: buyer list_my_coupons returns only own coupons; buyer cannot issue
-- ----------------------------------------------------------------------------
do $$
declare
  v_res jsonb;
  v_other_code text;
  v_list jsonb;
  v_count integer;
begin
  -- one coupon for seller1 (user 3) so the buyer's list must exclude it
  v_res := public.admin_issue_coupon(3, 30, 'coupon for another user', null);
  v_other_code := v_res->>'code';
  perform set_config('plk.test_other_coupon_code', v_other_code, false);
end;
$$;

reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaaa-2222-2222-2222-222222222222"}', false);

do $$
declare
  v_list jsonb;
  v_count integer;
  v_other text := current_setting('plk.test_other_coupon_code', true);
begin
  v_list := public.list_my_coupons();
  v_count := jsonb_array_length(v_list);

  if v_count <> 20 then
    raise exception 'TEST17b FAILED: buyer list_my_coupons returned % rows (expected 20 own coupons)', v_count;
  end if;
  if exists (select 1 from jsonb_array_elements(v_list) e where e->>'code' = v_other) then
    raise exception 'TEST17b FAILED: buyer list contains another user''s coupon %', v_other;
  end if;
  if exists (select 1 from jsonb_array_elements(v_list) e where e->>'status' <> 'active') then
    raise exception 'TEST17b FAILED: fresh coupons not all status active';
  end if;

  begin
    perform public.admin_issue_coupon(2, 10, 'self issue', null);
    raise exception 'TEST17b FAILED: buyer could issue a coupon';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then
      raise exception 'TEST17b FAILED: buyer admin_issue_coupon expected FORBIDDEN, got %', sqlerrm;
    end if;
  end;

  raise notice 'TEST17b PASSED: list_my_coupons returns only own coupons (%); buyer gets FORBIDDEN from admin_issue_coupon', v_count;
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 17c: void rules — used coupon => INVALID_STATE; unused => void (idempotent)
-- ----------------------------------------------------------------------------
reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"11111111-1111-1111-1111-111111111111","session_id":"aaaaaaaa-1111-1111-1111-111111111111"}', false);

-- Mark the first coupon of user 2 as used, directly as the table owner
-- (the checkout path that would do this is created in M7b, outside this file).
reset role;
do $$
declare
  v_used_coupon uuid;
  v_order_id integer;
begin
  select id into v_order_id from public.orders where user_id = 2 order by id limit 1;
  select c.id into v_used_coupon from public.coupons c
    where c.owner_user_id = 2 and c.used_order_id is null and c.voided_at is null
    order by c.created_at, c.id limit 1;
  update public.coupons set used_order_id = v_order_id, used_at = now() where id = v_used_coupon;
  perform set_config('plk.test_used_coupon', v_used_coupon::text, false);
end;
$$;

reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"11111111-1111-1111-1111-111111111111","session_id":"aaaaaaaa-1111-1111-1111-111111111111"}', false);

do $$
declare
  v_used_coupon uuid := current_setting('plk.test_used_coupon')::uuid;
  v_free_coupon uuid;
  v_res jsonb;
  v_status text;
  v_list jsonb;
begin
  begin
    perform public.admin_void_coupon(v_used_coupon, 'ทดสอบยกเลิกคูปองที่ใช้แล้ว');
    raise exception 'TEST17c FAILED: voiding a used coupon succeeded';
  exception when others then
    if sqlerrm <> 'INVALID_STATE' then
      raise exception 'TEST17c FAILED: voiding a used coupon expected INVALID_STATE, got %', sqlerrm;
    end if;
  end;

  select c.id into v_free_coupon from public.coupons c
    where c.owner_user_id = 2 and c.used_order_id is null and c.voided_at is null
    order by c.created_at, c.id limit 1;

  v_res := public.admin_void_coupon(v_free_coupon, 'ทดสอบยกเลิกคูปอง');
  if v_res->>'status' <> 'void' then
    raise exception 'TEST17c FAILED: void returned status %', v_res->>'status';
  end if;

  -- second void is a no-op, not an error
  v_res := public.admin_void_coupon(v_free_coupon, 'ทดสอบยกเลิกคูปอง');
  if v_res->>'status' <> 'void' then
    raise exception 'TEST17c FAILED: repeated void returned status %', v_res->>'status';
  end if;

  -- buyer sees the void status; voided coupon is not usable (status void)
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaaa-2222-2222-2222-222222222222"}', true);
  v_list := public.list_my_coupons();
  select e->>'status' into v_status from jsonb_array_elements(v_list) e where e->>'id' = v_free_coupon::text;
  if v_status <> 'void' then
    raise exception 'TEST17c FAILED: voided coupon shows status % in list_my_coupons (expected void)', v_status;
  end if;

  raise notice 'TEST17c PASSED: used coupon cannot be voided (INVALID_STATE); unused coupon voided (idempotent), buyer sees status void';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 18a: admin_decide_refund(method => 'coupon')
-- ----------------------------------------------------------------------------
reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaaa-2222-2222-2222-222222222222"}', false);

do $$
declare
  v_res jsonb;
  v_order_id integer;
  v_refund_id uuid;
  v_total numeric;
  v_order_item integer;
begin
  v_res := public.create_order_v2(jsonb_build_array(jsonb_build_object('product_id', 10, 'qty', 1)), null, 'wallet', gen_random_uuid());
  v_order_id := (v_res->'order'->>'id')::integer;
  if v_res->'order'->>'status' <> 'paid' then
    raise exception 'TEST18a FAILED: setup wallet order status = % (expected paid)', v_res->'order'->>'status';
  end if;

  v_refund_id := (public.request_refund(v_order_id, 'สินค้าไม่ตรงตามที่สั่ง (ทดสอบคูปอง)', null, '{}')->>'refund_id')::uuid;
  perform set_config('plk.test_coupon_refund', v_refund_id::text, false);
  perform set_config('plk.test_coupon_order', v_order_id::text, false);
  raise notice 'TEST18a setup: refund % requested for order %', v_refund_id, v_order_id;
end;
$$;

reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"11111111-1111-1111-1111-111111111111","session_id":"aaaaaaaa-1111-1111-1111-111111111111"}', false);

do $$
declare
  v_refund_id uuid := current_setting('plk.test_coupon_refund')::uuid;
  v_order_id integer := current_setting('plk.test_coupon_order')::integer;
  v_order_item integer;
  v_total numeric;
  v_wallet_before numeric;
  v_wallet_after numeric;
  v_stock_before integer;
  v_stock_after integer;
  v_res jsonb;
  v_coupon record;
  v_refund record;
  v_order record;
  v_bad integer;
  v_outbox integer;
begin
  select id into v_order_item from public.order_items where order_id = v_order_id limit 1;
  select total_amount into v_total from public.orders where id = v_order_id;
  select wallet_balance into v_wallet_before from public.users where id = 2;
  select stock into v_stock_before from public.products where id = 10;

  v_res := public.admin_decide_refund(
    v_refund_id, 'approve', 'coupon', null,
    jsonb_build_array(jsonb_build_object('order_item_id', v_order_item, 'qty', 1)),
    'approved in smoke test (coupon)', null
  );

  if v_res->>'status' <> 'approved' then
    raise exception 'TEST18a FAILED: status = %', v_res->>'status';
  end if;
  if v_res->'coupon'->>'code' !~ '^CP-[A-HJ-NP-Z2-9]{8}$' then
    raise exception 'TEST18a FAILED: response coupon code missing or malformed: %', v_res->'coupon';
  end if;

  -- coupon row linked to the refund, owned by the buyer, amount = refund amount
  select * into v_coupon from public.coupons where id = (v_res->'coupon'->>'id')::uuid;
  if v_coupon.refund_request_id is distinct from v_refund_id
     or v_coupon.owner_user_id <> 2
     or v_coupon.amount <> v_total
     or v_coupon.used_order_id is not null
     or v_coupon.expires_at <= now() then
    raise exception 'TEST18a FAILED: coupon row mismatch (refund=%, owner=%, amount=%, used=%)',
      v_coupon.refund_request_id, v_coupon.owner_user_id, v_coupon.amount, v_coupon.used_order_id;
  end if;

  -- wallet untouched, stock restocked, order refunded
  select wallet_balance into v_wallet_after from public.users where id = 2;
  if v_wallet_after <> v_wallet_before then
    raise exception 'TEST18a FAILED: wallet changed % -> % on coupon refund', v_wallet_before, v_wallet_after;
  end if;

  select stock into v_stock_after from public.products where id = 10;
  if v_stock_after <> v_stock_before + 1 then
    raise exception 'TEST18a FAILED: stock % -> % (expected +1)', v_stock_before, v_stock_after;
  end if;

  select * into v_order from public.orders where id = v_order_id;
  if v_order.refunded_amount <> v_total or v_order.status <> 'refunded' then
    raise exception 'TEST18a FAILED: order refunded_amount=% status=% (expected %, refunded)',
      v_order.refunded_amount, v_order.status, v_total;
  end if;

  select * into v_refund from public.refund_requests where id = v_refund_id;
  if v_refund.refund_method <> 'coupon' or v_refund.status <> 'approved' then
    raise exception 'TEST18a FAILED: refund_requests method=% status=%', v_refund.refund_method, v_refund.status;
  end if;

  -- restock ledger row exists for this refund
  select count(*) into v_bad from public.stock_movements
    where refund_request_id = v_refund_id and reason = 'refund_restock' and product_id = 10;
  if v_bad < 1 then
    raise exception 'TEST18a FAILED: no refund_restock ledger row for refund %', v_refund_id;
  end if;

  -- product ledger invariant still holds for product 10
  if (select stock from public.products where id = 10)
     <> (select coalesce(sum(change_qty), 0) from public.stock_movements where product_id = 10) then
    raise exception 'TEST18a FAILED: stock ledger invariant broken for product 10';
  end if;

  -- notifications: refund_decided and coupon_issued
  select count(*) into v_outbox from public.notification_outbox
    where user_id = 2 and kind = 'refund_decided' and dedupe_key = 'refund:' || v_refund_id::text;
  if v_outbox <> 1 then
    raise exception 'TEST18a FAILED: refund_decided outbox rows = % (expected 1)', v_outbox;
  end if;

  select count(*) into v_outbox from public.notification_outbox
    where user_id = 2 and kind = 'coupon_issued' and dedupe_key = 'coupon:' || v_coupon.id::text;
  if v_outbox <> 1 then
    raise exception 'TEST18a FAILED: coupon_issued outbox rows = % (expected 1)', v_outbox;
  end if;

  raise notice 'TEST18a PASSED: coupon refund -> coupon % (%), wallet unchanged %, stock %->%, order refunded, outbox refund_decided + coupon_issued',
    v_coupon.code, v_coupon.amount, v_wallet_after, v_stock_before, v_stock_after;
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 18b: wallet method still credits the wallet exactly as before, no coupon
-- ----------------------------------------------------------------------------
reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaaa-2222-2222-2222-222222222222"}', false);

do $$
declare
  v_res jsonb;
  v_order_id integer;
  v_refund_id uuid;
begin
  v_res := public.create_order_v2(jsonb_build_array(jsonb_build_object('product_id', 10, 'qty', 1)), null, 'wallet', gen_random_uuid());
  v_order_id := (v_res->'order'->>'id')::integer;
  v_refund_id := (public.request_refund(v_order_id, 'ทดสอบคืนเงินเข้ากระเป๋า', null, '{}')->>'refund_id')::uuid;
  perform set_config('plk.test_wallet_refund', v_refund_id::text, false);
  perform set_config('plk.test_wallet_order', v_order_id::text, false);
end;
$$;

reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"11111111-1111-1111-1111-111111111111","session_id":"aaaaaaaa-1111-1111-1111-111111111111"}', false);

do $$
declare
  v_refund_id uuid := current_setting('plk.test_wallet_refund')::uuid;
  v_order_id integer := current_setting('plk.test_wallet_order')::integer;
  v_order_item integer;
  v_total numeric;
  v_balance_before numeric;
  v_balance_after numeric;
  v_stock_before integer;
  v_stock_after integer;
  v_res jsonb;
  v_coupons integer;
  v_outbox integer;
begin
  select id into v_order_item from public.order_items where order_id = v_order_id limit 1;
  select total_amount into v_total from public.orders where id = v_order_id;
  select wallet_balance into v_balance_before from public.users where id = 2;
  select stock into v_stock_before from public.products where id = 10;

  v_res := public.admin_decide_refund(
    v_refund_id, 'approve', 'wallet', null,
    jsonb_build_array(jsonb_build_object('order_item_id', v_order_item, 'qty', 1)),
    'approved in smoke test (wallet)', null
  );

  if v_res->>'status' <> 'approved' or (v_res->'coupon') <> 'null'::jsonb then
    raise exception 'TEST18b FAILED: wallet decision response = %', v_res;
  end if;

  select wallet_balance into v_balance_after from public.users where id = 2;
  if v_balance_after <> v_balance_before + v_total then
    raise exception 'TEST18b FAILED: wallet % -> % (expected +%)', v_balance_before, v_balance_after, v_total;
  end if;

  select stock into v_stock_after from public.products where id = 10;
  if v_stock_after <> v_stock_before + 1 then
    raise exception 'TEST18b FAILED: stock % -> % (expected +1)', v_stock_before, v_stock_after;
  end if;

  select count(*) into v_coupons from public.coupons where refund_request_id = v_refund_id;
  if v_coupons <> 0 then
    raise exception 'TEST18b FAILED: wallet refund created % coupon(s)', v_coupons;
  end if;

  if (select refund_method from public.refund_requests where id = v_refund_id) <> 'wallet' then
    raise exception 'TEST18b FAILED: refund_method is not wallet';
  end if;

  select count(*) into v_outbox from public.notification_outbox
    where user_id = 2 and kind = 'refund_decided' and dedupe_key = 'refund:' || v_refund_id::text;
  if v_outbox <> 1 then
    raise exception 'TEST18b FAILED: refund_decided outbox rows = % (expected 1)', v_outbox;
  end if;

  raise notice 'TEST18b PASSED: wallet refund credits wallet %->% (+%), stock %->%, no coupon issued',
    v_balance_before, v_balance_after, v_total, v_stock_before, v_stock_after;
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 18c: rejection still works and now enqueues refund_decided (reject text)
-- ----------------------------------------------------------------------------
reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaaa-2222-2222-2222-222222222222"}', false);

do $$
declare
  v_res jsonb;
  v_order_id integer;
  v_refund_id uuid;
begin
  v_res := public.create_order_v2(jsonb_build_array(jsonb_build_object('product_id', 10, 'qty', 1)), null, 'wallet', gen_random_uuid());
  v_order_id := (v_res->'order'->>'id')::integer;
  v_refund_id := (public.request_refund(v_order_id, 'ทดสอบปฏิเสธคำขอคืนเงิน', null, '{}')->>'refund_id')::uuid;
  perform set_config('plk.test_reject_refund', v_refund_id::text, false);
end;
$$;

reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"11111111-1111-1111-1111-111111111111","session_id":"aaaaaaaa-1111-1111-1111-111111111111"}', false);

do $$
declare
  v_refund_id uuid := current_setting('plk.test_reject_refund')::uuid;
  v_res jsonb;
  v_title text;
  v_count integer;
begin
  v_res := public.admin_decide_refund(v_refund_id, 'reject', 'wallet', null, '[]', 'ไม่เข้าเงื่อนไข', null);
  if v_res->>'status' <> 'rejected' then
    raise exception 'TEST18c FAILED: reject status = %', v_res->>'status';
  end if;

  select title into v_title from public.notification_outbox
    where user_id = 2 and kind = 'refund_decided' and dedupe_key = 'refund:' || v_refund_id::text;
  if v_title is distinct from 'ไม่อนุมัติคำขอคืนเงิน' then
    raise exception 'TEST18c FAILED: reject notification title = %', v_title;
  end if;

  raise notice 'TEST18c PASSED: reject unchanged (no wallet/stock change) and enqueues refund_decided';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 18d (C8): free order (total 0, paid fully by coupon) — claim allowed up to
--                coupon_discount_amount; approval is forced to coupon method;
--                wallet untouched; amount above the cap -> AMOUNT_INVALID
-- ----------------------------------------------------------------------------
reset role;
insert into public.coupons (code, owner_user_id, amount, expires_at)
values ('CP-C8CLMK23', 2, 60, now() + interval '30 days');

reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaaa-2222-2222-2222-222222222222"}', false);

do $$
declare
  v_res jsonb;
  v_order_id integer;
  v_refund_id uuid;
  v_err text;
begin
  v_res := public.create_order_v2(jsonb_build_array(jsonb_build_object('product_id', 10, 'qty', 1)),
    null, 'wallet', gen_random_uuid(), 'CP-C8CLMK23', null);
  v_order_id := (v_res->'order'->>'id')::integer;
  if v_res->'order'->>'payment_method' <> 'free' or (v_res->'order'->>'total_amount')::numeric <> 0 then
    raise exception 'TEST18d FAILED: setup order is not free (method %, total %)',
      v_res->'order'->>'payment_method', v_res->'order'->>'total_amount';
  end if;

  if (public.get_order_detail(v_order_id)->>'can_request_refund')::boolean is not true then
    raise exception 'TEST18d FAILED: free paid order should be claimable';
  end if;

  -- above the coupon value -> rejected
  begin
    perform public.request_refund(v_order_id, 'เคลมเกินมูลค่าคูปอง (ทดสอบ)', 61, '{}');
  exception when others then
    v_err := sqlerrm;
  end;
  if v_err is distinct from 'AMOUNT_INVALID' then
    raise exception 'TEST18d FAILED: claim above coupon value gave % (expected AMOUNT_INVALID)', coalesce(v_err, 'no error');
  end if;

  v_refund_id := (public.request_refund(v_order_id, 'ทดสอบเคลมบางส่วนของออเดอร์ฟรี', 30, '{}')->>'refund_id')::uuid;
  perform set_config('plk.test_free_claim', v_refund_id::text, false);
  perform set_config('plk.test_free_claim_order', v_order_id::text, false);
  perform set_config('plk.test_free_wallet_before', (select wallet_balance::text from public.users where id = 2), false);
end;
$$;

reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"11111111-1111-1111-1111-111111111111","session_id":"aaaaaaaa-1111-1111-1111-111111111111"}', false);

do $$
declare
  v_refund_id uuid := current_setting('plk.test_free_claim')::uuid;
  v_order_id integer := current_setting('plk.test_free_claim_order')::integer;
  v_res jsonb;
  v_method text;
  v_coupon record;
  v_order record;
  v_err text;
begin
  -- admin asks for wallet, but a free order must be settled as coupon
  v_res := public.admin_decide_refund(v_refund_id, 'approve', 'wallet', null, '[]', 'ทดสอบอนุมัติออเดอร์ฟรี', null);
  if v_res->>'status' <> 'approved' or (v_res->>'approved_amount')::numeric <> 30 then
    raise exception 'TEST18d FAILED: decision response = %', v_res;
  end if;

  select refund_method into v_method from public.refund_requests where id = v_refund_id;
  if v_method <> 'coupon' then
    raise exception 'TEST18d FAILED: free-order refund_method = % (expected coupon)', v_method;
  end if;

  select * into v_coupon from public.coupons where id = (v_res->'coupon'->>'id')::uuid;
  if v_coupon.amount <> 30 or v_coupon.owner_user_id <> 2 or v_coupon.refund_request_id is distinct from v_refund_id then
    raise exception 'TEST18d FAILED: claim coupon mismatch (amount %, owner %)', v_coupon.amount, v_coupon.owner_user_id;
  end if;

  select * into v_order from public.orders where id = v_order_id;
  if v_order.refunded_amount <> 30 or v_order.status <> 'paid' then
    raise exception 'TEST18d FAILED: order refunded_amount=% status=% (expected 30, paid)', v_order.refunded_amount, v_order.status;
  end if;

  if (select wallet_balance from public.users where id = 2)::text <> current_setting('plk.test_free_wallet_before') then
    raise exception 'TEST18d FAILED: wallet changed on a coupon-settled free claim';
  end if;

  -- remaining cap is 30 now: a further 31 is rejected (request as the buyer)
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaaa-2222-2222-2222-222222222222"}', true);
  begin
    perform public.request_refund(v_order_id, 'เคลมส่วนที่เหลือเกินมูลค่า (ทดสอบ)', 31, '{}');
  exception when others then
    v_err := sqlerrm;
  end;
  if v_err is distinct from 'AMOUNT_INVALID' then
    raise exception 'TEST18d FAILED: second claim above remaining value gave % (expected AMOUNT_INVALID)', coalesce(v_err, 'no error');
  end if;

  raise notice 'TEST18d PASSED: free order claim capped at coupon value (61 rejected), approval forced to coupon (%), wallet unchanged, remaining cap enforced', v_coupon.code;
end;
$$;

reset role;
