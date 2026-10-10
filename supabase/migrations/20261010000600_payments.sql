-- ============================================================================
-- Migration: payments (PromptPay QR + slip verification)
-- วันที่: 2026-10-10
-- Owner: BE-3 (supabase/DESIGN-V2.md §C.6, §E.5, §E.6, §H "BE-3")
--
-- สิ่งที่ migration นี้สร้าง
-- -------------------------
--   - public.payment_settings      ค่าตั้งค่าพร้อมเพย์/ผู้ให้บริการตรวจสลิป (แถวเดียว id=1)
--   - public.payments              รายการชำระเงิน (ออเดอร์ / เติมเงิน) ผ่าน PromptPay QR
--   - public.payment_slips         สลิปที่ผู้ใช้อัปโหลดและผลตรวจจากผู้ให้บริการ
--   - FK payments.confirmed_slip_id -> payment_slips.id (เพิ่มทีหลังเพราะอ้างกันเป็นวงกลม)
--   - public.svc_confirm_payment              (service) ยืนยันการชำระเงินแบบ idempotent
--   - public.svc_payment_begin_verify         (service) CAS pending -> verifying ก่อนตรวจสลิป
--   - public.svc_payment_set_status           (service) เปลี่ยนสถานะ payment ตรง ๆ (rollback/manual_review ฯลฯ)
--   - public.svc_payment_rollback_attempt     (service) คืนสถานะ pending และไม่นับความพยายามเมื่อ provider/เครือข่ายล่ม
--   - public.svc_payment_record_slip          (service) บันทึกผลตรวจสลิปหนึ่งรายการ
--   - public.admin_list_payments              (admin RPC)
--   - public.admin_resolve_payment            (admin RPC)
--   - RLS + column grants สำหรับตารางทั้งสามข้างต้น
--
-- Dependencies (ต้องรันไฟล์เหล่านี้ก่อน ตามลำดับเลขใน G.1):
--   #2 foundation.sql    -> schema app/private, app.current_user_id(), app.is_admin(),
--                           app.write_audit / svc_write_audit, svc_rate_limit_hit
--   #4 catalog_stock.sql -> (ไม่ได้ใช้ตรงในไฟล์นี้)
--   #5 orders_wallet_refunds.sql -> app.wallet_apply(...), public.svc_mark_order_paid(...)
-- ถ้ายังไม่มีฟังก์ชันเหล่านี้ในฐานข้อมูลจริง ไฟล์นี้จะ error ตอนสร้าง svc_confirm_payment
-- (เรียกใช้ผ่านชื่อ ไม่ได้ก๊อปปี้ logic ของแพ็กเกจอื่นมาซ้ำ — เป็น contract ตาม §H)
--
-- Idempotent: ปลอดภัยที่จะรันซ้ำได้ (create ... if not exists, drop policy/constraint if exists ก่อน create)
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1) payment_settings — ค่าตั้งค่าการรับเงินผ่านพร้อมเพย์ + ผู้ให้บริการตรวจสลิป
-- ----------------------------------------------------------------------------
create table if not exists public.payment_settings (
  id                      integer primary key check (id = 1),
  promptpay_enabled       boolean not null default false,
  promptpay_proxy_type    text null check (promptpay_proxy_type in ('phone','national_id','ewallet')),
  promptpay_proxy_value   text null,
  receiver_name           text null,
  receiver_account_last4  text[] not null default '{}',
  slip_provider           text not null default 'none' check (slip_provider in ('none','slipok','easyslip')),
  slipok_branch_id        text null,
  require_receiver_match  boolean not null default true,
  max_slip_attempts       integer not null default 5 check (max_slip_attempts between 1 and 50),
  updated_at              timestamptz not null default now(),
  updated_by              integer null references public.users(id) on delete set null
);

