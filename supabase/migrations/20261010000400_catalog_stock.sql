-- ============================================================================
-- Migration: catalog_stock (BE-2, package #4)
-- Phase: E (expand — must be safe while the old app is live)
-- วันที่: 2026-10-10
--
-- เนื้อหา (ตาม supabase/DESIGN-V2.md ส่วน C.4, D, E.3, G.1 แถว #4)
-- -----------------------------------------------------------------------
--   - public.products: คอลัมน์ใหม่ (shop_id, description, image_path,
--     updated_at), CHECK แบบ NOT VALID + validate แบบระมัดระวัง, index
--   - public.stock_movements (ใหม่): สมุดบันทึกการเปลี่ยนแปลงสต็อก
--   - tiggers: app.products_before_write, app.products_stock_ledger
--   - public.shop_documents (ใหม่): เอกสารยืนยันตัวตนร้านค้า (private)
--   - public.shops: เพิ่ม updated_at, คัดลอก legacy url -> shop_documents
--   - public.order_items: เพิ่ม shop_id, refunded_qty + backfill
--   - public.v_products_with_shop: recreate เป็น security_invoker
--   - RPCs: submit_shop_application, get_my_shop,
--     admin_list_shop_applications, admin_review_shop,
--     seller_adjust_stock, get_stock_movements
--   - RLS เฉพาะตารางใหม่ของแพ็กเกจนี้ (stock_movements, shop_documents)
--
-- ความรับผิดชอบ: BE-2 เท่านั้น แก้ไฟล์นี้ได้ ห้ามแก้ไฟล์ของแพ็กเกจอื่น
-- อ้างอิงฟังก์ชันของ BE-1 (app.current_user_id, app.is_admin,
-- app.current_shop_id, app.my_shop_id_any, app.owns_shop,
-- app.can_view_order, app.write_audit, app.touch_updated_at) แบบ
-- "contract only" — ฟังก์ชันเหล่านี้จะถูกสร้างโดย migration #2 (BE-1)
-- ซึ่งต้องรันมาก่อนไฟล์นี้ตามลำดับเลขไฟล์
--
-- Idempotent: ปลอดภัยที่จะรันซ้ำได้หลายครั้ง
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. extensions ที่ใช้ในไฟล์นี้ (pg_trgm สำหรับ index ค้นหาชื่อสินค้า)
--    pgcrypto / pg_trgm ถูกเปิดแล้วใน migration #2 แต่กันพลาดไว้ (idempotent)
-- ----------------------------------------------------------------------------
create extension if not exists pg_trgm;

-- ----------------------------------------------------------------------------
-- 1b. DEVIATION (gap in DESIGN-V2.md, not edited): system_settings.
--     require_shop_verification และ auto_approve_products ถูกอ้างอิงใน
--     E.3/C.4 ของสเปก แต่ไม่ได้อยู่ในรายการคอลัมน์ C.3 ที่ BE-1 เพิ่มใน
--     migration #2 เลือกทางปลอดภัยกว่า: เพิ่มคอลัมน์ที่นี่แบบ idempotent
--     (default false ทั้งคู่ เพื่อไม่บล็อกแอปเก่าและให้แอดมินตรวจก่อนเสมอ)
--     หากชนกับคอลัมน์ที่ BE-1 เพิ่มไปแล้วด้วยชื่อ/เซแมนติกต่างกัน ให้ผู้ตรวจ
--     (code-reviewer) / orchestrator ตัดสินใจรวมคอลัมน์
-- ----------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema='public' and table_name='system_settings' and column_name='require_shop_verification') then
    execute 'alter table public.system_settings add column require_shop_verification boolean not null default false';
    execute $c$comment on column public.system_settings.require_shop_verification is 'บังคับแนบเอกสารยืนยันตัวตนครบ 3 ชนิดก่อนส่งใบสมัครเปิดร้าน'$c$;
  end if;
  if not exists (select 1 from information_schema.columns where table_schema='public' and table_name='system_settings' and column_name='auto_approve_products') then
    execute 'alter table public.system_settings add column auto_approve_products boolean not null default false';
    execute $c$comment on column public.system_settings.auto_approve_products is 'ถ้าเปิด สินค้าที่เพิ่ม/แก้ไขจะอนุมัติอัตโนมัติโดยไม่ต้องรอแอดมิน'$c$;
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 2. public.products — คอลัมน์ใหม่
-- ----------------------------------------------------------------------------
alter table public.products
  add column if not exists shop_id integer null,
  add column if not exists description text null,
  add column if not exists image_path text null,
  add column if not exists updated_at timestamptz not null default now();

comment on column public.products.shop_id is 'ร้านค้าเจ้าของสินค้า (อ้างอิง shops.id) ใช้แทน added_by ในระยะยาว';
comment on column public.products.description is 'รายละเอียดสินค้า (ใช้โดยผู้ช่วย AI และหน้ารายละเอียดสินค้า)';
comment on column public.products.image_path is 'พาธไฟล์ใน storage bucket product-images (image_url ยังคงไว้เพื่อความเข้ากันได้)';
comment on column public.products.updated_at is 'เวลาที่แก้ไขล่าสุด อัปเดตอัตโนมัติด้วย trigger app.touch_updated_at';

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'products_shop_id_fkey'
  ) then
    alter table public.products
      add constraint products_shop_id_fkey
      foreign key (shop_id) references public.shops(id) on delete set null;
  end if;
