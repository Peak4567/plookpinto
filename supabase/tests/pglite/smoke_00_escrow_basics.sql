-- ============================================================================
-- smoke_00_escrow_basics.sql
-- Sanity tests for supabase/migrations/20261015000000_order_fulfillment.sql
-- (bank QR payment + escrow + per-order payouts + staff pickup).
--
-- Every test prints "TESTn PASSED: ..." as a NOTICE. A failed check RAISEs
-- "TESTn FAILED: ..." and aborts this file (the harness then reports FAILED).
-- Fixtures use the esc_ prefix so later smoke files can coexist in one DB.
-- ============================================================================

set client_min_messages = notice;

-- ---------------------------------------------------------------------------
-- Fixtures
-- ---------------------------------------------------------------------------
insert into users (username, password_hash, level, first_name, last_name, phone)
values
  ('esc_admin',  'x', 'admin', 'Admin',  'Test', '0800000001'),
  ('esc_staff',  'x', 'staff', 'Staff',  'Test', '0800000002'),
  ('esc_seller', 'x', 'user',  'Seller', 'Test', '0800000003'),
  ('esc_buyer',  'x', 'user',  'Buyer',  'Test', '0800000004'),
  ('esc_buyer2', 'x', 'user',  'Buyer2', 'Test', '0800000005')
on conflict do nothing;

insert into products (name, price, stock, status, added_by)
values
  ('esc_p1', 100, 10, 'อนุมัติ', 'esc_seller'),
  ('esc_p2',  50,  3, 'อนุมัติ', 'esc_seller');

-- seller needs a bank account so seller_payout rows start as 'pending' (not awaiting_account)
select public.upsert_my_bank_account(
  (select id from users where username = 'esc_seller'), 'KBANK', '1234567890', 'Seller Test');

drop table if exists esc_state;
create temp table esc_state (k text primary key, v text);

-- ---------------------------------------------------------------------------
-- TEST1: _assert_admin rejects a normal user and accepts the admin
-- ---------------------------------------------------------------------------
do $t$
declare
  v_admin integer := (select id from users where username = 'esc_admin');
  v_buyer integer := (select id from users where username = 'esc_buyer');
  v_msg text := null;
  v_name text;
begin
  begin
    perform public._assert_admin(v_buyer);
  exception when others then
    v_msg := sqlerrm;
  end;
  if v_msg is null then
    raise exception 'TEST1 FAILED: _assert_admin accepted a non-admin user';
  end if;
  v_name := public._assert_admin(v_admin);
  if v_name is distinct from 'esc_admin' then
    raise exception 'TEST1 FAILED: _assert_admin returned %', v_name;
  end if;
  raise notice 'TEST1 PASSED: _assert_admin rejects user (%), accepts admin', v_msg;
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST2: _assert_staff accepts staff and admin, rejects a normal user
-- ---------------------------------------------------------------------------
do $t$
declare
  v_staff integer := (select id from users where username = 'esc_staff');
  v_admin integer := (select id from users where username = 'esc_admin');
  v_buyer integer := (select id from users where username = 'esc_buyer');
  v_msg text := null;
begin
  if public._assert_staff(v_staff) is distinct from 'esc_staff' then
    raise exception 'TEST2 FAILED: _assert_staff rejected staff';
  end if;
  if public._assert_staff(v_admin) is distinct from 'esc_admin' then
    raise exception 'TEST2 FAILED: _assert_staff rejected admin';
  end if;
  begin
    perform public._assert_staff(v_buyer);
  exception when others then
    v_msg := sqlerrm;
  end;
  if v_msg is null then
    raise exception 'TEST2 FAILED: _assert_staff accepted a normal user';
  end if;
  raise notice 'TEST2 PASSED: _assert_staff accepts staff/admin, rejects user';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST3: create_order (school) -> pending_payment order, pending payment, stock reserved
-- ---------------------------------------------------------------------------
do $t$
declare
  v_buyer integer := (select id from users where username = 'esc_buyer');
  v_p1 integer := (select id from products where name = 'esc_p1');
  v_before integer;
  v_after integer;
  v_res json;
  v_oid integer;
  v_pid integer;
  v_order_status text;
  v_pay_status text;
  v_pay_amount numeric;
