-- ============================================================================
-- smoke_v3_09_staff_ops.sql — V3 BE-7 (M9) tests 30–37
-- Design: supabase/DESIGN-V3.md §F.3 (tests 30–37), §C.8
-- Assumes smoke_v3_00_fixtures.sql ran first (staff1 = user 4, session
-- aaaaaaaa-4444-…). Buyer (user 2) and seller (user 3) sessions are ensured
-- here too (idempotent) so this file does not depend on smoke.sql reaching
-- its end. Each test inserts its own fixtures right before it runs, so the
-- time-of-day dependent cron steps of earlier tests cannot change them.
-- "Today" = app.bkk_today(); fixed far dates (2030-xx) are used for counts.
-- ============================================================================

reset role;

-- ----------------------------------------------------------------------------
-- Setup: sessions for user 2 / 3 (idempotent), settings, buyers, products
-- ----------------------------------------------------------------------------
do $$
declare
  v_auth_2 uuid := '22222222-2222-2222-2222-222222222222';
  v_auth_3 uuid := '33333333-3333-3333-3333-333333333333';
  v_sess_2 uuid := 'aaaaaaaa-2222-2222-2222-222222222222';
  v_sess_3 uuid := 'aaaaaaaa-3333-3333-3333-333333333333';
begin
  insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data) values
    (v_auth_2, 'peak4567@example.com', now(), jsonb_build_object('legacy_user_id', 2)),
    (v_auth_3, 'seller1@example.com', now(), jsonb_build_object('legacy_user_id', 3))
  on conflict (id) do nothing;

  update public.users set auth_user_id = v_auth_2 where id = 2 and auth_user_id is null;
  update public.users set auth_user_id = v_auth_3 where id = 3 and auth_user_id is null;

  insert into auth.sessions (id, user_id) values (v_sess_2, v_auth_2), (v_sess_3, v_auth_3)
  on conflict (id) do nothing;

  insert into private.auth_sessions_2fa (session_id, auth_user_id, method) values
    (v_sess_2, v_auth_2, 'login_otp'), (v_sess_3, v_auth_3, 'login_otp')
  on conflict (session_id) do nothing;
end;
$$;

update public.system_settings
   set pickup_enabled = true,
       shipping_enabled = true,
       daily_order_cap = null,
       weekends_closed = true,
       order_cutoff_time = time '20:00',
       pickup_start_time = time '15:30',
       pickup_deadline_time = time '17:30',
       pickup_reminder_minutes = 15,
       pickup_max_advance_days = 14,
       orders_paused = false
 where id = 1;

insert into public.users (id, username, password_hash, level, first_name, last_name, email, phone, address, wallet_balance)
values
  (9001, 'buyer9001', '$2b$10$abcdefghijklmnopqrstuv', 'user', 'สมชาย', 'ทดสอบรับของ', 'buyer9001@example.com', '0812345678', '99/9 ที่อยู่ลับ', 0.00),
  (9002, 'buyer9002', '$2b$10$abcdefghijklmnopqrstuv', 'user', 'Ploy', 'Tester', 'buyer9002@example.com', '0899999999', '1/1 ที่อยู่ลับ', 0.00)
on conflict (id) do nothing;

select set_config('plk.stock_reason', 'initial', true);
insert into public.products (id, name, price, stock, status, added_by, shop_id)
values
  (9001, 'ผักทดสอบ T9', 10, 100, 'อนุมัติ', 'seller1', 3),
  (9002, 'ผลไม้ทดสอบ T9', 20, 100, 'อนุมัติ', 'seller1', 3)
on conflict (id) do nothing;

select set_config('plk.t9_today', app.bkk_today()::text, false);
select set_config('plk.t9_deadline', (select pickup_deadline_time::text from public.system_settings where id = 1), false);
select set_config('plk.t9_start', (select pickup_start_time::text from public.system_settings where id = 1), false);

-- ----------------------------------------------------------------------------
-- TEST 30: gating — buyer and seller get FORBIDDEN from every staff_*;
--          staff OK; staff cannot read orders directly or call admin_*
-- ----------------------------------------------------------------------------
do $$
declare
  v_order_row integer;
begin
  -- a shared order for the gating checks (inserted as superuser before role switch)
  insert into public.orders (order_no, user_id, subtotal, total_amount, status, fulfillment_method, pickup_date, pickup_code)
  values ('T9-GATE', 9001, 10, 10, 'paid', 'pickup', app.bkk_today(), '0930')
  returning id into v_order_row;
  perform set_config('plk.t9_gate', v_order_row::text, false);
end;
$$;

-- buyer (user 2)
reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaaa-2222-2222-2222-222222222222"}', false);

do $$
declare
  v_id text := current_setting('plk.t9_gate');
  v_stmt text;
  v_list text[];
begin
  v_list := array[
    'select public.staff_list_pickup_orders()',
    'select public.staff_pack_list()',
    'select public.staff_mark_ready(array[' || v_id || ']::integer[])',
    'select public.staff_handover_order(' || v_id || ', ''0930'')',
    'select public.staff_mark_unclaimed(array[' || v_id || ']::integer[])',
    'select public.staff_postpone_order(' || v_id || ', null)'
  ];
  foreach v_stmt in array v_list loop
    begin
      execute v_stmt;
      raise exception 'NO_ERROR';
    exception when others then
      if sqlerrm <> 'FORBIDDEN' then
        raise exception 'TEST30 FAILED (buyer): % raised % (expected FORBIDDEN)', v_stmt, sqlerrm;
      end if;
    end;
  end loop;
end;
$$;

-- seller (user 3)
reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"33333333-3333-3333-3333-333333333333","session_id":"aaaaaaaa-3333-3333-3333-333333333333"}', false);

do $$
declare
  v_id text := current_setting('plk.t9_gate');
  v_stmt text;
  v_list text[];
begin
  v_list := array[
    'select public.staff_list_pickup_orders()',
    'select public.staff_pack_list()',
    'select public.staff_mark_ready(array[' || v_id || ']::integer[])',
    'select public.staff_handover_order(' || v_id || ', ''0930'')',
    'select public.staff_mark_unclaimed(array[' || v_id || ']::integer[])',
    'select public.staff_postpone_order(' || v_id || ', null)'
  ];
  foreach v_stmt in array v_list loop
    begin
      execute v_stmt;
      raise exception 'NO_ERROR';
    exception when others then
      if sqlerrm <> 'FORBIDDEN' then
        raise exception 'TEST30 FAILED (seller): % raised % (expected FORBIDDEN)', v_stmt, sqlerrm;
      end if;
    end;
  end loop;
end;
$$;

-- staff (user 4): allowed; not admin; no direct table read of orders
reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"44444444-4444-4444-4444-444444444444","session_id":"aaaaaaaa-4444-4444-4444-444444444444"}', false);

do $$
declare
  v_id integer := current_setting('plk.t9_gate')::integer;
  v_n bigint;
begin
  perform public.staff_list_pickup_orders(date '2030-01-01');
  perform public.staff_pack_list(date '2030-01-01');

  begin
    perform public.admin_set_pickup_date(v_id, app.bkk_today() + 1, 'TEST30 staff try');
    raise exception 'NO_ERROR';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then
      raise exception 'TEST30 FAILED: staff calling admin_set_pickup_date raised % (expected FORBIDDEN)', sqlerrm;
    end if;
  end;

  -- staff is also a normal user: orders_select_own shows only the staff user's OWN orders
  -- (user_id = 4); no order of anyone else (e.g. the buyer fixtures of this file) is visible
  begin
    select count(*) into v_n from public.orders where user_id <> 4;
    if v_n <> 0 then
      raise exception 'TEST30 FAILED: staff can read % orders of other users directly', v_n;
    end if;
  exception when insufficient_privilege then
    null;  -- permission denied is also acceptable
  end;

  raise notice 'TEST30 PASSED: buyer/seller get FORBIDDEN from all staff_*; staff allowed; staff is not admin and reads no orders directly';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 31: staff_list_pickup_orders — counts, search, yesterday's unclaimed
