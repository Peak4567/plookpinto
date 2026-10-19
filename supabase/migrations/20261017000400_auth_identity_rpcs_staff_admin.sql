-- ============================================================================
-- Migration: auth_identity_rpcs_staff_admin (WP-3, SQL-B2) — expand only
-- เอกสารอ้างอิง: docs/AUTH-MIGRATION-DESIGN.md §C.1 แถว 13–25, §C.3, §K (Q3, Q6, Q8)
--
-- ขอบเขต: wrapper ชื่อเดิมที่ไม่รับ p_user_id / p_admin_user_id / p_staff_user_id /
--         p_actor_user_id ดึงตัวตนจาก JWT ผ่าน app.require_user() แล้วส่งต่อให้ฟังก์ชันเดิม
--         (ตัวเดิมยังอยู่ ไม่แก้ logic)
--
-- สัญญา (wrapper ใหม่ — เรียกผ่าน supabase.rpc / authenticated เท่านั้น):
--   get_pickup_orders()                                          json   require_staff
--   staff_receive_order(p_order_id int)                          json   require_staff
--   staff_reject_order(p_order_id int, p_reason text)            json   require_staff
--   cancel_order(p_order_id int, p_reason text default null)     json   require_staff
--   admin_resolve_return(p_order_id int, p_decision text, p_note text default null) json
--        require_admin; ตั้ง GUC plk.restock_reason='return_restock' ก่อนเรียกฟังก์ชันเดิม
--        (_restock_order ที่แก้ใน WP-2 จะอ่าน GUC นี้ — ledger reason = return_restock, มี order_id)
--   admin_set_auto_close(p_order_id int, p_close_at timestamptz) json   require_admin
--   admin_set_user_level(p_target_user_id int, p_level text)     json   require_admin
--        กันการเปลี่ยนสิทธิ์ตัวเอง (SELF_LEVEL_CHANGE) และกันการลดสิทธิ์แอดมินคนสุดท้าย
--        (LAST_ADMIN) — ล็อกแถว admin ก่อนนับ เพื่อกัน race สองแอดมินลดกันพร้อมกัน
--        การ audit ระดับสิทธิ์ทำโดย trigger audit_users (app.audit_row_change) อยู่แล้ว
--   admin_list_payouts(p_status text default null)               json   require_admin
--   admin_retry_payout(p_payout_id int)                          json   require_admin; audit payout.retry
--   admin_mark_payout_paid(p_payout_id int, p_reference text default null) json
--        require_admin; audit payout.manual_paid (amount, order, kind; ไม่มีเลขบัญชี)
--   admin_reconciliation(p_date date default null)               json   require_admin
--   seller_adjust_stock(p_product_id int, p_delta int, p_reason text, p_note text default null) jsonb
--        require_user; ความเป็นเจ้าของ/แอดมินตรวจโดยฟังก์ชันเดิม
--   get_stock_movements(p_product_id int, p_limit int default 50) jsonb
--        require_user; สิทธิ์เจ้าของ/แอดมินตรวจโดยฟังก์ชันเดิม
--
-- สิทธิ์:
--   wrapper ทุกตัว: REVOKE ALL FROM public, anon, service_role; GRANT EXECUTE TO authenticated เท่านั้น
--   ฟังก์ชันเดิม (ไม่รับ identity จาก JWT) คงสิทธิ์ไว้จนถึง cutover ยกเว้นที่ระบุด้านล่าง:
--     - seller_adjust_stock(integer,integer,integer,text,text) : REVOKE จาก anon (C.3 แถว 24)
--     - get_stock_movements(integer,integer,integer)           : REVOKE จาก anon (C.3 แถว 25)
--   หมายเหตุการเรียก: โค้ด SQL ที่เรียกทั้งสองชื่อด้วย positional argument ต้องใช้ named argument
--   (เช่น get_stock_movements(p_user_id => 5, p_product_id => 12)) เพราะ overload ซ้อนกันในช่วง expand
--
-- ข้อผิดพลาด (D5): ไม่ได้เข้าสู่ระบบ 28000 / ไม่มีสิทธิ์ 42501 (มาจาก app.require_*)
--   ข้อผิดพลาดที่ฟังก์ชันเดิมโยนเอง (เช่น ไม่มีสิทธิ์แก้สต็อกของสินค้า) ยังเป็น P0001 ตามเดิม
--
-- idempotent: create or replace / revoke / grant ซ้ำได้ทุกครั้ง
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1) Staff: จุดรับสินค้า
-- ----------------------------------------------------------------------------
create or replace function public.get_pickup_orders()
returns json
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_uid integer;
begin
  v_uid := app.require_user();
  perform app.require_staff();
  return public.get_pickup_orders(p_staff_user_id => v_uid);
