-- ============================================================================
-- smoke_v3_13_reviews.sql — reviews & ratings (DESIGN-REVIEWS.md section D)
--
-- Fixtures (from smoke.sql / 01b / smoke_v3_00):
--   user 1 admin (auth 1111…, session aaaaaaaa-1111…)
--   user 2 buyer (auth 2222…, session aaaaaaaa-2222…)
--   user 3 seller, owns shop 3 (approved), auth 3333…, session aaaaaaaa-3333…
--   user 4 staff (no shop), auth 4444…, session aaaaaaaa-4444…
--   product 10 (shop 3). product 9611 (shop 3) is created here.
--
-- Every assertion runs under the real role/claims. Expected-error cases use
-- pg_temp.rv_expect (matches the exact P0001 message). Each test prints
-- "TESTnn PASSED".
-- ============================================================================

reset role;
select set_config('request.jwt.claims', '', false);

-- ----------------------------------------------------------------------------
-- Session helpers (temporary)
-- ----------------------------------------------------------------------------
create function pg_temp.rv_id(p_name text)
returns integer
language sql
as $$
  select current_setting('plk.' || p_name)::integer;
$$;

-- Creates an order (buyer p_user_id) with one line per product, shop 3.
create function pg_temp.rv_order(
  p_user_id integer,
  p_status text,
  p_fulfillment text,
  p_at timestamptz,
  p_products integer[]
) returns integer
language plpgsql
as $$
declare
  v_order_id integer;
  v_pickup_date date := null;
  v_code text := null;
  v_pid integer;
  v_name text;
  v_image text;
  v_total numeric(10,2) := 60 * cardinality(p_products);
begin
  if p_fulfillment = 'pickup' then
    v_pickup_date := app.bkk_today();
    v_code := app.gen_pickup_code(v_pickup_date);
  end if;

  insert into public.orders (
    user_id, order_no, status, subtotal, discount_amount, total_amount,
    shipping_address, payment_method, created_at, paid_at,
    fulfillment_method, pickup_date, pickup_code, ready_at, picked_up_at, completed_at
  ) values (
    p_user_id, 'RV' || lpad(nextval('public.order_no_seq')::text, 6, '0'), p_status, v_total, 0, v_total,
    case when p_fulfillment = 'pickup' then 'ประตู 7' else 'ที่อยู่ทดสอบ 13' end,
    'wallet', now(),
    case when p_status = 'awaiting_payment' then null else now() end,
    p_fulfillment, v_pickup_date, v_code,
    case when p_status in ('ready_for_pickup', 'picked_up') then now() else null end,
    case when p_status = 'picked_up' then p_at else null end,
    case when p_status = 'completed' then p_at else null end
  ) returning id into v_order_id;

  foreach v_pid in array p_products loop
    select p.name, p.image_url into v_name, v_image from public.products p where p.id = v_pid;
    insert into public.order_items (order_id, product_id, shop_id, qty, price, subtotal, product_name, image_url)
    values (v_order_id, v_pid, 3, 1, 60, 60, coalesce(v_name, 'สินค้า'), v_image);
  end loop;

  return v_order_id;
end;
$$;

-- Builds an upsert_product_review(...) statement string (for error-expectation checks).
create function pg_temp.rv_up(
  p_order integer,
  p_product integer,
  p_rating text,
  p_comment text,
  p_photos text[]
) returns text
language sql
as $$
  select format(
    'select public.upsert_product_review(%s, %s, %s, %L, %L::text[])',
    p_order, p_product, coalesce(p_rating, 'null'), p_comment, coalesce(p_photos, '{}'::text[])
  );
$$;

-- Runs p_stmt and requires it to fail with exactly p_code (P0001 message).
create function pg_temp.rv_expect(p_label text, p_code text, p_stmt text)
returns void
language plpgsql
as $$
begin
  begin
    execute p_stmt;
  exception when others then
    if sqlerrm = p_code then
      raise notice '% PASSED: rejected with %', p_label, p_code;
      return;
    end if;
    raise exception '% FAILED: expected % but got % (sqlstate %)', p_label, p_code, sqlerrm, sqlstate;
  end;
  raise exception '% FAILED: expected % but statement succeeded', p_label, p_code;
end;
$$;

-- Returns the list line (order_id, product_id) from list_my_reviewable_items output, or null.
create function pg_temp.rv_line(p_list jsonb, p_order integer, p_product integer)
returns jsonb
language sql
as $$
  select e
    from jsonb_array_elements(p_list) e
   where (e->>'order_id')::integer = p_order
     and (e->>'product_id')::integer = p_product
   limit 1;
$$;

-- ----------------------------------------------------------------------------
-- Setup (superuser)
-- ----------------------------------------------------------------------------
update public.users set first_name = 'สมชาย', last_name = 'ใจดี' where id = 2;
update public.users set first_name = 'Somchai', last_name = 'Khaidee' where id = 3;

update public.system_settings set allow_customer_reviews = true where id = 1;

select set_config('plk.stock_reason', 'initial', true);
insert into public.products (id, name, price, stock, status, added_by, shop_id)
values (9611, 'ทดสอบรีวิว 9611', 60, 10, 'อนุมัติ', 'seller1', 3)
on conflict (id) do nothing;