--          on today, no phone/address in the JSON
-- ----------------------------------------------------------------------------
reset role;
do $$
declare
  v_l1 integer; v_l2 integer; v_l3 integer;
begin
  -- date 2030-02-04 is used only by this test
  insert into public.orders (order_no, user_id, subtotal, total_amount, status, fulfillment_method, pickup_date, pickup_code, arrived_at, picked_up_at)
  values ('T9-L1', 9001, 20, 20, 'paid', 'pickup', date '2030-02-04', '2101', null, null)
  returning id into v_l1;
  insert into public.orders (order_no, user_id, subtotal, total_amount, status, fulfillment_method, pickup_date, pickup_code, arrived_at, picked_up_at)
  values ('T9-L2', 9002, 20, 20, 'ready_for_pickup', 'pickup', date '2030-02-04', '2102', now(), null)
  returning id into v_l2;
  insert into public.orders (order_no, user_id, subtotal, total_amount, status, fulfillment_method, pickup_date, pickup_code, arrived_at, picked_up_at)
  values ('T9-L3', 9001, 20, 20, 'picked_up', 'pickup', date '2030-02-04', '2103', null, now())
  returning id into v_l3;
  -- shipping order: must never appear in pickup lists
  insert into public.orders (order_no, user_id, subtotal, total_amount, status, fulfillment_method)
  values ('T9-LSHIP', 9001, 20, 20, 'paid', 'shipping');
  -- unclaimed from yesterday: must appear when the list is for today
  insert into public.orders (order_no, user_id, subtotal, total_amount, status, fulfillment_method, pickup_date, pickup_code, unclaimed_at)
  values ('T9-LUC', 9002, 20, 20, 'unclaimed', 'pickup', app.bkk_today() - 1, '3101', now());

  insert into public.order_items (order_id, product_id, product_name, price, qty, subtotal, shop_id)
  values (v_l1, 9001, 'ผักทดสอบ T9', 10, 2, 20, 3),
         (v_l2, 9002, 'ผลไม้ทดสอบ T9', 20, 1, 20, 3),
         (v_l3, 9001, 'ผักทดสอบ T9', 10, 1, 10, 3);

  perform set_config('plk.t9_l1', v_l1::text, false);
  perform set_config('plk.t9_l2', v_l2::text, false);
end;
$$;

set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"44444444-4444-4444-4444-444444444444","session_id":"aaaaaaaa-4444-4444-4444-444444444444"}', false);

do $$
declare
  v jsonb;
  v_text text;
  v_n integer;
begin
  v := public.staff_list_pickup_orders(date '2030-02-04');
  if (v->'counts'->>'total')::integer <> 3
     or (v->'counts'->>'paid')::integer <> 1
     or (v->'counts'->>'ready_for_pickup')::integer <> 1
     or (v->'counts'->>'picked_up')::integer <> 1
     or (v->'counts'->>'unclaimed')::integer <> 0
     or (v->'counts'->>'arrived')::integer <> 1 then
    raise exception 'TEST31 FAILED: counts wrong: %', v->'counts';
  end if;
  if jsonb_array_length(v->'orders') <> 3 then
    raise exception 'TEST31 FAILED: expected 3 rows for 2030-02-04, got %', jsonb_array_length(v->'orders');
  end if;
  -- ordering: arrived-and-not-picked-up first
  if v->'orders'->0->>'order_no' <> 'T9-L2' then
    raise exception 'TEST31 FAILED: arrived order should be first, got %', v->'orders'->0->>'order_no';
  end if;
  -- item_count and items shape for T9-L1
  if not exists (select 1 from jsonb_array_elements(v->'orders') o
                 where o->>'order_no' = 'T9-L1' and (o->>'item_count')::integer = 2
                   and o->'items'->0->>'product_name' = 'ผักทดสอบ T9'
                   and o->'items'->0->>'shop_name' is not null) then
    raise exception 'TEST31 FAILED: item_count/items wrong for T9-L1';
  end if;
  -- buyer_name = first + last
  if not exists (select 1 from jsonb_array_elements(v->'orders') o
                 where o->>'order_no' = 'T9-L2' and o->>'buyer_name' = 'Ploy Tester') then
    raise exception 'TEST31 FAILED: buyer_name should be "Ploy Tester" for T9-L2';
  end if;

  -- search by exact pickup code
  v := public.staff_list_pickup_orders(date '2030-02-04', null, '2102');
  if jsonb_array_length(v->'orders') <> 1 or v->'orders'->0->>'order_no' <> 'T9-L2' then
    raise exception 'TEST31 FAILED: search by code 2102 wrong: %', v->'orders';
  end if;
  -- search by name fragment (case-insensitive)
  v := public.staff_list_pickup_orders(date '2030-02-04', null, 'ploy');
  if jsonb_array_length(v->'orders') <> 1 or v->'orders'->0->>'order_no' <> 'T9-L2' then
    raise exception 'TEST31 FAILED: search by name "ploy" wrong';
  end if;
  -- search by order number (case-insensitive)
  v := public.staff_list_pickup_orders(date '2030-02-04', null, 't9-l1');
  if jsonb_array_length(v->'orders') <> 1 or v->'orders'->0->>'order_no' <> 'T9-L1' then
    raise exception 'TEST31 FAILED: search by order_no wrong';
  end if;
  -- status filter
  v := public.staff_list_pickup_orders(date '2030-02-04', 'paid', null);
  if jsonb_array_length(v->'orders') <> 1 or v->'orders'->0->>'order_no' <> 'T9-L1' then
    raise exception 'TEST31 FAILED: status filter paid wrong';
  end if;
  -- counts ignore the status filter
  if (v->'counts'->>'total')::integer <> 3 then
    raise exception 'TEST31 FAILED: counts must ignore status filter';
  end if;

  -- invalid status / search too long
  begin
    perform public.staff_list_pickup_orders(date '2030-02-04', 'shipped', null);
    raise exception 'NO_ERROR';
  exception when others then
    if sqlerrm <> 'VALIDATION_ERROR' then
      raise exception 'TEST31 FAILED: invalid status raised % (expected VALIDATION_ERROR)', sqlerrm;
    end if;
  end;

  -- yesterday's unclaimed appears in today's list
  v := public.staff_list_pickup_orders(app.bkk_today());
  if not exists (select 1 from jsonb_array_elements(v->'orders') o where o->>'order_no' = 'T9-LUC') then
    raise exception 'TEST31 FAILED: yesterday unclaimed order missing from today list';
  end if;
  if exists (select 1 from jsonb_array_elements(v->'orders') o where o->>'order_no' = 'T9-LSHIP') then
    raise exception 'TEST31 FAILED: shipping order leaked into pickup list';
  end if;

  -- privacy: no phone / address / email anywhere in staff output
  v := public.staff_list_pickup_orders(date '2030-02-04');
  v_text := v::text;
  v_n := 0;
  if position('0812345678' in v_text) > 0 or position('0899999999' in v_text) > 0 then v_n := v_n + 1; end if;
  if position('ที่อยู่ลับ' in v_text) > 0 then v_n := v_n + 1; end if;
  if position('phone' in v_text) > 0 or position('address' in v_text) > 0 or position('email' in v_text) > 0 then v_n := v_n + 1; end if;
  if v_n > 0 then
    raise exception 'TEST31 FAILED: staff output leaks buyer phone/address/email';
  end if;

  -- C2: pickup_code is not returned to staff in any row (search by code still works, checked above)
  if exists (select 1 from jsonb_array_elements(v->'orders') o where o ? 'pickup_code')
     or v_text like '%"pickup_code"%' then
    raise exception 'TEST31 FAILED: staff_list_pickup_orders returned a pickup_code key';
  end if;

  raise notice 'TEST31 PASSED: staff_list counts, ordering, search (code/name/order_no), status filter, yesterday unclaimed, no phone/address, no pickup_code key';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 32: staff_mark_ready — today's paid pickup ready (+order_ready outbox);
