-- ============================================================================
-- 20261020000100_products_view_shop_id.sql
-- ซ่อม v_products_with_shop ที่ยังไม่มีคอลัมน์ shop_id
--
-- อาการ: ฐานข้อมูลจริงยังเป็น view แบบ legacy (id..created_at + shop_name)
--         ทำให้ query ของหน้าแรก/หน้าร้านค้า/หน้ารายละเอียดสินค้าที่ select หรือ
--         filter `shop_id` ถูก PostgREST ปฏิเสธด้วย 42703
--         ("column v_products_with_shop.shop_id does not exist") แล้วหน้าเว็บขึ้น
--         "ยังไม่มีสินค้าในหมวดนี้" / "โหลดสินค้าไม่สำเร็จ"
--
-- วิธีซ่อม: ถ้า view ยังไม่มี shop_id ให้สร้างใหม่โดย
--   1) คงคอลัมน์เดิมและลำดับเดิมทั้งหมด (อ่านรายชื่อคอลัมน์จริงจาก information_schema)
--      - shop_name มาจาก shops
--      - คอลัมน์ที่เหลือมาจาก products (ทุกคอลัมน์ของ view ปัจจุบันมาจาก products)
--   2) ต่อท้ายด้วย s.id as shop_id
--   3) คงตัวกรองเดิมถ้า view เดิมมี where (เช่น view ที่ผ่าน cutover แล้ว) ด้วยตัวกรองมาตรฐาน
-- ถ้ามี shop_id อยู่แล้ว (migration 20261018001300 หรือ cutover เติมให้แล้ว) = no-op
--
-- หมายเหตุ: ทำแบบ dynamic เพื่อไม่ให้คอลัมน์เสริมของฐานข้อมูลจริง (เช่น added_by,
-- sale_price) หายไป และไม่สลับลำดับคอลัมน์เดิมที่แอปอื่นอาจอ้างอิงอยู่
-- ============================================================================

create schema if not exists app;

create or replace function app.ensure_products_view_shop_id()
returns void
language plpgsql
as $func$
declare
  v_cols text;
  v_unknown text;
  v_filtered boolean;
begin
  if to_regclass('public.v_products_with_shop') is null then
    raise notice 'ensure_products_view_shop_id: ข้าม (ไม่พบ view)';
    return;
  end if;

  if exists (
    select 1
      from information_schema.columns
     where table_schema = 'public'
       and table_name = 'v_products_with_shop'
       and column_name = 'shop_id'
  ) then
    raise notice 'ensure_products_view_shop_id: มี shop_id อยู่แล้ว (ไม่ต้องแก้)';
    return;
  end if;

  -- ทุกคอลัมน์เดิมต้อง map กลับไปที่ products ได้ (ยกเว้น shop_name) มิฉะนั้นอย่าเสี่ยงสร้าง view ใหม่
  select string_agg(c.column_name, ', ' order by c.column_name)
    into v_unknown
    from information_schema.columns c
   where c.table_schema = 'public'
     and c.table_name = 'v_products_with_shop'
     and c.column_name <> 'shop_name'
     and not exists (
       select 1
         from information_schema.columns pc
        where pc.table_schema = 'public'
          and pc.table_name = 'products'
          and pc.column_name = c.column_name
     );
  if v_unknown is not null then
    raise notice 'ensure_products_view_shop_id: ข้าม (คอลัมน์ที่ไม่รู้จัก: %)', v_unknown;
    return;
  end if;

  select string_agg(
           case when c.column_name = 'shop_name' then 's.shop_name'
                else format('p.%I', c.column_name) end,
           ', ' order by c.ordinal_position
         )
    into v_cols
    from information_schema.columns c
   where c.table_schema = 'public'
     and c.table_name = 'v_products_with_shop';

  v_filtered := position(
    'where' in lower(pg_get_viewdef('public.v_products_with_shop'::regclass, true))
  ) > 0;

  execute 'drop view public.v_products_with_shop';
  execute format($v$
    create view public.v_products_with_shop as
    select %s, s.id as shop_id
      from public.products p
      left join public.users u on u.username = p.added_by
      left join public.shops s on s.user_id = u.id
     %s
  $v$,
    v_cols,
    case when v_filtered
         then 'where p.status = ''อนุมัติ'' or p.added_by = app.current_username() or app.is_admin()'
         else '' end
  );

  execute 'revoke all on public.v_products_with_shop from anon, authenticated';
  execute 'grant select on public.v_products_with_shop to anon, authenticated';

  raise notice 'ensure_products_view_shop_id: เติม shop_id ให้ v_products_with_shop แล้ว';
end;
$func$;

comment on function app.ensure_products_view_shop_id() is
  'เติม shop_id ท้าย v_products_with_shop โดยคงคอลัมน์/ลำดับ/ตัวกรองเดิม (idempotent)';

select app.ensure_products_view_shop_id();
