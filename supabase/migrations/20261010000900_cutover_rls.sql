-- ============================================================================
-- Migration: cutover_rls
-- Phase: C — รันเฉพาะ "วันตัดสินใจ" (cutover day) เท่านั้น
-- Owner: BE-1
-- วันที่: 2026-10-10
--
-- *** คำเตือน: ห้ามรันไฟล์นี้จนกว่าแอป V2 (build ที่ใช้ auth-flow / 2FA /
-- RPC ใหม่ทั้งหมด) จะถูกปล่อยขึ้น Play Store และตั้งค่า min_supported_version
-- บังคับผู้ใช้แอปเก่าให้อัปเดตแล้วเท่านั้น ***
--
-- เปิด RLS + สร้าง policy + ปรับ column grant ให้ตารางเดิม (legacy) ทั้งหมด
-- ตาม DESIGN-V2.md ส่วน D; เพิกถอน RPC เดิมที่ไม่ปลอดภัย (login_user,
-- register_user, create_order, create_ticket); ปิดการเขียนบัคเก็ต uploads
-- เดิมจาก anon/authenticated; ปิดท้ายด้วย self-check แสดงตารางใน public ที่
-- ยังไม่เปิด RLS
--
-- Migration นี้ปลอดภัยที่จะรันซ้ำได้หลายครั้ง (idempotent) แต่ "ผลลัพธ์" คือ
-- การเปลี่ยนพฤติกรรมแอปเดิมอย่างถาวร (breaking change โดยตั้งใจ)
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 0) Helper ใช้ภายในไฟล์นี้เท่านั้น: grant select ทุกคอลัมน์ยกเว้นที่ระบุ
--    (ลบตัวเองทิ้งท้ายไฟล์)
-- ----------------------------------------------------------------------------

create or replace function app._cutover_grant_select_except(p_table text, p_excluded text[])
returns void
language plpgsql
as $$
declare
  v_cols text;
begin
  select string_agg(quote_ident(column_name), ', ')
    into v_cols
  from information_schema.columns
  where table_schema = 'public'
    and table_name = p_table
    and column_name <> all (p_excluded);

  if v_cols is not null then
    execute format('grant select (%s) on table public.%I to anon, authenticated', v_cols, p_table);
  end if;
end;
$$;

-- ----------------------------------------------------------------------------
-- 1) users
-- ----------------------------------------------------------------------------

revoke all on table public.users from anon, authenticated;
grant select (
  id, username, created_at, level, status, first_name, last_name, address, email, phone,
  avatar_url, sub_district, district, province, house_number, village, soi, road, postal_code,
  wallet_balance, email_verified_at, legacy_needs_email, signup_bound_at, updated_at
) on table public.users to authenticated;
grant update (
  first_name, last_name, phone, avatar_url, address,
  sub_district, district, province, house_number, village, soi, road, postal_code
) on table public.users to authenticated;

alter table public.users enable row level security;

drop policy if exists users_select_own on public.users;
create policy users_select_own on public.users
  for select to authenticated
  using (id = (select app.current_user_id()) or (select app.is_admin()));

drop policy if exists users_update_own on public.users;
create policy users_update_own on public.users
  for update to authenticated
  using (id = (select app.current_user_id()))
  with check (id = (select app.current_user_id()));

-- ----------------------------------------------------------------------------
-- 2) shops
--    หมายเหตุ (deviation/assumption): การอนุมัติ/ปฏิเสธร้าน (status, reason)
--    ทำผ่าน RPC admin_review_shop (SECURITY DEFINER, เจ้าของ BE-2) เท่านั้น
--    ไม่ grant คอลัมน์ status/reason ให้ authenticated โดยตรง เพื่อไม่ให้
--    ผู้ขายแก้สถานะร้านตัวเองได้ (เลือกตัวเลือกที่ปลอดภัยกว่าตามกฎของงานนี้)
-- ----------------------------------------------------------------------------

do $$
declare
  v_cols text[] := array['shop_name', 'category', 'description'];
  v_col text;
begin
  foreach v_col in array array['address', 'member_count'] loop
    if exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'shops' and column_name = v_col
    ) then
      v_cols := array_append(v_cols, v_col);
    end if;
  end loop;

  execute 'revoke all on table public.shops from anon, authenticated';
  execute format('grant update (%s) on table public.shops to authenticated', array_to_string(v_cols, ', '));
  perform app._cutover_grant_select_except('shops', array['id_card_url', 'selfie_url', 'farmer_registration_url', 'age', 'reason']);