--          future date NOT_TODAY; shipping WRONG_FULFILLMENT; repeat NOT_PAID;
--          bulk never aborts on a bad id
-- ----------------------------------------------------------------------------
reset role;
do $$
declare
  v_t date := app.bkk_today();
  v_r1 integer; v_r2 integer; v_r3 integer;
begin
  insert into public.orders (order_no, user_id, subtotal, total_amount, status, fulfillment_method, pickup_date, pickup_code)
  values ('T9-R1', 9001, 10, 10, 'paid', 'pickup', v_t, '4101') returning id into v_r1;
  insert into public.orders (order_no, user_id, subtotal, total_amount, status, fulfillment_method, pickup_date, pickup_code)
  values ('T9-R2', 9001, 10, 10, 'paid', 'pickup', v_t + 3, '4102') returning id into v_r2;
  insert into public.orders (order_no, user_id, subtotal, total_amount, status, fulfillment_method)
  values ('T9-R3', 9001, 10, 10, 'paid', 'shipping') returning id into v_r3;
  insert into public.order_items (order_id, product_id, product_name, price, qty, subtotal, shop_id)
  values (v_r1, 9001, 'ผักทดสอบ T9', 10, 1, 10, 3);
  perform set_config('plk.t9_r1', v_r1::text, false);
  perform set_config('plk.t9_r2', v_r2::text, false);
  perform set_config('plk.t9_r3', v_r3::text, false);
end;
$$;

set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"44444444-4444-4444-4444-444444444444","session_id":"aaaaaaaa-4444-4444-4444-444444444444"}', false);

do $$
declare
  v jsonb;
  v_r1 integer := current_setting('plk.t9_r1')::integer;
  v_r2 integer := current_setting('plk.t9_r2')::integer;
  v_r3 integer := current_setting('plk.t9_r3')::integer;
begin
  v := public.staff_mark_ready(array[v_r1, v_r2, v_r3]);
  if v->'updated' <> jsonb_build_array(v_r1) then
    raise exception 'TEST32 FAILED: updated should be [R1], got %', v->'updated';
  end if;
  if not exists (select 1 from jsonb_array_elements(v->'skipped') s where (s->>'order_id')::integer = v_r2 and s->>'reason' = 'NOT_TODAY') then
    raise exception 'TEST32 FAILED: future-dated order should be skipped NOT_TODAY: %', v->'skipped';
  end if;
  if not exists (select 1 from jsonb_array_elements(v->'skipped') s where (s->>'order_id')::integer = v_r3 and s->>'reason' = 'WRONG_FULFILLMENT') then
    raise exception 'TEST32 FAILED: shipping order should be WRONG_FULFILLMENT: %', v->'skipped';
  end if;

  -- repeat -> NOT_PAID
  v := public.staff_mark_ready(array[v_r1]);
  if jsonb_array_length(v->'updated') <> 0 or v->'skipped'->0->>'reason' <> 'NOT_PAID' then
    raise exception 'TEST32 FAILED: repeat mark_ready should be NOT_PAID: %', v;
  end if;

  -- unknown id and null element: reported per id, no exception
  v := public.staff_mark_ready(array[999999999, null]::integer[]);
  if jsonb_array_length(v->'skipped') <> 2
     or v->'skipped'->0->>'reason' <> 'NOT_FOUND'
     or v->'skipped'->1->>'reason' <> 'NOT_FOUND' then
    raise exception 'TEST32 FAILED: unknown/null ids should be NOT_FOUND per id: %', v;
  end if;

  -- empty input is an input error (whole call)
  begin
    perform public.staff_mark_ready(array[]::integer[]);
    raise exception 'NO_ERROR';
  exception when others then
    if sqlerrm <> 'VALIDATION_ERROR' then
      raise exception 'TEST32 FAILED: empty array raised % (expected VALIDATION_ERROR)', sqlerrm;
    end if;
  end;
end;
$$;

reset role;
do $$
declare
  v_r1 integer := current_setting('plk.t9_r1')::integer;
  v_status text;
  v_ready timestamptz;
  v_outbox integer;
begin
  select status, ready_at into v_status, v_ready from public.orders where id = v_r1;
  if v_status <> 'ready_for_pickup' or v_ready is null then
    raise exception 'TEST32 FAILED: R1 status=% ready_at=%', v_status, v_ready;
  end if;
  select count(*) into v_outbox from public.notification_outbox
   where dedupe_key = 'ready:' || v_r1::text || ':' || to_char(app.bkk_today(), 'YYYY-MM-DD')
     and kind = 'order_ready';
  if v_outbox <> 1 then
    raise exception 'TEST32 FAILED: expected 1 order_ready outbox row, got %', v_outbox;
  end if;
  raise notice 'TEST32 PASSED: mark_ready moves today paid pickup to ready (+order_ready), future/shipping/repeat/unknown reported per id';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 33: staff_handover_order — wrong code CODE_MISMATCH (nothing changes),
--          correct code picked_up (+handover_seconds), paid today OK,
--          paid future INVALID_STATE, second call INVALID_STATE, unclaimed
--          handover reports was_unclaimed
-- ----------------------------------------------------------------------------
reset role;
do $$
declare
  v_t date := app.bkk_today();
  v_h1 integer; v_h2 integer; v_h3 integer; v_h4 integer;
begin
  insert into public.orders (order_no, user_id, subtotal, total_amount, status, fulfillment_method, pickup_date, pickup_code, arrived_at)
  values ('T9-H1', 9001, 10, 10, 'ready_for_pickup', 'pickup', v_t, '5101', now() - interval '90 seconds') returning id into v_h1;
  insert into public.orders (order_no, user_id, subtotal, total_amount, status, fulfillment_method, pickup_date, pickup_code)
  values ('T9-H2', 9002, 10, 10, 'paid', 'pickup', v_t, '5102') returning id into v_h2;
  insert into public.orders (order_no, user_id, subtotal, total_amount, status, fulfillment_method, pickup_date, pickup_code)
  values ('T9-H3', 9002, 10, 10, 'paid', 'pickup', v_t + 2, '5103') returning id into v_h3;
  insert into public.orders (order_no, user_id, subtotal, total_amount, status, fulfillment_method, pickup_date, pickup_code, unclaimed_at)
  values ('T9-H4', 9001, 10, 10, 'unclaimed', 'pickup', v_t - 1, '5104', now()) returning id into v_h4;
  perform set_config('plk.t9_h1', v_h1::text, false);
  perform set_config('plk.t9_h2', v_h2::text, false);
  perform set_config('plk.t9_h3', v_h3::text, false);
  perform set_config('plk.t9_h4', v_h4::text, false);