end $$;

-- Backfill shop_id จาก added_by (username) -> shops.user_id
-- เลือกร้านที่ approved ก่อน ถ้าไม่มีร้านที่ approved ให้ใช้ร้านใดก็ได้ของผู้ใช้นั้น
update public.products p
set shop_id = s.id
from public.users u
join public.shops s on s.user_id = u.id
where p.shop_id is null
  and p.added_by is not null
  and u.username = p.added_by
  and s.id = (
    select s2.id from public.shops s2
    where s2.user_id = u.id
    order by (s2.status = 'approved') desc, s2.id asc
    limit 1
  );

create index if not exists products_shop_id_status_idx on public.products (shop_id, status);
create index if not exists products_status_created_at_idx on public.products (status, created_at desc);
create index if not exists products_name_trgm_idx on public.products using gin (name gin_trgm_ops);

-- CHECK constraints แบบ NOT VALID แล้ว validate แบบระมัดระวัง (ไม่ error ถ้ามีข้อมูลผิด แค่รายงาน)
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'products_status_chk') then
    alter table public.products
      add constraint products_status_chk
      check (status in ('อนุมัติ', 'รออนุมัติ', 'ปฏิเสธ')) not valid;
  end if;
end $$;

do $$
declare v_bad int;
begin
  select count(*) into v_bad from public.products where not (status in ('อนุมัติ', 'รออนุมัติ', 'ปฏิเสธ'));
  if v_bad = 0 then
    alter table public.products validate constraint products_status_chk;
  else
    raise notice 'products_status_chk: % rows violate the constraint, left NOT VALID for manual review', v_bad;
  end if;
end $$;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'products_stock_nonneg_chk') then
    alter table public.products
      add constraint products_stock_nonneg_chk
      check (stock >= 0) not valid;
  end if;
end $$;

do $$
declare v_bad int;
begin
  select count(*) into v_bad from public.products where not (stock >= 0);
  if v_bad = 0 then
    alter table public.products validate constraint products_stock_nonneg_chk;
  else
    raise notice 'products_stock_nonneg_chk: % rows violate the constraint, left NOT VALID for manual review', v_bad;
  end if;
end $$;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'products_price_nonneg_chk') then
    alter table public.products
      add constraint products_price_nonneg_chk
      check (price >= 0) not valid;
  end if;
end $$;

do $$
declare v_bad int;
begin
  select count(*) into v_bad from public.products where not (price >= 0);
  if v_bad = 0 then
    alter table public.products validate constraint products_price_nonneg_chk;
  else
    raise notice 'products_price_nonneg_chk: % rows violate the constraint, left NOT VALID for manual review', v_bad;
  end if;
end $$;

-- VERIFY (DESIGN-V2.md E.3/C.4): sale_price มีอยู่จริงในฐานข้อมูลจริงแล้ว
-- (ยืนยันจากโค้ด add-product.tsx ที่ใช้ sale_price อยู่ก่อนแล้ว) จึงเพิ่ม
-- constraint ได้ตรง ๆ โดยไม่ต้อง add column
do $$
begin
  if not exists (select 1 from information_schema.columns
                  where table_schema='public' and table_name='products' and column_name='sale_price') then
    alter table public.products add column sale_price numeric(12,2) null;
    comment on column public.products.sale_price is 'ราคาโปรโมชัน (ถ้ามี) ต้อง <= price';
  end if;
end $$;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'products_sale_price_chk') then
    alter table public.products
      add constraint products_sale_price_chk
      check (sale_price is null or (sale_price >= 0 and sale_price <= price)) not valid;
  end if;
end $$;

do $$
declare v_bad int;
begin
  select count(*) into v_bad from public.products
    where not (sale_price is null or (sale_price >= 0 and sale_price <= price));
  if v_bad = 0 then
    alter table public.products validate constraint products_sale_price_chk;
  else
    raise notice 'products_sale_price_chk: % rows violate the constraint, left NOT VALID for manual review', v_bad;
  end if;
end $$;

