-- ============================================================================
-- Migration: account_deletion (BE-9) — ลบบัญชี: request -> admin approve -> anonymize
-- Owner: BE-9 (backend-dev)  วันที่: 2026-10-18
-- เอกสารอ้างอิง: docs/PORT-V3-PLAN.md §0 (กติกา 1-6), §1, §3.6, §5 (BE-9), §8
-- ดัดแปลงจาก V3 20261013000300_account_deletion.sql + V3-REVIEW-FIXES.md B1
--
-- หลักการ:
--   * แถว public.users คงไว้ (FK ของออเดอร์/การเงิน/audit) แต่ลบ PII, level='user', status='deleted'
--   * ก่อนอนุมัติ/ยื่นคำขอ ต้องไม่มีรายการค้าง: ออเดอร์ที่ยังไม่จบ (ทั้งผู้ซื้อและร้าน), เงินพักในบัญชีโรงเรียน (held),
--     payout ที่ยัง pending/processing/failed/awaiting_account, คำขอคืนสินค้าที่เปิดอยู่, การชำระเงินที่รอ, ร้านที่เปิด/รออนุมัติ
--   * ปกปิด/ลบ: user_bank_accounts, push_tokens, notification_outbox, inbox ของผู้ใช้, อุปกรณ์ที่เชื่อถือ (+label),
--     step-up/challenge (มีอีเมล), shop_followers, ที่อยู่จัดส่ง, ข้อความตั๋ว, raw response การชำระเงิน, PII ของร้าน
--   * คงไว้: orders, payments, payouts, audit_log, user_consents, pickup_codes/events (หลักฐานทางการเงิน/กฎหมาย/การปฏิบัติงาน)
--   * auth.users และไฟล์ใน storage ถูกลบโดย Edge Function admin-account-cleanup (service role)
--   * identity: ใช้ app.require_user() / app.require_admin() เท่านั้น; ผู้ใช้เป้าหมายใช้ p_target_user_id
--   * error แบบ D5: MESSAGE = ข้อความไทย, DETAIL = รหัสเครื่อง
--
-- Idempotent: รันซ้ำได้ (create or replace / if not exists / drop-then-create trigger)
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1) public.users: deleted_at + status 'deleted' + trigger กันฟื้นสถานะ
-- ----------------------------------------------------------------------------

alter table public.users
  add column if not exists deleted_at timestamptz null;

comment on column public.users.deleted_at is 'เวลาที่บัญชีถูกลบ (anonymize) ตามคำขอเจ้าของข้อมูล — NULL = ยังไม่ถูกลบ';

alter table public.users drop constraint if exists users_status_chk;
alter table public.users add constraint users_status_chk
  check (status in ('active', 'suspended', 'deleted'));

comment on column public.users.status is 'สถานะผู้ใช้: active (ใช้งานได้) / suspended (ถูกระงับ) / deleted (ลบบัญชีแล้ว ไม่สามารถกลับมาใช้งานได้)';

create or replace function app.users_block_deleted_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.status = 'deleted' and new.status is distinct from 'deleted' then
    raise exception using errcode = 'P0001', message = 'บัญชีที่ลบแล้วไม่สามารถเปิดใช้งานอีกได้', detail = 'INVALID_STATE';
  end if;
  return new;
end;
$$;

comment on function app.users_block_deleted_change() is
  'Trigger BEFORE UPDATE ON users: ห้ามเปลี่ยนสถานะของบัญชีที่ลบแล้วกลับเป็นอย่างอื่น (รวม admin_set_user_status)';

drop trigger if exists users_block_deleted_change on public.users;
create trigger users_block_deleted_change
before update on public.users
for each row execute function app.users_block_deleted_change();

-- ----------------------------------------------------------------------------
-- 2) public.account_deletion_requests — RPC-only (RLS เปิด, ไม่มี policy, ไม่มีสิทธิ์ client)
-- ----------------------------------------------------------------------------

