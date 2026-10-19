-- ============================================================================
-- smoke_10_stock_ledger.sql
-- Tests for supabase/migrations/20261016000200_stock_ledger_image_limits.sql
--   stock_movements ledger (trigger on products.stock), seller_adjust_stock,
--   get_stock_movements, get_upload_limits, product image limit sync.
-- Each TESTn prints "TESTn PASSED: ..." as a NOTICE; failures RAISE and abort.
-- ============================================================================

set client_min_messages = notice;

-- ---------------------------------------------------------------------------
-- Fixtures (stk_ prefix)
-- ---------------------------------------------------------------------------
insert into users (username, password_hash, level, first_name, last_name, phone)
values
  ('stk_admin',  'x', 'admin', 'Admin',  'Stock', '0810000001'),
  ('stk_seller', 'x', 'user',  'Seller', 'Stock', '0810000002'),
  ('stk_other',  'x', 'user',  'Other',  'Stock', '0810000003'),
  ('stk_buyer',  'x', 'user',  'Buyer',  'Stock', '0810000004')
on conflict do nothing;

-- INSERT of a product with stock 10 is itself a ledger event (opening movement)
insert into products (name, price, stock, status, added_by)
values ('stk_p1', 100, 10, 'อนุมัติ', 'stk_seller'),
       ('stk_p2',  40,  5, 'อนุมัติ', 'stk_other');

drop table if exists stk_state;
create temp table stk_state (k text primary key, v text);

-- ---------------------------------------------------------------------------
-- TEST1: opening movement from INSERT is recorded (reason seller_restock, delta = 10)
-- ---------------------------------------------------------------------------
do $t$
declare
  v_p1 integer := (select id from products where name = 'stk_p1');
  v_row record;
begin
  select * into v_row from stock_movements where product_id = v_p1 order by id limit 1;
  if v_row is null or v_row.delta <> 10 or v_row.stock_after <> 10 or v_row.reason <> 'seller_restock' then
    raise exception 'TEST1 FAILED: opening movement = % / % / %', v_row.delta, v_row.stock_after, v_row.reason;
  end if;
  raise notice 'TEST1 PASSED: INSERT product records opening movement (+10, seller_restock)';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST2: seller_adjust_stock restock by owner -> stock 15, ledger row with actor/note
-- ---------------------------------------------------------------------------
do $t$
declare
  v_seller integer := (select id from users where username = 'stk_seller');
  v_p1 integer := (select id from products where name = 'stk_p1');
  v_res jsonb;
  v_row record;
begin
  v_res := public.seller_adjust_stock(v_seller, v_p1, 5, 'seller_restock', 'เติมของรอบแรก');
  if (v_res->>'stock')::int <> 15 or (v_res->>'product_id')::int <> v_p1 then
    raise exception 'TEST2 FAILED: result %', v_res;
  end if;
  select * into v_row from stock_movements where id = (v_res->>'movement_id')::bigint;
  if v_row.delta <> 5 or v_row.stock_after <> 15 or v_row.reason <> 'seller_restock'
     or v_row.actor_user_id <> v_seller or v_row.note <> 'เติมของรอบแรก' or v_row.order_id is not null then
    raise exception 'TEST2 FAILED: ledger row %/%/%/%/%', v_row.delta, v_row.stock_after, v_row.reason, v_row.actor_user_id, v_row.note;
  end if;
  if (select stock from products where id = v_p1) <> 15 then
    raise exception 'TEST2 FAILED: products.stock not updated';
  end if;
  raise notice 'TEST2 PASSED: seller_adjust_stock restock -> stock 15, ledger row has actor and note';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST3: seller_adjust (decrease) -> stock 12, reason seller_adjust
-- ---------------------------------------------------------------------------
do $t$
declare
  v_seller integer := (select id from users where username = 'stk_seller');
  v_p1 integer := (select id from products where name = 'stk_p1');
  v_res jsonb;
  v_row record;
begin
  v_res := public.seller_adjust_stock(v_seller, v_p1, -3, 'seller_adjust', 'ของเสีย');
  select * into v_row from stock_movements where id = (v_res->>'movement_id')::bigint;
  if (v_res->>'stock')::int <> 12 or v_row.delta <> -3 or v_row.reason <> 'seller_adjust' or v_row.stock_after <> 12 then
    raise exception 'TEST3 FAILED: result %, row %/%/%', v_res, v_row.delta, v_row.reason, v_row.stock_after;
  end if;
  raise notice 'TEST3 PASSED: seller_adjust decrease -> stock 12, reason seller_adjust';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST4: invalid inputs are rejected and leave stock/ledger unchanged
