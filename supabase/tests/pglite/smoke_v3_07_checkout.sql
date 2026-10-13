-- ============================================================================
-- smoke_v3_07_checkout.sql — V3 BE-5 (M7b create_order_v2, M7c sales views)
-- Design: supabase/DESIGN-V3.md §F.3 tests 23–26
-- Assumes smoke.sql and smoke_v3_00_fixtures.sql ran first (users 1–4, 2FA
-- sessions, consents for users 2 and 3, settings reset). This file seeds
-- consent for admin (1) and staff (4) itself. Dates are computed relative to
-- app.bkk_today() so the file does not depend on the real calendar day.
-- Each expected error is captured with sqlerrm (message code) and checked.
-- ============================================================================

reset role;
select set_config('request.jwt.claims', '', false);

-- ----------------------------------------------------------------------------
-- Setup (superuser)
-- ----------------------------------------------------------------------------
update public.system_settings
   set pickup_enabled = true,
       shipping_enabled = true,
       weekends_closed = true,
       daily_order_cap = null,
       order_cutoff_time = time '20:00',
       pickup_start_time = time '15:30',
       pickup_deadline_time = time '17:30',
       pickup_max_advance_days = 14,
       orders_paused = false,
       orders_paused_message = null
 where id = 1;

delete from public.closed_dates;

-- admin (1) and staff (4): current terms + privacy. Staff is created without
-- consent on purpose so TEST23a can see CONSENT_REQUIRED; it is granted below.
do $$
begin
  insert into public.user_consents (user_id, doc_type, version, content_sha256, accepted_at, source)
  select 1, d.doc_type, d.version, d.content_sha256, now(), 'signup'
  from public.legal_documents d
  where d.doc_type in ('terms', 'privacy')
    and d.version = (select max(x.version) from public.legal_documents x where x.doc_type = d.doc_type)
  on conflict (user_id, doc_type, version) do nothing;
end;
$$;

-- staff 4 must start WITHOUT consent for TEST 23a (earlier V3 files may have accepted for it)
delete from public.user_consents where user_id = 4;

-- user 5 'noaddr5': buyer WITHOUT address, consented, used for the pickup-without-address
-- case so that staff 4 owns no orders (smoke_v3_09 TEST 30 expects staff to see no orders)
do $$
begin
  insert into public.users (id, username, password_hash, level, first_name, last_name, email, wallet_balance)
  values (5, 'noaddr5', '$2b$10$abcdefghijklmnopqrstuv', 'user', 'No', 'Address', 'noaddr5@example.com', 1000.00)
  on conflict (id) do nothing;
  insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
  values ('55555555-5555-5555-5555-555555555555', 'noaddr5@example.com', now(), jsonb_build_object('legacy_user_id', 5))
  on conflict (id) do nothing;
  update public.users set auth_user_id = '55555555-5555-5555-5555-555555555555' where id = 5;
  insert into auth.sessions (id, user_id) values ('aaaaaaaa-5555-5555-5555-555555555555', '55555555-5555-5555-5555-555555555555')
  on conflict (id) do nothing;
  insert into private.auth_sessions_2fa (session_id, auth_user_id, method)
  values ('aaaaaaaa-5555-5555-5555-555555555555', '55555555-5555-5555-5555-555555555555', 'login_otp')
  on conflict (session_id) do nothing;
  insert into public.user_consents (user_id, doc_type, version, content_sha256, accepted_at, source)
  select 5, d.doc_type, d.version, d.content_sha256, now(), 'signup'
  from public.legal_documents d
  where d.doc_type in ('terms', 'privacy')
    and d.version = (select max(x.version) from public.legal_documents x where x.doc_type = d.doc_type)
  on conflict (user_id, doc_type, version) do nothing;
end;
$$;
update public.users set wallet_balance = 1000 where id = 5;

-- wallets for the buyers used below (direct update, like smoke.sql TEST 5)
update public.users set wallet_balance = 1000 where id in (1, 2, 4);

-- promptpay enabled for TEST24 (smoke.sql TEST 7 enables it too)
update public.payment_settings
   set promptpay_enabled = true, promptpay_proxy_type = 'phone',
       promptpay_proxy_value = '0812345678', receiver_name = 'PlookPinto'
 where id = 1;

-- coupons (superuser; codes match ^CP-[A-HJ-NP-Z2-9]{8}$)
insert into public.coupons (code, owner_user_id, amount, expires_at, note) values
  ('CP-7KQ4MW2X', 2, 50.00,  now() + interval '30 days', 'TEST25 ok'),
  ('CP-2X9MNPQR', 3, 50.00,  now() + interval '30 days', 'TEST25 other owner'),
  ('CP-KXPRD7SH', 2, 50.00,  now() - interval '1 day',   'TEST25 expired'),
  ('CP-A7B8C9D2', 2, 100.00, now() + interval '30 days', 'TEST25 covers total'),
  ('CP-VDKM2345', 2, 20.00,  now() + interval '30 days', 'TEST25 voided')
on conflict do nothing;

update public.coupons set voided_at = now(), void_reason = 'TEST25 void' where code = 'CP-VDKM2345';

-- ----------------------------------------------------------------------------
-- TEST 23a: CONSENT_REQUIRED for a user without current consents (staff 4)
-- ----------------------------------------------------------------------------
reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"44444444-4444-4444-4444-444444444444","session_id":"aaaaaaaa-4444-4444-4444-444444444444"}', false);

do $$
declare
  v_err text;
  v_detail text;
  v_r jsonb;
