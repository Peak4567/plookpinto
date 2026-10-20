-- stage: pre
-- ============================================================================
-- smoke_51_products_view_shop_id.sql
-- ทดสอบ 20261020000100_products_view_shop_id.sql (ซ่อม view ที่ยังไม่มี shop_id)
--   * หลัง migration ปกติ: v_products_with_shop มี shop_id และค่าตรงกับร้านของสินค้า
--   * จำลอง view แบบ legacy ของฐานข้อมูลจริง (ไม่มี shop_id) แล้วเรียกตัวซ่อม:
--     คอลัมน์เดิม/ลำดับเดิมคงอยู่, shop_id ถูกต่อท้าย, ค่า shop_id ถูกต้อง,
--     เรียกซ้ำไม่เปลี่ยนอะไร (idempotent) และสิทธิ์ anon/authenticated ยังอ่านได้
--   * จำลอง view ที่มีตัวกรองอยู่แล้ว (แบบ cutover): ตัวซ่อมต้องคงตัวกรองไว้
--     (anon ยังไม่เห็นสินค้าที่ไม่อนุมัติ)
-- Fixtures: pv51_ prefix
-- ============================================================================

set client_min_messages = notice;

insert into public.users (username, password_hash, level, first_name)
values ('pv51_seller', 'x', 'user', 'PV51');

insert into public.shops (user_id, shop_name, category, status)
select id, 'pv51_shop', 'ผัก', 'approved'::public.shop_status
  from public.users
 where username = 'pv51_seller';

insert into public.products (id, name, price, stock, status, added_by)
values
  (995151, 'pv51_p1', 10, 5, 'อนุมัติ', 'pv51_seller'),
  (995152, 'pv51_pending', 20, 5, 'รออนุมัติ', 'pv51_seller');

-- ---------------------------------------------------------------------------
-- TEST1: หลัง migration ปกติ view มี shop_id และค่า shop_id ชี้ไปที่ร้านของสินค้า
-- ---------------------------------------------------------------------------
do $t$
declare
  v_shop integer;
  v_got integer;
begin
  select id into v_shop from public.shops where shop_name = 'pv51_shop';
  select shop_id into v_got from public.v_products_with_shop where name = 'pv51_p1';
  if v_got is distinct from v_shop then
    raise exception 'TEST1 FAILED: shop_id ของ pv51_p1 = % (คาดว่า %)', v_got, v_shop;
  end if;
  raise notice 'TEST1 PASSED: v_products_with_shop มี shop_id และชี้ร้านถูกต้อง';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST2: จำลอง view legacy (ไม่มี shop_id) แล้วซ่อม — คงคอลัมน์/ลำดับเดิม, เติมท้าย, idempotent
-- ---------------------------------------------------------------------------
do $t$
declare
  v_cols text;
  v_shop integer;
  v_got integer;
begin
  perform test.as_owner();
  select id into v_shop from public.shops where shop_name = 'pv51_shop';

  drop view public.v_products_with_shop;
  create view public.v_products_with_shop as
  select p.id, p.name, p.price, p.image_url, p.sold, s.shop_name,
         p.stock, p.status, p.is_promoted, p.created_at
    from public.products p
    left join public.users u on u.username = p.added_by
    left join public.shops s on s.user_id = u.id;
  grant select on public.v_products_with_shop to anon, authenticated;

  perform app.ensure_products_view_shop_id();

  select string_agg(column_name, ',' order by ordinal_position) into v_cols
    from information_schema.columns
   where table_schema = 'public' and table_name = 'v_products_with_shop';
  if v_cols <> 'id,name,price,image_url,sold,shop_name,stock,status,is_promoted,created_at,shop_id' then
    raise exception 'TEST2 FAILED: คอลัมน์หลังซ่อมไม่ถูกต้อง (%)', v_cols;
  end if;

  select shop_id into v_got from public.v_products_with_shop where name = 'pv51_p1';
  if v_got is distinct from v_shop then
    raise exception 'TEST2 FAILED: shop_id หลังซ่อม = % (คาดว่า %)', v_got, v_shop;
  end if;

  if not has_table_privilege('anon', 'public.v_products_with_shop', 'SELECT')
     or not has_table_privilege('authenticated', 'public.v_products_with_shop', 'SELECT') then
    raise exception 'TEST2 FAILED: สิทธิ์ SELECT ของ anon/authenticated หายไป';
  end if;

  -- เรียกซ้ำ: ต้องไม่เปลี่ยนโครงสร้าง/ข้อมูล
  perform app.ensure_products_view_shop_id();
  select string_agg(column_name, ',' order by ordinal_position) into v_cols
    from information_schema.columns
   where table_schema = 'public' and table_name = 'v_products_with_shop';
  if v_cols <> 'id,name,price,image_url,sold,shop_name,stock,status,is_promoted,created_at,shop_id' then
    raise exception 'TEST2 FAILED: เรียกซ้ำแล้วคอลัมน์เปลี่ยน (%)', v_cols;
  end if;

  raise notice 'TEST2 PASSED: ซ่อม view legacy ได้ คงคอลัมน์เดิมและ idempotent';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST3: view ที่มีตัวกรองอยู่แล้ว (แบบ cutover) — ซ่อมแล้วต้องยังกรองสินค้าไม่อนุมัติ