-- ---------------------------------------------------------------------------
do $t$
declare
  v_seller integer := (select id from users where username = 'stk_seller');
  v_p1 integer := (select id from products where name = 'stk_p1');
  v_count_before bigint;
  v_stock_before integer;
  v_cases text[][] := array[
    array['0',        'seller_restock', 'delta 0'],
    array['-1',       'seller_restock', 'restock negative'],
    array['-100',     'seller_adjust',  'below zero'],
    array['1',        'admin_adjust',   'seller using admin_adjust'],
    array['1',        'hack',           'unknown reason'],
    array['100001',   'seller_restock', 'over 100000']
  ];
  v_i integer;
  v_msg text;
begin
  select count(*) into v_count_before from stock_movements where product_id = v_p1;
  select stock into v_stock_before from products where id = v_p1;
  for v_i in 1 .. array_length(v_cases, 1) loop
    v_msg := null;
    begin
      perform public.seller_adjust_stock(v_seller, v_p1, v_cases[v_i][1]::int, v_cases[v_i][2], null);
    exception when others then
      v_msg := sqlerrm;
    end;
    if v_msg is null then
      raise exception 'TEST4 FAILED: accepted invalid case (%)', v_cases[v_i][3];
    end if;
  end loop;
  if (select stock from products where id = v_p1) <> v_stock_before
     or (select count(*) from stock_movements where product_id = v_p1) <> v_count_before then
    raise exception 'TEST4 FAILED: stock or ledger changed by rejected calls';
  end if;
  raise notice 'TEST4 PASSED: % invalid adjust calls rejected, no stock/ledger change', array_length(v_cases, 1);
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST5: a different seller cannot adjust someone else's product; buyer/unknown user rejected
-- ---------------------------------------------------------------------------
do $t$
declare
  v_other integer := (select id from users where username = 'stk_other');
  v_buyer integer := (select id from users where username = 'stk_buyer');
  v_p1 integer := (select id from products where name = 'stk_p1');
  v_msg_other text := null;
  v_msg_buyer text := null;
  v_msg_unknown text := null;
begin
  begin
    perform public.seller_adjust_stock(v_other, v_p1, 1, 'seller_restock', null);
  exception when others then v_msg_other := sqlerrm;
  end;
  begin
    perform public.seller_adjust_stock(v_buyer, v_p1, 1, 'seller_restock', null);
  exception when others then v_msg_buyer := sqlerrm;
  end;
  begin
    perform public.seller_adjust_stock(999999, v_p1, 1, 'seller_restock', null);
  exception when others then v_msg_unknown := sqlerrm;
  end;
  if v_msg_other is null or v_msg_buyer is null or v_msg_unknown is null then
    raise exception 'TEST5 FAILED: a non-owner call was accepted';
  end if;
  if (select stock from products where id = v_p1) <> 12 then
    raise exception 'TEST5 FAILED: stock changed by unauthorized call';
  end if;
  raise notice 'TEST5 PASSED: non-owner, buyer and unknown user cannot adjust stock';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST6: admin can adjust any product with admin_adjust
-- ---------------------------------------------------------------------------
do $t$
declare
  v_admin integer := (select id from users where username = 'stk_admin');
  v_p2 integer := (select id from products where name = 'stk_p2');
  v_res jsonb;
  v_row record;
begin
  v_res := public.seller_adjust_stock(v_admin, v_p2, 2, 'admin_adjust', 'ตรวจนับ');
  select * into v_row from stock_movements where id = (v_res->>'movement_id')::bigint;
  if (v_res->>'stock')::int <> 7 or v_row.reason <> 'admin_adjust' or v_row.actor_user_id <> v_admin then
    raise exception 'TEST6 FAILED: result %, reason %', v_res, v_row.reason;
  end if;
  raise notice 'TEST6 PASSED: admin adjusts another seller product with admin_adjust';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST7: escrow create_order deducts stock -> ledger 'order' with order_id and buyer as actor;
--        escrow cancel_order restocks -> ledger 'cancel_restock' (+2)
-- ---------------------------------------------------------------------------
do $t$
declare
  v_buyer integer := (select id from users where username = 'stk_buyer');
  v_admin integer := (select id from users where username = 'stk_admin');
  v_p1 integer := (select id from products where name = 'stk_p1');
  v_res json;
  v_oid integer;
  v_row record;
  v_stock_before integer;
