-- ============================================================================
-- Cutover (WP-5, SQL-C): RLS ทุกตาราง + column grants + guard triggers +
--   เพิกถอน RPC แบบรับ p_user_id จาก client role + self-check
-- Owner: WP-5 (backend-dev)  วันที่: 2026-10-17
-- เอกสารอ้างอิง: docs/AUTH-MIGRATION-DESIGN.md §A.3 (C Cutover), §C.2, §D, §K (Q8)
--
-- *** คำเตือน ***
-- ไฟล์นี้อยู่นอก supabase/migrations/ โดยตั้งใจ (db push จะไม่รันให้โดยบังเอิญ)
-- ห้ามรันจนกว่า: (1) แอป build ใหม่ (auth) ถูกปล่อยใน store แล้ว และ
-- (2) system_settings.min_supported_version ถูกตั้งเพื่อบังคับอัปเดต (Q1)
-- และ (3) admin-migrate users / legacy_auth_import ย้ายผู้ใช้ทุกคนแล้ว
-- ย้อนกลับด้วย supabase/cutover/rollback_auth_cutover.sql
--
-- หลักการ:
--   * ทุกคำสั่งรันซ้ำได้ (drop policy/trigger if exists, create or replace, drop+add constraint)
--   * ไม่ใช้ตัวแปรเฉพาะเครื่อง: ตารางหลักคาดว่ามีอยู่ (ถ้าไม่มีจะ error ให้เห็นทันที)
--     ตารางเสริม (shop_members/shop_followers/shop_videos) และ view ใช้ to_regclass guard
--   * เพิกถอน overload แบบรับ identity param จาก anon/authenticated/service_role
--     ด้วยการวนลูป pg_proc (ไม่ผูกกับ signature) โดย *ไม่แตะ* wrapper ชื่อเดิม
--     (wrapper ไม่มี identity param) และไม่แตะ svc_* / admin_set_user_status
--   * ตารางใน public ที่ไม่อยู่ในรายการ จะถูกเปิด RLS + เพิกถอน anon/authenticated
--     (deny-by-default) และแจ้ง NOTICE ให้ตรวจสอบ
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 0) Helper ชั่วคราว (สร้างในสคีมา app และลบทิ้งท้ายไฟล์)
-- ----------------------------------------------------------------------------

-- sequence ของคอลัมน์ id (null ถ้าตารางไม่มี id เช่น user_bank_accounts)
create or replace function app._cutover_id_seq(p_table text)
returns text
language plpgsql
as $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = p_table and column_name = 'id'
  ) then
    return null;
  end if;
  return pg_get_serial_sequence(format('public.%I', p_table), 'id');
end;
$$;

-- ล็อกตาราง: เพิกถอนสิทธิ์ client ทั้งหมด, ลบ policy เดิมทั้งหมด, เปิด RLS
create or replace function app._cutover_lock(p_table text)
returns void
language plpgsql
as $$
declare
  r record;
  v_seq text;
begin
  execute format('revoke all on table public.%I from anon, authenticated', p_table);

  v_seq := app._cutover_id_seq(p_table);
  if v_seq is not null then
    execute format('revoke all on sequence %s from anon, authenticated', v_seq);
  end if;

  for r in
    select policyname from pg_policies
    where schemaname = 'public' and tablename = p_table
  loop
    execute format('drop policy if exists %I on public.%I', r.policyname, p_table);
  end loop;

  execute format('alter table public.%I enable row level security', p_table);
end;
$$;

-- grant ระดับคอลัมน์ (select/insert/update) เฉพาะคอลัมน์ที่มีอยู่จริง
create or replace function app._cutover_grant_cols(
  p_table text,
  p_priv text,
  p_cols text[],
  p_roles text,
  p_exclude text[] default array[]::text[]
)
returns void
language plpgsql
as $$
declare
  v_cols text;
begin
  select string_agg(quote_ident(c.column_name), ', ' order by c.ordinal_position)
    into v_cols
  from information_schema.columns c
  where c.table_schema = 'public'
    and c.table_name = p_table
    and (p_cols is null or c.column_name = any (p_cols))
    and not (c.column_name = any (p_exclude));

  if v_cols is null then
    raise notice 'cutover: ไม่พบคอลัมน์ให้ grant % บน % (ข้าม)', p_priv, p_table;
    return;
  end if;

  execute format('grant %s (%s) on table public.%I to %s', p_priv, v_cols, p_table, p_roles);
end;
$$;

-- grant usage บน sequence ของคอลัมน์ id (จำเป็นเฉพาะตารางที่ client insert)
create or replace function app._cutover_grant_seq(p_table text, p_roles text)
returns void
language plpgsql
as $$
declare
  v_seq text;
begin
  v_seq := app._cutover_id_seq(p_table);
  if v_seq is not null then
    execute format('grant usage on sequence %s to %s', v_seq, p_roles);
  end if;
end;
$$;

-- รายการ overload ที่มี identity param (ชื่อพารามิเตอร์) — ไม่รวม svc_* และ admin_set_user_status
-- (admin_set_user_status รับ p_user_id เป็น "ผู้ถูกแก้" ไม่ใช่ตัวตนผู้เรียก และเป็น RPC ใหม่ที่ authenticated ต้องเรียกได้)
create or replace function app._cutover_identity_overloads()
returns table (fn_oid oid, fname text, fargs text)
language sql
stable
as $$
  select p.oid, p.proname::text, pg_get_function_identity_arguments(p.oid)
  from pg_catalog.pg_proc p
  join pg_catalog.pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname not like 'svc\_%'
    and p.proname <> all (array['admin_set_user_status'])
    and (
      p.proname = any (array['login_user', 'register_user', 'forgot_password_reset', 'adjust_wallet_balance'])
      or exists (
        select 1 from unnest(coalesce(p.proargnames, array[]::text[])) a
        where a = any (array['p_user_id', 'p_admin_user_id', 'p_actor_user_id', 'p_staff_user_id', 'p_seller_username'])
      )
    );
