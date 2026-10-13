-- ============================================================================
-- smoke_v3_06_pickup_core.sql — V3 BE-4 (M7) tests 19–22 and 24 (svc part)
-- Design: supabase/DESIGN-V3.md §F.3
-- Assumes smoke.sql (users 1 admin / 2 buyer / 3 seller + 2FA sessions) ran
-- first. Uses role switching + request.jwt.claims like smoke.sql. Ids of rows
-- that a role cannot see through RLS are passed via custom GUCs
-- (plk.t21_adm, plk.t22_other, ...) set by superuser before switching role.
-- Dates: Bangkok calendar 2026-10-16 (Fri) .. 2026-10-26 (Mon); the tests
-- that depend on "today" compute relative dates from app.bkk_today().
-- ============================================================================

reset role;

-- ----------------------------------------------------------------------------
-- Settings for this file (restored at the end)
-- ----------------------------------------------------------------------------
update public.system_settings
   set pickup_enabled = true,
       shipping_enabled = true,
       daily_order_cap = null,
       weekends_closed = true,
       order_cutoff_time = time '20:00',
       pickup_start_time = time '15:30',
       pickup_deadline_time = time '17:30',
       pickup_max_advance_days = 14,
       orders_paused = false
 where id = 1;

-- one seeded school holiday on a Friday (2026-10-23)
insert into public.closed_dates (closed_date, reason)
values (date '2026-10-23', 'TEST19 holiday')
on conflict (closed_date) do nothing;

-- ----------------------------------------------------------------------------
-- TEST 19a: app.next_pickup_slot table-driven (explicit Bangkok timestamps)
-- ----------------------------------------------------------------------------
do $$
declare
  r record;
  v_got date;
begin
  for r in
    select * from (values
      ('2026-10-16 19:00', '2026-10-19'),  -- Fri 19:00 -> Mon
      ('2026-10-16 21:00', '2026-10-20'),  -- Fri 21:00 -> Tue
      ('2026-10-17 10:00', '2026-10-19'),  -- Sat 10:00 -> Mon
      ('2026-10-17 21:00', '2026-10-19'),  -- Sat 21:00 -> Mon
      ('2026-10-19 10:00', '2026-10-20'),  -- Mon 10:00 -> Tue
      ('2026-10-19 20:00', '2026-10-21'),  -- Mon 20:00 sharp -> Wed
      ('2026-10-22 19:00', '2026-10-26')   -- Thu 19:00, Fri holiday -> Mon
    ) as t(at_text, exp_text)
  loop
    v_got := app.next_pickup_slot((r.at_text::timestamp) at time zone 'Asia/Bangkok', false);
    if v_got is distinct from r.exp_text::date then
      raise exception 'TEST19 FAILED: next_pickup_slot(% Bangkok) = %, expected %', r.at_text, v_got, r.exp_text;
    end if;
  end loop;
  raise notice 'TEST19a PASSED: next_pickup_slot matches A8/A9 for 7 Bangkok timestamps (weekend, cut-off, holiday)';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 19b: daily_order_cap skips a full day (ignore-cap flag bypasses it)
-- ----------------------------------------------------------------------------
insert into public.orders (order_no, user_id, subtotal, total_amount, status, fulfillment_method, pickup_date, pickup_code)
values ('TEST19-CAP', 2, 10, 10, 'paid', 'pickup', date '2026-10-19', '0001');

update public.system_settings set daily_order_cap = 1 where id = 1;

do $$
declare
  v_got date;
begin
  v_got := app.next_pickup_slot((timestamp '2026-10-16 19:00') at time zone 'Asia/Bangkok', false);
  if v_got is distinct from date '2026-10-20' then
    raise exception 'TEST19 FAILED: cap=1 with one order on Mon -> Fri 19:00 gave %, expected 2026-10-20', v_got;
  end if;
  v_got := app.next_pickup_slot((timestamp '2026-10-16 19:00') at time zone 'Asia/Bangkok', true);
  if v_got is distinct from date '2026-10-19' then
    raise exception 'TEST19 FAILED: p_ignore_cap=true gave %, expected 2026-10-19', v_got;
  end if;
  raise notice 'TEST19b PASSED: daily_order_cap skips a full day; p_ignore_cap bypasses it';
