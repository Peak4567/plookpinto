-- ============================================================================
-- smoke_v3_14_inbox.sql — in-app inbox + admin announcements (DESIGN-NOTIFICATIONS E)
--
-- Fixtures (smoke.sql / 01b / smoke_v3_00):
--   user 1 admin, owns shop 2 (approved), auth 1111…, session aaaaaaaa-1111-…
--   user 2 buyer (no shop), auth 2222…, session aaaaaaaa-2222-…
--   user 3 seller, owns shop 3 (approved), auth 3333…, session aaaaaaaa-3333-…
--   user 4 staff, auth 4444…, session aaaaaaaa-4444-…
--   user 9911 is created here (new account, for the 30-day broadcast rule)
--
-- Every role-bound call goes through pg_temp.ib_run / pg_temp.ib_expect_as, which
-- switch to role authenticated with the user's JWT claims and reset afterwards.
-- Each test prints "TESTnnn PASSED".
-- ============================================================================

reset role;
select set_config('request.jwt.claims', '', false);

-- ----------------------------------------------------------------------------
-- Session helpers (temporary)
-- ----------------------------------------------------------------------------

-- titles of the items in a list_my_inbox result
create function pg_temp.ib_titles(p jsonb)
returns text[]
language sql
as $$
  select coalesce(array_agg(e->>'title' order by e->>'title'), '{}'::text[])
    from jsonb_array_elements(p->'items') e;
$$;

create function pg_temp.ib_has(p jsonb, p_title text)
returns boolean
language sql
as $$
  select exists (select 1 from jsonb_array_elements(p->'items') e where e->>'title' = p_title);
$$;

-- switch to role authenticated with the claims of fixture user p_user (1..9)
create function pg_temp.ib_as(p_user integer)
returns void
language plpgsql
as $$
declare
  v_d text := p_user::text;
  v_sub text := repeat(v_d, 8) || '-' || repeat(v_d, 4) || '-' || repeat(v_d, 4) || '-' || repeat(v_d, 4) || '-' || repeat(v_d, 12);
  v_sess text := 'aaaaaaaa-' || repeat(v_d, 4) || '-' || repeat(v_d, 4) || '-' || repeat(v_d, 4) || '-' || repeat(v_d, 12);
begin
  execute 'reset role';
  perform set_config('request.jwt.claims',
    format('{"role":"authenticated","sub":"%s","session_id":"%s"}', v_sub, v_sess), false);
  execute 'set role authenticated';
end;
$$;

-- run p_sql as fixture user p_user and return its jsonb result
create function pg_temp.ib_run(p_user integer, p_sql text)
returns jsonb
language plpgsql
as $$
declare
  v jsonb;
begin
  perform pg_temp.ib_as(p_user);
  execute p_sql into v;
  execute 'reset role';
  return v;
end;
$$;

-- p_stmt must fail with exactly p_code (P0001 message) when run as fixture user p_user
create function pg_temp.ib_expect_as(p_user integer, p_label text, p_code text, p_stmt text)
returns void
language plpgsql
as $$
declare
  v_msg text;
begin
  perform pg_temp.ib_as(p_user);
  begin
    execute p_stmt;
  exception when others then
    v_msg := sqlerrm;
    execute 'reset role';
    if v_msg = p_code then
      raise notice '% PASSED: rejected with %', p_label, p_code;
      return;
    end if;
    raise exception '% FAILED: expected % but got % (sqlstate %)', p_label, p_code, v_msg, sqlstate;
  end;
  execute 'reset role';
  raise exception '% FAILED: expected % but statement succeeded', p_label, p_code;
end;
$$;

-- ----------------------------------------------------------------------------
-- Fixture normalisation (superuser)
-- ----------------------------------------------------------------------------
update public.users set status = 'active', level = 'admin' where id = 1;
update public.users set status = 'active', level = 'user' where id = 2;
update public.users set status = 'active', level = 'user', first_name = 'Somchai', last_name = 'Khaidee' where id = 3;
update public.users set status = 'active', level = 'staff' where id = 4;
update public.users set created_at = now() - interval '90 days' where id in (1, 2, 3, 4);
update public.shops set status = 'approved' where id in (2, 3);

delete from public.inbox_reads;
delete from public.inbox_messages;

-- ----------------------------------------------------------------------------
-- TEST150–154: enqueue_notification hook (superuser; no role needed)
-- ----------------------------------------------------------------------------
do $$
declare
  v_row public.inbox_messages%rowtype;
  v_cnt integer;