create table if not exists public.account_deletion_requests (
  id uuid primary key default gen_random_uuid(),
  user_id integer not null references public.users(id),
  auth_user_id uuid null,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  reason text null check (reason is null or char_length(reason) <= 500),
  blockers jsonb not null default '[]'::jsonb,
  requested_at timestamptz not null default now(),
  decided_by integer null references public.users(id),
  decided_at timestamptz null,
  admin_note text null check (admin_note is null or char_length(admin_note) <= 1000),
  anonymized_at timestamptz null,
  cleanup_done_at timestamptz null
);

create unique index if not exists account_deletion_requests_one_pending_idx
  on public.account_deletion_requests (user_id) where status = 'pending';

create index if not exists account_deletion_requests_user_idx
  on public.account_deletion_requests (user_id, requested_at desc);

comment on table public.account_deletion_requests is
  'คำขอลบบัญชี (request -> admin approve -> anonymize) — เขียนและอ่านผ่าน RPC เท่านั้น';
comment on column public.account_deletion_requests.auth_user_id is
  'snapshot ของ auth.users.id ตอนยื่น/อนุมัติ (ใช้ตอน cleanup เพราะ users.auth_user_id จะถูกเคลียร์)';
comment on column public.account_deletion_requests.blockers is
  'ข้อความแจ้งเตือนที่บันทึกตอนยื่นคำขอ (ไม่ขัดขวาง) — คำขอที่รอดำเนินการแอดมินจะเห็นรายการขัดขวางแบบ live';
comment on column public.account_deletion_requests.cleanup_done_at is
  'เวลาที่ Edge admin-account-cleanup ลบไฟล์และ auth.users เสร็จ — NULL = ต้องลองอีกครั้ง';

alter table public.account_deletion_requests enable row level security;
revoke all on table public.account_deletion_requests from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 3) app.deletion_blockers (internal) — รายการที่ขัดขวางการลบ (live)
--    code: ACTIVE_ORDERS | HELD_ESCROW | PENDING_PAYOUT | OPEN_RETURN | PENDING_PAYMENT | SHOP_ACTIVE
--    "ร้าน" ของผู้ใช้ผูกกับคำสั่งซื้อด้วย orders.seller_username = users.username
-- ----------------------------------------------------------------------------