begin
  select stock into v_before from products where id = v_p1;
  v_res := public.create_order(v_buyer, jsonb_build_array(jsonb_build_object('product_id', v_p1, 'qty', 2)), null, null, 'school');
  v_oid := (v_res->'orders'->0->>'id')::integer;
  v_pid := (v_res->'payment'->>'id')::integer;
  select stock into v_after from products where id = v_p1;

  select status into v_order_status from orders where id = v_oid;
  select status, amount into v_pay_status, v_pay_amount from payments where id = v_pid;

  if v_order_status <> 'pending_payment' then
    raise exception 'TEST3 FAILED: order status is % (expected pending_payment)', v_order_status;
  end if;
  if v_pay_status <> 'pending' or v_pay_amount <> 200 then
    raise exception 'TEST3 FAILED: payment status %, amount % (expected pending, 200)', v_pay_status, v_pay_amount;
  end if;
  if v_after <> v_before - 2 then
    raise exception 'TEST3 FAILED: stock % -> % (expected -2)', v_before, v_after;
  end if;
  if (select escrow_status from orders where id = v_oid) is not null then
    raise exception 'TEST3 FAILED: escrow_status must be NULL before payment';
  end if;

  insert into esc_state values ('ord_a', v_oid::text), ('pay_a', v_pid::text)
  on conflict (k) do update set v = excluded.v;
  raise notice 'TEST3 PASSED: create_order (school) -> pending_payment, payment pending 200, stock reserved';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST4: create_order rejects insufficient stock and leaves stock unchanged
-- ---------------------------------------------------------------------------
do $t$
declare
  v_buyer integer := (select id from users where username = 'esc_buyer');
  v_p2 integer := (select id from products where name = 'esc_p2');
  v_msg text := null;
  v_stock integer;
begin
  begin
    perform public.create_order(v_buyer, jsonb_build_array(jsonb_build_object('product_id', v_p2, 'qty', 5)), null, null, 'school');
  exception when others then
    v_msg := sqlerrm;
  end;
  select stock into v_stock from products where id = v_p2;
  if v_msg is null or v_msg not like '%ไม่เพียงพอ%' then
    raise exception 'TEST4 FAILED: expected insufficient-stock error, got %', coalesce(v_msg, 'no error');
  end if;
  if v_stock <> 3 then
    raise exception 'TEST4 FAILED: stock changed to % after rejected order', v_stock;
  end if;
  raise notice 'TEST4 PASSED: create_order rejects insufficient stock, stock unchanged';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST5: create_order (home) without a shipping address is rejected
-- ---------------------------------------------------------------------------
do $t$
declare
  v_buyer integer := (select id from users where username = 'esc_buyer');
  v_p1 integer := (select id from products where name = 'esc_p1');
  v_msg text := null;
begin
  begin
    perform public.create_order(v_buyer, jsonb_build_array(jsonb_build_object('product_id', v_p1, 'qty', 1)), null, '  ', 'home');
  exception when others then
    v_msg := sqlerrm;
  end;
  if v_msg is null or v_msg not like '%ที่อยู่จัดส่ง%' then
    raise exception 'TEST5 FAILED: expected address error, got %', coalesce(v_msg, 'no error');
  end if;
  raise notice 'TEST5 PASSED: home delivery without address rejected';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST6: confirm_payment with a wrong amount -> payment failed, order stays pending_payment
-- ---------------------------------------------------------------------------
do $t$
declare
  v_pid integer := (select v::integer from esc_state where k = 'pay_a');
  v_oid integer := (select v::integer from esc_state where k = 'ord_a');
  v_res json;
  v_status text;
begin
  v_res := public.confirm_payment(v_pid, 1.00, 'REF-MISMATCH', '{"test":true}'::jsonb);
  select status into v_status from payments where id = v_pid;
  if (v_res->>'success')::boolean is not false or v_res->>'error' <> 'amount_mismatch' then
    raise exception 'TEST6 FAILED: expected amount_mismatch, got %', v_res;
  end if;
  if v_status <> 'failed' then
    raise exception 'TEST6 FAILED: payment status % (expected failed)', v_status;
  end if;
  if (select status from orders where id = v_oid) <> 'pending_payment' then
    raise exception 'TEST6 FAILED: order moved on after a mismatched payment';
  end if;
  raise notice 'TEST6 PASSED: confirm_payment amount mismatch -> payment failed, order unchanged';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST7: confirm_payment (correct amount) -> orders paid + escrow held; second call is idempotent