end;
$fn$;
comment on function public.get_pickup_orders() is
  'เจ้าหน้าที่/แอดมิน: รายการรอรับของที่จุดรับสินค้าโรงเรียน (ตัวตนจาก JWT)';

create or replace function public.staff_receive_order(p_order_id integer)
returns json
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_uid integer;
begin
  v_uid := app.require_user();
  perform app.require_staff();
  return public.staff_receive_order(p_order_id => p_order_id, p_staff_user_id => v_uid);
end;
$fn$;
comment on function public.staff_receive_order(integer) is
  'เจ้าหน้าที่รับของที่จุดรับสินค้า (ตัวตนจาก JWT)';

create or replace function public.staff_reject_order(p_order_id integer, p_reason text)
returns json
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_uid integer;
begin
  v_uid := app.require_user();
  perform app.require_staff();
  return public.staff_reject_order(p_order_id => p_order_id, p_staff_user_id => v_uid, p_reason => p_reason);
end;
$fn$;
comment on function public.staff_reject_order(integer, text) is
  'เจ้าหน้าที่ปฏิเสธสินค้า (ตัวตนจาก JWT)';

-- ----------------------------------------------------------------------------
-- 2) Staff/Admin: ยกเลิกคำสั่งซื้อ
-- ----------------------------------------------------------------------------
create or replace function public.cancel_order(p_order_id integer, p_reason text default null)
returns json
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_uid integer;
begin
  v_uid := app.require_user();
  perform app.require_staff();
  return public.cancel_order(p_order_id => p_order_id, p_actor_user_id => v_uid, p_reason => p_reason);
end;
$fn$;
comment on function public.cancel_order(integer, text) is
  'เจ้าหน้าที่/แอดมินยกเลิกคำสั่งซื้อ (ตัวตนจาก JWT)';

-- ----------------------------------------------------------------------------
-- 3) Admin: คำขอคืนสินค้า / วันปิดยอด
-- ----------------------------------------------------------------------------
create or replace function public.admin_resolve_return(
  p_order_id integer, p_decision text, p_note text default null
)
returns json
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_uid integer;
  v_result json;
begin
  v_uid := app.require_user();
  perform app.require_admin();

  -- ให้ _restock_order บันทึก ledger เป็น return_restock (transaction-local)
  perform set_config('plk.restock_reason', 'return_restock', true);
  v_result := public.admin_resolve_return(
    p_order_id => p_order_id, p_admin_user_id => v_uid, p_decision => p_decision, p_note => p_note
  );
  perform set_config('plk.restock_reason', '', true);

  return v_result;
end;
$fn$;
comment on function public.admin_resolve_return(integer, text, text) is
  'แอดมินตัดสินคำขอคืนสินค้า refund/reject (ตัวตนจาก JWT; ledger reason = return_restock)';

create or replace function public.admin_set_auto_close(p_order_id integer, p_close_at timestamptz)
returns json
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_uid integer;
begin
  v_uid := app.require_user();
  perform app.require_admin();
  return public.admin_set_auto_close(p_order_id => p_order_id, p_admin_user_id => v_uid, p_close_at => p_close_at);
end;
$fn$;
comment on function public.admin_set_auto_close(integer, timestamptz) is
  'แอดมินตั้งวันปิดยอดอัตโนมัติ (ตัวตนจาก JWT)';

-- ----------------------------------------------------------------------------
-- 4) Admin: สิทธิ์ผู้ใช้ (self-demotion guard + last-admin protection)
-- ----------------------------------------------------------------------------
create or replace function public.admin_set_user_level(p_target_user_id integer, p_level text)
returns json
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_uid integer;
  v_target_level text;
  v_other_admins integer;