end;
$$;

set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"44444444-4444-4444-4444-444444444444","session_id":"aaaaaaaa-4444-4444-4444-444444444444"}', false);

do $$
declare
  v jsonb;
  v_h1 integer := current_setting('plk.t9_h1')::integer;
  v_h2 integer := current_setting('plk.t9_h2')::integer;
  v_h3 integer := current_setting('plk.t9_h3')::integer;
  v_h4 integer := current_setting('plk.t9_h4')::integer;
  v_sec integer;
begin
  -- wrong code: no exception, ok:false + CODE_MISMATCH + attempts_left 4 (first failure)
  v := public.staff_handover_order(v_h1, '0000');
  if (v->>'ok')::boolean is distinct from false
     or v->>'error' <> 'CODE_MISMATCH'
     or (v->>'attempts_left')::integer <> 4 then
    raise exception 'TEST33 FAILED: wrong code returned % (expected ok:false CODE_MISMATCH attempts_left 4)', v;
  end if;

  -- malformed code
  begin
    perform public.staff_handover_order(v_h1, '12a4');
    raise exception 'NO_ERROR';
  exception when others then
    if sqlerrm <> 'VALIDATION_ERROR' then
      raise exception 'TEST33 FAILED: malformed code raised % (expected VALIDATION_ERROR)', sqlerrm;
    end if;
  end;

  -- correct code, arrived 90 s earlier
  v := public.staff_handover_order(v_h1, '5101');
  if (v->>'ok')::boolean is distinct from true then
    raise exception 'TEST33 FAILED: successful handover must return ok:true, got %', v;
  end if;
  if (v->>'was_unclaimed')::boolean is distinct from false then
    raise exception 'TEST33 FAILED: H1 was_unclaimed should be false';
  end if;
  v_sec := (v->>'handover_seconds')::integer;
  if v_sec is null or v_sec < 80 or v_sec > 100 then
    raise exception 'TEST33 FAILED: handover_seconds should be about 90, got %', v->>'handover_seconds';
  end if;

  -- paid, today, not arrived -> OK, handover_seconds null
  v := public.staff_handover_order(v_h2, '5102');
  if v->'handover_seconds' <> 'null'::jsonb then
    raise exception 'TEST33 FAILED: handover_seconds should be null without arrival, got %', v->'handover_seconds';
  end if;

  -- paid with a future date -> INVALID_STATE
  begin
    perform public.staff_handover_order(v_h3, '5103');
    raise exception 'NO_ERROR';
  exception when others then
    if sqlerrm <> 'INVALID_STATE' then
      raise exception 'TEST33 FAILED: future paid handover raised % (expected INVALID_STATE)', sqlerrm;
    end if;
  end;

  -- second handover of H1 -> INVALID_STATE
  begin
    perform public.staff_handover_order(v_h1, '5101');
    raise exception 'NO_ERROR';
  exception when others then
    if sqlerrm <> 'INVALID_STATE' then
      raise exception 'TEST33 FAILED: repeat handover raised % (expected INVALID_STATE)', sqlerrm;
    end if;
  end;

  -- unclaimed -> picked_up with was_unclaimed = true
  v := public.staff_handover_order(v_h4, '5104');
  if (v->>'was_unclaimed')::boolean is distinct from true then
    raise exception 'TEST33 FAILED: H4 was_unclaimed should be true';
  end if;
end;
$$;

reset role;
do $$
declare
  v_h1 integer := current_setting('plk.t9_h1')::integer;
  v_status text;
  v_by integer;
  v_events integer;
begin
  select status, handed_over_by into v_status, v_by from public.orders where id = v_h1;
  if v_status <> 'picked_up' or v_by <> 4 then
    raise exception 'TEST33 FAILED: H1 status=% handed_over_by=%', v_status, v_by;
  end if;
  -- exactly one picked_up event, and the earlier wrong-code attempt is logged as handover_failed
  select count(*) into v_events from public.pickup_events
   where order_id = v_h1 and event = 'picked_up';
  if v_events <> 1 then
    raise exception 'TEST33 FAILED: H1 expected exactly 1 picked_up event, got %', v_events;
  end if;
  select count(*) into v_events from public.pickup_events
   where order_id = v_h1 and event = 'handover_failed';
  if v_events <> 1 then
    raise exception 'TEST33 FAILED: H1 expected 1 handover_failed event for the wrong code, got %', v_events;
  end if;
  raise notice 'TEST33 PASSED: handover checks code (CODE_MISMATCH), states, handover_seconds, was_unclaimed';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 33b: handover lockout — each wrong code logs handover_failed and decreases
--           attempts_left; the 6th try within 15 min raises HANDOVER_LOCKED (before
--           the code is compared); failures older than 15 min do not count
-- ----------------------------------------------------------------------------
reset role;
do $$
declare
  v_t date := app.bkk_today();
  v_h5 integer; v_h6 integer;
begin
  insert into public.orders (order_no, user_id, subtotal, total_amount, status, fulfillment_method, pickup_date, pickup_code)
  values ('T9-H5', 9001, 10, 10, 'ready_for_pickup', 'pickup', v_t, '6101') returning id into v_h5;
  insert into public.orders (order_no, user_id, subtotal, total_amount, status, fulfillment_method, pickup_date, pickup_code)
  values ('T9-H6', 9002, 10, 10, 'ready_for_pickup', 'pickup', v_t, '6102') returning id into v_h6;
  perform set_config('plk.t9_h5', v_h5::text, false);
  perform set_config('plk.t9_h6', v_h6::text, false);

  -- H6: five failures that are 20 minutes old must not lock it
  insert into public.pickup_events (order_id, event, pickup_date, reason, created_at)
  select v_h6, 'handover_failed', v_t, 'CODE_MISMATCH', now() - interval '20 minutes'
  from generate_series(1, 5);
end;
$$;

set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"44444444-4444-4444-4444-444444444444","session_id":"aaaaaaaa-4444-4444-4444-444444444444"}', false);

do $$
declare
  v jsonb;
  v_h5 integer := current_setting('plk.t9_h5')::integer;
  v_h6 integer := current_setting('plk.t9_h6')::integer;
  v_i integer;
begin
  -- five wrong codes: ok:false, attempts_left 4,3,2,1,0
  for v_i in 1..5 loop
    v := public.staff_handover_order(v_h5, '0000');
    if (v->>'ok')::boolean is distinct from false
       or v->>'error' <> 'CODE_MISMATCH'
       or (v->>'attempts_left')::integer <> 5 - v_i then
      raise exception 'TEST33b FAILED: attempt % returned % (expected attempts_left %)', v_i, v, 5 - v_i;
    end if;
  end loop;

  -- 6th try within 15 min: HANDOVER_LOCKED, even with the correct code
  begin
    perform public.staff_handover_order(v_h5, '6101');
    raise exception 'NO_ERROR';
  exception when others then
    if sqlerrm <> 'HANDOVER_LOCKED' then
      raise exception 'TEST33b FAILED: 6th attempt raised % (expected HANDOVER_LOCKED)', sqlerrm;
    end if;
  end;

  -- H6: old failures do not count, so a wrong code is still just attempts_left 4
  v := public.staff_handover_order(v_h6, '0000');
  if (v->>'ok')::boolean is distinct from false or (v->>'attempts_left')::integer <> 4 then
    raise exception 'TEST33b FAILED: failures older than 15 min still counted: %', v;
  end if;
