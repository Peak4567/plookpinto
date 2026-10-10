-- ============================================================================
-- Migration: shipping (carriers, shipments, shipment_events)
-- วันที่: 2026-10-10
-- Phase: E (ปลอดภัยระหว่างแอปเก่ายังใช้งานอยู่)
-- Owner: BE-4 (ดู supabase/DESIGN-V2.md ส่วน G.1 #7 และ C.7 / D / E.7)
--
-- วัตถุประสงค์
-- ------------
-- เพิ่มระบบติดตามพัสดุแบบรองรับผู้ให้บริการขนส่งหลายเจ้า (multi-carrier):
--   - public.carriers            รายชื่อผู้ให้บริการขนส่งที่ตั้งค่าได้โดยแอดมิน
--   - private.carrier_tokens     แคช access token ของผู้ให้บริการ (เช่น ไปรษณีย์ไทย)
--   - public.shipments           การจัดส่งต่อร้านต่อออเดอร์ (1 แถวต่อร้านต่อออเดอร์)
--   - public.shipment_events     ประวัติสถานะพัสดุ (จาก API ของผู้ให้บริการ)
-- พร้อม RPC สำหรับผู้ขาย/แอดมินกรอกเลขพัสดุ (upsert_shipment) และฟังก์ชัน
-- service-only สำหรับ Edge Functions บันทึกผลติดตาม/จัดการโทเคน
--
-- Migration นี้ idempotent: รันซ้ำได้โดยไม่ error (create...if not exists,
-- drop policy if exists ก่อน create, create or replace function)
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1) ตาราง public.carriers — ผู้ให้บริการขนส่ง
-- ----------------------------------------------------------------------------
create table if not exists public.carriers (
  code text primary key check (code ~ '^[a-z_]{2,30}$'),
  name_th text not null,
  adapter text not null check (adapter in ('thailand_post', 'manual')),
  is_enabled boolean not null default false,
  tracking_url_template text null,
  settings jsonb not null default '{}'::jsonb,
  poll_interval_minutes integer not null default 120,
  sort_order integer not null default 0,
  updated_at timestamptz not null default now(),
  updated_by integer null references public.users(id) on delete set null
);

comment on table public.carriers is 'ผู้ให้บริการขนส่งที่รองรับ (ตั้งค่า/เปิด-ปิดโดยแอดมินผ่าน Edge Function admin-shipping-config)';
comment on column public.carriers.code is 'รหัสผู้ให้บริการ เช่น thailand_post, kerry';
comment on column public.carriers.adapter is 'ชนิด adapter ที่ใช้ดึงสถานะพัสดุ: thailand_post (เรียก API จริง) หรือ manual (กรอกเลขพัสดุ+ลิงก์ภายนอกเท่านั้น)';
comment on column public.carriers.is_enabled is 'เปิดใช้งานให้ผู้ขาย/แอดมินเลือกใช้ได้หรือไม่';
comment on column public.carriers.tracking_url_template is 'เทมเพลตลิงก์ติดตามพัสดุภายนอก เช่น https://track.thailandpost.co.th/?trackNumber={tracking_no}';
comment on column public.carriers.settings is 'ค่าตั้งค่าที่ไม่ลับ (ไม่ใช่ API key) เช่น {"language":"TH"}';
comment on column public.carriers.poll_interval_minutes is 'ความถี่ที่ pg_cron/shipment-poll จะดึงสถานะซ้ำ (นาที)';

insert into public.carriers (code, name_th, adapter, is_enabled, tracking_url_template, sort_order)
values
  ('thailand_post', 'ไปรษณีย์ไทย', 'thailand_post', false, 'https://track.thailandpost.co.th/?trackNumber={tracking_no}', 1),
  ('kerry', 'Kerry Express', 'manual', false, null, 2),
  ('flash', 'Flash Express', 'manual', false, null, 3),
  ('jt', 'J&T Express', 'manual', false, null, 4),
  ('other', 'ขนส่งอื่น ๆ', 'manual', false, null, 99)
on conflict (code) do nothing;

-- ----------------------------------------------------------------------------
-- 2) ตาราง private.carrier_tokens — แคช access token ของผู้ให้บริการ
--    (schema private ไม่ expose ผ่าน PostgREST; service role เท่านั้น)
-- ----------------------------------------------------------------------------
create table if not exists private.carrier_tokens (
  carrier_code text primary key,
  token text null,
  expires_at timestamptz null,
  updated_at timestamptz not null default now()
);

