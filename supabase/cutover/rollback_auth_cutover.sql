-- ============================================================================
-- Rollback (WP-5): ย้อนผล 20261017000900_auth_cutover_rls.sql กลับสู่สถานะ expand "อย่างปลอดภัย"
-- Owner: WP-5 (backend-dev)  วันที่: 2026-10-17 (แก้ตามผลรีวิว)
--
-- ใช้เมื่อ: แอปใหม่/เก่าใช้งานไม่ได้หลัง cutover และต้องถอยกลับชั่วคราว
-- ผลที่คงอยู่: hotfix (20261017000100) ยังอยู่ (password_hash ซ่อน); users_guard_client_cols คงอยู่;
--            wrapper และฟังก์ชันใหม่ทั้งหมดยังอยู่ (ไม่ลบ)
--
-- *** สิ่งที่ "ไม่" ถูกเปิดคืนโดยเจตนา (เพื่อกัน account takeover / payout theft) ***
--   * ไม่มี EXECUTE ให้ anon บน overload ที่รับ identity param (create_order(p_user_id), get_payment,
--     get_seller_orders(text), upsert/get_my_bank_account(p_user_id), admin_*, staff_*, cancel_order, ...)
--   * ไม่มี EXECUTE ให้ authenticated บน overload เหล่านี้ (แอปเดิมเรียกด้วย anon key อยู่แล้ว;
--     wrapper ใหม่ที่ดึงตัวตนจาก JWT ยังเรียกได้ตามปกติ) — service_role เท่านั้น
--   * users: UPDATE เฉพาะคอลัมน์ข้อมูลส่วนตัว (รายการเดียวกับ cutover); ไม่มี INSERT/DELETE; ไม่มี UPDATE ให้ anon
--   * ตารางเงิน/บัญชี/สต็อก ไม่มีสิทธิ์ client
--   * login_user / register_user คืนสิทธิ์ anon ตามสถานะเดิม (ไม่มี identity param; แอปเก่าต้องใช้ล็อกอิน)
--
-- การสันนิษฐาน (VERIFY): สิทธิ์ตารางก่อน cutover ของ Supabase = default privileges; ไม่มีใน repo จึงประมาณ
-- ============================================================================

begin;

-- 1) ลบ guard trigger ของ cutover ที่ไม่จำเป็นต่อสถานะ expand (products, shops)
--    คง users_guard_client_cols ไว้ (กันการเปลี่ยน level/status/username/email โดย client)
drop trigger if exists shops_guard_client_cols on public.shops;
drop trigger if exists products_guard_insert on public.products;
drop trigger if exists products_guard_update on public.products;
drop function if exists app.guard_shops_client_columns();
drop function if exists app.guard_products_insert();
drop function if exists app.guard_products_update();

-- 2) ลบ CHECK ช่วงค่าของ system_settings
alter table public.system_settings drop constraint if exists system_settings_home_delivery_fee_chk;
alter table public.system_settings drop constraint if exists system_settings_home_auto_close_days_chk;
alter table public.system_settings drop constraint if exists system_settings_school_auto_close_days_chk;
alter table public.system_settings drop constraint if exists system_settings_payment_expiry_minutes_chk;

-- 3) ลบ restrictive policy ของ storage (bucket uploads)
drop policy if exists storage_uploads_block_insert on storage.objects;
drop policy if exists storage_uploads_block_update on storage.objects;
drop policy if exists storage_uploads_block_delete on storage.objects;

-- 4) ลบ policy ทั้งหมดของ public และปิด RLS ตามสถานะ expand
--    (ตารางเงิน/บัญชี/สต็อก + audit/wallet คง RLS ไว้ตามสถานะ expand ของ 1015/0200/foundation)
do $$
declare
  r record;
  v_keep_rls text[] := array['payments', 'payouts', 'user_bank_accounts', 'stock_movements', 'audit_log', 'wallet_transactions'];
