-- ============================================================================
-- smoke_v3_04_push.sql — V3 BE-10 (push outbox + dispatcher) tests 14–16
-- DESIGN-V3.md F.3. Runs after smoke.sql and smoke_v3_00_fixtures.sql.
-- Assumes users 1 (admin, no tokens), 2 (buyer) and 3 (seller) exist with
-- 2FA sessions (see smoke.sql seed). The harness runs this file as ONE
-- transaction, so now() is identical across statements; the token-cap
-- eviction below relies on the id tie-break (documented in the migration).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- TEST 14: register_push_token / unregister_push_token
-- ----------------------------------------------------------------------------
reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaaa-2222-2222-2222-222222222222"}', false);

do $$
declare
  v_err text;
begin
  -- too short
  v_err := null;
  begin
    perform public.register_push_token('short', 'android');
  exception when others then
    v_err := sqlerrm;
  end;
  if v_err is distinct from 'TOKEN_INVALID' then
    raise exception 'TEST14 FAILED: short token gave % (expected TOKEN_INVALID)', v_err;
  end if;

  -- contains whitespace
  v_err := null;
  begin
    perform public.register_push_token('fcm test token with spaces 0001', 'android');
  exception when others then
    v_err := sqlerrm;
  end;
  if v_err is distinct from 'TOKEN_INVALID' then
    raise exception 'TEST14 FAILED: whitespace token gave % (expected TOKEN_INVALID)', v_err;
  end if;

  -- bad platform
  v_err := null;
  begin
    perform public.register_push_token('fcm-test-token-u2-badplat-0001', 'web');
  exception when others then
    v_err := sqlerrm;
  end;
  if v_err is distinct from 'VALIDATION_ERROR' then
    raise exception 'TEST14 FAILED: bad platform gave % (expected VALIDATION_ERROR)', v_err;
  end if;

  -- 10 batch tokens, then the moving token (11th: evicts batch-01), then batch-11 (evicts batch-02)
  for i in 1..10 loop
    perform public.register_push_token('fcm-test-token-u2-batch-' || lpad(i::text, 2, '0'), 'android');
  end loop;
  perform public.register_push_token('fcm-test-token-u2-moving-0001', 'android');
  perform public.register_push_token('fcm-test-token-u2-batch-11', 'android');
end;
$$;

reset role;
do $$
declare
  v_owner integer;
  v_cnt integer;
  v_batch01 integer;
  v_batch11 integer;
begin
  select count(*) into v_cnt from public.push_tokens where user_id = 2;
  if v_cnt <> 10 then
    raise exception 'TEST14 FAILED: buyer has % tokens after 12 registrations (expected 10 cap)', v_cnt;
  end if;

  select count(*) into v_batch01 from public.push_tokens where token = 'fcm-test-token-u2-batch-01';
  select count(*) into v_batch11 from public.push_tokens where token = 'fcm-test-token-u2-batch-11';
  if v_batch01 <> 0 then
    raise exception 'TEST14 FAILED: oldest token (batch-01) was not evicted';
  end if;
  if v_batch11 <> 1 then
    raise exception 'TEST14 FAILED: newest token (batch-11) missing';
  end if;

  select user_id into v_owner from public.push_tokens where token = 'fcm-test-token-u2-moving-0001';
  if v_owner is distinct from 2 then
    raise exception 'TEST14 FAILED: moving token owner before move = % (expected 2)', v_owner;
  end if;
  raise notice 'TEST14 step A PASSED: validation, 10-token cap evicts oldest';
end;
$$;

-- seller (user 3) registers the same token -> it moves to user 3
reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"33333333-3333-3333-3333-333333333333","session_id":"aaaaaaaa-3333-3333-3333-333333333333"}', false);

do $$
declare
  v_res jsonb;
begin
  v_res := public.register_push_token('fcm-test-token-u2-moving-0001', 'android');
  if (v_res ->> 'registered')::boolean is not true then
    raise exception 'TEST14 FAILED: register by seller did not return registered=true';
  end if;

  -- seller tries to unregister a buyer's token: must not remove it
  v_res := public.unregister_push_token('fcm-test-token-u2-batch-11');
  if (v_res ->> 'removed')::boolean is not false then
    raise exception 'TEST14 FAILED: seller removed a token it does not own';
  end if;
end;
$$;

reset role;
do $$
declare
  v_owner integer;
  v_buyer_b11 integer;