select set_config('plk.rv_a', pg_temp.rv_order(2, 'picked_up', 'pickup', now() - interval '1 day', array[10, 9611])::text, false);
select set_config('plk.rv_b', pg_temp.rv_order(2, 'completed', 'shipping', now() - interval '1 day', array[10])::text, false);
select set_config('plk.rv_c', pg_temp.rv_order(2, 'picked_up', 'pickup', now() - interval '31 days', array[10])::text, false);
select set_config('plk.rv_d', pg_temp.rv_order(2, 'ready_for_pickup', 'pickup', null, array[10])::text, false);
select set_config('plk.rv_e', pg_temp.rv_order(2, 'completed', 'shipping', now() - interval '31 days', array[10])::text, false);
select set_config('plk.rv_f', pg_temp.rv_order(2, 'picked_up', 'pickup', now() - interval '29 days', array[10])::text, false);
select set_config('plk.rv_x', pg_temp.rv_order(3, 'picked_up', 'pickup', now() - interval '1 day', array[10])::text, false);

-- ----------------------------------------------------------------------------
-- TEST80: not eligible — ready_for_pickup order, someone else's order, product not in order
-- ----------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaaa-2222-2222-2222-222222222222"}', false);
set role authenticated;

do $$
begin
  perform pg_temp.rv_expect('TEST80a', 'REVIEW_NOT_ELIGIBLE', pg_temp.rv_up(pg_temp.rv_id('rv_d'), 10, '5', null, null));
  perform pg_temp.rv_expect('TEST80b', 'REVIEW_NOT_ELIGIBLE', pg_temp.rv_up(pg_temp.rv_id('rv_x'), 10, '5', null, null));
  perform pg_temp.rv_expect('TEST80c', 'REVIEW_NOT_ELIGIBLE', pg_temp.rv_up(pg_temp.rv_id('rv_a'), 6, '5', null, null));
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST81–83: validation (rating, comment length, photo paths / count)
-- ----------------------------------------------------------------------------
do $$
begin
  perform pg_temp.rv_expect('TEST81a', 'RATING_INVALID', pg_temp.rv_up(pg_temp.rv_id('rv_a'), 10, '0', null, null));
  perform pg_temp.rv_expect('TEST81b', 'RATING_INVALID', pg_temp.rv_up(pg_temp.rv_id('rv_a'), 10, '6', null, null));
  perform pg_temp.rv_expect('TEST81c', 'RATING_INVALID', pg_temp.rv_up(pg_temp.rv_id('rv_a'), 10, 'null', null, null));

  perform pg_temp.rv_expect('TEST82', 'VALIDATION_ERROR',
    pg_temp.rv_up(pg_temp.rv_id('rv_a'), 10, '5', repeat('ก', 1001), null));

  perform pg_temp.rv_expect('TEST83a', 'INVALID_PATH',
    pg_temp.rv_up(pg_temp.rv_id('rv_a'), 10, '5', null,
      array['44444444-4444-4444-4444-444444444444/reviews/x.jpg']));
  perform pg_temp.rv_expect('TEST83b', 'INVALID_PATH',
    pg_temp.rv_up(pg_temp.rv_id('rv_a'), 10, '5', null,
      array['22222222-2222-2222-2222-222222222222/reviews/../x.jpg']));
  perform pg_temp.rv_expect('TEST83c', 'INVALID_PATH',
    pg_temp.rv_up(pg_temp.rv_id('rv_a'), 10, '5', null,
      array['22222222-2222-2222-2222-222222222222/reviews/' || repeat('a', 300) || '.jpg']));
  perform pg_temp.rv_expect('TEST83d', 'VALIDATION_ERROR',
    pg_temp.rv_up(pg_temp.rv_id('rv_a'), 10, '5', null,
      array['22222222-2222-2222-2222-222222222222/reviews/1.jpg',
            '22222222-2222-2222-2222-222222222222/reviews/2.jpg',
            '22222222-2222-2222-2222-222222222222/reviews/3.jpg',
            '22222222-2222-2222-2222-222222222222/reviews/4.jpg']));
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST84–87: create reviews (trimmed comment, duplicate -> update, photos)
-- ----------------------------------------------------------------------------
do $$
declare
  v_res jsonb;
  v_list jsonb;
  v_line jsonb;
begin
  -- TEST84: create r1 on A/10, comment trimmed
  v_res := public.upsert_product_review(pg_temp.rv_id('rv_a'), 10, 5, '  ดีมาก  ', '{}'::text[]);
  if (v_res->>'created')::boolean is not true then
    raise exception 'TEST84 FAILED: expected created=true, got %', v_res;
  end if;
  perform set_config('plk.rv_r1', v_res->>'id', false);

  v_list := public.list_my_reviewable_items(pg_temp.rv_id('rv_a'));
  v_line := pg_temp.rv_line(v_list, pg_temp.rv_id('rv_a'), 10);
  if v_line->'review'->>'comment' is distinct from 'ดีมาก' then
    raise exception 'TEST84 FAILED: comment not trimmed: %', v_line;
  end if;
  raise notice 'TEST84 PASSED: review created, comment trimmed';

  -- TEST85: duplicate -> update (same id, created=false, edited, photo accepted)
  v_res := public.upsert_product_review(
    pg_temp.rv_id('rv_a'), 10, 4, 'ดีมาก มาก',
    array['22222222-2222-2222-2222-222222222222/reviews/a1.jpg']::text[]);
  if (v_res->>'created')::boolean is not false or (v_res->>'id') <> current_setting('plk.rv_r1') then
    raise exception 'TEST85 FAILED: expected update of same review, got %', v_res;
  end if;
  raise notice 'TEST85 PASSED: duplicate upsert updates the same review (created=false)';

  -- TEST86: create r2 on A/9611
  v_res := public.upsert_product_review(pg_temp.rv_id('rv_a'), 9611, 3, 'โอเค', '{}'::text[]);
  if (v_res->>'created')::boolean is not true then
    raise exception 'TEST86 FAILED: %', v_res;
  end if;
  perform set_config('plk.rv_r2', v_res->>'id', false);
  raise notice 'TEST86 PASSED: second line reviewed';

  -- TEST87: create r3 on B/10 with one photo
  v_res := public.upsert_product_review(
    pg_temp.rv_id('rv_b'), 10, 2, 'ของไม่สด',
    array['22222222-2222-2222-2222-222222222222/reviews/b1.jpg']::text[]);
  if (v_res->>'created')::boolean is not true then
    raise exception 'TEST87 FAILED: %', v_res;
  end if;
  perform set_config('plk.rv_r3', v_res->>'id', false);
  raise notice 'TEST87 PASSED: shipping completed order reviewed with photo';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST88: eligible after picked_up (ready_for_pickup -> picked_up), then review