comment on table public.payment_settings is 'ค่าตั้งค่าการรับเงินพร้อมเพย์และผู้ให้บริการตรวจสลิป (แถวเดียว id=1) แก้ไขได้ผ่าน Edge Function admin-payment-config เท่านั้น';
comment on column public.payment_settings.promptpay_proxy_type is 'ประเภทบัญชีพร้อมเพย์ที่ใช้รับเงิน: phone/national_id/ewallet';
comment on column public.payment_settings.promptpay_proxy_value is 'เลขบัญชีพร้อมเพย์ (ตัวเลขเท่านั้น) ไม่เป็นความลับเพราะพิมพ์อยู่ใน QR ทุกใบ แต่ต้องควบคุมความถูกต้องจากฝั่งเซิร์ฟเวอร์';
comment on column public.payment_settings.receiver_account_last4 is '4 ตัวท้ายของเลขบัญชีธนาคารผู้รับเงิน (หลายบัญชีได้) ใช้จับคู่ตอนตรวจสลิป';
comment on column public.payment_settings.slip_provider is 'ผู้ให้บริการตรวจสลิปที่แอดมินเลือกใช้งาน: none/slipok/easyslip';
comment on column public.payment_settings.require_receiver_match is 'ถ้า true การตรวจสลิปที่จับคู่ผู้รับเงินไม่ได้จะถูกส่งเข้า manual_review แทนการปฏิเสธทันที';
comment on column public.payment_settings.max_slip_attempts is 'จำนวนครั้งสูงสุดที่ผู้ใช้อัปโหลดสลิปตรวจสอบได้ต่อ 1 รายการชำระเงิน';

insert into public.payment_settings (id)
values (1)
on conflict (id) do nothing;

alter table public.payment_settings enable row level security;

revoke all on public.payment_settings from public, anon, authenticated;
grant select on public.payment_settings to authenticated;

drop policy if exists payment_settings_select_admin on public.payment_settings;
create policy payment_settings_select_admin on public.payment_settings
  for select to authenticated
  using ((select app.is_admin()));

-- ----------------------------------------------------------------------------
-- 2) payments — รายการชำระเงิน (ออเดอร์ / เติมเงินเข้ากระเป๋า) ผ่าน PromptPay QR
-- ----------------------------------------------------------------------------
create table if not exists public.payments (
  id                     uuid primary key default gen_random_uuid(),
  purpose                text not null check (purpose in ('order','wallet_topup')),
  order_id               integer null references public.orders(id) on delete restrict,
  user_id                integer not null references public.users(id) on delete restrict,
  amount                 numeric(12,2) not null check (amount > 0),
  currency               text not null default 'THB' check (currency = 'THB'),
  method                 text not null default 'promptpay_qr' check (method in ('promptpay_qr')),
  status                 text not null default 'pending'
                           check (status in ('pending','verifying','manual_review','paid','rejected','expired','cancelled')),
  receiver_proxy_type    text null check (receiver_proxy_type in ('phone','national_id','ewallet')),
  receiver_proxy_value   text null,
  receiver_name          text null,
  qr_payload             text not null,
  expires_at             timestamptz not null,
  paid_at                timestamptz null,
  confirmed_by           text null check (confirmed_by in ('slip_api','admin')),
  confirmed_slip_id      uuid null,
  slip_attempts          integer not null default 0,
  idempotency_key        text null,
  admin_note             text null,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  constraint payments_order_purpose_chk check ((purpose = 'order') = (order_id is not null))
);