comment on table private.carrier_tokens is 'แคช access token ของผู้ให้บริการขนส่ง (เช่น ไปรษณีย์ไทย) ใช้โดย Edge Function เท่านั้น';

revoke all on table private.carrier_tokens from anon, authenticated;

-- ----------------------------------------------------------------------------
-- 3) ตาราง public.shipments — การจัดส่ง (ต่อร้านต่อออเดอร์)
-- ----------------------------------------------------------------------------
create table if not exists public.shipments (
  id bigint generated always as identity primary key,
  order_id integer not null references public.orders(id) on delete cascade,
  shop_id integer null references public.shops(id) on delete set null,
  carrier_code text not null references public.carriers(code),
  tracking_no text not null check (tracking_no ~ '^[A-Za-z0-9-]{6,40}$'),
  status text not null default 'pending'
    check (status in ('pending','info_received','in_transit','out_for_delivery','delivered','failed_attempt','returned','exception','unknown')),
  last_event_at timestamptz null,
  last_polled_at timestamptz null,
  delivered_at timestamptz null,
  created_by integer null references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.shipments is 'การจัดส่งพัสดุ หนึ่งแถวต่อหนึ่งร้านค้าต่อหนึ่งออเดอร์ (shop_id = null คือแอดมินจัดส่งทั้งออเดอร์/ข้อมูลเก่า)';
comment on column public.shipments.shop_id is 'ร้านค้าที่จัดส่ง; null = แอดมินจัดส่งรวมทั้งออเดอร์หรือข้อมูลเก่า';
comment on column public.shipments.status is 'สถานะพัสดุที่ normalize แล้ว ไม่ใช่โค้ดดิบของผู้ให้บริการ';
comment on column public.shipments.last_polled_at is 'เวลาที่ดึงสถานะจาก API ผู้ให้บริการล่าสุด (ใช้จัดลำดับ poll)';

-- unique (order_id, shop_id) — VERIFY: "nulls not distinct" ต้องการ PostgreSQL 15+
-- (โปรเจกต์ Supabase ใหม่เป็น PG15/16 อยู่แล้วตามปกติ) หากโปรเจกต์จริงเป็นเวอร์ชันต่ำกว่า
-- ให้ลบ index นี้แล้วใช้ expression index ด้านล่างแทน (คอมเมนต์ไว้)
do $$
begin
  if not exists (
    select 1 from pg_indexes
    where schemaname = 'public' and tablename = 'shipments' and indexname = 'shipments_order_shop_key'
  ) then
    begin
      execute 'create unique index shipments_order_shop_key on public.shipments (order_id, shop_id) nulls not distinct';
    exception when syntax_error or feature_not_supported then
      -- fallback สำหรับ PostgreSQL < 15: ใช้ coalesce ทำ expression unique index
      execute 'create unique index shipments_order_shop_key on public.shipments (order_id, coalesce(shop_id, 0))';
    end;
  end if;
end $$;

create unique index if not exists shipments_carrier_tracking_key on public.shipments (carrier_code, tracking_no);
create index if not exists shipments_last_polled_due_idx on public.shipments (last_polled_at)
  where status not in ('delivered', 'returned');
create index if not exists shipments_order_id_idx on public.shipments (order_id);
create index if not exists shipments_shop_id_idx on public.shipments (shop_id);

drop trigger if exists shipments_touch_updated_at on public.shipments;
create trigger shipments_touch_updated_at
  before update on public.shipments
  for each row execute function app.touch_updated_at();

-- ----------------------------------------------------------------------------
-- 4) ตาราง public.shipment_events — ประวัติสถานะพัสดุ
-- ----------------------------------------------------------------------------
create table if not exists public.shipment_events (
  id bigint generated always as identity primary key,
  shipment_id bigint not null references public.shipments(id) on delete cascade,
  event_at timestamptz not null,
  status text not null
    check (status in ('pending','info_received','in_transit','out_for_delivery','delivered','failed_attempt','returned','exception','unknown')),
  carrier_status_code text null,
  description text null,
  location text null,
  raw jsonb null,
  created_at timestamptz not null default now()
);

comment on table public.shipment_events is 'ประวัติเหตุการณ์สถานะพัสดุ (normalize แล้ว) ดึงมาจาก API ของผู้ให้บริการขนส่ง';
comment on column public.shipment_events.raw is 'ข้อมูลดิบจากผู้ให้บริการ (เก็บไว้ debug เท่านั้น)';

create unique index if not exists shipment_events_dedupe_key
  on public.shipment_events (shipment_id, event_at, carrier_status_code);