begin
  begin
    v_r := public.create_order_v2(jsonb_build_array(jsonb_build_object('product_id', 10, 'qty', 1)),
      null, 'wallet', gen_random_uuid(), null, 'pickup');
  exception when others then
    v_err := sqlerrm;
    get stacked diagnostics v_detail = pg_exception_detail;
  end;
  if v_err is distinct from 'CONSENT_REQUIRED' then
    raise exception 'TEST23a FAILED: expected CONSENT_REQUIRED, got % (%)', coalesce(v_err, 'no error'), v_detail;
  end if;
  raise notice 'TEST23a PASSED: create_order_v2 without current consents -> CONSENT_REQUIRED';
end;
$$;

reset role;
insert into public.user_consents (user_id, doc_type, version, content_sha256, accepted_at, source)
select 4, d.doc_type, d.version, d.content_sha256, now(), 'signup'
from public.legal_documents d
where d.doc_type in ('terms', 'privacy')
  and d.version = (select max(x.version) from public.legal_documents x where x.doc_type = d.doc_type)
on conflict (user_id, doc_type, version) do nothing;

-- ----------------------------------------------------------------------------
-- TEST 23b: FULFILLMENT_DISABLED / VALIDATION_ERROR / ADDRESS_REQUIRED
-- ----------------------------------------------------------------------------
reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaaa-2222-2222-2222-222222222222"}', false);

reset role;
update public.system_settings set pickup_enabled = false where id = 1;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaaa-2222-2222-2222-222222222222"}', false);

do $$
declare
  v_err text;
  v_detail text;
begin
  begin
    perform public.create_order_v2(jsonb_build_array(jsonb_build_object('product_id', 10, 'qty', 1)),
      null, 'wallet', gen_random_uuid(), null, 'pickup');
  exception when others then
    v_err := sqlerrm;
  end;
  if v_err is distinct from 'FULFILLMENT_DISABLED' then
    raise exception 'TEST23b FAILED: pickup while pickup_enabled=false gave % (expected FULFILLMENT_DISABLED)', coalesce(v_err, 'no error');
  end if;

  v_err := null;
  begin
    perform public.create_order_v2(jsonb_build_array(jsonb_build_object('product_id', 10, 'qty', 1)),
      null, 'wallet', gen_random_uuid(), null, 'drone');
  exception when others then
    v_err := sqlerrm;
  end;
  if v_err is distinct from 'VALIDATION_ERROR' then
    raise exception 'TEST23b FAILED: unknown fulfillment gave % (expected VALIDATION_ERROR)', coalesce(v_err, 'no error');
  end if;
end;
$$;

reset role;
update public.system_settings set pickup_enabled = true where id = 1;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"44444444-4444-4444-4444-444444444444","session_id":"aaaaaaaa-4444-4444-4444-444444444444"}', false);

do $$
declare
  v_err text;
begin
  -- staff 4 has no shipping address: shipping must still require one
  begin
    perform public.create_order_v2(jsonb_build_array(jsonb_build_object('product_id', 10, 'qty', 1)),
      null, 'wallet', gen_random_uuid(), null, 'shipping');
  exception when others then
    v_err := sqlerrm;
  end;
  if v_err is distinct from 'ADDRESS_REQUIRED' then
    raise exception 'TEST23b FAILED: shipping without address gave % (expected ADDRESS_REQUIRED)', coalesce(v_err, 'no error');
  end if;
  raise notice 'TEST23b PASSED: pickup disabled -> FULFILLMENT_DISABLED, bad method -> VALIDATION_ERROR, shipping without address -> ADDRESS_REQUIRED';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 23c: pickup + wallet for a user WITHOUT address (user 5 noaddr5)
-- ----------------------------------------------------------------------------
reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"55555555-5555-5555-5555-555555555555","session_id":"aaaaaaaa-5555-5555-5555-555555555555"}', false);

do $$
declare
  v_r jsonb;
  v_id integer;
  v_row record;
  v_balance numeric;
  v_location text;
begin
  v_r := public.create_order_v2(jsonb_build_array(jsonb_build_object('product_id', 10, 'qty', 1)),
    null, 'wallet', gen_random_uuid(), null, 'pickup');
  v_id := (v_r->'order'->>'id')::integer;

  if (v_r->'order'->>'status') <> 'paid' then
    raise exception 'TEST23c FAILED: pickup wallet order status = % (expected paid)', v_r->'order'->>'status';
  end if;
  if (v_r->'order'->>'fulfillment_method') <> 'pickup' then
    raise exception 'TEST23c FAILED: fulfillment_method in response = %', v_r->'order'->>'fulfillment_method';
  end if;
  if (v_r->'order'->>'pickup_code') !~ '^[0-9]{4}$' then
    raise exception 'TEST23c FAILED: pickup_code in response = %', v_r->'order'->>'pickup_code';
  end if;

  reset role;
  select o.pickup_date, o.pickup_code, o.shipping_address, o.fulfillment_method, o.payment_method, o.status
    into v_row
    from public.orders o where o.id = v_id;
  select pickup_location_text into v_location from public.system_settings where id = 1;

  if v_row.pickup_date is null or v_row.pickup_date <= app.bkk_today() or v_row.pickup_date > app.bkk_today() + 14
     or not app.is_open_day(v_row.pickup_date) then
    raise exception 'TEST23c FAILED: pickup_date % is not an open day within (today, today+14]', v_row.pickup_date;
  end if;
  if v_row.pickup_code !~ '^[0-9]{4}$' then
    raise exception 'TEST23c FAILED: pickup_code in table = %', v_row.pickup_code;
  end if;
  if v_row.shipping_address is distinct from v_location then
    raise exception 'TEST23c FAILED: shipping_address = % (expected pickup location %)', v_row.shipping_address, v_location;
  end if;
  if (v_r->'order'->>'pickup_date') is distinct from to_char(v_row.pickup_date, 'YYYY-MM-DD') then
    raise exception 'TEST23c FAILED: response pickup_date % differs from table %', v_r->'order'->>'pickup_date', v_row.pickup_date;
  end if;

  select wallet_balance into v_balance from public.users where id = 5;
  if v_balance <> 1000 - 60 then
    raise exception 'TEST23c FAILED: noaddr wallet after order = % (expected 940)', v_balance;
  end if;

  raise notice 'TEST23c PASSED: pickup + wallet without address -> paid, pickup_date % , code set, shipping_address = location text', v_row.pickup_date;
  set role authenticated;
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"44444444-4444-4444-4444-444444444444","session_id":"aaaaaaaa-4444-4444-4444-444444444444"}', false);
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 23d: ORDERS_PAUSED blocks the buyer (detail = message); admin passes
-- ----------------------------------------------------------------------------
reset role;
update public.system_settings set orders_paused = true, orders_paused_message = 'TEST23 ปิดรับชั่วคราว' where id = 1;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaaa-2222-2222-2222-222222222222"}', false);