$$;

-- รายการฟังก์ชัน SECURITY DEFINER ใน public ที่ anon/authenticated เรียกได้ (ทุกอย่างนอกนี้ต้องไม่เปิด)
create or replace function app._cutover_client_allowlist()
returns text[]
language sql
stable
as $$
  -- ค่าเดิม (wrapper/ฟังก์ชันระบบ) ∪ ทะเบียน app.client_rpc_registry − signature ที่ถูกแทนที่ (supersedes)
  -- signature ที่ไม่มีฟังก์ชันจริงยังคงอยู่ใน list (เพื่อให้ self-check ตรวจจับ)
  with cand as (
    select unnest(array[
    'public.create_order(jsonb,text,text,text)', 'public.get_payment(integer)', 'public.get_seller_orders()',
    'public.seller_confirm_order(integer)', 'public.seller_mark_dropoff(integer)',
    'public.buyer_confirm_received(integer)', 'public.request_return(integer,text)',
    'public.get_my_bank_account()', 'public.upsert_my_bank_account(text,text,text)',
    'public.create_ticket(text,text,text)', 'public.get_my_profile()',
    'public.get_pickup_orders()', 'public.staff_receive_order(integer)', 'public.staff_reject_order(integer,text)',
    'public.cancel_order(integer,text)', 'public.admin_resolve_return(integer,text,text)',
    'public.admin_set_auto_close(integer,timestamptz)', 'public.admin_set_user_level(integer,text)',
    'public.admin_list_payouts(text)', 'public.admin_retry_payout(integer)',
    'public.admin_mark_payout_paid(integer,text)', 'public.admin_reconciliation(date)',
    'public.seller_adjust_stock(integer,integer,text,text)', 'public.get_stock_movements(integer,integer)',
    'public.submit_shop_application(jsonb)', 'public.get_my_shop()', 'public.get_my_shop_followers()',
    'public.admin_list_shop_requests(text)', 'public.admin_review_shop(integer,text,text)',
    'public.admin_set_user_status(integer,text,text,boolean)',
    'public.get_upload_limits()'
  ]::text[]) as sig
    union
    select r.sig from app.client_rpc_registry r
  )
  select coalesce(array_agg(c.sig order by c.sig), array[]::text[])
  from cand c
  -- ตัด signature ที่ถูกแทนที่ออก (เทียบเป็นข้อความ เพื่อให้ใช้ได้แม้ฟังก์ชันเดิมถูก drop แล้ว — PORT-V3-PLAN §3.1 ก)
  where c.sig not in (
          select r.supersedes from app.client_rpc_registry r
          where r.supersedes is not null
        );
$$;

-- ----------------------------------------------------------------------------
-- 1) users
--    grant select: ไม่มี password_hash, wallet_balance (Q8/B.2), auth_user_id, signup_bound_at
--    grant update: เฉพาะข้อมูลส่วนตัว/ที่อยู่ (ไม่มี email/username/level/status)
-- ----------------------------------------------------------------------------

select app._cutover_lock('users');
select app._cutover_grant_cols('users', 'select', array[
  'id', 'username', 'created_at', 'level', 'status', 'first_name', 'last_name', 'address', 'email', 'phone',
  'avatar_url', 'sub_district', 'district', 'province', 'house_number', 'village', 'soi', 'road', 'postal_code',
  'email_verified_at', 'legacy_needs_email', 'updated_at'
], 'authenticated');
select app._cutover_grant_cols('users', 'update', array[
  -- phone ไม่อยู่ในนี้: เปลี่ยนเบอร์ต้องผ่าน change_my_phone (step-up OTP) หรือ admin_set_user_phone
  'first_name', 'last_name', 'avatar_url', 'address',
  'sub_district', 'district', 'province', 'house_number', 'village', 'soi', 'road', 'postal_code'
], 'authenticated');

create policy users_select on public.users
  for select to authenticated
  using (id = (select app.current_user_id()) or (select app.is_admin()));

create policy users_update on public.users
  for update to authenticated
  using (id = (select app.current_user_id()) or (select app.is_admin()))
  with check (id = (select app.current_user_id()) or (select app.is_admin()));

-- guard: ฟิลด์ตัวตน/สิทธิ์ เปลี่ยนได้เฉพาะ definer/service (ไม่ใช่ client role โดยตรง)
create or replace function app.guard_users_client_columns()
returns trigger
language plpgsql
as $$
begin
  if current_user in ('anon', 'authenticated') and (
       new.id is distinct from old.id
    or new.username is distinct from old.username
    or new.level is distinct from old.level
    or new.status is distinct from old.status
    or new.auth_user_id is distinct from old.auth_user_id
    or new.email is distinct from old.email
    or new.email_verified_at is distinct from old.email_verified_at
    or new.legacy_needs_email is distinct from old.legacy_needs_email
  ) then
    raise exception using errcode = '42501',
      message = 'ไม่สามารถแก้ไขข้อมูลนี้โดยตรงได้',
      detail = 'FORBIDDEN_COLUMN';
  end if;
  return new;
end;
$$;

drop trigger if exists users_guard_client_cols on public.users;
create trigger users_guard_client_cols
before update on public.users
for each row execute function app.guard_users_client_columns();

-- ----------------------------------------------------------------------------
-- 2) shops
--    ซ่อน id_card_url, selfie_url, farmer_registration_url, age, reason
--    status/reason เปลี่ยนได้เฉพาะ admin_review_shop (RPC)
-- ----------------------------------------------------------------------------

