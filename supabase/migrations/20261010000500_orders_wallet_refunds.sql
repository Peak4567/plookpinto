-- ============================================================================
-- Migration: orders_wallet_refunds (BE-2, package #5)
-- Phase: E (expand — must be safe while the old app is live)
-- วันที่: 2026-10-10
--
-- เนื้อหา (ตาม supabase/DESIGN-V2.md ส่วน C.5, D, E.4, G.1 แถว #5)
-- -----------------------------------------------------------------------
--   - public.orders: คอลัมน์ใหม่, ขยาย CHECK status, order_no_seq
--   - trigger app.orders_guard_transition (state machine)
--   - public.wallet_transactions: คอลัมน์ใหม่ + app.wallet_apply
--   - public.refund_requests (ใหม่) + FK จาก stock_movements
--   - RPCs E.4: create_order_v2, cancel_my_order, confirm_order_received,
--     admin_cancel_order, admin_complete_order, get_order_detail,
--     seller_list_orders, seller_dashboard_counts, request_refund,
--     cancel_refund_request, admin_list_refunds, admin_decide_refund,
--     seller_sales_summary, admin_sales_summary, admin_adjust_wallet,
--     svc_expire_stale_orders, svc_mark_order_paid
--   - RLS เฉพาะตารางใหม่ของแพ็กเกจนี้ (refund_requests)
--
-- ความรับผิดชอบ: BE-2 เท่านั้น แก้ไฟล์นี้ได้ ต้องรันหลัง migration #4
-- (catalog_stock) เพราะใช้ stock_movements / products.shop_id ที่สร้างไว้
-- แล้ว อ้างอิงฟังก์ชันของ BE-1 (app.current_user_id, app.is_admin,
-- app.current_shop_id, app.can_view_order, app.write_audit,
-- app.touch_updated_at, system_settings.payment_timeout_minutes/
-- payment_grace_minutes/refund_window_days) แบบ "contract only"
--
-- ตารางของแพ็กเกจอื่นที่อาจยังไม่ถูกสร้าง ณ ตอนรันไฟล์นี้ (payments จาก
-- BE-3 #6, shipments จาก BE-4 #7) ถูกอ้างอิงแบบ "ป้องกันไว้ก่อน" ด้วย
-- to_regclass(...) is not null เสมอ เพื่อไม่ทำให้ฟังก์ชันพังถ้าทดสอบ
-- รันเฉพาะ #4+#5 แบบลำพัง — ในการใช้งานจริงทุก migration รันครบตามลำดับ
--
-- Idempotent: ปลอดภัยที่จะรันซ้ำได้หลายครั้ง
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. public.orders — คอลัมน์ใหม่ + ขยาย CHECK status
-- ----------------------------------------------------------------------------
alter table public.orders
  add column if not exists payment_method text not null default 'wallet',
  add column if not exists payment_due_at timestamptz null,
  add column if not exists paid_at timestamptz null,
  add column if not exists shipped_at timestamptz null,
  add column if not exists completed_at timestamptz null,
  add column if not exists cancelled_at timestamptz null,
  add column if not exists cancel_reason text null,
  add column if not exists refunded_amount numeric(12,2) not null default 0,
  add column if not exists client_request_id uuid null,
  add column if not exists updated_at timestamptz not null default now();

comment on column public.orders.payment_method is 'ช่องทางชำระเงิน: wallet (กระเป๋าเงิน) หรือ promptpay (คิวอาร์)';
comment on column public.orders.payment_due_at is 'เวลาครบกำหนดชำระเงิน (เฉพาะ promptpay)';
comment on column public.orders.refunded_amount is 'ยอดเงินที่คืนไปแล้วสะสม (ต้องไม่เกิน total_amount)';
comment on column public.orders.client_request_id is 'uuid จากแอปเพื่อป้องกันการสั่งซื้อซ้ำ (idempotency) ต่อผู้ใช้';
comment on column public.orders.updated_at is 'เวลาที่แก้ไขล่าสุด อัปเดตอัตโนมัติด้วย trigger';

-- VERIFY (DESIGN-V2.md C.5): legacy create_order ตัดเงินจาก wallet เสมอ
-- จึงตั้งค่า default ของ payment_method = 'wallet' ให้ตรงกับแถวเดิมทั้งหมด
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'orders_payment_method_chk') then
    alter table public.orders
      add constraint orders_payment_method_chk
      check (payment_method in ('wallet', 'promptpay'));
  end if;
end $$;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'orders_refunded_amount_chk') then
    alter table public.orders
      add constraint orders_refunded_amount_chk
      check (refunded_amount >= 0 and refunded_amount <= total_amount) not valid;
  end if;
end $$;

do $$
declare v_bad int;
begin
  select count(*) into v_bad from public.orders where not (refunded_amount >= 0 and refunded_amount <= total_amount);
  if v_bad = 0 then
    alter table public.orders validate constraint orders_refunded_amount_chk;
  else
    raise notice 'orders_refunded_amount_chk: % rows violate the constraint, left NOT VALID for manual review', v_bad;
  end if;
end $$;

-- ขยาย CHECK ของ status: ลบ CHECK เดิมที่อ้างอิงคอลัมน์ status (ไม่ว่าชื่อใด) แล้วเพิ่มใหม่
do $$
declare
  v_col_num smallint;
  v_con record;
begin
  select attnum into v_col_num from pg_attribute
  where attrelid = 'public.orders'::regclass and attname = 'status';

  for v_con in
    select conname from pg_constraint
    where conrelid = 'public.orders'::regclass and contype = 'c' and v_col_num = any(conkey)
  loop
    execute format('alter table public.orders drop constraint %I', v_con.conname);
  end loop;
end $$;

alter table public.orders
  add constraint orders_status_chk
  check (status in ('awaiting_payment', 'paid', 'shipped', 'completed', 'cancelled', 'refunded'));

comment on constraint orders_status_chk on public.orders is 'สถานะออเดอร์ (ขยายจากเดิมให้ครอบคลุม awaiting_payment/refunded)';

-- unique (user_id, client_request_id) สำหรับ idempotency (NULL ไม่ชน NULL ตามปกติของ unique index)
create unique index if not exists orders_user_client_request_id_key
  on public.orders (user_id, client_request_id)
  where client_request_id is not null;

create index if not exists orders_user_created_idx on public.orders (user_id, created_at desc);
create index if not exists orders_status_created_idx on public.orders (status, created_at desc);
create index if not exists orders_payment_due_idx on public.orders (payment_due_at) where status = 'awaiting_payment';

drop trigger if exists orders_touch_updated_at on public.orders;
create trigger orders_touch_updated_at
  before update on public.orders
  for each row execute function app.touch_updated_at();

-- order_no sequence (เริ่มต่อจาก suffix ตัวเลขสูงสุดของ order_no เดิม)
do $$
declare v_start bigint;
begin
  if not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
                  where c.relkind = 'S' and c.relname = 'order_no_seq' and n.nspname = 'public') then
    select coalesce(max((regexp_match(order_no, '(\d+)$'))[1]::bigint), 0) + 1
      into v_start
      from public.orders
      where order_no is not null and order_no ~ '\d+$';
    if v_start is null then
      v_start := 1;
    end if;
    execute format('create sequence public.order_no_seq start with %s', v_start);
  end if;
end $$;

comment on sequence public.order_no_seq is 'ลำดับเลขที่ออเดอร์ ใช้ประกอบรูปแบบ ORD<YYMMDD>-<เลข 6 หลัก>';

-- VERIFY (DESIGN-V2.md C.5): สมมติว่า order_no เดิมไม่ซ้ำกันอยู่แล้ว
-- (ใช้เป็น primary display key ของแอปเดิม) ถ้าพบค่าซ้ำ unique index นี้
-- จะสร้างไม่สำเร็จและต้องแก้ข้อมูลก่อน (รายงานเป็น VERIFY ไม่ใช่ auto-fix)
do $$
begin
  if not exists (
    select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where c.relkind = 'i' and c.relname = 'orders_order_no_key' and n.nspname = 'public'
  ) then
    begin
      create unique index orders_order_no_key on public.orders (order_no);
    exception when unique_violation or others then
      raise notice 'orders_order_no_key: ไม่สามารถสร้าง unique index ได้ (อาจมี order_no ซ้ำ) ต้องตรวจสอบด้วยมือ';
    end;
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 2. app.orders_guard_transition — state machine guard
-- ----------------------------------------------------------------------------
create or replace function app.orders_guard_transition()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_allowed boolean;
begin
  if new.status is distinct from old.status then
    v_allowed := (old.status, new.status) in (
      ('awaiting_payment', 'paid'),
      ('awaiting_payment', 'cancelled'),
      ('paid', 'shipped'),
      ('paid', 'cancelled'),
      ('paid', 'refunded'),
      ('shipped', 'completed'),
      ('shipped', 'refunded'),
      ('completed', 'refunded')
    );
    if not v_allowed then
      raise exception using errcode = 'P0001', message = 'INVALID_STATE',
        detail = format('ไม่สามารถเปลี่ยนสถานะออเดอร์จาก %s เป็น %s ได้', old.status, new.status);
    end if;
  end if;
  return new;
end;
$$;

comment on function app.orders_guard_transition() is 'บังคับ state machine ของสถานะออเดอร์ (ป้องกันการเปลี่ยนสถานะที่ไม่ถูกต้องจากทุกเส้นทางเขียน รวม SQL ตรง)';

drop trigger if exists orders_guard_transition on public.orders;
create trigger orders_guard_transition
  before update of status on public.orders
  for each row execute function app.orders_guard_transition();