-- touch_updated_at trigger (ฟังก์ชันสร้างโดย BE-1 migration #2 — contract only)
drop trigger if exists products_touch_updated_at on public.products;
create trigger products_touch_updated_at
  before update on public.products
  for each row execute function app.touch_updated_at();

-- ----------------------------------------------------------------------------
-- 3. public.stock_movements — สมุดบันทึกการเปลี่ยนแปลงสต็อก
-- ----------------------------------------------------------------------------
create table if not exists public.stock_movements (
  id bigint generated always as identity primary key,
  product_id integer not null references public.products(id) on delete cascade,
  shop_id integer null references public.shops(id),
  change_qty integer not null check (change_qty <> 0),
  balance_after integer not null check (balance_after >= 0),
  reason text not null check (reason in (
    'initial', 'legacy_backfill', 'seller_adjust', 'admin_adjust',
    'direct_edit', 'order_reserve', 'order_release', 'refund_restock'
  )),
  order_id integer null,
  order_item_id integer null,
  refund_request_id uuid null,
  actor_user_id integer null references public.users(id) on delete set null,
  note text null,
  created_at timestamptz not null default now()
);

comment on table public.stock_movements is 'สมุดบันทึกการเปลี่ยนแปลงสต็อกสินค้าทุกรายการ (ตัด/คืน/ปรับ) ห้ามเขียนตรง ต้องผ่าน trigger หรือ RPC เท่านั้น';
comment on column public.stock_movements.change_qty is 'จำนวนที่เปลี่ยนแปลง (บวก=เพิ่ม, ลบ=ลด) ห้ามเป็น 0';
comment on column public.stock_movements.balance_after is 'จำนวนสต็อกคงเหลือหลังการเปลี่ยนแปลงนี้';
comment on column public.stock_movements.reason is 'สาเหตุการเปลี่ยนแปลงสต็อก';

create index if not exists stock_movements_product_created_idx on public.stock_movements (product_id, created_at desc);
create index if not exists stock_movements_shop_created_idx on public.stock_movements (shop_id, created_at desc);
create index if not exists stock_movements_order_idx on public.stock_movements (order_id);

-- order_id / order_item_id ยังไม่ FK ตรง ๆ ตอนนี้เพราะ orders/order_items
-- เป็นตารางเดิม (legacy) ที่จะถูกปรับใน migration #5 (orders_wallet_refunds)
-- ของแพ็กเกจเดียวกัน — เพิ่ม FK ที่นี่ได้เลยเพราะตาราง orders/order_items
-- มีอยู่แล้วในฐานข้อมูลเดิม (legacy app) ก่อน migration นี้จะรัน
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'stock_movements_order_id_fkey')
     and exists (select 1 from information_schema.tables where table_schema='public' and table_name='orders') then
    alter table public.stock_movements
      add constraint stock_movements_order_id_fkey
      foreign key (order_id) references public.orders(id) on delete set null;
  end if;
end $$;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'stock_movements_order_item_id_fkey')
     and exists (select 1 from information_schema.tables where table_schema='public' and table_name='order_items') then
    alter table public.stock_movements
      add constraint stock_movements_order_item_id_fkey
      foreign key (order_item_id) references public.order_items(id) on delete set null;
  end if;
end $$;

