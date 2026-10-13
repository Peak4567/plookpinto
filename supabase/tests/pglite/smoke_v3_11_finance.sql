-- ============================================================================
-- smoke_v3_11_finance.sql — V3 BE-9 (M11) tests 44–45
-- Design: supabase/DESIGN-V3.md §F.3, §C.10, A15, A16
--
-- Dates: all fixtures use PAST Bangkok dates in March 2025 (2025-03-03 = Monday)
-- so rows created by other smoke files (now()-stamped) never fall into the
-- ranges asserted here. Explicit timestamps with +07 offsets are used for every
-- Bangkok boundary (23:30 / 00:30 / 23:59:59 / 00:00); the UTC equivalent is
-- noted next to each one because a UTC-based implementation would fail there.
--
-- Roles: seed rows are inserted as the harness superuser; RPCs are called after
-- `set role authenticated` with request.jwt.claims for admin (user 1) or buyer (user 2).
-- Fixtures used: smoke.sql users 1 (admin) / 2 (buyer), product 10 (shop of seller1).
-- ============================================================================

reset role;

-- ----------------------------------------------------------------------------
-- Seed A: payments (TEST 44)
--   day 2025-03-04: O1 100.00 @23:30 BKK (UTC same day), O2 25.00 @00:30 BKK
--                   (UTC 2025-03-03 17:30), T1 wallet_topup 50.00 @23:59:59 BKK
--                   => total 175.00, count 3 (order 125.00/2, topup 50.00/1)
--   day 2025-03-05: O3 10.00 @00:00 BKK (= 2025-03-04 17:00 UTC), T2 topup 20.00 @12:00
--                   => total 30.00, count 2
--   excluded: pending payment P9 (paid_at NULL), wallet-paid order W1 (no payments row)
-- ----------------------------------------------------------------------------
insert into public.orders (order_no, user_id, subtotal, total_amount, status, payment_method, fulfillment_method)
values
  ('TEST44-O1', 2, 100, 100, 'paid', 'promptpay', 'shipping'),
  ('TEST44-O2', 2, 25, 25, 'paid', 'promptpay', 'shipping'),
  ('TEST44-O3', 2, 10, 10, 'paid', 'promptpay', 'shipping'),
  ('TEST44-O4', 2, 40, 40, 'awaiting_payment', 'promptpay', 'shipping'),
  ('TEST44-W1', 2, 999, 999, 'paid', 'wallet', 'shipping');

insert into public.payments (purpose, order_id, user_id, amount, method, status, qr_payload, expires_at, paid_at, confirmed_by)
select v.purpose, o.id, 2, v.amount, 'promptpay_qr', v.status, 'TEST44-QR', now() + interval '1 day', v.paid_at, v.confirmed_by
from (values
  ('TEST44-O1', 'order', 100.00::numeric, 'paid', timestamptz '2025-03-04 23:30:00+07', 'slip_api'),
  ('TEST44-O2', 'order', 25.00::numeric, 'paid', timestamptz '2025-03-04 00:30:00+07', 'admin'),
  ('TEST44-O3', 'order', 10.00::numeric, 'paid', timestamptz '2025-03-05 00:00:00+07', 'admin'),
  ('TEST44-O4', 'order', 40.00::numeric, 'pending', null::timestamptz, null::text)
) as v(order_no, purpose, amount, status, paid_at, confirmed_by)
join public.orders o on o.order_no = v.order_no;

insert into public.payments (purpose, order_id, user_id, amount, method, status, qr_payload, expires_at, paid_at, confirmed_by)
values
  ('wallet_topup', null, 2, 50.00, 'promptpay_qr', 'paid', 'TEST44-QR', now() + interval '1 day', timestamptz '2025-03-04 23:59:59+07', 'admin'),
  ('wallet_topup', null, 2, 20.00, 'promptpay_qr', 'paid', 'TEST44-QR', now() + interval '1 day', timestamptz '2025-03-05 12:00:00+07', 'admin');

-- slip reference on O1 (shown as slip_trans_ref)
insert into public.payment_slips (payment_id, user_id, storage_path, provider, trans_ref, result)
select p.id, 2, '2/slips/test44.jpg', 'slipok', 'TEST44-TRX-1', 'accepted'
from public.payments p
join public.orders o on o.id = p.order_id
where o.order_no = 'TEST44-O1';