-- ----------------------------------------------------------------------------
-- 3. public.wallet_transactions — คอลัมน์ใหม่ + app.wallet_apply
-- ----------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema='public' and table_name='wallet_transactions') then
    execute 'alter table public.wallet_transactions add column if not exists balance_after numeric(12,2)';
    execute 'alter table public.wallet_transactions add column if not exists ref_type text';
    execute 'alter table public.wallet_transactions add column if not exists ref_id text';
    execute 'alter table public.wallet_transactions add column if not exists actor_user_id integer references public.users(id)';

    if not exists (select 1 from pg_constraint where conname = 'wallet_transactions_ref_type_chk') then
      execute $c$alter table public.wallet_transactions add constraint wallet_transactions_ref_type_chk
        check (ref_type is null or ref_type in ('order','refund','topup','admin','legacy'))$c$;
    end if;

    execute 'create index if not exists wallet_transactions_user_created_idx on public.wallet_transactions (user_id, created_at desc)';
  end if;
end $$;

comment on column public.wallet_transactions.balance_after is 'ยอดเงินในกระเป๋าหลังรายการนี้ (snapshot)';
comment on column public.wallet_transactions.ref_type is 'ประเภทอ้างอิงของรายการ (order/refund/topup/admin/legacy)';
comment on column public.wallet_transactions.ref_id is 'id ของรายการอ้างอิง (order_id/refund_id/payment_id แปลงเป็น text)';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'users_wallet_balance_nonneg_chk') then
    alter table public.users
      add constraint users_wallet_balance_nonneg_chk
      check (wallet_balance >= 0) not valid;
  end if;
end $$;

do $$
declare v_bad int;
begin
  select count(*) into v_bad from public.users where not (wallet_balance >= 0);
  if v_bad = 0 then
    alter table public.users validate constraint users_wallet_balance_nonneg_chk;
  else
    raise notice 'users_wallet_balance_nonneg_chk: % rows violate the constraint, left NOT VALID for manual review', v_bad;
  end if;
end $$;

-- app.wallet_apply(...) — จุดเขียนกระเป๋าเงินจุดเดียว (ใช้ row lock ป้องกัน race)
create or replace function app.wallet_apply(
  p_user_id int,
  p_amount numeric,
  p_type text,
  p_reason text,
  p_ref_type text default null,
  p_ref_id text default null,
  p_actor int default null
)
returns numeric
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_balance numeric(12,2);
  v_new_balance numeric(12,2);
begin
  if p_amount is null or p_amount <= 0 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'จำนวนเงินต้องมากกว่า 0';
  end if;
  if p_type not in ('credit', 'debit') then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'ประเภทรายการต้องเป็น credit หรือ debit';
  end if;

  select wallet_balance into v_balance from public.users where id = p_user_id for update;
  if v_balance is null then
    raise exception using errcode = 'P0001', message = 'NOT_FOUND', detail = 'ไม่พบผู้ใช้';
  end if;

  if p_type = 'debit' then
    if v_balance < p_amount then
      raise exception using errcode = 'P0001', message = 'INSUFFICIENT_BALANCE', detail = 'ยอดเงินในกระเป๋าไม่เพียงพอ';
    end if;
    v_new_balance := v_balance - p_amount;
  else
    v_new_balance := v_balance + p_amount;
  end if;

  update public.users set wallet_balance = v_new_balance where id = p_user_id;

  insert into public.wallet_transactions (user_id, amount, type, reason, balance_after, ref_type, ref_id, actor_user_id, created_at)
  values (p_user_id, p_amount, p_type, p_reason, v_new_balance, p_ref_type, p_ref_id, p_actor, now());

  return v_new_balance;
end;
$$;

comment on function app.wallet_apply(int, numeric, text, text, text, text, int) is 'จุดเดียวในการเขียนกระเป๋าเงิน: ล็อกแถวผู้ใช้ ตรวจยอดคงเหลือ แล้วบันทึกรายการ';

-- VERIFY (DESIGN-V2.md C.5): สมมติ wallet_transactions มีคอลัมน์ amount/type/
-- reason/user_id/created_at อยู่แล้วจากแอปเดิม (ใช้โดย legacy create_order
-- และหน้า wallet ของผู้ใช้) — ไฟล์นี้เพิ่มคอลัมน์ใหม่เท่านั้น ไม่แก้ของเดิม