begin
  v_uid := app.require_user();
  perform app.require_admin();

  if p_target_user_id is not distinct from v_uid then
    raise exception using errcode = '42501',
      message = 'ไม่สามารถเปลี่ยนสิทธิ์ของบัญชีตนเองได้',
      detail = 'SELF_LEVEL_CHANGE';
  end if;

  -- ล็อกแถวแอดมินทั้งหมด (เรียงตาม id) ก่อนนับ เพื่อกันแอดมินสองคนลดกันพร้อมกันจนไม่เหลือแอดมิน
  perform 1 from public.users where level = 'admin' order by id for update;

  select u.level::text into v_target_level from public.users u where u.id = p_target_user_id;

  if v_target_level = 'admin' and p_level is distinct from 'admin' then
    select count(*) into v_other_admins
    from public.users u
    where u.level = 'admin' and u.status = 'active' and u.id <> p_target_user_id;

    if v_other_admins = 0 then
      raise exception using errcode = '42501',
        message = 'ต้องมีผู้ดูแลระบบที่ใช้งานอยู่อย่างน้อยหนึ่งคนเสมอ ไม่สามารถลดสิทธิ์คนสุดท้ายได้',
        detail = 'LAST_ADMIN';
    end if;
  end if;

  return public.admin_set_user_level(
    p_admin_user_id => v_uid, p_target_user_id => p_target_user_id, p_level => p_level
  );
end;
$fn$;
comment on function public.admin_set_user_level(integer, text) is
  'แอดมินเปลี่ยนสิทธิ์ผู้ใช้ (ตัวตนจาก JWT; ห้ามเปลี่ยนของตนเอง; ห้ามลดแอดมินคนสุดท้าย)';

-- ----------------------------------------------------------------------------
-- 5) Admin: จ่ายเงิน / คืนเงิน / กระทบยอด
-- ----------------------------------------------------------------------------
create or replace function public.admin_list_payouts(p_status text default null)
returns json
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_uid integer;
begin
  v_uid := app.require_user();
  perform app.require_admin();
  return public.admin_list_payouts(p_admin_user_id => v_uid, p_status => p_status);
end;
$fn$;
comment on function public.admin_list_payouts(text) is
  'แอดมิน: รายการจ่ายเงิน/คืนเงิน (ตัวตนจาก JWT; เลขบัญชีถูกปิดบังตามเดิม)';

create or replace function public.admin_retry_payout(p_payout_id integer)
returns json
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_uid integer;
  v_result json;
  v_po public.payouts%ROWTYPE;
begin
  v_uid := app.require_user();
  perform app.require_admin();

  v_result := public.admin_retry_payout(p_payout_id => p_payout_id, p_admin_user_id => v_uid);

  SELECT * INTO v_po FROM public.payouts WHERE id = p_payout_id;
  perform app.write_audit(
    v_uid, 'admin', 'payout.retry', 'payouts', p_payout_id::text,
    jsonb_build_object('kind', v_po.kind, 'order_id', v_po.order_id, 'amount', v_po.amount, 'status', v_po.status),
    null
  );

  return v_result;
end;
$fn$;
comment on function public.admin_retry_payout(integer) is
  'แอดมินลองโอนรายการที่ล้มเหลวใหม่ (ตัวตนจาก JWT; audit payout.retry)';

create or replace function public.admin_mark_payout_paid(p_payout_id integer, p_reference text default null)
returns json
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_uid integer;
  v_result json;
  v_po public.payouts%ROWTYPE;
begin
  v_uid := app.require_user();
  perform app.require_admin();

  v_result := public.admin_mark_payout_paid(
    p_payout_id => p_payout_id, p_admin_user_id => v_uid, p_reference => p_reference
  );

  SELECT * INTO v_po FROM public.payouts WHERE id = p_payout_id;
  perform app.write_audit(
    v_uid, 'admin', 'payout.manual_paid', 'payouts', p_payout_id::text,
    jsonb_build_object('kind', v_po.kind, 'order_id', v_po.order_id, 'amount', v_po.amount,
                       'reference', NULLIF(btrim(p_reference), '')),
    null
  );

  return v_result;
end;
$fn$;
comment on function public.admin_mark_payout_paid(integer, text) is
  'แอดมินทำเครื่องหมายว่าโอนเองแล้ว (ตัวตนจาก JWT; audit payout.manual_paid)';