-- ----------------------------------------------------------------------------
reset role;
update public.orders set status = 'picked_up', picked_up_at = now() where id = pg_temp.rv_id('rv_d');

select set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaaa-2222-2222-2222-222222222222"}', false);
set role authenticated;

do $$
declare
  v_res jsonb;
begin
  v_res := public.upsert_product_review(pg_temp.rv_id('rv_d'), 10, 5, 'ดี', '{}'::text[]);
  if (v_res->>'created')::boolean is not true then
    raise exception 'TEST88 FAILED: %', v_res;
  end if;
  perform set_config('plk.rv_r4', v_res->>'id', false);
  raise notice 'TEST88 PASSED: not eligible before picked_up, eligible after (r4 created)';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST89: window — picked_up / completed 31 days ago -> REVIEW_WINDOW_CLOSED;
--         29 days ago (pickup) still allowed (then soft-deleted by the buyer)
-- ----------------------------------------------------------------------------
do $$
declare
  v_res jsonb;
begin
  perform pg_temp.rv_expect('TEST89a', 'REVIEW_WINDOW_CLOSED', pg_temp.rv_up(pg_temp.rv_id('rv_c'), 10, '5', null, null));
  perform pg_temp.rv_expect('TEST89b', 'REVIEW_WINDOW_CLOSED', pg_temp.rv_up(pg_temp.rv_id('rv_e'), 10, '5', null, null));

  v_res := public.upsert_product_review(pg_temp.rv_id('rv_f'), 10, 4, null, '{}'::text[]);
  if (v_res->>'created')::boolean is not true then
    raise exception 'TEST89c FAILED: 29-day pickup should be inside window: %', v_res;
  end if;
  perform set_config('plk.rv_r5', v_res->>'id', false);
  -- keep the aggregates of the other scenarios unchanged: buyer removes this one again
  perform public.delete_my_review(current_setting('plk.rv_r5')::bigint);
  raise notice 'TEST89c PASSED: 29 days after pickup is inside the 30-day window';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST90: other users cannot review someone else's order or delete the review
-- ----------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"44444444-4444-4444-4444-444444444444","session_id":"aaaaaaaa-4444-4444-4444-444444444444"}', false);
set role authenticated;

do $$
begin
  perform pg_temp.rv_expect('TEST90a', 'REVIEW_NOT_ELIGIBLE', pg_temp.rv_up(pg_temp.rv_id('rv_a'), 10, '1', null, null));
  perform pg_temp.rv_expect('TEST90b', 'REVIEW_NOT_FOUND',
    format('select public.delete_my_review(%s)', current_setting('plk.rv_r1')));
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST91: list_my_reviewable_items (buyer view)
-- ----------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaaa-2222-2222-2222-222222222222"}', false);
set role authenticated;

do $$
declare
  v_list jsonb := public.list_my_reviewable_items(null);
  v_line jsonb;
  v_only_a jsonb := public.list_my_reviewable_items(pg_temp.rv_id('rv_a'));
begin
  v_line := pg_temp.rv_line(v_list, pg_temp.rv_id('rv_a'), 10);
  if v_line is null
     or (v_line->'review'->>'rating')::integer <> 4
     or (v_line->'review'->>'editable')::boolean is not true
     or v_line->>'shop_name' is null
     or v_line->>'deadline_at' is null then
    raise exception 'TEST91a FAILED: A/10 line wrong: %', v_line;
  end if;

  v_line := pg_temp.rv_line(v_list, pg_temp.rv_id('rv_a'), 9611);
  if v_line is null or (v_line->'review'->>'rating')::integer <> 3 then
    raise exception 'TEST91b FAILED: A/9611 line wrong: %', v_line;
  end if;

  v_line := pg_temp.rv_line(v_list, pg_temp.rv_id('rv_b'), 10);
  if v_line is null or (v_line->'review'->>'rating')::integer <> 2 then
    raise exception 'TEST91c FAILED: B/10 line wrong: %', v_line;
  end if;

  -- F/10: its review was soft-deleted (below); the line is eligible again inside the window
  v_line := pg_temp.rv_line(v_list, pg_temp.rv_id('rv_f'), 10);
  if v_line is null or v_line->'review' <> 'null'::jsonb then
    raise exception 'TEST91d FAILED: F/10 should be listed without review: %', v_line;
  end if;

  -- C and E are outside the window and have no review
  if pg_temp.rv_line(v_list, pg_temp.rv_id('rv_c'), 10) is not null
     or pg_temp.rv_line(v_list, pg_temp.rv_id('rv_e'), 10) is not null then
    raise exception 'TEST91e FAILED: expired lines must not be listed';
  end if;

  if jsonb_array_length(v_only_a) <> 2 then
    raise exception 'TEST91f FAILED: p_order_id filter should return 2 lines, got %', v_only_a;
  end if;

  raise notice 'TEST91 PASSED: reviewable list shows eligible/reviewed lines and hides expired ones';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST92: edit after 7 days -> REVIEW_EDIT_EXPIRED (review stays readable)