-- ----------------------------------------------------------------------------
-- 4. admin_adjust_wallet RPC
-- ----------------------------------------------------------------------------
create or replace function public.admin_adjust_wallet(p_user_id int, p_amount numeric, p_direction text, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin_id integer;
  v_new_balance numeric(12,2);
begin
  v_admin_id := app.current_user_id();
  if v_admin_id is null or not (select app.is_admin()) then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'ไม่มีสิทธิ์เข้าถึง';
  end if;

  if p_amount is null or p_amount < 0.01 or p_amount > 100000 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'จำนวนเงินต้องอยู่ระหว่าง 0.01 ถึง 100,000 บาท';
  end if;
  if p_reason is null or length(trim(p_reason)) < 3 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'กรุณาระบุเหตุผลอย่างน้อย 3 ตัวอักษร';
  end if;
  if p_direction not in ('credit', 'debit') then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'ทิศทางต้องเป็น credit หรือ debit';
  end if;

  v_new_balance := app.wallet_apply(p_user_id, p_amount, p_direction, p_reason, 'admin', null, v_admin_id);

  perform app.write_audit(v_admin_id, 'admin', 'wallet.admin_adjusted', 'user', p_user_id::text,
    jsonb_build_object('amount', p_amount, 'direction', p_direction, 'reason', p_reason));

  return jsonb_build_object('balance', v_new_balance);
end;
$$;

comment on function public.admin_adjust_wallet(int, numeric, text, text) is 'แอดมินปรับยอดกระเป๋าเงินของผู้ใช้ (เติม/หัก) พร้อมเหตุผล';
revoke all on function public.admin_adjust_wallet(int, numeric, text, text) from public, anon, authenticated;
grant execute on function public.admin_adjust_wallet(int, numeric, text, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 5. public.refund_requests — คำขอคืนเงิน
-- ----------------------------------------------------------------------------
create table if not exists public.refund_requests (
  id uuid primary key default gen_random_uuid(),
  order_id integer not null references public.orders(id),
  user_id integer not null references public.users(id),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  reason text not null check (char_length(reason) between 5 and 1000),
  requested_amount numeric(12,2) not null check (requested_amount > 0),
  approved_amount numeric(12,2) null,
  refund_method text null check (refund_method in ('wallet', 'manual_transfer')),
  manual_transfer_ref text null,
  manual_transfer_note text null,
  evidence_paths text[] not null default '{}',
  restock_items jsonb not null default '[]',
  requested_by integer null references public.users(id),
  decided_by integer null references public.users(id),
  decided_at timestamptz null,
  admin_note text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.refund_requests is 'คำขอคืนเงินของผู้ซื้อ (ผู้ซื้อขอ -> แอดมินอนุมัติ/ปฏิเสธ -> คืนเงินเข้ากระเป๋า + คืนสต็อก + บันทึก ledger)';
comment on column public.refund_requests.restock_items is 'รายการสินค้าที่จะคืนสต็อก [{order_item_id, qty}] ตามที่อนุมัติจริง';
comment on column public.refund_requests.evidence_paths is 'พาธหลักฐานใน storage bucket private-docs (<auth.uid()>/refunds/...)';

create unique index if not exists refund_requests_one_pending_per_order
  on public.refund_requests (order_id) where status = 'pending';
create index if not exists refund_requests_status_created_idx on public.refund_requests (status, created_at);
create index if not exists refund_requests_user_created_idx on public.refund_requests (user_id, created_at desc);

drop trigger if exists refund_requests_touch_updated_at on public.refund_requests;
create trigger refund_requests_touch_updated_at
  before update on public.refund_requests
  for each row execute function app.touch_updated_at();

-- เติม FK ของ stock_movements.refund_request_id (คอลัมน์สร้างไว้แล้วใน migration #4)
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'stock_movements_refund_request_id_fkey') then
    alter table public.stock_movements
      add constraint stock_movements_refund_request_id_fkey
      foreign key (refund_request_id) references public.refund_requests(id);
  end if;
end $$;

-- RLS: refund_requests (เฉพาะตารางใหม่ของแพ็กเกจนี้)
alter table public.refund_requests enable row level security;

drop policy if exists refund_requests_select_own on public.refund_requests;
create policy refund_requests_select_own on public.refund_requests
  for select
  using (user_id = (select app.current_user_id()));

drop policy if exists refund_requests_select_seller on public.refund_requests;
create policy refund_requests_select_seller on public.refund_requests
  for select
  using (
    (select app.my_shop_id_any()) is not null
    and exists (
      select 1 from public.order_items oi
      where oi.order_id = refund_requests.order_id
        and oi.shop_id = (select app.my_shop_id_any())
    )
  );

drop policy if exists refund_requests_select_admin on public.refund_requests;
create policy refund_requests_select_admin on public.refund_requests
  for select
  using ((select app.is_admin()));

revoke all on public.refund_requests from anon, authenticated;
grant select on public.refund_requests to authenticated;
-- เขียนได้เฉพาะผ่าน RPC (request_refund / cancel_refund_request / admin_decide_refund)
-- ซึ่งเป็น SECURITY DEFINER และข้าม RLS ได้ (ไม่ใช้ force row level security)

-- ============================================================================
-- 6. RPCs (E.4) — orders / wallet / refunds / sales
-- ============================================================================

-- ---- internal helper: apply an approved refund in one transaction ---------
create or replace function app.apply_refund(
  p_order_id integer,
  p_refund_request_id uuid,
  p_amount numeric,
  p_method text,
  p_restock jsonb,
  p_actor int
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order record;
  v_item jsonb;
  v_oi record;
  v_qty integer;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if v_order.id is null then
    raise exception using errcode = 'P0001', message = 'NOT_FOUND', detail = 'ไม่พบออเดอร์';
  end if;

  if p_amount is null or p_amount <= 0 or (v_order.refunded_amount + p_amount) > v_order.total_amount then
    raise exception using errcode = 'P0001', message = 'AMOUNT_INVALID', detail = 'จำนวนเงินคืนไม่ถูกต้อง เกินยอดที่สามารถคืนได้';
  end if;

  for v_item in select * from jsonb_array_elements(coalesce(p_restock, '[]'::jsonb))
  loop
    v_qty := (v_item->>'qty')::integer;
    if v_qty is null or v_qty <= 0 then
      continue;
    end if;

    select * into v_oi from public.order_items where id = (v_item->>'order_item_id')::integer and order_id = p_order_id for update;
    if v_oi.id is null then
      raise exception using errcode = 'P0001', message = 'RESTOCK_INVALID', detail = 'ไม่พบรายการสินค้าในออเดอร์นี้';
    end if;
    if v_qty > (v_oi.qty - v_oi.refunded_qty) then
      raise exception using errcode = 'P0001', message = 'RESTOCK_INVALID', detail = 'จำนวนคืนสต็อกเกินกว่าจำนวนที่เหลือในรายการนี้';
    end if;

    update public.order_items set refunded_qty = refunded_qty + v_qty where id = v_oi.id;

    perform set_config('plk.stock_reason', 'refund_restock', true);
    perform set_config('plk.stock_order_id', p_order_id::text, true);
    perform set_config('plk.stock_order_item_id', v_oi.id::text, true);
    perform set_config('plk.stock_refund_id', p_refund_request_id::text, true);

    update public.products set stock = stock + v_qty, sold = greatest(sold - v_qty, 0) where id = v_oi.product_id;

    perform set_config('plk.stock_reason', '', true);
    perform set_config('plk.stock_order_id', '', true);
    perform set_config('plk.stock_order_item_id', '', true);
    perform set_config('plk.stock_refund_id', '', true);
  end loop;

  if p_method = 'wallet' then
    perform app.wallet_apply(v_order.user_id, p_amount, 'credit', 'คืนเงินค่าสินค้า', 'refund', p_refund_request_id::text, p_actor);
  end if;

  update public.orders
  set refunded_amount = refunded_amount + p_amount,
      status = case when (refunded_amount + p_amount) >= total_amount then 'refunded' else status end
  where id = p_order_id;
end;
$$;

comment on function app.apply_refund(integer, uuid, numeric, text, jsonb, int) is 'ใช้ภายใน: คืนสต็อก (ตาม ledger) + คืนเงินเข้ากระเป๋า (ถ้า method=wallet) + อัปเดตยอดคืนเงินของออเดอร์ ในธุรกรรมเดียว';

-- ---- create_order_v2 --------------------------------------------------------
create or replace function public.create_order_v2(
  p_items jsonb,
  p_promo_code text default null,
  p_payment_method text default 'wallet',
  p_client_request_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid integer;
  v_user record;
  v_existing_order record;
  v_item jsonb;
  v_ids integer[];
  v_count integer;
  v_product record;
  v_price numeric(12,2);
  v_subtotal numeric(12,2) := 0;
  v_discount numeric(12,2) := 0;
  v_total numeric(12,2);
  v_promo record;
  v_shipping_address text;
  v_order_id integer;
  v_order_no text;
  v_status text;
  v_payment_due_at timestamptz;
  v_timeout_minutes integer;
  v_my_shop_id integer;
  v_oi_id integer;
  v_unavailable_names text;
begin
  v_uid := app.current_user_id();
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'NOT_AUTHENTICATED', detail = 'กรุณาเข้าสู่ระบบ';
  end if;

  if p_payment_method not in ('wallet', 'promptpay') then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'ช่องทางชำระเงินไม่ถูกต้อง';
  end if;

  -- idempotency: ถ้าเคยสร้างด้วย client_request_id นี้แล้ว คืนออเดอร์เดิม
  if p_client_request_id is not null then
    select * into v_existing_order from public.orders
    where user_id = v_uid and client_request_id = p_client_request_id;
    if v_existing_order.id is not null then
      return jsonb_build_object('order', jsonb_build_object(
        'id', v_existing_order.id, 'order_no', v_existing_order.order_no, 'status', v_existing_order.status,
        'subtotal', v_existing_order.subtotal, 'discount_amount', v_existing_order.discount_amount,
        'total_amount', v_existing_order.total_amount, 'payment_method', v_existing_order.payment_method,
        'payment_due_at', v_existing_order.payment_due_at
      ));
    end if;
  end if;

  if exists (select 1 from public.system_settings where id = 1 and coalesce(is_maintenance_mode, false) and not (select app.is_admin())) then
    raise exception using errcode = 'P0001', message = 'MAINTENANCE_MODE', detail = 'ระบบอยู่ระหว่างปรับปรุง กรุณาลองใหม่อีกครั้ง';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception using errcode = 'P0001', message = 'CART_EMPTY', detail = 'ตะกร้าสินค้าว่าง';
  end if;
  if jsonb_array_length(p_items) > 50 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'สั่งซื้อได้ไม่เกิน 50 รายการต่อออเดอร์';
  end if;

  select array_agg((i->>'product_id')::integer) into v_ids from jsonb_array_elements(p_items) i;
  select count(distinct x) into v_count from unnest(v_ids) x;
  if v_count <> array_length(v_ids, 1) then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'มีสินค้าซ้ำกันในรายการสั่งซื้อ';
  end if;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    if (v_item->>'qty')::integer is null or (v_item->>'qty')::integer < 1 or (v_item->>'qty')::integer > 999 then
      raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'จำนวนสินค้าต้องอยู่ระหว่าง 1 ถึง 999';
    end if;
  end loop;

  -- ที่อยู่จัดส่ง (รูปแบบเดียวกับ buildShippingAddress ของแอปเดิม)
  select * into v_user from public.users where id = v_uid;
  if v_user.house_number is null or v_user.sub_district is null or v_user.district is null or v_user.province is null then
    raise exception using errcode = 'P0001', message = 'ADDRESS_REQUIRED', detail = 'กรุณาเพิ่มที่อยู่จัดส่งก่อนทำการสั่งซื้อ';
  end if;
  v_shipping_address := concat_ws(' ',
    'บ้านเลขที่ ' || v_user.house_number,
    case when v_user.village is not null then 'หมู่บ้าน ' || v_user.village end,
    case when v_user.soi is not null then 'ซอย ' || v_user.soi end,
    case when v_user.road is not null then 'ถนน ' || v_user.road end,
    'ตำบล' || v_user.sub_district,
    'อำเภอ' || v_user.district,
    'จังหวัด' || v_user.province,
    v_user.postal_code
  );

  v_my_shop_id := app.current_shop_id();

  -- ล็อกสินค้าทุกแถวตามลำดับ id เพื่อกัน deadlock
  for v_product in
    select * from public.products where id = any(v_ids) order by id for update
  loop
    if v_product.status <> 'อนุมัติ' or v_product.stock < 0 then
      v_unavailable_names := coalesce(v_unavailable_names || ', ', '') || v_product.name;
    end if;
  end loop;

  if v_unavailable_names is not null then
    raise exception using errcode = 'P0001', message = 'PRODUCT_UNAVAILABLE', detail = ('สินค้าต่อไปนี้ไม่พร้อมขาย: ' || v_unavailable_names);
  end if;

  if (select count(*) from public.products where id = any(v_ids)) <> array_length(v_ids, 1) then
    raise exception using errcode = 'P0001', message = 'PRODUCT_UNAVAILABLE', detail = 'พบสินค้าที่ไม่มีอยู่ในระบบ';
  end if;

  if v_my_shop_id is not null and exists (select 1 from public.products where id = any(v_ids) and shop_id = v_my_shop_id) then
    raise exception using errcode = 'P0001', message = 'CANNOT_BUY_OWN_PRODUCT', detail = 'ไม่สามารถสั่งซื้อสินค้าของร้านตัวเองได้';
  end if;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    select * into v_product from public.products where id = (v_item->>'product_id')::integer;
    if v_product.stock < (v_item->>'qty')::integer then
      raise exception using errcode = 'P0001', message = 'OUT_OF_STOCK', detail = format('สินค้า "%s" มีสต็อกไม่พอ', v_product.name);
    end if;
  end loop;

  -- คำนวณราคา (ใช้ sale_price ถ้ามี)
  for v_item in select * from jsonb_array_elements(p_items)
  loop
    select * into v_product from public.products where id = (v_item->>'product_id')::integer;
    v_price := coalesce(v_product.sale_price, v_product.price);
    v_subtotal := v_subtotal + (v_price * (v_item->>'qty')::integer);
  end loop;

  if p_promo_code is not null and length(trim(p_promo_code)) > 0 then
    select * into v_promo from public.promo_codes
    where upper(code) = upper(trim(p_promo_code)) and is_active
      and (expires_at is null or expires_at > now());
    if v_promo.code is null then
      raise exception using errcode = 'P0001', message = 'PROMO_INVALID', detail = 'โค้ดส่วนลดไม่ถูกต้องหรือหมดอายุแล้ว';
    end if;
    if v_subtotal < v_promo.min_order_amount then
      raise exception using errcode = 'P0001', message = 'PROMO_MIN_NOT_MET', detail = format('ยอดสั่งซื้อขั้นต่ำ ฿%s จึงจะใช้โค้ดนี้ได้', v_promo.min_order_amount);
    end if;
    v_discount := case when v_promo.discount_type = 'percent'
      then round(v_subtotal * v_promo.discount_value / 100, 2)
      else v_promo.discount_value end;
    v_discount := least(v_discount, v_subtotal);
  end if;

  v_total := greatest(v_subtotal - v_discount, 0);

  if p_payment_method = 'promptpay' then
    if not exists (select 1 from public.payment_settings where id = 1 and promptpay_enabled) then
      raise exception using errcode = 'P0001', message = 'PROMPTPAY_DISABLED', detail = 'ยังไม่เปิดใช้งานการชำระด้วยพร้อมเพย์';
    end if;
    select coalesce(payment_timeout_minutes, 30) into v_timeout_minutes from public.system_settings where id = 1;
    v_status := 'awaiting_payment';
    v_payment_due_at := now() + (v_timeout_minutes || ' minutes')::interval;
  else
    v_status := 'awaiting_payment'; -- จะถูกยืนยันเป็น paid ด้านล่างหลังตัดเงินสำเร็จ
    v_payment_due_at := null;
  end if;

  insert into public.orders (
    user_id, order_no, status, subtotal, discount_amount, total_amount,
    shipping_address, payment_method, payment_due_at, client_request_id, created_at
  ) values (
    v_uid,
    'ORD' || to_char(now() at time zone 'Asia/Bangkok', 'YYMMDD') || '-' || lpad(nextval('public.order_no_seq')::text, 6, '0'),
    v_status, v_subtotal, v_discount, v_total,
    v_shipping_address, p_payment_method, v_payment_due_at, p_client_request_id, now()
  ) returning id, order_no into v_order_id, v_order_no;

  -- ตัดสต็อกทันที (order_reserve) ทั้งสองช่องทางชำระเงิน + สร้าง order_items
  for v_item in select * from jsonb_array_elements(p_items)
  loop
    select * into v_product from public.products where id = (v_item->>'product_id')::integer;
    v_price := coalesce(v_product.sale_price, v_product.price);

    -- BUGFIX (found by PGlite harness, supabase/tests/pglite): the legacy
    -- public.order_items.product_name column is `NOT NULL` with no default
    -- (pre-V2 schema) and was never relaxed by any V2 migration. Omitting
    -- it here made every single create_order_v2() call fail with
    -- "null value in column product_name ... violates not-null
    -- constraint" — i.e. V2 checkout was completely broken. Populate the
    -- legacy snapshot columns (product_name, image_url) the same way the
    -- old create_order RPC did, which is also useful on its own: an order
    -- keeps showing the product's name/photo as they were at purchase time
    -- even if the seller later renames/re-images the product.
    insert into public.order_items (order_id, product_id, shop_id, qty, price, subtotal, product_name, image_url)
    values (v_order_id, v_product.id, v_product.shop_id, (v_item->>'qty')::integer, v_price, v_price * (v_item->>'qty')::integer, v_product.name, v_product.image_url)
    returning id into v_oi_id;

    perform set_config('plk.stock_reason', 'order_reserve', true);
    perform set_config('plk.stock_order_id', v_order_id::text, true);
    perform set_config('plk.stock_order_item_id', v_oi_id::text, true);

    update public.products set stock = stock - (v_item->>'qty')::integer where id = v_product.id;

    perform set_config('plk.stock_reason', '', true);
    perform set_config('plk.stock_order_id', '', true);
    perform set_config('plk.stock_order_item_id', '', true);
  end loop;

  if p_payment_method = 'wallet' then
    perform app.wallet_apply(v_uid, v_total, 'debit', 'ชำระค่าสินค้า', 'order', v_order_id::text, v_uid);

    update public.orders set status = 'paid', paid_at = now() where id = v_order_id;

    update public.products p set sold = sold + oi.qty
    from public.order_items oi
    where oi.order_id = v_order_id and oi.product_id = p.id;
  end if;

  perform app.write_audit(v_uid, 'user', 'order.created', 'order', v_order_id::text,
    jsonb_build_object('order_no', v_order_no, 'total_amount', v_total, 'payment_method', p_payment_method));

  select * into v_existing_order from public.orders where id = v_order_id;

  return jsonb_build_object('order', jsonb_build_object(
    'id', v_existing_order.id, 'order_no', v_existing_order.order_no, 'status', v_existing_order.status,
    'subtotal', v_existing_order.subtotal, 'discount_amount', v_existing_order.discount_amount,
    'total_amount', v_existing_order.total_amount, 'payment_method', v_existing_order.payment_method,
    'payment_due_at', v_existing_order.payment_due_at
  ));
end;
$$;

comment on function public.create_order_v2(jsonb, text, text, uuid) is 'สร้างออเดอร์ใหม่ (ล็อกสต็อก/ราคาฝั่งเซิร์ฟเวอร์, idempotent ด้วย client_request_id)';
revoke all on function public.create_order_v2(jsonb, text, text, uuid) from public, anon;
grant execute on function public.create_order_v2(jsonb, text, text, uuid) to authenticated;

-- ---- cancel_my_order --------------------------------------------------------
create or replace function public.cancel_my_order(p_order_id int, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid integer;
  v_order record;
  v_item record;
begin
  v_uid := app.current_user_id();
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'NOT_AUTHENTICATED', detail = 'กรุณาเข้าสู่ระบบ';
  end if;

  select * into v_order from public.orders where id = p_order_id and user_id = v_uid for update;
  if v_order.id is null then
    raise exception using errcode = 'P0001', message = 'NOT_FOUND', detail = 'ไม่พบออเดอร์';
  end if;

  if v_order.status = 'cancelled' then
    return jsonb_build_object('order_id', v_order.id, 'status', 'cancelled');
  end if;

  if v_order.status <> 'awaiting_payment' then
    raise exception using errcode = 'P0001', message = 'INVALID_STATE', detail = 'ออเดอร์นี้ชำระเงินแล้ว กรุณาใช้การขอคืนเงินแทน';
  end if;

  for v_item in select * from public.order_items where order_id = v_order.id
  loop
    perform set_config('plk.stock_reason', 'order_release', true);
    perform set_config('plk.stock_order_id', v_order.id::text, true);
    perform set_config('plk.stock_order_item_id', v_item.id::text, true);
    update public.products set stock = stock + v_item.qty where id = v_item.product_id;
    perform set_config('plk.stock_reason', '', true);
    perform set_config('plk.stock_order_id', '', true);
    perform set_config('plk.stock_order_item_id', '', true);
  end loop;

  if to_regclass('public.payments') is not null then
    execute 'update public.payments set status = ''cancelled'' where order_id = $1 and status in (''pending'',''verifying'',''manual_review'')' using v_order.id;
  end if;

  update public.orders set status = 'cancelled', cancelled_at = now(), cancel_reason = p_reason where id = v_order.id;

  perform app.write_audit(v_uid, 'user', 'order.cancelled', 'order', v_order.id::text, jsonb_build_object('reason', p_reason));

  return jsonb_build_object('order_id', v_order.id, 'status', 'cancelled');
end;
$$;

comment on function public.cancel_my_order(int, text) is 'ผู้ซื้อยกเลิกออเดอร์ของตัวเอง (ได้เฉพาะสถานะ awaiting_payment)';
revoke all on function public.cancel_my_order(int, text) from public, anon;
grant execute on function public.cancel_my_order(int, text) to authenticated;

-- ---- confirm_order_received --------------------------------------------------
create or replace function public.confirm_order_received(p_order_id int)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid integer;
  v_order record;
begin
  v_uid := app.current_user_id();
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'NOT_AUTHENTICATED', detail = 'กรุณาเข้าสู่ระบบ';
  end if;

  select * into v_order from public.orders where id = p_order_id and user_id = v_uid for update;
  if v_order.id is null then
    raise exception using errcode = 'P0001', message = 'NOT_FOUND', detail = 'ไม่พบออเดอร์';
  end if;
  if v_order.status <> 'shipped' then
    raise exception using errcode = 'P0001', message = 'INVALID_STATE', detail = 'ออเดอร์นี้ยังไม่อยู่ในสถานะกำลังจัดส่ง';
  end if;

  update public.orders set status = 'completed', completed_at = now() where id = v_order.id;

  perform app.write_audit(v_uid, 'user', 'order.completed', 'order', v_order.id::text, '{}'::jsonb);

  return jsonb_build_object('order_id', v_order.id, 'status', 'completed');
end;
$$;

comment on function public.confirm_order_received(int) is 'ผู้ซื้อยืนยันว่าได้รับสินค้าแล้ว';
revoke all on function public.confirm_order_received(int) from public, anon;
grant execute on function public.confirm_order_received(int) to authenticated;

-- ---- admin_cancel_order -----------------------------------------------------
create or replace function public.admin_cancel_order(p_order_id int, p_reason text, p_restock boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin_id integer;
  v_order record;
  v_item record;
  v_remaining numeric(12,2);
  v_restock_items jsonb := '[]'::jsonb;
  v_refund_id uuid;
begin
  v_admin_id := app.current_user_id();
  if v_admin_id is null or not (select app.is_admin()) then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'ไม่มีสิทธิ์เข้าถึง';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if v_order.id is null then
    raise exception using errcode = 'P0001', message = 'NOT_FOUND', detail = 'ไม่พบออเดอร์';
  end if;

  if v_order.status in ('completed', 'refunded', 'cancelled') then
    raise exception using errcode = 'P0001', message = 'INVALID_STATE', detail = 'ไม่สามารถยกเลิกออเดอร์ในสถานะนี้ได้';
  end if;

  if to_regclass('public.payments') is not null then
    execute 'update public.payments set status = ''cancelled'' where order_id = $1 and status in (''pending'',''verifying'',''manual_review'')' using v_order.id;
  end if;

  if v_order.status = 'awaiting_payment' then
    for v_item in select * from public.order_items where order_id = v_order.id
    loop
      perform set_config('plk.stock_reason', 'order_release', true);
      perform set_config('plk.stock_order_id', v_order.id::text, true);
      perform set_config('plk.stock_order_item_id', v_item.id::text, true);
      update public.products set stock = stock + v_item.qty where id = v_item.product_id;
      perform set_config('plk.stock_reason', '', true);
      perform set_config('plk.stock_order_id', '', true);
      perform set_config('plk.stock_order_item_id', '', true);
    end loop;

    update public.orders set status = 'cancelled', cancelled_at = now(), cancel_reason = p_reason where id = v_order.id;

    perform app.write_audit(v_admin_id, 'admin', 'order.admin_cancelled', 'order', v_order.id::text, jsonb_build_object('reason', p_reason));
    return jsonb_build_object('order_id', v_order.id, 'status', 'cancelled', 'refunded_amount', v_order.refunded_amount);
  end if;

  -- paid หรือ shipped: คืนเงินเต็มจำนวนที่เหลือ + (ถ้า p_restock) คืนสต็อกทุกรายการที่ยังไม่ถูกคืน
  v_remaining := v_order.total_amount - v_order.refunded_amount;

  if p_restock then
    select coalesce(jsonb_agg(jsonb_build_object('order_item_id', oi.id, 'qty', oi.qty - oi.refunded_qty)), '[]'::jsonb)
      into v_restock_items
    from public.order_items oi
    where oi.order_id = v_order.id and oi.qty - oi.refunded_qty > 0;
  end if;

  insert into public.refund_requests (
    order_id, user_id, status, reason, requested_amount, approved_amount, refund_method,
    restock_items, requested_by, decided_by, decided_at, admin_note
  ) values (
    v_order.id, v_order.user_id, 'approved', coalesce(p_reason, 'แอดมินยกเลิกออเดอร์'), v_remaining, v_remaining, 'wallet',
    v_restock_items, v_admin_id, v_admin_id, now(), p_reason
  ) returning id into v_refund_id;

  perform app.apply_refund(v_order.id, v_refund_id, v_remaining, 'wallet', v_restock_items, v_admin_id);

  perform app.write_audit(v_admin_id, 'admin', 'order.admin_cancelled', 'order', v_order.id::text,
    jsonb_build_object('reason', p_reason, 'refunded_amount', v_remaining));

  select status, refunded_amount into v_order.status, v_order.refunded_amount from public.orders where id = v_order.id;

  return jsonb_build_object('order_id', v_order.id, 'status', v_order.status, 'refunded_amount', v_order.refunded_amount);
end;
$$;

comment on function public.admin_cancel_order(int, text, boolean) is 'แอดมินยกเลิกออเดอร์ (ก่อนชำระ=ยกเลิกเฉย ๆ, หลังชำระ=คืนเงินเต็มจำนวนที่เหลือเข้ากระเป๋า)';
revoke all on function public.admin_cancel_order(int, text, boolean) from public, anon, authenticated;
grant execute on function public.admin_cancel_order(int, text, boolean) to authenticated;

-- ---- admin_complete_order ---------------------------------------------------
create or replace function public.admin_complete_order(p_order_id int)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin_id integer;
  v_order record;
begin
  v_admin_id := app.current_user_id();
  if v_admin_id is null or not (select app.is_admin()) then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'ไม่มีสิทธิ์เข้าถึง';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if v_order.id is null then
    raise exception using errcode = 'P0001', message = 'NOT_FOUND', detail = 'ไม่พบออเดอร์';
  end if;
  if v_order.status <> 'shipped' then
    raise exception using errcode = 'P0001', message = 'INVALID_STATE', detail = 'ออเดอร์นี้ยังไม่อยู่ในสถานะกำลังจัดส่ง';
  end if;

  update public.orders set status = 'completed', completed_at = now() where id = v_order.id;

  perform app.write_audit(v_admin_id, 'admin', 'order.admin_completed', 'order', v_order.id::text, '{}'::jsonb);

  return jsonb_build_object('order_id', v_order.id, 'status', 'completed');
end;
$$;

comment on function public.admin_complete_order(int) is 'แอดมินทำเครื่องหมายออเดอร์ว่าสำเร็จ (กรณีผู้ซื้อไม่กดยืนยันเอง)';
revoke all on function public.admin_complete_order(int) from public, anon, authenticated;
grant execute on function public.admin_complete_order(int) to authenticated;

-- ---- get_order_detail --------------------------------------------------------
create or replace function public.get_order_detail(p_order_id int)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid integer;
  v_order record;
  v_items jsonb;
  v_payment jsonb := null;
  v_shipments jsonb := '[]'::jsonb;
  v_refunds jsonb;
  v_can_refund boolean := false;
  v_window_days integer;
begin
  v_uid := app.current_user_id();
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'NOT_AUTHENTICATED', detail = 'กรุณาเข้าสู่ระบบ';
  end if;

  if not (select app.can_view_order(p_order_id)) then
    raise exception using errcode = 'P0001', message = 'NOT_FOUND', detail = 'ไม่พบออเดอร์';
  end if;

  select * into v_order from public.orders where id = p_order_id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', oi.id, 'product_id', oi.product_id, 'product_name', p.name, 'image_url', p.image_url,
    'price', oi.price, 'qty', oi.qty, 'subtotal', oi.subtotal, 'refunded_qty', oi.refunded_qty,
    'shop_id', oi.shop_id, 'shop_name', s.shop_name
  ) order by oi.id), '[]'::jsonb) into v_items
  from public.order_items oi
  join public.products p on p.id = oi.product_id
  left join public.shops s on s.id = oi.shop_id
  where oi.order_id = p_order_id
    and (v_order.user_id = v_uid or (select app.is_admin()) or oi.shop_id = (select app.my_shop_id_any()));

  if to_regclass('public.payments') is not null then
    execute $q$
      select to_jsonb(x) from (
        select id, status, amount, expires_at from public.payments
        where order_id = $1
        order by created_at desc limit 1
      ) x
    $q$ into v_payment using p_order_id;
  end if;

  if to_regclass('public.shipments') is not null then
    execute $q$
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', sh.id, 'shop_id', sh.shop_id, 'carrier_code', sh.carrier_code,
        'carrier_name', c.name_th, 'tracking_no', sh.tracking_no, 'status', sh.status,
        'tracking_url', replace(coalesce(c.tracking_url_template, ''), '{tracking_no}', sh.tracking_no)
      )), '[]'::jsonb)
      from public.shipments sh
      left join public.carriers c on c.code = sh.carrier_code
      where sh.order_id = $1
    $q$ into v_shipments using p_order_id;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', r.id, 'status', r.status, 'requested_amount', r.requested_amount, 'approved_amount', r.approved_amount,
    'refund_method', r.refund_method, 'created_at', r.created_at, 'decided_at', r.decided_at
  ) order by r.created_at desc), '[]'::jsonb) into v_refunds
  from public.refund_requests r where r.order_id = p_order_id;

  if v_order.user_id = v_uid then
    select coalesce(refund_window_days, 7) into v_window_days from public.system_settings where id = 1;
    v_can_refund := v_order.status in ('paid', 'shipped')
      or (v_order.status = 'completed' and v_order.completed_at >= now() - (v_window_days || ' days')::interval);
    v_can_refund := v_can_refund
      and v_order.refunded_amount < v_order.total_amount
      and not exists (select 1 from public.refund_requests r2 where r2.order_id = p_order_id and r2.status = 'pending');
  end if;

  return jsonb_build_object(
    'order', jsonb_build_object(
      'id', v_order.id, 'order_no', v_order.order_no, 'status', v_order.status, 'payment_method', v_order.payment_method,
      'subtotal', v_order.subtotal, 'discount_amount', v_order.discount_amount, 'total_amount', v_order.total_amount,
      'refunded_amount', v_order.refunded_amount, 'shipping_address', v_order.shipping_address,
      'created_at', v_order.created_at, 'paid_at', v_order.paid_at, 'payment_due_at', v_order.payment_due_at,
      'shipped_at', v_order.shipped_at, 'completed_at', v_order.completed_at, 'cancelled_at', v_order.cancelled_at
    ),
    'items', v_items,
    'payment', v_payment,
    'shipments', v_shipments,
    'refunds', v_refunds,
    'can_request_refund', v_can_refund
  );
