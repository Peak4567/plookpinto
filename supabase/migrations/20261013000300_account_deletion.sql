-- ============================================================================
-- Migration: account_deletion (V3 M3)
-- Package: BE-2 (Legal, consent, account deletion)
-- วันที่: 2026-10-13
--
-- ลบบัญชีแบบ request -> admin approve -> anonymize (soft delete) ตาม
-- DESIGN-V3.md ส่วน A4, B.5, C.2
--   * แถว public.users คงไว้ (FK ของออเดอร์/การเงิน/audit) แต่ลบ PII และตั้ง status='deleted'
--   * ออเดอร์ การชำระเงิน กระเป๋าเงิน คำขอคืนเงิน audit และ user_consents คงไว้ (เฉพาะ PII ถูกปกปิด)
--   * auth.users และไฟล์ใน storage ถูกลบโดย Edge Function admin-account-cleanup
--   * ระยะเวลาเก็บรักษาเป็นการตัดสินใจทางกฎหมาย (ดู DESIGN-V3.md ส่วน I)
--
-- ต้องรันหลัง M2 (legal_consent). Migration นี้ปลอดภัยที่จะรันซ้ำได้ (idempotent)
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1) public.users: deleted_at + status 'deleted'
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
    raise exception using errcode = 'P0001', message = 'INVALID_STATE',
      detail = 'บัญชีที่ลบแล้วไม่สามารถเปิดใช้งานอีกได้';
  end if;
  return new;
end;
$$;

comment on function app.users_block_deleted_change() is
  'Trigger BEFORE UPDATE ON users: ห้ามเปลี่ยนสถานะของบัญชีที่ลบแล้วกลับเป็นอย่างอื่น';

drop trigger if exists users_block_deleted_change on public.users;
create trigger users_block_deleted_change
before update on public.users
for each row execute function app.users_block_deleted_change();

-- ----------------------------------------------------------------------------
-- 2) public.account_deletion_requests (B.5)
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
  'คำขอลบบัญชี (request -> admin approve -> anonymize) — เขียนผ่าน RPC เท่านั้น';
comment on column public.account_deletion_requests.auth_user_id is 'snapshot ของ auth.users.id ตอนยื่นคำขอ (ใช้ตอน cleanup เพราะ users.auth_user_id จะถูกเคลียร์)';
comment on column public.account_deletion_requests.blockers is 'snapshot ของรายการที่บันทึกไว้ตอนยื่นคำขอ (ข้อมูลเตือนที่ไม่ขัดขวาง เช่นยอดกระเป๋า) — สำหรับคำขอที่รอดำเนินการ แอดมินจะเห็นรายการ live';
comment on column public.account_deletion_requests.cleanup_done_at is 'เวลาที่ Edge admin-account-cleanup ลบไฟล์และ auth.users เสร็จ — NULL = ต้องลองอีกครั้ง';

alter table public.account_deletion_requests enable row level security;

revoke all on table public.account_deletion_requests from anon, authenticated;
grant select on table public.account_deletion_requests to authenticated;

drop policy if exists account_deletion_requests_select_own on public.account_deletion_requests;
create policy account_deletion_requests_select_own on public.account_deletion_requests
  for select to authenticated
  using (user_id = (select app.current_user_id()));

drop policy if exists account_deletion_requests_select_admin on public.account_deletion_requests;
create policy account_deletion_requests_select_admin on public.account_deletion_requests
  for select to authenticated
  using ((select app.is_admin()));

-- ----------------------------------------------------------------------------
-- 3) Blockers (internal)
-- ----------------------------------------------------------------------------

-- รายการที่ขัดขวางการลบ (และยอดกระเป๋า เมื่อ p_include_wallet = true)
-- code: ACTIVE_ORDERS | PENDING_REFUND | SHOP_ACTIVE | WALLET_NOT_EMPTY
create or replace function app.deletion_blockers(p_user_id integer, p_include_wallet boolean default false)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb := '[]'::jsonb;
  v_n integer;
  v_wallet numeric;