create or replace function app.deletion_blockers(p_target_user_id integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_username text;
  v_result jsonb := '[]'::jsonb;
  v_n integer;
begin
  select u.username::text into v_username
  from public.users u where u.id = p_target_user_id;

  select count(*) into v_n
  from public.orders o
  where (o.user_id = p_target_user_id or (v_username is not null and o.seller_username = v_username))
    and o.status not in ('completed', 'cancelled');
  if v_n > 0 then
    v_result := v_result || jsonb_build_array(jsonb_build_object(
      'code', 'ACTIVE_ORDERS',
      'text', 'มีคำสั่งซื้อที่ยังไม่เสร็จสิ้น ' || v_n || ' รายการ'
    ));
  end if;

  select count(*) into v_n
  from public.orders o
  where (o.user_id = p_target_user_id or (v_username is not null and o.seller_username = v_username))
    and o.escrow_status = 'held';
  if v_n > 0 then
    v_result := v_result || jsonb_build_array(jsonb_build_object(
      'code', 'HELD_ESCROW',
      'text', 'มีเงินที่ยังพักอยู่ในบัญชีโรงเรียนของคำสั่งซื้อ ' || v_n || ' รายการ'
    ));
  end if;

  select count(*) into v_n
  from public.payouts po
  where po.recipient_user_id = p_target_user_id
    and po.status in ('awaiting_account', 'pending', 'processing', 'failed');
  if v_n > 0 then
    v_result := v_result || jsonb_build_array(jsonb_build_object(
      'code', 'PENDING_PAYOUT',
      'text', 'มีรายการจ่ายเงิน/คืนเงินที่ยังไม่สำเร็จ ' || v_n || ' รายการ'
    ));
  end if;

  select
    (select count(*) from public.orders o
      where (o.user_id = p_target_user_id or (v_username is not null and o.seller_username = v_username))
        and o.return_status = 'open')
    +
    (select count(*) from public.tickets t
      where t.user_id = p_target_user_id and t.type = 'return' and t.status in ('open', 'in_progress'))
  into v_n;
  if v_n > 0 then
    v_result := v_result || jsonb_build_array(jsonb_build_object(
      'code', 'OPEN_RETURN',
      'text', 'มีคำขอคืนสินค้าที่ยังเปิดอยู่ ' || v_n || ' รายการ'
    ));
  end if;

  -- ยอดหักจากการจ่ายเงินร้าน (clawback) ที่ยังไม่หมด: ร้านยังเป็นหนี้โรงเรียนอยู่
  select count(*) into v_n
  from public.payout_adjustments a
  where a.seller_user_id = p_target_user_id and a.status = 'open' and a.remaining > 0;
  if v_n > 0 then
    v_result := v_result || jsonb_build_array(jsonb_build_object(
      'code', 'OPEN_CLAWBACK',
      'text', 'มียอดหักจากการจ่ายเงินร้านที่ยังไม่หมด ' || v_n || ' รายการ'
    ));
  end if;

  select count(*) into v_n
  from public.payments p
  where p.user_id = p_target_user_id and p.status = 'pending';
  if v_n > 0 then
    v_result := v_result || jsonb_build_array(jsonb_build_object(
      'code', 'PENDING_PAYMENT',
      'text', 'มีรายการชำระเงินที่ยังรอดำเนินการ ' || v_n || ' รายการ'
    ));
  end if;

  if exists (
    select 1 from public.shops s
    where s.user_id = p_target_user_id and s.status in ('approved', 'pending')
  ) then
    v_result := v_result || jsonb_build_array(jsonb_build_object(
      'code', 'SHOP_ACTIVE',
      'text', 'มีร้านค้าที่เปิดอยู่หรือรออนุมัติ'
    ));
  end if;

  return v_result;
end;
$$;

comment on function app.deletion_blockers(integer) is
  'รายการที่ขัดขวางการลบบัญชี (internal) — ออเดอร์ค้าง/เงินพัก/payout ค้าง/คืนสินค้าเปิด/หนี้ clawback ค้าง/ชำระเงินค้าง/ร้านเปิดอยู่';

-- โยน error ตามลำดับ: DELETION_BLOCKED (รายการการเงิน/ออเดอร์) ก่อน SHOP_ACTIVE
create or replace function app.assert_no_deletion_blockers(p_target_user_id integer)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_blockers jsonb := app.deletion_blockers(p_target_user_id);
  v_detail text;
begin
  select string_agg(b ->> 'text', ' · ') into v_detail
  from jsonb_array_elements(v_blockers) b
  where b ->> 'code' <> 'SHOP_ACTIVE';

  if v_detail is not null then
    raise exception using errcode = 'P0001',
      message = 'ยังลบบัญชีไม่ได้ เพราะ ' || v_detail,
      detail = 'DELETION_BLOCKED';
  end if;

  if exists (select 1 from jsonb_array_elements(v_blockers) b where b ->> 'code' = 'SHOP_ACTIVE') then
    raise exception using errcode = 'P0001',
      message = 'ต้องปิดร้านค้าที่เปิดอยู่หรือรออนุมัติก่อนลบบัญชี',
      detail = 'SHOP_ACTIVE';
  end if;
end;
$$;

comment on function app.assert_no_deletion_blockers(integer) is
  'โยน DELETION_BLOCKED / SHOP_ACTIVE ถ้ามีรายการขัดขวางการลบ (internal)';

-- ----------------------------------------------------------------------------
-- 4) app.anonymize_user (internal) — ปกปิด PII (V3 B1 + ปรับตาม escrow)
--    ไม่ลบแถว users/orders/payments/payouts/tickets/audit/user_consents
-- ----------------------------------------------------------------------------