comment on table public.payments is 'รายการชำระเงินผ่าน PromptPay QR (สำหรับออเดอร์หรือเติมเงินเข้ากระเป๋า) สร้าง/แก้ไขโดย Edge Function เท่านั้น (service role)';
comment on column public.payments.qr_payload is 'ข้อความ EMVCo ของ QR ที่ generate ฝั่งเซิร์ฟเวอร์ (มีจำนวนเงินระบุตายตัว)';
comment on column public.payments.receiver_proxy_type is 'สำเนาค่าตั้งค่าผู้รับเงิน ณ ตอนสร้างรายการ (กันการเปลี่ยนค่าตั้งค่ากลางไม่ให้กระทบรายการที่สร้างไปแล้ว)';
comment on column public.payments.slip_attempts is 'จำนวนครั้งที่ตรวจสอบสลิปไปแล้ว (จำกัดด้วย payment_settings.max_slip_attempts)';
comment on column public.payments.idempotency_key is 'กันการสร้างรายการเติมเงินซ้ำจาก client เดียวกัน (unique ร่วมกับ user_id)';

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'payments_user_idempotency_key_key'
  ) then
    alter table public.payments
      add constraint payments_user_idempotency_key_key unique (user_id, idempotency_key);
  end if;
end $$;

create unique index if not exists payments_order_live_unique
  on public.payments (order_id)
  where status in ('pending','verifying','manual_review','paid');

create index if not exists payments_user_created_idx on public.payments (user_id, created_at desc);
create index if not exists payments_status_expires_idx on public.payments (status, expires_at);

alter table public.payments enable row level security;

revoke all on public.payments from public, anon, authenticated;
grant select on public.payments to authenticated;

drop policy if exists payments_select_own on public.payments;
create policy payments_select_own on public.payments
  for select to authenticated
  using (user_id = (select app.current_user_id()));

drop policy if exists payments_select_admin on public.payments;
create policy payments_select_admin on public.payments
  for select to authenticated
  using ((select app.is_admin()));

-- ----------------------------------------------------------------------------
-- 3) payment_slips — สลิปที่ผู้ใช้อัปโหลดและผลตรวจจากผู้ให้บริการ
-- ----------------------------------------------------------------------------
create table if not exists public.payment_slips (
  id                       uuid primary key default gen_random_uuid(),
  payment_id               uuid not null references public.payments(id) on delete cascade,
  user_id                  integer not null references public.users(id) on delete restrict,
  storage_path             text not null,
  provider                 text not null check (provider in ('slipok','easyslip','manual')),
  trans_ref                text null,
  trans_at                 timestamptz null,
  amount                   numeric(12,2) null,
  sender_name              text null,
  sender_account_masked    text null,
  receiver_name            text null,
  receiver_account_masked  text null,
  receiver_proxy_masked    text null,
  result                   text not null check (result in ('accepted','rejected','manual_review','late','error')),
  reject_code              text null,
  provider_response        jsonb null,
  created_at               timestamptz not null default now()
);

comment on table public.payment_slips is 'สลิปที่ผู้ใช้อัปโหลด (เก็บ path ใน bucket private-docs) และผลตรวจสอบจากผู้ให้บริการ (SlipOK/EasySlip) หรือ manual';
comment on column public.payment_slips.trans_ref is 'เลขอ้างอิงธุรกรรมที่ธนาคารออกให้ (normalize: trim + upper) ห้ามใช้ซ้ำข้ามออเดอร์ขณะผลเป็น accepted/manual_review/late';
comment on column public.payment_slips.provider_response is 'คำตอบดิบจาก provider แบบตัด/ปิดบังข้อมูลบัญชีเต็มแล้ว ห้ามเก็บเลขบัญชีเต็ม';

create unique index if not exists payment_slips_trans_ref_live_unique
  on public.payment_slips (trans_ref)
  where result in ('accepted','manual_review','late');

create index if not exists payment_slips_payment_idx on public.payment_slips (payment_id);
create index if not exists payment_slips_user_created_idx on public.payment_slips (user_id, created_at desc);

alter table public.payment_slips enable row level security;

revoke all on public.payment_slips from public, anon, authenticated;
grant select on public.payment_slips to authenticated;

drop policy if exists payment_slips_select_own on public.payment_slips;
create policy payment_slips_select_own on public.payment_slips
  for select to authenticated
  using (user_id = (select app.current_user_id()));