begin
  select user_id into v_owner from public.push_tokens where token = 'fcm-test-token-u2-moving-0001';
  if v_owner is distinct from 3 then
    raise exception 'TEST14 FAILED: moved token owner = % (expected 3)', v_owner;
  end if;
  select count(*) into v_buyer_b11 from public.push_tokens
   where user_id = 2 and token = 'fcm-test-token-u2-batch-11';
  if v_buyer_b11 <> 1 then
    raise exception 'TEST14 FAILED: buyer token was removed by seller unregister';
  end if;
  raise notice 'TEST14 step B PASSED: token moved to seller; seller cannot remove buyer token';
end;
$$;

-- buyer unregisters own token
reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaaa-2222-2222-2222-222222222222"}', false);

do $$
declare
  v_res jsonb;
begin
  v_res := public.unregister_push_token('fcm-test-token-u2-batch-11');
  if (v_res ->> 'removed')::boolean is not true then
    raise exception 'TEST14 FAILED: buyer could not unregister own token';
  end if;
end;
$$;

reset role;
do $$
declare
  v_cnt integer;
begin
  -- buyer had 9 after the move (batch-03..batch-11), unregister removed one
  select count(*) into v_cnt from public.push_tokens where user_id = 2;
  if v_cnt <> 8 then
    raise exception 'TEST14 FAILED: buyer token count after unregister = % (expected 8)', v_cnt;
  end if;
  raise notice 'TEST14 PASSED: token validation, 10-token cap, move between accounts, own-only unregister';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 15: enqueue (dedupe, never raises), RLS on outbox, claim / report / stale reset
-- ----------------------------------------------------------------------------
reset role;
do $$
declare
  v_cnt integer;
  v_data jsonb;
begin
  -- same dedupe key twice -> one row
  perform app.enqueue_notification(2, 'payment_confirmed', 'ชำระเงินสำเร็จ', 'ทดสอบ',
    '{"route":"/order/track/1","order_id":5}'::jsonb, 'test15:paid:2');
  perform app.enqueue_notification(2, 'payment_confirmed', 'ชำระเงินสำเร็จ', 'ทดสอบ ซ้ำ',
    '{"route":"/order/track/1","order_id":5}'::jsonb, 'test15:paid:2');

  select count(*) into v_cnt from public.notification_outbox where dedupe_key = 'test15:paid:2';
  if v_cnt <> 1 then
    raise exception 'TEST15 FAILED: dedupe_key produced % rows (expected 1)', v_cnt;
  end if;

  -- non-string data value is coerced to a string
  select data into v_data from public.notification_outbox where dedupe_key = 'test15:paid:2';
  if jsonb_typeof(v_data -> 'order_id') <> 'string' or (v_data ->> 'order_id') <> '5' then
    raise exception 'TEST15 FAILED: data.order_id not coerced to string: %', v_data;
  end if;

  -- invalid kind must not raise (enqueue never raises)
  perform app.enqueue_notification(2, 'bogus_kind', 'T15-BOGUS', 'x', '{}'::jsonb, null);
  select count(*) into v_cnt from public.notification_outbox where title = 'T15-BOGUS';
  if v_cnt <> 0 then
    raise exception 'TEST15 FAILED: invalid kind inserted a row';
  end if;

  -- seller (has a token) and admin user 1 (no token)
  perform app.enqueue_notification(3, 'order_ready', 'สินค้าพร้อมรับแล้ว', 'ทดสอบ',
    '{"route":"/order/track/1","order_id":"1"}'::jsonb, 'test15:ready:3');
  perform app.enqueue_notification(1, 'refund_decided', 'T15-NOTOKEN', 'ทดสอบ',
    '{"route":"/order/track/1","order_id":"1"}'::jsonb, 'test15:notoken:1');

  raise notice 'TEST15 step A PASSED: dedupe, string coercion, never-raise enqueue';
end;
$$;

-- buyer sees only own outbox rows
reset role;
set role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaaa-2222-2222-2222-222222222222"}', false);

do $$
declare
  v_other integer;
  v_own integer;
begin
  select count(*) into v_other from public.notification_outbox where user_id <> 2;
  select count(*) into v_own from public.notification_outbox where user_id = 2;
  if v_other <> 0 then
    raise exception 'TEST15 FAILED: buyer can see % outbox rows of other users', v_other;
  end if;
  if v_own < 1 then
    raise exception 'TEST15 FAILED: buyer cannot see own outbox rows';
  end if;
end;
$$;

-- only service_role may claim
do $$
declare
  v_denied boolean := false;
begin
  begin
    perform public.svc_outbox_claim(10);
  exception when insufficient_privilege then
    v_denied := true;
  end;
  if not v_denied then
    raise exception 'TEST15 FAILED: authenticated user could call svc_outbox_claim';
  end if;
end;
$$;

-- claim as service_role
reset role;
set role service_role;