-- ----------------------------------------------------------------------------
reset role;
update public.product_reviews set created_at = now() - interval '8 days' where id = current_setting('plk.rv_r1')::bigint;

select set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaaa-2222-2222-2222-222222222222"}', false);
set role authenticated;

do $$
declare
  v_line jsonb;
begin
  perform pg_temp.rv_expect('TEST92a', 'REVIEW_EDIT_EXPIRED', pg_temp.rv_up(pg_temp.rv_id('rv_a'), 10, '3', null, null));

  v_line := pg_temp.rv_line(public.list_my_reviewable_items(pg_temp.rv_id('rv_a')), pg_temp.rv_id('rv_a'), 10);
  if (v_line->'review'->>'editable')::boolean is not false then
    raise exception 'TEST92b FAILED: review should be read-only after 7 days: %', v_line;
  end if;
  raise notice 'TEST92b PASSED: review read-only after 7 days';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST93: public product reviews as anon (masked name, no user_id, summary)
-- ----------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claims', '', false);
set role anon;

do $$
declare
  v jsonb;
  v_items jsonb;
  v_r1 jsonb;
begin
  v := public.get_product_reviews(10);
  v_items := v->'items';

  if (v->'summary'->>'count')::integer <> 3
     or (v->'summary'->>'avg_rating')::numeric <> 3.67
     or (v->'summary'->'distribution'->>'2')::integer <> 1
     or (v->'summary'->'distribution'->>'4')::integer <> 1
     or (v->'summary'->'distribution'->>'5')::integer <> 1
     or (v->'summary'->'distribution'->>'1')::integer <> 0 then
    raise exception 'TEST93a FAILED: summary wrong: %', v->'summary';
  end if;

  if jsonb_array_length(v_items) <> 3 then
    raise exception 'TEST93b FAILED: expected 3 visible items: %', v_items;
  end if;

  if position('user_id' in v::text) > 0 or position('Peak4567' in v::text) > 0 then
    raise exception 'TEST93c FAILED: public output leaks identity: %', v;
  end if;

  if exists (select 1 from jsonb_array_elements(v_items) e where e->>'reviewer_name' <> 'สมชาย ใ.') then
    raise exception 'TEST93d FAILED: reviewer name not masked as expected: %', v_items;
  end if;

  select e into v_r1 from jsonb_array_elements(v_items) e where (e->>'id')::bigint = current_setting('plk.rv_r1')::bigint;
  if v_r1 is null or (v_r1->>'edited')::boolean is not true or v_r1->>'comment' <> 'ดีมาก มาก' then
    raise exception 'TEST93e FAILED: r1 public item wrong: %', v_r1;
  end if;

  raise notice 'TEST93 PASSED: anon product reviews: summary 3.67/3, masked names, no user_id';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST94: pagination, limit clamp, rating filter
-- ----------------------------------------------------------------------------
do $$
begin
  if jsonb_array_length(public.get_product_reviews(10, 1, 0)->'items') <> 1
     or jsonb_array_length(public.get_product_reviews(10, 0, 0)->'items') <> 1
     or jsonb_array_length(public.get_product_reviews(10, 20, 3)->'items') <> 0
     or jsonb_array_length(public.get_product_reviews(10, 20, 0, 4)->'items') <> 1
     or jsonb_array_length(public.get_product_reviews(10, 20, 0, 5)->'items') <> 1
     or jsonb_array_length(public.get_product_reviews(10, 20, 0, 3)->'items') <> 0 then
    raise exception 'TEST94a FAILED: pagination/filter wrong';
  end if;
  perform pg_temp.rv_expect('TEST94b', 'RATING_INVALID', 'select public.get_product_reviews(10, 20, 0, 6)');
  raise notice 'TEST94a PASSED: pagination clamp, offset and rating filter';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST95: product 9611 summary (anon); shop summary + shop ratings (anon)
-- ----------------------------------------------------------------------------
do $$
declare
  v jsonb;
  v_shop jsonb;
  v_entry jsonb;
  v_none jsonb;