begin
  select count(*) into v_n
  from public.orders o
  where o.user_id = p_user_id
    and o.status in ('awaiting_payment', 'paid', 'ready_for_pickup', 'unclaimed', 'shipped');
  if v_n > 0 then
    v_result := v_result || jsonb_build_array(jsonb_build_object(
      'code', 'ACTIVE_ORDERS',
      'text', 'มีออเดอร์ที่ยังไม่เสร็จสิ้น ' || v_n || ' รายการ'
    ));
  end if;

  select count(*) into v_n
  from public.refund_requests r
  where r.user_id = p_user_id and r.status = 'pending';
  if v_n > 0 then
    v_result := v_result || jsonb_build_array(jsonb_build_object(
      'code', 'PENDING_REFUND',
      'text', 'มีคำขอคืนเงินที่รอดำเนินการ ' || v_n || ' รายการ'
    ));
  end if;

  if exists (
    select 1 from public.shops s
    where s.user_id = p_user_id and s.status in ('approved', 'pending')
  ) then
    v_result := v_result || jsonb_build_array(jsonb_build_object(
      'code', 'SHOP_ACTIVE',
      'text', 'มีร้านค้าที่เปิดอยู่หรือรออนุมัติ'
    ));
  end if;

  if p_include_wallet then
    select u.wallet_balance into v_wallet from public.users u where u.id = p_user_id;
    if coalesce(v_wallet, 0) > 0 then
      v_result := v_result || jsonb_build_array(jsonb_build_object(
        'code', 'WALLET_NOT_EMPTY',
        'text', 'ยอดเงินในกระเป๋ายังคงเหลือ ฿' || to_char(v_wallet, 'FM999999990.00')
      ));
    end if;
  end if;

  return v_result;
end;
$$;

comment on function app.deletion_blockers(integer, boolean) is
  'รายการที่ขัดขวางการลบบัญชี (internal) — p_include_wallet = true ใช้ตอนอนุมัติเท่านั้น';

-- โยน error ตามลำดับความสำคัญ: DELETION_BLOCKED > SHOP_ACTIVE > WALLET_NOT_EMPTY
create or replace function app.assert_no_deletion_blockers(p_user_id integer, p_include_wallet boolean)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_blockers jsonb := app.deletion_blockers(p_user_id, p_include_wallet);
  v_detail text;
begin
  if exists (
    select 1 from jsonb_array_elements(v_blockers) b
    where b ->> 'code' in ('ACTIVE_ORDERS', 'PENDING_REFUND')
  ) then
    select string_agg(b ->> 'text', ' · ') into v_detail
    from jsonb_array_elements(v_blockers) b
    where b ->> 'code' <> 'WALLET_NOT_EMPTY';
    raise exception using errcode = 'P0001', message = 'DELETION_BLOCKED',
      detail = coalesce(v_detail, 'ยังลบบัญชีไม่ได้ เพราะมีรายการที่ยังไม่เสร็จสิ้น');
  end if;

  if exists (select 1 from jsonb_array_elements(v_blockers) b where b ->> 'code' = 'SHOP_ACTIVE') then
    raise exception using errcode = 'P0001', message = 'SHOP_ACTIVE',
      detail = 'ผู้ใช้ยังมีร้านค้าที่เปิดอยู่หรือรออนุมัติ';
  end if;

  if exists (select 1 from jsonb_array_elements(v_blockers) b where b ->> 'code' = 'WALLET_NOT_EMPTY') then
    raise exception using errcode = 'P0001', message = 'WALLET_NOT_EMPTY',
      detail = 'ผู้ใช้ยังมียอดเงินคงเหลือในกระเป๋า ต้องจัดการยอดก่อนลบบัญชี';
  end if;
end;
$$;