update public.payments p
   set confirmed_slip_id = s.id
  from public.payment_slips s
 where s.trans_ref = 'TEST44-TRX-1'
   and s.payment_id = p.id;

-- ----------------------------------------------------------------------------
-- Seed B: KRI (TEST 45)
--   handover (range 2025-03-03..09): K1 60 s, K2 180 s  => avg 120, median 120
--     K3 has no arrived_at (excluded)
--   boundary: K4 picked 2025-03-20 23:30 BKK (60 s); K5 picked 2025-03-21 00:30 BKK
--     (arrived 2025-03-20 23:50 BKK, 2400 s) — UTC would put K5 on 2025-03-20
--   unclaimed (range 03-03..09): 20 handled (order, pickup_date) pairs on 2025-03-04,
--     19 picked_up + 1 unclaimed  => rate 0.05, meets_target false
--   QC (range 03-03..09): accepted 95+300 = 395, rejected 5 => reject_rate 0.0125
-- ----------------------------------------------------------------------------
insert into public.orders (order_no, user_id, subtotal, total_amount, status, fulfillment_method, pickup_date, pickup_code, arrived_at, picked_up_at)
values
  ('TEST45-K1', 2, 10, 10, 'picked_up', 'pickup', date '2025-03-04', '8001', timestamptz '2025-03-04 17:00:00+07', timestamptz '2025-03-04 17:01:00+07'),
  ('TEST45-K2', 2, 10, 10, 'picked_up', 'pickup', date '2025-03-04', '8002', timestamptz '2025-03-04 17:00:00+07', timestamptz '2025-03-04 17:03:00+07'),
  ('TEST45-K3', 2, 10, 10, 'picked_up', 'pickup', date '2025-03-04', '8003', null, timestamptz '2025-03-04 17:05:00+07'),
  ('TEST45-K4', 2, 10, 10, 'picked_up', 'pickup', date '2025-03-20', '8004', timestamptz '2025-03-20 23:29:00+07', timestamptz '2025-03-20 23:30:00+07'),
  ('TEST45-K5', 2, 10, 10, 'picked_up', 'pickup', date '2025-03-21', '8005', timestamptz '2025-03-20 23:50:00+07', timestamptz '2025-03-21 00:30:00+07');

insert into public.orders (order_no, user_id, subtotal, total_amount, status, fulfillment_method, pickup_date, pickup_code, unclaimed_at)
select 'TEST45-P' || lpad(g::text, 2, '0'),
       2, 10, 10,
       case when g = 20 then 'unclaimed' else 'picked_up' end,
       'pickup', date '2025-03-04', lpad((1000 + g)::text, 4, '0'),
       case when g = 20 then timestamptz '2025-03-04 17:30:00+07' end
from generate_series(1, 20) as g;

insert into public.pickup_events (order_id, event, pickup_date)
select o.id,
       case when o.status = 'unclaimed' then 'unclaimed' else 'picked_up' end,
       date '2025-03-04'
from public.orders o
where o.order_no like 'TEST45-P%';

insert into public.qc_records (product_id, shop_id, accepted_qty, rejected_qty, reason, photo_paths, recorded_by, recorded_at)
select 10, p.shop_id, 95, 5, 'bruised', array['2/qc/test45.jpg'], 1, timestamptz '2025-03-04 10:00:00+07'
from public.products p where p.id = 10;

insert into public.qc_records (product_id, shop_id, accepted_qty, rejected_qty, reason, photo_paths, recorded_by, recorded_at)
select 10, p.shop_id, 300, 0, null, '{}', 1, timestamptz '2025-03-04 11:00:00+07'
from public.products p where p.id = 10;

-- ----------------------------------------------------------------------------
-- TEST 44a: admin_get_daily_payments — Bangkok-day bucketing and totals
-- ----------------------------------------------------------------------------
reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"11111111-1111-1111-1111-111111111111","session_id":"aaaaaaaa-1111-1111-1111-111111111111"}', false);

do $$
declare
  j jsonb;
  v_ids text[];
