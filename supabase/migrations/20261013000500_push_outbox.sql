-- ============================================================================
-- Migration: push_outbox (V3 M5)
-- Package: BE-10
-- วันที่: 2026-10-13
--
-- ขอบเขต (DESIGN-V3.md B.8, C.4, D.2, F.1):
--   - public.push_tokens            โทเคนแจ้งเตือนของอุปกรณ์ (FCM บน Android)
--   - public.notification_outbox    คิวการแจ้งเตือน (สถานะ queued/sending/sent/failed/skipped)
--   - app.is_string_map             helper สำหรับ CHECK ว่า data เป็น object ที่ค่าทุกตัวเป็น string
--   - app.enqueue_notification      ห้าม raise ออกไปหา caller เด็ดขาด (ปัญหาแจ้งเตือนต้องไม่ทำให้ order/payment ล้ม)
--   - register_push_token / unregister_push_token   RPC ของผู้ใช้
--   - svc_outbox_claim / svc_outbox_report / svc_outbox_cleanup   service_role เท่านั้น (เรียกโดย push-dispatch และ cron)
--   - app.on_shipment_notify + trigger บน public.shipments (แจ้งเตือนสถานะพัสดุ)
--
-- Idempotent: create ... if not exists, create or replace, drop policy/trigger if exists
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1) helper: data ต้องเป็น JSON object และค่าทุกตัวต้องเป็น string
-- ----------------------------------------------------------------------------
create or replace function app.is_string_map(p_value jsonb)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
begin
  if jsonb_typeof(p_value) is distinct from 'object' then
    return false;
  end if;
  return not exists (
    select 1 from jsonb_each(p_value) e where jsonb_typeof(e.value) <> 'string'
  );
end;
$$;

comment on function app.is_string_map(jsonb) is
  'ตรวจว่าค่าเป็น JSON object ที่ทุกค่าเป็น string (ใช้กับ notification_outbox.data)';

