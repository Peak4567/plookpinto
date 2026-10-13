-- ============================================================================
-- Migration: qc (V3, M10)
-- Package: BE-8 (QC)
-- วันที่: 2026-10-13
-- ทำซ้ำได้ (idempotent)
--
-- ขอบเขต (DESIGN-V3 B.11, C.9, C.0)
--   1) public.qc_criteria + seed 5 แถวเริ่มต้น (เกณฑ์ตรวจรับสินค้า)
--   2) public.qc_records (บันทึกผลการตรวจรับ รับ/ตีกลับ + รูปหลักฐาน)
--   3) public.stock_movements.reason: เพิ่มค่า 'qc_reject'
--   4) RPC: list_qc_criteria, admin_upsert_qc_criteria, staff_record_qc,
--      staff_list_qc_records, admin_list_qc_records, admin_ack_qc_shortfall,
--      admin_qc_shop_stats
--
-- กฎสต็อก: การตีกลับตัดสต็อกผ่าน ledger เดิมเท่านั้น (trigger
-- app.products_stock_ledger ของ 20261010000400) โดยตั้ง GUC
-- plk.stock_reason = 'qc_reject' และ plk.stock_note = 'QC #<id>' ก่อน UPDATE
-- ที่แตะคอลัมน์ stock เพียงอย่างเดียว (ผ่าน early-return ของ products_before_write)
--
-- รูปหลักฐานต้องอยู่ใน private-docs ภายใต้ <auth.uid()>/qc/ (เทียบ refunds ใน
-- 20261010000500)
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1) public.qc_criteria — เกณฑ์การตรวจรับสินค้า (B.11)
-- ----------------------------------------------------------------------------

create table if not exists public.qc_criteria (
  id integer generated always as identity primary key,
  category text not null check (char_length(category) between 1 and 60),
  title text not null check (char_length(title) between 1 and 120),
  description text null check (description is null or char_length(description) <= 1000),
  example_image_url text null check (example_image_url is null or char_length(example_image_url) <= 500),
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_by integer null references public.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

comment on table public.qc_criteria is 'เกณฑ์การตรวจรับสินค้า (QC) ที่เจ้าหน้าที่ใช้เทียบตอนรับของ — แอดมินเป็นผู้จัดการ';
comment on column public.qc_criteria.category is 'หมวดสินค้า เช่น ผักใบ, ผลไม้ (≤ 60 ตัวอักษร)';
comment on column public.qc_criteria.example_image_url is 'ลิงก์รูปตัวอย่าง (public-media ของระบบ) หรือ NULL';
comment on column public.qc_criteria.is_active is 'false = ซ่อนจากเจ้าหน้าที่และผู้ซื้อ (แอดมินยังเห็น)';

drop trigger if exists qc_criteria_touch_updated_at on public.qc_criteria;
create trigger qc_criteria_touch_updated_at
  before update on public.qc_criteria
  for each row execute function app.touch_updated_at();

alter table public.qc_criteria enable row level security;

revoke all on table public.qc_criteria from anon, authenticated;
grant select on table public.qc_criteria to authenticated;

drop policy if exists qc_criteria_select_active on public.qc_criteria;
create policy qc_criteria_select_active on public.qc_criteria
  for select to authenticated
  using (is_active);

-- seed 5 แถวเริ่มต้น (idempotent: ข้ามถ้ามีหมวด+ข้อความเดิมอยู่แล้ว)
insert into public.qc_criteria (category, title, description, sort_order)
select v.category, 'เกณฑ์ตัวอย่าง — แอดมินแก้ไข', 'เกณฑ์ตัวอย่าง — แอดมินแก้ไข', v.sort_order
from (values
  ('ผักใบ', 1),
  ('ผลไม้', 2),
  ('เนื้อสัตว์/อาหารทะเล', 3),
  ('ไข่/นม', 4),
  ('ทั่วไป', 5)
) as v(category, sort_order)
where not exists (
  select 1 from public.qc_criteria c
  where c.category = v.category
    and c.title = 'เกณฑ์ตัวอย่าง — แอดมินแก้ไข'
);

-- ----------------------------------------------------------------------------
-- 2) public.qc_records — ผลการตรวจรับสินค้า (B.11)
-- ----------------------------------------------------------------------------