begin
  j := public.admin_get_daily_payments(date '2025-03-04');
  if (j->>'system_total')::numeric <> 175.00 or (j->>'system_count')::int <> 3 then
    raise exception 'TEST44a FAILED: 2025-03-04 total % count % (expected 175.00 / 3): %',
      j->>'system_total', j->>'system_count', j;
  end if;
  if (j->'by_purpose'->'order'->>'total')::numeric <> 125.00 or (j->'by_purpose'->'order'->>'count')::int <> 2 then
    raise exception 'TEST44a FAILED: order purpose split wrong: %', j->'by_purpose';
  end if;
  if (j->'by_purpose'->'wallet_topup'->>'total')::numeric <> 50.00 or (j->'by_purpose'->'wallet_topup'->>'count')::int <> 1 then
    raise exception 'TEST44a FAILED: wallet_topup split wrong: %', j->'by_purpose';
  end if;
  if jsonb_array_length(j->'payments') <> 3 then
    raise exception 'TEST44a FAILED: payments list length % (expected 3)', jsonb_array_length(j->'payments');
  end if;
  if jsonb_typeof(j->'reconciliation') <> 'null' then
    raise exception 'TEST44a FAILED: reconciliation should be null before save: %', j->'reconciliation';
  end if;

  -- 23:30 BKK payment lands on 03-04; 00:00 BKK payment lands on 03-05 (UTC would say 03-04)
  j := public.admin_get_daily_payments(date '2025-03-05');
  if (j->>'system_total')::numeric <> 30.00 or (j->>'system_count')::int <> 2 then
    raise exception 'TEST44a FAILED: 2025-03-05 total % count % (expected 30.00 / 2)', j->>'system_total', j->>'system_count';
  end if;

  -- empty day: zeros, not null, no error
  j := public.admin_get_daily_payments(date '2025-03-03');
  if (j->>'system_total')::numeric <> 0 or (j->>'system_count')::int <> 0 or jsonb_array_length(j->'payments') <> 0 then
    raise exception 'TEST44a FAILED: empty day should be 0 / 0 / []: %', j;
  end if;

  raise notice 'TEST44a PASSED: admin_get_daily_payments buckets by Bangkok day (23:30 / 00:00 boundaries), wallet order excluded';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 44b: 00:30 BKK boundary and 23:59:59 BKK boundary (rows on the same UTC date)
-- ----------------------------------------------------------------------------
do $$
declare
  j jsonb;
begin
  -- O2 paid 2025-03-04 00:30 BKK = 2025-03-03 17:30 UTC: must be on 03-04, not 03-03
  j := public.admin_get_daily_payments(date '2025-03-04');
  if not exists (
    select 1 from jsonb_array_elements(j->'payments') e where e->>'order_no' = 'TEST44-O2'
  ) then
    raise exception 'TEST44b FAILED: 00:30 BKK payment missing from its Bangkok day: %', j->'payments';
  end if;

  j := public.admin_get_daily_payments(date '2025-03-03');
  if jsonb_array_length(j->'payments') <> 0 then
    raise exception 'TEST44b FAILED: 2025-03-03 (Bangkok) should have no payments, got %', j->'payments';
  end if;

  -- wallet top-up at 23:59:59 BKK stays on 03-04
  if not exists (
    select 1 from jsonb_array_elements(public.admin_get_daily_payments(date '2025-03-04')->'payments') e
    where e->>'purpose' = 'wallet_topup' and (e->>'amount')::numeric = 50.00
  ) then
    raise exception 'TEST44b FAILED: 23:59:59 BKK top-up not on 2025-03-04';
  end if;

  raise notice 'TEST44b PASSED: 00:30 BKK and 23:59:59 BKK payments bucketed to the correct Bangkok day';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 44c: slip reference and admin row shape
-- ----------------------------------------------------------------------------
do $$
declare
  j jsonb;
  v_ref text;
begin
  j := public.admin_get_daily_payments(date '2025-03-04');
  select e->>'slip_trans_ref' into v_ref
    from jsonb_array_elements(j->'payments') e
   where e->>'order_no' = 'TEST44-O1';
  if v_ref is distinct from 'TEST44-TRX-1' then
    raise exception 'TEST44c FAILED: slip_trans_ref = % (expected TEST44-TRX-1)', v_ref;
  end if;
  if not exists (
    select 1 from jsonb_array_elements(j->'payments') e
    where e->>'order_no' = 'TEST44-O1' and e->'user'->>'username' is not null
  ) then
    raise exception 'TEST44c FAILED: payment row lacks user.username';
  end if;
  raise notice 'TEST44c PASSED: payment rows carry order_no, user{id,username}, slip_trans_ref';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 44d: reconciliation save — diff, re-save updates the same row, validation