end;
$$;

update public.system_settings set daily_order_cap = null where id = 1;

-- ----------------------------------------------------------------------------
-- TEST 20: orders_guard_transition (state machine B.10)
-- ----------------------------------------------------------------------------
do $$
declare
  v_id integer;
  v_n integer := 0;
  r record;
begin
  -- shipping order cannot move to a pickup-only state
  insert into public.orders (order_no, user_id, subtotal, total_amount, status, fulfillment_method)
    values ('TEST20-SHIP', 2, 10, 10, 'paid', 'shipping')
    returning id into v_id;
  begin
    update public.orders set status = 'ready_for_pickup' where id = v_id;
    raise exception 'TEST20 FAILED: shipping order accepted paid -> ready_for_pickup';
  exception when others then
    if sqlerrm <> 'INVALID_STATE' then
      raise exception 'TEST20 FAILED: shipping paid -> ready_for_pickup raised % (expected INVALID_STATE)', sqlerrm;
    end if;
  end;

  -- shipping paid -> shipped still works; shipped -> completed works
  update public.orders set status = 'shipped' where id = v_id;
  update public.orders set status = 'completed' where id = v_id;

  -- pickup order cannot be shipped
  insert into public.orders (order_no, user_id, subtotal, total_amount, status, fulfillment_method)
    values ('TEST20-PSHIP', 2, 10, 10, 'paid', 'pickup')
    returning id into v_id;
  begin
    update public.orders set status = 'shipped' where id = v_id;
    raise exception 'TEST20 FAILED: pickup order accepted paid -> shipped';
  exception when others then
    if sqlerrm <> 'INVALID_STATE' then
      raise exception 'TEST20 FAILED: pickup paid -> shipped raised % (expected INVALID_STATE)', sqlerrm;
    end if;
  end;

  -- forbidden transitions for pickup orders
  for r in
    select * from (values
      ('awaiting_payment', 'picked_up'),
      ('awaiting_payment', 'ready_for_pickup'),
      ('picked_up', 'paid'),
      ('cancelled', 'paid')
    ) as t(from_s, to_s)
  loop
    v_n := v_n + 1;
    insert into public.orders (order_no, user_id, subtotal, total_amount, status, fulfillment_method)
      values ('TEST20-N' || v_n, 2, 10, 10, r.from_s, 'pickup')
      returning id into v_id;
    begin
      update public.orders set status = r.to_s where id = v_id;
      raise exception 'TEST20 FAILED: pickup % -> % was accepted', r.from_s, r.to_s;
    exception when others then
      if sqlerrm <> 'INVALID_STATE' then
        raise exception 'TEST20 FAILED: pickup % -> % raised % (expected INVALID_STATE)', r.from_s, r.to_s, sqlerrm;
      end if;
    end;
  end loop;

  -- every allowed pickup transition from the B.10 table succeeds
  for r in
    select * from (values
      ('awaiting_payment', 'paid'),
      ('awaiting_payment', 'cancelled'),
      ('paid', 'cancelled'),
      ('paid', 'ready_for_pickup'),
      ('paid', 'picked_up'),
      ('paid', 'refunded'),
      ('ready_for_pickup', 'unclaimed'),
      ('ready_for_pickup', 'paid'),
      ('ready_for_pickup', 'picked_up'),
      ('ready_for_pickup', 'refunded'),
      ('unclaimed', 'paid'),
      ('unclaimed', 'picked_up'),
      ('unclaimed', 'refunded'),
      ('picked_up', 'refunded')
    ) as t(from_s, to_s)
  loop
    v_n := v_n + 1;
    insert into public.orders (order_no, user_id, subtotal, total_amount, status, fulfillment_method)
      values ('TEST20-P' || v_n, 2, 10, 10, r.from_s, 'pickup')
      returning id into v_id;
    begin
      update public.orders set status = r.to_s where id = v_id;
    exception when others then
      raise exception 'TEST20 FAILED: pickup % -> % rejected: %', r.from_s, r.to_s, sqlerrm;
    end;
  end loop;

  raise notice 'TEST20 PASSED: orders_guard_transition allows the B.10 table for pickup and blocks pickup-only / shipping-only misuse';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 21a: assign_pickup_slot — 40 orders on one date, distinct 4-digit codes