begin
  v := public.get_product_reviews(9611);
  if (v->'summary'->>'count')::integer <> 1 or (v->'summary'->>'avg_rating')::numeric <> 3.00 then
    raise exception 'TEST95a FAILED: product 9611 summary wrong: %', v->'summary';
  end if;
  raise notice 'TEST95a PASSED: product 9611 summary 3.00 / 1';

  v_shop := public.get_shop_rating_summary(3);
  if (v_shop->>'count')::integer <> 4 or (v_shop->>'avg_rating')::numeric <> 3.50
     or jsonb_array_length(v_shop->'recent') <> 4 then
    raise exception 'TEST95b FAILED: shop 3 summary wrong: %', v_shop;
  end if;
  if position('user_id' in v_shop::text) > 0 then
    raise exception 'TEST95c FAILED: shop summary leaks user_id';
  end if;
  raise notice 'TEST95b PASSED: anon shop summary 3.50 / 4 with recent list, no user_id';

  v := public.get_shop_ratings(array[3, 999999, 3, null]::integer[]);
  if jsonb_array_length(v) <> 2 then
    raise exception 'TEST95d FAILED: expected 2 distinct entries: %', v;
  end if;
  select e into v_entry from jsonb_array_elements(v) e where (e->>'shop_id')::integer = 3;
  select e into v_none from jsonb_array_elements(v) e where (e->>'shop_id')::integer = 999999;
  if (v_entry->>'count')::integer <> 4 or (v_entry->>'avg_rating')::numeric <> 3.50
     or (v_none->>'count')::integer <> 0 or v_none->'avg_rating' <> 'null'::jsonb then
    raise exception 'TEST95e FAILED: shop ratings wrong: %', v;
  end if;
  perform pg_temp.rv_expect('TEST95f', 'VALIDATION_ERROR',
    'select public.get_shop_ratings(array(select generate_series(1, 101)))');
  raise notice 'TEST95d PASSED: get_shop_ratings distinct, zero-review shop = null/0, cap 100';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST96: anon has no direct table access; internal helpers are not executable
-- ----------------------------------------------------------------------------
do $$
begin
  begin
    perform count(*) from public.product_reviews;
    raise exception 'TEST96a FAILED: anon read product_reviews directly';
  exception when insufficient_privilege then
    raise notice 'TEST96a PASSED: anon has no direct select on product_reviews';
  end;

  begin
    perform public.upsert_product_review(pg_temp.rv_id('rv_a'), 10, 5, null, '{}'::text[]);
    raise exception 'TEST96b FAILED: anon executed upsert_product_review';
  exception when insufficient_privilege then
    raise notice 'TEST96b PASSED: anon cannot execute upsert_product_review';
  end;

  begin
    perform app.review_summary(10, null);
    raise exception 'TEST96c FAILED: anon executed app.review_summary';
  exception when insufficient_privilege then
    raise notice 'TEST96c PASSED: app.review_summary not executable by anon';
  end;
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST97: seller (shop owner) replies
-- ----------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"33333333-3333-3333-3333-333333333333","session_id":"aaaaaaaa-3333-3333-3333-333333333333"}', false);
set role authenticated;

do $$
declare
  v jsonb;
begin
  v := public.seller_reply_review(current_setting('plk.rv_r1')::bigint, 'ขอบคุณค่ะ');
  if v->>'seller_reply' <> 'ขอบคุณค่ะ' or v->>'seller_replied_at' is null then
    raise exception 'TEST97a FAILED: %', v;
  end if;
  raise notice 'TEST97a PASSED: shop owner replies to a review';

  perform pg_temp.rv_expect('TEST97b', 'VALIDATION_ERROR',
    format('select public.seller_reply_review(%s, %L)', current_setting('plk.rv_r1'), repeat('ก', 501)));
  perform pg_temp.rv_expect('TEST97c', 'REVIEW_NOT_FOUND',
    'select public.seller_reply_review(999999, ''x'')');

  v := public.seller_reply_review(current_setting('plk.rv_r1')::bigint, '   ');
  if v->'seller_reply' <> 'null'::jsonb or v->'seller_replied_at' <> 'null'::jsonb then
    raise exception 'TEST97d FAILED: empty reply should remove reply: %', v;
  end if;
  raise notice 'TEST97d PASSED: empty reply removes the reply';

  v := public.seller_reply_review(current_setting('plk.rv_r1')::bigint, 'ขอบคุณค่ะ');
  if v->>'seller_reply' <> 'ขอบคุณค่ะ' then
    raise exception 'TEST97e FAILED: re-reply failed: %', v;
  end if;
  raise notice 'TEST97e PASSED: reply can be set again';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST98: seller list (shop 3 only, visible + hidden, unreplied filter)
-- ----------------------------------------------------------------------------
do $$
declare
  v jsonb;
  v_item jsonb;
begin
  v := public.seller_list_reviews(50, 0, false);
  if (v->'summary'->>'count')::integer <> 4 or (v->'summary'->>'avg_rating')::numeric <> 3.50 then
    raise exception 'TEST98a FAILED: seller summary wrong: %', v->'summary';
  end if;
  if jsonb_array_length(v->'items') <> 4 then
    raise exception 'TEST98b FAILED: expected 4 items: %', v;
  end if;
  select e into v_item from jsonb_array_elements(v->'items') e where (e->>'id')::bigint = current_setting('plk.rv_r1')::bigint;
  if v_item->>'product_id' <> '10' or v_item->>'product_name' is null or v_item->>'status' <> 'visible'
     or position('user_id' in v_item::text) > 0 then
    raise exception 'TEST98c FAILED: seller item shape wrong: %', v_item;
  end if;
  if jsonb_array_length(public.seller_list_reviews(50, 0, true)->'items') <> 3 then
    raise exception 'TEST98d FAILED: unreplied filter should return 3';
  end if;
  raise notice 'TEST98 PASSED: seller list summary/items/unreplied filter for own shop';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST99: non-owners cannot reply; non-shop-owner cannot list seller reviews
-- ----------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaaa-2222-2222-2222-222222222222"}', false);
set role authenticated;

do $$
begin
  perform pg_temp.rv_expect('TEST99a', 'FORBIDDEN',
    format('select public.seller_reply_review(%s, ''ปลอม'')', current_setting('plk.rv_r1')));
  perform pg_temp.rv_expect('TEST99b', 'FORBIDDEN', 'select public.seller_list_reviews()');