create table if not exists public.qc_records (
  id bigint generated always as identity primary key,
  product_id integer not null references public.products(id) on delete cascade,
  shop_id integer null references public.shops(id) on delete set null,
  accepted_qty integer not null default 0 check (accepted_qty >= 0),
  rejected_qty integer not null default 0 check (rejected_qty >= 0),
  reason text null,
  note text null check (note is null or char_length(note) <= 500),
  photo_paths text[] not null default '{}',
  criteria_id integer null references public.qc_criteria(id) on delete set null,
  stock_deducted integer not null default 0 check (stock_deducted >= 0),
  shortfall_qty integer not null default 0 check (shortfall_qty >= 0),
  shortfall_ack_at timestamptz null,
  shortfall_ack_by integer null references public.users(id) on delete set null,
  shortfall_note text null,
  recorded_by integer not null references public.users(id),
  recorded_at timestamptz not null default now()
);

comment on table public.qc_records is 'ผลการตรวจรับสินค้า (QC) รายครั้ง: จำนวนรับ/ตีกลับ, เหตุผล, รูปหลักฐาน และยอดขาดสต็อก';
comment on column public.qc_records.photo_paths is 'พาธรูปหลักฐานใน private-docs: <auth.uid()>/qc/<uuid>.jpg (1–5 รูปเมื่อมีการตีกลับ)';
comment on column public.qc_records.stock_deducted is 'จำนวนที่ตัดจากสต็อกจริงผ่าน ledger (qc_reject) = min(สต็อกก่อนตรวจ, จำนวนตีกลับ)';
comment on column public.qc_records.shortfall_qty is 'จำนวนตีกลับที่เกินสต็อกคงเหลือ (ออเดอร์ที่จองไปแล้ว) ต้องให้แอดมินจัดการ';
comment on column public.qc_records.shortfall_ack_at is 'เวลาที่แอดมินรับทราบยอดขาดสต็อก';

alter table public.qc_records drop constraint if exists qc_records_accepted_rejected_chk;
alter table public.qc_records add constraint qc_records_accepted_rejected_chk
  check (accepted_qty + rejected_qty > 0);

alter table public.qc_records drop constraint if exists qc_records_reason_chk;
alter table public.qc_records add constraint qc_records_reason_chk
  check (reason is null or reason in ('bruised', 'rotten', 'wrong_spec', 'short_weight', 'bad_temperature', 'packaging', 'expired', 'other'));

alter table public.qc_records drop constraint if exists qc_records_no_reject_reason_chk;
alter table public.qc_records add constraint qc_records_no_reject_reason_chk
  check (rejected_qty > 0 or reason is null);

alter table public.qc_records drop constraint if exists qc_records_reject_fields_chk;
alter table public.qc_records add constraint qc_records_reject_fields_chk
  check (rejected_qty = 0 or (reason is not null and cardinality(photo_paths) between 1 and 5));

alter table public.qc_records drop constraint if exists qc_records_photos_max_chk;
alter table public.qc_records add constraint qc_records_photos_max_chk
  check (cardinality(photo_paths) <= 5);

-- C5: idempotency ของ staff_record_qc — คำขอเดิม (recorded_by + client_request_id) คืนผลเดิม
alter table public.qc_records add column if not exists client_request_id uuid null;
alter table public.qc_records add column if not exists client_result jsonb null;

comment on column public.qc_records.client_request_id is 'uuid ที่ฟอร์มสร้างต่อหนึ่งการบันทึก (ใช้กันบันทึกซ้ำเมื่อเน็ตหลุดแล้วส่งซ้ำ) — ไม่ซ้ำต่อผู้บันทึก';
comment on column public.qc_records.client_result is 'ผลลัพธ์ของการเรียก staff_record_qc ครั้งแรก (ใช้คืนค่าเมื่อ replay)';

create unique index if not exists qc_records_client_request_uidx
  on public.qc_records (recorded_by, client_request_id)
  where client_request_id is not null;

create index if not exists qc_records_recorded_at_idx on public.qc_records (recorded_at desc);
create index if not exists qc_records_shop_recorded_idx on public.qc_records (shop_id, recorded_at desc);
create index if not exists qc_records_open_shortfall_idx on public.qc_records (recorded_at)
  where shortfall_qty > 0 and shortfall_ack_at is null;