-- ----------------------------------------------------------------------------
do $$
declare
  j jsonb;
  v_id_first bigint;
begin
  j := public.admin_save_reconciliation(date '2025-03-04', 180.00, 'ทดสอบ: ยอดเกิน 5 บาท');
  if (j->>'system_total')::numeric <> 175.00 or (j->>'bank_total')::numeric <> 180.00
     or (j->>'diff')::numeric <> 5.00 or (j->>'matched')::boolean <> false or (j->>'system_count')::int <> 3 then
    raise exception 'TEST44d FAILED: first save returned %', j;
  end if;

  -- second save for the same date updates the same row (unique per recon_date)
  j := public.admin_save_reconciliation(date '2025-03-04', 175.00, null);
  if (j->>'diff')::numeric <> 0 or (j->>'matched')::boolean <> true then
    raise exception 'TEST44d FAILED: second save diff/matched wrong: %', j;
  end if;

  -- future date and negative bank total are rejected
  begin
    perform public.admin_save_reconciliation(((now() at time zone 'Asia/Bangkok')::date + 1), 10.00, null);
    raise exception 'TEST44d FAILED: future date accepted';
  exception when others then
    if sqlerrm <> 'DATE_INVALID' then
      raise exception 'TEST44d FAILED: future date raised % (expected DATE_INVALID)', sqlerrm;
    end if;
  end;

  begin
    perform public.admin_save_reconciliation(date '2025-03-04', -1, null);
    raise exception 'TEST44d FAILED: negative bank total accepted';
  exception when others then
    if sqlerrm <> 'VALIDATION_ERROR' then
      raise exception 'TEST44d FAILED: negative bank total raised % (expected VALIDATION_ERROR)', sqlerrm;
    end if;
  end;

  -- list shows the saved day with diff 0 (newest first)
  j := public.admin_list_reconciliations(date '2025-03-01', date '2025-03-10');
  if jsonb_array_length(j) <> 1 or (j->0->>'diff')::numeric <> 0 or j->0->>'recon_date' <> '2025-03-04' then
    raise exception 'TEST44d FAILED: admin_list_reconciliations returned %', j;
  end if;

  -- reversed range and range > 366 days are DATE_INVALID
  begin
    perform public.admin_list_reconciliations(date '2025-03-10', date '2025-03-01');
    raise exception 'TEST44d FAILED: reversed range accepted';
  exception when others then
    if sqlerrm <> 'DATE_INVALID' then
      raise exception 'TEST44d FAILED: reversed range raised % (expected DATE_INVALID)', sqlerrm;
    end if;
  end;

  raise notice 'TEST44d PASSED: reconciliation diff = bank - system, re-save updates same row, future/negative/reversed rejected';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 44e: daily payments now include the saved reconciliation; non-admin is FORBIDDEN
-- ----------------------------------------------------------------------------
do $$
declare
  j jsonb;
begin
  j := public.admin_get_daily_payments(date '2025-03-04');
  if (j->'reconciliation'->>'diff')::numeric <> 0 or (j->'reconciliation'->>'system_total') is null then
    raise exception 'TEST44e FAILED: reconciliation block missing after save: %', j->'reconciliation';
  end if;
  raise notice 'TEST44e PASSED: admin_get_daily_payments returns the saved reconciliation for the day';
end;
$$;

reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaaa-2222-2222-2222-222222222222"}', false);

do $$
declare
  v_forbidden boolean := false;
begin
  begin
    perform public.admin_get_daily_payments(date '2025-03-04');
  exception when others then
    if sqlerrm = 'FORBIDDEN' then v_forbidden := true; end if;
  end;
  if not v_forbidden then
    raise exception 'TEST44e FAILED: buyer could call admin_get_daily_payments';
  end if;

  v_forbidden := false;
  begin
    perform public.admin_save_reconciliation(date '2025-03-04', 1.00, null);
  exception when others then
    if sqlerrm = 'FORBIDDEN' then v_forbidden := true; end if;
  end;
  if not v_forbidden then
    raise exception 'TEST44e FAILED: buyer could call admin_save_reconciliation';
  end if;

  raise notice 'TEST44f PASSED: non-admin gets FORBIDDEN from daily payments and save reconciliation';