end;
$$;

reset role;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"44444444-4444-4444-4444-444444444444","session_id":"aaaaaaaa-4444-4444-4444-444444444444"}', false);
set role authenticated;

do $$
begin
  perform pg_temp.rv_expect('TEST99c', 'FORBIDDEN',
    format('select public.seller_reply_review(%s, ''ปลอม'')', current_setting('plk.rv_r1')));
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST100: admin list / moderation (buyer & seller denied)
-- ----------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaaa-2222-2222-2222-222222222222"}', false);
set role authenticated;

do $$
begin
  perform pg_temp.rv_expect('TEST100a', 'FORBIDDEN', 'select public.admin_list_reviews()');
  perform pg_temp.rv_expect('TEST100b', 'FORBIDDEN',
    format('select public.admin_moderate_review(%s, ''hidden'', null)', current_setting('plk.rv_r1')));
end;
$$;

reset role;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"11111111-1111-1111-1111-111111111111","session_id":"aaaaaaaa-1111-1111-1111-111111111111"}', false);
set role authenticated;

do $$
declare
  v jsonb;
begin
  v := public.admin_list_reviews();
  if jsonb_array_length(v->'items') <> 5 then
    raise exception 'TEST100c FAILED: admin should see 5 rows (incl. 1 deleted): %', v;
  end if;
  if jsonb_array_length(public.admin_list_reviews('deleted')->'items') <> 1 then
    raise exception 'TEST100d FAILED: expected 1 deleted row';
  end if;
  v := public.admin_list_reviews(null, 50, 0, 'ทดสอบรีวิว 9611');
  if jsonb_array_length(v->'items') <> 1
     or v->'items'->0->>'product_name' <> 'ทดสอบรีวิว 9611'
     or v->'items'->0->>'shop_name' is null
     or v->'items'->0->>'status' <> 'visible' then
    raise exception 'TEST100e FAILED: search by product name wrong: %', v;
  end if;
  perform pg_temp.rv_expect('TEST100f', 'VALIDATION_ERROR', 'select public.admin_list_reviews(''bogus'')');
  raise notice 'TEST100 PASSED: admin list with status filter, search and validation';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST101: hide hides from public + aggregates; seller still sees it marked hidden
-- ----------------------------------------------------------------------------
do $$
declare
  v jsonb;
  v_item jsonb;
begin
  v := public.admin_moderate_review(current_setting('plk.rv_r3')::bigint, 'hidden', 'ทดสอบซ่อน');
  if v->>'status' <> 'hidden' then
    raise exception 'TEST101a FAILED: %', v;
  end if;
  perform pg_temp.rv_expect('TEST101b', 'VALIDATION_ERROR',
    format('select public.admin_moderate_review(%s, ''deleted'', null)', current_setting('plk.rv_r1')));
  perform pg_temp.rv_expect('TEST101c', 'REVIEW_NOT_FOUND',
    format('select public.admin_moderate_review(%s, ''visible'', null)', current_setting('plk.rv_r5')));

  if (public.get_product_reviews(10)->'summary'->>'count')::integer <> 2
     or (public.get_product_reviews(10)->'summary'->>'avg_rating')::numeric <> 4.50 then
    raise exception 'TEST101d FAILED: hidden review must be excluded from product summary';
  end if;
  if (public.get_shop_rating_summary(3)->>'count')::integer <> 3
     or (public.get_shop_rating_summary(3)->>'avg_rating')::numeric <> 4.00 then
    raise exception 'TEST101e FAILED: hidden review must be excluded from shop summary';
  end if;

  v := public.admin_list_reviews('hidden');
  if jsonb_array_length(v->'items') <> 1
     or v->'items'->0->>'moderation_note' <> 'ทดสอบซ่อน'
     or (v->'items'->0->>'order_id')::integer <> pg_temp.rv_id('rv_b') then
    raise exception 'TEST101g FAILED: admin hidden list wrong: %', v;
  end if;

  raise notice 'TEST101 PASSED: hidden review excluded from public and aggregates';
end;
$$;

-- TEST101f: seller (shop owner) sees the hidden review marked; summary excludes it
reset role;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"33333333-3333-3333-3333-333333333333","session_id":"aaaaaaaa-3333-3333-3333-333333333333"}', false);
set role authenticated;

do $$
declare
  v jsonb := public.seller_list_reviews(50, 0, false);
  v_item jsonb;
begin
  select e into v_item from jsonb_array_elements(v->'items') e where (e->>'id')::bigint = current_setting('plk.rv_r3')::bigint;
  if v_item is null or v_item->>'status' <> 'hidden' or (v->'summary'->>'count')::integer <> 3 then
    raise exception 'TEST101f FAILED: seller should see hidden review marked, summary excludes it: %', v;
  end if;
  raise notice 'TEST101f PASSED: seller sees hidden review marked; summary excludes it';
end;
$$;

reset role;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"11111111-1111-1111-1111-111111111111","session_id":"aaaaaaaa-1111-1111-1111-111111111111"}', false);
set role authenticated;

-- audit record for the moderation (superuser read of audit_log)
reset role;
do $$
begin
  if (select count(*) from public.audit_log where action = 'review.moderated' and entity_id = current_setting('plk.rv_r3')) <> 1 then
    raise exception 'TEST102 FAILED: audit review.moderated missing';
  end if;
  raise notice 'TEST102 PASSED: admin moderation writes audit review.moderated';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST103: unhide restores visibility