do $$
declare
  v_err text;
  v_detail text;
begin
  begin
    perform public.create_order_v2(jsonb_build_array(jsonb_build_object('product_id', 10, 'qty', 1)),
      null, 'wallet', gen_random_uuid(), null, 'pickup');
  exception when others then
    v_err := sqlerrm;
    get stacked diagnostics v_detail = pg_exception_detail;
  end;
  if v_err is distinct from 'ORDERS_PAUSED' then
    raise exception 'TEST23d FAILED: buyer during pause got % (expected ORDERS_PAUSED)', coalesce(v_err, 'no error');
  end if;
  if v_detail is distinct from 'TEST23 ปิดรับชั่วคราว' then
    raise exception 'TEST23d FAILED: ORDERS_PAUSED detail = % (expected the settings message)', v_detail;
  end if;
end;
$$;

reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"11111111-1111-1111-1111-111111111111","session_id":"aaaaaaaa-1111-1111-1111-111111111111"}', false);

do $$
declare
  v_r jsonb;
begin
  v_r := public.create_order_v2(jsonb_build_array(jsonb_build_object('product_id', 10, 'qty', 1)),
    null, 'wallet', gen_random_uuid(), null, 'pickup');
  if (v_r->'order'->>'status') <> 'paid' then
    raise exception 'TEST23d FAILED: admin order during pause status = % (expected paid)', v_r->'order'->>'status';
  end if;
  raise notice 'TEST23d PASSED: orders_paused -> ORDERS_PAUSED with message for buyer; admin still orders';
end;
$$;

reset role;
update public.system_settings set orders_paused = false, orders_paused_message = null where id = 1;

-- ----------------------------------------------------------------------------
-- TEST 23e: PICKUP_FULL when no open day exists within pickup_max_advance_days
-- (every day for the next 30 days is closed, so the next slot is > 14 days away)
-- ----------------------------------------------------------------------------
reset role;
insert into public.closed_dates (closed_date, reason)
select app.bkk_today() + g, 'TEST23 full horizon'
from generate_series(0, 30) g;

set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaaa-2222-2222-2222-222222222222"}', false);

do $$
declare
  v_err text;
begin
  begin
    perform public.create_order_v2(jsonb_build_array(jsonb_build_object('product_id', 10, 'qty', 1)),
      null, 'wallet', gen_random_uuid(), null, 'pickup');
  exception when others then
    v_err := sqlerrm;
  end;
  if v_err is distinct from 'PICKUP_FULL' then
    raise exception 'TEST23e FAILED: no slot within horizon gave % (expected PICKUP_FULL)', coalesce(v_err, 'no error');
  end if;
  raise notice 'TEST23e PASSED: no pickup slot within pickup_max_advance_days -> PICKUP_FULL';
end;
$$;

reset role;
delete from public.closed_dates where reason = 'TEST23 full horizon';

-- ----------------------------------------------------------------------------
-- TEST 24: PromptPay pickup order: date/code only after svc_confirm_payment
-- ----------------------------------------------------------------------------
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaaa-2222-2222-2222-222222222222"}', false);

do $$
declare
  v_r jsonb;
  v_id integer;
  v_row record;
begin
  v_r := public.create_order_v2(jsonb_build_array(jsonb_build_object('product_id', 10, 'qty', 1)),
    null, 'promptpay', gen_random_uuid(), null, 'pickup');
  v_id := (v_r->'order'->>'id')::integer;
  if (v_r->'order'->>'status') <> 'awaiting_payment' then
    raise exception 'TEST24 FAILED: promptpay pickup status = % (expected awaiting_payment)', v_r->'order'->>'status';
  end if;
  if (v_r->'order'->'pickup_date') <> 'null'::jsonb or (v_r->'order'->'pickup_code') <> 'null'::jsonb then
    raise exception 'TEST24 FAILED: pickup_date/code exposed before payment (%)', v_r->'order';
  end if;

  reset role;
  select pickup_date, pickup_code into v_row from public.orders where id = v_id;
  if v_row.pickup_date is not null or v_row.pickup_code is not null then
    raise exception 'TEST24 FAILED: pickup_date/code set before payment (% / %)', v_row.pickup_date, v_row.pickup_code;
  end if;