end;
$$;

-- TEST 44g: raw checks as superuser: unique per date, audit rows exist
reset role;

do $$
declare
  v_rows integer;
  v_saved integer;
  v_trigger integer;
begin
  select count(*) into v_rows from public.payment_reconciliations where recon_date = date '2025-03-04';
  if v_rows <> 1 then
    raise exception 'TEST44g FAILED: % reconciliation rows for 2025-03-04 (expected 1)', v_rows;
  end if;

  select count(*) into v_saved
    from public.audit_log
   where entity_type = 'payment_reconciliations' and action = 'reconciliation.saved';
  if v_saved < 2 then
    raise exception 'TEST44g FAILED: expected >= 2 reconciliation.saved audit rows, found %', v_saved;
  end if;

  select count(*) into v_trigger
    from public.audit_log
   where entity_type = 'payment_reconciliations' and action in ('payment_reconciliations.insert', 'payment_reconciliations.update');
  if v_trigger < 2 then
    raise exception 'TEST44g FAILED: expected trigger audit rows (insert + update), found %', v_trigger;
  end if;

  raise notice 'TEST44g PASSED: payment_reconciliations unique per date; audit rows written (RPC + trigger)';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 45a: admin_kri_dashboard — handover, unclaimed, QC totals (day grouping)
-- ----------------------------------------------------------------------------
reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"11111111-1111-1111-1111-111111111111","session_id":"aaaaaaaa-1111-1111-1111-111111111111"}', false);

do $$
declare
  j jsonb;
begin
  j := public.admin_kri_dashboard(date '2025-03-03', date '2025-03-09', 'day');

  -- handover: K1 60 s + K2 180 s; K3 (no arrived_at) excluded
  if (j->'handover'->>'samples')::int <> 2
     or (j->'handover'->>'avg_seconds')::numeric <> 120
     or (j->'handover'->>'median_seconds')::numeric <> 120
     or (j->'handover'->>'target_seconds')::int <> 120
     or (j->'handover'->>'meets_target')::boolean <> true then
    raise exception 'TEST45a FAILED: handover block wrong: %', j->'handover';
  end if;

  -- unclaimed: 1 of 20 handled => 0.05, must be < 0.05 => false
  if (j->'unclaimed'->>'unclaimed')::int <> 1
     or (j->'unclaimed'->>'handled')::int <> 20
     or (j->'unclaimed'->>'rate')::numeric <> 0.05
     or (j->'unclaimed'->>'target_rate')::numeric <> 0.05
     or (j->'unclaimed'->>'meets_target')::boolean <> false then
    raise exception 'TEST45a FAILED: unclaimed block wrong: %', j->'unclaimed';
  end if;

  -- QC totals: accepted 395, rejected 5 => 5 / 400 = 0.0125
  if (j->'qc'->>'accepted_qty')::bigint <> 395
     or (j->'qc'->>'rejected_qty')::bigint <> 5
     or (j->'qc'->>'reject_rate')::numeric <> 0.0125 then
    raise exception 'TEST45a FAILED: qc totals wrong: %', j->'qc';
  end if;
  if jsonb_array_length(j->'qc'->'by_shop') <> 1
     or (j->'qc'->'by_shop'->0->>'records')::int <> 2
     or (j->'qc'->'by_shop'->0->>'reject_rate')::numeric <> 0.0125 then
    raise exception 'TEST45a FAILED: qc by_shop wrong: %', j->'qc'->'by_shop';
  end if;

  if j->'range'->>'group' <> 'day' or jsonb_array_length(j->'series') <> 7 then
    raise exception 'TEST45a FAILED: day series should have 7 entries: %', j->'range';
  end if;

  -- series entry for 2025-03-04 carries the day's values
  if not exists (
    select 1 from jsonb_array_elements(j->'series') e
    where e->>'period' = '2025-03-04'
      and (e->>'handover_samples')::int = 2
      and (e->>'handled')::int = 20
      and (e->>'unclaimed')::int = 1
      and (e->>'qc_rejected')::int = 5
      and (e->>'qc_accepted')::int = 395
  ) then
    raise exception 'TEST45a FAILED: series entry for 2025-03-04 wrong: %', j->'series';
  end if;

  -- the JSON keys required by C.10 exist
  if not (j ? 'range' and j ? 'handover' and j ? 'unclaimed' and j ? 'qc' and j ? 'series') then
    raise exception 'TEST45a FAILED: top-level keys missing: %', j;
  end if;

  raise notice 'TEST45a PASSED: KRI handover avg/median 120 s, unclaimed 0.05 (not met), QC reject 0.0125, JSON keys per C.10';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 45b: week grouping returns Monday dates
