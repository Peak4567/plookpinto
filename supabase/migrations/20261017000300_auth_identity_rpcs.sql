-- ============================================================================
-- Migration: auth_identity_rpcs (WP-2, SQL-B1) — identity wrappers ฝั่งผู้ซื้อ/ผู้ขาย/โปรไฟล์/บัญชีธนาคาร/ตั๋ว
-- Owner: WP-2 (backend-dev)  วันที่: 2026-10-17
-- เอกสารอ้างอิง: docs/AUTH-MIGRATION-DESIGN.md §B.3, §B.4, §C.1 แถว 1–12, §C.3, §K (Q6)
--               docs/INTEGRATION-NOTES.md §7 (สัญญา helper จาก WP-1)
--
-- หลักการ (D3): ไม่เขียนตรรกะซ้ำ — wrapper ชื่อเดิมที่ "ไม่รับ p_user_id" ดึงตัวตนจาก
--   app.require_user() / app.current_username() แล้วส่งต่อให้ฟังก์ชัน escrow เดิม (overload
--   ที่มี p_user_id ยังอยู่ในฐานข้อมูล; cutover WP-5 จะเพิกถอนสิทธิ์จาก client role)
--   ทุกการเรียกภายในไฟล์นี้ใช้ named argument เพื่อหลีกเลี่ยง overload ambiguity
--
-- ===================== สัญญา (exact signatures, grant authenticated เท่านั้น) =====================
--   create_order(p_items jsonb, p_promo_code text default null, p_shipping_address text default null,
--                p_delivery_method text default 'school') returns json           -- C.1 แถว 1
--   get_payment(p_payment_id integer) returns json                                -- แถว 2 (+ order_nos)
--   get_seller_orders() returns json                                              -- แถว 3
--   seller_confirm_order(p_order_id integer) returns json                         -- แถว 4
--   seller_mark_dropoff(p_order_id integer) returns json                          -- แถว 5
--   buyer_confirm_received(p_order_id integer) returns json                       -- แถว 6
--   request_return(p_order_id integer, p_reason text) returns json                -- แถว 7
--   get_my_bank_account() returns json                                            -- แถว 8
--   upsert_my_bank_account(p_bank_code text, p_account_no text, p_account_name text) returns json  -- แถว 9
--        -- step-up: app.require_step_up('bank_account') (Q6) + จำกัด 5 ครั้งต่อวันต่อผู้ใช้ (นับเฉพาะที่สำเร็จ)
--        -- audit bank_account.changed อยู่ใน trigger audit_user_bank_accounts (WP-1) ไม่ต้องทำซ้ำ
--   create_ticket(p_type text, p_subject text, p_message text) returns jsonb      -- แถว 10 (ผลลัพธ์ผ่าน to_jsonb)
--   get_my_profile()                                                              -- แถว 11: อยู่ใน WP-1 (ไม่ทำซ้ำที่นี่)
--   get_upload_limits()                                                           -- แถว 12: ไม่เปลี่ยน (anon ยังเรียกได้)
--
-- การแก้ escrow ที่ตามมาพร้อม (C.3):
--   (3) create_order: ปฏิเสธสินค้าที่ products.status <> 'อนุมัติ' (ล็อก FOR SHARE ก่อนตรวจ)
--   (4) _restock_order: ตั้ง GUC ของ ledger (order_id + reason) ก่อนอัปเดตสินค้าทุกแถว
--       reason = plk.restock_reason ('return_restock' ตั้งโดย admin_resolve_return wrapper ใน WP-3)
--       ค่าเริ่มต้น 'cancel_restock'
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 0) _restock_order (C.3 ข้อ 4): create or replace ด้วย signature เดิม
--    เดิม UPDATE ครั้งเดียวทั้งชุด ทำให้ trigger ledger ใช้ GUC ได้แค่แถวแรก (GUC ถูกรีเซ็ตหลังใช้)
--    จึงวนลูปทีละสินค้า และตั้ง GUC ก่อนแต่ละ UPDATE
-- ----------------------------------------------------------------------------
create or replace function public._restock_order(p_order_id integer)
returns void
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_rec record;
  v_reason text := coalesce(nullif(current_setting('plk.restock_reason', true), ''), 'cancel_restock');