create index if not exists shipment_events_shipment_idx
  on public.shipment_events (shipment_id, event_at desc);

-- ----------------------------------------------------------------------------
-- 5) RLS: carriers (อ่านได้สาธารณะเฉพาะที่เปิดใช้งาน + คอลัมน์ไม่ลับ)
-- ----------------------------------------------------------------------------
alter table public.carriers enable row level security;

revoke all on public.carriers from anon, authenticated;
-- sort_order included: harmless client-side display ordering, not secret
-- (unlike settings/poll_interval_minutes/updated_by, kept admin-only via
-- admin-shipping-config per the note below)
grant select (code, name_th, adapter, tracking_url_template, sort_order) on public.carriers to anon, authenticated;

drop policy if exists carriers_select_public on public.carriers;
create policy carriers_select_public on public.carriers
  for select to anon, authenticated
  using (is_enabled);

-- หมายเหตุ: แอดมินอ่าน/เขียนคอลัมน์ทั้งหมด (รวม settings/poll_interval_minutes) ผ่าน
-- Edge Function admin-shipping-config ด้วย service role (ไม่ผ่าน PostgREST โดยตรง)
-- เพื่อไม่ต้องเปิดคอลัมน์เหล่านี้ให้ anon/authenticated ทั่วไป

-- ----------------------------------------------------------------------------
-- 6) RLS: shipments
-- ----------------------------------------------------------------------------
alter table public.shipments enable row level security;

revoke all on public.shipments from anon, authenticated;
grant select on public.shipments to authenticated;

drop policy if exists shipments_select_buyer on public.shipments;
create policy shipments_select_buyer on public.shipments
  for select to authenticated
  using (exists (
    select 1 from public.orders o
    where o.id = shipments.order_id
      and o.user_id = (select app.current_user_id())
  ));

drop policy if exists shipments_select_seller on public.shipments;
create policy shipments_select_seller on public.shipments
  for select to authenticated
  using (shop_id is not null and shop_id = (select app.current_shop_id()));

drop policy if exists shipments_select_admin on public.shipments;
create policy shipments_select_admin on public.shipments
  for select to authenticated
  using ((select app.is_admin()));

-- ไม่มี grant insert/update/delete ให้ anon/authenticated: เขียนได้ผ่าน
-- upsert_shipment()/svc_record_shipment_events() (SECURITY DEFINER, เจ้าของตาราง
-- จึงข้าม RLS ได้ตามกฎใน DESIGN-V2.md ส่วน D "force row level security ไม่ถูกใช้")

-- ----------------------------------------------------------------------------
-- 7) RLS: shipment_events
-- ----------------------------------------------------------------------------
alter table public.shipment_events enable row level security;

revoke all on public.shipment_events from anon, authenticated;
grant select on public.shipment_events to authenticated;

drop policy if exists shipment_events_select_buyer on public.shipment_events;
create policy shipment_events_select_buyer on public.shipment_events
  for select to authenticated
  using (exists (
    select 1 from public.shipments s
    join public.orders o on o.id = s.order_id
    where s.id = shipment_events.shipment_id
      and o.user_id = (select app.current_user_id())
  ));

drop policy if exists shipment_events_select_seller on public.shipment_events;
create policy shipment_events_select_seller on public.shipment_events
  for select to authenticated
  using (exists (
    select 1 from public.shipments s
    where s.id = shipment_events.shipment_id
      and s.shop_id is not null
      and s.shop_id = (select app.current_shop_id())
  ));

drop policy if exists shipment_events_select_admin on public.shipment_events;
create policy shipment_events_select_admin on public.shipment_events
  for select to authenticated
  using ((select app.is_admin()));