end;
$$;

alter table public.shops enable row level security;

drop policy if exists shops_select_public on public.shops;
create policy shops_select_public on public.shops
  for select to anon, authenticated
  using (status = 'approved' or user_id = (select app.current_user_id()) or (select app.is_admin()));

drop policy if exists shops_update_own on public.shops;
create policy shops_update_own on public.shops
  for update to authenticated
  using (user_id = (select app.current_user_id()) or (select app.is_admin()))
  with check (user_id = (select app.current_user_id()) or (select app.is_admin()));

-- ----------------------------------------------------------------------------
-- 3) products
-- ----------------------------------------------------------------------------

revoke all on table public.products from anon, authenticated;
grant select on table public.products to anon, authenticated;
grant insert (name, price, sale_price, stock, image_url, image_path, description) on table public.products to authenticated;
grant update (name, price, sale_price, image_url, image_path, description, status, is_promoted) on table public.products to authenticated;
-- BUGFIX (found by PGlite harness + frontend review): without this grant,
-- policy products_delete_own (below) could never apply — Postgres checks
-- table-level privilege (GRANT DELETE) before RLS policies are even
-- consulted, so sellers got a bare 42501 insufficient_privilege on every
-- DELETE regardless of ownership. RLS still restricts to own shop / admin
-- and still blocks deleting products that already have order_items.
grant delete on table public.products to authenticated;
grant usage on sequence public.products_id_seq to authenticated;

alter table public.products enable row level security;

drop policy if exists products_select_public on public.products;
create policy products_select_public on public.products
  for select to anon, authenticated
  using (status = 'อนุมัติ' or shop_id = (select app.my_shop_id_any()) or (select app.is_admin()));

drop policy if exists products_insert_own on public.products;
create policy products_insert_own on public.products
  for insert to authenticated
  with check (shop_id = (select app.current_shop_id()) or (select app.is_admin()));

drop policy if exists products_update_own on public.products;
create policy products_update_own on public.products
  for update to authenticated
  using (shop_id = (select app.current_shop_id()) or (select app.is_admin()))
  with check (shop_id = (select app.current_shop_id()) or (select app.is_admin()));

drop policy if exists products_delete_own on public.products;
create policy products_delete_own on public.products
  for delete to authenticated
  using (
    (select app.is_admin())
    or (
      shop_id = (select app.current_shop_id())
      and not exists (select 1 from public.order_items oi where oi.product_id = products.id)
    )
  );

-- ----------------------------------------------------------------------------
-- 4) order_items (ไม่มี insert/update/delete โดยตรง — เขียนผ่าน RPC เท่านั้น)
-- ----------------------------------------------------------------------------

revoke all on table public.order_items from anon, authenticated;
grant select on table public.order_items to authenticated;

alter table public.order_items enable row level security;

drop policy if exists order_items_select on public.order_items;
create policy order_items_select on public.order_items
  for select to authenticated
  using (
    (select app.is_admin())
    or exists (select 1 from public.orders o where o.id = order_items.order_id and o.user_id = (select app.current_user_id()))
    or order_items.shop_id = (select app.my_shop_id_any())
  );

-- ----------------------------------------------------------------------------
-- 5) orders (ไม่มี insert/update/delete โดยตรง — เขียนผ่าน RPC เท่านั้น)
-- ----------------------------------------------------------------------------

revoke all on table public.orders from anon, authenticated;
grant select on table public.orders to authenticated;

alter table public.orders enable row level security;

drop policy if exists orders_select_own on public.orders;
create policy orders_select_own on public.orders
  for select to authenticated
  using (user_id = (select app.current_user_id()) or (select app.is_admin()));

-- ----------------------------------------------------------------------------
-- 6) promo_codes
-- ----------------------------------------------------------------------------

revoke all on table public.promo_codes from anon, authenticated;
grant select on table public.promo_codes to anon, authenticated;
grant insert, update, delete on table public.promo_codes to authenticated;
grant usage on sequence public.promo_codes_id_seq to authenticated;

alter table public.promo_codes enable row level security;

drop policy if exists promo_codes_select_active on public.promo_codes;
create policy promo_codes_select_active on public.promo_codes
  for select to anon, authenticated
  using ((is_active and (expires_at is null or expires_at > now())) or (select app.is_admin()));

drop policy if exists promo_codes_insert_admin on public.promo_codes;
create policy promo_codes_insert_admin on public.promo_codes
  for insert to authenticated
  with check ((select app.is_admin()));