begin
  if v_reason not in ('cancel_restock', 'return_restock') then
    v_reason := 'cancel_restock';
  end if;

  perform 1 from public.products
  where id in (select product_id from public.order_items where order_id = p_order_id and product_id is not null)
  order by id
  for update;

  for v_rec in
    select product_id, sum(qty) as q
    from public.order_items
    where order_id = p_order_id and product_id is not null
    group by product_id
    order by product_id
  loop
    perform set_config('plk.stock_order_id', p_order_id::text, true);
    perform set_config('plk.stock_reason', v_reason, true);

    update public.products p
    set stock = p.stock + v_rec.q,
        sold = greatest(coalesce(p.sold, 0) - v_rec.q, 0)
    where p.id = v_rec.product_id;
  end loop;

  -- ใช้ครั้งเดียวต่อธุรกรรม ไม่ให้ค่าค้างไปปนกับการคืนสต็อกครั้งถัดไป
  perform set_config('plk.restock_reason', '', true);
end;
$fn$;

comment on function public._restock_order(integer) is
  'คืนสต็อกของคำสั่งซื้อ (ภายใน) — ตั้ง ledger GUC ทุกสินค้า: order_id เสมอ, reason = return_restock เมื่อ plk.restock_reason ถูกตั้ง มิฉะนั้น cancel_restock';

-- ----------------------------------------------------------------------------
-- 1) create_order (แถว 1) — ตรวจสถานะสินค้า (C.3 ข้อ 3) แล้วส่งต่อให้ create_order เดิม
-- ----------------------------------------------------------------------------
create or replace function public.create_order(
  p_items jsonb,
  p_promo_code text default null,
  p_shipping_address text default null,
  p_delivery_method text default 'school'
)
returns json
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_uid integer := app.require_user();
  v_name text;
begin
  -- ตรวจเฉพาะเมื่อ p_items เป็น array (รูปแบบผิดให้ create_order เดิมแจ้งข้อความเดิม)
  if p_items is not null and jsonb_typeof(p_items) = 'array' then
    -- ล็อกแถวสินค้าแบบ share ก่อน เพื่อไม่ให้สถานะเปลี่ยนระหว่างสั่งซื้อ
    perform 1
    from public.products p
    where p.id in (
      select (e->>'product_id')::integer
      from jsonb_array_elements(p_items) e
      where coalesce(e->>'product_id', '') ~ '^[0-9]{1,9}$'
    )
    order by p.id
    for share;

    select p.name into v_name
    from public.products p
    where p.id in (
      select (e->>'product_id')::integer
      from jsonb_array_elements(p_items) e
      where coalesce(e->>'product_id', '') ~ '^[0-9]{1,9}$'
    )
      and p.status is distinct from 'อนุมัติ'
    order by p.id
    limit 1;

    if found then
      raise exception 'สินค้า "%" ยังไม่ได้รับการอนุมัติ จึงสั่งซื้อไม่ได้', v_name
        using errcode = 'P0001', detail = 'PRODUCT_NOT_APPROVED';
    end if;
  end if;

  return public.create_order(
    p_user_id => v_uid,
    p_items => p_items,
    p_promo_code => p_promo_code,
    p_shipping_address => p_shipping_address,
    p_delivery_method => p_delivery_method
  );
end;
$fn$;

comment on function public.create_order(jsonb, text, text, text) is
  'สั่งซื้อ (ผู้ซื้อ = ผู้เรียกจาก JWT) — ปฏิเสธสินค้าที่ยังไม่อนุมัติ แล้วส่งต่อ create_order เดิม';

-- ----------------------------------------------------------------------------
-- 2) get_payment (แถว 2) — เจ้าของการชำระเงินเท่านั้น + เพิ่ม order_nos (แอปอ่านคีย์นี้)
-- ----------------------------------------------------------------------------
create or replace function public.get_payment(p_payment_id integer)
returns json
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_uid integer := app.require_user();
  v_result jsonb;
begin
  v_result := public.get_payment(p_payment_id => p_payment_id, p_user_id => v_uid)::jsonb;

  return (v_result || jsonb_build_object(
    'order_nos', coalesce((
      select jsonb_agg(o.order_no order by o.id)
      from public.orders o
      where o.payment_id = p_payment_id
    ), '[]'::jsonb)
  ))::json;
end;
$fn$;

comment on function public.get_payment(integer) is
  'ข้อมูลการชำระเงินของผู้เรียก (เจ้าของเท่านั้น) พร้อม order_nos';