create or replace function app.anonymize_user(p_target_user_id integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_auth uuid;
  v_username text;
  v_shop_set text := '';
  v_col record;
begin
  select u.auth_user_id, u.username::text into v_auth, v_username
  from public.users u where u.id = p_target_user_id for update;

  if not found then
    raise exception using errcode = 'P0002', message = 'ไม่พบผู้ใช้', detail = 'NOT_FOUND';
  end if;

  -- 1) users: ลบ PII, ถอดสิทธิ์เจ้าหน้าที่/แอดมิน (level = 'user'), ตั้ง status = 'deleted' (แถวยังอยู่เพื่อ FK)
  update public.users set
    level = 'user',
    username = 'deleted-' || p_target_user_id::text,
    email = null,
    email_verified_at = null,
    legacy_needs_email = false,
    first_name = null,
    last_name = null,
    phone = null,
    avatar_url = null,
    address = null,
    house_number = null,
    village = null,
    soi = null,
    road = null,
    sub_district = null,
    district = null,
    province = null,
    postal_code = null,
    password_hash = null,
    auth_user_id = null,
    status = 'deleted',
    deleted_at = now()
  where id = p_target_user_id;

  -- 2) orders: ที่อยู่จัดส่ง (ยอด/รายการสินค้า/สถานะคงไว้)
  update public.orders set shipping_address = '[ลบตามคำขอเจ้าของข้อมูล]'
  where user_id = p_target_user_id;

  -- 2b) ชื่อผู้ใช้เดิมเป็นคีย์ความเป็นเจ้าของ (products.added_by / orders.seller_username, app.current_username())
  --     ต้องย้ายออกจากชื่อเดิม มิฉะนั้นผู้ที่สมัครใช้ชื่อเดิมภายหลังจะเข้าถึงสินค้า/คำสั่งซื้อของผู้ขายเดิมได้
  --     สินค้าถูกซ่อน (status 'ปฏิเสธ') เพราะร้านของผู้ขายถูกปิดแล้ว (ร้านเปิดอยู่ถูกบล็อกไว้ก่อนอนุมัติ)
  if v_username is not null then
    update public.products
       set added_by = 'deleted-' || p_target_user_id::text, status = 'ปฏิเสธ'
     where added_by = v_username;

    update public.orders
       set seller_username = 'deleted-' || p_target_user_id::text
     where seller_username = v_username;
  end if;

  -- 3) payments: ข้อมูลตอบกลับจากผู้ให้บริการชำระเงิน (อาจมีชื่อผู้โอน) — ไม่ลบแถว
  update public.payments set raw_last_response = null
  where user_id = p_target_user_id;

  -- 4) tickets: ข้อความแจ้งปัญหา (ตั๋วที่เปิดอยู่ถูกบล็อกไว้แล้ว ยกเว้นประเภทอื่น)
  update public.tickets
     set subject = '[ลบ]', message = '[ลบตามคำขอเจ้าของข้อมูล]', admin_note = null
   where user_id = p_target_user_id;

  -- 5) ข้อมูลส่วนตัวที่ไม่จำเป็นต่อการบัญชี
  delete from public.user_bank_accounts where user_id = p_target_user_id;
  delete from public.push_tokens where user_id = p_target_user_id;
  delete from public.notification_outbox where user_id = p_target_user_id;
  delete from public.inbox_reads where user_id = p_target_user_id;
  delete from public.inbox_messages where user_id = p_target_user_id;
  if to_regclass('public.shop_followers') is not null then
    delete from public.shop_followers where user_id = p_target_user_id;
  end if;
  -- แชท AI (ข้อความลบตามเซสชันด้วย cascade) และโควตาการใช้งานรายวัน
  delete from public.ai_chat_sessions where user_id = p_target_user_id;
  delete from public.ai_usage_daily where user_id = p_target_user_id;

  -- 5b) หลักฐานการยินยอม: คงแถวไว้ (ยืนยันการยอมรับ) แต่ลบ IP / User-Agent (PDPA)
  update public.user_consents set ip = null, user_agent = null
  where user_id = p_target_user_id;

  -- 5c) รีวิวสินค้า: ลบข้อความและรูป (ไฟล์รูปใน public-media/<uid>/reviews/ ลบโดย admin-account-cleanup)
  --     คงแถวเป็นสถานะ deleted เพื่อไม่ให้ค่าเฉลี่ยร้าน/สินค้าเปลี่ยนแบบไม่ตั้งใจ
  update public.product_reviews
     set comment = null, photo_paths = '{}', status = 'deleted'
   where user_id = p_target_user_id;

  -- 6) อุปกรณ์ที่เชื่อถือ / step-up / challenge (challenge เก็บอีเมลเป็นข้อความ)
  perform public.svc_trusted_device_revoke_all(p_target_user_id);
  update private.trusted_devices set label = null where user_id = p_target_user_id;
  delete from private.step_up_grants where user_id = p_target_user_id;
  if v_auth is not null then
    delete from private.auth_challenges where auth_user_id = v_auth;
  end if;

  -- 7) ร้านค้าของผู้ใช้ (B1): ชื่อร้าน + คอลัมน์ข้อมูลส่วนตัวที่มีอยู่จริง
  --    nullable -> null; NOT NULL -> ค่าว่างตามชนิด (text = '', ตัวเลข = 0)
  --    ไม่แตะ shops.reason: trigger audit_shops จะคัดลอก reason ลง audit_log
  --    ไม่แตะ status: ร้านที่เปิดอยู่ถูกบล็อกไว้แล้ว
  for v_col in
    select c.column_name::text as column_name, c.is_nullable::text as is_nullable, c.data_type::text as data_type
    from information_schema.columns c
    where c.table_schema = 'public' and c.table_name = 'shops'
      and c.column_name::text = any (array[
        'description', 'address', 'age', 'member_count', 'id_card_url', 'farmer_registration_url', 'selfie_url'
      ])
  loop
    if v_col.is_nullable = 'YES' then
      v_shop_set := v_shop_set || ', ' || quote_ident(v_col.column_name) || ' = null';
    elsif v_col.data_type in ('text', 'character varying', 'character') then
      v_shop_set := v_shop_set || ', ' || quote_ident(v_col.column_name) || ' = ' || quote_literal('');
    elsif v_col.data_type in ('integer', 'bigint', 'smallint', 'numeric') then
      v_shop_set := v_shop_set || ', ' || quote_ident(v_col.column_name) || ' = 0';
    end if;
  end loop;

  execute 'update public.shops set shop_name = $1' || v_shop_set || ' where user_id = $2'
    using 'ร้านที่ถูกลบ', p_target_user_id;

  -- 8) คงไว้: orders, payments, payouts, tickets (โครงสร้าง), audit_log, user_consents (ไม่มี ip/ua), pickup_codes/events