-- ----------------------------------------------------------------------------
-- 2) public.push_tokens — โทเคนแจ้งเตือนต่ออุปกรณ์ (RPC only)
-- ----------------------------------------------------------------------------
create table if not exists public.push_tokens (
  id bigint generated always as identity primary key,
  user_id integer not null references public.users(id) on delete cascade,
  token text not null unique,
  platform text not null check (platform in ('android', 'ios')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

comment on table public.push_tokens is
  'โทเคนแจ้งเตือนของอุปกรณ์ผู้ใช้ (FCM token บน Android) — เข้าถึงผ่าน RPC เท่านั้น';
comment on column public.push_tokens.token is 'โทเคนแจ้งเตือนของอุปกรณ์ (ข้อมูลส่วนบุคคลระดับอุปกรณ์ ห้าม log)';
comment on column public.push_tokens.last_seen_at is 'เวลาที่ลงทะเบียน/ยืนยันโทเคนล่าสุด (ใช้จำกัด 10 โทเคนต่อผู้ใช้ และลบโทเคนเก่าเกิน 180 วัน)';

create index if not exists push_tokens_user_id_idx on public.push_tokens (user_id);

alter table public.push_tokens enable row level security;
revoke all on public.push_tokens from anon, authenticated;

-- ----------------------------------------------------------------------------
-- 3) public.notification_outbox — คิวการแจ้งเตือน
-- ----------------------------------------------------------------------------
create table if not exists public.notification_outbox (
  id bigint generated always as identity primary key,
  user_id integer not null references public.users(id) on delete cascade,
  kind text not null check (kind in (
    'payment_confirmed', 'order_ready', 'pickup_reminder', 'pickup_postponed',
    'refund_decided', 'shipment_update', 'coupon_issued'
  )),
  title text not null,
  body text not null,
  data jsonb not null default '{}'::jsonb check (app.is_string_map(data)),
  status text not null default 'queued' check (status in ('queued', 'sending', 'sent', 'failed', 'skipped')),
  attempts integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  last_error text null,
  dedupe_key text null,
  created_at timestamptz not null default now(),
  sent_at timestamptz null
);

comment on table public.notification_outbox is
  'คิวการแจ้งเตือนผู้ใช้ (push) — เขียนผ่าน app.enqueue_notification เท่านั้น ส่งโดย Edge push-dispatch';
comment on column public.notification_outbox.data is
  'ข้อมูลประกอบการแจ้งเตือน (ค่าเป็น string ทั้งหมด) เช่น {"route":"/order/track/12","order_id":"12"}';
comment on column public.notification_outbox.next_attempt_at is
  'เวลาที่พร้อมให้ claim ครั้งถัดไป; เมื่อ claim ถูกตั้งเป็นเวลาที่ claim (ใช้ตรวจแถว sending ค้างเกิน 5 นาที)';
comment on column public.notification_outbox.dedupe_key is
  'คีย์กันแจ้งเตือนซ้ำ (เช่น paid:<order_id>) — unique เมื่อไม่เป็น null';

create index if not exists notification_outbox_status_next_idx
  on public.notification_outbox (status, next_attempt_at);
create index if not exists notification_outbox_user_created_idx
  on public.notification_outbox (user_id, created_at desc);
create unique index if not exists notification_outbox_dedupe_key_uq
  on public.notification_outbox (dedupe_key) where dedupe_key is not null;

alter table public.notification_outbox enable row level security;
revoke all on public.notification_outbox from anon, authenticated;
grant select on public.notification_outbox to authenticated;

drop policy if exists notification_outbox_select_own on public.notification_outbox;
create policy notification_outbox_select_own on public.notification_outbox
  for select to authenticated
  using (user_id = (select app.current_user_id()));

drop policy if exists notification_outbox_select_admin on public.notification_outbox;
create policy notification_outbox_select_admin on public.notification_outbox
  for select to authenticated
  using (app.is_admin());

-- ----------------------------------------------------------------------------
-- 4) app.enqueue_notification — ห้าม raise
-- ----------------------------------------------------------------------------
create or replace function app.enqueue_notification(
  p_user_id integer,
  p_kind text,
  p_title text,
  p_body text,
  p_data jsonb default '{}'::jsonb,
  p_dedupe_key text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.notification_outbox (user_id, kind, title, body, data, dedupe_key)
  values (
    p_user_id,
    p_kind,
    p_title,
    p_body,
    -- บังคับค่าทุกตัวของ data ให้เป็น string (ค่า null กลายเป็นสตริงว่าง)
    coalesce(
      (select jsonb_object_agg(e.key, coalesce(e.value #>> '{}', ''))
         from jsonb_each(coalesce(p_data, '{}'::jsonb)) e),
      '{}'::jsonb
    ),
    p_dedupe_key
  )
  on conflict (dedupe_key) where dedupe_key is not null do nothing;
exception when others then
  -- การแจ้งเตือนต้องไม่ทำให้ธุรกรรมชำระเงิน/สั่งซื้อล้ม: กลืน error และบันทึกเฉพาะ SQLSTATE
  raise warning 'enqueue_notification skipped (sqlstate %)', sqlstate;
end;
$$;

comment on function app.enqueue_notification(integer, text, text, text, jsonb, text) is
  'เพิ่มรายการเข้าคิวแจ้งเตือน (dedupe_key กันซ้ำ) — ไม่ raise error เด็ดขาด เพื่อไม่ให้กระทบธุรกรรมหลัก';

revoke all on function app.enqueue_notification(integer, text, text, text, jsonb, text) from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 5) register_push_token / unregister_push_token (user)
-- ----------------------------------------------------------------------------
create or replace function public.register_push_token(p_token text, p_platform text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid integer;
  v_row_id bigint;
begin
  v_uid := app.current_user_id();
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'NOT_AUTHENTICATED', detail = 'กรุณาเข้าสู่ระบบ';
  end if;

  if p_token is null or char_length(p_token) < 20 or char_length(p_token) > 4096 or p_token ~ '\s' then
    raise exception using errcode = 'P0001', message = 'TOKEN_INVALID', detail = 'โทเคนแจ้งเตือนไม่ถูกต้อง';
  end if;

  if p_platform is null or p_platform not in ('android', 'ios') then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'แพลตฟอร์มต้องเป็น android หรือ ios';
  end if;

  -- โทเคนที่ย้ายมาอยู่กับบัญชีที่ล็อกอินอยู่บนเครื่องเดียวกัน ให้ผูกกับผู้ใช้ปัจจุบัน
  insert into public.push_tokens (user_id, token, platform, created_at, updated_at, last_seen_at)
  values (v_uid, p_token, p_platform, now(), now(), now())
  on conflict (token) do update
    set user_id = excluded.user_id,
        platform = excluded.platform,
        updated_at = now(),
        last_seen_at = now()
  returning id into v_row_id;

  -- จำกัด 10 โทเคนต่อผู้ใช้ (ลบอันที่ last_seen_at เก่าสุด โดยไม่นับโทเคนที่เพิ่งลงทะเบียน)
  delete from public.push_tokens
   where id in (
     select t.id
       from public.push_tokens t
      where t.user_id = v_uid
        and t.id <> v_row_id
      order by t.last_seen_at desc, t.id desc
      offset 9
   );

  return jsonb_build_object('registered', true);
end;
$$;

comment on function public.register_push_token(text, text) is
  'ลงทะเบียนโทเคนแจ้งเตือนของอุปกรณ์ (สูงสุด 10 โทเคนต่อผู้ใช้ ลบอันเก่าสุดอัตโนมัติ)';

create or replace function public.unregister_push_token(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid integer;
  v_removed integer;
begin
  v_uid := app.current_user_id();
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'NOT_AUTHENTICATED', detail = 'กรุณาเข้าสู่ระบบ';
  end if;

  delete from public.push_tokens
   where token = p_token
     and user_id = v_uid;
  get diagnostics v_removed = row_count;

  return jsonb_build_object('removed', v_removed > 0);
end;
$$;

comment on function public.unregister_push_token(text) is
  'ยกเลิกโทเคนแจ้งเตือนของอุปกรณ์ที่เป็นของผู้เรียกเท่านั้น';

revoke all on function public.register_push_token(text, text) from public, anon;
grant execute on function public.register_push_token(text, text) to authenticated;
revoke all on function public.unregister_push_token(text) from public, anon;
grant execute on function public.unregister_push_token(text) to authenticated;

-- ----------------------------------------------------------------------------
-- 6) svc_outbox_claim — จองรายการที่พร้อมส่ง (service_role)
-- ----------------------------------------------------------------------------
create or replace function public.svc_outbox_claim(p_limit integer default 50)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limit integer := coalesce(p_limit, 50);
  v_result jsonb;
begin
  if v_limit < 1 or v_limit > 200 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'จำนวนรายการต่อรอบต้องอยู่ระหว่าง 1 ถึง 200';
  end if;

  -- 1) แถว sending ที่ค้างเกิน 5 นาที (worker หมดเวลากลางทาง) ให้กลับเป็น queued
  update public.notification_outbox
     set status = 'queued'
   where status = 'sending'
     and next_attempt_at < now() - interval '5 minutes';

  -- 2) ผู้รับที่ไม่มีโทเคนเลย ⇒ skipped ทันที (ไม่ถูก claim)
  update public.notification_outbox o
     set status = 'skipped',
         last_error = 'NO_TOKEN'
   where o.status = 'queued'
     and o.next_attempt_at <= now()
     and not exists (select 1 from public.push_tokens t where t.user_id = o.user_id);

  -- 3) claim แบบ skip locked ให้ worker หลายตัวไม่จองแถวซ้ำกัน
  with picked as (
    select q.id
      from public.notification_outbox q
     where q.status = 'queued'
       and q.next_attempt_at <= now()
       and exists (select 1 from public.push_tokens t2 where t2.user_id = q.user_id)
     order by q.id
     limit v_limit
     for update skip locked
  ),
  claimed as (
    update public.notification_outbox o
       set status = 'sending',
           attempts = o.attempts + 1,
           next_attempt_at = now()
      from picked p
     where o.id = p.id
    returning o.id, o.user_id, o.kind, o.title, o.body, o.data, o.attempts
  )
  select coalesce(
           jsonb_agg(
             jsonb_build_object(
               'outbox_id', c.id,
               'user_id', c.user_id,
               'kind', c.kind,
               'title', c.title,
               'body', c.body,
               'data', c.data,
               'attempts', c.attempts,
               'tokens', (
                 select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'token', t.token) order by t.id), '[]'::jsonb)
                   from public.push_tokens t
                  where t.user_id = c.user_id
               )
             )
             order by c.id
           ),
           '[]'::jsonb
         )
    into v_result
    from claimed c;

  return v_result;