-- ----------------------------------------------------------------------------
-- 3–5) ฝั่งร้านค้า: ผู้ขาย = app.current_username() จาก JWT (ไม่รับชื่อจากไคลเอนต์)
-- ----------------------------------------------------------------------------
create or replace function public.get_seller_orders()
returns json
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_username text;
begin
  perform app.require_user();
  v_username := app.current_username();
  return public.get_seller_orders(p_seller_username => v_username);
end;
$fn$;

comment on function public.get_seller_orders() is
  'คำสั่งซื้อของร้านผู้เรียก (ผู้ขาย = username จาก JWT) — แก้ช่องโหว่ anon อ่านข้อมูลผู้ซื้อของร้านอื่น (C.3 ข้อ 1)';

create or replace function public.seller_confirm_order(p_order_id integer)
returns json
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_username text;
begin
  perform app.require_user();
  v_username := app.current_username();
  return public.seller_confirm_order(p_order_id => p_order_id, p_seller_username => v_username);
end;
$fn$;

comment on function public.seller_confirm_order(integer) is
  'ร้านค้ายืนยันคำสั่งซื้อ (ผู้ขาย = username จาก JWT)';

create or replace function public.seller_mark_dropoff(p_order_id integer)
returns json
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_username text;
begin
  perform app.require_user();
  v_username := app.current_username();
  return public.seller_mark_dropoff(p_order_id => p_order_id, p_seller_username => v_username);
end;
$fn$;

comment on function public.seller_mark_dropoff(integer) is
  'ร้านค้านำสินค้ามาส่งที่โรงเรียน (ผู้ขาย = username จาก JWT)';

-- ----------------------------------------------------------------------------
-- 6–7) ฝั่งผู้ซื้อ
-- ----------------------------------------------------------------------------
create or replace function public.buyer_confirm_received(p_order_id integer)
returns json
language plpgsql
security definer
set search_path = ''
as $fn$
begin
  return public.buyer_confirm_received(p_order_id => p_order_id, p_user_id => app.require_user());
end;
$fn$;

comment on function public.buyer_confirm_received(integer) is
  'ผู้ซื้อยืนยันได้รับสินค้า (ผู้ซื้อ = ผู้เรียกจาก JWT)';

create or replace function public.request_return(p_order_id integer, p_reason text)
returns json
language plpgsql
security definer
set search_path = ''
as $fn$
begin
  return public.request_return(
    p_order_id => p_order_id,
    p_user_id => app.require_user(),
    p_reason => p_reason
  );
end;
$fn$;

comment on function public.request_return(integer, text) is
  'ผู้ซื้อขอคืนสินค้า (ผู้ซื้อ = ผู้เรียกจาก JWT)';

-- ----------------------------------------------------------------------------
-- 8–9) บัญชีธนาคาร: เลขบัญชีเป็นข้อมูลการเงิน — เฉพาะเจ้าของเท่านั้น
-- ----------------------------------------------------------------------------
create or replace function public.get_my_bank_account()
returns json
language plpgsql
stable
security definer
set search_path = ''
as $fn$
begin
  return public.get_my_bank_account(p_user_id => app.require_user());
end;
$fn$;

comment on function public.get_my_bank_account() is
  'บัญชีธนาคารของผู้เรียก (เจ้าของเท่านั้น)';

create or replace function public.upsert_my_bank_account(
  p_bank_code text,
  p_account_no text,
  p_account_name text
)
returns json
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_uid integer;
  v_bucket text;
  v_window timestamptz;
  v_used integer;
  v_result json;