alter table public.qc_records enable row level security;

revoke all on table public.qc_records from anon, authenticated;
grant select on table public.qc_records to authenticated;

-- แอดมินเห็นทุกร้าน / ผู้ขายเห็นเฉพาะร้านของตัวเอง (เจ้าหน้าที่อ่านผ่าน RPC เท่านั้น)
drop policy if exists qc_records_select_admin_or_shop on public.qc_records;
create policy qc_records_select_admin_or_shop on public.qc_records
  for select to authenticated
  using (
    app.is_admin()
    or (shop_id is not null and shop_id = (select app.my_shop_id_any()))
  );

-- ----------------------------------------------------------------------------
-- 3) stock_movements.reason: เพิ่ม 'qc_reject' (ลบ CHECK เดิมที่มีคำว่า reason ทั้งหมดก่อน)
-- ----------------------------------------------------------------------------

do $$
declare
  v_con record;
begin
  for v_con in
    select c.conname
    from pg_constraint c
    where c.conrelid = 'public.stock_movements'::regclass
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ilike '%reason%'
  loop
    execute format('alter table public.stock_movements drop constraint %I', v_con.conname);
  end loop;
end $$;

alter table public.stock_movements
  add constraint stock_movements_reason_chk
  check (reason in (
    'initial', 'legacy_backfill', 'seller_adjust', 'admin_adjust',
    'direct_edit', 'order_reserve', 'order_release', 'refund_restock',
    'qc_reject'
  ));

comment on constraint stock_movements_reason_chk on public.stock_movements is 'สาเหตุการเปลี่ยนสต็อก (เพิ่ม qc_reject จากการตรวจรับสินค้า)';

-- ----------------------------------------------------------------------------
-- 4) list_qc_criteria (ผู้ใช้ที่ยืนยันตัวตนแล้ว)
-- ----------------------------------------------------------------------------

create or replace function public.list_qc_criteria(p_include_inactive boolean default false)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid integer := app.current_user_id();
  v_is_admin boolean;
  v_result jsonb;
begin
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'NOT_AUTHENTICATED', detail = 'กรุณาเข้าสู่ระบบ';
  end if;

  v_is_admin := app.is_admin();

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', c.id,
        'category', c.category,
        'title', c.title,
        'description', c.description,
        'example_image_url', c.example_image_url,
        'sort_order', c.sort_order,
        'is_active', c.is_active
      )
      order by c.sort_order, c.id
    ),
    '[]'::jsonb
  )
  into v_result
  from public.qc_criteria c
  where c.is_active
     or (coalesce(p_include_inactive, false) and v_is_admin);

  return v_result;
end;
$$;

comment on function public.list_qc_criteria(boolean) is 'รายการเกณฑ์ตรวจรับสินค้า (เฉพาะที่เปิดใช้งาน; แอดมินขอดูทั้งหมดได้ด้วย p_include_inactive)';

-- ----------------------------------------------------------------------------
-- 5) admin_upsert_qc_criteria (แอดมิน)
-- ----------------------------------------------------------------------------