select app._cutover_lock('shops');
select app._cutover_grant_cols('shops', 'select', null, 'anon, authenticated',
  array['id_card_url', 'selfie_url', 'farmer_registration_url', 'age', 'reason']);
select app._cutover_grant_cols('shops', 'update', array[
  'shop_name', 'category', 'description', 'address', 'member_count'
], 'authenticated');

create policy shops_select on public.shops
  for select to anon, authenticated
  using (status = 'approved' or user_id = (select app.current_user_id()) or (select app.is_admin()));

create policy shops_update on public.shops
  for update to authenticated
  using (user_id = (select app.current_user_id()) or (select app.is_admin()))
  with check (user_id = (select app.current_user_id()) or (select app.is_admin()));

create or replace function app.guard_shops_client_columns()
returns trigger
language plpgsql
as $$
begin
  if current_user in ('anon', 'authenticated') and (
       new.status is distinct from old.status
    or new.reason is distinct from old.reason
    or new.user_id is distinct from old.user_id
  ) then
    raise exception using errcode = '42501',
      message = 'สถานะร้านค้าเปลี่ยนได้โดยผู้ดูแลระบบเท่านั้น',
      detail = 'FORBIDDEN_COLUMN';
  end if;
  return new;
end;
$$;

drop trigger if exists shops_guard_client_cols on public.shops;
create trigger shops_guard_client_cols
before update on public.shops
for each row execute function app.guard_shops_client_columns();

-- ----------------------------------------------------------------------------
-- 3) products (ผู้ขาย = added_by = username ของผู้เรียก)
--    stock ไม่มี grant update (ใช้ seller_adjust_stock เท่านั้น)
-- ----------------------------------------------------------------------------

select app._cutover_lock('products');
grant select on table public.products to anon, authenticated;
select app._cutover_grant_cols('products', 'insert', array[
  'name', 'price', 'sale_price', 'image_url', 'stock', 'description'
], 'authenticated');
select app._cutover_grant_cols('products', 'update', array[
  'name', 'price', 'sale_price', 'image_url', 'description', 'status', 'is_promoted'
], 'authenticated');
grant delete on table public.products to authenticated;
select app._cutover_grant_seq('products', 'authenticated');

create policy products_select on public.products
  for select to anon, authenticated
  using (
    status = 'อนุมัติ'
    or added_by = (select app.current_username())
    or (select app.is_admin())
  );

create policy products_insert on public.products
  for insert to authenticated
  with check (added_by = (select app.current_username()) or (select app.is_admin()));

create policy products_update on public.products
  for update to authenticated
  using (added_by = (select app.current_username()) or (select app.is_admin()))
  with check (added_by = (select app.current_username()) or (select app.is_admin()));

create policy products_delete on public.products
  for delete to authenticated
  using (
    (select app.is_admin())
    or (
      added_by = (select app.current_username())
      and not exists (select 1 from public.order_items oi where oi.product_id = products.id)
    )
  );

-- guard INSERT: ผู้ใช้ทั่วไปบังคับ added_by/status/is_promoted ฝั่งเซิร์ฟเวอร์
create or replace function app.guard_products_insert()
returns trigger
language plpgsql
as $$
begin
  if current_user in ('anon', 'authenticated') and not coalesce(app.is_admin(), false) then
    new.added_by := app.current_username();
    new.status := case
      when coalesce((select s.auto_approve_products from public.system_settings s order by s.id limit 1), false)
        then 'อนุมัติ'
      else 'รออนุมัติ'
    end;
    new.is_promoted := false;
  end if;
  return new;
end;
$$;

-- guard UPDATE: ฟิลด์สถานะ/ผู้ขาย/สต็อก เปลี่ยนได้เฉพาะ admin หรือ definer (seller_adjust_stock, admin RPC)
-- ผู้ขายแก้เนื้อหาสินค้า (ทุกคอลัมน์นอกจากรายการด้านล่าง) => สถานะถูกตั้งกลับเป็น 'รออนุมัติ' อัตโนมัติ
-- (แอปไม่ต้องส่ง status); ถ้าผู้ขายส่งค่า status ที่ต่างจากเดิมโดยตรง => ปฏิเสธ
create or replace function app.guard_products_update()
returns trigger
language plpgsql
as $$
declare
  v_skip text[] := array['status', 'is_promoted', 'added_by', 'stock', 'sold', 'id', 'created_at'];
begin
  if current_user in ('anon', 'authenticated') and not coalesce(app.is_admin(), false) then
    if new.status is distinct from old.status
       or new.is_promoted is distinct from old.is_promoted
       or new.added_by is distinct from old.added_by
       or new.stock is distinct from old.stock then
      raise exception using errcode = '42501',
        message = 'เฉพาะผู้ดูแลระบบเท่านั้นที่เปลี่ยนสถานะหรือจำนวนสต็อกสินค้าได้',
        detail = 'FORBIDDEN_COLUMN';
    end if;
    if (to_jsonb(new) - v_skip) is distinct from (to_jsonb(old) - v_skip) then
      new.status := 'รออนุมัติ';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists products_guard_insert on public.products;
create trigger products_guard_insert
before insert on public.products
for each row execute function app.guard_products_insert();

drop trigger if exists products_guard_update on public.products;
create trigger products_guard_update
before update on public.products
for each row execute function app.guard_products_update();

