-- ============================================================================
-- smoke_v3_01_settings.sql — BE-1 tests 1–6 (DESIGN-V3 F.3)
-- Roles/claims are switched with `execute 'set role …'` and set_config(), the
-- same mechanism smoke.sql uses. Every test starts with `reset role`.
--   user 1 Peak (admin, session aaaaaaaa-1111-…)
--   user 2 Peak4567 (buyer, session aaaaaaaa-2222-…)
--   user 4 staff1 (staff, session aaaaaaaa-4444-…)  — from smoke_v3_00_fixtures
-- ============================================================================

-- ----------------------------------------------------------------------------
-- TEST 1: admin_set_user_level — staff assignment, FORBIDDEN, CANNOT_DEMOTE_SELF,
--         VALIDATION_ERROR
-- ----------------------------------------------------------------------------
reset role;

do $$
declare
  v_res jsonb;
  v_msg text;
  v_level text;
begin
  -- admin (user 1) assigns staff
  execute 'set role authenticated';
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"11111111-1111-1111-1111-111111111111","session_id":"aaaaaaaa-1111-1111-1111-111111111111"}', false);
  v_res := public.admin_set_user_level(4, 'staff');
  if v_res is distinct from jsonb_build_object('id', 4, 'level', 'staff') then
    execute 'reset role';
    raise exception 'TEST1 FAILED: admin_set_user_level(4,staff) returned %', v_res;
  end if;

  -- invalid level -> VALIDATION_ERROR
  v_msg := null;
  begin
    perform public.admin_set_user_level(4, 'x');
  exception when others then
    v_msg := sqlerrm;
  end;
  if v_msg is distinct from 'VALIDATION_ERROR' then
    execute 'reset role';
    raise exception 'TEST1 FAILED: level x returned % (expected VALIDATION_ERROR)', v_msg;
  end if;

  -- admin demotes self -> CANNOT_DEMOTE_SELF
  v_msg := null;
  begin
    perform public.admin_set_user_level(1, 'user');
  exception when others then
    v_msg := sqlerrm;
  end;
  if v_msg is distinct from 'CANNOT_DEMOTE_SELF' then
    execute 'reset role';
    raise exception 'TEST1 FAILED: admin self-demotion returned % (expected CANNOT_DEMOTE_SELF)', v_msg;
  end if;

  -- buyer (user 2) -> FORBIDDEN
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaaa-2222-2222-2222-222222222222"}', false);
  v_msg := null;
  begin
    perform public.admin_set_user_level(4, 'user');
  exception when others then
    v_msg := sqlerrm;
  end;
  if v_msg is distinct from 'FORBIDDEN' then
    execute 'reset role';
    raise exception 'TEST1 FAILED: buyer call returned % (expected FORBIDDEN)', v_msg;
  end if;

  execute 'reset role';
  select u.level::text into v_level from public.users u where u.id = 4;
  if v_level is distinct from 'staff' then
    raise exception 'TEST1 FAILED: user 4 level is % after the tests (expected staff)', v_level;
  end if;
  raise notice 'TEST1 PASSED: admin assigns staff; buyer FORBIDDEN; self-demotion CANNOT_DEMOTE_SELF; level x VALIDATION_ERROR';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 2: app.is_onsite_staff() — true for staff and admin; false for buyer and
--         for a session that has no 2FA row
-- ----------------------------------------------------------------------------
reset role;

do $$
declare
  v_staff boolean;
  v_admin boolean;
  v_buyer boolean;
  v_no_2fa boolean;