do $$
declare
  v_claim jsonb;
  v_item jsonb;
  v_paid_id bigint;
  v_ready_id bigint;
  v_notoken_id bigint;
  v_status text;
  v_last_error text;
  v_attempts integer;
  v_buyer_tokens integer;
  v_found_paid boolean := false;
  v_found_ready boolean := false;
begin
  v_claim := public.svc_outbox_claim(200);

  select id into v_paid_id from public.notification_outbox where dedupe_key = 'test15:paid:2';
  select id into v_ready_id from public.notification_outbox where dedupe_key = 'test15:ready:3';
  select id into v_notoken_id from public.notification_outbox where dedupe_key = 'test15:notoken:1';

  for v_item in select value from jsonb_array_elements(v_claim) loop
    if (v_item ->> 'outbox_id')::bigint = v_paid_id then
      v_found_paid := true;
      select count(*) into v_buyer_tokens from public.push_tokens where user_id = 2;
      if jsonb_array_length(v_item -> 'tokens') <> v_buyer_tokens then
        raise exception 'TEST15 FAILED: claimed buyer tokens = % (expected %)',
          jsonb_array_length(v_item -> 'tokens'), v_buyer_tokens;
      end if;
    end if;
    if (v_item ->> 'outbox_id')::bigint = v_ready_id then
      v_found_ready := true;
    end if;
    if (v_item ->> 'outbox_id')::bigint = v_notoken_id then
      raise exception 'TEST15 FAILED: row for user without tokens was claimed';
    end if;
  end loop;

  if not v_found_paid or not v_found_ready then
    raise exception 'TEST15 FAILED: claim did not return buyer/seller rows';
  end if;

  select status, attempts into v_status, v_attempts from public.notification_outbox where id = v_paid_id;
  if v_status <> 'sending' or v_attempts <> 1 then
    raise exception 'TEST15 FAILED: claimed row status = % attempts = % (expected sending / 1)', v_status, v_attempts;
  end if;

  select status, last_error into v_status, v_last_error from public.notification_outbox where id = v_notoken_id;
  if v_status <> 'skipped' or v_last_error <> 'NO_TOKEN' then
    raise exception 'TEST15 FAILED: no-token row = % / % (expected skipped / NO_TOKEN)', v_status, v_last_error;
  end if;

  raise notice 'TEST15 step B PASSED: claim returns tokens, marks sending, skips no-token user';
end;
$$;

-- report: retry for buyer, sent + invalid token removal for seller
do $$
declare
  v_paid_id bigint;
  v_ready_id bigint;
  v_seller_token_id bigint;
  v_res jsonb;
  v_status text;
  v_sent_at timestamptz;
  v_later boolean;
begin
  select id into v_paid_id from public.notification_outbox where dedupe_key = 'test15:paid:2';
  select id into v_ready_id from public.notification_outbox where dedupe_key = 'test15:ready:3';
  select id into v_seller_token_id from public.push_tokens where user_id = 3 limit 1;

  v_res := public.svc_outbox_report(jsonb_build_array(
    jsonb_build_object('outbox_id', v_paid_id, 'status', 'retry', 'error', 'FCM_HTTP_503'),
    jsonb_build_object('outbox_id', v_ready_id, 'status', 'sent',
                       'invalid_token_ids', jsonb_build_array(v_seller_token_id))
  ));
  if (v_res ->> 'updated')::int <> 2 then
    raise exception 'TEST15 FAILED: report updated = % (expected 2)', v_res ->> 'updated';
  end if;

  select status, next_attempt_at > now() into v_status, v_later
    from public.notification_outbox where id = v_paid_id;
  if v_status <> 'queued' or not v_later then
    raise exception 'TEST15 FAILED: retry row status = % later = % (expected queued + future next_attempt_at)',
      v_status, v_later;
  end if;

  select status, sent_at into v_status, v_sent_at from public.notification_outbox where id = v_ready_id;
  if v_status <> 'sent' or v_sent_at is null then
    raise exception 'TEST15 FAILED: sent row status = % sent_at = %', v_status, v_sent_at;
  end if;

  if exists (select 1 from public.push_tokens where id = v_seller_token_id) then
    raise exception 'TEST15 FAILED: invalid token was not removed';
  end if;

  -- 5th attempt: retry must become failed
  update public.notification_outbox set status = 'sending', attempts = 5 where id = v_paid_id;
  v_res := public.svc_outbox_report(jsonb_build_array(
    jsonb_build_object('outbox_id', v_paid_id, 'status', 'retry', 'error', 'FCM_HTTP_503')
  ));
  select status into v_status from public.notification_outbox where id = v_paid_id;
  if v_status <> 'failed' then
    raise exception 'TEST15 FAILED: 5th retry status = % (expected failed)', v_status;
  end if;

  raise notice 'TEST15 step C PASSED: retry scheduling, sent, invalid token removal, 5th attempt failed';