create or replace function public.admin_upsert_qc_criteria(
  p_id int default null,
  p_category text default null,
  p_title text default null,
  p_description text default null,
  p_example_image_url text default null,
  p_sort_order int default 0,
  p_is_active boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin integer := app.current_user_id();
  v_category text := btrim(coalesce(p_category, ''));
  v_title text := btrim(coalesce(p_title, ''));
  v_description text := nullif(btrim(coalesce(p_description, '')), '');
  v_url text := nullif(btrim(coalesce(p_example_image_url, '')), '');
  v_id integer;
begin
  if not app.is_admin() then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'ไม่มีสิทธิ์เข้าถึง';
  end if;

  if char_length(v_category) < 1 or char_length(v_category) > 60 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'หมวดเกณฑ์ต้องมี 1–60 ตัวอักษร';
  end if;

  if char_length(v_title) < 1 or char_length(v_title) > 120 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'หัวข้อเกณฑ์ต้องมี 1–120 ตัวอักษร';
  end if;

  if v_description is not null and char_length(v_description) > 1000 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'คำอธิบายต้องไม่เกิน 1000 ตัวอักษร';
  end if;

  if v_url is not null and (
       char_length(v_url) > 500
       or v_url not like 'https://%/storage/v1/object/public/public-media/%'
     ) then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'รูปตัวอย่างต้องเป็นลิงก์ public-media ของระบบ';
  end if;

  if p_id is null then
    insert into public.qc_criteria (category, title, description, example_image_url, sort_order, is_active, created_by)
    values (v_category, v_title, v_description, v_url, coalesce(p_sort_order, 0), coalesce(p_is_active, true), v_admin)
    returning id into v_id;
  else
    update public.qc_criteria
       set category = v_category,
           title = v_title,
           description = v_description,
           example_image_url = v_url,
           sort_order = coalesce(p_sort_order, 0),
           is_active = coalesce(p_is_active, true)
     where id = p_id
    returning id into v_id;

    if v_id is null then
      raise exception using errcode = 'P0001', message = 'NOT_FOUND', detail = 'ไม่พบเกณฑ์ตรวจรับสินค้า';
    end if;
  end if;

  perform app.write_audit(v_admin, 'admin', 'qc.criteria_saved', 'qc_criteria', v_id::text,
    jsonb_build_object('category', v_category, 'is_active', coalesce(p_is_active, true)), null);

  return jsonb_build_object('id', v_id);
end;
$$;

comment on function public.admin_upsert_qc_criteria(int, text, text, text, text, int, boolean) is 'แอดมินเพิ่ม/แก้ไขเกณฑ์ตรวจรับสินค้า (รูปตัวอย่างต้องอยู่ใน public-media)';

-- ----------------------------------------------------------------------------
-- 6) staff_record_qc (เจ้าหน้าที่หน้างาน) — ตัวหลักของ QC
-- ----------------------------------------------------------------------------

-- C5: เปลี่ยน signature (เพิ่ม p_client_request_id) — ลบ overload เดิมก่อน กันมีสองเวอร์ชันค้าง
drop function if exists public.staff_record_qc(int, int, int, text, text, text[], int);