begin
  for r in select p.policyname, p.tablename from pg_policies p where p.schemaname = 'public'
  loop
    execute format('drop policy if exists %I on public.%I', r.policyname, r.tablename);
  end loop;

  for r in
    select c.relname
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p') and c.relrowsecurity
  loop
    if not (r.relname = any (v_keep_rls)) then
      execute format('alter table public.%I disable row level security', r.relname);
    end if;
  end loop;
end;
$$;

-- 5) สิทธิ์ตาราง
--    5.0 ตารางเงิน/บัญชี/สต็อก: ไม่มีสิทธิ์ client (เหมือน expand)
revoke all on table public.payments, public.payouts, public.user_bank_accounts, public.stock_movements
  from anon, authenticated;

--    5.1 ตารางเดิมของแอป: อ่านได้ตามเดิม; เขียนเฉพาะตารางที่แอปเดิมเขียนตรง (ไม่ใช่ orders/order_items/tickets.insert)
do $$
declare
  v_tbl text;
  v_seq text;
  v_all text[] := array['products', 'shops', 'promo_codes', 'home_banners', 'popular_products', 'system_settings',
                        'conversations', 'messages', 'shop_members', 'shop_followers', 'shop_videos'];
  v_read_only text[] := array['orders', 'order_items', 'tickets'];
  v_catalog_anon text[] := array['products', 'shops', 'promo_codes', 'home_banners', 'popular_products',
                                 'system_settings', 'shop_videos'];
begin
  foreach v_tbl in array v_all || v_read_only loop
    if to_regclass('public.' || quote_ident(v_tbl)) is null then
      continue;
    end if;
    execute format('revoke all on table public.%I from anon, authenticated', v_tbl);
    v_seq := pg_get_serial_sequence(format('public.%I', v_tbl), 'id');
    if v_tbl = any (v_all) then
      execute format('grant select, insert, update, delete on table public.%I to authenticated', v_tbl);
      if v_seq is not null then
        execute format('grant usage on sequence %s to authenticated', v_seq);
      end if;
    else
      execute format('grant select on table public.%I to authenticated', v_tbl);
    end if;
    if v_tbl = any (v_catalog_anon) then
      execute format('grant select on table public.%I to anon', v_tbl);
    end if;
  end loop;

  -- tickets: แอดมินแก้สถานะได้ (เดิม) — เฉพาะ update สองคอลัมน์
  if to_regclass('public.tickets') is not null then
    execute 'grant update (status, admin_note) on table public.tickets to authenticated';
  end if;
end;
$$;

--    5.2 users: สิทธิ์ก่อน cutover = hotfix (select เฉพาะคอลัมน์ไม่มี password_hash)
--        + UPDATE เฉพาะคอลัมน์ข้อมูลส่วนตัว (รายการเดียวกับ cutover); ไม่มี INSERT/DELETE; anon ไม่มี UPDATE
revoke all on table public.users from anon, authenticated;
grant select (
  id, username, created_at, level, first_name, last_name, address, email, phone,
  avatar_url, sub_district, district, province, house_number, village, soi, road, postal_code,
  wallet_balance
) on table public.users to anon, authenticated;
grant update (
  first_name, last_name, phone, avatar_url, address,
  sub_district, district, province, house_number, village, soi, road, postal_code
) on table public.users to authenticated;

--    5.3 wallet_transactions / audit_log: expand = select ให้ authenticated + policy admin (foundation)
revoke all on table public.wallet_transactions, public.audit_log from anon, authenticated;
grant select on table public.wallet_transactions, public.audit_log to authenticated;

drop policy if exists wallet_transactions_select_admin on public.wallet_transactions;
create policy wallet_transactions_select_admin on public.wallet_transactions
  for select to authenticated
  using ((select app.is_admin()));

drop policy if exists audit_log_select_admin on public.audit_log;
create policy audit_log_select_admin on public.audit_log
  for select to authenticated
  using ((select app.is_admin()));