-- ----------------------------------------------------------------------------
insert into public.orders (order_no, user_id, subtotal, total_amount, status, fulfillment_method)
select 'TEST21-' || lpad(g::text, 3, '0'), 2, 10, 10, 'paid', 'pickup'
from generate_series(1, 40) as g;

do $$
declare
  r record;
  v_date date;
  v_total integer;
  v_distinct integer;
  v_bad integer;
  v_events integer;
begin
  for r in select id from public.orders where order_no like 'TEST21-%' order by id loop
    v_date := app.assign_pickup_slot(r.id, (timestamp '2026-10-16 19:00') at time zone 'Asia/Bangkok');
    if v_date is distinct from date '2026-10-19' then
      raise exception 'TEST21 FAILED: order % assigned % (expected 2026-10-19)', r.id, v_date;
    end if;
  end loop;

  select count(*), count(distinct pickup_code),
         count(*) filter (where pickup_code is null or pickup_code !~ '^[0-9]{4}$')
    into v_total, v_distinct, v_bad
    from public.orders
    where order_no like 'TEST21-%' and pickup_date = date '2026-10-19';

  if v_total <> 40 then
    raise exception 'TEST21 FAILED: expected 40 orders on 2026-10-19, got %', v_total;
  end if;
  if v_distinct <> 40 then
    raise exception 'TEST21 FAILED: expected 40 distinct pickup codes, got %', v_distinct;
  end if;
  if v_bad <> 0 then
    raise exception 'TEST21 FAILED: % pickup codes are not 4 digits', v_bad;
  end if;

  select count(*) into v_events
    from public.pickup_events e
    join public.orders o on o.id = e.order_id
    where o.order_no like 'TEST21-%' and e.event = 'assigned' and e.pickup_date = date '2026-10-19';
  if v_events <> 40 then
    raise exception 'TEST21 FAILED: expected 40 assigned events, got %', v_events;
  end if;

  raise notice 'TEST21a PASSED: 40 orders on one date have 40 distinct 4-digit codes and 40 assigned events';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 21b: no open day within the search horizon -> NULL + audit pickup.slot_failed
-- ----------------------------------------------------------------------------
insert into public.closed_dates (closed_date, reason)
select d::date, 'TEST21 all closed'
from generate_series(app.bkk_today()::timestamp, (app.bkk_today() + 420)::timestamp, interval '1 day') as d
on conflict (closed_date) do nothing;

insert into public.orders (order_no, user_id, subtotal, total_amount, status, fulfillment_method)
values ('TEST21-NOSLOT', 2, 10, 10, 'paid', 'pickup');

do $$
declare
  v_id integer;
  v_res date;
begin
  select id into v_id from public.orders where order_no = 'TEST21-NOSLOT';
  v_res := app.assign_pickup_slot(v_id, now());
  if v_res is not null then
    raise exception 'TEST21 FAILED: expected NULL with no open day, got %', v_res;
  end if;
  if not exists (select 1 from public.audit_log where action = 'pickup.slot_failed' and entity_id = v_id::text) then
    raise exception 'TEST21 FAILED: audit pickup.slot_failed not written';
  end if;
  if (select pickup_date from public.orders where id = v_id) is not null then
    raise exception 'TEST21 FAILED: pickup_date should stay NULL after slot_failed';
  end if;
  -- C3: buyer notified exactly once (dedupe slot_failed:<id>), body says staff will confirm the date
  if (select count(*) from public.notification_outbox
        where dedupe_key = 'slot_failed:' || v_id::text
          and user_id = 2 and kind = 'payment_confirmed'
          and body like '%ทีมงานจะแจ้งวันรับสินค้าให้ทราบอีกครั้ง%') <> 1 then
    raise exception 'TEST21 FAILED: slot failure did not enqueue exactly one buyer notification';
  end if;
  -- calling again on the same order must not duplicate the notification
  perform app.assign_pickup_slot(v_id, now());
  if (select count(*) from public.notification_outbox where dedupe_key = 'slot_failed:' || v_id::text) <> 1 then
    raise exception 'TEST21 FAILED: repeated slot failure duplicated the buyer notification';
  end if;
  raise notice 'TEST21b PASSED: no slot -> NULL, audit pickup.slot_failed, buyer notified once; pickup_date stays NULL';