-- ---------------------------------------------------------------------------
do $t$
declare
  v_buyer2 integer := (select id from users where username = 'esc_buyer2');
  v_p1 integer := (select id from products where name = 'esc_p1');
  v_res json;
  v_oid integer;
  v_pid integer;
  v_again json;
  v_status text;
  v_escrow text;
begin
  v_res := public.create_order(v_buyer2, jsonb_build_array(jsonb_build_object('product_id', v_p1, 'qty', 1)), null, null, 'school');
  v_oid := (v_res->'orders'->0->>'id')::integer;
  v_pid := (v_res->'payment'->>'id')::integer;

  v_res := public.confirm_payment(v_pid, 100, 'REF-OK-B', '{"test":true}'::jsonb);
  if (v_res->>'success')::boolean is not true or v_res->>'outcome' <> 'confirmed' then
    raise exception 'TEST7 FAILED: confirm_payment did not succeed: %', v_res;
  end if;
  select status, escrow_status into v_status, v_escrow from orders where id = v_oid;
  if v_status <> 'paid' or v_escrow <> 'held' then
    raise exception 'TEST7 FAILED: order status %, escrow % (expected paid, held)', v_status, v_escrow;
  end if;
  if (select status from payments where id = v_pid) <> 'paid' then
    raise exception 'TEST7 FAILED: payment not marked paid';
  end if;

  v_again := public.confirm_payment(v_pid, 100, 'REF-OK-B', '{"test":true}'::jsonb);
  if v_again->>'outcome' <> 'already_paid' then
    raise exception 'TEST7 FAILED: second confirm not idempotent: %', v_again;
  end if;

  insert into esc_state values ('ord_b', v_oid::text), ('pay_b', v_pid::text)
  on conflict (k) do update set v = excluded.v;
  raise notice 'TEST7 PASSED: confirm_payment -> paid + escrow held, repeat call is already_paid';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST8: cancel_order (staff) on pending_payment restores stock and cancels the order
-- ---------------------------------------------------------------------------
do $t$
declare
  v_staff integer := (select id from users where username = 'esc_staff');
  v_oid integer := (select v::integer from esc_state where k = 'ord_a');
  v_p1 integer := (select id from products where name = 'esc_p1');
  v_before integer;
  v_after integer;
  v_status text;
begin
  select stock into v_before from products where id = v_p1;
  perform public.cancel_order(v_oid, v_staff, 'ทดสอบยกเลิก');
  select stock into v_after from products where id = v_p1;
  select status into v_status from orders where id = v_oid;
  if v_status <> 'cancelled' then
    raise exception 'TEST8 FAILED: order status % (expected cancelled)', v_status;
  end if;
  if v_after <> v_before + 2 then
    raise exception 'TEST8 FAILED: stock % -> % (expected +2)', v_before, v_after;
  end if;
  raise notice 'TEST8 PASSED: cancel_order on pending_payment cancels and restocks';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST9: expire_payments cancels an overdue pending payment and restocks;
--        a late confirm_payment revives the order when stock is still available
-- ---------------------------------------------------------------------------
do $t$
declare
  v_buyer integer := (select id from users where username = 'esc_buyer');
  v_p1 integer := (select id from products where name = 'esc_p1');
  v_res json;
  v_oid integer;
  v_pid integer;
  v_n integer;
  v_stock_before integer;
  v_stock_expired integer;
  v_stock_revived integer;
  v_status text;
  v_outcome text;
begin
  v_res := public.create_order(v_buyer, jsonb_build_array(jsonb_build_object('product_id', v_p1, 'qty', 1)), null, null, 'school');
  v_oid := (v_res->'orders'->0->>'id')::integer;
  v_pid := (v_res->'payment'->>'id')::integer;
  select stock into v_stock_before from products where id = v_p1;

  update payments set expires_at = now() - interval '1 hour' where id = v_pid;
  v_n := public.expire_payments(0);
  if v_n < 1 then
    raise exception 'TEST9 FAILED: expire_payments processed % payments (expected >= 1)', v_n;
  end if;
  select status, cancel_reason into v_status, v_outcome from orders where id = v_oid;
  if v_status <> 'cancelled' or v_outcome <> 'หมดเวลาชำระเงิน' then
    raise exception 'TEST9 FAILED: order status %, reason % after expiry', v_status, v_outcome;
  end if;
  select stock into v_stock_expired from products where id = v_p1;
  if v_stock_expired <> v_stock_before + 1 then
    raise exception 'TEST9 FAILED: stock not restored on expiry (% -> %)', v_stock_before, v_stock_expired;
  end if;

  -- late money arrives: stock is still available -> order is revived
  v_res := public.confirm_payment(v_pid, 100, 'REF-LATE', '{"test":true}'::jsonb);
  select stock into v_stock_revived from products where id = v_p1;
  select status into v_status from orders where id = v_oid;
  if v_res->>'outcome' <> 'revived_after_expiry' or v_status <> 'paid' then
    raise exception 'TEST9 FAILED: late payment outcome %, order status %', v_res->>'outcome', v_status;
  end if;
  if v_stock_revived <> v_stock_expired - 1 then
    raise exception 'TEST9 FAILED: stock not re-reserved on revive (% -> %)', v_stock_expired, v_stock_revived;
  end if;
  raise notice 'TEST9 PASSED: expire_payments cancels + restocks; late payment revives order';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST10: school flow: seller confirm -> dropoff -> staff receive -> escrow released,