comment on function app.assert_no_deletion_blockers(integer, boolean) is
  'โยน DELETION_BLOCKED / SHOP_ACTIVE / WALLET_NOT_EMPTY ถ้ามีรายการขัดขวางการลบ (internal)';

-- ----------------------------------------------------------------------------
-- 4) app.anonymize_user (internal) — ปกปิด PII ตาม DESIGN-V3 B.5
--    ทุกตารางที่เป็น legacy/ของ V3 อื่นตรวจการมีอยู่ก่อน (to_regclass)
-- ----------------------------------------------------------------------------

create or replace function app.anonymize_user(p_user_id integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop_set text := '';
  v_col record;
begin
  -- 1) users: ลบ PII, ถอดสิทธิ์เจ้าหน้าที่/แอดมิน (level = 'user'), ตั้ง status = 'deleted' (แถวยังอยู่เพื่อ FK)
  update public.users set
    level = 'user',
    username = 'deleted-' || p_user_id::text,
    email = null,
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
    legacy_needs_email = false,
    auth_user_id = null,
    status = 'deleted',
    deleted_at = now()
  where id = p_user_id;

  -- 2) orders: ที่อยู่จัดส่ง (ยอดเงิน/รายการสินค้ายังเก็บไว้)
  update public.orders set shipping_address = '[ลบตามคำขอเจ้าของข้อมูล]'
  where user_id = p_user_id;

  -- 3) ลบข้อมูลส่วนตัวที่ไม่จำเป็นต่อการบัญชี
  if to_regclass('public.push_tokens') is not null then
    delete from public.push_tokens where user_id = p_user_id;
  end if;
  if to_regclass('public.notification_outbox') is not null then
    delete from public.notification_outbox where user_id = p_user_id;
  end if;
  if to_regclass('public.shop_followers') is not null then
    delete from public.shop_followers where user_id = p_user_id;
  end if;
  if to_regclass('public.ai_chat_sessions') is not null then
    delete from public.ai_chat_sessions where user_id = p_user_id; -- ข้อความแชทลบตาม cascade
  end if;
  if to_regclass('public.messages') is not null and to_regclass('public.conversations') is not null then
    delete from public.messages
    where conversation_id in (select c.id from public.conversations c where c.user_id = p_user_id);
  end if;
  if to_regclass('public.conversations') is not null then
    delete from public.conversations where user_id = p_user_id;
  end if;
  update public.refund_requests set evidence_paths = '{}' where user_id = p_user_id;

  -- 4) ข้อความแจ้งปัญหาและชื่อผู้โอนในสลิป
  if to_regclass('public.tickets') is not null then
    update public.tickets
       set subject = '[ลบ]', message = '[ลบตามคำขอเจ้าของข้อมูล]'
     where user_id = p_user_id;
  end if;
  if to_regclass('public.payment_slips') is not null then
    update public.payment_slips
       set sender_name = null, sender_account_masked = null
     where user_id = p_user_id;
  end if;

  -- 4b) ร้านค้าของผู้ใช้: ชื่อร้าน/ที่อยู่/อายุ/จำนวนสมาชิก/คำอธิบาย/เหตุผล และ url เอกสาร
  --     คอลัมน์ legacy ตรวจการมีอยู่ก่อน (อาจถูกลบไปแล้วในบางสภาพแวดล้อม)
  if to_regclass('public.shops') is not null then
    -- nullable -> null; NOT NULL -> ค่าว่างตามชนิด (text = '', int/numeric = 0) เพื่อไม่ให้การลบล้มทั้งกระบวนการ
    for v_col in
      select c.column_name::text as column_name, c.is_nullable::text as is_nullable, c.data_type::text as data_type
      from information_schema.columns c
      where c.table_schema = 'public' and c.table_name = 'shops'
        and c.column_name::text = any (array[
          'description', 'address', 'age', 'member_count', 'reason',
          'id_card_url', 'farmer_registration_url', 'selfie_url'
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
      using 'ร้านที่ถูกลบ', p_user_id;
  end if;

  -- 4c) เอกสารยืนยันตัวตนร้าน (บัตรประชาชน/เซลฟี่) — ลบแถวอ้างอิง (ไฟล์ใน private-docs
  --     ถูกลบโดย Edge admin-account-cleanup ตามพาธ <auth uid>/ และ url สาธารณะเดิมหายไปพร้อมแถว)
  if to_regclass('public.shop_documents') is not null and to_regclass('public.shops') is not null then
    delete from public.shop_documents
    where shop_id in (select s.id from public.shops s where s.user_id = p_user_id);
  end if;

  -- 5) คงไว้: orders (ยอด/รายการ), payments, wallet_transactions, refund_requests,
  --    audit_log, user_consents, coupons (หลักฐานทางบัญชี/กฎหมาย)