end;
$$;

-- payment-qr step (service role inserts the payments row, as in smoke.sql TEST 9)
reset role;
set role service_role;

do $$
declare
  v_order_id int;
  v_slip_id uuid;
  v_payment_id uuid;
  v_result1 jsonb;
  v_result2 jsonb;
  v_date_1 date;
  v_code_1 text;
  v_date_2 date;
  v_code_2 text;
  v_outbox integer;
begin
  select id into v_order_id from public.orders
   where user_id = 2 and payment_method = 'promptpay' and fulfillment_method = 'pickup'
     and status = 'awaiting_payment'
   order by id desc limit 1;

  insert into public.payments (
    purpose, order_id, user_id, amount, method, status,
    receiver_proxy_type, receiver_proxy_value, receiver_name, qr_payload, expires_at
  )
  select 'order', o.id, o.user_id, o.total_amount, 'promptpay_qr', 'pending',
    'phone', '0812345678', 'PlookPinto', '00020101021129370016A000000677010112', now() + interval '30 minutes'
  from public.orders o where o.id = v_order_id
  returning id into v_payment_id;

  v_slip_id := public.svc_payment_record_slip(
    v_payment_id, 2, '2/slips/test23-pickup.jpg', 'manual', 'TXN-S23-PICKUP-001', now(), 60.00,
    'Somchai', '****1234', 'PlookPinto', '****5678', '****5678', 'accepted', null, '{}'::jsonb
  );

  v_result1 := public.svc_confirm_payment(v_payment_id, v_slip_id, 'slip_api');
  if (v_result1->>'status') <> 'paid' then
    raise exception 'TEST24 FAILED: svc_confirm_payment did not mark paid: %', v_result1;
  end if;

  select pickup_date, pickup_code into v_date_1, v_code_1 from public.orders where id = v_order_id;
  if v_date_1 is null or v_code_1 !~ '^[0-9]{4}$' then
    raise exception 'TEST24 FAILED: pickup date/code not set after confirm (% / %)', v_date_1, v_code_1;
  end if;

  select count(*) into v_outbox from public.notification_outbox
   where user_id = 2 and kind = 'payment_confirmed' and dedupe_key = 'paid:' || v_order_id::text;
  if v_outbox <> 1 then
    raise exception 'TEST24 FAILED: expected 1 payment_confirmed outbox row, got %', v_outbox;
  end if;

  -- second confirmation: idempotent, keeps date/code, adds no notification
  v_result2 := public.svc_confirm_payment(v_payment_id, v_slip_id, 'slip_api');
  if v_result1 <> v_result2 then
    raise exception 'TEST24 FAILED: second svc_confirm_payment changed the result (% vs %)', v_result1, v_result2;
  end if;

  select pickup_date, pickup_code into v_date_2, v_code_2 from public.orders where id = v_order_id;
  if v_date_2 is distinct from v_date_1 or v_code_2 is distinct from v_code_1 then
    raise exception 'TEST24 FAILED: second confirmation changed date/code';
  end if;

  select count(*) into v_outbox from public.notification_outbox
   where user_id = 2 and kind = 'payment_confirmed' and dedupe_key = 'paid:' || v_order_id::text;
  if v_outbox <> 1 then
    raise exception 'TEST24 FAILED: second confirmation added a notification (count %)', v_outbox;
  end if;

  raise notice 'TEST24 PASSED: promptpay pickup has no date before payment; svc_confirm_payment sets date/code once and notifies once';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 25: coupon at checkout (atomic, owner-bound, expiry, cap at total)
-- ----------------------------------------------------------------------------
reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaaa-2222-2222-2222-222222222222"}', false);

do $$
declare
  v_r jsonb;
  v_coupon record;
  v_order_id integer;
  v_balance_before numeric;
  v_balance_after numeric;
  v_err text;