-- v_products_with_shop: definer view (ตัวกรองอยู่ใน where) — ต้องมีในฐานข้อมูลก่อน
-- VERIFY: นิยามสดของ view ใน production ต้องตรงกับ harness (01b) ก่อนรัน
do $$
begin
  if to_regclass('public.v_products_with_shop') is not null then
    execute 'drop view public.v_products_with_shop';
    execute $v$
      create view public.v_products_with_shop as
      select
        p.id, p.name, p.price, p.image_url, p.sold,
        s.shop_name, p.stock, p.status, p.is_promoted, p.created_at, s.id as shop_id
      from public.products p
      left join public.users u on u.username = p.added_by
      left join public.shops s on s.user_id = u.id
      where p.status = 'อนุมัติ'
         or p.added_by = app.current_username()
         or app.is_admin()
    $v$;
    execute 'revoke all on public.v_products_with_shop from anon, authenticated';
    execute 'grant select on public.v_products_with_shop to anon, authenticated';
  else
    raise notice 'cutover: ข้าม v_products_with_shop (ไม่พบ view)';
  end if;
end;
$$;

-- ----------------------------------------------------------------------------
-- 4) order_items (อ่านได้เฉพาะเมื่อมองเห็นออเดอร์แม่ผ่าน RLS ของ orders)
-- ----------------------------------------------------------------------------

select app._cutover_lock('order_items');
grant select on table public.order_items to authenticated;

create policy order_items_select on public.order_items
  for select to authenticated
  using (exists (select 1 from public.orders o where o.id = order_items.order_id));

-- ----------------------------------------------------------------------------
-- 5) orders (อ่านอย่างเดียว; เขียนผ่าน RPC เท่านั้น)
-- ----------------------------------------------------------------------------

select app._cutover_lock('orders');
grant select on table public.orders to authenticated;

create policy orders_select on public.orders
  for select to authenticated
  using (
    user_id = (select app.current_user_id())
    or (select app.is_admin())
    or (
      seller_username = (select app.current_username())
      and status <> 'pending_payment'
      and not (status = 'cancelled' and escrow_status is null and payment_id is not null)
    )
  );

-- ----------------------------------------------------------------------------
-- 6) เงิน/บัญชี/สต็อก: ไม่มี grant ให้ client เลย (RPC/Express/owner เท่านั้น)
--    RLS เปิด และไม่มี policy (= ปฏิเสธทั้งหมดสำหรับ client)
-- ----------------------------------------------------------------------------

select app._cutover_lock('payments');
select app._cutover_lock('payouts');
select app._cutover_lock('user_bank_accounts');
select app._cutover_lock('stock_movements');

-- ----------------------------------------------------------------------------
-- 7) tickets (เปิดตั๋วผ่าน create_ticket/request_return เท่านั้น; admin แก้สถานะ)
-- ----------------------------------------------------------------------------

select app._cutover_lock('tickets');
grant select on table public.tickets to authenticated;
select app._cutover_grant_cols('tickets', 'update', array['status', 'admin_note'], 'authenticated');

create policy tickets_select on public.tickets
  for select to authenticated
  using (user_id = (select app.current_user_id()) or (select app.is_admin()));

create policy tickets_update_admin on public.tickets
  for update to authenticated
  using ((select app.is_admin()))
  with check ((select app.is_admin()));

-- ----------------------------------------------------------------------------
-- 8) promo_codes / home_banners / popular_products (อ่านสาธารณะบางส่วน; เขียนเฉพาะ admin)
-- ----------------------------------------------------------------------------

select app._cutover_lock('promo_codes');
grant select on table public.promo_codes to anon, authenticated;
grant insert, update, delete on table public.promo_codes to authenticated;
select app._cutover_grant_seq('promo_codes', 'authenticated');

create policy promo_codes_select on public.promo_codes
  for select to anon, authenticated
  using (
    (is_active and (expires_at is null or expires_at > now()))
    or (select app.is_admin())
  );

create policy promo_codes_write_admin on public.promo_codes
  for all to authenticated
  using ((select app.is_admin()))
  with check ((select app.is_admin()));

select app._cutover_lock('home_banners');
grant select on table public.home_banners to anon, authenticated;
grant insert, update, delete on table public.home_banners to authenticated;
select app._cutover_grant_seq('home_banners', 'authenticated');

create policy home_banners_select on public.home_banners
  for select to anon, authenticated
  using (is_active or (select app.is_admin()));

create policy home_banners_write_admin on public.home_banners
  for all to authenticated
  using ((select app.is_admin()))
  with check ((select app.is_admin()));

select app._cutover_lock('popular_products');
grant select on table public.popular_products to anon, authenticated;
grant insert, update, delete on table public.popular_products to authenticated;
select app._cutover_grant_seq('popular_products', 'authenticated');

create policy popular_products_select on public.popular_products
  for select to anon, authenticated
  using (true);

create policy popular_products_write_admin on public.popular_products
  for all to authenticated
  using ((select app.is_admin()))
  with check ((select app.is_admin()));

-- ----------------------------------------------------------------------------
-- 9) system_settings: อ่านได้ทุกคน (ทุกคอลัมน์ไม่ใช่ความลับ), แก้ได้เฉพาะ admin
--    + CHECK ช่วงค่า (Design §D) กันแอดมินที่ถูกยึดตั้งค่าเพี้ยน
-- ----------------------------------------------------------------------------

select app._cutover_lock('system_settings');
grant select on table public.system_settings to anon, authenticated;
grant update on table public.system_settings to authenticated;

create policy system_settings_select on public.system_settings
  for select to anon, authenticated
  using (true);

create policy system_settings_update_admin on public.system_settings
  for update to authenticated
  using ((select app.is_admin()))
  with check ((select app.is_admin()));

do $$
declare
  r record;