begin
  select stock into v_stock_before from products where id = v_p1;
  v_res := public.create_order(v_buyer, jsonb_build_array(jsonb_build_object('product_id', v_p1, 'qty', 2)), null, null, 'school');
  v_oid := (v_res->'orders'->0->>'id')::integer;

  select * into v_row from stock_movements
  where product_id = v_p1 order by id desc limit 1;
  if v_row.reason <> 'order' or v_row.delta <> -2 or v_row.order_id <> v_oid
     or v_row.actor_user_id <> v_buyer or v_row.stock_after <> v_stock_before - 2 then
    raise exception 'TEST7 FAILED: order ledger row reason %, delta %, order %, actor %',
      v_row.reason, v_row.delta, v_row.order_id, v_row.actor_user_id;
  end if;

  perform public.cancel_order(v_oid, v_admin, 'ทดสอบ');
  select * into v_row from stock_movements
  where product_id = v_p1 order by id desc limit 1;
  if v_row.reason <> 'cancel_restock' or v_row.delta <> 2 or v_row.stock_after <> v_stock_before then
    raise exception 'TEST7 FAILED: restock ledger row reason %, delta %', v_row.reason, v_row.delta;
  end if;

  insert into stk_state values ('order_id', v_oid::text) on conflict (k) do update set v = excluded.v;
  raise notice 'TEST7 PASSED: create_order -> ledger order(-2, order_id, buyer); cancel_order -> cancel_restock(+2)';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST8: get_stock_movements returns the expected shape, newest first, and the chain adds up
-- ---------------------------------------------------------------------------
do $t$
declare
  v_seller integer := (select id from users where username = 'stk_seller');
  v_p1 integer := (select id from products where name = 'stk_p1');
  v_json jsonb;
  v_first jsonb;
  v_keys text[];
  v_bad integer;
begin
  v_json := public.get_stock_movements(v_seller, v_p1, 50);
  if jsonb_typeof(v_json) <> 'array' or jsonb_array_length(v_json) < 5 then
    raise exception 'TEST8 FAILED: expected array with >= 5 rows, got %', v_json;
  end if;
  v_first := v_json->0;
  select array_agg(k order by k) into v_keys from jsonb_object_keys(v_first) k;
  if v_keys <> array['actor_name','created_at','delta','id','note','order_id','reason','stock_after'] then
    raise exception 'TEST8 FAILED: keys %', v_keys;
  end if;
  if (v_first->>'stock_after')::int <> (select stock from products where id = v_p1) then
    raise exception 'TEST8 FAILED: newest stock_after does not match products.stock';
  end if;
  if (v_json->0->>'id')::bigint < (v_json->1->>'id')::bigint then
    raise exception 'TEST8 FAILED: not ordered newest first';
  end if;

  -- running balance check over the whole ledger of this product
  select count(*) into v_bad from (
    select stock_after, delta,
           lag(stock_after) over (order by id) as prev_after
    from stock_movements where product_id = v_p1
  ) x
  where prev_after is not null and stock_after <> prev_after + delta;
  if v_bad <> 0 then
    raise exception 'TEST8 FAILED: % ledger rows break the running balance', v_bad;
  end if;
  if (select sum(delta) from stock_movements where product_id = v_p1) <> (select stock from products where id = v_p1) then
    raise exception 'TEST8 FAILED: sum(delta) differs from products.stock';
  end if;
  raise notice 'TEST8 PASSED: get_stock_movements shape OK, newest first, running balance == products.stock';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST9: get_stock_movements access: owner and admin OK; other seller, buyer forbidden
-- ---------------------------------------------------------------------------
do $t$
declare
  v_seller integer := (select id from users where username = 'stk_seller');
  v_admin integer := (select id from users where username = 'stk_admin');
  v_other integer := (select id from users where username = 'stk_other');
  v_buyer integer := (select id from users where username = 'stk_buyer');
  v_p1 integer := (select id from products where name = 'stk_p1');
  v_msg_other text := null;
  v_msg_buyer text := null;
begin
  if jsonb_array_length(public.get_stock_movements(v_admin, v_p1, 5)) <> 5 then
    raise exception 'TEST9 FAILED: admin could not read ledger';
  end if;
  if jsonb_array_length(public.get_stock_movements(p_user_id => v_seller, p_product_id => v_p1)) = 0 then
    raise exception 'TEST9 FAILED: owner could not read ledger';
  end if;
  begin
    perform public.get_stock_movements(v_other, v_p1, 5);
  exception when others then v_msg_other := sqlerrm;
  end;
  begin
    perform public.get_stock_movements(v_buyer, v_p1, 5);
  exception when others then v_msg_buyer := sqlerrm;
  end;
  if v_msg_other is null or v_msg_buyer is null then
    raise exception 'TEST9 FAILED: non-owner read the ledger';
  end if;
  raise notice 'TEST9 PASSED: ledger readable by owner and admin only';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST10: limit is applied and clamped (0 -> 1 row, 9999 -> at most 200)
-- ---------------------------------------------------------------------------
do $t$
declare
  v_seller integer := (select id from users where username = 'stk_seller');
  v_p1 integer := (select id from products where name = 'stk_p1');