begin
  -- 25a: valid coupon (lower-case input) lowers the total and is consumed by the order
  reset role;
  select wallet_balance into v_balance_before from public.users where id = 2;
  set role authenticated;
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaaa-2222-2222-2222-222222222222"}', false);

  v_r := public.create_order_v2(jsonb_build_array(jsonb_build_object('product_id', 10, 'qty', 1)),
    null, 'wallet', gen_random_uuid(), 'cp-7kq4mw2x', null);
  v_order_id := (v_r->'order'->>'id')::integer;

  if (v_r->'order'->>'coupon_discount_amount')::numeric <> 50 or (v_r->'order'->>'total_amount')::numeric <> 10 then
    raise exception 'TEST25a FAILED: coupon discount % / total % (expected 50 / 10)',
      v_r->'order'->>'coupon_discount_amount', v_r->'order'->>'total_amount';
  end if;

  reset role;
  select * into v_coupon from public.coupons where code = 'CP-7KQ4MW2X';
  if v_coupon.used_order_id is distinct from v_order_id or v_coupon.used_at is null then
    raise exception 'TEST25a FAILED: coupon not linked to order (used_order_id %, expected %)', v_coupon.used_order_id, v_order_id;
  end if;
  if (select coupon_id from public.orders where id = v_order_id) is distinct from v_coupon.id then
    raise exception 'TEST25a FAILED: orders.coupon_id not set';
  end if;
  select wallet_balance into v_balance_after from public.users where id = 2;
  if v_balance_after <> v_balance_before - 10 then
    raise exception 'TEST25a FAILED: wallet % -> % (expected debit 10)', v_balance_before, v_balance_after;
  end if;

  -- 25b: reuse -> COUPON_USED
  set role authenticated;
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaaa-2222-2222-2222-222222222222"}', false);
  begin
    perform public.create_order_v2(jsonb_build_array(jsonb_build_object('product_id', 10, 'qty', 1)),
      null, 'wallet', gen_random_uuid(), 'CP-7KQ4MW2X', null);
  exception when others then
    v_err := sqlerrm;
  end;
  if v_err is distinct from 'COUPON_USED' then
    raise exception 'TEST25b FAILED: reused coupon gave % (expected COUPON_USED)', coalesce(v_err, 'no error');
  end if;

  -- 25c: another user's coupon, and a voided coupon -> COUPON_INVALID
  v_err := null;
  begin
    perform public.create_order_v2(jsonb_build_array(jsonb_build_object('product_id', 10, 'qty', 1)),
      null, 'wallet', gen_random_uuid(), 'CP-2X9MNPQR', null);
  exception when others then
    v_err := sqlerrm;
  end;
  if v_err is distinct from 'COUPON_INVALID' then
    raise exception 'TEST25c FAILED: another user''s coupon gave % (expected COUPON_INVALID)', coalesce(v_err, 'no error');
  end if;

  v_err := null;
  begin
    perform public.create_order_v2(jsonb_build_array(jsonb_build_object('product_id', 10, 'qty', 1)),
      null, 'wallet', gen_random_uuid(), 'CP-VDKM2345', null);
  exception when others then
    v_err := sqlerrm;
  end;
  if v_err is distinct from 'COUPON_INVALID' then
    raise exception 'TEST25c FAILED: voided coupon gave % (expected COUPON_INVALID)', coalesce(v_err, 'no error');
  end if;

  -- 25d: expired -> COUPON_EXPIRED
  v_err := null;
  begin
    perform public.create_order_v2(jsonb_build_array(jsonb_build_object('product_id', 10, 'qty', 1)),
      null, 'wallet', gen_random_uuid(), 'CP-KXPRD7SH', null);
  exception when others then
    v_err := sqlerrm;
  end;
  if v_err is distinct from 'COUPON_EXPIRED' then
    raise exception 'TEST25d FAILED: expired coupon gave % (expected COUPON_EXPIRED)', coalesce(v_err, 'no error');
  end if;

  -- 25e: coupon >= payable amount -> total 0, payment_method 'free', paid, wallet unchanged,
  --      discount capped at the payable amount (60), coupon row consumed
  reset role;
  select wallet_balance into v_balance_before from public.users where id = 2;
  set role authenticated;
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaaa-2222-2222-2222-222222222222"}', false);

  v_r := public.create_order_v2(jsonb_build_array(jsonb_build_object('product_id', 10, 'qty', 1)),
    null, 'wallet', gen_random_uuid(), 'CP-A7B8C9D2', null);
  v_order_id := (v_r->'order'->>'id')::integer;

  if (v_r->'order'->>'total_amount')::numeric <> 0 or (v_r->'order'->>'coupon_discount_amount')::numeric <> 60 then
    raise exception 'TEST25e FAILED: free order total % coupon discount % (expected 0 / 60)',
      v_r->'order'->>'total_amount', v_r->'order'->>'coupon_discount_amount';
  end if;
  if (v_r->'order'->>'payment_method') <> 'free' or (v_r->'order'->>'status') <> 'paid' then
    raise exception 'TEST25e FAILED: free order payment_method % status % (expected free / paid)',
      v_r->'order'->>'payment_method', v_r->'order'->>'status';
  end if;

  reset role;
  select wallet_balance into v_balance_after from public.users where id = 2;
  if v_balance_after <> v_balance_before then
    raise exception 'TEST25e FAILED: wallet changed on free order (% -> %)', v_balance_before, v_balance_after;
  end if;
  if not exists (select 1 from public.coupons where code = 'CP-A7B8C9D2' and used_order_id = v_order_id) then
    raise exception 'TEST25e FAILED: covering coupon not consumed by the free order';
  end if;

  raise notice 'TEST25 PASSED: coupon lowers total and is consumed once; reuse COUPON_USED; other owner/voided COUPON_INVALID; expired COUPON_EXPIRED; covering coupon -> free + paid, wallet unchanged';
end;
$$;

-- stock ledger invariant still holds after all checkout writes (as smoke.sql TEST 6)
reset role;
do $$
declare v_bad_count int;
begin
  select count(*) into v_bad_count
  from public.products p
  where p.stock <> coalesce((select sum(sm.change_qty) from public.stock_movements sm where sm.product_id = p.id), 0);
  if v_bad_count <> 0 then
    raise exception 'TEST25 FAILED: % products have stock != sum(stock_movements.change_qty)', v_bad_count;
  end if;
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 26: seller and admin sales views
-- ----------------------------------------------------------------------------
-- make one pickup order of shop 3 picked_up (guard allows paid -> picked_up for pickup)
reset role;
update public.orders set status = 'picked_up', picked_up_at = now()
 where id = (select o.id from public.orders o
              where o.fulfillment_method = 'pickup' and o.status = 'paid' and o.user_id = 5
              order by o.id limit 1);

set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"33333333-3333-3333-3333-333333333333","session_id":"aaaaaaaa-3333-3333-3333-333333333333"}', false);

do $$
declare
  v_list jsonb;
  v_elem jsonb;
  v_pickup_id integer;
  v_shipping_id integer;
  v_picked_id integer;
  v_row record;