-- ----------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"11111111-1111-1111-1111-111111111111","session_id":"aaaaaaaa-1111-1111-1111-111111111111"}', false);
set role authenticated;

do $$
begin
  perform public.admin_moderate_review(current_setting('plk.rv_r3')::bigint, 'visible', null);
  if (public.get_product_reviews(10)->'summary'->>'count')::integer <> 3
     or (public.get_product_reviews(10)->'summary'->>'avg_rating')::numeric <> 3.67 then
    raise exception 'TEST103a FAILED: unhidden review should count again';
  end if;
  if (public.get_shop_rating_summary(3)->>'avg_rating')::numeric <> 3.50 then
    raise exception 'TEST103b FAILED: shop average after unhide wrong';
  end if;
  raise notice 'TEST103 PASSED: unhide restores product 3.67/3 and shop 3.50/4';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST103b–d: moderation cannot be bypassed by the buyer
--   b) buyer cannot delete a hidden review; c) buyer edit keeps it hidden;
--   d) a moderated review that is deleted cannot be revived by upsert
-- ----------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"11111111-1111-1111-1111-111111111111","session_id":"aaaaaaaa-1111-1111-1111-111111111111"}', false);
set role authenticated;

do $$
begin
  perform public.admin_moderate_review(current_setting('plk.rv_r3')::bigint, 'hidden', 'ซ่อนเพื่อทดสอบ');
end;
$$;

reset role;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaaa-2222-2222-2222-222222222222"}', false);
set role authenticated;

do $$
declare
  v_res jsonb;
begin
  perform pg_temp.rv_expect('TEST103b', 'FORBIDDEN',
    format('select public.delete_my_review(%s)', current_setting('plk.rv_r3')));

  v_res := public.upsert_product_review(pg_temp.rv_id('rv_b'), 10, 2, 'แก้ระหว่างถูกซ่อน', '{}'::text[]);
  if (v_res->>'created')::boolean is not false or (v_res->>'id') <> current_setting('plk.rv_r3') then
    raise exception 'TEST103c FAILED: edit of hidden review should update same row: %', v_res;
  end if;
  raise notice 'TEST103c PASSED: buyer edit of a hidden review keeps the row hidden';
end;
$$;

reset role;
do $$
begin
  if (select status from public.product_reviews where id = current_setting('plk.rv_r3')::bigint) <> 'hidden'
     or (select moderation_note from public.product_reviews where id = current_setting('plk.rv_r3')::bigint) <> 'ซ่อนเพื่อทดสอบ'
     or (select moderated_at from public.product_reviews where id = current_setting('plk.rv_r3')::bigint) is null then
    raise exception 'TEST103d FAILED: moderation state changed by buyer path';
  end if;

  -- simulate a moderated review that is somehow soft-deleted
  update public.product_reviews set status = 'deleted' where id = current_setting('plk.rv_r3')::bigint;
end;
$$;

reset role;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaaa-2222-2222-2222-222222222222"}', false);
set role authenticated;

do $$
begin
  perform pg_temp.rv_expect('TEST103e', 'FORBIDDEN',
    pg_temp.rv_up(pg_temp.rv_id('rv_b'), 10, '2', null, null));
end;
$$;

reset role;
do $$
begin
  if (select status from public.product_reviews where id = current_setting('plk.rv_r3')::bigint) <> 'deleted'
     or (select moderation_note from public.product_reviews where id = current_setting('plk.rv_r3')::bigint) <> 'ซ่อนเพื่อทดสอบ' then
    raise exception 'TEST103f FAILED: moderated deleted review was revived or its note cleared';
  end if;
  raise notice 'TEST103f PASSED: moderated deleted review is not revived and keeps moderation fields';

  -- restore the fixture state used by later scenarios
  update public.product_reviews
     set status = 'visible', moderation_note = null, moderated_by = null, moderated_at = null
   where id = current_setting('plk.rv_r3')::bigint;
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST104: buyer soft-delete, then re-review starts a new review (same row)
-- ----------------------------------------------------------------------------
reset role;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"44444444-4444-4444-4444-444444444444","session_id":"aaaaaaaa-4444-4444-4444-444444444444"}', false);
set role authenticated;

do $$
begin
  perform pg_temp.rv_expect('TEST104a', 'REVIEW_NOT_FOUND',
    format('select public.delete_my_review(%s)', current_setting('plk.rv_r2')));
end;
$$;

reset role;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaaa-2222-2222-2222-222222222222"}', false);
set role authenticated;

do $$
declare
  v jsonb;
  v_res jsonb;