begin
  -- Q6: ต้องยืนยัน OTP ภายใน 10 นาที (ใช้ครั้งเดียว) ก่อนเปลี่ยนบัญชีรับเงิน
  -- เรียกใน transaction เดียวกับงานจริง: ถ้างานล้มเหลว grant จะไม่ถูกใช้ไป
  v_uid := app.require_step_up('bank_account');

  -- ซีเรียลไลซ์การเปลี่ยนบัญชีของผู้ใช้คนเดียวกัน กันการนับโควตาซ้อน
  perform 1 from public.users u where u.id = v_uid for update;

  -- โควตา 5 ครั้งต่อวัน: อ่านตัวนับก่อน แล้วเพิ่มเมื่อสำเร็จเท่านั้น
  -- (svc_rate_limit_hit เพิ่มตัวนับก่อนตรวจ จึงไม่ใช้เมื่อจะ raise — ตัวนับจะถูก rollback ไปพร้อมกับ exception)
  v_bucket := 'bank_change:' || v_uid::text;
  v_window := to_timestamp(floor(extract(epoch from now()) / 86400) * 86400);
  select coalesce(max(r.count), 0) into v_used
  from private.rate_limits r
  where r.bucket = v_bucket and r.window_start = v_window;

  if v_used >= 5 then
    raise exception 'เปลี่ยนบัญชีรับเงินได้ไม่เกิน 5 ครั้งต่อวัน กรุณาลองใหม่ในวันถัดไป'
      using errcode = 'P0001', detail = 'RATE_LIMITED';
  end if;

  v_result := public.upsert_my_bank_account(
    p_user_id => v_uid,
    p_bank_code => p_bank_code,
    p_account_no => p_account_no,
    p_account_name => p_account_name
  );

  perform public.svc_rate_limit_hit(v_bucket, 86400, 5);

  return v_result;
end;
$fn$;

comment on function public.upsert_my_bank_account(text, text, text) is
  'ตั้งบัญชีรับเงินของผู้เรียก (ต้อง step-up OTP ภายใน 10 นาที, ไม่เกิน 5 ครั้งต่อวัน, audit ผ่าน trigger)';

-- ----------------------------------------------------------------------------
-- 10) create_ticket (แถว 10) — ผู้เรียกจาก JWT; ลายเซ็นสดของ legacy ยังต้อง VERIFY
--     ใช้ to_jsonb เพื่อไม่ผูกชนิดผลลัพธ์กับ legacy (json หรือ jsonb ก็ได้)
-- ----------------------------------------------------------------------------
create or replace function public.create_ticket(p_type text, p_subject text, p_message text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
begin
  return to_jsonb(public.create_ticket(
    p_user_id => app.require_user(),
    p_type => p_type,
    p_subject => p_subject,
    p_message => p_message
  ));
end;
$fn$;

comment on function public.create_ticket(text, text, text) is
  'เปิดตั๋วของผู้เรียก (ผู้ใช้ = ผู้เรียกจาก JWT)';

-- ----------------------------------------------------------------------------
-- 11) get_my_profile: นิยามอยู่ใน WP-1 (auth_foundation) — ไม่ทำซ้ำที่นี่
-- 12) get_upload_limits: ไม่เปลี่ยน (anon + authenticated)
-- ----------------------------------------------------------------------------

-- ----------------------------------------------------------------------------
-- สิทธิ์: เพิกถอนจาก PUBLIC/anon ก่อน แล้วให้ authenticated เท่านั้น
-- (wrapper ทำงานเป็น definer ซึ่งเรียกฟังก์ชันเดิมได้โดยไม่ต้องมี grant ให้ client)
-- ----------------------------------------------------------------------------
revoke all on function public.create_order(jsonb, text, text, text) from public, anon;
revoke all on function public.get_payment(integer) from public, anon;
revoke all on function public.get_seller_orders() from public, anon;
revoke all on function public.seller_confirm_order(integer) from public, anon;
revoke all on function public.seller_mark_dropoff(integer) from public, anon;
revoke all on function public.buyer_confirm_received(integer) from public, anon;
revoke all on function public.request_return(integer, text) from public, anon;
revoke all on function public.get_my_bank_account() from public, anon;
revoke all on function public.upsert_my_bank_account(text, text, text) from public, anon;
revoke all on function public.create_ticket(text, text, text) from public, anon;

grant execute on function public.create_order(jsonb, text, text, text) to authenticated;
grant execute on function public.get_payment(integer) to authenticated;
grant execute on function public.get_seller_orders() to authenticated;
grant execute on function public.seller_confirm_order(integer) to authenticated;
grant execute on function public.seller_mark_dropoff(integer) to authenticated;
grant execute on function public.buyer_confirm_received(integer) to authenticated;
grant execute on function public.request_return(integer, text) to authenticated;
grant execute on function public.get_my_bank_account() to authenticated;
grant execute on function public.upsert_my_bank_account(text, text, text) to authenticated;
grant execute on function public.create_ticket(text, text, text) to authenticated;

commit;