-- ---------------------------------------------------------------------------
do $t$
declare
  v_n integer;
begin
  perform test.as_owner();

  drop view public.v_products_with_shop;
  create view public.v_products_with_shop as
  select p.id, p.name, p.price, p.image_url, p.sold, s.shop_name,
         p.stock, p.status, p.is_promoted, p.created_at
    from public.products p
    left join public.users u on u.username = p.added_by
    left join public.shops s on s.user_id = u.id
   where p.status = 'อนุมัติ'
      or p.added_by = app.current_username()
      or app.is_admin();
  grant select on public.v_products_with_shop to anon, authenticated;

  perform app.ensure_products_view_shop_id();

  if not exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'v_products_with_shop' and column_name = 'shop_id'
  ) then
    raise exception 'TEST3 FAILED: ไม่มี shop_id หลังซ่อม view ที่มีตัวกรอง';
  end if;

  perform test.as_anon();
  select count(*) into v_n from public.v_products_with_shop where status <> 'อนุมัติ';
  perform test.logout();
  if v_n <> 0 then
    raise exception 'TEST3 FAILED: anon เห็นสินค้าไม่อนุมัติ % แถว (ตัวกรองหาย)', v_n;
  end if;

  raise notice 'TEST3 PASSED: ซ่อม view ที่มีตัวกรองแล้วยังคงตัวกรองเดิม';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST4: จำลอง view แบบฐานข้อมูลจริง (มี added_by/sale_price และลำดับต่างจาก harness)
--        ซ่อมแล้วต้องคงคอลัมน์เสริมเหล่านั้นไว้ ไม่ใช่สร้างใหม่แบบตายตัว
-- ---------------------------------------------------------------------------
do $t$
declare
  v_cols text;
  v_shop integer;
  v_got integer;
  v_sale numeric;
begin
  perform test.as_owner();
  select id into v_shop from public.shops where shop_name = 'pv51_shop';

  drop view public.v_products_with_shop;
  create view public.v_products_with_shop as
  select p.id, p.name, p.price, p.stock, p.status, p.added_by, p.created_at,
         p.image_url, p.sold, p.is_promoted, p.sale_price, s.shop_name
    from public.products p
    left join public.users u on u.username = p.added_by
    left join public.shops s on s.user_id = u.id;
  grant select on public.v_products_with_shop to anon, authenticated;

  perform app.ensure_products_view_shop_id();

  select string_agg(column_name, ',' order by ordinal_position) into v_cols
    from information_schema.columns
   where table_schema = 'public' and table_name = 'v_products_with_shop';
  if v_cols <> 'id,name,price,stock,status,added_by,created_at,image_url,sold,is_promoted,sale_price,shop_name,shop_id' then
    raise exception 'TEST4 FAILED: คอลัมน์หลังซ่อม view แบบฐานจริงไม่ถูกต้อง (%)', v_cols;
  end if;

  select shop_id, sale_price into v_got, v_sale
    from public.v_products_with_shop where name = 'pv51_p1';
  if v_got is distinct from v_shop then
    raise exception 'TEST4 FAILED: shop_id = % (คาดว่า %)', v_got, v_shop;
  end if;
  if v_sale is not null then
    raise exception 'TEST4 FAILED: sale_price ถูกเปลี่ยน (%)', v_sale;
  end if;

  raise notice 'TEST4 PASSED: ซ่อม view แบบฐานจริงโดยคง added_by/sale_price และลำดับเดิม';
end
$t$;

-- ทำความสะอาดข้อมูลทดสอบ (ไม่ใช่ TESTn)
delete from public.products where added_by = 'pv51_seller';
delete from public.shops where shop_name = 'pv51_shop';
delete from public.users where username = 'pv51_seller';