end;
$$;

delete from public.closed_dates where reason = 'TEST21 all closed';

-- ----------------------------------------------------------------------------
-- TEST 21c: admin_set_pickup_date (closed day, valid day, buyer forbidden)
-- ----------------------------------------------------------------------------
-- no date/code here: admin_set_pickup_date must work for a paid order without a slot
insert into public.orders (order_no, user_id, subtotal, total_amount, status, fulfillment_method)
values ('TEST21-ADM', 2, 10, 10, 'paid', 'pickup');

select set_config('plk.t21_adm', (select id::text from public.orders where order_no = 'TEST21-ADM'), false);

-- buyer (user 2) must be FORBIDDEN
reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaaa-2222-2222-2222-222222222222"}', false);

do $$
begin
  begin
    perform public.admin_set_pickup_date(current_setting('plk.t21_adm')::integer, app.bkk_today() + 1, 'TEST21 buyer try');
    raise exception 'TEST21 FAILED: buyer could call admin_set_pickup_date';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then
      raise exception 'TEST21 FAILED: buyer got % (expected FORBIDDEN)', sqlerrm;
    end if;
  end;
end;
$$;

-- admin (user 1)
reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"11111111-1111-1111-1111-111111111111","session_id":"aaaaaaaa-1111-1111-1111-111111111111"}', false);

do $$
begin
  -- 2026-10-23 is a seeded holiday -> DATE_INVALID
  begin
    perform public.admin_set_pickup_date(current_setting('plk.t21_adm')::integer, date '2026-10-23', 'TEST21 holiday try');
    raise exception 'TEST21 FAILED: admin set a closed day';
  exception when others then
    if sqlerrm <> 'DATE_INVALID' then
      raise exception 'TEST21 FAILED: closed day raised % (expected DATE_INVALID)', sqlerrm;
    end if;
  end;
end;
$$;

do $$
declare
  v_day date;
  v_res jsonb;
  v_status text;
  v_code text;
  v_admin_events integer;
begin
  -- first open day strictly after today (uses only helpers granted to authenticated)
  v_day := app.bkk_today() + 1;
  while not app.is_open_day(v_day) loop
    v_day := v_day + 1;
  end loop;

  v_res := public.admin_set_pickup_date(current_setting('plk.t21_adm')::integer, v_day, 'TEST21 admin move');

  if (v_res->>'pickup_date') is distinct from to_char(v_day, 'YYYY-MM-DD') then
    raise exception 'TEST21 FAILED: admin_set returned pickup_date % (expected %)', v_res->>'pickup_date', v_day;
  end if;
  if (v_res->>'pickup_code') !~ '^[0-9]{4}$' then
    raise exception 'TEST21 FAILED: admin_set returned code %', v_res->>'pickup_code';
  end if;

  select status, pickup_code into v_status, v_code
    from public.orders where id = current_setting('plk.t21_adm')::integer;
  if v_status <> 'paid' then
    raise exception 'TEST21 FAILED: status after admin_set = % (expected paid)', v_status;
  end if;
  if v_code is distinct from (v_res->>'pickup_code') then
    raise exception 'TEST21 FAILED: stored code differs from returned code';
  end if;

  select count(*) into v_admin_events from public.pickup_events
    where order_id = current_setting('plk.t21_adm')::integer and event = 'admin_set';
  if v_admin_events < 1 then
    raise exception 'TEST21 FAILED: no admin_set event written';
  end if;
  raise notice 'TEST21c PASSED: admin_set rejects closed day (DATE_INVALID), buyer FORBIDDEN, valid day -> paid with new code and admin_set event';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 22: preview_pickup_date shape / disabled, mark_order_arrived rules