drop policy if exists promo_codes_update_admin on public.promo_codes;
create policy promo_codes_update_admin on public.promo_codes
  for update to authenticated
  using ((select app.is_admin()))
  with check ((select app.is_admin()));

drop policy if exists promo_codes_delete_admin on public.promo_codes;
create policy promo_codes_delete_admin on public.promo_codes
  for delete to authenticated
  using ((select app.is_admin()));

-- ----------------------------------------------------------------------------
-- 7) home_banners
-- ----------------------------------------------------------------------------

revoke all on table public.home_banners from anon, authenticated;
grant select on table public.home_banners to anon, authenticated;
grant insert, update, delete on table public.home_banners to authenticated;
grant usage on sequence public.home_banners_id_seq to authenticated;

alter table public.home_banners enable row level security;

drop policy if exists home_banners_select_active on public.home_banners;
create policy home_banners_select_active on public.home_banners
  for select to anon, authenticated
  using (is_active or (select app.is_admin()));

drop policy if exists home_banners_insert_admin on public.home_banners;
create policy home_banners_insert_admin on public.home_banners
  for insert to authenticated with check ((select app.is_admin()));

drop policy if exists home_banners_update_admin on public.home_banners;
create policy home_banners_update_admin on public.home_banners
  for update to authenticated using ((select app.is_admin())) with check ((select app.is_admin()));

drop policy if exists home_banners_delete_admin on public.home_banners;
create policy home_banners_delete_admin on public.home_banners
  for delete to authenticated using ((select app.is_admin()));

-- ----------------------------------------------------------------------------
-- 8) system_settings
-- ----------------------------------------------------------------------------

revoke all on table public.system_settings from anon, authenticated;
grant select on table public.system_settings to anon, authenticated;
grant update on table public.system_settings to authenticated;

alter table public.system_settings enable row level security;

drop policy if exists system_settings_select_all on public.system_settings;
create policy system_settings_select_all on public.system_settings
  for select to anon, authenticated using (true);

drop policy if exists system_settings_update_admin on public.system_settings;
create policy system_settings_update_admin on public.system_settings
  for update to authenticated using ((select app.is_admin())) with check ((select app.is_admin()));

-- ----------------------------------------------------------------------------
-- 9) conversations
-- ----------------------------------------------------------------------------

revoke all on table public.conversations from anon, authenticated;
grant select, insert, update on table public.conversations to authenticated;
grant usage on sequence public.conversations_id_seq to authenticated;

alter table public.conversations enable row level security;

drop policy if exists conversations_select on public.conversations;
create policy conversations_select on public.conversations
  for select to authenticated
  using (user_id = (select app.current_user_id()) or (select app.is_admin()));

drop policy if exists conversations_insert_own on public.conversations;
create policy conversations_insert_own on public.conversations
  for insert to authenticated
  with check (user_id = (select app.current_user_id()));

drop policy if exists conversations_update_admin on public.conversations;
create policy conversations_update_admin on public.conversations
  for update to authenticated
  using ((select app.is_admin()))
  with check ((select app.is_admin()));

-- ----------------------------------------------------------------------------
-- 10) messages
-- ----------------------------------------------------------------------------

revoke all on table public.messages from anon, authenticated;
grant select, insert on table public.messages to authenticated;
grant update (is_read) on table public.messages to authenticated;
grant usage on sequence public.messages_id_seq to authenticated;

alter table public.messages enable row level security;

drop policy if exists messages_select on public.messages;
create policy messages_select on public.messages
  for select to authenticated
  using (
    (select app.is_admin())
    or exists (select 1 from public.conversations c where c.id = messages.conversation_id and c.user_id = (select app.current_user_id()))
  );

drop policy if exists messages_insert on public.messages;
create policy messages_insert on public.messages
  for insert to authenticated
  with check (
    (
      sender_type = 'user'
      and exists (select 1 from public.conversations c where c.id = messages.conversation_id and c.user_id = (select app.current_user_id()))
    )
    or (sender_type = 'admin' and (select app.is_admin()))
  );

drop policy if exists messages_update_is_read on public.messages;
create policy messages_update_is_read on public.messages
  for update to authenticated
  using (
    (select app.is_admin())
    or exists (select 1 from public.conversations c where c.id = messages.conversation_id and c.user_id = (select app.current_user_id()))
  )
  with check (true);