begin
  -- 26a: seller_list_orders exposes fulfillment_method and pickup_date
  v_list := public.seller_list_orders(null, 200, 0);

  reset role;
  select o.id into v_pickup_id from public.orders o
   where o.fulfillment_method = 'pickup' and o.status = 'paid' and o.pickup_date is not null
     and exists (select 1 from public.order_items oi where oi.order_id = o.id and oi.shop_id = 3)
   order by o.id limit 1;
  select o.id into v_shipping_id from public.orders o
   where o.fulfillment_method = 'shipping' and o.status = 'paid'
     and exists (select 1 from public.order_items oi where oi.order_id = o.id and oi.shop_id = 3)
   order by o.id limit 1;
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"33333333-3333-3333-3333-333333333333","session_id":"aaaaaaaa-3333-3333-3333-333333333333"}', false);
  set role authenticated;

  select e into v_elem from jsonb_array_elements(v_list) e where (e->>'order_id')::integer = v_pickup_id;
  if v_elem is null then
    raise exception 'TEST26a FAILED: pickup order % missing from seller_list_orders', v_pickup_id;
  end if;
  if (v_elem->>'fulfillment_method') <> 'pickup' or (v_elem->>'pickup_date') is null then
    raise exception 'TEST26a FAILED: pickup row fields = % / %', v_elem->>'fulfillment_method', v_elem->>'pickup_date';
  end if;

  if v_shipping_id is not null then
    select e into v_elem from jsonb_array_elements(v_list) e where (e->>'order_id')::integer = v_shipping_id;
    if v_elem is null or (v_elem->>'fulfillment_method') <> 'shipping' or (v_elem->>'pickup_date') is not null then
      raise exception 'TEST26a FAILED: shipping row fields wrong (%)', v_elem;
    end if;
  end if;

  reset role;
  select o.id into v_picked_id from public.orders o
   where o.status = 'picked_up' and o.fulfillment_method = 'pickup'
     and exists (select 1 from public.order_items oi where oi.order_id = o.id and oi.shop_id = 3)
   order by o.id limit 1;
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"33333333-3333-3333-3333-333333333333","session_id":"aaaaaaaa-3333-3333-3333-333333333333"}', false);
  set role authenticated;

  select e into v_elem from jsonb_array_elements(public.seller_list_orders('picked_up', 200, 0)) e
   where (e->>'order_id')::integer = v_picked_id;
  if v_elem is null then
    raise exception 'TEST26a FAILED: picked_up filter returned no picked_up order';
  end if;

  -- 26b: seller_dashboard_counts: to_ship excludes pickup, pickup_pending counts it, completed includes picked_up
  reset role;
  select
    count(*) filter (where o.status = 'paid' and o.fulfillment_method = 'shipping') as to_ship,
    count(*) filter (where o.fulfillment_method = 'pickup' and o.status in ('paid', 'ready_for_pickup', 'unclaimed')) as pickup_pending,
    count(*) filter (where o.status in ('completed', 'picked_up')) as completed,
    count(*) as total
    into v_row
    from public.orders o
   where exists (select 1 from public.order_items oi where oi.order_id = o.id and oi.shop_id = 3);

  set role authenticated;
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"33333333-3333-3333-3333-333333333333","session_id":"aaaaaaaa-3333-3333-3333-333333333333"}', false);

  if (public.seller_dashboard_counts()->>'to_ship')::int <> v_row.to_ship
     or (public.seller_dashboard_counts()->>'pickup_pending')::int <> v_row.pickup_pending
     or (public.seller_dashboard_counts()->>'completed')::int <> v_row.completed
     or (public.seller_dashboard_counts()->>'total')::int <> v_row.total then
    raise exception 'TEST26b FAILED: dashboard counts % vs expected to_ship=% pickup_pending=% completed=% total=%',
      public.seller_dashboard_counts(), v_row.to_ship, v_row.pickup_pending, v_row.completed, v_row.total;
  end if;
  if v_row.pickup_pending < 1 then
    raise exception 'TEST26b FAILED: pickup_pending is 0 although pickup orders exist for shop 3';
  end if;

  raise notice 'TEST26a PASSED: seller_list_orders shows fulfillment_method/pickup_date; picked_up filter works';
  raise notice 'TEST26b PASSED: seller_dashboard_counts to_ship excludes pickup (%), pickup_pending = %, completed includes picked_up',
    v_row.to_ship, v_row.pickup_pending;
end;
$$;

-- 26c: seller_sales_summary includes picked_up (and the other new statuses)
do $$
declare
  v_summary jsonb;
  v_expected integer;
  v_picked integer;
  v_from date := app.bkk_today() - 1;
  v_to date := app.bkk_today() + 1;
begin
  v_summary := public.seller_sales_summary(v_from, v_to, 'day');

  reset role;
  select count(distinct o.id) into v_expected
    from public.order_items oi
    join public.orders o on o.id = oi.order_id
   where oi.shop_id = 3
     and o.status in ('paid', 'shipped', 'completed', 'refunded', 'ready_for_pickup', 'picked_up', 'unclaimed')
     and o.paid_at is not null
     and (o.paid_at at time zone 'Asia/Bangkok')::date between v_from and v_to;
  select count(distinct o.id) into v_picked
    from public.order_items oi join public.orders o on o.id = oi.order_id
   where oi.shop_id = 3 and o.status = 'picked_up';

  if (v_summary->'totals'->>'orders')::int <> v_expected then
    raise exception 'TEST26c FAILED: seller totals.orders = % (expected %)', v_summary->'totals'->>'orders', v_expected;
  end if;
  if v_picked < 1 then
    raise exception 'TEST26c FAILED: no picked_up order for shop 3 to verify';
  end if;

  set role authenticated;
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"33333333-3333-3333-3333-333333333333","session_id":"aaaaaaaa-3333-3333-3333-333333333333"}', false);
  raise notice 'TEST26c PASSED: seller_sales_summary counts % orders incl. % picked_up', v_expected, v_picked;