end;
$$;

reset role;
do $$
declare
  v_h5 integer := current_setting('plk.t9_h5')::integer;
  v_status text;
  v_logged integer;
begin
  select status into v_status from public.orders where id = v_h5;
  if v_status <> 'ready_for_pickup' then
    raise exception 'TEST33b FAILED: locked order changed status to %', v_status;
  end if;
  select count(*) into v_logged from public.pickup_events
    where order_id = v_h5 and event = 'handover_failed' and reason = 'CODE_MISMATCH';
  if v_logged <> 5 then
    raise exception 'TEST33b FAILED: expected 5 handover_failed events, got %', v_logged;
  end if;
  raise notice 'TEST33b PASSED: wrong code => ok:false CODE_MISMATCH with attempts_left 4..0 and handover_failed logged; 6th within 15 min => HANDOVER_LOCKED; old failures ignored';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 34: staff_mark_unclaimed respects the deadline rule; svc_close_pickup_day
--          (service only) — ready past day ⇒ unclaimed, paid past day ⇒
--          auto-postponed (event + outbox), second run returns zeros
-- ----------------------------------------------------------------------------
reset role;
do $$
declare
  v_t date := app.bkk_today();
  v_u1 integer; v_u2 integer; v_u3 integer;
  v_c1 integer; v_c2 integer;
begin
  insert into public.orders (order_no, user_id, subtotal, total_amount, status, fulfillment_method, pickup_date, pickup_code)
  values ('T9-U1', 9001, 10, 10, 'ready_for_pickup', 'pickup', v_t - 1, '6201') returning id into v_u1;
  insert into public.orders (order_no, user_id, subtotal, total_amount, status, fulfillment_method, pickup_date, pickup_code)
  values ('T9-U2', 9001, 10, 10, 'ready_for_pickup', 'pickup', v_t + 1, '6202') returning id into v_u2;
  insert into public.orders (order_no, user_id, subtotal, total_amount, status, fulfillment_method, pickup_date, pickup_code)
  values ('T9-U3', 9002, 10, 10, 'ready_for_pickup', 'pickup', v_t, '6203') returning id into v_u3;
  insert into public.orders (order_no, user_id, subtotal, total_amount, status, fulfillment_method, pickup_date, pickup_code)
  values ('T9-C1', 9001, 10, 10, 'ready_for_pickup', 'pickup', v_t - 1, '6101') returning id into v_c1;
  insert into public.orders (order_no, user_id, subtotal, total_amount, status, fulfillment_method, pickup_date, pickup_code)
  values ('T9-C2', 9002, 10, 10, 'paid', 'pickup', v_t - 1, '6102') returning id into v_c2;
  insert into public.order_items (order_id, product_id, product_name, price, qty, subtotal, shop_id)
  values (v_c2, 9002, 'ผลไม้ทดสอบ T9', 20, 1, 20, 3);
  perform set_config('plk.t9_u1', v_u1::text, false);
  perform set_config('plk.t9_u2', v_u2::text, false);
  perform set_config('plk.t9_u3', v_u3::text, false);
  perform set_config('plk.t9_c1', v_c1::text, false);
  perform set_config('plk.t9_c2', v_c2::text, false);
end;
$$;

set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"44444444-4444-4444-4444-444444444444","session_id":"aaaaaaaa-4444-4444-4444-444444444444"}', false);

do $$
declare
  v jsonb;
  v_u1 integer := current_setting('plk.t9_u1')::integer;
  v_u2 integer := current_setting('plk.t9_u2')::integer;
  v_u3 integer := current_setting('plk.t9_u3')::integer;
  v_deadline time := current_setting('plk.t9_deadline')::time;
  v_due boolean;
begin
  v := public.staff_mark_unclaimed(array[v_u1, v_u2, v_u3]);
  if v->'updated' <> jsonb_build_array(v_u1) and not (v->'updated' @> jsonb_build_array(v_u1)) then
    raise exception 'TEST34 FAILED: yesterday ready order should be unclaimed: %', v;
  end if;
  if not exists (select 1 from jsonb_array_elements(v->'skipped') s where (s->>'order_id')::integer = v_u2 and s->>'reason' = 'NOT_DUE') then
    raise exception 'TEST34 FAILED: future ready order should be NOT_DUE: %', v->'skipped';
  end if;

  -- today's ready order: only after the pickup deadline
  v_due := app.bkk_now_time() >= v_deadline;
  if v_due then
    if not (v->'updated' @> jsonb_build_array(v_u3)) then
      raise exception 'TEST34 FAILED: today order after deadline should be unclaimed: %', v;
    end if;
  else
    if not exists (select 1 from jsonb_array_elements(v->'skipped') s where (s->>'order_id')::integer = v_u3 and s->>'reason' = 'NOT_DUE') then
      raise exception 'TEST34 FAILED: today order before deadline should be NOT_DUE: %', v->'skipped';
    end if;
  end if;

  -- cron function is service_role only
  begin
    perform public.svc_close_pickup_day();
    raise exception 'NO_ERROR';
  exception when insufficient_privilege then
    null;
  end;
end;
$$;

-- run the cron as service_role
reset role;
set role service_role;
do $$
declare
  v jsonb;
begin
  v := public.svc_close_pickup_day();
  if v->>'unclaimed' is null or v->>'auto_postponed' is null then
    raise exception 'TEST34 FAILED: svc_close_pickup_day shape wrong: %', v;
  end if;
  perform set_config('plk.t9_close1', v::text, false);
end;
$$;

reset role;
do $$
declare
  v_c1 integer := current_setting('plk.t9_c1')::integer;
  v_c2 integer := current_setting('plk.t9_c2')::integer;
  v_t date := app.bkk_today();
  v_status text;
  v_date date;
  v_postponed integer;
  v_unclaimed_event integer;
  v_auto_event integer;
  v_outbox integer;
  v_new date;
  v_run2 jsonb;
begin
  select status into v_status from public.orders where id = v_c1;
  if v_status <> 'unclaimed' then
    raise exception 'TEST34 FAILED: C1 (ready, yesterday) should be unclaimed, got %', v_status;
  end if;
  select count(*) into v_unclaimed_event from public.pickup_events where order_id = v_c1 and event = 'unclaimed';
  if v_unclaimed_event <> 1 then
    raise exception 'TEST34 FAILED: C1 expected 1 unclaimed event, got %', v_unclaimed_event;
  end if;

  select status, pickup_date, postponed_count into v_status, v_date, v_postponed from public.orders where id = v_c2;
  if v_status <> 'paid' or v_date <= v_t or v_postponed <> 1 then
    raise exception 'TEST34 FAILED: C2 should be auto-postponed (paid, later date, postponed_count 1): status=% date=% count=%', v_status, v_date, v_postponed;
  end if;
  if not app.is_open_day(v_date) then
    raise exception 'TEST34 FAILED: auto-postponed date % is not an open day', v_date;
  end if;
  select count(*) into v_auto_event from public.pickup_events
   where order_id = v_c2 and event = 'auto_postponed' and actor_user_id is null and to_date = v_date;
  if v_auto_event <> 1 then
    raise exception 'TEST34 FAILED: C2 expected 1 auto_postponed event (actor NULL), got %', v_auto_event;
  end if;
  select count(*) into v_outbox from public.notification_outbox
   where dedupe_key = 'postpone:' || v_c2::text || ':' || to_char(v_date, 'YYYY-MM-DD')
     and kind = 'pickup_postponed';
  if v_outbox <> 1 then
    raise exception 'TEST34 FAILED: expected 1 pickup_postponed outbox row for C2, got %', v_outbox;
  end if;

  -- second run is a no-op for the rows above
  set role service_role;
  v_run2 := public.svc_close_pickup_day();
  reset role;
  if (v_run2->>'unclaimed')::integer <> 0 or (v_run2->>'auto_postponed')::integer <> 0 then
    raise exception 'TEST34 FAILED: second svc_close_pickup_day run should be zeros, got %', v_run2;
  end if;

  raise notice 'TEST34 PASSED: mark_unclaimed deadline rule; svc_close_pickup_day unclaims ready past day, auto-postpones paid (event+outbox), idempotent, service_role only';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 35: staff_postpone_order — next open day after today, code regenerated