begin
  execute 'set role authenticated';

  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"44444444-4444-4444-4444-444444444444","session_id":"aaaaaaaa-4444-4444-4444-444444444444"}', false);
  v_staff := app.is_onsite_staff();

  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"11111111-1111-1111-1111-111111111111","session_id":"aaaaaaaa-1111-1111-1111-111111111111"}', false);
  v_admin := app.is_onsite_staff();

  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaaa-2222-2222-2222-222222222222"}', false);
  v_buyer := app.is_onsite_staff();

  -- staff user, but the session has no 2FA row -> treated as anonymous
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"44444444-4444-4444-4444-444444444444","session_id":"bbbbbbbb-4444-4444-4444-444444444444"}', false);
  v_no_2fa := app.is_onsite_staff();

  execute 'reset role';

  if v_staff is not true then
    raise exception 'TEST2 FAILED: is_onsite_staff() false for staff1';
  end if;
  if v_admin is not true then
    raise exception 'TEST2 FAILED: is_onsite_staff() false for admin';
  end if;
  if v_buyer is true then
    raise exception 'TEST2 FAILED: is_onsite_staff() true for buyer';
  end if;
  if v_no_2fa is true then
    raise exception 'TEST2 FAILED: is_onsite_staff() true for a session without 2FA';
  end if;
  raise notice 'TEST2 PASSED: is_onsite_staff() true for staff/admin, false for buyer and non-2FA session';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 3: get_public_settings() as anon — V3 keys present, V2 keys kept,
--         refund_window_days = ceil(hours/24), no secret-like keys
--         (needs M2 for the `legal` key; skipped with a notice otherwise)
-- ----------------------------------------------------------------------------
reset role;

do $$
declare
  s jsonb;
begin
  if to_regprocedure('app.current_legal_version(text)') is null then
    raise notice 'TEST3 SKIPPED: app.current_legal_version absent (M2 legal_consent not applied)';
    return;
  end if;

  execute 'set role anon';
  perform set_config('request.jwt.claims', '{"role":"anon"}', false);
  s := public.get_public_settings();
  execute 'reset role';

  if not (s ? 'fulfillment' and s ? 'legal' and s ? 'orders_paused' and s ? 'refund_window_hours') then
    raise exception 'TEST3 FAILED: get_public_settings missing V3 keys: %', s;
  end if;

  -- V2 keys must still be there
  if not (s ? 'is_maintenance_mode' and s ? 'allow_new_registrations' and s ? 'image_limit'
          and s ? 'payment' and s ? 'refund_window_days' and s ? 'ai_chat_enabled' and s ? 'version') then
    raise exception 'TEST3 FAILED: get_public_settings lost a V2 key: %', s;
  end if;

  if (s->>'refund_window_days')::int
     <> ceil((s->>'refund_window_hours')::numeric / 24.0)::int then
    raise exception 'TEST3 FAILED: refund_window_days % does not equal ceil(hours/24) for hours %',
      s->>'refund_window_days', s->>'refund_window_hours';
  end if;

  if s::text ~* '"[a-z0-9_]*(secret|key|token|password)[a-z0-9_]*"\s*:' then
    raise exception 'TEST3 FAILED: get_public_settings exposes a secret-like key: %', s;
  end if;

  if not (s->'fulfillment' ? 'pickup_location' and s->'fulfillment' ? 'order_cutoff_time'
          and s->'legal' ? 'terms' and s->'legal' ? 'seller_mou') then
    raise exception 'TEST3 FAILED: fulfillment/legal sub-keys incomplete: %', s;
  end if;

  raise notice 'TEST3 PASSED: anon get_public_settings has V3 + V2 keys, refund_window_days = ceil(hours/24), no secret-like keys';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 4: closed dates — admin set/remove, buyer FORBIDDEN, past date
--         DATE_INVALID, anon list OK, is_open_day: weekend + closed date rules
-- ----------------------------------------------------------------------------
reset role;

do $$
declare
  v_today date := app.bkk_today();
  v_hol date;
  v_sat date;
  v_res jsonb;
  v_list jsonb;
  v_msg text;