end;
$$;

-- 26d: admin_sales_summary: discount includes coupons, pickup/shipping split, buyers forbidden
reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"11111111-1111-1111-1111-111111111111","session_id":"aaaaaaaa-1111-1111-1111-111111111111"}', false);

do $$
declare
  v_summary jsonb;
  v_from date := app.bkk_today() - 1;
  v_to date := app.bkk_today() + 1;
  v_exp_orders integer;
  v_exp_discount numeric;
  v_exp_pickup integer;
  v_exp_shipping integer;
  v_err text;
begin
  v_summary := public.admin_sales_summary(v_from, v_to, 'day');

  reset role;
  select count(*),
         coalesce(sum(o.discount_amount + o.coupon_discount_amount), 0),
         count(*) filter (where o.fulfillment_method = 'pickup'),
         count(*) filter (where o.fulfillment_method = 'shipping')
    into v_exp_orders, v_exp_discount, v_exp_pickup, v_exp_shipping
    from public.orders o
   where o.status in ('paid', 'shipped', 'completed', 'refunded', 'ready_for_pickup', 'picked_up', 'unclaimed')
     and o.paid_at is not null
     and (o.paid_at at time zone 'Asia/Bangkok')::date between v_from and v_to;

  if (v_summary->'totals'->>'orders')::int <> v_exp_orders
     or (v_summary->'totals'->>'discount')::numeric <> v_exp_discount
     or (v_summary->'totals'->>'pickup_orders')::int <> v_exp_pickup
     or (v_summary->'totals'->>'shipping_orders')::int <> v_exp_shipping then
    raise exception 'TEST26d FAILED: admin totals % vs expected orders=% discount=% pickup=% shipping=%',
      v_summary->'totals', v_exp_orders, v_exp_discount, v_exp_pickup, v_exp_shipping;
  end if;
  if v_exp_discount < 110 then
    raise exception 'TEST26d FAILED: discount % does not include the coupons from TEST25 (expected >= 110)', v_exp_discount;
  end if;
  if v_exp_pickup < 1 then
    raise exception 'TEST26d FAILED: no pickup orders counted';
  end if;

  set role authenticated;
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaaa-2222-2222-2222-222222222222"}', false);
  begin
    perform public.admin_sales_summary(v_from, v_to, 'day');
  exception when others then
    v_err := sqlerrm;
  end;
  if v_err is distinct from 'FORBIDDEN' then
    raise exception 'TEST26d FAILED: buyer calling admin_sales_summary gave % (expected FORBIDDEN)', coalesce(v_err, 'no error');
  end if;

  raise notice 'TEST26d PASSED: admin_sales_summary totals (orders %, discount % incl. coupons, pickup %, shipping %); buyer FORBIDDEN',
    v_exp_orders, v_exp_discount, v_exp_pickup, v_exp_shipping;
end;
$$;

-- 26e (C7): seller_list_orders completed / paid / pickup_pending sets equal seller_dashboard_counts
--           (an unclaimed pickup order must NOT be counted as pickup_pending)
reset role;
do $$
declare
  v_order integer;
  v_item integer;
  v_name text;
  v_image text;
begin
  select p.name, p.image_url into v_name, v_image from public.products p where p.id = 10;
  insert into public.orders (user_id, order_no, status, subtotal, discount_amount, total_amount,
    shipping_address, payment_method, created_at, paid_at, fulfillment_method, unclaimed_at)
  values (2, 'T26E' || lpad(nextval('public.order_no_seq')::text, 6, '0'), 'unclaimed', 50, 0, 50,
    'ประตู 7', 'wallet', now(), now(), 'pickup', now())
  returning id into v_order;
  insert into public.order_items (order_id, product_id, shop_id, qty, price, subtotal, product_name, image_url)
  values (v_order, 10, 3, 1, 50, 50, v_name, v_image)
  returning id into v_item;
  perform set_config('plk.t26e_order', v_order::text, false);
end;
$$;

reset role;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"33333333-3333-3333-3333-333333333333","session_id":"aaaaaaaa-3333-3333-3333-333333333333"}', false);
set role authenticated;

do $$
declare
  v_dash jsonb := public.seller_dashboard_counts();
  v_completed integer := jsonb_array_length(public.seller_list_orders('completed', 1000, 0));
  v_paid integer := jsonb_array_length(public.seller_list_orders('paid', 1000, 0));
  v_pending integer := jsonb_array_length(public.seller_list_orders('pickup_pending', 1000, 0));
  v_unclaimed_listed boolean;