end;
$$;

comment on function public.svc_outbox_claim(integer) is
  'จองรายการแจ้งเตือนที่พร้อมส่ง (queued → sending, attempts+1) พร้อมโทเคนของผู้รับ; ผู้รับที่ไม่มีโทเคนถูก skipped (service_role only)';

revoke all on function public.svc_outbox_claim(integer) from public, anon, authenticated;
grant execute on function public.svc_outbox_claim(integer) to service_role;

-- ----------------------------------------------------------------------------
-- 7) svc_outbox_report — บันทึกผลการส่ง (service_role)
-- ----------------------------------------------------------------------------
create or replace function public.svc_outbox_report(p_results jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item jsonb;
  v_id bigint;
  v_status text;
  v_updated integer := 0;
  v_n integer;
begin
  if p_results is null or jsonb_typeof(p_results) <> 'array' then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'ผลการส่งต้องเป็นรายการ (array)';
  end if;

  for v_item in select value from jsonb_array_elements(p_results) loop
    if coalesce(v_item->>'outbox_id', '') !~ '^[0-9]+$' then
      continue;
    end if;
    v_id := (v_item->>'outbox_id')::bigint;
    v_status := v_item->>'status';
    if v_status not in ('sent', 'failed', 'retry') then
      continue;
    end if;

    update public.notification_outbox o
       set status = case
             when v_status = 'sent' then 'sent'
             when v_status = 'failed' then 'failed'
             when o.attempts >= 5 then 'failed'
             else 'queued'
           end,
           sent_at = case when v_status = 'sent' then now() else o.sent_at end,
           next_attempt_at = case
             when v_status = 'retry' and o.attempts < 5 then now() + make_interval(mins => o.attempts * 2)
             else o.next_attempt_at
           end,
           last_error = case when v_status = 'sent' then null else left(v_item->>'error', 200) end
     where o.id = v_id
       and o.status = 'sending';
    get diagnostics v_n = row_count;
    v_updated := v_updated + v_n;

    -- ลบโทเคนที่ FCM ตอบว่าใช้ไม่ได้ (UNREGISTERED / ไม่พบ)
    if jsonb_typeof(v_item->'invalid_token_ids') = 'array' then
      delete from public.push_tokens
       where id in (
         select (x.value #>> '{}')::bigint
           from jsonb_array_elements(v_item->'invalid_token_ids') x
          where jsonb_typeof(x.value) = 'number'
       );
    end if;
  end loop;

  return jsonb_build_object('updated', v_updated);
end;
$$;

comment on function public.svc_outbox_report(jsonb) is
  'บันทึกผลการส่งแจ้งเตือน (sent / retry / failed) และลบโทเคนที่ใช้ไม่ได้ (service_role only)';

revoke all on function public.svc_outbox_report(jsonb) from public, anon, authenticated;
grant execute on function public.svc_outbox_report(jsonb) to service_role;

-- ----------------------------------------------------------------------------
-- 8) svc_outbox_cleanup — ทำความสะอาดคิว (cron plk_cleanup_v3)
-- ----------------------------------------------------------------------------
create or replace function public.svc_outbox_cleanup()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_expired integer := 0;
  v_deleted_outbox integer := 0;
  v_deleted_tokens integer := 0;
begin
  update public.notification_outbox
     set status = 'skipped',
         last_error = 'EXPIRED'
   where status = 'queued'
     and created_at < now() - interval '3 days';
  get diagnostics v_expired = row_count;

  delete from public.notification_outbox
   where (status in ('sent', 'skipped') and created_at < now() - interval '14 days')
      or (status = 'failed' and created_at < now() - interval '30 days');
  get diagnostics v_deleted_outbox = row_count;

  delete from public.push_tokens
   where last_seen_at < now() - interval '180 days';
  get diagnostics v_deleted_tokens = row_count;

  return jsonb_build_object(
    'expired', v_expired,
    'deleted_outbox', v_deleted_outbox,
    'deleted_tokens', v_deleted_tokens
  );
end;
$$;

comment on function public.svc_outbox_cleanup() is
  'ทำความสะอาดคิวแจ้งเตือน: queued เกิน 3 วัน → skipped; ลบ sent/skipped เกิน 14 วัน, failed เกิน 30 วัน; ลบโทเคนที่ไม่ได้ใช้เกิน 180 วัน (service_role only)';

revoke all on function public.svc_outbox_cleanup() from public, anon, authenticated;
grant execute on function public.svc_outbox_cleanup() to service_role;

-- ----------------------------------------------------------------------------
-- 9) แจ้งเตือนสถานะพัสดุ — trigger บน public.shipments
-- ----------------------------------------------------------------------------
create or replace function app.on_shipment_notify()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id integer;
  v_order_no text;
  v_title text;