create or replace function public.staff_record_qc(
  p_product_id int,
  p_accepted_qty int,
  p_rejected_qty int,
  p_reason text default null,
  p_note text default null,
  p_photo_paths text[] default '{}',
  p_criteria_id int default null,
  p_client_request_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid integer := app.current_user_id();
  v_auth uuid := auth.uid();
  v_product public.products%rowtype;
  v_accepted integer := p_accepted_qty;
  v_rejected integer := p_rejected_qty;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_photos text[] := coalesce(p_photo_paths, '{}');
  v_path text;
  v_qc_id bigint;
  v_stock_before integer;
  v_applied integer := 0;
  v_shortfall integer := 0;
  v_warning text := null;
  v_replay jsonb;
  v_result jsonb;
begin
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'NOT_AUTHENTICATED', detail = 'กรุณาเข้าสู่ระบบ';
  end if;

  if not app.is_onsite_staff() then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'เฉพาะเจ้าหน้าที่หน้างาน';
  end if;

  -- idempotency: คำขอซ้ำ (ผู้บันทึกคนเดิม + client_request_id เดิม) คืนผลเดิม ไม่แตะสต็อก/รูปซ้ำ
  -- advisory lock กันสองคำขอพร้อมกันที่ uuid เดียวกันเขียนซ้ำ
  if p_client_request_id is not null then
    perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':qc:' || p_client_request_id::text, 0));

    select r.client_result into v_replay
    from public.qc_records r
    where r.recorded_by = v_uid and r.client_request_id = p_client_request_id;

    if v_replay is not null then
      return v_replay || jsonb_build_object('replayed', true);
    end if;
  end if;

  -- จำนวน: แต่ละค่า 0..100000 และรวมต้องมากกว่า 0
  if v_accepted is null or v_rejected is null
     or v_accepted < 0 or v_accepted > 100000
     or v_rejected < 0 or v_rejected > 100000
     or v_accepted + v_rejected <= 0 then
    raise exception using errcode = 'P0001', message = 'QC_QTY_INVALID', detail = 'จำนวนไม่ถูกต้อง';
  end if;

  -- เหตุผล: จำเป็นเฉพาะเมื่อมีการตีกลับ
  if v_rejected > 0 then
    if v_reason is null or v_reason not in ('bruised', 'rotten', 'wrong_spec', 'short_weight', 'bad_temperature', 'packaging', 'expired', 'other') then
      raise exception using errcode = 'P0001', message = 'QC_REASON_REQUIRED', detail = 'กรุณาเลือกเหตุผลที่ตีกลับ';
    end if;
  else
    v_reason := null;
  end if;

  -- รูปหลักฐาน: 1–5 รูปเมื่อตีกลับ และไม่เกิน 5 รูปเสมอ
  if cardinality(v_photos) > 5 then
    raise exception using errcode = 'P0001', message = 'QC_PHOTO_REQUIRED', detail = 'แนบรูปหลักฐานได้สูงสุด 5 รูป';
  end if;

  if v_rejected > 0 and cardinality(v_photos) < 1 then
    raise exception using errcode = 'P0001', message = 'QC_PHOTO_REQUIRED', detail = 'ต้องแนบรูปหลักฐาน 1–5 รูปเมื่อตีกลับสินค้า';
  end if;

  -- พาธต้องอยู่ใน private-docs ภายใต้ <auth.uid()>/qc/ (เทียบ refunds)
  foreach v_path in array v_photos
  loop
    if v_auth is null
       or v_path is null
       or v_path not like (v_auth::text || '/qc/%')
       or position('..' in v_path) > 0
       or char_length(v_path) > 300 then
      raise exception using errcode = 'P0001', message = 'INVALID_PATH', detail = 'พาธรูปหลักฐานไม่ถูกต้อง';
    end if;
  end loop;

  if v_note is not null and char_length(v_note) > 500 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'หมายเหตุต้องไม่เกิน 500 ตัวอักษร';
  end if;

  if p_criteria_id is not null and not exists (
       select 1 from public.qc_criteria c where c.id = p_criteria_id
     ) then
    raise exception using errcode = 'P0001', message = 'NOT_FOUND', detail = 'ไม่พบเกณฑ์ตรวจรับสินค้า';
  end if;

  -- สินค้า: ล็อกแถวก่อนอ่านสต็อก
  select * into v_product from public.products where id = p_product_id for update;
  if v_product.id is null then
    raise exception using errcode = 'P0001', message = 'NOT_FOUND', detail = 'ไม่พบสินค้า';
  end if;

  v_stock_before := coalesce(v_product.stock, 0);

  insert into public.qc_records (
    product_id, shop_id, accepted_qty, rejected_qty, reason, note,
    photo_paths, criteria_id, recorded_by, client_request_id
  ) values (
    p_product_id, v_product.shop_id, v_accepted, v_rejected, v_reason, v_note,
    v_photos, p_criteria_id, v_uid, p_client_request_id
  )
  returning id into v_qc_id;

  -- ตัดสต็อกผ่าน ledger เท่าที่มีอยู่ (เฉพาะคอลัมน์ stock; ไม่แตะ sold/status/price)
  v_applied := least(greatest(v_stock_before, 0), v_rejected);

  if v_applied > 0 then
    perform set_config('plk.stock_reason', 'qc_reject', true);
    perform set_config('plk.stock_note', 'QC #' || v_qc_id::text, true);

    update public.products set stock = stock - v_applied where id = p_product_id;

    perform set_config('plk.stock_reason', '', true);
    perform set_config('plk.stock_note', '', true);
  end if;

  v_shortfall := v_rejected - v_applied;

  update public.qc_records
     set stock_deducted = v_applied,
         shortfall_qty = v_shortfall
   where id = v_qc_id;

  if v_shortfall > 0 then
    v_warning := 'จำนวนที่ตีกลับมากกว่าสต็อกคงเหลือ ' || v_shortfall::text || ' ชิ้น — ต้องแจ้งแอดมินจัดการออเดอร์ที่ได้รับผลกระทบ';
  end if;

  perform app.write_audit(v_uid, case when app.is_admin() then 'admin' else 'user' end,
    'qc.recorded', 'qc_record', v_qc_id::text,
    jsonb_build_object(
      'product_id', p_product_id,
      'accepted_qty', v_accepted,
      'rejected_qty', v_rejected,
      'stock_deducted', v_applied,
      'shortfall_qty', v_shortfall
    ), null);

  v_result := jsonb_build_object(
    'qc_id', v_qc_id,
    'product_id', p_product_id,
    'shop_id', v_product.shop_id,
    'stock_before', v_stock_before,
    'stock_after', v_stock_before - v_applied,
    'stock_deducted', v_applied,
    'shortfall_qty', v_shortfall,
    'warning', v_warning,
    'replayed', false
  );

  if p_client_request_id is not null then
    update public.qc_records set client_result = v_result where id = v_qc_id;
  end if;

  return v_result;