begin
  if v_completed <> (v_dash->>'completed')::int then
    raise exception 'TEST26e FAILED: list completed % vs dashboard completed %', v_completed, v_dash->>'completed';
  end if;
  if v_paid <> (v_dash->>'to_ship')::int then
    raise exception 'TEST26e FAILED: list paid % vs dashboard to_ship %', v_paid, v_dash->>'to_ship';
  end if;
  if v_pending <> (v_dash->>'pickup_pending')::int then
    raise exception 'TEST26e FAILED: list pickup_pending % vs dashboard pickup_pending %', v_pending, v_dash->>'pickup_pending';
  end if;

  select exists (
    select 1 from jsonb_array_elements(public.seller_list_orders('pickup_pending', 1000, 0)) e
    where (e->>'order_id')::integer = current_setting('plk.t26e_order')::integer
  ) into v_unclaimed_listed;
  if v_unclaimed_listed then
    raise exception 'TEST26e FAILED: unclaimed pickup order listed under pickup_pending';
  end if;

  if (select count(*) from jsonb_array_elements(public.seller_list_orders('pickup_pending', 1000, 0)) e
      where e->>'status' not in ('paid', 'ready_for_pickup') or e->>'fulfillment_method' <> 'pickup') > 0 then
    raise exception 'TEST26e FAILED: pickup_pending list contains a row outside paid/ready_for_pickup pickup';
  end if;

  raise notice 'TEST26e PASSED: seller list completed=% paid=% pickup_pending=% equal dashboard; unclaimed excluded',
    v_completed, v_paid, v_pending;
end;
$$;

-- cleanup of the fixture order (superuser)
reset role;
delete from public.order_items where order_id = current_setting('plk.t26e_order')::integer;
delete from public.orders where id = current_setting('plk.t26e_order')::integer;

-- 26f (B4): seller refund allocation uses sum(subtotal) of the order, never exceeds refunded, 2 dp
--   order A: 2 items 50+50, coupon 20, total 80, refunded 80 -> seller share 40+40 = 80.00
--   order B: 3 items 10 each (subtotal 30), total 30, refunded 10 -> 3 x trunc(3.333,2) = 9.99 (<= 10.00)
reset role;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"33333333-3333-3333-3333-333333333333","session_id":"aaaaaaaa-3333-3333-3333-333333333333"}', false);
set role authenticated;
select set_config('plk.t26f_before', (public.seller_sales_summary(app.bkk_today() - 1, app.bkk_today() + 1, 'day')->'totals'->>'refunded'), false);

reset role;
do $$
declare
  v_name text;
  v_image text;
  v_a integer;
  v_b integer;
begin
  select p.name, p.image_url into v_name, v_image from public.products p where p.id = 10;

  insert into public.orders (user_id, order_no, status, subtotal, discount_amount, coupon_discount_amount, total_amount,
    refunded_amount, shipping_address, payment_method, created_at, paid_at, fulfillment_method)
  values (2, 'T26F' || lpad(nextval('public.order_no_seq')::text, 6, '0'), 'refunded', 100, 0, 20, 80,
    80, 'ที่อยู่ทดสอบ 1', 'wallet', now(), now(), 'shipping')
  returning id into v_a;
  insert into public.order_items (order_id, product_id, shop_id, qty, price, subtotal, product_name, image_url)
  values (v_a, 10, 3, 1, 50, 50, v_name, v_image), (v_a, 10, 3, 1, 50, 50, v_name, v_image);

  insert into public.orders (user_id, order_no, status, subtotal, discount_amount, total_amount,
    refunded_amount, shipping_address, payment_method, created_at, paid_at, fulfillment_method)
  values (2, 'T26F' || lpad(nextval('public.order_no_seq')::text, 6, '0'), 'completed', 30, 0, 30,
    10, 'ที่อยู่ทดสอบ 1', 'wallet', now(), now(), 'shipping')
  returning id into v_b;
  insert into public.order_items (order_id, product_id, shop_id, qty, price, subtotal, product_name, image_url)
  values (v_b, 10, 3, 1, 10, 10, v_name, v_image), (v_b, 10, 3, 1, 10, 10, v_name, v_image),
         (v_b, 10, 3, 1, 10, 10, v_name, v_image);

  perform set_config('plk.t26f_a', v_a::text, false);
  perform set_config('plk.t26f_b', v_b::text, false);
end;
$$;

reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"33333333-3333-3333-3333-333333333333","session_id":"aaaaaaaa-3333-3333-3333-333333333333"}', false);

do $$
declare
  v_after numeric;
  v_delta numeric;
  v_totals jsonb;
  v_scale integer;
begin
  v_totals := public.seller_sales_summary(app.bkk_today() - 1, app.bkk_today() + 1, 'day')->'totals';
  v_after := (v_totals->>'refunded')::numeric;
  v_delta := v_after - current_setting('plk.t26f_before')::numeric;

  if v_delta <> 89.99 then
    raise exception 'TEST26f FAILED: seller refunded delta = % (expected 80.00 + 9.99 = 89.99)', v_delta;
  end if;
  if v_delta > 90 then
    raise exception 'TEST26f FAILED: seller refunded delta % exceeds refunded amounts 90.00', v_delta;
  end if;

  -- money outputs are rounded to 2 decimals
  select scale(v_delta) into v_scale;
  if v_scale > 2 or scale((v_totals->>'net')::numeric) > 2 or scale((v_totals->>'commission')::numeric) > 2 then
    raise exception 'TEST26f FAILED: totals not rounded to 2 dp: %', v_totals;
  end if;

  raise notice 'TEST26f PASSED: seller refund allocation by subtotal share: delta % (<= 90.00 refunded), totals rounded to 2 dp', v_delta;
end;
$$;

reset role;
-- cleanup of the fixture orders (superuser)
delete from public.order_items where order_id in (
  select o.id from public.orders o where o.order_no like 'T26F%');
delete from public.orders where order_no like 'T26F%';

-- ----------------------------------------------------------------------------
-- Restore settings touched by this file
-- ----------------------------------------------------------------------------
reset role;
update public.system_settings
   set orders_paused = false,
       orders_paused_message = null,
       pickup_enabled = true,
       shipping_enabled = true,
       daily_order_cap = null
 where id = 1;
delete from public.closed_dates where reason like 'TEST23%';