end;
$$;

comment on function app.anonymize_user(integer) is
  'ปกปิดข้อมูลส่วนบุคคลของผู้ใช้ (internal) — ไม่ลบแถว users/orders/payments/payouts/audit/user_consents';

-- ----------------------------------------------------------------------------
-- 5) RPC: ผู้ใช้ (client)
-- ----------------------------------------------------------------------------

create or replace function public.request_account_deletion(p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid integer;
  v_reason text;
  v_auth uuid;
  v_id uuid;
begin
  v_uid := app.require_user();

  v_reason := nullif(btrim(coalesce(p_reason, '')), '');
  if v_reason is not null and char_length(v_reason) > 500 then
    raise exception using errcode = 'P0001', message = 'เหตุผลยาวเกิน 500 ตัวอักษร', detail = 'VALIDATION_ERROR';
  end if;

  if exists (
    select 1 from public.account_deletion_requests r
    where r.user_id = v_uid and r.status = 'pending'
  ) then
    raise exception using errcode = 'P0001', message = 'มีคำขอลบบัญชีที่รอดำเนินการอยู่แล้ว', detail = 'DELETION_PENDING';
  end if;

  perform app.assert_no_deletion_blockers(v_uid);

  select u.auth_user_id into v_auth from public.users u where u.id = v_uid;

  insert into public.account_deletion_requests (user_id, auth_user_id, reason)
  values (v_uid, v_auth, v_reason)
  returning id into v_id;

  perform app.write_audit(v_uid, 'user', 'account.deletion_requested', 'account_deletion_request', v_id::text,
    '{}'::jsonb, null);

  return jsonb_build_object(
    'request_id', v_id,
    'status', 'pending',
    'warnings', jsonb_build_array(
      'ข้อมูลคำสั่งซื้อ การชำระเงิน และหลักฐานทางบัญชีจะถูกเก็บไว้ตามกฎหมาย โดยปกปิดข้อมูลส่วนบุคคลที่ไม่จำเป็น'
    )
  );
end;
$$;

comment on function public.request_account_deletion(text) is
  'ยื่นคำขอลบบัญชี (รอแอดมินอนุมัติ) — ติดขัดด้วยออเดอร์ค้าง เงินพัก payout ค้าง คืนสินค้าเปิด การชำระเงินค้าง หรือร้านที่เปิดอยู่';

create or replace function public.cancel_account_deletion_request()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid integer;
  v_id uuid;
begin
  v_uid := app.require_user();

  update public.account_deletion_requests
     set status = 'cancelled'
   where user_id = v_uid and status = 'pending'
  returning id into v_id;

  if v_id is null then
    raise exception using errcode = 'P0001', message = 'ไม่พบคำขอลบบัญชีที่รอดำเนินการ', detail = 'NOT_FOUND';
  end if;

  perform app.write_audit(v_uid, 'user', 'account.deletion_cancelled', 'account_deletion_request', v_id::text,
    '{}'::jsonb, null);

  return jsonb_build_object('status', 'cancelled');
end;
$$;

comment on function public.cancel_account_deletion_request() is 'ยกเลิกคำขอลบบัญชีที่รอดำเนินการของผู้เรียก';

create or replace function public.get_my_deletion_request()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid integer;
  v_result jsonb;
begin
  v_uid := app.require_user();

  select jsonb_build_object(
    'id', r.id,
    'status', r.status,
    'reason', r.reason,
    'requested_at', r.requested_at,
    'decided_at', r.decided_at,
    'admin_note', r.admin_note
  )
  into v_result
  from public.account_deletion_requests r
  where r.user_id = v_uid
  order by r.requested_at desc, r.id desc
  limit 1;

  return v_result;
end;
$$;

comment on function public.get_my_deletion_request() is 'คำขอลบบัญชีล่าสุดของผู้เรียก (หรือ null)';

-- ----------------------------------------------------------------------------
-- 6) RPC: แอดมิน (client)
-- ----------------------------------------------------------------------------