-- refund_request_id FK ถูกเพิ่มใน migration #5 หลังจาก public.refund_requests ถูกสร้าง
-- (ประกาศไว้ล่วงหน้าในคอมเมนต์ตาม G.1: "FK from stock_movements" ใน #5)

-- backfill: 1 แถว legacy_backfill ต่อสินค้า (ข้ามถ้า stock = 0)
insert into public.stock_movements (product_id, shop_id, change_qty, balance_after, reason, note)
select p.id, p.shop_id, p.stock, p.stock, 'legacy_backfill', 'backfill ณ ตอน migration V2 (คงค่าตรงกับ products.stock ปัจจุบัน)'
from public.products p
where p.stock <> 0
  and not exists (select 1 from public.stock_movements sm where sm.product_id = p.id);

-- ----------------------------------------------------------------------------
-- 4. Triggers: app.products_before_write, app.products_stock_ledger
-- ----------------------------------------------------------------------------

-- 4a. ก่อนเขียน products: บังคับ shop_id/added_by/status ตามสิทธิ์ของผู้เรียก
-- SECURITY DEFINER เพื่อให้ trigger ทำงานได้แม้ caller ไม่มีสิทธิ์เขียนคอลัมน์
-- บางคอลัมน์ตรง ๆ (เช่น status, shop_id) — ฟังก์ชันนี้คือจุดเดียวที่อนุญาต
create or replace function app.products_before_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid integer;
  v_is_admin boolean;
  v_shop_id integer;
  v_username text;
  v_auto_approve boolean;
begin
  -- legacy mode: เรียกผ่าน anon ของแอปเก่า (auth.uid() เป็น null) — ไม่แก้สถานะ
  -- หรือ shop_id ยกเว้นเติม shop_id จาก added_by ให้ถ้ายังไม่มี
  if auth.uid() is null then
    if TG_OP = 'INSERT' and new.shop_id is null and new.added_by is not null then
      select s.id into v_shop_id
      from public.users u
      join public.shops s on s.user_id = u.id
      where u.username = new.added_by
      order by (s.status = 'approved') desc, s.id asc
      limit 1;
      new.shop_id := v_shop_id;
    end if;
    return new;
  end if;

  -- BUGFIX (found by PGlite harness, supabase/tests/pglite): stock/sold are
  -- never granted to anon/authenticated for direct UPDATE (see column
  -- GRANTs in 20261010000900_cutover_rls.sql — only name/price/sale_price/
  -- image_url/image_path/description/status/is_promoted are client-
  -- writable). So an UPDATE that touches ONLY stock and/or sold and
  -- nothing else can only have been issued by a trusted internal
  -- SECURITY DEFINER RPC (create_order_v2 reserving/crediting stock on a
  -- product that belongs to a DIFFERENT seller than the buyer calling it,
  -- cancel_my_order/app.apply_refund restocking, seller_adjust_stock /
  -- admin_decide_refund), never by the row's own owner acting as
  -- themselves. Before this fix, every such write was forced through the
  -- "owner-only" branch below and died with SHOP_NOT_APPROVED (buyer has
  -- no shop) or FORBIDDEN_COLUMN (sold changed) — i.e. checkout, order
  -- cancellation and refund restocking were completely broken for any
  -- product that the shopper buying it did not themselves own.
  if TG_OP = 'UPDATE'
    and new.name is not distinct from old.name
    and new.price is not distinct from old.price
    and new.sale_price is not distinct from old.sale_price
    and new.image_url is not distinct from old.image_url
    and new.image_path is not distinct from old.image_path
    and new.description is not distinct from old.description
    and new.status is not distinct from old.status
    and new.is_promoted is not distinct from old.is_promoted
    and new.shop_id is not distinct from old.shop_id
    and (new.stock is distinct from old.stock or new.sold is distinct from old.sold)
  then
    return new;
  end if;

  v_uid := app.current_user_id();
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'NOT_AUTHENTICATED', detail = 'กรุณาเข้าสู่ระบบ';
  end if;

  v_is_admin := app.is_admin();

  if v_is_admin then
    -- admin: ปล่อยให้แก้ได้ตามที่ขอ (ผ่าน column grants ของ phase C) ไม่บังคับ shop_id
    return new;
  end if;

  v_shop_id := app.current_shop_id();
  if v_shop_id is null then
    raise exception using errcode = 'P0001', message = 'SHOP_NOT_APPROVED', detail = 'ร้านค้าของคุณยังไม่ได้รับการอนุมัติ';
  end if;

  select username into v_username from public.users where id = v_uid;

  new.shop_id := v_shop_id;
  new.added_by := v_username;

  if TG_OP = 'INSERT' then
    select coalesce(auto_approve_products, false) into v_auto_approve
    from public.system_settings where id = 1;
    new.status := case when v_auto_approve then 'อนุมัติ' else 'รออนุมัติ' end;
    new.sold := 0;
  elsif TG_OP = 'UPDATE' then
    -- ห้ามแก้คอลัมน์หวงห้ามโดยตรง (ป้องกันซ้ำ แม้ RLS/column grant จะกันไว้แล้ว)
    if new.status is distinct from old.status then
      raise exception using errcode = 'P0001', message = 'FORBIDDEN_COLUMN', detail = 'ไม่สามารถแก้สถานะสินค้าได้โดยตรง';
    end if;
    if new.is_promoted is distinct from old.is_promoted then
      raise exception using errcode = 'P0001', message = 'FORBIDDEN_COLUMN', detail = 'ไม่สามารถแก้สถานะโปรโมทได้โดยตรง';
    end if;
    if new.sold is distinct from old.sold then
      raise exception using errcode = 'P0001', message = 'FORBIDDEN_COLUMN', detail = 'ไม่สามารถแก้จำนวนขายได้โดยตรง';
    end if;
    if new.shop_id is distinct from old.shop_id then
      raise exception using errcode = 'P0001', message = 'FORBIDDEN_COLUMN', detail = 'ไม่สามารถแก้ร้านค้าของสินค้าได้โดยตรง';
    end if;
    -- แก้ชื่อ/ราคา/รูป/คำอธิบาย -> กลับไปรออนุมัติใหม่ (ยกเว้น auto-approve)
    if (new.name is distinct from old.name
        or new.price is distinct from old.price
        or new.sale_price is distinct from old.sale_price
        or new.image_url is distinct from old.image_url
        or new.image_path is distinct from old.image_path
        or new.description is distinct from old.description) then
      select coalesce(auto_approve_products, false) into v_auto_approve
      from public.system_settings where id = 1;
      new.status := case when v_auto_approve then old.status else 'รออนุมัติ' end;
    end if;
  end if;

  return new;
end;
$$;

comment on function app.products_before_write() is 'บังคับ shop_id/added_by/status ของสินค้าตามสิทธิ์ผู้เรียก และกันการแก้คอลัมน์หวงห้ามโดยตรง (ยกเว้น admin)';

drop trigger if exists products_before_write on public.products;
create trigger products_before_write
  before insert or update on public.products
  for each row execute function app.products_before_write();

-- 4b. หลังเขียนสต็อก: บันทึกสมุดบันทึกสต็อกเสมอ (เลี่ยงไม่ได้แม้เขียน SQL ตรง)
create or replace function app.products_stock_ledger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_change integer;
  v_reason text;
begin
  v_change := new.stock - coalesce(old.stock, 0);
  if v_change = 0 then
    return new;
  end if;

  v_reason := coalesce(
    current_setting('plk.stock_reason', true),
    case when TG_OP = 'INSERT' then 'initial' else 'direct_edit' end
  );

  insert into public.stock_movements (
    product_id, shop_id, change_qty, balance_after, reason,
    order_id, order_item_id, refund_request_id, actor_user_id, note
  ) values (
    new.id, new.shop_id, v_change, new.stock, v_reason,
    nullif(current_setting('plk.stock_order_id', true), '')::integer,
    nullif(current_setting('plk.stock_order_item_id', true), '')::integer,
    nullif(current_setting('plk.stock_refund_id', true), '')::uuid,
    app.current_user_id(),
    nullif(current_setting('plk.stock_note', true), '')
  );

  return new;
end;
$$;

comment on function app.products_stock_ledger() is 'บันทึกทุกการเปลี่ยนแปลง stock ลงตาราง stock_movements อัตโนมัติ เลี่ยงไม่ได้แม้ UPDATE ตรงจาก SQL';

drop trigger if exists products_stock_ledger on public.products;
create trigger products_stock_ledger
  after insert or update of stock on public.products
  for each row execute function app.products_stock_ledger();

-- ----------------------------------------------------------------------------
-- 5. public.shop_documents — เอกสารยืนยันตัวตนร้านค้า (private)
-- ----------------------------------------------------------------------------
create table if not exists public.shop_documents (
  id bigint generated always as identity primary key,
  shop_id integer not null references public.shops(id) on delete cascade,
  doc_type text not null check (doc_type in ('id_card', 'selfie', 'farmer_registration')),
  storage_path text not null,
  legacy_public_url text null,
  uploaded_at timestamptz not null default now(),
  unique (shop_id, doc_type)
);

comment on table public.shop_documents is 'เอกสารยืนยันตัวตนร้านค้า (เก็บใน storage bucket private-docs) แทนคอลัมน์ url เดิมในตาราง shops';
comment on column public.shop_documents.storage_path is 'พาธไฟล์ใน bucket private-docs รูปแบบ <auth.uid()>/shop-docs/<uuid>.<ext>';
comment on column public.shop_documents.legacy_public_url is 'url สาธารณะเดิม (ก่อนย้ายไฟล์เข้า private-docs โดย admin-migrate) เก็บไว้ชั่วคราวช่วง Phase E/C';

-- ----------------------------------------------------------------------------
-- 6. public.shops — เพิ่ม updated_at และคัดลอก legacy url -> shop_documents
-- ----------------------------------------------------------------------------
alter table public.shops
  add column if not exists updated_at timestamptz not null default now();

comment on column public.shops.updated_at is 'เวลาที่แก้ไขล่าสุด อัปเดตอัตโนมัติด้วย trigger app.touch_updated_at';

drop trigger if exists shops_touch_updated_at on public.shops;
create trigger shops_touch_updated_at
  before update on public.shops
  for each row execute function app.touch_updated_at();

-- คัดลอก legacy url columns -> shop_documents.legacy_public_url (ไม่ลบคอลัมน์เดิม, Phase E เท่านั้น)
insert into public.shop_documents (shop_id, doc_type, storage_path, legacy_public_url)
select s.id, 'id_card', '', s.id_card_url
from public.shops s
where s.id_card_url is not null
  and not exists (select 1 from public.shop_documents d where d.shop_id = s.id and d.doc_type = 'id_card');

insert into public.shop_documents (shop_id, doc_type, storage_path, legacy_public_url)
select s.id, 'selfie', '', s.selfie_url
from public.shops s
where s.selfie_url is not null
  and not exists (select 1 from public.shop_documents d where d.shop_id = s.id and d.doc_type = 'selfie');

insert into public.shop_documents (shop_id, doc_type, storage_path, legacy_public_url)
select s.id, 'farmer_registration', '', s.farmer_registration_url
from public.shops s
where s.farmer_registration_url is not null
  and not exists (select 1 from public.shop_documents d where d.shop_id = s.id and d.doc_type = 'farmer_registration');

-- DEVIATION (รายงาน ไม่ได้แก้ DESIGN-V2.md): storage_path ยังเป็นค่าว่าง ''
-- สำหรับแถวที่ backfill จาก legacy_public_url เพราะไฟล์จริงยังไม่ถูกย้ายเข้า
-- private-docs (งานนั้นเป็นของ admin-migrate {action:"documents"} ซึ่งเป็น
-- Edge Function ของ BE-1, ไม่ใช่ SQL migration) จึงใส่ constraint
-- "storage_path not null" ตาม spec แต่ปล่อยเป็น '' ชั่วคราวแทน NOT NULL
-- violation; RPC get_my_shop/admin_list_shop_applications จะงะ (treat)
-- storage_path='' เป็น "ยังไม่มีไฟล์ในระบบใหม่" ใช้ legacy_public_url แทน

-- ----------------------------------------------------------------------------
-- 7. public.order_items — เพิ่ม shop_id, refunded_qty + backfill
-- ----------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema='public' and table_name='order_items') then
    execute 'alter table public.order_items add column if not exists shop_id integer null';
    execute 'alter table public.order_items add column if not exists refunded_qty integer not null default 0';

    if not exists (select 1 from pg_constraint where conname = 'order_items_refunded_qty_chk') then
      execute 'alter table public.order_items add constraint order_items_refunded_qty_chk check (refunded_qty between 0 and qty) not valid';
    end if;

    if not exists (select 1 from pg_constraint where conname = 'order_items_shop_id_fkey') then
      execute 'alter table public.order_items add constraint order_items_shop_id_fkey foreign key (shop_id) references public.shops(id)';
    end if;

    execute 'create index if not exists order_items_shop_id_idx on public.order_items (shop_id)';
    execute 'create index if not exists order_items_order_id_idx on public.order_items (order_id)';

    -- backfill shop_id จาก products.shop_id
    execute $sql$
      update public.order_items oi
      set shop_id = p.shop_id
      from public.products p
      where oi.product_id = p.id
        and oi.shop_id is null
        and p.shop_id is not null
    $sql$;
  end if;