-- ----------------------------------------------------------------------------
do $$
declare
  j jsonb;
begin
  j := public.admin_kri_dashboard(date '2025-03-03', date '2025-03-09', 'week');
  if j->'range'->>'group' <> 'week' or jsonb_array_length(j->'series') <> 1 then
    raise exception 'TEST45b FAILED: week series should have 1 entry: %', j->'range';
  end if;
  if j->'series'->0->>'period' <> '2025-03-03' then
    raise exception 'TEST45b FAILED: week period % (expected Monday 2025-03-03)', j->'series'->0->>'period';
  end if;
  if (j->'series'->0->>'handled')::int <> 20 or (j->'series'->0->>'handover_samples')::int <> 2 then
    raise exception 'TEST45b FAILED: week bucket values wrong: %', j->'series'->0;
  end if;

  -- a Sunday-only range in a Monday-start week still reports that week's Monday
  j := public.admin_kri_dashboard(date '2025-03-09', date '2025-03-09', 'week');
  if j->'series'->0->>'period' <> '2025-03-03' then
    raise exception 'TEST45b FAILED: Sunday 2025-03-09 should bucket to Monday 2025-03-03, got %', j->'series'->0->>'period';
  end if;

  raise notice 'TEST45b PASSED: week grouping keys are Monday dates (Sunday maps to the preceding Monday)';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 45c: handover uses Bangkok date of picked_up_at (23:30 / 00:30 boundary)
-- ----------------------------------------------------------------------------
do $$
declare
  j jsonb;
begin
  -- 2025-03-20 BKK: only K4 (picked 23:30 BKK, 60 s); K5 was picked 00:30 on 03-21
  j := public.admin_kri_dashboard(date '2025-03-20', date '2025-03-20', 'day');
  if (j->'handover'->>'samples')::int <> 1 or (j->'handover'->>'avg_seconds')::numeric <> 60 then
    raise exception 'TEST45c FAILED: 2025-03-20 BKK handover should be 1 sample / 60 s: %', j->'handover';
  end if;

  -- 2025-03-21 BKK: only K5 (picked 00:30 BKK, 2400 s) — UTC would count it on 03-20
  j := public.admin_kri_dashboard(date '2025-03-21', date '2025-03-21', 'day');
  if (j->'handover'->>'samples')::int <> 1 or (j->'handover'->>'avg_seconds')::numeric <> 2400
     or (j->'handover'->>'meets_target')::boolean <> false then
    raise exception 'TEST45c FAILED: 2025-03-21 BKK handover should be 1 sample / 2400 s: %', j->'handover';
  end if;

  raise notice 'TEST45c PASSED: handover bucketed by Bangkok date of picked_up_at (23:30 and 00:30 boundaries)';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 45d: empty range -> nulls, no division error
-- ----------------------------------------------------------------------------
do $$
declare
  j jsonb;