begin
  if to_regclass('public.shipments') is null then
    return new;
  end if;

  select o.user_id, o.order_no
    into v_user_id, v_order_no
    from public.orders o
   where o.id = new.order_id;
  if v_user_id is null then
    return new;
  end if;

  if tg_op = 'INSERT' then
    v_title := 'พัสดุถูกจัดส่งแล้ว';
  else
    -- UPDATE OF status ทำงานแม้ค่าไม่เปลี่ยน ⇒ ข้ามถ้าไม่เปลี่ยนจริง
    if new.status is not distinct from old.status then
      return new;
    end if;
    v_title := case new.status
      when 'in_transit' then 'พัสดุอยู่ระหว่างขนส่ง'
      when 'out_for_delivery' then 'พัสดุกำลังนำส่ง'
      when 'delivered' then 'พัสดุนำส่งสำเร็จ'
      when 'failed_attempt' then 'นำส่งไม่สำเร็จ'
      when 'returned' then 'พัสดุถูกตีกลับ'
      when 'exception' then 'พัสดุมีปัญหาระหว่างขนส่ง'
      else null
    end;
    if v_title is null then
      return new;
    end if;
  end if;

  perform app.enqueue_notification(
    v_user_id,
    'shipment_update',
    v_title,
    'ออเดอร์ ' || v_order_no || ' เลขพัสดุ ' || new.tracking_no,
    jsonb_build_object(
      'route', '/order/track/' || new.order_id::text,
      'order_id', new.order_id::text
    ),
    'shipment:' || new.id::text || ':' || new.status
  );

  return new;
end;
$$;

comment on function app.on_shipment_notify() is
  'สร้างการแจ้งเตือนให้เจ้าของออเดอร์เมื่อพัสดุถูกสร้างหรือสถานะสำคัญเปลี่ยน (ไม่แจ้ง pending / info_received / unknown)';

revoke all on function app.on_shipment_notify() from public, anon, authenticated;

do $$
begin
  if to_regclass('public.shipments') is not null then
    drop trigger if exists shipments_notify_outbox on public.shipments;
    create trigger shipments_notify_outbox
      after insert or update of status on public.shipments
      for each row execute function app.on_shipment_notify();
  end if;
end;
$$;

commit;