drop policy if exists payment_slips_select_admin on public.payment_slips;
create policy payment_slips_select_admin on public.payment_slips
  for select to authenticated
  using ((select app.is_admin()));

-- ----------------------------------------------------------------------------
-- 4) FK payments.confirmed_slip_id -> payment_slips.id (เพิ่มทีหลังเพราะอ้างกันเป็นวงกลม)
-- ----------------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'payments_confirmed_slip_id_fkey'
  ) then
    alter table public.payments
      add constraint payments_confirmed_slip_id_fkey
      foreign key (confirmed_slip_id) references public.payment_slips(id) on delete set null;
  end if;
end $$;

-- ============================================================================
-- Service-only functions (svc_*): เรียกได้เฉพาะ service_role (Edge Functions / cron)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- svc_payment_begin_verify: CAS pending -> verifying ก่อนเริ่มตรวจสลิป กันตรวจซ้อนกัน
-- ถ้า payment เป็น paid อยู่แล้วให้คืนแถวเดิม (idempotent, caller เช็ค status เอง)
-- ถ้าอยู่ใน verifying อยู่แล้ว (อีก request ถืออยู่) ให้ raise VERIFY_IN_PROGRESS
-- ถ้าสถานะอื่น (expired/cancelled/rejected) ยังให้บันทึกความพยายามต่อได้ (ใช้กับ path "late")
-- แต่ไม่เปลี่ยนสถานะเป็น verifying (เพราะจะไม่ยืนยันเงินให้)
-- ----------------------------------------------------------------------------
create or replace function public.svc_payment_begin_verify(p_payment_id uuid, p_user_id integer)
returns public.payments
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payment public.payments;
  v_max_attempts integer;
begin
  select max_slip_attempts into v_max_attempts from public.payment_settings where id = 1;
  v_max_attempts := coalesce(v_max_attempts, 5);

  select * into v_payment
    from public.payments
   where id = p_payment_id and user_id = p_user_id
   for update;

  if v_payment.id is null then
    raise exception using errcode = 'P0001', message = 'NOT_FOUND', detail = 'ไม่พบรายการชำระเงิน';
  end if;

  if v_payment.status = 'paid' then
    return v_payment;
  end if;

  if v_payment.slip_attempts >= v_max_attempts then
    raise exception using errcode = 'P0001', message = 'TOO_MANY_ATTEMPTS', detail = 'ตรวจสอบสลิปเกินจำนวนครั้งที่กำหนด';
  end if;

  if v_payment.status = 'verifying' then
    raise exception using errcode = 'P0001', message = 'VERIFY_IN_PROGRESS', detail = 'กำลังตรวจสอบสลิปอยู่ กรุณารอสักครู่';
  end if;

  if v_payment.status <> 'pending' then
    -- late path: ไม่ CAS เป็น verifying เพราะจะไม่ยืนยันเงินให้ แต่ยังนับความพยายาม
    update public.payments
       set slip_attempts = slip_attempts + 1, updated_at = now()
     where id = p_payment_id
     returning * into v_payment;
    return v_payment;
  end if;

  update public.payments
     set status = 'verifying', slip_attempts = slip_attempts + 1, updated_at = now()
   where id = p_payment_id and status = 'pending'
   returning * into v_payment;

  if v_payment.id is null then
    raise exception using errcode = 'P0001', message = 'VERIFY_IN_PROGRESS', detail = 'กำลังตรวจสอบสลิปอยู่ กรุณารอสักครู่';
  end if;

  return v_payment;
end;
$$;

revoke all on function public.svc_payment_begin_verify(uuid, integer) from public, anon, authenticated;
grant execute on function public.svc_payment_begin_verify(uuid, integer) to service_role;