begin
  -- TEST150: one outbox row + exactly one personal inbox row, whitelisted route kept
  perform app.enqueue_notification(2, 'payment_confirmed', 'ชำระเงินแล้ว', 'ออเดอร์ 1 ได้รับชำระแล้ว',
    '{"route":"/order/track/1","order_id":"1"}'::jsonb, 'test14:pay:1');

  select count(*) into v_cnt from public.inbox_messages where user_id = 2 and kind = 'payment_confirmed';
  if v_cnt <> 1 then
    raise exception 'TEST150a FAILED: expected 1 inbox row, got %', v_cnt;
  end if;

  select * into v_row from public.inbox_messages where user_id = 2 and kind = 'payment_confirmed';
  if v_row.source <> 'system' or v_row.audience <> 'user' or v_row.route <> '/order/track/1'
     or v_row.title <> 'ชำระเงินแล้ว' or v_row.body <> 'ออเดอร์ 1 ได้รับชำระแล้ว' then
    raise exception 'TEST150b FAILED: inbox row content wrong: %', v_row;
  end if;

  if (select count(*) from public.notification_outbox where dedupe_key = 'test14:pay:1') <> 1 then
    raise exception 'TEST150c FAILED: outbox row missing';
  end if;
  raise notice 'TEST150 PASSED: enqueue creates one outbox row and exactly one personal inbox row';

  -- TEST151: same dedupe key ⇒ no second outbox and no second inbox row
  perform app.enqueue_notification(2, 'payment_confirmed', 'ชำระเงินแล้ว', 'ซ้ำ',
    '{"route":"/order/track/1"}'::jsonb, 'test14:pay:1');

  select count(*) into v_cnt from public.inbox_messages where user_id = 2 and kind = 'payment_confirmed';
  if v_cnt <> 1 or (select count(*) from public.notification_outbox where dedupe_key = 'test14:pay:1') <> 1 then
    raise exception 'TEST151 FAILED: deduped enqueue created extra rows (inbox %)', v_cnt;
  end if;
  raise notice 'TEST151 PASSED: deduped enqueue creates no second inbox row';

  -- TEST152: non-whitelisted route is stored as null; without dedupe key each call adds a row
  perform app.enqueue_notification(2, 'order_ready', 'พร้อมรับ', 'ไปรับได้แล้ว',
    '{"route":"https://evil.example"}'::jsonb, null);
  perform app.enqueue_notification(2, 'order_ready', 'พร้อมรับ', 'ไปรับได้แล้ว', '{}'::jsonb, null);

  select count(*) into v_cnt from public.inbox_messages where user_id = 2 and kind = 'order_ready' and route is null;
  if v_cnt <> 2 then
    raise exception 'TEST152 FAILED: expected 2 rows with null route, got %', v_cnt;
  end if;
  raise notice 'TEST152 PASSED: invalid route dropped to null; no dedupe key ⇒ one row per call';

  -- TEST153: never raises — FK failure is swallowed, nothing written
  perform app.enqueue_notification(999999, 'payment_confirmed', 't', 'b', '{}'::jsonb, 'test14:fk');
  if exists (select 1 from public.inbox_messages where user_id = 999999)
     or exists (select 1 from public.notification_outbox where dedupe_key = 'test14:fk') then
    raise exception 'TEST153 FAILED: failed enqueue left rows behind';
  end if;
  raise notice 'TEST153 PASSED: enqueue never raises (FK failure swallowed, no partial rows)';

  -- TEST154: over-long title/body are truncated so the inbox CHECK holds; outbox row keeps full text
  perform app.enqueue_notification(3, 'refund_decided', repeat('ก', 150), repeat('ข', 1500), '{}'::jsonb, 'test14:long:3');

  select * into v_row from public.inbox_messages where user_id = 3 and kind = 'refund_decided';
  if v_row is null or char_length(v_row.title) <> 100 or char_length(v_row.body) <> 1000 then
    raise exception 'TEST154 FAILED: long text not truncated: %', v_row;
  end if;
  raise notice 'TEST154 PASSED: long title/body truncated to 100/1000 characters';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST155: route whitelist matrix (superuser calls the internal helper)
-- ----------------------------------------------------------------------------
do $$
begin
  if not (app.inbox_route_ok('/order/track/1') and app.inbox_route_ok('/coupons')
          and app.inbox_route_ok('/account/x') and app.inbox_route_ok('/shop-rating')
          and app.inbox_route_ok('/notification') and app.inbox_route_ok('/home')
          and app.inbox_route_ok('/promotions') and app.inbox_route_ok('/review/9')
          and app.inbox_route_ok('/legal/terms') and app.inbox_route_ok('/wallet')) then
    raise exception 'TEST155a FAILED: a whitelisted route was rejected';
  end if;
  if app.inbox_route_ok('/admin/users') or app.inbox_route_ok('/') or app.inbox_route_ok(null)
     or app.inbox_route_ok('/order') or app.inbox_route_ok('https://evil.example')
     or app.inbox_route_ok('javascript:alert(1)') or app.inbox_route_ok('/order/../secret')
     or app.inbox_route_ok('/order/a b') or app.inbox_route_ok('/wallet\x') then
    raise exception 'TEST155b FAILED: a non-whitelisted route was accepted';
  end if;
  raise notice 'TEST155 PASSED: route whitelist accepts 10 prefixes and rejects everything else';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST156–157: admin sends one broadcast per audience (push off)
-- ----------------------------------------------------------------------------
do $$
declare
  v jsonb;