end;
$$;

comment on function public.get_order_detail(int) is 'รายละเอียดออเดอร์ (ผู้ซื้อเจ้าของ/ผู้ขายที่มีสินค้าในออเดอร์/แอดมิน)';
revoke all on function public.get_order_detail(int) from public, anon;
grant execute on function public.get_order_detail(int) to authenticated;

-- ---- seller_list_orders ------------------------------------------------------
create or replace function public.seller_list_orders(p_status text default null, p_limit int default 50, p_offset int default 0)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop_id integer;
begin
  v_shop_id := app.current_shop_id();
  if v_shop_id is null then
    raise exception using errcode = 'P0001', message = 'SHOP_NOT_APPROVED', detail = 'ร้านค้าของคุณยังไม่ได้รับการอนุมัติ';
  end if;

  return coalesce((
    select jsonb_agg(row_to_json(t)) from (
      select
        o.id as order_id, o.order_no, o.status, o.created_at, o.paid_at,
        trim(coalesce(u.first_name, '') || ' ' || coalesce(u.last_name, '')) as buyer_name,
        o.shipping_address,
        (
          select coalesce(jsonb_agg(jsonb_build_object(
            'order_item_id', oi.id, 'product_id', oi.product_id, 'product_name', p.name,
            'qty', oi.qty, 'price', oi.price, 'subtotal', oi.subtotal
          )), '[]'::jsonb)
          from public.order_items oi join public.products p on p.id = oi.product_id
          where oi.order_id = o.id and oi.shop_id = v_shop_id
        ) as items,
        (
          select coalesce(sum(oi2.subtotal), 0) from public.order_items oi2
          where oi2.order_id = o.id and oi2.shop_id = v_shop_id
        ) as shop_subtotal,
        case when to_regclass('public.shipments') is not null then (
          select jsonb_build_object('id', sh.id, 'carrier_code', sh.carrier_code, 'tracking_no', sh.tracking_no, 'status', sh.status)
          from public.shipments sh where sh.order_id = o.id and sh.shop_id = v_shop_id limit 1
        ) else null end as shipment
      from public.orders o
      join public.users u on u.id = o.user_id
      where exists (select 1 from public.order_items oi3 where oi3.order_id = o.id and oi3.shop_id = v_shop_id)
        and (
          (p_status is not null and o.status = p_status)
          or (p_status is null and o.status not in ('awaiting_payment', 'cancelled'))
        )
      order by o.created_at desc
      limit greatest(p_limit, 0) offset greatest(p_offset, 0)
    ) t
  ), '[]'::jsonb);