end $$;

do $$
declare v_bad int;
begin
  if exists (select 1 from pg_constraint where conname = 'order_items_refunded_qty_chk') then
    select count(*) into v_bad from public.order_items where not (refunded_qty between 0 and qty);
    if v_bad = 0 then
      execute 'alter table public.order_items validate constraint order_items_refunded_qty_chk';
    else
      raise notice 'order_items_refunded_qty_chk: % rows violate the constraint, left NOT VALID for manual review', v_bad;
    end if;
  end if;
end $$;

comment on column public.order_items.shop_id is 'ร้านค้าเจ้าของสินค้าในรายการนี้ (คัดลอกจาก products.shop_id ตอนสั่งซื้อ)';
comment on column public.order_items.refunded_qty is 'จำนวนที่ถูกคืนเงินไปแล้วในรายการนี้ (0..qty)';

-- ----------------------------------------------------------------------------
-- 8. view public.v_products_with_shop (security_invoker)
-- ----------------------------------------------------------------------------
drop view if exists public.v_products_with_shop;
create view public.v_products_with_shop
with (security_invoker = true)
as
select
  p.id,
  p.name,
  p.price,
  p.image_url,
  p.sold,
  coalesce(s.shop_name, '') as shop_name,
  p.stock,
  p.status,
  p.is_promoted,
  p.created_at,
  coalesce(p.shop_id, s2.id) as shop_id,
  p.sale_price,
  p.description