begin
  for r in
    select * from (values
      ('system_settings_home_delivery_fee_chk', 'home_delivery_fee is null or home_delivery_fee between 0 and 1000'),
      ('system_settings_home_auto_close_days_chk', 'home_auto_close_days is null or home_auto_close_days between 1 and 60'),
      ('system_settings_school_auto_close_days_chk', 'school_auto_close_days is null or school_auto_close_days between 1 and 30'),
      ('system_settings_payment_expiry_minutes_chk', 'payment_expiry_minutes is null or payment_expiry_minutes between 5 and 120')
    ) as v(cname, expr)
  loop
    execute format('alter table public.system_settings drop constraint if exists %I', r.cname);
    -- NOT VALID: บังคับกับการเขียนใหม่ทันที; ค่าเดิมที่ผิดช่วง (ถ้ามี) จะถูกแจ้งเตือนด้านล่าง
    execute format('alter table public.system_settings add constraint %I check (%s) not valid', r.cname, r.expr);
    begin
      execute format('alter table public.system_settings validate constraint %I', r.cname);
    exception when others then
      raise warning 'cutover: CHECK % ยังไม่ผ่านกับข้อมูลเดิม (%) — แก้ข้อมูลแล้ว validate ด้วยมือ', r.cname, sqlerrm;
    end;
  end loop;
end;
$$;

-- ----------------------------------------------------------------------------
-- 10) conversations / messages (แชทกับแอดมิน)
--     conversations: insert/select ของตัวเอง; update เฉพาะ updated_at (ตัวเองหรือ admin)
--     messages: select ของตัวเอง/แอดมิน; insert user ของตัวเอง หรือ admin; update is_read
-- ----------------------------------------------------------------------------

select app._cutover_lock('conversations');
grant select, insert on table public.conversations to authenticated;
select app._cutover_grant_cols('conversations', 'update', array['updated_at'], 'authenticated');
select app._cutover_grant_seq('conversations', 'authenticated');

create policy conversations_select on public.conversations
  for select to authenticated
  using (user_id = (select app.current_user_id()) or (select app.is_admin()));

create policy conversations_insert on public.conversations
  for insert to authenticated
  with check (user_id = (select app.current_user_id()));

create policy conversations_update on public.conversations
  for update to authenticated
  using (user_id = (select app.current_user_id()) or (select app.is_admin()))
  with check (user_id = (select app.current_user_id()) or (select app.is_admin()));

select app._cutover_lock('messages');
grant select, insert on table public.messages to authenticated;
select app._cutover_grant_cols('messages', 'update', array['is_read'], 'authenticated');
select app._cutover_grant_seq('messages', 'authenticated');

create policy messages_select on public.messages
  for select to authenticated
  using (
    (select app.is_admin())
    or exists (select 1 from public.conversations c
               where c.id = messages.conversation_id and c.user_id = (select app.current_user_id()))
  );

create policy messages_insert on public.messages
  for insert to authenticated
  with check (
    (sender_type = 'user' and exists (select 1 from public.conversations c
               where c.id = messages.conversation_id and c.user_id = (select app.current_user_id())))
    or (sender_type = 'admin' and (select app.is_admin()))
  );

create policy messages_update on public.messages
  for update to authenticated
  using (
    (select app.is_admin())
    or exists (select 1 from public.conversations c
               where c.id = messages.conversation_id and c.user_id = (select app.current_user_id()))
  )
  with check (
    (select app.is_admin())
    or exists (select 1 from public.conversations c
               where c.id = messages.conversation_id and c.user_id = (select app.current_user_id()))
  );

-- ----------------------------------------------------------------------------
-- 11) wallet_transactions (Q8: admin เท่านั้น) และ audit_log (admin เท่านั้น)
-- ----------------------------------------------------------------------------

select app._cutover_lock('wallet_transactions');
grant select on table public.wallet_transactions to authenticated;

create policy wallet_transactions_select_admin on public.wallet_transactions
  for select to authenticated
  using ((select app.is_admin()));

select app._cutover_lock('audit_log');
grant select on table public.audit_log to authenticated;

create policy audit_log_select_admin on public.audit_log
  for select to authenticated
  using ((select app.is_admin()));

-- ----------------------------------------------------------------------------
-- 12) ตารางร้านเสริม (V2 §13) — มีเฉพาะบางสภาพแวดล้อม
-- ----------------------------------------------------------------------------

do $$
begin
  if to_regclass('public.shop_members') is not null then
    perform app._cutover_lock('shop_members');
    execute 'grant select, insert, update, delete on table public.shop_members to authenticated';
    execute 'create policy shop_members_all on public.shop_members for all to authenticated
             using (app.owns_shop(shop_id) or (select app.is_admin()))
             with check (app.owns_shop(shop_id) or (select app.is_admin()))';
  else
    raise notice 'cutover: ข้าม shop_members (ไม่พบตาราง)';
  end if;

  if to_regclass('public.shop_followers') is not null then
    perform app._cutover_lock('shop_followers');
    execute 'grant select, insert, delete on table public.shop_followers to authenticated';
    perform app._cutover_grant_seq('shop_followers', 'authenticated');
    execute 'create policy shop_followers_select on public.shop_followers for select to authenticated
             using (user_id = (select app.current_user_id())
                    or app.owns_shop(shop_id)
                    or (select app.is_admin()))';
    execute 'create policy shop_followers_insert on public.shop_followers for insert to authenticated
             with check (user_id = (select app.current_user_id())
                         and exists (select 1 from public.shops s where s.id = shop_followers.shop_id and s.status = ''approved''))';
    execute 'create policy shop_followers_delete on public.shop_followers for delete to authenticated
             using (user_id = (select app.current_user_id())
                    or app.owns_shop(shop_id)
                    or (select app.is_admin()))';
  else
    raise notice 'cutover: ข้าม shop_followers (ไม่พบตาราง)';
  end if;

  if to_regclass('public.shop_videos') is not null then
    perform app._cutover_lock('shop_videos');
    execute 'grant select on table public.shop_videos to anon, authenticated';
    execute 'grant insert, update, delete on table public.shop_videos to authenticated';
    perform app._cutover_grant_seq('shop_videos', 'authenticated');
    execute 'create policy shop_videos_select on public.shop_videos for select to anon, authenticated
             using (exists (select 1 from public.shops s where s.id = shop_videos.shop_id and s.status = ''approved'')
                    or app.owns_shop(shop_id)
                    or (select app.is_admin()))';
    execute 'create policy shop_videos_write on public.shop_videos for insert to authenticated
             with check (app.owns_shop(shop_id) or (select app.is_admin()))';
    execute 'create policy shop_videos_update on public.shop_videos for update to authenticated
             using (app.owns_shop(shop_id) or (select app.is_admin()))
             with check (app.owns_shop(shop_id) or (select app.is_admin()))';
    execute 'create policy shop_videos_delete on public.shop_videos for delete to authenticated
             using (app.owns_shop(shop_id) or (select app.is_admin()))';
  else
    raise notice 'cutover: ข้าม shop_videos (ไม่พบตาราง)';
  end if;