-- ----------------------------------------------------------------------------
-- 11) tickets
-- ----------------------------------------------------------------------------

revoke all on table public.tickets from anon, authenticated;
grant select on table public.tickets to authenticated;
grant update on table public.tickets to authenticated;

alter table public.tickets enable row level security;

drop policy if exists tickets_select on public.tickets;
create policy tickets_select on public.tickets
  for select to authenticated
  using (user_id = (select app.current_user_id()) or (select app.is_admin()));

drop policy if exists tickets_update_admin on public.tickets;
create policy tickets_update_admin on public.tickets
  for update to authenticated
  using ((select app.is_admin()))
  with check ((select app.is_admin()));

-- ----------------------------------------------------------------------------
-- 12) wallet_transactions (เขียนผ่าน app.wallet_apply เท่านั้น — ไม่มี grant เขียน)
-- ----------------------------------------------------------------------------

revoke all on table public.wallet_transactions from anon, authenticated;
grant select on table public.wallet_transactions to authenticated;

alter table public.wallet_transactions enable row level security;

drop policy if exists wallet_transactions_select_own on public.wallet_transactions;
create policy wallet_transactions_select_own on public.wallet_transactions
  for select to authenticated
  using (user_id = (select app.current_user_id()) or (select app.is_admin()));

-- ----------------------------------------------------------------------------
-- 13) shop_members / shop_followers / shop_videos
--     ตารางเหล่านี้ไม่อยู่ใน schema dump ที่ใช้อ้างอิง (2026-08) แต่ตาม
--     DESIGN-V2.md มีอยู่จริงในฐานข้อมูล production — ครอบด้วย to_regclass
--     guard เพื่อไม่ให้ migration ล้มถ้าไม่มีตารางในสภาพแวดล้อมทดสอบ
-- ----------------------------------------------------------------------------

do $$
begin
  if to_regclass('public.shop_members') is not null then
    execute 'revoke all on table public.shop_members from anon, authenticated';
    execute 'grant select, insert, update, delete on table public.shop_members to authenticated';
    execute 'alter table public.shop_members enable row level security';
    execute 'drop policy if exists shop_members_all_own on public.shop_members';
    execute $pol$
      create policy shop_members_all_own on public.shop_members
        for all to authenticated
        using (shop_id = (select app.current_shop_id()) or (select app.is_admin()))
        with check (shop_id = (select app.current_shop_id()) or (select app.is_admin()))
    $pol$;
  else
    raise notice 'cutover_rls: ข้าม shop_members (ไม่พบตารางในฐานข้อมูลนี้)';
  end if;
end;
$$;

do $$
begin
  if to_regclass('public.shop_followers') is not null then
    execute 'revoke all on table public.shop_followers from anon, authenticated';
    execute 'grant select, insert, delete on table public.shop_followers to authenticated';
    execute 'alter table public.shop_followers enable row level security';
    execute 'drop policy if exists shop_followers_select on public.shop_followers';
    execute $pol$
      create policy shop_followers_select on public.shop_followers
        for select to authenticated
        using (
          user_id = (select app.current_user_id())
          or shop_id = (select app.my_shop_id_any())
          or (select app.is_admin())
        )
    $pol$;
    execute 'drop policy if exists shop_followers_insert_own on public.shop_followers';
    execute $pol$
      create policy shop_followers_insert_own on public.shop_followers
        for insert to authenticated
        with check (
          user_id = (select app.current_user_id())
          and exists (select 1 from public.shops s where s.id = shop_followers.shop_id and s.status = 'approved')
        )
    $pol$;
    execute 'drop policy if exists shop_followers_delete_own on public.shop_followers';
    execute $pol$
      create policy shop_followers_delete_own on public.shop_followers
        for delete to authenticated
        using (user_id = (select app.current_user_id()))
    $pol$;
  else
    raise notice 'cutover_rls: ข้าม shop_followers (ไม่พบตารางในฐานข้อมูลนี้)';
  end if;
end;
$$;