from public.products p
left join public.shops s on s.id = p.shop_id
left join public.users u on u.username = p.added_by and p.shop_id is null
left join public.shops s2 on s2.user_id = u.id and p.shop_id is null;

comment on view public.v_products_with_shop is 'มุมมองสินค้าพร้อมชื่อร้าน ใช้ fallback added_by->username->shop ระหว่างที่ shop_id ยังไม่ถูกเติมครบ (security_invoker: ใช้ RLS ของ products/shops ตามผู้เรียกจริง)';

grant select on public.v_products_with_shop to anon, authenticated;

-- ----------------------------------------------------------------------------
-- 9. RLS สำหรับตารางใหม่ของแพ็กเกจนี้เท่านั้น (stock_movements, shop_documents)
--    RLS ของ products/shops (ตารางเดิม) เป็นงานของ BE-1 migration #9 (cutover)
-- ----------------------------------------------------------------------------
alter table public.stock_movements enable row level security;

drop policy if exists stock_movements_select_seller on public.stock_movements;
create policy stock_movements_select_seller on public.stock_movements
  for select
  using (shop_id is not null and shop_id = (select app.my_shop_id_any()));

drop policy if exists stock_movements_select_admin on public.stock_movements;
create policy stock_movements_select_admin on public.stock_movements
  for select
  using ((select app.is_admin()));

revoke all on public.stock_movements from anon, authenticated;
grant select on public.stock_movements to authenticated;

alter table public.shop_documents enable row level security;

drop policy if exists shop_documents_select_own on public.shop_documents;
create policy shop_documents_select_own on public.shop_documents
  for select
  using (shop_id = (select app.my_shop_id_any()));

drop policy if exists shop_documents_select_admin on public.shop_documents;
create policy shop_documents_select_admin on public.shop_documents
  for select
  using ((select app.is_admin()));

revoke all on public.shop_documents from anon, authenticated;
grant select on public.shop_documents to authenticated;
-- ไม่มี grant insert/update/delete ให้ authenticated: เขียนได้เฉพาะผ่าน RPC
-- (submit_shop_application / admin_review_shop) ซึ่งเป็น SECURITY DEFINER
-- และรันด้วยสิทธิ์เจ้าของตาราง จึงข้าม RLS ได้ (ไม่ได้ force row level security)

-- ============================================================================
-- 10. RPCs (E.3) — shop / stock
-- ============================================================================