end;
$$;

comment on function public.seller_list_orders(text, int, int) is 'รายการออเดอร์ที่มีสินค้าของร้านตนเอง';
revoke all on function public.seller_list_orders(text, int, int) from public, anon;
grant execute on function public.seller_list_orders(text, int, int) to authenticated;

-- ---- seller_dashboard_counts --------------------------------------------------
create or replace function public.seller_dashboard_counts()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop_id integer;
  v_to_ship int; v_shipping int; v_completed int; v_refunded int; v_cancelled int; v_total int;
begin
  v_shop_id := app.current_shop_id();
  if v_shop_id is null then
    raise exception using errcode = 'P0001', message = 'SHOP_NOT_APPROVED', detail = 'ร้านค้าของคุณยังไม่ได้รับการอนุมัติ';
  end if;

  select
    count(*) filter (where o.status = 'paid'),
    count(*) filter (where o.status = 'shipped'),
    count(*) filter (where o.status = 'completed'),
    count(*) filter (where o.status = 'refunded'),
    count(*) filter (where o.status = 'cancelled'),
    count(*)
  into v_to_ship, v_shipping, v_completed, v_refunded, v_cancelled, v_total
  from public.orders o
  where exists (select 1 from public.order_items oi where oi.order_id = o.id and oi.shop_id = v_shop_id);

  return jsonb_build_object(
    'to_ship', v_to_ship, 'shipping', v_shipping, 'completed', v_completed,
    'refunded', v_refunded, 'cancelled', v_cancelled, 'total', v_total
  );