end;
$$;

comment on function app.anonymize_user(integer) is
  'ปกปิดข้อมูลส่วนบุคคลของผู้ใช้ (internal) — ไม่ลบแถว users/orders/payments/wallet/audit/user_consents';

-- ----------------------------------------------------------------------------
-- 5) RPC: ผู้ใช้
-- ----------------------------------------------------------------------------

create or replace function public.request_account_deletion(p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid integer := app.current_user_id();
  v_reason text;
  v_wallet numeric;
  v_auth uuid;
  v_id uuid;
  v_text text;
  v_warning_texts jsonb := '[]'::jsonb;
  v_warnings jsonb := '[]'::jsonb;
begin
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'NOT_AUTHENTICATED', detail = 'กรุณาเข้าสู่ระบบ';
  end if;

  v_reason := nullif(btrim(coalesce(p_reason, '')), '');
  if v_reason is not null and char_length(v_reason) > 500 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'เหตุผลยาวเกิน 500 ตัวอักษร';
  end if;

  if exists (
    select 1 from public.account_deletion_requests r
    where r.user_id = v_uid and r.status = 'pending'
  ) then
    raise exception using errcode = 'P0001', message = 'DELETION_PENDING', detail = 'มีคำขอลบบัญชีที่รอดำเนินการอยู่แล้ว';
  end if;

  perform app.assert_no_deletion_blockers(v_uid, false);

  select u.wallet_balance, u.auth_user_id into v_wallet, v_auth
  from public.users u where u.id = v_uid;

  if coalesce(v_wallet, 0) > 0 then
    v_text := 'ยอดเงินในกระเป๋า ฿' || to_char(v_wallet, 'FM999999990.00') || ' จะถูกจัดการโดยผู้ดูแลก่อนลบบัญชี';
    v_warning_texts := jsonb_build_array(v_text);
    v_warnings := jsonb_build_array(jsonb_build_object('code', 'WALLET_BALANCE', 'text', v_text));
  end if;

  insert into public.account_deletion_requests (user_id, auth_user_id, reason, blockers)
  values (v_uid, v_auth, v_reason, v_warnings)
  returning id into v_id;

  perform app.write_audit(v_uid, 'user', 'account.deletion_requested', 'account_deletion_request', v_id::text,
    jsonb_build_object('has_wallet_balance', coalesce(v_wallet, 0) > 0), null);

  return jsonb_build_object(
    'request_id', v_id,
    'status', 'pending',
    'warnings', v_warning_texts
  );
end;
$$;

comment on function public.request_account_deletion(text) is
  'ยื่นคำขอลบบัญชี (รอแอดมินอนุมัติ) — ติดขัดด้วยออเดอร์ที่ยังไม่เสร็จ คำขอคืนเงินค้าง หรือร้านค้าที่เปิดอยู่';

create or replace function public.cancel_account_deletion_request()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid integer := app.current_user_id();
  v_id uuid;
begin
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'NOT_AUTHENTICATED', detail = 'กรุณาเข้าสู่ระบบ';
  end if;

  update public.account_deletion_requests
     set status = 'cancelled'
   where user_id = v_uid and status = 'pending'
  returning id into v_id;

  if v_id is null then
    raise exception using errcode = 'P0001', message = 'NOT_FOUND', detail = 'ไม่พบคำขอลบบัญชีที่รอดำเนินการ';
  end if;

  perform app.write_audit(v_uid, 'user', 'account.deletion_cancelled', 'account_deletion_request', v_id::text, '{}'::jsonb, null);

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
  v_uid integer := app.current_user_id();
  v_result jsonb;
begin
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'NOT_AUTHENTICATED', detail = 'กรุณาเข้าสู่ระบบ';
  end if;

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
-- 6) RPC: แอดมิน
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
  v_uid integer := app.current_user_id();
  v_limit integer;
  v_offset integer;
  v_result jsonb;