end;
$$;

-- ----------------------------------------------------------------------------
-- 13) Storage: ปิดการเขียนบัคเก็ต legacy "uploads" จาก client (RESTRICTIVE = AND กับ policy เดิม)
--     อ่านสาธารณะคงเดิม
-- ----------------------------------------------------------------------------

drop policy if exists storage_uploads_block_insert on storage.objects;
create policy storage_uploads_block_insert on storage.objects
  as restrictive for insert to anon, authenticated
  with check (bucket_id <> 'uploads');

drop policy if exists storage_uploads_block_update on storage.objects;
create policy storage_uploads_block_update on storage.objects
  as restrictive for update to anon, authenticated
  using (bucket_id <> 'uploads');

drop policy if exists storage_uploads_block_delete on storage.objects;
create policy storage_uploads_block_delete on storage.objects
  as restrictive for delete to anon, authenticated
  using (bucket_id <> 'uploads');

-- ----------------------------------------------------------------------------
-- 14) เพิกถอน RPC แบบรับ identity param จาก client role (ทุก overload, ไม่ผูกกับ signature)
--     wrapper ชื่อเดิม (ไม่มี identity param) ยังคงสิทธิ์เดิม
-- ----------------------------------------------------------------------------

do $$
declare
  r record;
begin
  for r in select * from app._cutover_identity_overloads() loop
    execute format('revoke all on function public.%I(%s) from public, anon, authenticated, service_role', r.fname, r.fargs);
    raise notice 'cutover: revoked client execute on public.%(%)', r.fname, r.fargs;
  end loop;
end;
$$;

-- ----------------------------------------------------------------------------
-- 14b) SECURITY DEFINER ใน public ที่ไม่อยู่ใน allow-list: เพิกถอนจาก PUBLIC/anon/authenticated
--      (กันฟังก์ชันภายในหรือ RPC ใหม่ที่ลืม revoke ไม่ให้ client เรียกได้)
--      schema public: ไม่อนุญาตให้ client สร้างวัตถุ
-- ----------------------------------------------------------------------------

revoke create on schema public from public, anon, authenticated;

do $$
declare
  r record;
  v_allow oid[] := array(
    select to_regprocedure(sig)::oid from unnest(app._cutover_client_allowlist()) sig
    where to_regprocedure(sig) is not null
  );
begin
  for r in
    select p.oid, p.proname::text as fname, pg_get_function_identity_arguments(p.oid) as fargs
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prosecdef
      and not (p.oid = any (v_allow))
  loop
    execute format('revoke all on function public.%I(%s) from public, anon, authenticated', r.fname, r.fargs);
  end loop;
end;
$$;

-- 14c) ฟังก์ชันภายใน (_*) และ trigger function ใน public ที่ไม่อยู่ใน allow-list: ไม่ให้ PUBLIC/anon
--      (authenticated คงสิทธิ์เฉพาะ _app_version_num ที่ CHECK constraint ของ system_settings เรียกระหว่าง admin แก้ค่า)
do $$
declare
  r record;
  v_allow oid[] := array(
    select to_regprocedure(sig)::oid from unnest(app._cutover_client_allowlist()) sig
    where to_regprocedure(sig) is not null
  );
begin
  for r in
    select p.oid, p.proname::text as fname, pg_get_function_identity_arguments(p.oid) as fargs
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and not (p.oid = any (v_allow))
      and (p.proname like '\_%' or p.prorettype = 'trigger'::regtype)
      and not exists (select 1 from pg_catalog.pg_depend d where d.objid = p.oid and d.deptype = 'e')
  loop
    execute format('revoke all on function public.%I(%s) from public, anon', r.fname, r.fargs);
    if r.fname = '_app_version_num' then
      execute format('grant execute on function public.%I(%s) to authenticated', r.fname, r.fargs);
    end if;
  end loop;
end;
$$;

-- ----------------------------------------------------------------------------
-- 15) service-only: svc_* และ RPC ฝั่งระบบ — anon/authenticated ไม่มีสิทธิ์, service_role มีสิทธิ์
-- ----------------------------------------------------------------------------

do $$
declare
  r record;
begin
  for r in
    select p.proname::text as fname, pg_get_function_identity_arguments(p.oid) as fargs
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and (p.proname like 'svc\_%' or p.proname = any (array[
        'release_order_payment', 'mark_order_handed_to_carrier', 'auto_complete_orders',
        'set_payment_qr', 'confirm_payment', 'expire_payments', 'claim_payouts', 'complete_payout']))
  loop
    execute format('revoke all on function public.%I(%s) from public, anon, authenticated', r.fname, r.fargs);
    execute format('grant execute on function public.%I(%s) to service_role', r.fname, r.fargs);
  end loop;
end;
$$;

-- ----------------------------------------------------------------------------
-- 16) Wrapper (identity-free) ที่ต้องเรียกได้โดย authenticated (ยืนยันหลังเพิกถอน)
-- ----------------------------------------------------------------------------