begin
  v := public.delete_my_review(current_setting('plk.rv_r2')::bigint);
  if v->>'status' <> 'deleted' then
    raise exception 'TEST104b FAILED: %', v;
  end if;
  perform pg_temp.rv_expect('TEST104c', 'REVIEW_NOT_FOUND',
    format('select public.delete_my_review(%s)', current_setting('plk.rv_r2')));

  if (public.get_product_reviews(9611)->'summary'->>'count')::integer <> 0
     or (public.get_product_reviews(9611)->'summary'->>'avg_rating') is not null then
    raise exception 'TEST104d FAILED: deleted review must leave aggregates';
  end if;
  if (public.get_shop_rating_summary(3)->>'count')::integer <> 3
     or (public.get_shop_rating_summary(3)->>'avg_rating')::numeric <> 3.67 then
    raise exception 'TEST104e FAILED: shop summary after delete wrong';
  end if;

  v_res := public.upsert_product_review(pg_temp.rv_id('rv_a'), 9611, 5, 'ใหม่อีกครั้ง', '{}'::text[]);
  if (v_res->>'created')::boolean is not true or (v_res->>'id') <> current_setting('plk.rv_r2') then
    raise exception 'TEST104f FAILED: re-review after delete should restart the same line: %', v_res;
  end if;

  if (public.get_product_reviews(9611)->'summary'->>'avg_rating')::numeric <> 5.00 then
    raise exception 'TEST104g FAILED: re-review rating not counted';
  end if;
  if (public.get_shop_rating_summary(3)->>'avg_rating')::numeric <> 4.00 then
    raise exception 'TEST104h FAILED: shop average after re-review wrong';
  end if;

  raise notice 'TEST104 PASSED: delete is soft and re-review restarts the line; aggregates follow';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST105: notifications (superuser read of notification_outbox)
-- ----------------------------------------------------------------------------
reset role;
do $$
begin
  -- creations: r1, r2, r3, r4, r5, r2 re-review => 6 for the seller
  if (select count(*) from public.notification_outbox where kind = 'review_received' and user_id = 3) <> 6 then
    raise exception 'TEST105a FAILED: review_received count = %',
      (select count(*) from public.notification_outbox where kind = 'review_received' and user_id = 3);
  end if;
  if exists (select 1 from public.notification_outbox where kind = 'review_received' and coalesce(data->>'review_id', '') = '') then
    raise exception 'TEST105b FAILED: review_received without review_id';
  end if;
  -- replies: first reply + re-reply after removal => 2 for the buyer
  if (select count(*) from public.notification_outbox where kind = 'review_replied' and user_id = 2) <> 2 then
    raise exception 'TEST105c FAILED: review_replied count = %',
      (select count(*) from public.notification_outbox where kind = 'review_replied' and user_id = 2);
  end if;
  raise notice 'TEST105 PASSED: review_received to shop owner (6) and review_replied to buyer (2)';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST106: global switch — creating/editing blocked, reading still works
-- ----------------------------------------------------------------------------
update public.system_settings set allow_customer_reviews = false where id = 1;

reset role;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"22222222-2222-2222-2222-222222222222","session_id":"aaaaaaaa-2222-2222-2222-222222222222"}', false);
set role authenticated;

do $$
begin
  perform pg_temp.rv_expect('TEST106a', 'REVIEWS_DISABLED', pg_temp.rv_up(pg_temp.rv_id('rv_a'), 10, '4', null, null));
  perform pg_temp.rv_expect('TEST106b', 'REVIEWS_DISABLED', pg_temp.rv_up(pg_temp.rv_id('rv_f'), 10, '4', null, null));
  if (public.get_product_reviews(10)->'summary'->>'count')::integer <> 3 then
    raise exception 'TEST106c FAILED: existing reviews must stay readable while disabled';
  end if;
  if public.get_public_settings()->>'allow_customer_reviews' <> 'false' then
    raise exception 'TEST106d FAILED: get_public_settings should expose false';
  end if;
  raise notice 'TEST106 PASSED: switch off blocks writes, reads and public flag still work';
end;
$$;

reset role;
update public.system_settings set allow_customer_reviews = true where id = 1;

set role anon;
do $$
begin
  if public.get_public_settings()->>'allow_customer_reviews' <> 'true' then
    raise exception 'TEST107 FAILED: get_public_settings should expose true again';
  end if;
  -- V2/V3 keys kept
  if not (public.get_public_settings() ? 'fulfillment' and public.get_public_settings() ? 'legal'
          and public.get_public_settings() ? 'image_limit') then
    raise exception 'TEST107b FAILED: get_public_settings lost existing keys';
  end if;
  raise notice 'TEST107 PASSED: get_public_settings exposes allow_customer_reviews and keeps existing keys';
end;
$$;

-- ----------------------------------------------------------------------------
-- TEST108: masked name rules (superuser calls the internal helper)
-- ----------------------------------------------------------------------------
reset role;
do $$
declare
  v_username text;
begin
  if app.review_masked_name(2) <> 'สมชาย ใ.' then
    raise exception 'TEST108a FAILED: first + last initial: %', app.review_masked_name(2);
  end if;
  if app.review_masked_name(3) <> 'Somchai K.' then
    raise exception 'TEST108b FAILED: %', app.review_masked_name(3);
  end if;
  if app.review_masked_name(4) <> 'Onsite S.' then
    raise exception 'TEST108c FAILED: %', app.review_masked_name(4);
  end if;

  update public.users set first_name = null, last_name = null where id = 2;
  select username into v_username from public.users where id = 2;
  if app.review_masked_name(2) <> left(v_username, 2) || '***' then
    raise exception 'TEST108d FAILED: username fallback: %', app.review_masked_name(2);
  end if;
  update public.users set first_name = 'สมชาย', last_name = 'ใจดี' where id = 2;

  raise notice 'TEST108 PASSED: masked names (first + last initial, username fallback)';
end;
$$;

-- ----------------------------------------------------------------------------
-- Cleanup of fixture names (restore legacy values)
-- ----------------------------------------------------------------------------
update public.users set first_name = null, last_name = null where id = 2;
update public.users set first_name = 'Somchai', last_name = 'Khaidee' where id = 3;

reset role;
select set_config('request.jwt.claims', '', false);