end;
$$;

comment on function public.staff_record_qc(int, int, int, text, text, text[], int, uuid) is 'เจ้าหน้าที่บันทึกผลตรวจรับสินค้า: รับ/ตีกลับ พร้อมรูปหลักฐาน ตัดสต็อกที่ตีกลับผ่าน ledger (qc_reject); p_client_request_id ทำให้ส่งซ้ำได้อย่างปลอดภัย (replayed=true)';

-- ----------------------------------------------------------------------------
-- 7) staff_list_qc_records (เจ้าหน้าที่) — ค่าเริ่มต้น 7 วันล่าสุด (เวลาไทย)
-- ----------------------------------------------------------------------------

create or replace function public.staff_list_qc_records(
  p_from date default null,
  p_to date default null,
  p_limit int default 50,
  p_offset int default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_to date := coalesce(p_to, app.bkk_today());
  v_from date := coalesce(p_from, v_to - 6);
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 200);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_uid integer := app.current_user_id();
  v_result jsonb;
begin
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'NOT_AUTHENTICATED', detail = 'กรุณาเข้าสู่ระบบ';
  end if;

  if not app.is_onsite_staff() then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'เฉพาะเจ้าหน้าที่หน้างาน';
  end if;

  if v_to < v_from or v_to - v_from > 366 then
    raise exception using errcode = 'P0001', message = 'DATE_INVALID', detail = 'ช่วงวันที่ไม่ถูกต้อง (ต้องไม่เกิน 366 วัน)';
  end if;

  select coalesce(
    jsonb_agg(x.j order by x.recorded_at desc, x.id desc),
    '[]'::jsonb
  )
  into v_result
  from (
    select r.id, r.recorded_at,
      jsonb_build_object(
        'id', r.id,
        'product_id', r.product_id,
        'product_name', p.name,
        'shop_id', r.shop_id,
        'shop_name', s.shop_name,
        'accepted_qty', r.accepted_qty,
        'rejected_qty', r.rejected_qty,
        'reason', r.reason,
        'note', r.note,
        'photo_paths', to_jsonb(r.photo_paths),
        'stock_deducted', r.stock_deducted,
        'shortfall_qty', r.shortfall_qty,
        'recorded_by_name', coalesce(
          nullif(btrim(coalesce(u.first_name, '') || ' ' || coalesce(u.last_name, '')), ''),
          u.username
        ),
        'recorded_at', r.recorded_at
      ) as j
    from public.qc_records r
    left join public.products p on p.id = r.product_id
    left join public.shops s on s.id = r.shop_id
    left join public.users u on u.id = r.recorded_by
    where (r.recorded_at at time zone 'Asia/Bangkok')::date between v_from and v_to
      -- C6: เจ้าหน้าที่เห็นเฉพาะรายการที่ตนเองบันทึก; แอดมินเห็นทั้งหมด
      and (app.is_admin() or r.recorded_by = v_uid)
    order by r.recorded_at desc, r.id desc
    limit v_limit offset v_offset
  ) x;

  return v_result;
end;
$$;

comment on function public.staff_list_qc_records(date, date, int, int) is 'รายการผลตรวจรับสินค้าของเจ้าหน้าที่ (ค่าเริ่มต้น 7 วันล่าสุดตามเวลาไทย); เจ้าหน้าที่เห็นเฉพาะที่ตนบันทึก แอดมินเห็นทั้งหมด';

-- ----------------------------------------------------------------------------
-- 8) admin_list_qc_records (แอดมิน)
-- ----------------------------------------------------------------------------