begin
  v := pg_temp.ib_run(1, 'select public.admin_send_announcement(''buyers'', null, ''T14-buyers'', ''ถึงผู้ซื้อทุกคน'', null, false, null)');
  perform set_config('plk.ib_buyers', v->>'id', false);
  v := pg_temp.ib_run(1, 'select public.admin_send_announcement(''staff'', null, ''T14-staff'', ''ถึงทีมงาน'', null, false, null)');
  perform set_config('plk.ib_staff', v->>'id', false);
  v := pg_temp.ib_run(1, 'select public.admin_send_announcement(''sellers'', null, ''T14-sellers'', ''ถึงร้านค้า'', null, false, null)');
  perform set_config('plk.ib_sellers', v->>'id', false);
  v := pg_temp.ib_run(1, 'select public.admin_send_announcement(''admins'', null, ''T14-admins'', ''ถึงแอดมิน'', null, false, null)');
  perform set_config('plk.ib_admins', v->>'id', false);
  v := pg_temp.ib_run(1, 'select public.admin_send_announcement(''all'', null, ''T14-all'', ''ประกาศทุกคน'', ''/home'', false, null)');
  perform set_config('plk.ib_all', v->>'id', false);
  if (v->>'recipients_estimate')::integer < 4 or (v->>'push_enqueued')::integer <> 0 then
    raise exception 'TEST156 FAILED: send-all result wrong: %', v;
  end if;
  raise notice 'TEST156 PASSED: admin sent broadcasts for buyers, staff, sellers, admins and all';

  -- TEST157: 'users' audience is per-user; here only the buyer broadcast id is needed above
  if (select count(*) from public.inbox_messages where title like 'T14-%' and user_id is null) <> 5 then
    raise exception 'TEST157 FAILED: expected 5 broadcast rows';
  end if;
  raise notice 'TEST157 PASSED: each broadcast is stored as one row (no per-user fan-out)';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST158: audience visibility per real caller (list_my_inbox)
-- ----------------------------------------------------------------------------
do $$
declare
  v jsonb;
begin
  -- buyer (level user, no shop)
  v := pg_temp.ib_run(2, 'select public.list_my_inbox(100)');
  if not pg_temp.ib_has(v, 'T14-buyers') or not pg_temp.ib_has(v, 'T14-all')
     or pg_temp.ib_has(v, 'T14-staff') or pg_temp.ib_has(v, 'T14-sellers') or pg_temp.ib_has(v, 'T14-admins') then
    raise exception 'TEST158a FAILED: buyer visibility wrong: %', pg_temp.ib_titles(v);
  end if;

  -- seller (level user + approved shop 3): buyers + sellers + all
  v := pg_temp.ib_run(3, 'select public.list_my_inbox(100)');
  if not pg_temp.ib_has(v, 'T14-buyers') or not pg_temp.ib_has(v, 'T14-sellers') or not pg_temp.ib_has(v, 'T14-all')
     or pg_temp.ib_has(v, 'T14-staff') or pg_temp.ib_has(v, 'T14-admins') then
    raise exception 'TEST158b FAILED: seller visibility wrong: %', pg_temp.ib_titles(v);
  end if;

  -- staff (level staff, no shop)
  v := pg_temp.ib_run(4, 'select public.list_my_inbox(100)');
  if not pg_temp.ib_has(v, 'T14-staff') or not pg_temp.ib_has(v, 'T14-all')
     or pg_temp.ib_has(v, 'T14-buyers') or pg_temp.ib_has(v, 'T14-sellers') or pg_temp.ib_has(v, 'T14-admins') then
    raise exception 'TEST158c FAILED: staff visibility wrong: %', pg_temp.ib_titles(v);
  end if;

  -- admin (level admin, owns approved shop 2): admins + sellers + all, not buyers / staff
  v := pg_temp.ib_run(1, 'select public.list_my_inbox(100)');
  if not pg_temp.ib_has(v, 'T14-admins') or not pg_temp.ib_has(v, 'T14-sellers') or not pg_temp.ib_has(v, 'T14-all')
     or pg_temp.ib_has(v, 'T14-buyers') or pg_temp.ib_has(v, 'T14-staff') then
    raise exception 'TEST158d FAILED: admin visibility wrong: %', pg_temp.ib_titles(v);
  end if;

  raise notice 'TEST158 PASSED: broadcast visibility per audience (buyer / seller / staff / admin)';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST159–160: new account does not see broadcasts older than 30 days before signup
-- ----------------------------------------------------------------------------
insert into public.users (id, username, password_hash, level, status, created_at)
values (9911, 'ib_newbie', '$2b$10$abcdefghijklmnopqrstuv', 'user', 'active', now())
on conflict (id) do nothing;

insert into public.inbox_messages (user_id, audience, kind, title, body, source, created_at, batch_id)
values (null, 'all', 'announcement', 'T14-old', 'ประกาศเก่า 45 วัน', 'admin', now() - interval '45 days', gen_random_uuid());

do $$
declare
  v jsonb;
begin
  if (select app.inbox_visible_to(9911, m) from public.inbox_messages m where m.title = 'T14-old') then
    raise exception 'TEST159a FAILED: new account sees a broadcast 45 days older than signup';
  end if;
  if not (select app.inbox_visible_to(9911, m) from public.inbox_messages m where m.title = 'T14-all') then
    raise exception 'TEST159b FAILED: new account must see a fresh broadcast';
  end if;
  raise notice 'TEST159 PASSED: new account hides broadcasts older than 30 days before signup';

  -- TEST160: established account (signed up 90 days ago) still sees the 45-day-old broadcast
  v := pg_temp.ib_run(2, 'select public.list_my_inbox(100)');
  if not pg_temp.ib_has(v, 'T14-old') then
    raise exception 'TEST160 FAILED: established buyer should see the 45-day-old broadcast';
  end if;
  raise notice 'TEST160 PASSED: established account still sees broadcasts from before the 30-day cutoff window';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST161: expired broadcast is hidden