-- ----------------------------------------------------------------------------
-- 8) RPC: upsert_shipment — ผู้ขาย (ร้านตัวเอง) หรือแอดมิน กรอก/แก้เลขพัสดุ
-- ----------------------------------------------------------------------------
create or replace function public.upsert_shipment(
  p_order_id integer,
  p_carrier_code text,
  p_tracking_no text,
  p_shop_id integer default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_uid integer := app.current_user_id();
  v_is_admin boolean := app.is_admin();
  v_order record;
  v_shop_id integer;
  v_carrier record;
  v_conflict record;
  v_existing record;
  v_shipment_id bigint;
  v_group record;
  v_all_shipped boolean;
  v_new_status text;
begin
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'NOT_AUTHENTICATED', detail = 'กรุณาเข้าสู่ระบบ';
  end if;

  select o.* into v_order from public.orders o where o.id = p_order_id for update;
  if v_order is null then
    raise exception using errcode = 'P0001', message = 'NOT_FOUND', detail = 'ไม่พบคำสั่งซื้อ';
  end if;
  if v_order.status not in ('paid', 'shipped') then
    raise exception using errcode = 'P0001', message = 'INVALID_STATE', detail = 'คำสั่งซื้อนี้ยังไม่พร้อมจัดส่ง หรือจัดส่งไปแล้ว';
  end if;

  if v_is_admin then
    v_shop_id := p_shop_id;
  else
    v_shop_id := app.current_shop_id();
    if v_shop_id is null then
      raise exception using errcode = 'P0001', message = 'SHOP_NOT_APPROVED', detail = 'ร้านค้าของคุณยังไม่ได้รับการอนุมัติ';
    end if;
    if not exists (
      select 1 from public.order_items oi where oi.order_id = p_order_id and oi.shop_id = v_shop_id
    ) then
      raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'คุณไม่มีสินค้าในคำสั่งซื้อนี้';
    end if;
  end if;

  select c.* into v_carrier from public.carriers c where c.code = p_carrier_code;
  if v_carrier is null or not v_carrier.is_enabled then
    raise exception using errcode = 'P0001', message = 'CARRIER_DISABLED', detail = 'ผู้ให้บริการขนส่งนี้ยังไม่พร้อมใช้งาน';
  end if;

  if p_tracking_no is null or p_tracking_no !~ '^[A-Za-z0-9-]{6,40}$' then
    raise exception using errcode = 'P0001', message = 'TRACKING_INVALID', detail = 'เลขพัสดุไม่ถูกต้อง';
  end if;

  select s.* into v_conflict
  from public.shipments s
  where s.carrier_code = p_carrier_code
    and s.tracking_no = p_tracking_no
    and not (s.order_id = p_order_id and s.shop_id is not distinct from v_shop_id)
  limit 1;

  if v_conflict is not null then
    raise exception using errcode = 'P0001', message = 'TRACKING_IN_USE', detail = 'เลขพัสดุนี้ถูกใช้โดยคำสั่งซื้ออื่นแล้ว';
  end if;

  select s.* into v_existing
  from public.shipments s
  where s.order_id = p_order_id and s.shop_id is not distinct from v_shop_id
  for update;

  if v_existing is null then
    insert into public.shipments (order_id, shop_id, carrier_code, tracking_no, status, created_by)
    values (p_order_id, v_shop_id, p_carrier_code, p_tracking_no, 'pending', v_uid)
    returning id into v_shipment_id;
  else
    v_shipment_id := v_existing.id;
    if v_existing.carrier_code is distinct from p_carrier_code
       or v_existing.tracking_no is distinct from p_tracking_no then
      delete from public.shipment_events where shipment_id = v_existing.id;
      update public.shipments
        set carrier_code = p_carrier_code,
            tracking_no = p_tracking_no,
            status = 'pending',
            last_event_at = null,
            last_polled_at = null,
            delivered_at = null,
            updated_at = now()
        where id = v_existing.id;
    end if;
  end if;

  v_all_shipped := true;
  for v_group in
    select distinct oi.shop_id as grp_shop_id from public.order_items oi where oi.order_id = p_order_id
  loop
    if not exists (
      select 1 from public.shipments s2
      where s2.order_id = p_order_id and s2.shop_id is not distinct from v_group.grp_shop_id
    ) then
      v_all_shipped := false;
      exit;
    end if;
  end loop;

  v_new_status := v_order.status;
  if v_order.status = 'paid' and (v_all_shipped or (v_is_admin and p_shop_id is null)) then
    update public.orders
      set status = 'shipped', shipped_at = now(), updated_at = now()
      where id = p_order_id;
    v_new_status := 'shipped';
  end if;

  begin
    perform app.write_audit(
      v_uid,
      case when v_is_admin then 'admin' else 'user' end,
      'shipment.upserted',
      'shipment',
      v_shipment_id::text,
      jsonb_build_object('order_id', p_order_id, 'shop_id', v_shop_id, 'carrier_code', p_carrier_code, 'tracking_no', p_tracking_no),
      null
    );
  exception when undefined_function then
    -- VERIFY: app.write_audit(...) exact signature is defined by BE-1 (migration #2);
    -- swallow so a signature mismatch never blocks the shipment update itself.
    null;
  end;

  return jsonb_build_object('shipment_id', v_shipment_id, 'order_status', v_new_status);
end;
$fn$;

revoke all on function public.upsert_shipment(integer, text, text, integer) from public, anon;
grant execute on function public.upsert_shipment(integer, text, text, integer) to authenticated;

-- ----------------------------------------------------------------------------
-- 9) Service-only functions ใช้โดย Edge Functions (shipment-track / shipment-poll)
-- ----------------------------------------------------------------------------
create or replace function public.svc_record_shipment_events(
  p_shipment_id bigint,
  p_events jsonb,
  p_status text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_ev jsonb;
  v_max_event_at timestamptz;
  v_order_id integer;
begin
  if p_status not in ('pending','info_received','in_transit','out_for_delivery','delivered','failed_attempt','returned','exception','unknown') then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'สถานะพัสดุไม่ถูกต้อง';
  end if;

  for v_ev in select * from jsonb_array_elements(coalesce(p_events, '[]'::jsonb))
  loop
    insert into public.shipment_events (shipment_id, event_at, status, carrier_status_code, description, location, raw)
    values (
      p_shipment_id,
      (v_ev->>'event_at')::timestamptz,
      v_ev->>'status',
      v_ev->>'carrier_status_code',
      v_ev->>'description',
      v_ev->>'location',
      v_ev
    )
    on conflict (shipment_id, event_at, carrier_status_code) do nothing;
  end loop;

  select max(e.event_at) into v_max_event_at from public.shipment_events e where e.shipment_id = p_shipment_id;

  update public.shipments
    set status = p_status,
        last_event_at = coalesce(v_max_event_at, last_event_at),
        last_polled_at = now(),
        delivered_at = case when p_status = 'delivered' and delivered_at is null then now() else delivered_at end,
        updated_at = now()
    where id = p_shipment_id
    returning order_id into v_order_id;

  if p_status = 'delivered' and v_order_id is not null then
    if not exists (select 1 from public.shipments s where s.order_id = v_order_id and s.status <> 'delivered') then
      update public.orders
        set status = 'completed', completed_at = now(), updated_at = now()
        where id = v_order_id and status = 'shipped';
    end if;
  end if;

  return jsonb_build_object('shipment_id', p_shipment_id, 'order_id', v_order_id, 'status', p_status);
end;
$fn$;

revoke all on function public.svc_record_shipment_events(bigint, jsonb, text) from public, anon, authenticated;
grant execute on function public.svc_record_shipment_events(bigint, jsonb, text) to service_role;

create or replace function public.svc_carrier_token_get(p_carrier_code text)
returns table (token text, expires_at timestamptz)
language sql
security definer
set search_path = ''
stable
as $fn$
  select t.token, t.expires_at
  from private.carrier_tokens t
  where t.carrier_code = p_carrier_code
    and t.expires_at is not null
    and t.expires_at > now();
$fn$;

revoke all on function public.svc_carrier_token_get(text) from public, anon, authenticated;
grant execute on function public.svc_carrier_token_get(text) to service_role;

create or replace function public.svc_carrier_token_set(
  p_carrier_code text,
  p_token text,
  p_expires_at timestamptz
) returns void
language plpgsql
security definer
set search_path = ''
as $fn$
begin
  insert into private.carrier_tokens (carrier_code, token, expires_at, updated_at)
  values (p_carrier_code, p_token, p_expires_at, now())
  on conflict (carrier_code) do update
    set token = excluded.token,
        expires_at = excluded.expires_at,
        updated_at = now();
end;
$fn$;

revoke all on function public.svc_carrier_token_set(text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.svc_carrier_token_set(text, text, timestamptz) to service_role;

create or replace function public.svc_shipments_due_for_poll(p_limit integer default 100)
returns table (
  shipment_id bigint,
  order_id integer,
  carrier_code text,
  tracking_no text,
  last_polled_at timestamptz
)
language sql
security definer
set search_path = ''
stable
as $fn$
  select s.id, s.order_id, s.carrier_code, s.tracking_no, s.last_polled_at
  from public.shipments s
  join public.carriers c on c.code = s.carrier_code
  where c.adapter <> 'manual'
    and c.is_enabled
    and s.status not in ('delivered', 'returned')
  order by s.last_polled_at nulls first
  limit greatest(1, least(coalesce(p_limit, 100), 500));
$fn$;

revoke all on function public.svc_shipments_due_for_poll(integer) from public, anon, authenticated;
grant execute on function public.svc_shipments_due_for_poll(integer) to service_role;

commit;