--          and unique, postponed_count = 1, event with from/to dates; a full
--          day (cap = 1) is skipped; picked_up / shipping rejected
-- ----------------------------------------------------------------------------
reset role;
do $$
declare
  v_t date := app.bkk_today();
  v_p1 integer; v_p2 integer; v_p3 integer; v_ps integer;
begin
  insert into public.orders (order_no, user_id, subtotal, total_amount, status, fulfillment_method, pickup_date, pickup_code)
  values ('T9-P1', 9001, 10, 10, 'paid', 'pickup', v_t, '7101') returning id into v_p1;
  insert into public.orders (order_no, user_id, subtotal, total_amount, status, fulfillment_method, pickup_date, pickup_code)
  values ('T9-P2', 9002, 10, 10, 'ready_for_pickup', 'pickup', v_t, '7102') returning id into v_p2;
  insert into public.orders (order_no, user_id, subtotal, total_amount, status, fulfillment_method, pickup_date, pickup_code)
  values ('T9-P3', 9002, 10, 10, 'picked_up', 'pickup', v_t, '7103') returning id into v_p3;
  insert into public.orders (order_no, user_id, subtotal, total_amount, status, fulfillment_method)
  values ('T9-PS', 9002, 10, 10, 'paid', 'shipping') returning id into v_ps;
  perform set_config('plk.t9_p1', v_p1::text, false);
  perform set_config('plk.t9_p2', v_p2::text, false);
  perform set_config('plk.t9_p3', v_p3::text, false);
  perform set_config('plk.t9_ps', v_ps::text, false);
  -- first open day after today (the helper is revoked from authenticated, so compute it here)
  perform set_config('plk.t9_x1', app.next_open_day_after(v_t)::text, false);
end;
$$;

-- cap = 1 and one blocker order on the first open day (superuser setup)
update public.system_settings set daily_order_cap = 1 where id = 1;
insert into public.orders (order_no, user_id, subtotal, total_amount, status, fulfillment_method, pickup_date, pickup_code)
values ('T9-P-BLOCK', 9001, 10, 10, 'paid', 'pickup', current_setting('plk.t9_x1')::date, '8101');

set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"44444444-4444-4444-4444-444444444444","session_id":"aaaaaaaa-4444-4444-4444-444444444444"}', false);

do $$
declare
  v jsonb;
  v_p1 integer := current_setting('plk.t9_p1')::integer;
  v_p2 integer := current_setting('plk.t9_p2')::integer;
  v_p3 integer := current_setting('plk.t9_p3')::integer;
  v_ps integer := current_setting('plk.t9_ps')::integer;
  v_t date := app.bkk_today();
  v_x1 date := current_setting('plk.t9_x1')::date;
begin
  -- plain postpone of P1 (cap is 1, P1 lands past the blocker day as well)
  v := public.staff_postpone_order(v_p1, 'TEST35 ผู้ปกครองขอเลื่อน');
  if (v->>'pickup_date')::date <= v_t or not app.is_open_day((v->>'pickup_date')::date) then
    raise exception 'TEST35 FAILED: P1 new date % must be an open day after today', v->>'pickup_date';
  end if;
  if (v->>'pickup_code') !~ '^[0-9]{4}$' then
    raise exception 'TEST35 FAILED: pickup_code not 4 digits: %', v->>'pickup_code';
  end if;
  perform set_config('plk.t9_p1_to', v->>'pickup_date', false);

  -- P2 (ready): the full first open day must be skipped
  v := public.staff_postpone_order(v_p2, null);
  if (v->>'pickup_date')::date <= v_x1 then
    raise exception 'TEST35 FAILED: full day % must be skipped, got %', v_x1, v->>'pickup_date';
  end if;
  if not app.is_open_day((v->>'pickup_date')::date) then
    raise exception 'TEST35 FAILED: P2 new date is not an open day';
  end if;

  -- picked_up -> INVALID_STATE
  begin
    perform public.staff_postpone_order(v_p3, null);
    raise exception 'NO_ERROR';
  exception when others then
    if sqlerrm <> 'INVALID_STATE' then
      raise exception 'TEST35 FAILED: picked_up postpone raised % (expected INVALID_STATE)', sqlerrm;
    end if;
  end;

  -- shipping -> WRONG_FULFILLMENT
  begin
    perform public.staff_postpone_order(v_ps, null);
    raise exception 'NO_ERROR';
  exception when others then
    if sqlerrm <> 'WRONG_FULFILLMENT' then
      raise exception 'TEST35 FAILED: shipping postpone raised % (expected WRONG_FULFILLMENT)', sqlerrm;
    end if;
  end;
end;
$$;

reset role;
update public.system_settings set daily_order_cap = null where id = 1;

do $$
declare
  v_p1 integer := current_setting('plk.t9_p1')::integer;
  v_p2 integer := current_setting('plk.t9_p2')::integer;
  v_t date := app.bkk_today();
  v_status text;
  v_date date;
  v_code text;
  v_count integer;
  v_pc integer;
  v_ev record;
begin
  select status, pickup_date, pickup_code, postponed_count into v_status, v_date, v_code, v_pc
    from public.orders where id = v_p1;
  if v_status <> 'paid' or v_pc <> 1 or v_date <= v_t then
    raise exception 'TEST35 FAILED: P1 status=% count=% date=%', v_status, v_pc, v_date;
  end if;
  select count(*) into v_count from public.orders
   where pickup_date = v_date and pickup_code = v_code and id <> v_p1;
  if v_count <> 0 then
    raise exception 'TEST35 FAILED: P1 pickup code % not unique on %', v_code, v_date;
  end if;
  select * into v_ev from public.pickup_events
   where order_id = v_p1 and event = 'postponed' order by id desc limit 1;
  if v_ev is null or v_ev.from_date <> v_t or v_ev.to_date <> v_date or v_ev.reason <> 'TEST35 ผู้ปกครองขอเลื่อน' then
    raise exception 'TEST35 FAILED: postponed event missing from/to/reason';
  end if;
  if not exists (select 1 from public.notification_outbox
                 where dedupe_key = 'postpone:' || v_p1::text || ':' || to_char(v_date, 'YYYY-MM-DD')) then
    raise exception 'TEST35 FAILED: pickup_postponed outbox row missing for P1';
  end if;

  select status, pickup_date, pickup_code, postponed_count into v_status, v_date, v_code, v_pc
    from public.orders where id = v_p2;
  if v_status <> 'paid' or v_pc <> 1 then
    raise exception 'TEST35 FAILED: P2 status=% count=%', v_status, v_pc;
  end if;
  raise notice 'TEST35 PASSED: staff_postpone next open day, code regenerated/unique, event from/to, full day skipped, INVALID_STATE/WRONG_FULFILLMENT';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 36: svc_enqueue_pickup_reminders — window open ⇒ 1 reminder for a