create or replace function public.admin_list_qc_records(
  p_from date,
  p_to date,
  p_shop_id int default null,
  p_only_shortfall boolean default false,
  p_limit int default 50,
  p_offset int default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 200);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_result jsonb;
begin
  if not app.is_admin() then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'ไม่มีสิทธิ์เข้าถึง';
  end if;

  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then
    raise exception using errcode = 'P0001', message = 'DATE_INVALID', detail = 'ช่วงวันที่ไม่ถูกต้อง (ต้องไม่เกิน 366 วัน)';
  end if;

  select coalesce(
    jsonb_agg(x.j order by x.recorded_at desc, x.id desc),
    '[]'::jsonb
  )
  into v_result
  from (
    select r.id, r.recorded_at,
      jsonb_build_object(
        'id', r.id,
        'product_id', r.product_id,
        'product_name', p.name,
        'shop_id', r.shop_id,
        'shop_name', s.shop_name,
        'accepted_qty', r.accepted_qty,
        'rejected_qty', r.rejected_qty,
        'reason', r.reason,
        'note', r.note,
        'photo_paths', to_jsonb(r.photo_paths),
        'stock_deducted', r.stock_deducted,
        'shortfall_qty', r.shortfall_qty,
        'recorded_by_name', coalesce(
          nullif(btrim(coalesce(u.first_name, '') || ' ' || coalesce(u.last_name, '')), ''),
          u.username
        ),
        'recorded_at', r.recorded_at,
        'shortfall_ack_at', r.shortfall_ack_at,
        'shortfall_note', r.shortfall_note,
        'criteria_title', c.title
      ) as j
    from public.qc_records r
    left join public.products p on p.id = r.product_id
    left join public.shops s on s.id = r.shop_id
    left join public.users u on u.id = r.recorded_by
    left join public.qc_criteria c on c.id = r.criteria_id
    where (r.recorded_at at time zone 'Asia/Bangkok')::date between p_from and p_to
      and (p_shop_id is null or r.shop_id = p_shop_id)
      and (not coalesce(p_only_shortfall, false) or r.shortfall_qty > 0)
    order by r.recorded_at desc, r.id desc
    limit v_limit offset v_offset
  ) x;

  return v_result;
end;
$$;

comment on function public.admin_list_qc_records(date, date, int, boolean, int, int) is 'แอดมินดูผลตรวจรับสินค้า กรองตามร้าน/เฉพาะยอดขาดสต็อกได้ (ช่วงไม่เกิน 366 วัน)';

-- ----------------------------------------------------------------------------
-- 9) admin_ack_qc_shortfall (แอดมิน)
-- ----------------------------------------------------------------------------

create or replace function public.admin_ack_qc_shortfall(p_qc_id bigint, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin integer := app.current_user_id();
  v_note text := btrim(coalesce(p_note, ''));
  v_shortfall integer;
  v_ack_at timestamptz;
begin
  if not app.is_admin() then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'ไม่มีสิทธิ์เข้าถึง';
  end if;

  if char_length(v_note) < 3 or char_length(v_note) > 1000 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'หมายเหตุต้องมี 3–1000 ตัวอักษร';
  end if;

  select r.shortfall_qty into v_shortfall
  from public.qc_records r
  where r.id = p_qc_id
  for update;

  if not found then
    raise exception using errcode = 'P0001', message = 'NOT_FOUND', detail = 'ไม่พบรายการตรวจรับสินค้า';
  end if;

  if v_shortfall <= 0 then
    raise exception using errcode = 'P0001', message = 'INVALID_STATE', detail = 'รายการนี้ไม่มียอดขาดสต็อก';
  end if;

  update public.qc_records
     set shortfall_ack_at = now(),
         shortfall_ack_by = v_admin,
         shortfall_note = v_note
   where id = p_qc_id
  returning shortfall_ack_at into v_ack_at;

  perform app.write_audit(v_admin, 'admin', 'qc.shortfall_acked', 'qc_record', p_qc_id::text,
    jsonb_build_object('shortfall_qty', v_shortfall, 'note', v_note), null);

  return jsonb_build_object('qc_id', p_qc_id, 'shortfall_ack_at', v_ack_at);
end;
$$;

comment on function public.admin_ack_qc_shortfall(bigint, text) is 'แอดมินรับทราบยอดตีกลับที่เกินสต็อก พร้อมบันทึกหมายเหตุการจัดการ';

-- ----------------------------------------------------------------------------
-- 10) admin_qc_shop_stats (แอดมิน) — อัตราตีกลับ = rejected ÷ (accepted + rejected)
-- ----------------------------------------------------------------------------