-- ----------------------------------------------------------------------------
insert into public.inbox_messages (user_id, audience, kind, title, body, source, created_at, expires_at, batch_id)
values (null, 'all', 'announcement', 'T14-expired', 'หมดอายุแล้ว', 'admin', now(), now() - interval '1 hour', gen_random_uuid());

do $$
declare
  v jsonb := pg_temp.ib_run(2, 'select public.list_my_inbox(100)');
begin
  if pg_temp.ib_has(v, 'T14-expired') or not pg_temp.ib_has(v, 'T14-all') then
    raise exception 'TEST161 FAILED: expired broadcast visible or live one hidden: %', pg_temp.ib_titles(v);
  end if;
  raise notice 'TEST161 PASSED: expired broadcast hidden from the inbox';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST162–164: mark read, unread count, mark-all, others' messages
-- ----------------------------------------------------------------------------
do $$
declare
  v_before integer;
  v_after integer;
  v jsonb;
begin
  -- TEST162: mark one broadcast read ⇒ count -1; repeat ⇒ 0
  v_before := (pg_temp.ib_run(2, 'select public.get_inbox_unread_count()')->>'unread_count')::integer;
  v := pg_temp.ib_run(2, format('select public.mark_inbox_read(array[%s]::bigint[])', current_setting('plk.ib_all')));
  if (v->>'marked')::integer <> 1 then
    raise exception 'TEST162a FAILED: first mark should count 1, got %', v;
  end if;
  v_after := (pg_temp.ib_run(2, 'select public.get_inbox_unread_count()')->>'unread_count')::integer;
  if v_after <> v_before - 1 then
    raise exception 'TEST162b FAILED: unread % -> % (expected -1)', v_before, v_after;
  end if;
  v := pg_temp.ib_run(2, format('select public.mark_inbox_read(array[%s]::bigint[])', current_setting('plk.ib_all')));
  if (v->>'marked')::integer <> 0 then
    raise exception 'TEST162c FAILED: repeated mark should count 0, got %', v;
  end if;
  raise notice 'TEST162 PASSED: mark read lowers unread_count once; repeats are no-ops';

  -- TEST163: a personal message of user 3 cannot be marked by user 2 (ignored), but user 3 can
  perform app.enqueue_notification(3, 'payment_confirmed', 'T14-own-3', 'ของผู้ใช้ 3', '{}'::jsonb, 'test14:own3');
  perform set_config('plk.ib_own3', (select id::text from public.inbox_messages where title = 'T14-own-3'), false);

  v_before := (pg_temp.ib_run(2, 'select public.get_inbox_unread_count()')->>'unread_count')::integer;
  v := pg_temp.ib_run(2, format('select public.mark_inbox_read(array[%s]::bigint[])', current_setting('plk.ib_own3')));
  if (v->>'marked')::integer <> 0 then
    raise exception 'TEST163a FAILED: buyer marked someone else''s message: %', v;
  end if;
  v_after := (pg_temp.ib_run(2, 'select public.get_inbox_unread_count()')->>'unread_count')::integer;
  if v_after <> v_before then
    raise exception 'TEST163b FAILED: foreign id changed unread count';
  end if;
  if pg_temp.ib_has(pg_temp.ib_run(2, 'select public.list_my_inbox(100)'), 'T14-own-3') then
    raise exception 'TEST163c FAILED: buyer sees user 3 personal message';
  end if;

  v := pg_temp.ib_run(3, format('select public.mark_inbox_read(array[%s]::bigint[])', current_setting('plk.ib_own3')));
  if (v->>'marked')::integer <> 1 then
    raise exception 'TEST163d FAILED: owner could not mark own message: %', v;
  end if;
  raise notice 'TEST163 PASSED: cannot mark another user''s personal message; owner can';

  -- TEST164: mark all, then a new system message makes unread 1; unread_only filter returns only it
  v := pg_temp.ib_run(2, 'select public.mark_all_inbox_read()');
  if (v->>'marked')::integer < 1 then
    raise exception 'TEST164a FAILED: mark all marked nothing: %', v;
  end if;
  if (pg_temp.ib_run(2, 'select public.get_inbox_unread_count()')->>'unread_count')::integer <> 0 then
    raise exception 'TEST164b FAILED: unread not zero after mark all';
  end if;

  perform app.enqueue_notification(2, 'coupon_issued', 'T14-after', 'คูปองใหม่', '{}'::jsonb, 'test14:after');

  if (pg_temp.ib_run(2, 'select public.get_inbox_unread_count()')->>'unread_count')::integer <> 1 then
    raise exception 'TEST164c FAILED: new message should make unread 1';
  end if;

  v := pg_temp.ib_run(2, 'select public.list_my_inbox(100, null, true)');
  if jsonb_array_length(v->'items') <> 1 or not pg_temp.ib_has(v, 'T14-after')
     or (v->'items'->0->>'is_read')::boolean is not false then
    raise exception 'TEST164d FAILED: unread_only filter wrong: %', v;
  end if;
  raise notice 'TEST164 PASSED: mark all, unread_count and unread_only filter';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST165: cursor pagination walks every visible item exactly once