end;
$$;

comment on function public.seller_dashboard_counts() is 'สรุปจำนวนออเดอร์ตามสถานะสำหรับหน้าแดชบอร์ดผู้ขาย';
revoke all on function public.seller_dashboard_counts() from public, anon;
grant execute on function public.seller_dashboard_counts() to authenticated;

-- ---- request_refund -----------------------------------------------------------
create or replace function public.request_refund(
  p_order_id int, p_reason text, p_amount numeric default null, p_evidence_paths text[] default '{}'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid integer;
  v_order record;
  v_window_days integer;
  v_remaining numeric(12,2);
  v_amount numeric(12,2);
  v_refund_id uuid;
  v_path text;
begin
  v_uid := app.current_user_id();
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'NOT_AUTHENTICATED', detail = 'กรุณาเข้าสู่ระบบ';
  end if;

  if p_reason is null or char_length(trim(p_reason)) < 5 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'กรุณาระบุเหตุผลอย่างน้อย 5 ตัวอักษร';
  end if;

  select * into v_order from public.orders where id = p_order_id and user_id = v_uid for update;
  if v_order.id is null then
    raise exception using errcode = 'P0001', message = 'NOT_FOUND', detail = 'ไม่พบออเดอร์';
  end if;

  select coalesce(refund_window_days, 7) into v_window_days from public.system_settings where id = 1;

  if not (
    v_order.status in ('paid', 'shipped')
    or (v_order.status = 'completed' and v_order.completed_at >= now() - (v_window_days || ' days')::interval)
  ) then
    raise exception using errcode = 'P0001', message = 'INVALID_STATE', detail = 'ออเดอร์นี้ไม่สามารถขอคืนเงินได้ (สถานะไม่ถูกต้องหรือเกินระยะเวลาที่กำหนด)';
  end if;

  if exists (select 1 from public.refund_requests where order_id = p_order_id and status = 'pending') then
    raise exception using errcode = 'P0001', message = 'REFUND_PENDING_EXISTS', detail = 'มีคำขอคืนเงินที่รอดำเนินการอยู่แล้วสำหรับออเดอร์นี้';
  end if;

  v_remaining := v_order.total_amount - v_order.refunded_amount;
  v_amount := coalesce(p_amount, v_remaining);
  if v_amount <= 0 or v_amount > v_remaining then
    raise exception using errcode = 'P0001', message = 'AMOUNT_INVALID', detail = 'จำนวนเงินที่ขอคืนไม่ถูกต้อง';
  end if;

  foreach v_path in array coalesce(p_evidence_paths, '{}')
  loop
    if v_path not like (auth.uid()::text || '/refunds/%') then
      raise exception using errcode = 'P0001', message = 'INVALID_PATH', detail = 'พาธหลักฐานไม่ถูกต้อง';
    end if;
  end loop;

  insert into public.refund_requests (order_id, user_id, status, reason, requested_amount, evidence_paths, requested_by)
  values (p_order_id, v_uid, 'pending', p_reason, v_amount, coalesce(p_evidence_paths, '{}'), v_uid)
  returning id into v_refund_id;

  perform app.write_audit(v_uid, 'user', 'refund.requested', 'refund_request', v_refund_id::text,
    jsonb_build_object('order_id', p_order_id, 'amount', v_amount));

  return jsonb_build_object('refund_id', v_refund_id, 'status', 'pending');
end;
$$;

comment on function public.request_refund(int, text, numeric, text[]) is 'ผู้ซื้อยื่นคำขอคืนเงินสำหรับออเดอร์ของตนเอง';
revoke all on function public.request_refund(int, text, numeric, text[]) from public, anon;
grant execute on function public.request_refund(int, text, numeric, text[]) to authenticated;

-- ---- cancel_refund_request ------------------------------------------------------
create or replace function public.cancel_refund_request(p_refund_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid integer;
  v_refund record;
begin
  v_uid := app.current_user_id();
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'NOT_AUTHENTICATED', detail = 'กรุณาเข้าสู่ระบบ';
  end if;

  select * into v_refund from public.refund_requests where id = p_refund_id and user_id = v_uid for update;
  if v_refund.id is null then
    raise exception using errcode = 'P0001', message = 'NOT_FOUND', detail = 'ไม่พบคำขอคืนเงิน';
  end if;
  if v_refund.status <> 'pending' then
    raise exception using errcode = 'P0001', message = 'INVALID_STATE', detail = 'คำขอคืนเงินนี้ถูกดำเนินการไปแล้ว ไม่สามารถยกเลิกได้';
  end if;

  update public.refund_requests set status = 'cancelled' where id = p_refund_id;

  perform app.write_audit(v_uid, 'user', 'refund.cancelled', 'refund_request', p_refund_id::text, '{}'::jsonb);

  return jsonb_build_object('refund_id', p_refund_id, 'status', 'cancelled');
end;
$$;

comment on function public.cancel_refund_request(uuid) is 'ผู้ซื้อยกเลิกคำขอคืนเงินของตัวเอง (ได้เฉพาะสถานะ pending)';
revoke all on function public.cancel_refund_request(uuid) from public, anon;
grant execute on function public.cancel_refund_request(uuid) to authenticated;

-- ---- admin_list_refunds -----------------------------------------------------
create or replace function public.admin_list_refunds(p_status text default 'pending', p_limit int default 50, p_offset int default 0)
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
    select jsonb_agg(row_to_json(t)) from (
      select
        r.id, r.status, r.order_id, o.order_no,
        jsonb_build_object('id', u.id, 'username', u.username, 'name', trim(coalesce(u.first_name, '') || ' ' || coalesce(u.last_name, ''))) as buyer,
        r.requested_amount, r.approved_amount, r.reason, r.evidence_paths, r.refund_method,
        r.created_at, r.decided_at, o.total_amount as order_total, o.refunded_amount as order_refunded_amount,
        (
          select coalesce(jsonb_agg(jsonb_build_object(
            'order_item_id', oi.id, 'product_name', p.name, 'qty', oi.qty, 'refunded_qty', oi.refunded_qty
          )), '[]'::jsonb)
          from public.order_items oi join public.products p on p.id = oi.product_id
          where oi.order_id = r.order_id
        ) as items
      from public.refund_requests r
      join public.orders o on o.id = r.order_id
      join public.users u on u.id = r.user_id
      where r.status = p_status
      order by r.created_at asc
      limit greatest(p_limit, 0) offset greatest(p_offset, 0)
    ) t
  ), '[]'::jsonb);
end;
$$;

comment on function public.admin_list_refunds(text, int, int) is 'แอดมินดึงรายการคำขอคืนเงินตามสถานะ';
revoke all on function public.admin_list_refunds(text, int, int) from public, anon, authenticated;
grant execute on function public.admin_list_refunds(text, int, int) to authenticated;