-- 6) view ของ legacy (นิยามตาม harness 01b; ไม่มีตัวกรอง) ให้ anon/authenticated อ่านได้
do $$
begin
  if to_regclass('public.v_products_with_shop') is not null then
    execute 'drop view public.v_products_with_shop';
    execute $v$
      create view public.v_products_with_shop as
      select p.id, p.name, p.price, p.image_url, p.sold, s.shop_name, p.stock, p.status, p.is_promoted, p.created_at, s.id as shop_id
      from public.products p
      left join public.users u on u.username = p.added_by
      left join public.shops s on s.user_id = u.id
    $v$;
    execute 'revoke all on public.v_products_with_shop from anon, authenticated';
    execute 'grant select on public.v_products_with_shop to anon, authenticated';
  end if;
end;
$$;

-- 7) overload ที่รับ identity param: คืนให้ service_role เท่านั้น (ไม่มี anon/authenticated)
--    เหตุผล: ก่อน cutover ทุก overload เหล่านี้รับ p_user_id จากไคลเอนต์ได้ => payout theft / PII leak
--    (INTEGRATION-NOTES §5); การคืนให้ anon จะเปิดช่องโหว่เดิมอีกครั้ง
do $$
declare
  r record;
begin
  for r in
    select p.oid, p.proname::text as fname, pg_get_function_identity_arguments(p.oid) as fargs
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname not like 'svc\_%'
      and p.proname not like '\_%'
      and p.proname <> all (array['admin_set_user_status'])
      and exists (
        select 1 from unnest(coalesce(p.proargnames, array[]::text[])) a
        where a = any (array['p_user_id', 'p_admin_user_id', 'p_actor_user_id', 'p_staff_user_id', 'p_seller_username'])
      )
  loop
    execute format('revoke all on function public.%I(%s) from public, anon, authenticated', r.fname, r.fargs);
    execute format('grant execute on function public.%I(%s) to service_role', r.fname, r.fargs);
  end loop;
end;
$$;

-- legacy login/register: ไม่มี identity param; คืนสิทธิ์ anon ตามสถานะเดิมให้แอปเก่าล็อกอินได้
-- (VERIFY: เป็นช่องทางล็อกอินแบบรหัสผ่านเดิม — ใช้ในช่วงฉุกเฉินเท่านั้น)
do $$
declare
  r record;
begin
  for r in
    select p.proname::text as fname, pg_get_function_identity_arguments(p.oid) as fargs
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('login_user', 'register_user')
  loop
    execute format('grant execute on function public.%I(%s) to anon, authenticated', r.fname, r.fargs);
  end loop;
end;
$$;

-- 7b) ทะเบียน RPC (client_rpc_registry): คืนสิทธิ์ตามที่ migration ของแต่ละฟังก์ชันกำหนด (expand)
--     ยกเว้น signature ที่ถูกแทนที่ (supersedes) และ anon เฉพาะ anon_ok
do $$
declare
  r record;
begin
  for r in
    select x.sig, x.anon_ok
    from app.client_rpc_registry x
    where not exists (select 1 from app.client_rpc_registry y where y.supersedes = x.sig)
  loop
    if to_regprocedure(r.sig) is not null then
      execute format('grant execute on function %s to authenticated', r.sig);
      if r.anon_ok then
        execute format('grant execute on function %s to anon', r.sig);
      end if;
    end if;
  end loop;
end;
$$;

-- 8) ตรวจว่า wrapper ยังอยู่ (ไม่ถูกลบโดย rollback)
do $$
begin
  if to_regprocedure('public.create_order(jsonb,text,text,text,text)') is null
     or to_regprocedure('public.get_my_profile()') is null then
    raise exception 'rollback: ไม่พบ wrapper ที่ควรคงอยู่ ตรวจสอบสถานะฐานข้อมูลก่อนดำเนินการต่อ';
  end if;
  raise notice 'rollback เสร็จ: กลับสู่สถานะ expand (hotfix และ users_guard_client_cols ยังอยู่; identity overload ให้ service_role เท่านั้น) — ต้องรัน cutover ใหม่เมื่อพร้อม';
end;
$$;

commit;