--         seller_payout created (pending because seller has a bank account)
-- ---------------------------------------------------------------------------
do $t$
declare
  v_oid integer := (select v::integer from esc_state where k = 'ord_b');
  v_staff integer := (select id from users where username = 'esc_staff');
  v_status text;
  v_escrow text;
  v_payout_status text;
  v_payout_amount numeric;
  v_n integer;
begin
  perform public.seller_confirm_order(v_oid, 'esc_seller');
  perform public.seller_mark_dropoff(v_oid, 'esc_seller');
  perform public.staff_receive_order(v_oid, v_staff);

  select status, escrow_status into v_status, v_escrow from orders where id = v_oid;
  if v_status <> 'ready_for_pickup' or v_escrow <> 'released' then
    raise exception 'TEST10 FAILED: order status %, escrow % (expected ready_for_pickup, released)', v_status, v_escrow;
  end if;
  select count(*) into v_n from payouts where order_id = v_oid and kind = 'seller_payout';
  if v_n <> 1 then
    raise exception 'TEST10 FAILED: expected 1 seller_payout, found %', v_n;
  end if;
  select status, amount into v_payout_status, v_payout_amount
  from payouts where order_id = v_oid and kind = 'seller_payout';
  if v_payout_status <> 'pending' or v_payout_amount <> 100 then
    raise exception 'TEST10 FAILED: payout status %, amount % (expected pending, 100)', v_payout_status, v_payout_amount;
  end if;
  raise notice 'TEST10 PASSED: school flow releases escrow and creates pending seller_payout 100';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST11: home flow: confirm(150 incl. 50 delivery fee) -> shipped -> buyer confirms
--         -> completed, seller_payout = payout_amount (subtotal + fee)
-- ---------------------------------------------------------------------------
do $t$
declare
  v_buyer integer := (select id from users where username = 'esc_buyer');
  v_p1 integer := (select id from products where name = 'esc_p1');
  v_res json;
  v_oid integer;
  v_pid integer;
  v_total numeric;
  v_status text;
  v_escrow text;
  v_payout numeric;
  v_payout_amount numeric;
begin
  v_res := public.create_order(v_buyer, jsonb_build_array(jsonb_build_object('product_id', v_p1, 'qty', 1)),
                               null, '99/1 หมู่ 1 ต.ทดสอบ', 'home');
  v_oid := (v_res->'orders'->0->>'id')::integer;
  v_pid := (v_res->'payment'->>'id')::integer;
  select total_amount into v_total from orders where id = v_oid;
  if v_total <> 150 then
    raise exception 'TEST11 FAILED: home order total % (expected 150 = 100 + 50 fee)', v_total;
  end if;

  perform public.confirm_payment(v_pid, 150, 'REF-HOME', '{"test":true}'::jsonb);
  perform public.seller_confirm_order(v_oid, 'esc_seller');
  perform public.mark_order_handed_to_carrier(v_oid, 'ee123456789th', 'thailand_post');
  select status into v_status from orders where id = v_oid;
  if v_status <> 'shipped' then
    raise exception 'TEST11 FAILED: status % after carrier handover (expected shipped)', v_status;
  end if;

  perform public.buyer_confirm_received(v_oid, v_buyer);
  select status, escrow_status, payout_amount into v_status, v_escrow, v_payout_amount from orders where id = v_oid;
  if v_status <> 'completed' or v_escrow <> 'released' then
    raise exception 'TEST11 FAILED: status %, escrow % after buyer confirmation', v_status, v_escrow;
  end if;
  select amount into v_payout from payouts where order_id = v_oid and kind = 'seller_payout';
  if v_payout is distinct from v_payout_amount or v_payout <> 150 then
    raise exception 'TEST11 FAILED: seller_payout % (expected payout_amount %, 150)', v_payout, v_payout_amount;
  end if;

  insert into esc_state values ('ord_c', v_oid::text), ('pay_c', v_pid::text)
  on conflict (k) do update set v = excluded.v;
  raise notice 'TEST11 PASSED: home flow -> shipped -> completed, seller_payout 150';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST12: return flow: request_return on shipped home order -> admin refunds