begin
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'NOT_AUTHENTICATED', detail = 'กรุณาเข้าสู่ระบบ';
  end if;
  if not app.is_admin() then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'ไม่มีสิทธิ์เข้าถึง';
  end if;
  if p_status is not null and p_status not in ('pending', 'approved', 'rejected', 'cancelled') then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'สถานะคำขอไม่ถูกต้อง';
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
          'email', u.email,
          'wallet_balance', u.wallet_balance
        ),
        'blockers', case
          when r.status = 'pending' then app.deletion_blockers(r.user_id, true)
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
  v_admin integer := app.current_user_id();
  v_req public.account_deletion_requests%rowtype;
  v_note text;
  v_auth uuid;
begin
  if v_admin is null then
    raise exception using errcode = 'P0001', message = 'NOT_AUTHENTICATED', detail = 'กรุณาเข้าสู่ระบบ';
  end if;
  if not app.is_admin() then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'ไม่มีสิทธิ์เข้าถึง';
  end if;
  if p_decision is null or p_decision not in ('approve', 'reject') then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'การตัดสินใจไม่ถูกต้อง (approve / reject)';
  end if;

  v_note := nullif(btrim(coalesce(p_note, '')), '');
  if v_note is not null and char_length(v_note) > 1000 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'หมายเหตุยาวเกิน 1000 ตัวอักษร';
  end if;

  select * into v_req
  from public.account_deletion_requests r
  where r.id = p_request_id
  for update;

  if not found then
    raise exception using errcode = 'P0001', message = 'NOT_FOUND', detail = 'ไม่พบคำขอลบบัญชี';
  end if;

  if v_req.status <> 'pending' then
    raise exception using errcode = 'P0001', message = 'INVALID_STATE', detail = 'คำขอนี้ได้รับการตัดสินใจแล้ว';
  end if;

  if p_decision = 'reject' then
    if v_note is null then
      raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'กรุณาระบุเหตุผลในการไม่อนุมัติ';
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
    raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'ผู้ดูแลระบบไม่สามารถอนุมัติคำขอลบบัญชีของตนเองได้';
  end if;

  perform app.assert_no_deletion_blockers(v_req.user_id, true);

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
    'auth_user_id', v_auth,
    'cleanup_pending', true
  );
end;
$$;

comment on function public.admin_process_deletion(uuid, text, text) is
  'อนุมัติ (ลบ/ปกปิดข้อมูลส่วนบุคคล) หรือไม่อนุมัติคำขอลบบัญชี — หลังอนุมัติให้เรียก Edge admin-account-cleanup เพื่อลบไฟล์และ auth.users';

-- ----------------------------------------------------------------------------
-- 7) RPC: service role (Edge Function admin-account-cleanup)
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
    raise exception using errcode = 'P0001', message = 'NOT_FOUND', detail = 'ไม่พบคำขอลบบัญชีที่อนุมัติแล้ว';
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
revoke all on function app.deletion_blockers(integer, boolean) from public, anon, authenticated;
revoke all on function app.assert_no_deletion_blockers(integer, boolean) from public, anon, authenticated;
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

commit;