create or replace function public.admin_list_deletion_requests(
  p_status text default 'pending',
  p_limit integer default 50,
  p_offset integer default 0
) returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limit integer;
  v_offset integer;
  v_result jsonb;
begin
  perform app.require_admin();

  if p_status is not null and p_status not in ('pending', 'approved', 'rejected', 'cancelled') then
    raise exception using errcode = 'P0001', message = 'สถานะคำขอไม่ถูกต้อง', detail = 'VALIDATION_ERROR';
  end if;

  v_limit := least(greatest(coalesce(p_limit, 50), 1), 200);
  v_offset := greatest(coalesce(p_offset, 0), 0);

  select coalesce(jsonb_agg(x.j order by x.requested_at desc, x.id desc), '[]'::jsonb)
  into v_result
  from (
    select
      r.id,
      r.requested_at,
      jsonb_build_object(
        'id', r.id,
        'status', r.status,
        'reason', r.reason,
        'requested_at', r.requested_at,
        'decided_at', r.decided_at,
        'admin_note', r.admin_note,
        'anonymized_at', r.anonymized_at,
        'cleanup_done_at', r.cleanup_done_at,
        'user', jsonb_build_object(
          'id', u.id,
          'username', u.username,
          'first_name', u.first_name,
          'last_name', u.last_name,
          'email', u.email
        ),
        'blockers', case
          when r.status = 'pending' then app.deletion_blockers(r.user_id)
          else r.blockers
        end
      ) as j
    from public.account_deletion_requests r
    join public.users u on u.id = r.user_id
    where p_status is null or r.status = p_status
    order by r.requested_at desc, r.id desc
    limit v_limit offset v_offset
  ) x;

  return v_result;