--          not-arrived ready order, arrived order excluded, repeat run adds none
-- ----------------------------------------------------------------------------
reset role;
do $$
declare
  v_t date := app.bkk_today();
  v_now_secs numeric := extract(epoch from app.bkk_now_time());
  v_dl_secs numeric;
  v_m1 integer; v_m2 integer;
begin
  insert into public.orders (order_no, user_id, subtotal, total_amount, status, fulfillment_method, pickup_date, pickup_code)
  values ('T9-M1', 9001, 10, 10, 'ready_for_pickup', 'pickup', v_t, '9101') returning id into v_m1;
  insert into public.orders (order_no, user_id, subtotal, total_amount, status, fulfillment_method, pickup_date, pickup_code, arrived_at)
  values ('T9-M2', 9002, 10, 10, 'ready_for_pickup', 'pickup', v_t, '9102', now()) returning id into v_m2;
  perform set_config('plk.t9_m1', v_m1::text, false);
  perform set_config('plk.t9_m2', v_m2::text, false);

  -- window that is open right now: deadline = now + 1 h (clamped to 23:59:59), 120-minute reminder
  v_dl_secs := least(v_now_secs + 3600, 86399);
  update public.system_settings
     set pickup_start_time = time '00:00',
         pickup_deadline_time = (time '00:00' + make_interval(secs => v_dl_secs::float8)),
         pickup_reminder_minutes = 120
   where id = 1;
end;
$$;

reset role;
set role service_role;
do $$
declare
  v jsonb;
  v2 jsonb;
  v_m1 integer := current_setting('plk.t9_m1')::integer;
  v_m2 integer := current_setting('plk.t9_m2')::integer;
  v_n integer;
begin
  v := public.svc_enqueue_pickup_reminders();
  if (v->>'enqueued')::integer < 1 then
    raise exception 'TEST36 FAILED: window open but nothing enqueued: %', v;
  end if;
  v2 := public.svc_enqueue_pickup_reminders();
  if (v2->>'enqueued')::integer <> 0 then
    raise exception 'TEST36 FAILED: repeat run should enqueue 0, got %', v2;
  end if;
  perform set_config('plk.t9_rem1', v::text, false);
end;
$$;

reset role;
do $$
declare
  v_m1 integer := current_setting('plk.t9_m1')::integer;
  v_m2 integer := current_setting('plk.t9_m2')::integer;
  v_t date := app.bkk_today();
  v_n integer;
begin
  select count(*) into v_n from public.notification_outbox
   where dedupe_key = 'remind:' || v_m1::text || ':' || to_char(v_t, 'YYYY-MM-DD') and kind = 'pickup_reminder';
  if v_n <> 1 then
    raise exception 'TEST36 FAILED: expected exactly 1 reminder for M1, got %', v_n;
  end if;
  select count(*) into v_n from public.notification_outbox
   where dedupe_key = 'remind:' || v_m2::text || ':' || to_char(v_t, 'YYYY-MM-DD');
  if v_n <> 0 then
    raise exception 'TEST36 FAILED: arrived order M2 must not get a reminder';
  end if;

  -- restore settings
  update public.system_settings
     set pickup_start_time = time '15:30',
         pickup_deadline_time = time '17:30',
         pickup_reminder_minutes = 15
   where id = 1;

  raise notice 'TEST36 PASSED: reminder enqueued once inside the window, arrived orders excluded, repeat run adds nothing';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 37: staff_pack_list — totals per product equal the sum of ordered
--          quantities (paid + ready only, picked_up excluded)
-- ----------------------------------------------------------------------------
reset role;
do $$
declare
  v_k1 integer; v_k2 integer; v_k3 integer;
begin
  insert into public.orders (order_no, user_id, subtotal, total_amount, status, fulfillment_method, pickup_date, pickup_code)
  values ('T9-K1', 9001, 50, 50, 'paid', 'pickup', date '2030-03-04', '1201') returning id into v_k1;
  insert into public.orders (order_no, user_id, subtotal, total_amount, status, fulfillment_method, pickup_date, pickup_code)
  values ('T9-K2', 9002, 30, 30, 'ready_for_pickup', 'pickup', date '2030-03-04', '1202') returning id into v_k2;
  insert into public.orders (order_no, user_id, subtotal, total_amount, status, fulfillment_method, pickup_date, pickup_code)
  values ('T9-K3', 9001, 100, 100, 'picked_up', 'pickup', date '2030-03-04', '1203') returning id into v_k3;

  insert into public.order_items (order_id, product_id, product_name, price, qty, subtotal, shop_id)
  values (v_k1, 9001, 'ผักทดสอบ T9', 10, 2, 20, 3),
         (v_k1, 9002, 'ผลไม้ทดสอบ T9', 20, 1, 20, 3),
         (v_k2, 9001, 'ผักทดสอบ T9', 10, 3, 30, 3),
         (v_k3, 9001, 'ผักทดสอบ T9', 10, 10, 100, 3);
end;
$$;

set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"44444444-4444-4444-4444-444444444444","session_id":"aaaaaaaa-4444-4444-4444-444444444444"}', false);

do $$
declare
  v jsonb;
  v_p9001 jsonb;
  v_p9002 jsonb;
  v_shop jsonb;
begin
  v := public.staff_pack_list(date '2030-03-04');
  if (v->>'total_orders')::integer <> 2 then
    raise exception 'TEST37 FAILED: total_orders should be 2 (picked_up excluded), got %', v->>'total_orders';
  end if;

  select e into v_p9001 from jsonb_array_elements(v->'by_product') e where (e->>'product_id')::integer = 9001;
  select e into v_p9002 from jsonb_array_elements(v->'by_product') e where (e->>'product_id')::integer = 9002;
  if (v_p9001->>'total_qty')::integer <> 5 or (v_p9001->>'order_count')::integer <> 2 then
    raise exception 'TEST37 FAILED: product 9001 total_qty should be 5 (2+3), got %', v_p9001;
  end if;
  if (v_p9002->>'total_qty')::integer <> 1 or (v_p9002->>'order_count')::integer <> 1 then
    raise exception 'TEST37 FAILED: product 9002 total_qty should be 1, got %', v_p9002;
  end if;

  select e into v_shop from jsonb_array_elements(v->'by_shop') e where (e->>'shop_id')::integer = 3;
  if (v_shop->>'total_qty')::integer <> 6 then
    raise exception 'TEST37 FAILED: shop 3 total_qty should be 6 (5+1), got %', v_shop;
  end if;

  -- default date (today) works without arguments
  perform public.staff_pack_list();

  raise notice 'TEST37 PASSED: staff_pack_list per-product and per-shop totals match ordered quantities';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 38 (C4): admin_set_closed_date reschedules pickup orders already assigned
--               to that date (paid / ready_for_pickup), notifies buyers, returns
--               rescheduled_count; shipping orders are untouched
-- ----------------------------------------------------------------------------
reset role;
do $$
declare
  v_d date := app.bkk_today() + 40;
  v_a integer;
  v_b integer;
  v_s integer;