-- ----------------------------------------------------------------------------
do $$
declare
  v_i integer;
  v_all jsonb;
  v jsonb;
  v_cursor bigint := null;
  v_pages integer := 0;
  v_seen jsonb := '[]'::jsonb;
  v_total integer;
begin
  for v_i in 1..5 loop
    perform app.enqueue_notification(2, 'order_ready', 'T14-pg-' || v_i::text, 'หน้า ' || v_i::text, '{}'::jsonb, 'test14:pg:' || v_i::text);
  end loop;

  v_all := pg_temp.ib_run(2, 'select public.list_my_inbox(100)');
  v_total := jsonb_array_length(v_all->'items');
  if v_total < 5 then
    raise exception 'TEST165a FAILED: expected at least 5 items, got %', v_total;
  end if;

  loop
    v := pg_temp.ib_run(2, format('select public.list_my_inbox(2, %s)', coalesce(v_cursor::text, 'null')));
    if jsonb_array_length(v->'items') > 2 then
      raise exception 'TEST165b FAILED: page larger than limit';
    end if;
    v_seen := v_seen || (select coalesce(jsonb_agg(e->'id'), '[]'::jsonb) from jsonb_array_elements(v->'items') e);
    v_pages := v_pages + 1;
    v_cursor := (v->>'next_before_id')::bigint;
    exit when v_cursor is null or v_pages > 50;
  end loop;

  if jsonb_array_length(v_seen) <> v_total
     or (select count(distinct x) from jsonb_array_elements(v_seen) x) <> v_total then
    raise exception 'TEST165c FAILED: pagination collected % items (distinct expected %), pages %', jsonb_array_length(v_seen), v_total, v_pages;
  end if;
  if v_pages < 3 then
    raise exception 'TEST165d FAILED: expected at least 3 pages, got %', v_pages;
  end if;
  raise notice 'TEST165 PASSED: cursor pagination returns each of % items once over % pages', v_total, v_pages;
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST166–167: admin soft delete hides the broadcast; admin list keeps it with deleted_at
-- ----------------------------------------------------------------------------
do $$
declare
  v jsonb;
  v_item jsonb;
begin
  v := pg_temp.ib_run(1, format('select public.admin_delete_announcement(%s)', current_setting('plk.ib_all')));
  if (v->>'deleted')::boolean is not true then
    raise exception 'TEST166a FAILED: delete returned %', v;
  end if;

  if pg_temp.ib_has(pg_temp.ib_run(2, 'select public.list_my_inbox(100)'), 'T14-all')
     or pg_temp.ib_has(pg_temp.ib_run(3, 'select public.list_my_inbox(100)'), 'T14-all')
     or pg_temp.ib_has(pg_temp.ib_run(4, 'select public.list_my_inbox(100)'), 'T14-all') then
    raise exception 'TEST166b FAILED: deleted announcement still visible';
  end if;

  v := pg_temp.ib_run(1, format('select public.admin_delete_announcement(%s)', current_setting('plk.ib_all')));
  if (v->>'deleted')::boolean is not false then
    raise exception 'TEST166c FAILED: second delete should report deleted=false: %', v;
  end if;
  raise notice 'TEST166 PASSED: soft delete hides the announcement from every audience; repeat is a no-op';

  v := pg_temp.ib_run(1, 'select public.admin_list_announcements(50, 0)');
  select e into v_item from jsonb_array_elements(v->'items') e where e->>'title' = 'T14-all';
  if v_item is null or v_item->>'deleted_at' is null then
    raise exception 'TEST167 FAILED: deleted announcement missing from admin history or not marked: %', v_item;
  end if;
  raise notice 'TEST167 PASSED: admin history keeps the retracted announcement with deleted_at';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST168–171: admin-only RPCs reject non-admins; anon has no execute
-- ----------------------------------------------------------------------------
select pg_temp.ib_expect_as(2, 'TEST168a', 'FORBIDDEN',
  'select public.admin_send_announcement(''all'', null, ''x'', ''y'', null, false, null)');
select pg_temp.ib_expect_as(2, 'TEST168b', 'FORBIDDEN', 'select public.admin_list_announcements()');
select pg_temp.ib_expect_as(2, 'TEST168c', 'FORBIDDEN',
  format('select public.admin_delete_announcement(%s)', current_setting('plk.ib_buyers')));
select pg_temp.ib_expect_as(2, 'TEST168d', 'FORBIDDEN', 'select public.admin_search_users_for_announcement(''ab'')');
select pg_temp.ib_expect_as(4, 'TEST168e', 'FORBIDDEN', 'select public.admin_list_announcements()');
select pg_temp.ib_expect_as(4, 'TEST168f', 'FORBIDDEN',
  'select public.admin_send_announcement(''staff'', null, ''x'', ''y'', null, false, null)');