-- ---- admin_decide_refund ----------------------------------------------------
create or replace function public.admin_decide_refund(
  p_refund_id uuid,
  p_decision text,
  p_method text default 'wallet',
  p_amount numeric default null,
  p_restock jsonb default '[]',
  p_admin_note text default null,
  p_manual_ref text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin_id integer;
  v_refund record;
  v_order record;
  v_amount numeric(12,2);
  v_balance numeric(12,2);
begin
  v_admin_id := app.current_user_id();
  if v_admin_id is null or not (select app.is_admin()) then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'ไม่มีสิทธิ์เข้าถึง';
  end if;

  if p_decision not in ('approve', 'reject') then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'คำสั่งต้องเป็น approve หรือ reject';
  end if;

  select * into v_refund from public.refund_requests where id = p_refund_id for update;
  if v_refund.id is null then
    raise exception using errcode = 'P0001', message = 'NOT_FOUND', detail = 'ไม่พบคำขอคืนเงิน';
  end if;
  if v_refund.status <> 'pending' then
    raise exception using errcode = 'P0001', message = 'INVALID_STATE', detail = 'คำขอคืนเงินนี้ถูกดำเนินการไปแล้ว';
  end if;

  if p_decision = 'reject' then
    if p_admin_note is null or length(trim(p_admin_note)) = 0 then
      raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'กรุณาระบุเหตุผลในการปฏิเสธ';
    end if;
    update public.refund_requests
      set status = 'rejected', decided_by = v_admin_id, decided_at = now(), admin_note = p_admin_note
      where id = p_refund_id;

    perform app.write_audit(v_admin_id, 'admin', 'refund.rejected', 'refund_request', p_refund_id::text, jsonb_build_object('note', p_admin_note));

    return jsonb_build_object('refund_id', p_refund_id, 'status', 'rejected', 'approved_amount', null);
  end if;

  if p_method not in ('wallet', 'manual_transfer') then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'วิธีคืนเงินไม่ถูกต้อง';
  end if;
  if p_method = 'manual_transfer' and (p_manual_ref is null or length(trim(p_manual_ref)) = 0) then
    raise exception using errcode = 'P0001', message = 'MANUAL_REF_REQUIRED', detail = 'กรุณาระบุเลขอ้างอิงการโอนเงิน';
  end if;

  select * into v_order from public.orders where id = v_refund.order_id for update;
  v_amount := coalesce(p_amount, v_refund.requested_amount);
  if v_amount <= 0 or (v_order.refunded_amount + v_amount) > v_order.total_amount then
    raise exception using errcode = 'P0001', message = 'AMOUNT_INVALID', detail = 'จำนวนเงินคืนไม่ถูกต้อง';
  end if;

  update public.refund_requests set
    status = 'approved', approved_amount = v_amount, refund_method = p_method,
    manual_transfer_ref = p_manual_ref, restock_items = coalesce(p_restock, '[]'::jsonb),
    decided_by = v_admin_id, decided_at = now(), admin_note = p_admin_note
  where id = p_refund_id;

  perform app.apply_refund(v_refund.order_id, p_refund_id, v_amount, p_method, coalesce(p_restock, '[]'::jsonb), v_admin_id);

  perform app.write_audit(v_admin_id, 'admin', 'refund.approved', 'refund_request', p_refund_id::text,
    jsonb_build_object('amount', v_amount, 'method', p_method));

  select status into v_order.status from public.orders where id = v_refund.order_id;
  if p_method = 'wallet' then
    select wallet_balance into v_balance from public.users where id = v_refund.user_id;
  end if;

  return jsonb_build_object('refund_id', p_refund_id, 'status', 'approved', 'approved_amount', v_amount,
    'order_status', v_order.status, 'wallet_balance', v_balance);
end;
$$;

comment on function public.admin_decide_refund(uuid, text, text, numeric, jsonb, text, text) is 'แอดมินอนุมัติ/ปฏิเสธคำขอคืนเงิน (อนุมัติ=คืนเงิน+คืนสต็อก+อัปเดตยอดออเดอร์ในธุรกรรมเดียว)';
revoke all on function public.admin_decide_refund(uuid, text, text, numeric, jsonb, text, text) from public, anon, authenticated;
grant execute on function public.admin_decide_refund(uuid, text, text, numeric, jsonb, text, text) to authenticated;

-- ---- seller_sales_summary ----------------------------------------------------
create or replace function public.seller_sales_summary(p_from date, p_to date, p_group text default 'day')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop_id integer;
  v_commission_rate numeric(5,2);
  v_totals jsonb;
  v_series jsonb;
  v_top jsonb;
  v_fmt text;
begin
  v_shop_id := app.current_shop_id();
  if v_shop_id is null then
    raise exception using errcode = 'P0001', message = 'SHOP_NOT_APPROVED', detail = 'ร้านค้าของคุณยังไม่ได้รับการอนุมัติ';
  end if;

  if p_group not in ('day', 'month') then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'p_group ต้องเป็น day หรือ month';
  end if;
  if p_from is null or p_to is null or p_to < p_from or (p_to - p_from) > 366 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'ช่วงวันที่ไม่ถูกต้อง (ต้องไม่เกิน 366 วัน)';
  end if;

  select coalesce(market_commission_rate, 0) into v_commission_rate from public.system_settings where id = 1;
  v_fmt := case when p_group = 'day' then 'YYYY-MM-DD' else 'YYYY-MM' end;

  with base as (
    select o.id as order_id, (o.paid_at at time zone 'Asia/Bangkok')::date as paid_date,
           oi.id as order_item_id, oi.qty, oi.subtotal, oi.product_id, p.name as product_name,
           o.total_amount, o.refunded_amount
    from public.order_items oi
    join public.orders o on o.id = oi.order_id
    join public.products p on p.id = oi.product_id
    where oi.shop_id = v_shop_id
      and o.status in ('paid', 'shipped', 'completed', 'refunded')
      and o.paid_at is not null
      and (o.paid_at at time zone 'Asia/Bangkok')::date between p_from and p_to
  ),
  shop_refund as (
    select order_id, sum(subtotal) as shop_subtotal from base group by order_id
  ),
  agg as (
    select b.*, coalesce(sr.shop_subtotal, 0) as shop_subtotal,
      case when b.total_amount > 0 then b.refunded_amount * (b.subtotal / b.total_amount) else 0 end as refund_alloc
    from base b
    left join shop_refund sr on sr.order_id = b.order_id
  )
  select
    jsonb_build_object(
      'orders', count(distinct order_id),
      'items_sold', coalesce(sum(qty), 0),
      'gross', coalesce(sum(subtotal), 0),
      'refunded', coalesce(sum(refund_alloc), 0),
      'net', coalesce(sum(subtotal) - sum(refund_alloc), 0),
      'commission_rate', v_commission_rate,
      'commission', round(coalesce(sum(subtotal) - sum(refund_alloc), 0) * v_commission_rate / 100, 2),
      'estimated_payout', round(coalesce(sum(subtotal) - sum(refund_alloc), 0) * (1 - v_commission_rate / 100), 2)
    )
  into v_totals
  from agg;

  select coalesce(jsonb_agg(row_to_json(s) order by s.period), '[]'::jsonb) into v_series
  from (
    select to_char(paid_date, v_fmt) as period,
      count(distinct order_id) as orders, coalesce(sum(qty), 0) as items_sold,
      coalesce(sum(subtotal), 0) as gross,
      coalesce(sum(case when total_amount > 0 then refunded_amount * (subtotal / total_amount) else 0 end), 0) as refunded,
      coalesce(sum(subtotal) - sum(case when total_amount > 0 then refunded_amount * (subtotal / total_amount) else 0 end), 0) as net
    from base
    group by to_char(paid_date, v_fmt)
  ) s;

  select coalesce(jsonb_agg(row_to_json(t) order by t.qty desc), '[]'::jsonb) into v_top
  from (
    select product_id, product_name as name, sum(qty) as qty, sum(subtotal) as gross
    from base
    group by product_id, product_name
    order by sum(qty) desc
    limit 10
  ) t;

  return jsonb_build_object('totals', v_totals, 'series', v_series, 'top_products', v_top);
end;
$$;

comment on function public.seller_sales_summary(date, date, text) is 'สรุปยอดขายของร้านตนเอง (รายวัน/รายเดือน) รวมค่าคอมมิชชั่นประมาณการ';
revoke all on function public.seller_sales_summary(date, date, text) from public, anon;
grant execute on function public.seller_sales_summary(date, date, text) to authenticated;

-- DEVIATION (gap in DESIGN-V2.md, not edited): system_settings.market_commission_rate
-- ถูกอ้างอิงใน E.4 (seller_sales_summary) แต่ไม่ได้อยู่ในรายการคอลัมน์ C.3
-- เพิ่มคอลัมน์นี้ที่นี่แบบ idempotent (default 0% เพื่อไม่กระทบยอดสรุป
-- เดิมถ้าไม่ได้ตั้งค่า) ให้ผู้ตรวจ/orchestrator ตรวจสอบว่าตรงกับคอลัมน์
-- ที่ BE-1 อาจเพิ่มไปแล้วหรือไม่
do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema='public' and table_name='system_settings' and column_name='market_commission_rate') then
    alter table public.system_settings add column market_commission_rate numeric(5,2) not null default 0 check (market_commission_rate between 0 and 100);
    comment on column public.system_settings.market_commission_rate is 'อัตราค่าคอมมิชชั่นตลาด (%) ใช้คำนวณยอดจ่ายผู้ขายโดยประมาณ';
  end if;
end $$;

-- ---- admin_sales_summary -----------------------------------------------------
create or replace function public.admin_sales_summary(p_from date, p_to date, p_group text default 'day')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_totals jsonb;
  v_series jsonb;
  v_by_shop jsonb;
  v_fmt text;