end;
$$;

comment on function public.admin_list_deletion_requests(text, integer, integer) is
  'รายการคำขอลบบัญชี (แอดมิน) — รายการที่รอดำเนินการจะตรวจ blockers แบบ live';

create or replace function public.admin_process_deletion(
  p_request_id uuid,
  p_decision text,
  p_note text default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin integer;
  v_req public.account_deletion_requests%rowtype;
  v_note text;
  v_auth uuid;
begin
  perform app.require_admin();
  v_admin := app.current_user_id();

  if p_decision is null or p_decision not in ('approve', 'reject') then
    raise exception using errcode = 'P0001', message = 'การตัดสินใจไม่ถูกต้อง (approve / reject)', detail = 'VALIDATION_ERROR';
  end if;

  v_note := nullif(btrim(coalesce(p_note, '')), '');
  if v_note is not null and char_length(v_note) > 1000 then
    raise exception using errcode = 'P0001', message = 'หมายเหตุยาวเกิน 1000 ตัวอักษร', detail = 'VALIDATION_ERROR';
  end if;

  select * into v_req
  from public.account_deletion_requests r
  where r.id = p_request_id
  for update;

  if not found then
    raise exception using errcode = 'P0001', message = 'ไม่พบคำขอลบบัญชี', detail = 'NOT_FOUND';
  end if;

  if v_req.status <> 'pending' then
    raise exception using errcode = 'P0001', message = 'คำขอนี้ได้รับการตัดสินใจแล้ว', detail = 'INVALID_STATE';
  end if;

  if p_decision = 'reject' then
    if v_note is null then
      raise exception using errcode = 'P0001', message = 'กรุณาระบุเหตุผลในการไม่อนุมัติ', detail = 'VALIDATION_ERROR';
    end if;

    update public.account_deletion_requests
       set status = 'rejected', decided_by = v_admin, decided_at = now(), admin_note = v_note
     where id = p_request_id;

    perform app.write_audit(v_admin, 'admin', 'account.deletion_rejected', 'account_deletion_request', p_request_id::text,
      jsonb_build_object('user_id', v_req.user_id), null);

    return jsonb_build_object('request_id', p_request_id, 'status', 'rejected');
  end if;

  -- approve
  if v_req.user_id = v_admin then
    raise exception using errcode = 'P0001', message = 'ผู้ดูแลระบบไม่สามารถอนุมัติคำขอลบบัญชีของตนเองได้', detail = 'CANNOT_APPROVE_SELF';
  end if;

  perform app.assert_no_deletion_blockers(v_req.user_id);

  select u.auth_user_id into v_auth from public.users u where u.id = v_req.user_id;
  v_auth := coalesce(v_auth, v_req.auth_user_id);

  if v_auth is not null then
    perform public.svc_revoke_user_sessions(v_auth);
  end if;

  perform app.anonymize_user(v_req.user_id);

  update public.account_deletion_requests
     set status = 'approved',
         decided_by = v_admin,
         decided_at = now(),
         admin_note = v_note,
         anonymized_at = now(),
         auth_user_id = v_auth
   where id = p_request_id;

  perform app.write_audit(v_admin, 'admin', 'account.deleted', 'user', v_req.user_id::text,
    jsonb_build_object('request_id', p_request_id), null);

  return jsonb_build_object(
    'request_id', p_request_id,
    'status', 'approved',
    'cleanup_pending', true
  );
end;
$$;

comment on function public.admin_process_deletion(uuid, text, text) is
  'อนุมัติ (ปกปิดข้อมูลส่วนบุคคล) หรือไม่อนุมัติคำขอลบบัญชี — หลังอนุมัติให้เรียก Edge admin-account-cleanup เพื่อลบไฟล์และ auth.users';

-- ----------------------------------------------------------------------------
-- 7) svc_ (service role เท่านั้น): Edge admin-account-cleanup
-- ----------------------------------------------------------------------------