begin
  if jsonb_array_length(public.get_stock_movements(v_seller, v_p1, 2)) <> 2 then
    raise exception 'TEST10 FAILED: limit 2 did not return 2 rows';
  end if;
  if jsonb_array_length(public.get_stock_movements(v_seller, v_p1, 0)) <> 1 then
    raise exception 'TEST10 FAILED: limit 0 should clamp to 1 row';
  end if;
  if jsonb_array_length(public.get_stock_movements(v_seller, v_p1, 9999)) > 200 then
    raise exception 'TEST10 FAILED: limit not capped at 200';
  end if;
  raise notice 'TEST10 PASSED: get_stock_movements limit clamped to 1..200';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST11: direct SQL stock change (no GUC) is still captured with safe defaults;
--         an unknown GUC reason is ignored instead of breaking the update
-- ---------------------------------------------------------------------------
do $t$
declare
  v_p2 integer := (select id from products where name = 'stk_p2');
  v_row record;
begin
  update products set stock = stock - 1 where id = v_p2;
  select * into v_row from stock_movements where product_id = v_p2 order by id desc limit 1;
  if v_row.reason <> 'order' or v_row.delta <> -1 then
    raise exception 'TEST11 FAILED: default decrease reason % / delta %', v_row.reason, v_row.delta;
  end if;

  perform set_config('plk.stock_reason', 'bogus_reason', true);
  update products set stock = stock + 1 where id = v_p2;
  select * into v_row from stock_movements where product_id = v_p2 order by id desc limit 1;
  if v_row.reason <> 'cancel_restock' or v_row.delta <> 1 then
    raise exception 'TEST11 FAILED: invalid GUC not ignored (reason %)', v_row.reason;
  end if;
  perform set_config('plk.stock_reason', '', true);
  raise notice 'TEST11 PASSED: direct UPDATE captured (order / cancel_restock defaults), invalid GUC ignored';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST12: privileges: app roles cannot read/write the ledger table directly;
--         get_upload_limits is anon-callable; seller_adjust_stock is not
-- ---------------------------------------------------------------------------
do $t$
begin
  if has_table_privilege('anon', 'public.stock_movements', 'SELECT')
     or has_table_privilege('authenticated', 'public.stock_movements', 'SELECT')
     or has_table_privilege('authenticated', 'public.stock_movements', 'INSERT') then
    raise exception 'TEST12 FAILED: anon/authenticated can access stock_movements directly';
  end if;
  if not has_function_privilege('anon', 'public.get_upload_limits()', 'EXECUTE') then
    raise exception 'TEST12 FAILED: anon cannot execute get_upload_limits';
  end if;
  if has_function_privilege('anon', 'public.seller_adjust_stock(integer,integer,integer,text,text)', 'EXECUTE') = false
     and has_function_privilege('authenticated', 'public.seller_adjust_stock(integer,integer,integer,text,text)', 'EXECUTE') = false then
    raise exception 'TEST12 FAILED: seller_adjust_stock not granted to app roles';
  end if;
  raise notice 'TEST12 PASSED: ledger table is RPC-only; get_upload_limits anon-callable';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST13: get_upload_limits returns the defaults, and changing the setting syncs the bucket
-- ---------------------------------------------------------------------------
do $t$
declare
  v_json jsonb;
  v_size bigint;
  v_msg text := null;
begin
  v_json := public.get_upload_limits();
  if (v_json->>'product_image_max_kb')::int <> 1024 or (v_json->>'product_image_max_dimension')::int <> 1600 then
    raise exception 'TEST13 FAILED: defaults %', v_json;
  end if;

  insert into storage.buckets (id, name, public, file_size_limit)
  values ('product-images', 'product-images', true, 1)
  on conflict (id) do nothing;

  update system_settings set product_image_max_kb = 2048 where id = 1;
  select file_size_limit into v_size from storage.buckets where id = 'product-images';
  if v_size <> 2048 * 1024 then
    raise exception 'TEST13 FAILED: bucket file_size_limit % (expected %)', v_size, 2048 * 1024;
  end if;
  if (public.get_upload_limits()->>'product_image_max_kb')::int <> 2048 then
    raise exception 'TEST13 FAILED: get_upload_limits did not reflect the new value';
  end if;

  begin
    update system_settings set product_image_max_kb = 50 where id = 1;
  exception when others then v_msg := sqlerrm;
  end;
  if v_msg is null then
    raise exception 'TEST13 FAILED: out-of-range product_image_max_kb accepted';
  end if;

  update system_settings set product_image_max_kb = 1024 where id = 1;
  raise notice 'TEST13 PASSED: get_upload_limits defaults 1024/1600, bucket limit synced, range enforced';
end
$t$;