do $$
begin
  execute 'reset role';
  execute 'set role anon';
  begin
    perform public.list_my_inbox();
    raise exception 'TEST169 FAILED: anon executed list_my_inbox';
  exception when insufficient_privilege then
    null;
  end;
  begin
    perform public.admin_list_announcements();
    raise exception 'TEST169b FAILED: anon executed admin_list_announcements';
  exception when insufficient_privilege then
    null;
  end;
  execute 'reset role';
  raise notice 'TEST169 PASSED: anon cannot execute inbox RPCs (permission denied)';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST170–171: 'users' audience — one personal row per user sharing batch_id; push = outbox only
-- ----------------------------------------------------------------------------
do $$
declare
  v jsonb;
  v_batch text;
  v_inbox integer;
  v_outbox integer;
begin
  v := pg_temp.ib_run(1, 'select public.admin_send_announcement(''users'', array[2,3,4], ''T14-users'', ''ถึงผู้ใช้ที่เลือก'', ''/shop-rating'', true, null)');
  v_batch := v->>'batch_id';
  perform set_config('plk.ib_users_batch', v_batch, false);

  if (v->>'recipients_estimate')::integer <> 3 or (v->>'push_enqueued')::integer <> 3 or v_batch is null then
    raise exception 'TEST170a FAILED: users send result wrong: %', v;
  end if;

  select count(*) into v_inbox from public.inbox_messages where batch_id = v_batch::uuid;
  if v_inbox <> 3
     or exists (select 1 from public.inbox_messages where batch_id = v_batch::uuid
                 and (audience <> 'user' or user_id not in (2, 3, 4) or source <> 'admin' or kind <> 'announcement' or route <> '/shop-rating')) then
    raise exception 'TEST170b FAILED: expected 3 personal admin rows for users 2,3,4 (got %)', v_inbox;
  end if;

  select count(*) into v_outbox from public.notification_outbox
   where kind = 'announcement' and data->>'batch_id' = v_batch;
  if v_outbox <> 3 then
    raise exception 'TEST170c FAILED: expected 3 push rows, got %', v_outbox;
  end if;
  raise notice 'TEST170 PASSED: users audience creates 3 personal rows sharing batch_id';

  -- TEST171: push enqueued without duplicating inbox rows (inbox count still 3 above)
  if (select count(*) from public.inbox_messages where title = 'T14-users') <> 3 then
    raise exception 'TEST171 FAILED: push duplicated inbox rows';
  end if;
  if pg_temp.ib_has(pg_temp.ib_run(1, 'select public.list_my_inbox(100)'), 'T14-users') then
    raise exception 'TEST171b FAILED: admin 1 was not a recipient but sees the message';
  end if;
  raise notice 'TEST171 PASSED: send_push enqueues outbox rows without adding inbox rows';
end;
$$;

-- TEST172: each selected user sees the message
do $$
declare
  v_uid integer;
begin
  foreach v_uid in array array[2, 3, 4] loop
    if not pg_temp.ib_has(pg_temp.ib_run(v_uid, 'select public.list_my_inbox(100)'), 'T14-users') then
      raise exception 'TEST172 FAILED: user % does not see the users-audience announcement', v_uid;
    end if;
  end loop;
  raise notice 'TEST172 PASSED: every selected recipient sees the personal announcement';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST173–175: recipient / audience / route / field validation (as admin 1)
-- ----------------------------------------------------------------------------
select pg_temp.ib_expect_as(1, 'TEST173a', 'RECIPIENTS_REQUIRED',
  'select public.admin_send_announcement(''users'', null, ''t'', ''b'')');
select pg_temp.ib_expect_as(1, 'TEST173b', 'RECIPIENTS_REQUIRED',
  'select public.admin_send_announcement(''users'', ''{}''::int[], ''t'', ''b'')');
select pg_temp.ib_expect_as(1, 'TEST173c', 'RECIPIENTS_REQUIRED',
  'select public.admin_send_announcement(''users'', array[999998], ''t'', ''b'')');
select pg_temp.ib_expect_as(1, 'TEST173d', 'VALIDATION_ERROR',
  'select public.admin_send_announcement(''users'', array(select generate_series(1, 501)), ''t'', ''b'')');
select pg_temp.ib_expect_as(1, 'TEST174a', 'AUDIENCE_INVALID',
  'select public.admin_send_announcement(''everyone'', null, ''t'', ''b'')');
select pg_temp.ib_expect_as(1, 'TEST174b', 'AUDIENCE_INVALID',
  'select public.admin_send_announcement(null, null, ''t'', ''b'')');
select pg_temp.ib_expect_as(1, 'TEST175a', 'ROUTE_INVALID',
  'select public.admin_send_announcement(''all'', null, ''t'', ''b'', ''/admin/users'', false, null)');
select pg_temp.ib_expect_as(1, 'TEST175b', 'ROUTE_INVALID',
  'select public.admin_send_announcement(''all'', null, ''t'', ''b'', ''https://evil.example'', false, null)');
select pg_temp.ib_expect_as(1, 'TEST175c', 'ROUTE_INVALID',
  'select public.admin_send_announcement(''all'', null, ''t'', ''b'', ''/order/../secret'', false, null)');