-- ----------------------------------------------------------------------------
-- set up orders as superuser (buyer cannot see seller's order through RLS)
-- codes come from app.gen_pickup_code so they never collide with other rows of the same date
reset role;
insert into public.orders (order_no, user_id, subtotal, total_amount, status, fulfillment_method, pickup_date, pickup_code)
values ('TEST22-TODAY', 2, 10, 10, 'paid', 'pickup', app.bkk_today(), app.gen_pickup_code(app.bkk_today()));
insert into public.orders (order_no, user_id, subtotal, total_amount, status, fulfillment_method, pickup_date, pickup_code)
values ('TEST22-FUTURE', 2, 10, 10, 'paid', 'pickup', app.bkk_today() + 3, app.gen_pickup_code(app.bkk_today() + 3));
insert into public.orders (order_no, user_id, subtotal, total_amount, status, fulfillment_method, pickup_date, pickup_code)
values ('TEST22-OTHER', 3, 10, 10, 'paid', 'pickup', app.bkk_today(), app.gen_pickup_code(app.bkk_today()));
insert into public.orders (order_no, user_id, subtotal, total_amount, status, fulfillment_method)
values ('TEST22-SHIP', 2, 10, 10, 'paid', 'shipping');

select set_config('plk.t22_today',  (select id::text from public.orders where order_no = 'TEST22-TODAY'),  false);
select set_config('plk.t22_future', (select id::text from public.orders where order_no = 'TEST22-FUTURE'), false);
select set_config('plk.t22_other',  (select id::text from public.orders where order_no = 'TEST22-OTHER'),  false);
select set_config('plk.t22_ship',   (select id::text from public.orders where order_no = 'TEST22-SHIP'),   false);

reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaaa-2222-2222-2222-222222222222"}', false);

do $$
declare
  v_j jsonb;
begin
  v_j := public.preview_pickup_date();
  if not (v_j ? 'enabled' and v_j ? 'pickup_date' and v_j ? 'is_after_cutoff' and v_j ? 'order_cutoff_time'
          and v_j ? 'pickup_start_time' and v_j ? 'pickup_deadline_time' and v_j ? 'location'
          and v_j ? 'cap_remaining' and v_j ? 'is_estimate') then
    raise exception 'TEST22 FAILED: preview_pickup_date keys missing: %', v_j;
  end if;
  if (v_j->>'enabled')::boolean is not true or (v_j->>'is_estimate')::boolean is not true then
    raise exception 'TEST22 FAILED: preview enabled/is_estimate wrong: %', v_j;
  end if;
  if v_j->>'order_cutoff_time' <> '20:00' or v_j->>'pickup_deadline_time' <> '17:30' then
    raise exception 'TEST22 FAILED: preview times wrong: %', v_j;
  end if;
  if v_j->>'pickup_date' is null then
    raise exception 'TEST22 FAILED: preview found no pickup date within horizon: %', v_j;
  end if;
  raise notice 'TEST22a PASSED: preview_pickup_date returns the documented shape (estimate)';
end;
$$;

-- pickup disabled -> enabled=false, pickup_date null (needs superuser to change settings)
reset role;
update public.system_settings set pickup_enabled = false where id = 1;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaaa-2222-2222-2222-222222222222"}', false);

do $$
declare
  v_j jsonb := public.preview_pickup_date();
begin
  if (v_j->>'enabled')::boolean is not false or v_j->>'pickup_date' is not null then
    raise exception 'TEST22 FAILED: pickup disabled but preview = %', v_j;
  end if;
  raise notice 'TEST22b PASSED: preview_pickup_date reports enabled=false when pickup is off';
end;
$$;

reset role;
update public.system_settings set pickup_enabled = true where id = 1;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaaa-2222-2222-2222-222222222222"}', false);

do $$
begin
  -- other user's order -> NOT_FOUND
  begin
    perform public.mark_order_arrived(current_setting('plk.t22_other')::integer);
    raise exception 'TEST22 FAILED: buyer marked another user''s order as arrived';
  exception when others then
    if sqlerrm <> 'NOT_FOUND' then
      raise exception 'TEST22 FAILED: other user order raised % (expected NOT_FOUND)', sqlerrm;
    end if;
  end;

  -- future pickup date -> NOT_PICKUP_DAY
  begin
    perform public.mark_order_arrived(current_setting('plk.t22_future')::integer);
    raise exception 'TEST22 FAILED: future pickup date accepted as arrived';
  exception when others then
    if sqlerrm <> 'NOT_PICKUP_DAY' then
      raise exception 'TEST22 FAILED: future date raised % (expected NOT_PICKUP_DAY)', sqlerrm;
    end if;
  end;

  -- shipping order -> WRONG_FULFILLMENT
  begin
    perform public.mark_order_arrived(current_setting('plk.t22_ship')::integer);
    raise exception 'TEST22 FAILED: shipping order accepted by mark_order_arrived';
  exception when others then
    if sqlerrm <> 'WRONG_FULFILLMENT' then
      raise exception 'TEST22 FAILED: shipping order raised % (expected WRONG_FULFILLMENT)', sqlerrm;
    end if;
  end;
end;
$$;

do $$
declare
  v_first jsonb;
begin
  v_first := public.mark_order_arrived(current_setting('plk.t22_today')::integer);
  if (v_first->>'arrived_at') is null then
    raise exception 'TEST22 FAILED: first mark_order_arrived returned no arrived_at';
  end if;
end;
$$;

-- pin the stored arrived_at (superuser), then a second buyer call must keep it
reset role;
update public.orders set arrived_at = timestamptz '2026-10-16 10:00:00+07'
  where id = current_setting('plk.t22_today')::integer;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaaa-2222-2222-2222-222222222222"}', false);

do $$
declare
  v_second jsonb;
  v_events integer;
begin
  v_second := public.mark_order_arrived(current_setting('plk.t22_today')::integer);
  if (v_second->>'arrived_at')::timestamptz <> timestamptz '2026-10-16 10:00:00+07' then
    raise exception 'TEST22 FAILED: second call replaced the first arrived_at (got %)', v_second->>'arrived_at';
  end if;
  raise notice 'TEST22c PASSED: mark_order_arrived enforces NOT_FOUND / NOT_PICKUP_DAY / WRONG_FULFILLMENT and keeps the first arrived_at';
end;
$$;

reset role;
do $$
begin
  if (select count(*) from public.pickup_events
        where order_id = current_setting('plk.t22_today')::integer and event = 'arrived') <> 1 then
    raise exception 'TEST22 FAILED: expected exactly one arrived event for the order';
  end if;
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 24 (svc part): svc_mark_order_paid assigns the pickup slot once and
-- notifies once. (The PromptPay wrapper svc_confirm_payment is covered by
-- payment tests; this file checks the M7 contract it relies on.)
-- ----------------------------------------------------------------------------
reset role;

do $$
declare
  v_id integer;
  v_first jsonb;
  v_second jsonb;
  v_date_before date;
  v_row record;
  v_row2 record;
  v_outbox integer;
  v_assigned integer;
begin
  insert into public.orders (order_no, user_id, subtotal, total_amount, status, fulfillment_method)
    values ('TEST24-PP', 2, 10, 10, 'awaiting_payment', 'pickup')
    returning id into v_id;

  select pickup_date into v_date_before from public.orders where id = v_id;
  if v_date_before is not null then
    raise exception 'TEST24 FAILED: pickup_date set before payment';
  end if;

  v_first := public.svc_mark_order_paid(v_id, null);

  select status, pickup_date, pickup_code into v_row from public.orders where id = v_id;
  if v_row.status <> 'paid' then
    raise exception 'TEST24 FAILED: status after svc_mark_order_paid = %', v_row.status;
  end if;
  if v_row.pickup_date is null or v_row.pickup_code !~ '^[0-9]{4}$' then
    raise exception 'TEST24 FAILED: pickup date/code not set after payment (% / %)', v_row.pickup_date, v_row.pickup_code;
  end if;

  select count(*) into v_outbox from public.notification_outbox
    where user_id = 2 and kind = 'payment_confirmed' and dedupe_key = 'paid:' || v_id::text;
  if v_outbox <> 1 then
    raise exception 'TEST24 FAILED: expected 1 payment_confirmed outbox row, got %', v_outbox;
  end if;

  -- second call: idempotent, same date/code, no second notification, no second assignment
  v_second := public.svc_mark_order_paid(v_id, null);
  select status, pickup_date, pickup_code into v_row2 from public.orders where id = v_id;
  if v_row2.pickup_date is distinct from v_row.pickup_date or v_row2.pickup_code is distinct from v_row.pickup_code then
    raise exception 'TEST24 FAILED: second svc_mark_order_paid changed date/code';
  end if;
  if (v_second->>'pickup_date') is distinct from (v_first->>'pickup_date') then
    raise exception 'TEST24 FAILED: second call returned a different pickup_date';
  end if;

  select count(*) into v_outbox from public.notification_outbox
    where user_id = 2 and kind = 'payment_confirmed' and dedupe_key = 'paid:' || v_id::text;
  if v_outbox <> 1 then
    raise exception 'TEST24 FAILED: second call created a second notification (count %)', v_outbox;
  end if;

  select count(*) into v_assigned from public.pickup_events
    where order_id = v_id and event = 'assigned';
  if v_assigned <> 1 then
    raise exception 'TEST24 FAILED: expected 1 assigned event, got %', v_assigned;
  end if;

  raise notice 'TEST24 PASSED: svc_mark_order_paid sets pickup date/code once, sends payment_confirmed once, idempotent on repeat';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 20c (C8/BF-1): free orders (total 0) may be cancelled from ready /
-- unclaimed / shipped; paid orders with money may not
-- ----------------------------------------------------------------------------
reset role;
do $$
declare
  v_free_ready integer;
  v_free_ship integer;
  v_paid_ready integer;
  v_msg text;
begin
  insert into public.orders (order_no, user_id, subtotal, total_amount, status, fulfillment_method, payment_method)
    values ('TEST20C-FREE-R', 2, 10, 0, 'ready_for_pickup', 'pickup', 'free') returning id into v_free_ready;
  insert into public.orders (order_no, user_id, subtotal, total_amount, status, fulfillment_method, payment_method)
    values ('TEST20C-FREE-S', 2, 10, 0, 'shipped', 'shipping', 'free') returning id into v_free_ship;
  insert into public.orders (order_no, user_id, subtotal, total_amount, status, fulfillment_method, payment_method)
    values ('TEST20C-PAID-R', 2, 10, 10, 'ready_for_pickup', 'pickup', 'wallet') returning id into v_paid_ready;

  update public.orders set status = 'cancelled' where id = v_free_ready;
  update public.orders set status = 'cancelled' where id = v_free_ship;
  if (select status from public.orders where id = v_free_ready) <> 'cancelled'
     or (select status from public.orders where id = v_free_ship) <> 'cancelled' then
    raise exception 'TEST20c FAILED: free orders were not cancelled';
  end if;

  v_msg := null;
  begin
    update public.orders set status = 'cancelled' where id = v_paid_ready;
  exception when others then
    v_msg := sqlerrm;
  end;
  if v_msg is distinct from 'INVALID_STATE' then
    raise exception 'TEST20c FAILED: paid ready_for_pickup -> cancelled gave % (expected INVALID_STATE)', v_msg;
  end if;

  raise notice 'TEST20c PASSED: total 0 orders cancel from ready_for_pickup/shipped; paid orders still blocked';
end;
$$;

-- ----------------------------------------------------------------------------
-- Restore settings touched by this file
-- ----------------------------------------------------------------------------
reset role;
update public.system_settings
   set daily_order_cap = null,
       pickup_enabled = true
 where id = 1;
delete from public.closed_dates where reason like 'TEST%';