begin
  -- a weekday at least 3 days ahead, and the next Saturday on/after today
  v_hol := v_today + 3;
  while extract(isodow from v_hol) > 5 loop
    v_hol := v_hol + 1;
  end loop;
  v_sat := v_today + ((6 - extract(isodow from v_today)::int + 7) % 7);

  -- admin sets a closed date
  execute 'set role authenticated';
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"11111111-1111-1111-1111-111111111111","session_id":"aaaaaaaa-1111-1111-1111-111111111111"}', false);
  v_res := public.admin_set_closed_date(v_hol, 'ทดสอบวันหยุด (TEST4)');
  if v_res->>'closed_date' is distinct from to_char(v_hol, 'YYYY-MM-DD') then
    execute 'reset role';
    raise exception 'TEST4 FAILED: admin_set_closed_date returned %', v_res;
  end if;

  -- admin: past date -> DATE_INVALID
  v_msg := null;
  begin
    perform public.admin_set_closed_date(v_today - 1, 'ย้อนหลัง');
  exception when others then
    v_msg := sqlerrm;
  end;
  if v_msg is distinct from 'DATE_INVALID' then
    execute 'reset role';
    raise exception 'TEST4 FAILED: past closed date returned % (expected DATE_INVALID)', v_msg;
  end if;

  -- buyer: set and remove -> FORBIDDEN
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaaa-2222-2222-2222-222222222222"}', false);
  v_msg := null;
  begin
    perform public.admin_set_closed_date(v_hol + 1, 'ผู้ซื้อ');
  exception when others then
    v_msg := sqlerrm;
  end;
  if v_msg is distinct from 'FORBIDDEN' then
    execute 'reset role';
    raise exception 'TEST4 FAILED: buyer admin_set_closed_date returned % (expected FORBIDDEN)', v_msg;
  end if;
  v_msg := null;
  begin
    perform public.admin_remove_closed_date(v_hol);
  exception when others then
    v_msg := sqlerrm;
  end;
  if v_msg is distinct from 'FORBIDDEN' then
    execute 'reset role';
    raise exception 'TEST4 FAILED: buyer admin_remove_closed_date returned % (expected FORBIDDEN)', v_msg;
  end if;

  -- anon can list the closed date
  execute 'set role anon';
  perform set_config('request.jwt.claims', '{"role":"anon"}', false);
  v_list := public.list_closed_dates(v_hol, v_hol);
  execute 'reset role';
  if jsonb_array_length(v_list) <> 1 or v_list->0->>'closed_date' <> to_char(v_hol, 'YYYY-MM-DD') then
    raise exception 'TEST4 FAILED: anon list_closed_dates returned %', v_list;
  end if;

  -- is_open_day: closed date is closed; Saturday closed while weekends_closed
  if app.is_open_day(v_hol) then
    raise exception 'TEST4 FAILED: closed date % reported open', v_hol;
  end if;
  if app.is_open_day(v_sat) then
    raise exception 'TEST4 FAILED: Saturday % reported open while weekends_closed=true', v_sat;
  end if;

  -- switch weekends off -> Saturday open
  update public.system_settings set weekends_closed = false where id = 1;
  if not app.is_open_day(v_sat) then
    raise exception 'TEST4 FAILED: Saturday % still closed after weekends_closed=false', v_sat;
  end if;
  update public.system_settings set weekends_closed = true where id = 1;

  -- admin removes the closed date (twice: second time removed=false)
  execute 'set role authenticated';
  perform set_config('request.jwt.claims', '{"role":"authenticated","sub":"11111111-1111-1111-1111-111111111111","session_id":"aaaaaaaa-1111-1111-1111-111111111111"}', false);
  v_res := public.admin_remove_closed_date(v_hol);
  if (v_res->>'removed')::boolean is not true then
    execute 'reset role';
    raise exception 'TEST4 FAILED: admin_remove_closed_date first call returned %', v_res;
  end if;
  v_res := public.admin_remove_closed_date(v_hol);
  execute 'reset role';
  if (v_res->>'removed')::boolean is not false then
    raise exception 'TEST4 FAILED: admin_remove_closed_date second call returned %', v_res;
  end if;
  if not app.is_open_day(v_hol) then
    raise exception 'TEST4 FAILED: weekday % still closed after removal', v_hol;
  end if;

  raise notice 'TEST4 PASSED: closed dates admin set/remove, buyer FORBIDDEN, past DATE_INVALID, anon list OK, is_open_day rules';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 5: system_settings CHECK constraints (B.6)
-- ----------------------------------------------------------------------------
reset role;

do $$
declare
  v_hit boolean;