create or replace function public.admin_reconciliation(p_date date default null)
returns json
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_uid integer;
begin
  v_uid := app.require_user();
  perform app.require_admin();
  return public.admin_reconciliation(p_admin_user_id => v_uid, p_date => p_date);
end;
$fn$;
comment on function public.admin_reconciliation(date) is
  'แอดมิน: กระทบยอดรายวัน (ตัวตนจาก JWT)';

-- ----------------------------------------------------------------------------
-- 6) Seller: สต็อก (ledger)
-- ----------------------------------------------------------------------------
create or replace function public.seller_adjust_stock(
  p_product_id integer, p_delta integer, p_reason text, p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_uid integer;
begin
  v_uid := app.require_user();
  return public.seller_adjust_stock(
    p_user_id => v_uid, p_product_id => p_product_id, p_delta => p_delta,
    p_reason => p_reason, p_note => p_note
  );
end;
$fn$;
comment on function public.seller_adjust_stock(integer, integer, text, text) is
  'ปรับสต็อกสินค้า (ตัวตนจาก JWT; เจ้าของสินค้าหรือแอดมินเท่านั้น ตรวจโดยฟังก์ชันเดิม)';

create or replace function public.get_stock_movements(
  p_product_id integer, p_limit integer default 50
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_uid integer;
begin
  v_uid := app.require_user();
  return public.get_stock_movements(p_user_id => v_uid, p_product_id => p_product_id, p_limit => p_limit);
end;
$fn$;
comment on function public.get_stock_movements(integer, integer) is
  'ประวัติสต็อกสินค้า (ตัวตนจาก JWT; เจ้าของสินค้าหรือแอดมินเท่านั้น ตรวจโดยฟังก์ชันเดิม)';

-- ----------------------------------------------------------------------------
-- 7) สิทธิ์การเรียกใช้
-- ----------------------------------------------------------------------------
-- wrapper ใหม่: authenticated เท่านั้น
revoke all on function public.get_pickup_orders() from public, anon, service_role;
revoke all on function public.staff_receive_order(integer) from public, anon, service_role;
revoke all on function public.staff_reject_order(integer, text) from public, anon, service_role;
revoke all on function public.cancel_order(integer, text) from public, anon, service_role;
revoke all on function public.admin_resolve_return(integer, text, text) from public, anon, service_role;
revoke all on function public.admin_set_auto_close(integer, timestamptz) from public, anon, service_role;
revoke all on function public.admin_set_user_level(integer, text) from public, anon, service_role;
revoke all on function public.admin_list_payouts(text) from public, anon, service_role;
revoke all on function public.admin_retry_payout(integer) from public, anon, service_role;
revoke all on function public.admin_mark_payout_paid(integer, text) from public, anon, service_role;
revoke all on function public.admin_reconciliation(date) from public, anon, service_role;
revoke all on function public.seller_adjust_stock(integer, integer, text, text) from public, anon, service_role;
revoke all on function public.get_stock_movements(integer, integer) from public, anon, service_role;

grant execute on function public.get_pickup_orders() to authenticated;
grant execute on function public.staff_receive_order(integer) to authenticated;
grant execute on function public.staff_reject_order(integer, text) to authenticated;
grant execute on function public.cancel_order(integer, text) to authenticated;
grant execute on function public.admin_resolve_return(integer, text, text) to authenticated;
grant execute on function public.admin_set_auto_close(integer, timestamptz) to authenticated;
grant execute on function public.admin_set_user_level(integer, text) to authenticated;
grant execute on function public.admin_list_payouts(text) to authenticated;
grant execute on function public.admin_retry_payout(integer) to authenticated;
grant execute on function public.admin_mark_payout_paid(integer, text) to authenticated;
grant execute on function public.admin_reconciliation(date) to authenticated;
grant execute on function public.seller_adjust_stock(integer, integer, text, text) to authenticated;
grant execute on function public.get_stock_movements(integer, integer) to authenticated;

-- C.3 แถว 24/25: ฟังก์ชันเดิมที่รับ p_user_id เคยให้ anon เรียกได้ -> เพิกถอนจาก anon ทันที
-- (authenticated คงไว้จนถึง cutover; ไม่มี caller ฝั่งแอปที่ใช้ overload เดิม)
revoke all on function public.seller_adjust_stock(integer, integer, integer, text, text) from anon;
revoke all on function public.get_stock_movements(integer, integer, integer) from anon;

commit;