-- ----------------------------------------------------------------------------
-- 16) Wrapper / ทะเบียน RPC (allow-list) ที่ client เรียกได้: authenticated (+ anon เฉพาะ anon_ok)
-- ----------------------------------------------------------------------------

do $$
declare
  v_sig text;
  v_anon boolean;
begin
  foreach v_sig in array app._cutover_client_allowlist() loop
    if to_regprocedure(v_sig) is null then
      raise exception 'cutover: ไม่พบฟังก์ชันตาม allow-list/registry: %', v_sig
        using errcode = 'P0002', detail = 'REGISTRY_SIGNATURE_MISSING';
    end if;
    -- get_upload_limits และ registry.anon_ok เท่านั้นที่ anon เรียกได้
    v_anon := v_sig = 'public.get_upload_limits()' or exists (
      select 1 from app.client_rpc_registry r where r.sig = v_sig and r.anon_ok
    );
    execute format('revoke all on function %s from public, anon', v_sig);
    execute format('grant execute on function %s to authenticated', v_sig);
    if v_anon then
      execute format('grant execute on function %s to anon', v_sig);
    end if;
  end loop;
end;
$$;

-- ----------------------------------------------------------------------------
-- 17) Deny-by-default: ตาราง public ที่ไม่อยู่ในรายการข้างต้น
--     เปิด RLS (ไม่มี policy = ปฏิเสธ) และเพิกถอน anon/authenticated
-- ----------------------------------------------------------------------------

do $$
declare
  r record;
begin
  for r in
    select c.relname
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind in ('r', 'p')
      and not c.relrowsecurity
    order by c.relname
  loop
    execute format('revoke all on table public.%I from anon, authenticated', r.relname);
    execute format('alter table public.%I enable row level security', r.relname);
    raise notice 'cutover: ตาราง % ไม่อยู่ในรายการ — เปิด RLS และเพิกถอน client (deny-by-default) ตรวจสอบว่าไม่ต้องใช้จากแอป', r.relname;
  end loop;
end;
$$;

-- ----------------------------------------------------------------------------
-- 18) ทำความสะอาด helper ชั่วคราว
-- ----------------------------------------------------------------------------

drop function if exists app._cutover_identity_overloads();
drop function if exists app._cutover_grant_seq(text, text);
drop function if exists app._cutover_id_seq(text);
drop function if exists app._cutover_grant_cols(text, text, text[], text, text[]);
drop function if exists app._cutover_lock(text);

-- ----------------------------------------------------------------------------
-- 19) Self-check: raise ถ้าไม่ผ่าน (ทุกข้อรวมเป็นรายการเดียว)
--   0) ทุกตาราง public เปิด RLS
--   a) SECURITY DEFINER ใน public ที่ anon/authenticated เรียกได้ ต้องอยู่ใน allow-list
--   b) policy ที่เป็น using(true) เฉพาะตารางที่ตั้งใจอ่านสาธารณะ; ตารางนอกรายการที่จัดการไม่มีสิทธิ์ client เลย;
--      anon ไม่มีสิทธิ์เขียน; authenticated ไม่มี TRUNCATE/REFERENCES/TRIGGER
--   c) คอลัมน์ลับ (password_hash, auth_user_id, wallet_balance) ไม่ถูก SELECT โดย client;
--      ตารางเงิน/บัญชี/สต็อก และ schema private ไม่มีสิทธิ์ใด ๆ ของ client
--   d) schema public ไม่มีสิทธิ์ CREATE ของ anon/authenticated
--   e) overload ที่มี identity param ไม่ถูก execute โดย anon/authenticated/service_role
--   f) svc_* เป็นของ service_role เท่านั้น
-- ----------------------------------------------------------------------------

do $$
declare
  r record;
  v_fail text[] := array[]::text[];
  v_all text[] := array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'];
  v_roles text[] := array['anon', 'authenticated'];
  v_managed text[] := array[
    'users', 'shops', 'products', 'order_items', 'orders', 'payments', 'payouts', 'user_bank_accounts',
    'stock_movements', 'tickets', 'promo_codes', 'home_banners', 'popular_products', 'system_settings',
    'conversations', 'messages', 'wallet_transactions', 'audit_log', 'shop_members', 'shop_followers', 'shop_videos'
  ];
  v_money text[] := array['payments', 'payouts', 'user_bank_accounts', 'stock_movements'];
  v_true_ok text[] := array['system_settings', 'popular_products'];
  v_secret_cols text[] := array['password_hash', 'auth_user_id', 'wallet_balance'];
  v_allow oid[] := array(
    select to_regprocedure(sig)::oid from unnest(app._cutover_client_allowlist()) sig
    where to_regprocedure(sig) is not null
  );
  v_role text;
  v_priv text;
  v_col text;