begin
  j := public.admin_kri_dashboard(date '2025-01-01', date '2025-01-02', 'day');
  if jsonb_typeof(j->'handover'->'avg_seconds') <> 'null'
     or jsonb_typeof(j->'handover'->'median_seconds') <> 'null'
     or jsonb_typeof(j->'handover'->'meets_target') <> 'null'
     or (j->'handover'->>'samples')::int <> 0 then
    raise exception 'TEST45d FAILED: empty handover should be null / 0: %', j->'handover';
  end if;
  if jsonb_typeof(j->'unclaimed'->'rate') <> 'null' or jsonb_typeof(j->'unclaimed'->'meets_target') <> 'null'
     or (j->'unclaimed'->>'handled')::int <> 0 then
    raise exception 'TEST45d FAILED: empty unclaimed should be null rate: %', j->'unclaimed';
  end if;
  if jsonb_typeof(j->'qc'->'reject_rate') <> 'null' or jsonb_array_length(j->'qc'->'by_shop') <> 0 then
    raise exception 'TEST45d FAILED: empty qc should be null rate and []: %', j->'qc';
  end if;
  if jsonb_array_length(j->'series') <> 2
     or jsonb_typeof(j->'series'->0->'handover_avg_seconds') <> 'null'
     or jsonb_typeof(j->'series'->0->'unclaimed_rate') <> 'null'
     or jsonb_typeof(j->'series'->0->'qc_reject_rate') <> 'null' then
    raise exception 'TEST45d FAILED: empty series should have null rates: %', j->'series';
  end if;

  raise notice 'TEST45d PASSED: empty range returns nulls and no division error';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 45e: range and group validation; 366-day span allowed, 367 rejected
-- ----------------------------------------------------------------------------
do $$
declare
  v_err text;
begin
  begin
    perform public.admin_kri_dashboard(date '2025-01-01', date '2026-01-03', 'day');
    raise exception 'TEST45e FAILED: 367-day range accepted';
  exception when others then
    if sqlerrm <> 'DATE_INVALID' then
      raise exception 'TEST45e FAILED: 367-day range raised % (expected DATE_INVALID)', sqlerrm;
    end if;
  end;

  -- exactly 366 days is allowed
  perform public.admin_kri_dashboard(date '2025-01-01', date '2026-01-02', 'week');

  begin
    perform public.admin_kri_dashboard(date '2025-03-09', date '2025-03-03', 'day');
    raise exception 'TEST45e FAILED: reversed range accepted';
  exception when others then
    if sqlerrm <> 'DATE_INVALID' then
      raise exception 'TEST45e FAILED: reversed range raised % (expected DATE_INVALID)', sqlerrm;
    end if;
  end;

  begin
    perform public.admin_kri_dashboard(date '2025-03-03', date '2025-03-09', 'month');
    raise exception 'TEST45e FAILED: group month accepted';
  exception when others then
    v_err := sqlerrm;
    if v_err <> 'VALIDATION_ERROR' then
      raise exception 'TEST45e FAILED: group month raised % (expected VALIDATION_ERROR)', v_err;
    end if;
  end;

  raise notice 'TEST45e PASSED: KRI range > 366 days and reversed range -> DATE_INVALID; invalid group rejected';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 45f: buyer cannot read KRI
-- ----------------------------------------------------------------------------
reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaaa-2222-2222-2222-222222222222"}', false);

do $$
declare
  v_forbidden boolean := false;
begin
  begin
    perform public.admin_kri_dashboard(date '2025-03-03', date '2025-03-09', 'day');
  exception when others then
    if sqlerrm = 'FORBIDDEN' then v_forbidden := true; end if;
  end;
  if not v_forbidden then
    raise exception 'TEST45f FAILED: buyer could call admin_kri_dashboard';
  end if;
  raise notice 'TEST45f PASSED: non-admin gets FORBIDDEN from admin_kri_dashboard';
end;
$$;

-- ----------------------------------------------------------------------------
-- Cleanup of rows created by this file (so later smoke files see a clean state)
-- ----------------------------------------------------------------------------
reset role;

delete from public.qc_records where recorded_at = timestamptz '2025-03-04 10:00:00+07'
   or recorded_at = timestamptz '2025-03-04 11:00:00+07';
delete from public.pickup_events where pickup_date = date '2025-03-04'
   and order_id in (select id from public.orders where order_no like 'TEST45-%');
delete from public.payment_reconciliations where recon_date = date '2025-03-04';
update public.payments set confirmed_slip_id = null
 where confirmed_slip_id in (select id from public.payment_slips where trans_ref = 'TEST44-TRX-1');
delete from public.payment_slips where trans_ref = 'TEST44-TRX-1';
delete from public.payments where order_id in (select id from public.orders where order_no like 'TEST44-%')
   or (purpose = 'wallet_topup' and qr_payload = 'TEST44-QR');
delete from public.orders where order_no like 'TEST44-%' or order_no like 'TEST45-%';