begin
  -- both fulfilment methods off
  v_hit := false;
  begin
    update public.system_settings set pickup_enabled = false, shipping_enabled = false where id = 1;
  exception when check_violation then
    v_hit := true;
  end;
  if not v_hit then
    raise exception 'TEST5 FAILED: pickup_enabled=false and shipping_enabled=false accepted';
  end if;

  -- deadline must be later than start
  v_hit := false;
  begin
    update public.system_settings set pickup_deadline_time = '15:30', pickup_start_time = '15:30' where id = 1;
  exception when check_violation then
    v_hit := true;
  end;
  if not v_hit then
    raise exception 'TEST5 FAILED: pickup_deadline_time <= pickup_start_time accepted';
  end if;

  -- daily cap 0 is not allowed (NULL or 1..5000)
  v_hit := false;
  begin
    update public.system_settings set daily_order_cap = 0 where id = 1;
  exception when check_violation then
    v_hit := true;
  end;
  if not v_hit then
    raise exception 'TEST5 FAILED: daily_order_cap = 0 accepted';
  end if;

  -- refund window must be at least 1 hour
  v_hit := false;
  begin
    update public.system_settings set refund_window_hours = 0 where id = 1;
  exception when check_violation then
    v_hit := true;
  end;
  if not v_hit then
    raise exception 'TEST5 FAILED: refund_window_hours = 0 accepted';
  end if;

  raise notice 'TEST5 PASSED: CHECKs reject both-fulfilment-off, deadline <= start, daily_order_cap = 0, refund_window_hours = 0';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 6: cron jobs of M12 are scheduled
-- ----------------------------------------------------------------------------
reset role;

do $$
declare
  v_cnt integer;
  v_bad integer;
begin
  select count(*) into v_cnt
  from cron.job
  where jobname in ('plk_close_pickup_day', 'plk_pickup_reminders', 'plk_push_dispatch', 'plk_cleanup_v3');

  if v_cnt <> 4 then
    raise exception 'TEST6 FAILED: expected 4 V3 cron jobs scheduled, found %', v_cnt;
  end if;

  select count(*) into v_bad
  from cron.job
  where (jobname = 'plk_close_pickup_day' and schedule <> '*/5 * * * *')
     or (jobname = 'plk_pickup_reminders' and schedule <> '*/5 * * * *')
     or (jobname = 'plk_push_dispatch' and schedule <> '* * * * *')
     or (jobname = 'plk_cleanup_v3' and schedule <> '37 3 * * *');

  if v_bad <> 0 then
    raise exception 'TEST6 FAILED: a V3 cron job has an unexpected schedule';
  end if;

  raise notice 'TEST6 PASSED: cron.job contains plk_close_pickup_day, plk_pickup_reminders, plk_push_dispatch, plk_cleanup_v3';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST 7 (B2): anon cannot read closed_dates.created_by; can read closed_date, reason
-- ----------------------------------------------------------------------------
reset role;

do $$
declare
  v_hol date := app.bkk_today() + 5;
  v_msg text;
  v_cnt integer;
begin
  -- seed one closed date as superuser (created_by = admin 1)
  insert into public.closed_dates (closed_date, reason, created_by)
  values (v_hol, 'TEST7 column grant', 1)
  on conflict (closed_date) do update set reason = excluded.reason, created_by = excluded.created_by;

  execute 'set role anon';
  perform set_config('request.jwt.claims', '{"role":"anon"}', false);

  v_msg := null;
  begin
    perform created_by from public.closed_dates limit 1;
  exception when others then
    v_msg := sqlerrm;
  end;

  execute 'reset role';
  if v_msg is null then
    raise exception 'TEST7 FAILED: anon could read closed_dates.created_by';
  end if;
  if position('permission denied' in v_msg) = 0 then
    raise exception 'TEST7 FAILED: anon created_by read raised % (expected permission denied)', v_msg;
  end if;

  -- anon can still read the public columns
  execute 'set role anon';
  perform set_config('request.jwt.claims', '{"role":"anon"}', false);
  select count(*) into v_cnt from (select closed_date, reason from public.closed_dates where closed_date = v_hol) s;
  execute 'reset role';
  if v_cnt <> 1 then
    raise exception 'TEST7 FAILED: anon cannot read closed_date/reason (count %)', v_cnt;
  end if;

  delete from public.closed_dates where closed_date = v_hol;
  raise notice 'TEST7 PASSED: anon reads closed_date/reason only; created_by raises permission denied';
end;
$$;

reset role;