-- submit_shop_application(p_shop jsonb, p_documents jsonb)
create or replace function public.submit_shop_application(p_shop jsonb, p_documents jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid integer;
  v_shop_id integer;
  v_existing record;
  v_doc jsonb;
  v_require_docs boolean;
  v_doc_types text[];
begin
  v_uid := app.current_user_id();
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'NOT_AUTHENTICATED', detail = 'กรุณาเข้าสู่ระบบ';
  end if;

  select * into v_existing from public.shops where user_id = v_uid;

  if v_existing.id is not null and v_existing.status in ('approved', 'pending') then
    raise exception using errcode = 'P0001', message = 'SHOP_EXISTS', detail = 'คุณมีร้านค้าที่กำลังรอการอนุมัติหรือได้รับการอนุมัติอยู่แล้ว';
  end if;

  select coalesce(require_shop_verification, false) into v_require_docs
  from public.system_settings where id = 1;

  if v_require_docs then
    select array_agg(distinct d->>'doc_type') into v_doc_types
    from jsonb_array_elements(coalesce(p_documents, '[]'::jsonb)) d;
    if v_doc_types is null
       or not ('id_card' = any(v_doc_types))
       or not ('selfie' = any(v_doc_types))
       or not ('farmer_registration' = any(v_doc_types)) then
      raise exception using errcode = 'P0001', message = 'DOCUMENT_REQUIRED', detail = 'กรุณาแนบเอกสารยืนยันตัวตนให้ครบ (บัตรประชาชน, เซลฟี่คู่บัตร, ทะเบียนเกษตรกร)';
    end if;
  end if;

  for v_doc in select * from jsonb_array_elements(coalesce(p_documents, '[]'::jsonb))
  loop
    if (v_doc->>'storage_path') is not null and (v_doc->>'storage_path') <> '' then
      if (v_doc->>'storage_path') not like (auth.uid()::text || '/shop-docs/%') then
        raise exception using errcode = 'P0001', message = 'INVALID_PATH', detail = 'พาธไฟล์เอกสารไม่ถูกต้อง';
      end if;
    end if;
  end loop;

  if v_existing.id is not null then
    v_shop_id := v_existing.id;
    update public.shops set
      shop_name = coalesce(p_shop->>'shop_name', shop_name),
      category = coalesce(p_shop->>'category', category),
      description = coalesce(p_shop->>'description', description),
      address = coalesce(p_shop->>'address', address),
      age = coalesce((p_shop->>'age')::int, age),
      member_count = coalesce((p_shop->>'member_count')::int, member_count),
      status = 'pending',
      reason = null
    where id = v_shop_id;
  else
    insert into public.shops (user_id, shop_name, category, description, address, age, member_count, status, reason)
    values (
      v_uid,
      p_shop->>'shop_name',
      p_shop->>'category',
      p_shop->>'description',
      p_shop->>'address',
      (p_shop->>'age')::int,
      (p_shop->>'member_count')::int,
      'pending',
      null
    )
    returning id into v_shop_id;
  end if;

  for v_doc in select * from jsonb_array_elements(coalesce(p_documents, '[]'::jsonb))
  loop
    insert into public.shop_documents (shop_id, doc_type, storage_path)
    values (v_shop_id, v_doc->>'doc_type', v_doc->>'storage_path')
    on conflict (shop_id, doc_type) do update set storage_path = excluded.storage_path, uploaded_at = now();
  end loop;

  perform app.write_audit(v_uid, 'user', 'shop.application_submitted', 'shop', v_shop_id::text, jsonb_build_object('shop_name', p_shop->>'shop_name'));

  return jsonb_build_object('shop_id', v_shop_id, 'status', 'pending');
end;
$$;

comment on function public.submit_shop_application(jsonb, jsonb) is 'ส่งใบสมัครเปิดร้านค้า (สร้างใหม่หรือส่งซ้ำหลังถูกปฏิเสธ)';
revoke all on function public.submit_shop_application(jsonb, jsonb) from public, anon;
grant execute on function public.submit_shop_application(jsonb, jsonb) to authenticated;

-- get_my_shop()
create or replace function public.get_my_shop()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid integer;
  v_shop record;
  v_docs jsonb;
begin
  v_uid := app.current_user_id();
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'NOT_AUTHENTICATED', detail = 'กรุณาเข้าสู่ระบบ';
  end if;

  select * into v_shop from public.shops where user_id = v_uid;
  if v_shop.id is null then
    return null;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'doc_type', d.doc_type, 'storage_path', d.storage_path, 'uploaded_at', d.uploaded_at
  )), '[]'::jsonb) into v_docs
  from public.shop_documents d where d.shop_id = v_shop.id;

  return jsonb_build_object('shop', to_jsonb(v_shop), 'documents', v_docs);
end;
$$;

comment on function public.get_my_shop() is 'ดึงข้อมูลร้านค้าของผู้เรียก (รวมคอลัมน์ที่ปกปิดจาก anon เช่น reason, age) พร้อมเอกสาร';
revoke all on function public.get_my_shop() from public, anon;
grant execute on function public.get_my_shop() to authenticated;

-- admin_list_shop_applications(...)
create or replace function public.admin_list_shop_applications(
  p_status text default 'pending',
  p_limit int default 50,
  p_offset int default 0
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (select app.is_admin()) then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'ไม่มีสิทธิ์เข้าถึง';
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'shop', to_jsonb(s),
      'owner', jsonb_build_object('id', u.id, 'username', u.username, 'first_name', u.first_name, 'last_name', u.last_name, 'email', u.email),
      'documents', (
        select coalesce(jsonb_agg(jsonb_build_object('doc_type', d.doc_type, 'storage_path', d.storage_path, 'uploaded_at', d.uploaded_at)), '[]'::jsonb)
        from public.shop_documents d where d.shop_id = s.id
      )
    ) order by s.id desc)
    from public.shops s
    join public.users u on u.id = s.user_id
    where s.status = p_status
    limit greatest(p_limit, 0) offset greatest(p_offset, 0)
  ), '[]'::jsonb);
end;
$$;

comment on function public.admin_list_shop_applications(text, int, int) is 'แอดมินดึงรายการใบสมัครเปิดร้านตามสถานะ';
revoke all on function public.admin_list_shop_applications(text, int, int) from public, anon, authenticated;
grant execute on function public.admin_list_shop_applications(text, int, int) to authenticated;