-- ----------------------------------------------------------------------------
-- svc_payment_set_status: เปลี่ยนสถานะ payment ตรง ๆ (pending/rejected/manual_review/expired/cancelled)
-- ----------------------------------------------------------------------------
create or replace function public.svc_payment_set_status(p_payment_id uuid, p_status text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.payments
     set status = p_status, updated_at = now()
   where id = p_payment_id;
$$;

revoke all on function public.svc_payment_set_status(uuid, text) from public, anon, authenticated;
grant execute on function public.svc_payment_set_status(uuid, text) to service_role;

-- ----------------------------------------------------------------------------
-- svc_payment_rollback_attempt: ใช้เมื่อ provider/เครือข่ายล่ม (ไม่ควรนับเป็นความพยายาม)
-- คืนสถานะเป็น pending และลด slip_attempts ลง 1 (ไม่ต่ำกว่า 0)
-- ----------------------------------------------------------------------------
create or replace function public.svc_payment_rollback_attempt(p_payment_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.payments
     set status = 'pending',
         slip_attempts = greatest(slip_attempts - 1, 0),
         updated_at = now()
   where id = p_payment_id;
$$;

revoke all on function public.svc_payment_rollback_attempt(uuid) from public, anon, authenticated;
grant execute on function public.svc_payment_rollback_attempt(uuid) to service_role;

-- ----------------------------------------------------------------------------
-- svc_payment_record_slip: บันทึกผลตรวจสลิปหนึ่งรายการ
-- ถ้า trans_ref ซ้ำกับรายการที่ผลเป็น accepted/manual_review/late อยู่แล้ว (unique index)
-- จะเกิด unique_violation (sqlstate 23505) ให้ฝั่ง Edge Function จับไปแปลเป็น SLIP_REUSED
-- ----------------------------------------------------------------------------
create or replace function public.svc_payment_record_slip(
  p_payment_id              uuid,
  p_user_id                 integer,
  p_storage_path            text,
  p_provider                text,
  p_trans_ref               text,
  p_trans_at                timestamptz,
  p_amount                  numeric,
  p_sender_name             text,
  p_sender_account_masked   text,
  p_receiver_name           text,
  p_receiver_account_masked text,
  p_receiver_proxy_masked   text,
  p_result                  text,
  p_reject_code             text,
  p_provider_response       jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  insert into public.payment_slips (
    id, payment_id, user_id, storage_path, provider, trans_ref, trans_at, amount,
    sender_name, sender_account_masked, receiver_name, receiver_account_masked, receiver_proxy_masked,
    result, reject_code, provider_response
  ) values (
    gen_random_uuid(), p_payment_id, p_user_id, p_storage_path, p_provider, p_trans_ref, p_trans_at, p_amount,
    p_sender_name, p_sender_account_masked, p_receiver_name, p_receiver_account_masked, p_receiver_proxy_masked,
    p_result, p_reject_code, p_provider_response
  )
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function public.svc_payment_record_slip(
  uuid, integer, text, text, text, timestamptz, numeric, text, text, text, text, text, text, text, jsonb
) from public, anon, authenticated;
grant execute on function public.svc_payment_record_slip(
  uuid, integer, text, text, text, timestamptz, numeric, text, text, text, text, text, text, text, jsonb
) to service_role;

-- ----------------------------------------------------------------------------
-- svc_confirm_payment: ยืนยันการชำระเงิน (idempotent) — เรียกจาก payment-slip-verify (confirmed_by='slip_api')
-- หรือ admin_resolve_payment (confirmed_by='admin')
-- purpose='order'       -> เรียก public.svc_mark_order_paid(order_id, payment_id)   (contract จาก BE-2)
-- purpose='wallet_topup' -> เรียก app.wallet_apply(user_id, amount, 'credit', ...)   (contract จาก BE-2)
-- ----------------------------------------------------------------------------
create or replace function public.svc_confirm_payment(p_payment_id uuid, p_slip_id uuid, p_by text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_payment public.payments;
  v_order_status text;
begin
  select * into v_payment from public.payments where id = p_payment_id for update;

  if v_payment.id is null then
    raise exception using errcode = 'P0001', message = 'NOT_FOUND', detail = 'ไม่พบรายการชำระเงิน';
  end if;

  if v_payment.status = 'paid' then
    -- idempotent no-op: ยืนยันไปแล้ว ไม่เครดิตซ้ำ
    if v_payment.purpose = 'order' then
      select status into v_order_status from public.orders where id = v_payment.order_id;
    end if;
    return jsonb_build_object(
      'payment_id', v_payment.id,
      'status', v_payment.status,
      'order_id', v_payment.order_id,
      'order_status', v_order_status
    );
  end if;

  update public.payments
     set status = 'paid',
         paid_at = now(),
         confirmed_by = p_by,
         confirmed_slip_id = p_slip_id,
         updated_at = now()
   where id = p_payment_id
   returning * into v_payment;

  if v_payment.purpose = 'order' then
    select (public.svc_mark_order_paid(v_payment.order_id, v_payment.id)->>'status') into v_order_status;
  else
    perform app.wallet_apply(
      v_payment.user_id,
      v_payment.amount,
      'credit',
      'เติมเงินผ่านพร้อมเพย์',
      'topup',
      v_payment.id::text,
      null
    );
  end if;

  perform public.svc_write_audit(
    null, 'service', 'payment.confirmed', 'payment', v_payment.id::text,
    jsonb_build_object('purpose', v_payment.purpose, 'order_id', v_payment.order_id, 'amount', v_payment.amount, 'by', p_by),
    null
  );

  return jsonb_build_object(
    'payment_id', v_payment.id,
    'status', v_payment.status,
    'order_id', v_payment.order_id,
    'order_status', v_order_status
  );
end;
$$;

revoke all on function public.svc_confirm_payment(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.svc_confirm_payment(uuid, uuid, text) to service_role;

-- ============================================================================
-- Admin RPCs (SECURITY DEFINER, grant execute to authenticated, FORBIDDEN raised inside for non-admin)
-- ============================================================================

create or replace function public.admin_list_payments(
  p_status text default 'manual_review',
  p_limit integer default 50,
  p_offset integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if not (select app.is_admin()) then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'ไม่มีสิทธิ์เข้าถึง';
  end if;

  select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) into v_result
  from (
    select
      p.id, p.purpose, p.order_id, o.order_no, p.user_id,
      jsonb_build_object('id', u.id, 'username', u.username) as "user",
      p.amount, p.status, p.created_at, p.expires_at,
      (
        select coalesce(jsonb_agg(jsonb_build_object(
          'id', s.id, 'storage_path', s.storage_path, 'result', s.result, 'reject_code', s.reject_code,
          'trans_ref', s.trans_ref, 'amount', s.amount, 'trans_at', s.trans_at,
          'receiver_name', s.receiver_name, 'receiver_account_masked', s.receiver_account_masked,
          'created_at', s.created_at
        ) order by s.created_at desc), '[]'::jsonb)
        from public.payment_slips s where s.payment_id = p.id
      ) as slips
    from public.payments p
    join public.users u on u.id = p.user_id
    left join public.orders o on o.id = p.order_id
    where (p_status is null or p.status = p_status)
    order by p.created_at desc
    limit greatest(p_limit, 0) offset greatest(p_offset, 0)
  ) t;

  return v_result;
end;
$$;

revoke all on function public.admin_list_payments(text, integer, integer) from public, anon;
grant execute on function public.admin_list_payments(text, integer, integer) to authenticated;

create or replace function public.admin_resolve_payment(
  p_payment_id uuid,
  p_decision text,
  p_note text default null,
  p_credit_wallet_if_late boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin_id integer;
  v_payment public.payments;
  v_order_status text;
  v_result jsonb;
begin
  if not (select app.is_admin()) then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'ไม่มีสิทธิ์เข้าถึง';
  end if;
  v_admin_id := (select app.current_user_id());

  if p_decision not in ('approve','reject') then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'ค่า decision ไม่ถูกต้อง';
  end if;

  select * into v_payment from public.payments where id = p_payment_id for update;
  if v_payment.id is null then
    raise exception using errcode = 'P0001', message = 'NOT_FOUND', detail = 'ไม่พบรายการชำระเงิน';
  end if;

  if p_decision = 'reject' then
    update public.payments
       set status = 'rejected', admin_note = p_note, updated_at = now()
     where id = p_payment_id;

    perform public.svc_write_audit(
      v_admin_id, 'admin', 'payment.resolved_reject', 'payment', p_payment_id::text,
      jsonb_build_object('note', p_note), null
    );

    return jsonb_build_object('payment_id', p_payment_id, 'status', 'rejected', 'order_status', null);
  end if;

  -- approve
  if v_payment.purpose = 'order' then
    select status into v_order_status from public.orders where id = v_payment.order_id;
  end if;

  if v_payment.purpose = 'order' and v_order_status is distinct from 'awaiting_payment' and v_payment.status <> 'paid' then
    -- ออเดอร์ไม่อยู่ในสถานะรอชำระเงินแล้ว (เช่นถูกยกเลิก/หมดอายุไปแล้ว) = กรณี "late"
    if not p_credit_wallet_if_late then
      raise exception using errcode = 'P0001', message = 'LATE_PAYMENT_REVIEW', detail = 'ออเดอร์หมดเวลาชำระเงินไปแล้ว ต้องยืนยันการเติมเงินคืนกระเป๋าด้วย p_credit_wallet_if_late';
    end if;
    perform app.wallet_apply(
      v_payment.user_id, v_payment.amount, 'credit', 'คืนเงินกรณีชำระเงินล่าช้าหลังออเดอร์ถูกยกเลิก',
      'topup', v_payment.id::text, v_admin_id
    );
    update public.payments
       set status = 'paid', paid_at = now(), confirmed_by = 'admin', admin_note = p_note, updated_at = now()
     where id = p_payment_id;

    perform public.svc_write_audit(
      v_admin_id, 'admin', 'payment.resolved_late_credit', 'payment', p_payment_id::text,
      jsonb_build_object('note', p_note, 'amount', v_payment.amount), null
    );

    return jsonb_build_object('payment_id', p_payment_id, 'status', 'paid', 'order_status', v_order_status);
  end if;

  v_result := public.svc_confirm_payment(p_payment_id, v_payment.confirmed_slip_id, 'admin');

  perform public.svc_write_audit(
    v_admin_id, 'admin', 'payment.resolved_approve', 'payment', p_payment_id::text,
    jsonb_build_object('note', p_note), null
  );

  return v_result;
end;
$$;

revoke all on function public.admin_resolve_payment(uuid, text, text, boolean) from public, anon;
grant execute on function public.admin_resolve_payment(uuid, text, text, boolean) to authenticated;

commit;

-- ----------------------------------------------------------------------------
-- Acceptance notes (ตรวจเองตามเกณฑ์ §H "BE-3"; ไม่ได้รันอัตโนมัติ)
-- ----------------------------------------------------------------------------
-- * unique trans_ref บังคับที่ระดับ DB (payment_slips_trans_ref_live_unique) — กันใช้สลิปซ้ำข้ามออเดอร์
-- * CAS pending -> verifying ใน svc_payment_begin_verify กัน verify ซ้อนกัน (row lock + WHERE status='pending')
-- * svc_confirm_payment idempotent: ถ้า status='paid' อยู่แล้วคืนผลเดิม ไม่เครดิตซ้ำ
-- * secret (slip provider API key) ไม่ได้เก็บในไฟล์นี้ — ใช้ Vault wrappers จาก migration #2 (BE-1) ผ่าน
--   _shared/secrets.ts เท่านั้น ชื่อ secret: plk.slip.slipok.api_key / plk.slip.easyslip.api_key
-- ----------------------------------------------------------------------------