end;
$$;

-- stale 'sending' rows (worker died) are returned to queued and re-claimed
reset role;
do $$
begin
  perform app.enqueue_notification(2, 'pickup_reminder', 'ใกล้หมดเวลารับสินค้า', 'ทดสอบ',
    '{"route":"/order/track/1","order_id":"1"}'::jsonb, 'test15:stale:2');
end;
$$;

set role service_role;

do $$
declare
  v_id bigint;
  v_claim jsonb;
  v_attempts integer;
begin
  select id into v_id from public.notification_outbox where dedupe_key = 'test15:stale:2';

  v_claim := public.svc_outbox_claim(200);
  if not exists (select 1 from jsonb_array_elements(v_claim) x where (x.value ->> 'outbox_id')::bigint = v_id) then
    raise exception 'TEST15 FAILED: stale-test row not claimed on first claim';
  end if;

  -- simulate a dead worker: row has been 'sending' for 10 minutes
  update public.notification_outbox set next_attempt_at = now() - interval '10 minutes' where id = v_id;

  v_claim := public.svc_outbox_claim(200);
  if not exists (select 1 from jsonb_array_elements(v_claim) x where (x.value ->> 'outbox_id')::bigint = v_id) then
    raise exception 'TEST15 FAILED: stale sending row was not re-claimed';
  end if;
  select attempts into v_attempts from public.notification_outbox where id = v_id;
  if v_attempts <> 2 then
    raise exception 'TEST15 FAILED: attempts after stale re-claim = % (expected 2)', v_attempts;
  end if;
end;
$$;

-- cleanup returns counts (service_role)
do $$
declare
  v_res jsonb;
begin
  v_res := public.svc_outbox_cleanup();
  if v_res is null or v_res ->> 'expired' is null or v_res ->> 'deleted_tokens' is null then
    raise exception 'TEST15 FAILED: svc_outbox_cleanup returned %', v_res;
  end if;
end;
$$;

reset role;
do $$
begin
  raise notice 'TEST15 PASSED: dedupe, RLS own-only, service-only claim, skip no-token, report/retry/failed, stale reclaim';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 16: shipment trigger enqueues on insert and on notifying status changes
-- ----------------------------------------------------------------------------
reset role;
do $$
declare
  v_order integer;
  v_ship bigint;
  v_cnt integer;
  v_route text;
begin
  insert into public.orders (order_no, user_id, subtotal, total_amount, status, shipping_address)
  values ('ORD-V3-PUSH-16', 2, 100, 100, 'paid', 'ทดสอบ')
  returning id into v_order;

  select count(*) into v_cnt from public.notification_outbox
   where kind = 'shipment_update' and data ->> 'order_id' = v_order::text;
  if v_cnt <> 0 then
    raise exception 'TEST16 FAILED: order insert itself enqueued % shipment rows', v_cnt;
  end if;

  insert into public.shipments (order_id, shop_id, carrier_code, tracking_no)
  values (v_order, null, 'kerry', 'KRY-PUSH-16')
  returning id into v_ship;

  select count(*) into v_cnt from public.notification_outbox
   where kind = 'shipment_update' and data ->> 'order_id' = v_order::text and user_id = 2;
  if v_cnt <> 1 then
    raise exception 'TEST16 FAILED: shipment insert enqueued % rows (expected 1)', v_cnt;
  end if;

  update public.shipments set status = 'in_transit' where id = v_ship;
  select count(*) into v_cnt from public.notification_outbox
   where kind = 'shipment_update' and data ->> 'order_id' = v_order::text and user_id = 2;
  if v_cnt <> 2 then
    raise exception 'TEST16 FAILED: in_transit update total rows = % (expected 2)', v_cnt;
  end if;

  update public.shipments set status = 'pending' where id = v_ship;
  update public.shipments set status = 'unknown' where id = v_ship;
  update public.shipments set status = 'info_received' where id = v_ship;
  select count(*) into v_cnt from public.notification_outbox
   where kind = 'shipment_update' and data ->> 'order_id' = v_order::text and user_id = 2;
  if v_cnt <> 2 then
    raise exception 'TEST16 FAILED: pending/unknown/info_received enqueued rows, total = % (expected 2)', v_cnt;
  end if;

  select data ->> 'route' into v_route from public.notification_outbox
   where dedupe_key = 'shipment:' || v_ship::text || ':in_transit';
  if v_route is distinct from ('/order/track/' || v_order::text) then
    raise exception 'TEST16 FAILED: shipment route = %', v_route;
  end if;

  raise notice 'TEST16 PASSED: shipment trigger enqueues on insert and in_transit only, route set';
end;
$$;