-- admin_review_shop(p_shop_id, p_decision, p_reason)
create or replace function public.admin_review_shop(p_shop_id int, p_decision text, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin_id integer;
  v_status text;
begin
  v_admin_id := app.current_user_id();
  if v_admin_id is null or not (select app.is_admin()) then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'ไม่มีสิทธิ์เข้าถึง';
  end if;

  if p_decision not in ('approve', 'reject') then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'คำสั่งต้องเป็น approve หรือ reject';
  end if;

  if p_decision = 'reject' and (p_reason is null or length(trim(p_reason)) = 0) then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'กรุณาระบุเหตุผลในการปฏิเสธ';
  end if;

  v_status := case when p_decision = 'approve' then 'approved' else 'rejected' end;

  update public.shops set status = v_status, reason = p_reason
  where id = p_shop_id
  returning id into p_shop_id;

  if p_shop_id is null then
    raise exception using errcode = 'P0001', message = 'NOT_FOUND', detail = 'ไม่พบร้านค้า';
  end if;

  perform app.write_audit(v_admin_id, 'admin', 'shop.' || v_status, 'shop', p_shop_id::text, jsonb_build_object('reason', p_reason));

  return jsonb_build_object('shop_id', p_shop_id, 'status', v_status);
end;
$$;

comment on function public.admin_review_shop(int, text, text) is 'แอดมินอนุมัติ/ปฏิเสธใบสมัครเปิดร้าน';
revoke all on function public.admin_review_shop(int, text, text) from public, anon, authenticated;
grant execute on function public.admin_review_shop(int, text, text) to authenticated;

-- seller_adjust_stock(p_product_id, p_delta, p_note)
create or replace function public.seller_adjust_stock(p_product_id int, p_delta int, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid integer;
  v_is_admin boolean;
  v_product record;
  v_new_stock integer;
begin
  v_uid := app.current_user_id();
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'NOT_AUTHENTICATED', detail = 'กรุณาเข้าสู่ระบบ';
  end if;

  if p_delta = 0 or abs(p_delta) > 100000 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'จำนวนที่ปรับต้องไม่เป็น 0 และไม่เกิน 100,000';
  end if;

  v_is_admin := app.is_admin();

  select * into v_product from public.products where id = p_product_id for update;
  if v_product.id is null then
    raise exception using errcode = 'P0001', message = 'NOT_FOUND', detail = 'ไม่พบสินค้า';
  end if;

  if not v_is_admin and v_product.shop_id is distinct from app.current_shop_id() then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'ไม่มีสิทธิ์แก้ไขสินค้านี้';
  end if;

  v_new_stock := v_product.stock + p_delta;
  if v_new_stock < 0 then
    raise exception using errcode = 'P0001', message = 'STOCK_NEGATIVE', detail = 'สต็อกจะติดลบ ไม่สามารถปรับได้';
  end if;

  perform set_config('plk.stock_reason', case when v_is_admin then 'admin_adjust' else 'seller_adjust' end, true);
  perform set_config('plk.stock_note', coalesce(p_note, ''), true);

  update public.products set stock = v_new_stock where id = p_product_id;

  perform set_config('plk.stock_reason', '', true);
  perform set_config('plk.stock_note', '', true);

  return jsonb_build_object('product_id', p_product_id, 'stock', v_new_stock);
end;
$$;

comment on function public.seller_adjust_stock(int, int, text) is 'ผู้ขาย (หรือแอดมิน) ปรับสต็อกสินค้า บันทึกลง stock_movements อัตโนมัติ';
revoke all on function public.seller_adjust_stock(int, int, text) from public, anon;
grant execute on function public.seller_adjust_stock(int, int, text) to authenticated;

-- get_stock_movements(...)
create or replace function public.get_stock_movements(
  p_product_id int default null,
  p_from timestamptz default null,
  p_to timestamptz default null,
  p_limit int default 50,
  p_offset int default 0
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid integer;
  v_is_admin boolean;
  v_shop_id integer;
begin
  v_uid := app.current_user_id();
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'NOT_AUTHENTICATED', detail = 'กรุณาเข้าสู่ระบบ';
  end if;

  v_is_admin := app.is_admin();
  v_shop_id := app.my_shop_id_any();

  if not v_is_admin and v_shop_id is null then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'ไม่มีสิทธิ์เข้าถึง';
  end if;

  if p_product_id is not null and not v_is_admin then
    if not exists (select 1 from public.products where id = p_product_id and shop_id = v_shop_id) then
      raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'ไม่มีสิทธิ์เข้าถึงสินค้านี้';
    end if;
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', sm.id, 'product_id', sm.product_id, 'product_name', p.name,
      'change_qty', sm.change_qty, 'balance_after', sm.balance_after, 'reason', sm.reason,
      'order_id', sm.order_id, 'order_no', o.order_no, 'note', sm.note,
      'actor_username', au.username, 'created_at', sm.created_at
    ) order by sm.created_at desc)
    from public.stock_movements sm
    join public.products p on p.id = sm.product_id
    left join public.orders o on o.id = sm.order_id
    left join public.users au on au.id = sm.actor_user_id
    where (v_is_admin or sm.shop_id = v_shop_id)
      and (p_product_id is null or sm.product_id = p_product_id)
      and (p_from is null or sm.created_at >= p_from)
      and (p_to is null or sm.created_at <= p_to)
    limit greatest(p_limit, 0) offset greatest(p_offset, 0)
  ), '[]'::jsonb);
end;
$$;

comment on function public.get_stock_movements(int, timestamptz, timestamptz, int, int) is 'ดึงสมุดบันทึกการเปลี่ยนแปลงสต็อก (ผู้ขายเห็นเฉพาะร้านตัวเอง, แอดมินเห็นทั้งหมด)';
revoke all on function public.get_stock_movements(int, timestamptz, timestamptz, int, int) from public, anon;
grant execute on function public.get_stock_movements(int, timestamptz, timestamptz, int, int) to authenticated;

commit;