begin
  -- 0) RLS
  for r in
    select c.relname from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity
  loop
    v_fail := array_append(v_fail, 'no_rls:' || r.relname);
  end loop;

  -- a) definer ที่เรียกได้จาก client ต้องอยู่ใน allow-list
  for r in select unnest(app._cutover_client_allowlist()) as s loop
    if to_regprocedure(r.s) is null then
      v_fail := array_append(v_fail, 'registry_signature_missing:' || r.s);
    end if;
  end loop;
  -- anon เรียกได้เฉพาะ get_upload_limits และ registry.anon_ok
  for r in
    select p.oid, p.proname::text as fname, pg_get_function_identity_arguments(p.oid) as fargs
    from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'EXECUTE')
      and not exists (select 1 from pg_catalog.pg_depend d where d.objid = p.oid and d.deptype = 'e') -- ไม่รวมฟังก์ชันของ extension (เช่น pgcrypto)
  loop
    if not exists (
      select 1 from (
        select to_regprocedure('public.get_upload_limits()') as o
        union all
        select to_regprocedure(x.sig) from app.client_rpc_registry x where x.anon_ok
      ) ok where ok.o = r.oid
    ) then
      v_fail := array_append(v_fail, 'anon_open:' || r.fname || '(' || r.fargs || ')');
    end if;
  end loop;
  for r in
    select p.oid, p.proname::text as fname, pg_get_function_identity_arguments(p.oid) as fargs
    from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosecdef
      and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE'))
      and not (p.oid = any (v_allow))
  loop
    v_fail := array_append(v_fail, 'definer_open:' || r.fname || '(' || r.fargs || ')');
  end loop;

  -- b) policy และสิทธิ์ตาราง
  for r in select p.tablename, p.policyname, p.qual from pg_catalog.pg_policies p where p.schemaname = 'public' loop
    if r.qual = 'true' and not (r.tablename = any (v_true_ok)) then
      v_fail := array_append(v_fail, 'permissive_policy:' || r.tablename || '.' || r.policyname);
    end if;
  end loop;

  for r in
    select c.relname from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p')
  loop
    foreach v_role in array v_roles loop
      foreach v_priv in array v_all loop
        if has_table_privilege(v_role, format('public.%I', r.relname), v_priv) then
          if r.relname = any (v_money) or not (r.relname = any (v_managed)) then
            v_fail := array_append(v_fail, 'client_privilege:' || v_role || ':' || v_priv || ':' || r.relname);
          elsif v_role = 'anon' and v_priv in ('INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER') then
            v_fail := array_append(v_fail, 'anon_write:' || r.relname || ':' || v_priv);
          elsif v_role = 'authenticated' and v_priv in ('TRUNCATE', 'REFERENCES', 'TRIGGER') then
            v_fail := array_append(v_fail, 'authenticated_' || lower(v_priv) || ':' || r.relname);
          end if;
        end if;
      end loop;
    end loop;
  end loop;

  -- c0) ทะเบียน RPC ไม่มีสิทธิ์ให้ client
  foreach v_role in array v_roles loop
    foreach v_priv in array v_all loop
      if has_table_privilege(v_role, 'app.client_rpc_registry', v_priv) then
        v_fail := array_append(v_fail, 'registry_client_privilege:' || v_role || ':' || v_priv);
      end if;
    end loop;
  end loop;

  -- c) คอลัมน์ลับและตาราง private
  foreach v_col in array v_secret_cols loop
    if exists (select 1 from information_schema.columns
               where table_schema = 'public' and table_name = 'users' and column_name = v_col) then
      foreach v_role in array v_roles loop
        if has_column_privilege(v_role, 'public.users', v_col, 'SELECT') then
          v_fail := array_append(v_fail, 'secret_column_readable:' || v_role || ':users.' || v_col);
        end if;
      end loop;
    end if;
  end loop;
  foreach v_role in array v_roles loop
    if has_schema_privilege(v_role, 'private', 'USAGE') then
      v_fail := array_append(v_fail, 'private_schema_usage:' || v_role);
    end if;
    for r in
      select c.relname from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'private' and c.relkind in ('r', 'p', 'v', 'm', 'S')
    loop
      foreach v_priv in array v_all loop
        if has_table_privilege(v_role, format('private.%I', r.relname), v_priv) then
          v_fail := array_append(v_fail, 'private_table:' || v_role || ':' || r.relname || ':' || v_priv);
        end if;
      end loop;
    end loop;
  end loop;

  -- d) schema public: ไม่มี CREATE ให้ client
  if has_schema_privilege('anon', 'public', 'CREATE') or has_schema_privilege('authenticated', 'public', 'CREATE') then
    v_fail := array_append(v_fail, 'public_schema_create_open');
  end if;

  -- e) overload ที่มี identity param ต้องไม่ถูก execute โดย client/service
  for r in
    select p.oid, p.proname::text as fname, pg_get_function_identity_arguments(p.oid) as fargs
    from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname not like 'svc\_%'
      and p.proname <> all (array['admin_set_user_status'])
      and (
        p.proname = any (array['login_user', 'register_user', 'forgot_password_reset', 'adjust_wallet_balance'])
        or exists (select 1 from unnest(coalesce(p.proargnames, array[]::text[])) a
                   where a = any (array['p_user_id', 'p_admin_user_id', 'p_actor_user_id', 'p_staff_user_id', 'p_seller_username']))
      )
  loop
    if has_function_privilege('anon', r.oid, 'EXECUTE')
       or has_function_privilege('authenticated', r.oid, 'EXECUTE')
       or has_function_privilege('service_role', r.oid, 'EXECUTE') then
      v_fail := array_append(v_fail, 'identity_overload_open:' || r.fname || '(' || r.fargs || ')');
    end if;
  end loop;

  -- f) svc_*
  for r in
    select p.oid, p.proname::text as fname
    from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like 'svc\_%'
  loop
    if has_function_privilege('anon', r.oid, 'EXECUTE') or has_function_privilege('authenticated', r.oid, 'EXECUTE') then
      v_fail := array_append(v_fail, 'svc_open:' || r.fname);
    end if;
    if not has_function_privilege('service_role', r.oid, 'EXECUTE') then
      v_fail := array_append(v_fail, 'svc_no_service_grant:' || r.fname);
    end if;
  end loop;

  if array_length(v_fail, 1) > 0 then
    raise exception 'cutover self-check FAILED: %', v_fail
      using errcode = 'P0001', detail = 'CUTOVER_SELFCHECK';
  end if;
  raise notice 'cutover self-check OK';
end;
$$;

-- ทำความสะอาด helper ของ allow-list (ใช้เฉพาะตอนรันไฟล์นี้)
drop function if exists app._cutover_client_allowlist();


commit;