--         -> buyer_refund payout for the full total, stock restored, order cancelled
-- ---------------------------------------------------------------------------
do $t$
declare
  v_buyer2 integer := (select id from users where username = 'esc_buyer2');
  v_admin integer := (select id from users where username = 'esc_admin');
  v_p2 integer := (select id from products where name = 'esc_p2');
  v_res json;
  v_oid integer;
  v_pid integer;
  v_stock_before integer;
  v_stock_after integer;
  v_status text;
  v_escrow text;
  v_refund_amount numeric;
  v_refund_status text;
begin
  v_res := public.create_order(v_buyer2, jsonb_build_array(jsonb_build_object('product_id', v_p2, 'qty', 1)),
                               null, 'บ้านทดสอบ 2', 'home');
  v_oid := (v_res->'orders'->0->>'id')::integer;
  v_pid := (v_res->'payment'->>'id')::integer;
  perform public.confirm_payment(v_pid, 100, 'REF-RET', '{"test":true}'::jsonb);
  perform public.seller_confirm_order(v_oid, 'esc_seller');
  perform public.mark_order_handed_to_carrier(v_oid, 'EE000000001TH', 'thailand_post');

  select stock into v_stock_before from products where id = v_p2;
  perform public.request_return(v_oid, v_buyer2, 'สินค้าชำรุด');
  if (select return_status from orders where id = v_oid) <> 'open' then
    raise exception 'TEST12 FAILED: return_status not open after request_return';
  end if;

  perform public.admin_resolve_return(v_oid, v_admin, 'refund', 'ตรวจแล้ว');
  select status, escrow_status into v_status, v_escrow from orders where id = v_oid;
  if v_status <> 'cancelled' or v_escrow <> 'refunded' then
    raise exception 'TEST12 FAILED: status %, escrow % after refund', v_status, v_escrow;
  end if;
  select amount, status into v_refund_amount, v_refund_status
  from payouts where order_id = v_oid and kind = 'buyer_refund';
  if v_refund_amount is distinct from 100 then
    raise exception 'TEST12 FAILED: buyer_refund amount % (expected 100)', v_refund_amount;
  end if;
  -- buyer2 has no bank account yet -> awaiting_account
  if v_refund_status <> 'awaiting_account' then
    raise exception 'TEST12 FAILED: buyer_refund status % (expected awaiting_account)', v_refund_status;
  end if;
  select stock into v_stock_after from products where id = v_p2;
  if v_stock_after <> v_stock_before + 1 then
    raise exception 'TEST12 FAILED: stock % -> % after refund (expected +1)', v_stock_before, v_stock_after;
  end if;
  raise notice 'TEST12 PASSED: return -> admin refund creates buyer_refund (awaiting_account), restocks';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST13: get_seller_orders hides pending_payment and pre-payment cancelled orders
-- ---------------------------------------------------------------------------
do $t$
declare
  v_json json;
  v_hidden integer;
begin
  v_json := public.get_seller_orders('esc_seller');
  select count(*) into v_hidden
  from json_array_elements(v_json) e
  where e->>'status' = 'pending_payment'
     or (e->>'status' = 'cancelled' and e->>'escrow_status' is null and e->>'cancel_reason' like 'ทดสอบยกเลิก%');
  if v_hidden <> 0 then
    raise exception 'TEST13 FAILED: seller sees % unpaid/pre-payment cancelled orders', v_hidden;
  end if;
  if json_array_length(v_json) < 3 then
    raise exception 'TEST13 FAILED: seller sees only % orders (expected >= 3)', json_array_length(v_json);
  end if;
  raise notice 'TEST13 PASSED: get_seller_orders hides unpaid orders';
end
$t$;