select pg_temp.ib_expect_as(1, 'TEST176a', 'VALIDATION_ERROR',
  'select public.admin_send_announcement(''all'', null, '''', ''b'', null, false, null)');
select pg_temp.ib_expect_as(1, 'TEST176b', 'VALIDATION_ERROR',
  format('select public.admin_send_announcement(''all'', null, %L, ''b'', null, false, null)', repeat('ก', 101)));
select pg_temp.ib_expect_as(1, 'TEST176c', 'VALIDATION_ERROR',
  format('select public.admin_send_announcement(''all'', null, ''t'', %L, null, false, null)', repeat('ข', 1001)));
select pg_temp.ib_expect_as(1, 'TEST176d', 'VALIDATION_ERROR',
  format('select public.admin_send_announcement(''all'', null, ''t'', ''b'', null, false, %L::timestamptz)', now() - interval '1 hour'));

do $$
begin
  if not (app.inbox_route_ok('/order/track/1')) or app.inbox_route_ok('/admin/users') then
    raise exception 'TEST175d FAILED: route helper mismatch';
  end if;
  raise notice 'TEST173 PASSED: recipient rules (RECIPIENTS_REQUIRED / VALIDATION_ERROR for >500)';
  raise notice 'TEST174 PASSED: AUDIENCE_INVALID for unknown and null audience';
  raise notice 'TEST175 PASSED: ROUTE_INVALID for non-whitelisted and traversal links';
  raise notice 'TEST176 PASSED: title/body/expiry validation (VALIDATION_ERROR)';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST177–178: push for broadcasts — outbox only, count = audience size; push off = none
-- ----------------------------------------------------------------------------
do $$
declare
  v jsonb;
  v_expected integer;
  v_outbox integer;
  v_inbox integer;
begin
  -- push off: no outbox rows for this batch
  v := pg_temp.ib_run(1, 'select public.admin_send_announcement(''staff'', null, ''T14-staff-nopush'', ''ไม่เด้ง'', null, false, null)');
  if (select count(*) from public.notification_outbox where data->>'batch_id' = v->>'batch_id') <> 0
     or (v->>'push_enqueued')::integer <> 0 then
    raise exception 'TEST177 FAILED: push off still enqueued rows: %', v;
  end if;
  raise notice 'TEST177 PASSED: send_push = false enqueues nothing';

  -- push on: one outbox row per active buyer, inbox has exactly one row for the batch
  select count(*)::integer into v_expected from public.users u where u.status = 'active' and u.level = 'user';
  v := pg_temp.ib_run(1, 'select public.admin_send_announcement(''buyers'', null, ''T14-buyers-push'', ''เด้งถึงผู้ซื้อ'', ''/coupons'', true, null)');
  select count(*)::integer into v_outbox from public.notification_outbox where data->>'batch_id' = v->>'batch_id';
  select count(*)::integer into v_inbox from public.inbox_messages where batch_id = (v->>'batch_id')::uuid;
  if v_outbox <> v_expected or (v->>'push_enqueued')::integer <> v_expected or v_inbox <> 1 then
    raise exception 'TEST178 FAILED: push=% outbox=% inbox=% (expected %)', v->>'push_enqueued', v_outbox, v_inbox, v_expected;
  end if;
  raise notice 'TEST178 PASSED: broadcast push enqueues one outbox row per buyer (%), inbox keeps 1 row', v_expected;
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST179–180: admin history — grouping, counts, read_count, pagination
-- ----------------------------------------------------------------------------
do $$
declare
  v jsonb;
  v_item jsonb;
  v_read_id bigint;
  v_page1 jsonb;
  v_page2 jsonb;
begin
  v := pg_temp.ib_run(1, 'select public.admin_list_announcements(50, 0)');
  select e into v_item from jsonb_array_elements(v->'items') e where e->>'batch_id' = current_setting('plk.ib_users_batch');
  if v_item is null or v_item->>'audience' <> 'users' or (v_item->>'recipients_estimate')::integer <> 3
     or (v_item->>'read_count')::integer <> 0 or v_item->>'created_by_name' is null then
    raise exception 'TEST179a FAILED: users batch history item wrong: %', v_item;
  end if;
  if not (v_item ? 'id' and v_item ? 'title' and v_item ? 'body' and v_item ? 'route' and v_item ? 'created_at'
          and v_item ? 'expires_at' and v_item ? 'deleted_at') then
    raise exception 'TEST179b FAILED: history item keys missing: %', v_item;
  end if;

  -- user 2 reads the personal copy ⇒ read_count 1 for the batch
  select id into v_read_id from public.inbox_messages where batch_id = (current_setting('plk.ib_users_batch'))::uuid and user_id = 2;
  perform pg_temp.ib_run(2, format('select public.mark_inbox_read(array[%s]::bigint[])', v_read_id));
  v := pg_temp.ib_run(1, 'select public.admin_list_announcements(50, 0)');
  select e into v_item from jsonb_array_elements(v->'items') e where e->>'batch_id' = current_setting('plk.ib_users_batch');
  if (v_item->>'read_count')::integer <> 1 then
    raise exception 'TEST179c FAILED: read_count should be 1: %', v_item;
  end if;
  raise notice 'TEST179 PASSED: history groups a users-batch into one item with recipients and read_count';

  v_page1 := pg_temp.ib_run(1, 'select public.admin_list_announcements(1, 0)');
  v_page2 := pg_temp.ib_run(1, 'select public.admin_list_announcements(1, 1)');
  if jsonb_array_length(v_page1->'items') <> 1 or jsonb_array_length(v_page2->'items') <> 1
     or (v_page1->'items'->0->>'id') = (v_page2->'items'->0->>'id') then
    raise exception 'TEST180 FAILED: history pagination wrong';
  end if;
  raise notice 'TEST180 PASSED: admin history pagination (limit/offset)';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST181–182: user search for the announcement picker (no phone / email)
-- ----------------------------------------------------------------------------
select pg_temp.ib_expect_as(1, 'TEST181', 'VALIDATION_ERROR',
  'select public.admin_search_users_for_announcement(''a'')');

do $$
declare
  v jsonb;
  v_hit jsonb;
begin
  v := pg_temp.ib_run(1, 'select public.admin_search_users_for_announcement(''Somchai'')');
  select e into v_hit from jsonb_array_elements(v) e where (e->>'id')::integer = 3;
  if jsonb_typeof(v) <> 'array' or v_hit is null or v_hit->>'display_name' <> 'Somchai Khaidee'
     or v_hit->>'level' <> 'user' or v_hit->>'username' is null then
    raise exception 'TEST182a FAILED: search result wrong: %', v;
  end if;
  if exists (select 1 from jsonb_array_elements(v) e where e ? 'email' or e ? 'phone' or e ? 'password_hash') then
    raise exception 'TEST182b FAILED: search leaks contact fields';
  end if;

  -- LIKE wildcards are literal
  if pg_temp.ib_run(1, 'select public.admin_search_users_for_announcement(''%%'')') <> '[]'::jsonb then
    raise exception 'TEST182c FAILED: wildcard should match nothing';
  end if;
  raise notice 'TEST182 PASSED: user search returns id/display_name/username/level only; wildcards literal';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST183: admin send rate limit — 20 announcements per admin per hour
-- ----------------------------------------------------------------------------
do $$
declare
  v_recent integer;
  v_i integer;
begin
  select count(distinct coalesce(m.batch_id::text, m.id::text)) into v_recent
    from public.inbox_messages m
   where m.source = 'admin' and m.created_by = 1 and m.created_at > now() - interval '1 hour';

  for v_i in 1..greatest(20 - v_recent, 0) loop
    perform pg_temp.ib_run(1, 'select public.admin_send_announcement(''users'', array[4], ''T14-rate'', ''ทดสอบโควต้า'', null, false, null)');
  end loop;
end;
$$;

select pg_temp.ib_expect_as(1, 'TEST183', 'RATE_LIMITED',
  'select public.admin_send_announcement(''users'', array[4], ''T14-rate'', ''เกินโควต้า'', null, false, null)');

-- ----------------------------------------------------------------------------
-- TEST184: grants and RLS on the new tables and RPCs
-- ----------------------------------------------------------------------------
do $$
begin
  if not (select relrowsecurity from pg_class where oid = 'public.inbox_messages'::regclass)
     or not (select relrowsecurity from pg_class where oid = 'public.inbox_reads'::regclass) then
    raise exception 'TEST184a FAILED: RLS not enabled on inbox tables';
  end if;
  if has_table_privilege('authenticated', 'public.inbox_messages', 'select')
     or has_table_privilege('anon', 'public.inbox_messages', 'select')
     or has_table_privilege('authenticated', 'public.inbox_reads', 'select')
     or has_table_privilege('anon', 'public.inbox_reads', 'select') then
    raise exception 'TEST184b FAILED: direct table grants exist on inbox tables';
  end if;
  if has_function_privilege('anon', 'public.list_my_inbox(integer,bigint,boolean)', 'execute')
     or not has_function_privilege('authenticated', 'public.list_my_inbox(integer,bigint,boolean)', 'execute')
     or has_function_privilege('anon', 'app.enqueue_notification(integer,text,text,text,jsonb,text)', 'execute')
     or has_function_privilege('authenticated', 'app.enqueue_notification(integer,text,text,text,jsonb,text)', 'execute') then
    raise exception 'TEST184c FAILED: function grants wrong';
  end if;
  if not exists (select 1 from pg_constraint where conname = 'notification_outbox_kind_check'
                 and pg_get_constraintdef(oid) like '%announcement%'
                 and pg_get_constraintdef(oid) like '%review_replied%') then
    raise exception 'TEST184d FAILED: outbox kind CHECK lacks announcement or an existing kind';
  end if;
  raise notice 'TEST184 PASSED: RLS on inbox tables, no direct grants, RPC-only execute, outbox kind CHECK extended';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST185: audit trail for sends and deletes
-- ----------------------------------------------------------------------------
do $$
begin
  if (select count(*) from public.audit_log where action = 'notification.announcement_sent') < 1
     or (select count(*) from public.audit_log where action = 'notification.announcement_deleted') < 1 then
    raise exception 'TEST185 FAILED: audit rows for announcement send/delete missing';
  end if;
  raise notice 'TEST185 PASSED: announcement send and delete are audited';
end;
$$;

-- ----------------------------------------------------------------------------
-- Cleanup
-- ----------------------------------------------------------------------------
delete from public.users where id = 9911;

reset role;
select set_config('request.jwt.claims', '', false);