begin
  while not app.is_open_day(v_d) loop
    v_d := v_d + 1;
  end loop;

  insert into public.orders (order_no, user_id, subtotal, total_amount, status, fulfillment_method, pickup_date, pickup_code)
  values ('T38-A', 9001, 10, 10, 'paid', 'pickup', v_d, app.gen_pickup_code(v_d)) returning id into v_a;
  insert into public.orders (order_no, user_id, subtotal, total_amount, status, fulfillment_method, pickup_date, pickup_code)
  values ('T38-B', 9002, 10, 10, 'ready_for_pickup', 'pickup', v_d, app.gen_pickup_code(v_d)) returning id into v_b;
  insert into public.orders (order_no, user_id, subtotal, total_amount, status, fulfillment_method)
  values ('T38-S', 9002, 10, 10, 'paid', 'shipping') returning id into v_s;

  perform set_config('plk.t38_d', v_d::text, false);
  perform set_config('plk.t38_a', v_a::text, false);
  perform set_config('plk.t38_b', v_b::text, false);
  perform set_config('plk.t38_s', v_s::text, false);
end;
$$;

set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"11111111-1111-1111-1111-111111111111","session_id":"aaaaaaaa-1111-1111-1111-111111111111"}', false);

do $$
declare
  v jsonb;
begin
  v := public.admin_set_closed_date(current_setting('plk.t38_d')::date, 'TEST38 วันหยุดทดสอบ');
  if (v->>'rescheduled_count')::integer <> 2 or (v->>'failed_count')::integer <> 0 then
    raise exception 'TEST38 FAILED: expected rescheduled_count 2 failed_count 0, got %', v;
  end if;
end;
$$;

reset role;
do $$
declare
  v_d date := current_setting('plk.t38_d')::date;
  v_a integer := current_setting('plk.t38_a')::integer;
  v_b integer := current_setting('plk.t38_b')::integer;
  v_s integer := current_setting('plk.t38_s')::integer;
  v_row record;
  v_n integer;
begin
  for v_row in select id, status, pickup_date, postponed_count from public.orders where id in (v_a, v_b) loop
    if v_row.status <> 'paid' or v_row.pickup_date is null or v_row.pickup_date <= v_d
       or not app.is_open_day(v_row.pickup_date) or v_row.postponed_count <> 1 then
      raise exception 'TEST38 FAILED: order % status=% date=% count=% (expected paid, next open day, count 1)',
        v_row.id, v_row.status, v_row.pickup_date, v_row.postponed_count;
    end if;
  end loop;

  select count(*) into v_n from public.pickup_events
    where order_id in (v_a, v_b) and event = 'auto_postponed' and from_date = v_d;
  if v_n <> 2 then
    raise exception 'TEST38 FAILED: expected 2 auto_postponed events, got %', v_n;
  end if;

  select count(*) into v_n from public.notification_outbox
    where kind = 'pickup_postponed' and dedupe_key like 'postpone:' || v_a::text || ':%';
  if v_n <> 1 then
    raise exception 'TEST38 FAILED: expected 1 pickup_postponed notification for the first order, got %', v_n;
  end if;

  if exists (select 1 from public.orders where id = v_s and (pickup_date is not null or status <> 'paid')) then
    raise exception 'TEST38 FAILED: shipping order was touched by closed date';
  end if;

  -- cleanup of the closed date used by this test
  delete from public.closed_dates where closed_date = v_d and reason = 'TEST38 วันหยุดทดสอบ';
  raise notice 'TEST38 PASSED: admin_set_closed_date reschedules assigned pickup orders (rescheduled_count 2), events + buyer notification, shipping untouched';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 39 (C3): admin_list_unscheduled_pickups — admin only; lists paid/ready
--               pickup orders with pickup_date NULL and nothing else
-- ----------------------------------------------------------------------------
reset role;
do $$
declare
  v_t date := app.bkk_today();
  v_u integer;
  v_ship integer;
  v_dated integer;
begin
  insert into public.orders (order_no, user_id, subtotal, total_amount, status, fulfillment_method, paid_at)
  values ('T9-UNS1', 9002, 20, 20, 'paid', 'pickup', now() - interval '1 hour') returning id into v_u;
  perform set_config('plk.t39_u', v_u::text, false);

  -- control rows that must NOT be listed
  insert into public.orders (order_no, user_id, subtotal, total_amount, status, fulfillment_method)
  values ('T9-USHIP', 9002, 20, 20, 'paid', 'shipping') returning id into v_ship;
  insert into public.orders (order_no, user_id, subtotal, total_amount, status, fulfillment_method, pickup_date, pickup_code)
  values ('T9-UDATED', 9002, 20, 20, 'paid', 'pickup', v_t + 2, app.gen_pickup_code(v_t + 2)) returning id into v_dated;
  perform set_config('plk.t39_ship', v_ship::text, false);
  perform set_config('plk.t39_dated', v_dated::text, false);
end;
$$;

set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"11111111-1111-1111-1111-111111111111","session_id":"aaaaaaaa-1111-1111-1111-111111111111"}', false);

do $$
declare
  v jsonb;
  v_row jsonb;
begin
  v := public.admin_list_unscheduled_pickups();
  if jsonb_typeof(v) <> 'array' then
    raise exception 'TEST39 FAILED: expected a jsonb array, got %', v;
  end if;

  select e into v_row from jsonb_array_elements(v) e where (e->>'order_id')::integer = current_setting('plk.t39_u')::integer;
  if v_row is null then
    raise exception 'TEST39 FAILED: unscheduled order missing from list: %', v;
  end if;
  if v_row->>'buyer_name' <> 'Ploy Tester' or (v_row->>'total_amount')::numeric <> 20
     or not (v_row ? 'paid_at') or not (v_row ? 'created_at') then
    raise exception 'TEST39 FAILED: row shape/values wrong: %', v_row;
  end if;
  -- shipping order and a pickup order that already has a date are not listed
  if exists (select 1 from jsonb_array_elements(v) e
             where (e->>'order_id')::integer in (
               current_setting('plk.t39_ship')::integer, current_setting('plk.t39_dated')::integer)) then
    raise exception 'TEST39 FAILED: shipping or already-dated order listed: %', v;
  end if;
  -- exact key set of each row
  if exists (select 1 from jsonb_array_elements(v) e
             where (select array_agg(k order by k) from jsonb_object_keys(e) k)
                   <> array['buyer_name','created_at','order_id','paid_at','total_amount']::text[]) then
    raise exception 'TEST39 FAILED: row keys differ from contract: %', v;
  end if;
end;
$$;

-- buyer and staff get FORBIDDEN
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaaa-2222-2222-2222-222222222222"}', false);
do $$
begin
  begin
    perform public.admin_list_unscheduled_pickups();
    raise exception 'NO_ERROR';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then
      raise exception 'TEST39 FAILED: buyer got % (expected FORBIDDEN)', sqlerrm;
    end if;
  end;
end;
$$;

select set_config('request.jwt.claims', '{"role":"authenticated","sub":"44444444-4444-4444-4444-444444444444","session_id":"aaaaaaaa-4444-4444-4444-444444444444"}', false);
do $$
begin
  begin
    perform public.admin_list_unscheduled_pickups();
    raise exception 'NO_ERROR';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then
      raise exception 'TEST39 FAILED: staff got % (expected FORBIDDEN)', sqlerrm;
    end if;
  end;
end;
$$;

reset role;
do $$
begin
  raise notice 'TEST39 PASSED: admin_list_unscheduled_pickups lists paid/ready pickup orders without a date (admin only, FORBIDDEN for buyer and staff)';
end;
$$;

-- ----------------------------------------------------------------------------
-- Restore settings touched by this file
-- ----------------------------------------------------------------------------
reset role;
update public.system_settings
   set daily_order_cap = null,
       pickup_start_time = time '15:30',
       pickup_deadline_time = time '17:30',
       pickup_reminder_minutes = 15
 where id = 1;

reset role;