begin
  if not (select app.is_admin()) then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'ไม่มีสิทธิ์เข้าถึง';
  end if;
  if p_group not in ('day', 'month') then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'p_group ต้องเป็น day หรือ month';
  end if;

  v_fmt := case when p_group = 'day' then 'YYYY-MM-DD' else 'YYYY-MM' end;

  with base as (
    select o.id, (o.paid_at at time zone 'Asia/Bangkok')::date as paid_date,
      o.subtotal, o.discount_amount, o.refunded_amount, o.total_amount, o.payment_method
    from public.orders o
    where o.status in ('paid', 'shipped', 'completed', 'refunded')
      and o.paid_at is not null
      and (o.paid_at at time zone 'Asia/Bangkok')::date between p_from and p_to
  )
  select jsonb_build_object(
    'orders', count(*),
    'gross', coalesce(sum(subtotal), 0),
    'discount', coalesce(sum(discount_amount), 0),
    'refunded', coalesce(sum(refunded_amount), 0),
    'net', coalesce(sum(total_amount) - sum(refunded_amount), 0),
    'wallet_paid', coalesce(sum(total_amount) filter (where payment_method = 'wallet'), 0),
    'promptpay_paid', coalesce(sum(total_amount) filter (where payment_method = 'promptpay'), 0),
    'topups', coalesce((
      select sum(amount) from public.wallet_transactions
      where ref_type = 'topup' and (created_at at time zone 'Asia/Bangkok')::date between p_from and p_to
    ), 0)
  ) into v_totals
  from base;

  select coalesce(jsonb_agg(row_to_json(s) order by s.period), '[]'::jsonb) into v_series
  from (
    select to_char(paid_date, v_fmt) as period, count(*) as orders,
      coalesce(sum(subtotal), 0) as gross, coalesce(sum(refunded_amount), 0) as refunded,
      coalesce(sum(total_amount) - sum(refunded_amount), 0) as net
    from base
    group by to_char(paid_date, v_fmt)
  ) s;

  select coalesce(jsonb_agg(row_to_json(t) order by t.gross desc), '[]'::jsonb) into v_by_shop
  from (
    select s.id as shop_id, s.shop_name,
      count(distinct oi.order_id) as orders,
      coalesce(sum(oi.subtotal), 0) as gross,
      coalesce(sum(case when o.total_amount > 0 then o.refunded_amount * (oi.subtotal / o.total_amount) else 0 end), 0) as refunded,
      coalesce(sum(oi.subtotal) - sum(case when o.total_amount > 0 then o.refunded_amount * (oi.subtotal / o.total_amount) else 0 end), 0) as net
    from public.order_items oi
    join public.orders o on o.id = oi.order_id
    join public.shops s on s.id = oi.shop_id
    where o.status in ('paid', 'shipped', 'completed', 'refunded')
      and o.paid_at is not null
      and (o.paid_at at time zone 'Asia/Bangkok')::date between p_from and p_to
    group by s.id, s.shop_name
  ) t;

  return jsonb_build_object('totals', v_totals, 'series', v_series, 'by_shop', v_by_shop);
end;
$$;

comment on function public.admin_sales_summary(date, date, text) is 'สรุปยอดขายทั้งแพลตฟอร์มสำหรับแอดมิน';
revoke all on function public.admin_sales_summary(date, date, text) from public, anon, authenticated;
grant execute on function public.admin_sales_summary(date, date, text) to authenticated;

-- ---- svc_mark_order_paid (service) --------------------------------------------
create or replace function public.svc_mark_order_paid(p_order_id int, p_payment_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order record;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if v_order.id is null then
    raise exception using errcode = 'P0001', message = 'NOT_FOUND', detail = 'ไม่พบออเดอร์';
  end if;

  if v_order.status = 'paid' then
    return jsonb_build_object('order_id', v_order.id, 'status', 'paid');
  end if;

  if v_order.status <> 'awaiting_payment' then
    raise exception using errcode = 'P0001', message = 'INVALID_STATE', detail = 'ออเดอร์นี้ไม่อยู่ในสถานะรอชำระเงิน';
  end if;

  update public.orders set status = 'paid', paid_at = now() where id = p_order_id;

  update public.products p set sold = sold + oi.qty
  from public.order_items oi
  where oi.order_id = p_order_id and oi.product_id = p.id;

  perform app.write_audit(null, 'service', 'order.paid', 'order', p_order_id::text, jsonb_build_object('payment_id', p_payment_id));

  return jsonb_build_object('order_id', p_order_id, 'status', 'paid');
end;
$$;

comment on function public.svc_mark_order_paid(int, uuid) is 'service-only: ยืนยันว่าออเดอร์ถูกชำระเงินแล้ว (เรียกโดย svc_confirm_payment ของ BE-3) idempotent';
revoke all on function public.svc_mark_order_paid(int, uuid) from public, anon, authenticated;
grant execute on function public.svc_mark_order_paid(int, uuid) to service_role;

-- ---- svc_expire_stale_orders (service, cron) ---------------------------------
create or replace function public.svc_expire_stale_orders()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payments_expired integer := 0;
  v_orders_cancelled integer := 0;
  v_grace_minutes integer;
  v_order record;
  v_item record;
begin
  select coalesce(payment_grace_minutes, 15) into v_grace_minutes from public.system_settings where id = 1;

  if to_regclass('public.payments') is not null then
    execute $q$
      update public.payments
      set status = 'expired'
      where status = 'pending' and expires_at + ($1 || ' minutes')::interval < now()
    $q$ using v_grace_minutes;
    v_payments_expired := 0; -- GET DIAGNOSTICS not reliable across dynamic exec without RETURNING; best-effort count below
    get diagnostics v_payments_expired = row_count;
  end if;

  for v_order in
    select * from public.orders
    where status = 'awaiting_payment'
      and payment_due_at is not null
      and payment_due_at + (v_grace_minutes || ' minutes')::interval < now()
      and (
        to_regclass('public.payments') is null
        or not exists (
          select 1 from public.payments pay
          where pay.order_id = orders.id and pay.status in ('verifying', 'manual_review')
        )
      )
    for update
  loop
    for v_item in select * from public.order_items where order_id = v_order.id
    loop
      perform set_config('plk.stock_reason', 'order_release', true);
      perform set_config('plk.stock_order_id', v_order.id::text, true);
      perform set_config('plk.stock_order_item_id', v_item.id::text, true);
      update public.products set stock = stock + v_item.qty where id = v_item.product_id;
      perform set_config('plk.stock_reason', '', true);
      perform set_config('plk.stock_order_id', '', true);
      perform set_config('plk.stock_order_item_id', '', true);
    end loop;

    update public.orders set status = 'cancelled', cancelled_at = now(), cancel_reason = 'หมดเวลาชำระเงิน' where id = v_order.id;
    v_orders_cancelled := v_orders_cancelled + 1;
  end loop;

  perform app.write_audit(null, 'system', 'order.expired_batch', null, null,
    jsonb_build_object('payments_expired', v_payments_expired, 'orders_cancelled', v_orders_cancelled));

  return jsonb_build_object('payments_expired', v_payments_expired, 'orders_cancelled', v_orders_cancelled);
end;
$$;

comment on function public.svc_expire_stale_orders() is 'service-only (cron plk_expire_orders): หมดเวลาชำระเงิน -> ยกเลิกออเดอร์ + คืนสต็อก, ทำเครื่องหมาย payment ที่หมดเวลาแบบ expired';
revoke all on function public.svc_expire_stale_orders() from public, anon, authenticated;
grant execute on function public.svc_expire_stale_orders() to service_role;

commit;

-- ----------------------------------------------------------------------------
-- VERIFY / DEVIATION summary (ไม่ได้แก้ DESIGN-V2.md ตามกฎ) — ดูรายละเอียด
-- ในคอมเมนต์แต่ละจุดด้านบนด้วย:
--  1. orders.order_no: ถ้า order_no เดิมมีค่าซ้ำ unique index จะสร้างไม่สำเร็จ
--     (VERIFY ก่อน deploy จริง)
--  2. system_settings.market_commission_rate, require_shop_verification,
--     auto_approve_products: คอลัมน์ที่ขาดไปจากสเปก C.3 เพิ่มแบบปลอดภัยที่สุด
--     (default ที่ไม่กระทบผู้ใช้เดิม) ต้องตรวจสอบว่าไม่ชนกับของ BE-1
--  3. legacy create_order (ของแอปเก่า) ยังทำงานได้ตามเดิมเพราะไม่ได้ถูกแก้/
--     ลบในไฟล์นี้ — การเขียน stock ของมันจะถูกบันทึกลง stock_movements
--     โดย trigger อัตโนมัติด้วย reason='direct_edit' (ไม่ใช่ order_reserve)
--     เนื่องจากฟังก์ชันเดิมไม่ได้ set GUC plk.stock_reason — เป็นผลข้างเคียง
--     ที่ยอมรับได้ตามหลัก backward-compat ของ Phase E
--  4. get_order_detail/seller_list_orders/svc_expire_stale_orders อ้างอิง
--     public.payments/public.shipments แบบป้องกันไว้ก่อนด้วย to_regclass(...)
--     เพราะตารางเหล่านั้นถูกสร้างใน migration #6/#7 (BE-3/BE-4) ซึ่งรันหลัง
--     ไฟล์นี้ตามลำดับที่ระบุใน G.1 — เมื่อรันครบทุก migration ตามลำดับแล้ว
--     จะทำงานได้ตามสเปกเต็มรูปแบบ
-- ----------------------------------------------------------------------------