create or replace function public.svc_mark_deletion_cleanup_done(p_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_at timestamptz;
begin
  update public.account_deletion_requests
     set cleanup_done_at = coalesce(cleanup_done_at, now())
   where id = p_request_id and status = 'approved'
  returning cleanup_done_at into v_at;

  if v_at is null then
    raise exception using errcode = 'P0001', message = 'ไม่พบคำขอลบบัญชีที่อนุมัติแล้ว', detail = 'NOT_FOUND';
  end if;

  return jsonb_build_object('request_id', p_request_id, 'cleanup_done_at', v_at);
end;
$$;

comment on function public.svc_mark_deletion_cleanup_done(uuid) is
  'บันทึกว่าการลบไฟล์และ auth.users ของคำขอนี้เสร็จแล้ว (service role เท่านั้น)';

-- ----------------------------------------------------------------------------
-- 8) Grants
-- ----------------------------------------------------------------------------

revoke all on function app.users_block_deleted_change() from public, anon, authenticated;
revoke all on function app.deletion_blockers(integer) from public, anon, authenticated;
revoke all on function app.assert_no_deletion_blockers(integer) from public, anon, authenticated;
revoke all on function app.anonymize_user(integer) from public, anon, authenticated;

revoke all on function public.request_account_deletion(text) from public, anon;
grant execute on function public.request_account_deletion(text) to authenticated;

revoke all on function public.cancel_account_deletion_request() from public, anon;
grant execute on function public.cancel_account_deletion_request() to authenticated;

revoke all on function public.get_my_deletion_request() from public, anon;
grant execute on function public.get_my_deletion_request() to authenticated;

revoke all on function public.admin_list_deletion_requests(text, integer, integer) from public, anon;
grant execute on function public.admin_list_deletion_requests(text, integer, integer) to authenticated;

revoke all on function public.admin_process_deletion(uuid, text, text) from public, anon;
grant execute on function public.admin_process_deletion(uuid, text, text) to authenticated;

revoke all on function public.svc_mark_deletion_cleanup_done(uuid) from public, anon, authenticated;
grant execute on function public.svc_mark_deletion_cleanup_done(uuid) to service_role;

-- ----------------------------------------------------------------------------
-- 9) ทะเบียน RPC ที่ client เรียกได้ (BE-0 registry)
-- ----------------------------------------------------------------------------

select app.register_client_rpc('public.request_account_deletion(text)', p_anon_ok => false, p_supersedes => null);
select app.register_client_rpc('public.cancel_account_deletion_request()', p_anon_ok => false, p_supersedes => null);
select app.register_client_rpc('public.get_my_deletion_request()', p_anon_ok => false, p_supersedes => null);
select app.register_client_rpc('public.admin_list_deletion_requests(text,integer,integer)', p_anon_ok => false, p_supersedes => null);
select app.register_client_rpc('public.admin_process_deletion(uuid,text,text)', p_anon_ok => false, p_supersedes => null);

commit;