do $$
begin
  if to_regclass('public.shop_videos') is not null then
    execute 'revoke all on table public.shop_videos from anon, authenticated';
    execute 'grant select, insert, update, delete on table public.shop_videos to anon, authenticated';
    execute 'alter table public.shop_videos enable row level security';
    execute 'drop policy if exists shop_videos_select on public.shop_videos';
    execute $pol$
      create policy shop_videos_select on public.shop_videos
        for select to anon, authenticated
        using (
          exists (select 1 from public.shops s where s.id = shop_videos.shop_id and s.status = 'approved')
          or shop_id = (select app.my_shop_id_any())
          or (select app.is_admin())
        )
    $pol$;
    execute 'drop policy if exists shop_videos_write_own on public.shop_videos';
    execute $pol$
      create policy shop_videos_write_own on public.shop_videos
        for all to authenticated
        using (shop_id = (select app.current_shop_id()) or (select app.is_admin()))
        with check (shop_id = (select app.current_shop_id()) or (select app.is_admin()))
    $pol$;
  else
    raise notice 'cutover_rls: ข้าม shop_videos (ไม่พบตารางในฐานข้อมูลนี้)';
  end if;
end;
$$;

-- ----------------------------------------------------------------------------
-- 14) popular_products (legacy)
-- ----------------------------------------------------------------------------

revoke all on table public.popular_products from anon, authenticated;
grant select on table public.popular_products to anon, authenticated;
grant insert, update, delete on table public.popular_products to authenticated;
grant usage on sequence public.popular_products_id_seq to authenticated;

alter table public.popular_products enable row level security;

drop policy if exists popular_products_select_all on public.popular_products;
create policy popular_products_select_all on public.popular_products
  for select to anon, authenticated using (true);

drop policy if exists popular_products_write_admin on public.popular_products;
create policy popular_products_write_admin on public.popular_products
  for all to authenticated
  using ((select app.is_admin()))
  with check ((select app.is_admin()));

-- ----------------------------------------------------------------------------
-- 15) เพิกถอน RPC เดิมที่ไม่ปลอดภัย/ถูกแทนที่แล้ว (ไม่ว่า signature ใด ๆ)
-- ----------------------------------------------------------------------------

do $$
declare
  r record;
begin
  for r in
    select p.oid, n.nspname as schema_name, p.proname as func_name, pg_get_function_identity_arguments(p.oid) as args
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('login_user', 'register_user', 'create_order', 'create_ticket')
  loop
    execute format('revoke execute on function %I.%I(%s) from public, anon, authenticated', r.schema_name, r.func_name, r.args);
    raise notice 'cutover_rls: revoked execute on %.%(%)', r.schema_name, r.func_name, r.args;
  end loop;
end;
$$;

-- ----------------------------------------------------------------------------
-- 16) Storage bucket "uploads" (legacy): ปิดการเขียนจาก anon/authenticated
--     ด้วย RESTRICTIVE policy (บังคับ AND กับ permissive policy เดิมที่มีอยู่
--     โดยไม่รู้ชื่อ policy เดิม) — คงอ่านสาธารณะไว้เหมือนก่อน
-- ----------------------------------------------------------------------------

drop policy if exists storage_uploads_block_insert on storage.objects;
create policy storage_uploads_block_insert on storage.objects
  as restrictive
  for insert to anon, authenticated
  with check (bucket_id <> 'uploads');

drop policy if exists storage_uploads_block_update on storage.objects;
create policy storage_uploads_block_update on storage.objects
  as restrictive
  for update to anon, authenticated
  using (bucket_id <> 'uploads');

drop policy if exists storage_uploads_block_delete on storage.objects;
create policy storage_uploads_block_delete on storage.objects
  as restrictive
  for delete to anon, authenticated
  using (bucket_id <> 'uploads');

-- ----------------------------------------------------------------------------
-- 17) ทำความสะอาด helper ชั่วคราว
-- ----------------------------------------------------------------------------

drop function if exists app._cutover_grant_select_except(text, text[]);

-- ----------------------------------------------------------------------------
-- 18) Self-check: แสดงรายชื่อตารางใน public ที่ยังไม่เปิด RLS
-- ----------------------------------------------------------------------------

do $$
declare
  r record;
  v_count integer := 0;
begin
  raise notice '=== cutover_rls self-check: ตารางใน public ที่ยังไม่เปิด RLS ===';
  for r in
    select c.relname
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind = 'r'
      and not c.relrowsecurity
    order by c.relname
  loop
    v_count := v_count + 1;
    raise notice '  - %', r.relname;
  end loop;

  if v_count = 0 then
    raise notice 'ครบทุกตารางแล้ว (RLS เปิดหมด)';
  else
    raise warning 'cutover_rls: มี % ตารางใน public ที่ยังไม่เปิด RLS (ดูรายชื่อ NOTICE ด้านบน) — ตรวจสอบก่อนปล่อย production', v_count;
  end if;
end;
$$;

commit;