create or replace function public.admin_qc_shop_stats(p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if not app.is_admin() then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'ไม่มีสิทธิ์เข้าถึง';
  end if;

  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then
    raise exception using errcode = 'P0001', message = 'DATE_INVALID', detail = 'ช่วงวันที่ไม่ถูกต้อง (ต้องไม่เกิน 366 วัน)';
  end if;

  with base as (
    select r.*
    from public.qc_records r
    where (r.recorded_at at time zone 'Asia/Bangkok')::date between p_from and p_to
  ),
  agg as (
    select b.shop_id,
           count(*)::integer as records,
           coalesce(sum(b.accepted_qty), 0)::bigint as accepted_qty,
           coalesce(sum(b.rejected_qty), 0)::bigint as rejected_qty,
           coalesce(sum(b.shortfall_qty), 0)::bigint as shortfall_qty
    from base b
    group by b.shop_id
  ),
  top_reason as (
    select distinct on (x.shop_id) x.shop_id, x.reason
    from (
      select b.shop_id, b.reason, sum(b.rejected_qty) as q
      from base b
      where b.rejected_qty > 0 and b.reason is not null
      group by b.shop_id, b.reason
    ) x
    order by x.shop_id, x.q desc, x.reason
  ),
  rows_ as (
    select a.shop_id,
           s.shop_name,
           a.records,
           a.accepted_qty,
           a.rejected_qty,
           a.shortfall_qty,
           t.reason as top_reason,
           round(a.rejected_qty::numeric / nullif(a.accepted_qty + a.rejected_qty, 0), 4) as reject_rate
    from agg a
    left join public.shops s on s.id = a.shop_id
    left join top_reason t on t.shop_id is not distinct from a.shop_id
  )
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'shop_id', r.shop_id,
        'shop_name', r.shop_name,
        'records', r.records,
        'accepted_qty', r.accepted_qty,
        'rejected_qty', r.rejected_qty,
        'reject_rate', r.reject_rate,
        'shortfall_qty', r.shortfall_qty,
        'top_reason', r.top_reason
      )
      order by r.reject_rate desc nulls last, r.shop_id nulls last
    ),
    '[]'::jsonb
  )
  into v_result
  from rows_ r;

  return v_result;
end;
$$;

comment on function public.admin_qc_shop_stats(date, date) is 'สถิติการตีกลับสินค้าแยกตามร้าน (อัตรา = ตีกลับ ÷ (รับ + ตีกลับ)) เรียงจากอัตราสูงสุด';

-- ----------------------------------------------------------------------------
-- 11) grants (revoke from public/anon, then explicit authenticated)
-- ----------------------------------------------------------------------------

revoke all on function public.list_qc_criteria(boolean) from public, anon;
grant execute on function public.list_qc_criteria(boolean) to authenticated;

revoke all on function public.admin_upsert_qc_criteria(int, text, text, text, text, int, boolean) from public, anon;
grant execute on function public.admin_upsert_qc_criteria(int, text, text, text, text, int, boolean) to authenticated;

revoke all on function public.staff_record_qc(int, int, int, text, text, text[], int, uuid) from public, anon;
grant execute on function public.staff_record_qc(int, int, int, text, text, text[], int, uuid) to authenticated;

revoke all on function public.staff_list_qc_records(date, date, int, int) from public, anon;
grant execute on function public.staff_list_qc_records(date, date, int, int) to authenticated;

revoke all on function public.admin_list_qc_records(date, date, int, boolean, int, int) from public, anon;
grant execute on function public.admin_list_qc_records(date, date, int, boolean, int, int) to authenticated;

revoke all on function public.admin_ack_qc_shortfall(bigint, text) from public, anon;
grant execute on function public.admin_ack_qc_shortfall(bigint, text) to authenticated;

revoke all on function public.admin_qc_shop_stats(date, date) from public, anon;
grant execute on function public.admin_qc_shop_stats(date, date) to authenticated;

commit;
