-- ============================================================================
-- Migration: legal_consent (V3 M2)
-- Package: BE-2 (Legal, consent, account deletion)
-- วันที่: 2026-10-13
--
-- เอกสารกฎหมาย (ข้อกำหนดการใช้งาน / นโยบายความเป็นส่วนตัว / MOU ผู้ขาย) แบบ
-- append-only, การยอมรับเอกสาร (user_consents), และ RPC ที่เกี่ยวข้อง
-- ตาม DESIGN-V3.md ส่วน B.2, B.3, B.4, C.0, C.1, D.2 และ Appendix 1
--
-- ข้อควรรู้:
--   * seed ของ seller_mou เป็นค่าทดสอบ (placeholder) เท่านั้น — เนื้อหา MOU จริง
--     แอดมินจะอัปโหลดภายหลังผ่านแอป (admin_publish_legal_document)
--   * Migration นี้ปลอดภัยที่จะรันซ้ำได้หลายครั้ง (idempotent)
--   * ต้องรันหลัง M1 (staff enum) และก่อน M3 (account deletion)
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1) public.legal_documents (B.2) — append-only
-- ----------------------------------------------------------------------------

create table if not exists public.legal_documents (
  id bigint generated always as identity primary key,
  doc_type text not null check (doc_type in ('terms', 'privacy', 'seller_mou')),
  version integer not null check (version >= 1),
  title text not null check (char_length(title) between 3 and 200),
  content_md text not null check (char_length(content_md) >= 1 and octet_length(content_md) <= 204800),
  content_sha256 text not null,
  published_at timestamptz not null default now(),
  published_by integer null references public.users(id) on delete set null,
  constraint legal_documents_doc_version_key unique (doc_type, version)
);

create index if not exists legal_documents_doc_version_idx
  on public.legal_documents (doc_type, version desc);

comment on column public.legal_documents.doc_type is 'ประเภทเอกสาร: terms (ข้อกำหนดการใช้งาน) / privacy (นโยบายความเป็นส่วนตัว) / seller_mou (บันทึกข้อตกลงผู้ขาย)';
comment on column public.legal_documents.version is 'หมายเลขเวอร์ชัน เริ่มที่ 1 และเพิ่มขึ้นทีละ 1 ต่อ doc_type';
comment on column public.legal_documents.title is 'ชื่อเอกสารที่แสดงให้ผู้ใช้เห็น (3–200 ตัวอักษร)';
comment on column public.legal_documents.content_md is 'เนื้อหาเอกสารรูปแบบ Markdown (สูงสุด 200 KB)';
comment on column public.legal_documents.content_sha256 is 'ค่า SHA-256 (hex) ของเนื้อหาที่ผ่านการ normalise แล้ว ใช้ยืนยันว่าเนื้อหาที่ผู้ใช้ยอมรับคือฉบับนี้';
comment on column public.legal_documents.published_by is 'แอดมินที่เผยแพร่ (NULL สำหรับ seed)';

alter table public.legal_documents enable row level security;

revoke all on table public.legal_documents from anon, authenticated;
grant select on table public.legal_documents to authenticated;

drop policy if exists legal_documents_select_admin on public.legal_documents;
create policy legal_documents_select_admin on public.legal_documents
  for select to authenticated
  using ((select app.is_admin()));

create or replace function app.legal_documents_immutable()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- ช่องทางฉุกเฉินสำหรับเจ้าของโปรเจกต์เท่านั้น (SQL ตรง) — ต้องตั้ง
  -- set_config('plk.allow_legal_edit', 'on', true) ในทรานแซกชันนั้นก่อน
  if coalesce(current_setting('plk.allow_legal_edit', true), '') = 'on' then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;

  raise exception using errcode = 'P0001', message = 'FORBIDDEN',
    detail = 'เอกสารกฎหมายที่เผยแพร่แล้วแก้ไขหรือลบไม่ได้ (ให้เผยแพร่เป็นเวอร์ชันใหม่แทน)';
end;
$$;

comment on function app.legal_documents_immutable() is
  'Trigger BEFORE UPDATE OR DELETE ON legal_documents: ห้ามแก้ไข/ลบ (append-only) เว้นแต่ plk.allow_legal_edit = on';

drop trigger if exists legal_documents_immutable on public.legal_documents;
create trigger legal_documents_immutable
before update or delete on public.legal_documents
for each row execute function app.legal_documents_immutable();

-- ----------------------------------------------------------------------------
-- 2) Seeds (Appendix 1) — idempotent
--    terms / privacy = ฉบับร่างเพื่อให้ผู้ดูแลตรวจ
--    seller_mou = ค่าทดสอบเท่านั้น (ห้ามเขียนเนื้อหา MOU จริงที่นี่)
-- ----------------------------------------------------------------------------

insert into public.legal_documents (doc_type, version, title, content_md, content_sha256, published_by)
select v.doc_type, v.version, v.title, v.content_md,
       encode(sha256(convert_to(v.content_md, 'UTF8')), 'hex'), null
from (values ('terms', 1, 'ฉบับร่าง – ข้อกำหนดการใช้งาน PlookPinto', $md$# ข้อกำหนดการใช้งาน PlookPinto (ฉบับร่าง – รอผู้ดูแลตรวจ)

> เอกสารนี้เป็นฉบับร่างที่จัดทำจากแผนโครงการ ผู้ดูแลระบบต้องให้ผู้บริหารโครงการหรือที่ปรึกษากฎหมายตรวจสอบ แล้วอัปโหลดฉบับจริงก่อนเปิดใช้งานจริง

## 1. ผู้ให้บริการ
PlookPinto ("ปลูกปิ่นโต") เป็นโครงการวิสาหกิจจำลองเพื่อการศึกษาของนักเรียน โรงเรียนชลประทานวิทยา ("โครงการ") ทำหน้าที่เป็นตัวกลางให้ผู้ปกครองสั่งจองสินค้าเกษตรสดจากเกษตรกรและร้านค้าในเครือข่ายท้องถิ่น

## 2. การสั่งซื้อและรอบตัดรับ
- ผู้ซื้อสั่งจองล่วงหน้า (Pre-order) และชำระเงินผ่านแอป
- ชำระเงินสำเร็จก่อนเวลาตัดรอบ (ค่าเริ่มต้น 20:00 น.) จะได้รับสินค้าในวันทำการถัดไป หากชำระหลังเวลาตัดรอบจะได้รับในวันทำการถัดจากนั้น
- วันเสาร์ อาทิตย์ และวันหยุดของโรงเรียนไม่มีรอบรับสินค้า
- โครงการอาจจำกัดจำนวนออเดอร์ต่อวัน หากเต็มระบบจะเลื่อนไปวันทำการถัดไป วันรับสินค้าที่แน่นอนจะแจ้งหลังชำระเงิน

## 3. การรับสินค้าที่ประตู 7
- รับสินค้าที่ประตู 7 ภายในเวลาที่แอปแจ้ง (ค่าเริ่มต้นไม่เกิน 17:30 น.) โดยแสดงรหัส 4 หลักในแอปให้เจ้าหน้าที่
- สินค้าที่ไม่ได้รับภายในเวลาที่กำหนดจะเก็บไว้ในตู้เย็นของฝ่ายโภชนาการ โครงการไม่รับประกันความสดใหม่ในวันถัดไป และไม่คืนเงินอัตโนมัติ
- มีบริการจัดส่งพัสดุเป็นทางเลือกเมื่อโครงการเปิดให้บริการ

## 4. การเคลมและการชดเชย
- แจ้งเคลมพร้อมภาพถ่ายภายใน 24 ชั่วโมงหลังรับสินค้า
- การชดเชยทำเป็นคูปองส่วนลดหรือเครดิตในแอปสำหรับการซื้อครั้งต่อไปเป็นหลัก การคืนเงินโดยการโอนเป็นดุลพินิจของผู้ดูแลระบบ
- คูปองใช้ได้ 1 ใบต่อ 1 ออเดอร์ มีวันหมดอายุตามที่แจ้ง และไม่มีการทอนเงินส่วนที่เหลือ

## 5. การชำระเงิน
ชำระด้วยพร้อมเพย์โดยแนบสลิป หรือด้วยเครดิตในกระเป๋าเงินของแอป ระบบตรวจสลิปอัตโนมัติและอาจให้ผู้ดูแลตรวจซ้ำก่อนยืนยันการชำระเงิน

## 6. ความรับผิดชอบ
- [รอผู้บริหารโครงการและที่ปรึกษากฎหมายกำหนด: ความรับผิดกรณีผู้บริโภคเจ็บป่วยหลังบริโภคสินค้า]
- ผู้ซื้อต้องให้ข้อมูลที่ถูกต้องและรักษาบัญชีของตนเอง

## 7. การระงับบัญชี
โครงการอาจระงับบัญชีที่ใช้งานผิดวัตถุประสงค์หรือมีพฤติกรรมทุจริต

## 8. การติดต่อ
ติดต่อโครงการผ่านเมนู ศูนย์ช่วยเหลือ หรือแชทในแอป

## 9. การแก้ไขข้อกำหนด
เมื่อมีการแก้ไข โครงการจะแจ้งในแอปและให้ผู้ใช้กดยอมรับเวอร์ชันใหม่ก่อนใช้งานต่อ$md$)) as v(doc_type, version, title, content_md)
on conflict (doc_type, version) do nothing;

insert into public.legal_documents (doc_type, version, title, content_md, content_sha256, published_by)
select v.doc_type, v.version, v.title, v.content_md,
       encode(sha256(convert_to(v.content_md, 'UTF8')), 'hex'), null
from (values ('privacy', 1, 'ฉบับร่าง – นโยบายความเป็นส่วนตัว PlookPinto', $md$# นโยบายความเป็นส่วนตัว PlookPinto (ฉบับร่าง – รอผู้ดูแลตรวจ)

> เอกสารนี้เป็นฉบับร่างตามพระราชบัญญัติคุ้มครองข้อมูลส่วนบุคคล พ.ศ. 2562 ต้องให้ผู้บริหารโครงการหรือที่ปรึกษากฎหมายตรวจสอบก่อนใช้งานจริง

## 1. ผู้ควบคุมข้อมูลส่วนบุคคล
โครงการ PlookPinto โรงเรียนชลประทานวิทยา ติดต่อผ่านเมนู ศูนย์ช่วยเหลือ หรือแชทในแอป

## 2. ข้อมูลที่เก็บ
- ข้อมูลบัญชี: ชื่อผู้ใช้ ชื่อ-นามสกุล อีเมล เบอร์โทรศัพท์
- ที่อยู่ (เก็บและใช้เฉพาะเมื่อเลือกจัดส่งพัสดุ)
- ประวัติคำสั่งซื้อ การชำระเงิน สลิปโอนเงิน รูปหลักฐานการเคลม
- โทเคนสำหรับการแจ้งเตือนบนอุปกรณ์ (เมื่อผู้ใช้เปิดการแจ้งเตือน)
- บันทึกการยอมรับเอกสาร (เวอร์ชัน เวลา และที่อยู่ไอพีขณะสมัคร)
- ผู้ขาย: เอกสารยืนยันตัวตนร้านค้า

## 3. วัตถุประสงค์
ให้บริการสั่งซื้อและรับสินค้า ตรวจสอบการชำระเงิน ป้องกันการทุจริต แจ้งสถานะคำสั่งซื้อ ดูแลหลังการขาย และปฏิบัติตามกฎหมายที่เกี่ยวข้อง

## 4. การเปิดเผยข้อมูล
- ร้านค้าที่ถูกสั่งซื้อ: ชื่อผู้ซื้อและรายการสินค้า (ที่อยู่เฉพาะกรณีจัดส่ง)
- เจ้าหน้าที่หน้างานของโครงการ (นักเรียนและฝ่ายโภชนาการ): ชื่อ-นามสกุลและรายการสินค้าเพื่อส่งมอบ ไม่เห็นเบอร์โทรและที่อยู่
- ผู้ให้บริการระบบ: ฐานข้อมูลและพื้นที่จัดเก็บไฟล์ บริการตรวจสลิป ขนส่ง และบริการแจ้งเตือน
- หน่วยงานรัฐเมื่อกฎหมายกำหนด

## 5. ระยะเวลาเก็บรักษา
[รอผู้บริหารโครงการและที่ปรึกษากฎหมายกำหนดระยะเวลา] ข้อมูลธุรกรรมที่ต้องเก็บตามกฎหมายบัญชีจะเก็บต่อโดยไม่ระบุตัวตนหลังลบบัญชี

## 6. สิทธิของเจ้าของข้อมูล
ขอเข้าถึง แก้ไข คัดค้าน ถอนความยินยอม (เช่นปิดการแจ้งเตือน) และขอลบบัญชีได้ที่ ตั้งค่า › ความเป็นส่วนตัว

## 7. การลบบัญชี
เมื่อผู้ดูแลอนุมัติ ข้อมูลส่วนบุคคลจะถูกลบหรือทำให้ไม่สามารถระบุตัวตนได้ ยกเว้นข้อมูลธุรกรรมที่กฎหมายกำหนดให้เก็บ การลบทำไม่ได้หากยังมีคำสั่งซื้อที่ไม่เสร็จสิ้นหรือร้านค้าที่เปิดอยู่

## 8. ความปลอดภัย
ใช้การยืนยันตัวตนสองขั้นตอนด้วยรหัสทางอีเมล เอกสารสำคัญเก็บในพื้นที่ส่วนตัวที่จำกัดสิทธิ์ และบันทึกการเข้าถึงข้อมูลสำคัญ

## 9. เด็กและเยาวชน
ผู้ใช้หลักคือผู้ปกครอง นักเรียนที่ช่วยปฏิบัติงานเข้าถึงข้อมูลเท่าที่จำเป็นต่อหน้าที่ [รอกำหนดการขอความยินยอมจากผู้ปกครองของนักเรียน]

## 10. การติดต่อ
ติดต่อผ่านเมนู ศูนย์ช่วยเหลือ หรือแชทในแอป$md$)) as v(doc_type, version, title, content_md)
on conflict (doc_type, version) do nothing;

insert into public.legal_documents (doc_type, version, title, content_md, content_sha256, published_by)
select v.doc_type, v.version, v.title, v.content_md,
       encode(sha256(convert_to(v.content_md, 'UTF8')), 'hex'), null
from (values ('seller_mou', 1, 'MOU (ค่าทดสอบ)', $md$# MOU (ค่าทดสอบ)
เอกสารนี้เป็นค่าทดสอบ แอดมินต้องอัปโหลดไฟล์ .md ฉบับจริง$md$)) as v(doc_type, version, title, content_md)
on conflict (doc_type, version) do nothing;

comment on table public.legal_documents is
  'เอกสารกฎหมายที่เผยแพร่แล้ว (append-only) — เอกสารปัจจุบันคือเวอร์ชันที่สูงที่สุดของแต่ละ doc_type ห้ามแก้ไขหรือลบ (เพิ่มเวอร์ชันใหม่แทน) seed เริ่มต้นเป็นฉบับร่าง/ค่าทดสอบ';

-- ----------------------------------------------------------------------------
-- 3) public.user_consents (B.3)
-- ----------------------------------------------------------------------------

create table if not exists public.user_consents (
  id bigint generated always as identity primary key,
  user_id integer not null references public.users(id),
  doc_type text not null check (doc_type in ('terms', 'privacy', 'seller_mou')),
  version integer not null check (version >= 1),
  content_sha256 text not null,
  accepted_at timestamptz not null default now(),
  source text not null check (source in ('signup', 'reaccept', 'shop_apply', 'privacy_screen')),
  ip inet null,
  user_agent text null check (user_agent is null or char_length(user_agent) <= 200),
  constraint user_consents_user_doc_version_key unique (user_id, doc_type, version),
  constraint user_consents_doc_version_fkey foreign key (doc_type, version)
    references public.legal_documents (doc_type, version)
);

create index if not exists user_consents_user_accepted_idx
  on public.user_consents (user_id, accepted_at desc);

comment on table public.user_consents is
  'บันทึกการยอมรับเอกสารของผู้ใช้ (หลักฐานการยินยอม) — เก็บไว้หลังลบบัญชีด้วย ห้ามเขียนตรงจาก client';
comment on column public.user_consents.content_sha256 is 'ค่า SHA-256 ของเนื้อหาที่ผู้ใช้ยอมรับ (ตรงกับ legal_documents.content_sha256)';
comment on column public.user_consents.source is 'ที่มาของการยอมรับ: signup / reaccept / shop_apply / privacy_screen';
comment on column public.user_consents.ip is 'IP ของผู้ใช้ (ข้อมูลส่วนบุคคลตาม PDPA) เก็บเฉพาะเป็นหลักฐานการยินยอม — บันทึกเฉพาะเมื่อยอมรับผ่าน Edge Function';
comment on column public.user_consents.user_agent is 'User-Agent ของอุปกรณ์ (ข้อมูลส่วนบุคคลตาม PDPA) เก็บเฉพาะเป็นหลักฐานการยินยอม สูงสุด 200 ตัวอักษร';

alter table public.user_consents enable row level security;

revoke all on table public.user_consents from anon, authenticated;
grant select on table public.user_consents to authenticated;

drop policy if exists user_consents_select_own on public.user_consents;
create policy user_consents_select_own on public.user_consents
  for select to authenticated
  using (user_id = (select app.current_user_id()));

drop policy if exists user_consents_select_admin on public.user_consents;
create policy user_consents_select_admin on public.user_consents
  for select to authenticated
  using ((select app.is_admin()));

-- ----------------------------------------------------------------------------
-- 4) shops.mou_version / mou_accepted_at (B.4)
-- ----------------------------------------------------------------------------

alter table public.shops
  add column if not exists mou_version integer null,
  add column if not exists mou_accepted_at timestamptz null;

comment on column public.shops.mou_version is 'เวอร์ชัน MOU ผู้ขายที่ร้านนี้ยอมรับตอนส่งใบสมัคร (ไม่บังคับให้ร้านเดิมยอมรับเวอร์ชันใหม่)';
comment on column public.shops.mou_accepted_at is 'เวลาที่ยอมรับ MOU ผู้ขายตอนส่งใบสมัคร';

-- ----------------------------------------------------------------------------
-- 5) Helpers (internal / stable)
-- ----------------------------------------------------------------------------

create or replace function app.current_legal_version(p_doc_type text)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select max(d.version) from public.legal_documents d where d.doc_type = p_doc_type;
$$;

comment on function app.current_legal_version(text) is 'เวอร์ชันปัจจุบันของเอกสาร (เวอร์ชันสูงสุด) หรือ null ถ้าไม่มีเอกสาร (internal)';

create or replace function app.consents_ok(p_user_id integer)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    exists (
      select 1 from public.user_consents c
      where c.user_id = p_user_id and c.doc_type = 'terms'
        and c.version = app.current_legal_version('terms')
    )
    and exists (
      select 1 from public.user_consents c
      where c.user_id = p_user_id and c.doc_type = 'privacy'
        and c.version = app.current_legal_version('privacy')
    );
$$;

comment on function app.consents_ok(integer) is 'true เมื่อผู้ใช้ยอมรับข้อกำหนดการใช้งานและนโยบายความเป็นส่วนตัวของเวอร์ชันปัจจุบันแล้ว (internal)';

create or replace function app.pending_consents(p_user_id integer)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    jsonb_agg(
      jsonb_build_object('doc_type', d.doc_type, 'version', d.version, 'title', d.title)
      order by d.doc_type
    ),
    '[]'::jsonb
  )
  from public.legal_documents d
  where d.doc_type in ('terms', 'privacy')
    and d.version = app.current_legal_version(d.doc_type)
    and not exists (
      select 1 from public.user_consents c
      where c.user_id = p_user_id
        and c.doc_type = d.doc_type
        and c.version = d.version
    );
$$;

comment on function app.pending_consents(integer) is 'รายการเอกสาร (terms/privacy) เวอร์ชันปัจจุบันที่ผู้ใช้ยังไม่ได้ยอมรับ (internal)';

-- บันทึกการยอมรับ (internal) — ตรวจ doc_type/version ทั้งหมดก่อนเขียนเสมอ
-- ถ้ามีรายการใดไม่ถูกต้อง raise โดยไม่เขียนอะไรเลย
create or replace function app.record_consents(
  p_user_id integer,
  p_items jsonb,
  p_source text,
  p_ip inet,
  p_user_agent text
) returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item jsonb;
  v_type text;
  v_ver_text text;
  v_ver integer;
  v_cur integer;
  v_sha text;
  v_seen text[] := '{}';
  v_count integer := 0;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) < 1 or jsonb_array_length(p_items) > 3 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'รายการเอกสารไม่ถูกต้อง (ต้องมี 1–3 รายการ)';
  end if;

  for v_item in select value from jsonb_array_elements(p_items) loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'รายการเอกสารไม่ถูกต้อง';
    end if;

    v_type := v_item ->> 'doc_type';
    if v_type is null or v_type not in ('terms', 'privacy', 'seller_mou') then
      raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'ประเภทเอกสารไม่ถูกต้อง';
    end if;
    if v_type = any(v_seen) then
      raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'ห้ามส่งเอกสารประเภทเดียวกันซ้ำ';
    end if;
    v_seen := v_seen || v_type;

    if jsonb_typeof(v_item -> 'version') <> 'number' then
      raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'เวอร์ชันเอกสารไม่ถูกต้อง';
    end if;
    v_ver_text := v_item ->> 'version';
    if v_ver_text !~ '^[0-9]{1,9}$' then
      raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'เวอร์ชันเอกสารไม่ถูกต้อง';
    end if;
    v_ver := v_ver_text::integer;

    v_cur := app.current_legal_version(v_type);
    if v_cur is null or v_ver <> v_cur then
      raise exception using errcode = 'P0001', message = 'CONSENT_OUTDATED',
        detail = 'เอกสารมีการอัปเดต กรุณาอ่านและยอมรับเวอร์ชันล่าสุด';
    end if;
  end loop;

  for v_item in select value from jsonb_array_elements(p_items) loop
    v_type := v_item ->> 'doc_type';
    v_ver := (v_item ->> 'version')::integer;

    select d.content_sha256 into v_sha
    from public.legal_documents d
    where d.doc_type = v_type and d.version = v_ver;

    insert into public.user_consents (user_id, doc_type, version, content_sha256, accepted_at, source, ip, user_agent)
    values (p_user_id, v_type, v_ver, v_sha, now(), p_source, p_ip, left(p_user_agent, 200))
    on conflict (user_id, doc_type, version) do nothing;

    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

comment on function app.record_consents(integer, jsonb, text, inet, text) is
  'บันทึกการยอมรับเอกสาร (internal) ตรวจเวอร์ชันปัจจุบันทั้งหมดก่อนเขียน; ซ้ำได้ (on conflict do nothing)';

revoke all on function app.current_legal_version(text) from public, anon, authenticated;
revoke all on function app.consents_ok(integer) from public, anon, authenticated;
revoke all on function app.pending_consents(integer) from public, anon, authenticated;
revoke all on function app.record_consents(integer, jsonb, text, inet, text) from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 6) RPC: เอกสารปัจจุบัน / เอกสารรายเวอร์ชัน (anon ได้)
-- ----------------------------------------------------------------------------

create or replace function public.get_current_legal_documents(p_doc_types text[] default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if p_doc_types is not null and not (p_doc_types <@ array['terms', 'privacy', 'seller_mou']::text[]) then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'ประเภทเอกสารไม่ถูกต้อง';
  end if;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'doc_type', d.doc_type,
      'version', d.version,
      'title', d.title,
      'content_md', d.content_md,
      'content_sha256', d.content_sha256,
      'published_at', d.published_at
    )
    order by d.doc_type
  ), '[]'::jsonb)
  into v_result
  from public.legal_documents d
  where d.version = app.current_legal_version(d.doc_type)
    and (p_doc_types is null or d.doc_type = any(p_doc_types));

  return v_result;
end;
$$;

comment on function public.get_current_legal_documents(text[]) is
  'คืนเอกสารกฎหมายเวอร์ชันปัจจุบันของทุกประเภท (หรือเฉพาะประเภทที่ระบุ) — ใช้ได้โดยไม่ต้องเข้าสู่ระบบ';

create or replace function public.get_legal_document(p_doc_type text, p_version integer default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if p_doc_type is null or p_doc_type not in ('terms', 'privacy', 'seller_mou') then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'ประเภทเอกสารไม่ถูกต้อง';
  end if;

  select jsonb_build_object(
    'doc_type', d.doc_type,
    'version', d.version,
    'title', d.title,
    'content_md', d.content_md,
    'content_sha256', d.content_sha256,
    'published_at', d.published_at
  )
  into v_result
  from public.legal_documents d
  where d.doc_type = p_doc_type
    and d.version = coalesce(p_version, app.current_legal_version(p_doc_type));

  if v_result is null then
    raise exception using errcode = 'P0001', message = 'NOT_FOUND', detail = 'ไม่พบเอกสารที่ต้องการ';
  end if;

  return v_result;
end;
$$;

comment on function public.get_legal_document(text, integer) is
  'คืนเอกสารกฎหมายตามประเภทและเวอร์ชัน (ค่าเริ่มต้น = เวอร์ชันปัจจุบัน) — ทุกเวอร์ชันอ่านได้เพื่อความโปร่งใส';

-- ----------------------------------------------------------------------------
-- 7) RPC: แอดมิน — ประวัติเวอร์ชัน และเผยแพร่เอกสาร
-- ----------------------------------------------------------------------------

create or replace function public.admin_list_legal_versions(p_doc_type text)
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
  if not app.is_admin() then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'ไม่มีสิทธิ์เข้าถึง';
  end if;
  if p_doc_type is null or p_doc_type not in ('terms', 'privacy', 'seller_mou') then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'ประเภทเอกสารไม่ถูกต้อง';
  end if;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'version', d.version,
      'title', d.title,
      'published_at', d.published_at,
      'published_by', case when u.id is null then null else jsonb_build_object('id', u.id, 'username', u.username) end,
      'size_bytes', octet_length(d.content_md),
      'content_sha256', d.content_sha256,
      'is_current', d.version = app.current_legal_version(d.doc_type)
    )
    order by d.version desc
  ), '[]'::jsonb)
  into v_result
  from public.legal_documents d
  left join public.users u on u.id = d.published_by
  where d.doc_type = p_doc_type;

  return v_result;
end;
$$;

comment on function public.admin_list_legal_versions(text) is
  'ประวัติเวอร์ชันของเอกสาร (ใหม่สุดก่อน) สำหรับแอดมิน';

create or replace function public.admin_publish_legal_document(
  p_doc_type text,
  p_title text,
  p_content_md text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid integer := app.current_user_id();
  v_title text;
  v_content text;
  v_version integer;
  v_sha text;
  v_published_at timestamptz;
begin
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'NOT_AUTHENTICATED', detail = 'กรุณาเข้าสู่ระบบ';
  end if;
  if not app.is_admin() then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'ไม่มีสิทธิ์เข้าถึง';
  end if;

  if p_doc_type is null or p_doc_type not in ('terms', 'privacy', 'seller_mou') then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'ประเภทเอกสารไม่ถูกต้อง';
  end if;

  v_title := btrim(coalesce(p_title, ''));
  if char_length(v_title) < 3 or char_length(v_title) > 200 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'ชื่อเอกสารต้องมี 3–200 ตัวอักษร';
  end if;

  -- normalise: ตัด BOM ต้นไฟล์, CRLF -> LF, ตัดช่องว่าง/บรรทัดว่างท้ายไฟล์
  v_content := coalesce(p_content_md, '');
  if left(v_content, 1) = chr(65279) then
    v_content := substr(v_content, 2);
  end if;
  v_content := replace(v_content, chr(13) || chr(10), chr(10));
  v_content := regexp_replace(v_content, '\s+$', '');

  if char_length(v_content) < 20 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'เนื้อหาเอกสารสั้นเกินไป (ต้องมีอย่างน้อย 20 ตัวอักษร)';
  end if;

  if octet_length(v_content) > 204800 then
    raise exception using errcode = 'P0001', message = 'CONTENT_TOO_LARGE', detail = 'ไฟล์ใหญ่เกิน 200 KB';
  end if;

  perform pg_advisory_xact_lock(hashtext('plk.legal.' || p_doc_type));

  select coalesce(max(d.version), 0) + 1 into v_version
  from public.legal_documents d
  where d.doc_type = p_doc_type;

  v_sha := encode(sha256(convert_to(v_content, 'UTF8')), 'hex');

  insert into public.legal_documents (doc_type, version, title, content_md, content_sha256, published_by)
  values (p_doc_type, v_version, v_title, v_content, v_sha, v_uid)
  returning published_at into v_published_at;

  perform app.write_audit(v_uid, 'admin', 'legal.published', 'legal_document', p_doc_type || ':' || v_version::text,
    jsonb_build_object('doc_type', p_doc_type, 'version', v_version, 'size_bytes', octet_length(v_content), 'sha256', v_sha), null);

  return jsonb_build_object(
    'doc_type', p_doc_type,
    'version', v_version,
    'published_at', v_published_at,
    'size_bytes', octet_length(v_content),
    'content_sha256', v_sha
  );
end;
$$;

comment on function public.admin_publish_legal_document(text, text, text) is
  'เผยแพร่เอกสารกฎหมายเป็นเวอร์ชันใหม่ (append-only, สูงสุด 200 KB) — เอกสาร terms/privacy ใหม่ทำให้ผู้ใช้ที่ยังไม่ยอมรับต้องยอมรับอีกครั้ง';

-- ----------------------------------------------------------------------------
-- 8) RPC: ผู้ใช้ — ยอมรับเอกสาร / ดูประวัติการยอมรับ
-- ----------------------------------------------------------------------------

create or replace function public.accept_legal_documents(p_items jsonb, p_source text default 'reaccept')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid integer := app.current_user_id();
  v_accepted jsonb;
begin
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'NOT_AUTHENTICATED', detail = 'กรุณาเข้าสู่ระบบ';
  end if;

  if p_source not in ('reaccept', 'shop_apply', 'privacy_screen') then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'ที่มาของการยอมรับไม่ถูกต้อง';
  end if;

  perform app.record_consents(v_uid, p_items, p_source, null, null);

  select coalesce(jsonb_agg(jsonb_build_object('doc_type', x.doc_type, 'version', x.version) order by x.ord), '[]'::jsonb)
  into v_accepted
  from (
    select (e.value ->> 'doc_type') as doc_type,
           (e.value ->> 'version')::integer as version,
           e.ord
    from jsonb_array_elements(p_items) with ordinality as e(value, ord)
  ) x;

  perform app.write_audit(v_uid, 'user', 'consent.accepted', 'user', v_uid::text,
    jsonb_build_object('source', p_source, 'items', v_accepted), null);

  return jsonb_build_object(
    'accepted', v_accepted,
    'needs_consent', not app.consents_ok(v_uid)
  );
end;
$$;

comment on function public.accept_legal_documents(jsonb, text) is
  'ผู้ใช้ยอมรับเอกสารเวอร์ชันปัจจุบัน (1–3 รายการ, ห้ามซ้ำประเภท) — เวอร์ชันไม่ตรงปัจจุบันคืน CONSENT_OUTDATED และไม่บันทึกอะไรเลย';

create or replace function public.get_my_consents()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid integer := app.current_user_id();
  v_accepted jsonb;
begin
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'NOT_AUTHENTICATED', detail = 'กรุณาเข้าสู่ระบบ';
  end if;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'doc_type', c.doc_type,
      'version', c.version,
      'title', d.title,
      'accepted_at', c.accepted_at,
      'is_current', c.version = app.current_legal_version(c.doc_type)
    )
    order by c.accepted_at desc, c.id desc
  ), '[]'::jsonb)
  into v_accepted
  from public.user_consents c
  join public.legal_documents d on d.doc_type = c.doc_type and d.version = c.version
  where c.user_id = v_uid;

  return jsonb_build_object(
    'accepted', v_accepted,
    'pending', app.pending_consents(v_uid)
  );
end;
$$;

comment on function public.get_my_consents() is
  'ประวัติการยอมรับเอกสารของผู้เรียก และรายการเอกสารที่ยังต้องยอมรับ';

-- ----------------------------------------------------------------------------
-- 9) RPC: service role (Edge Function auth-flow)
-- ----------------------------------------------------------------------------

create or replace function public.svc_get_current_legal_versions()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'terms', app.current_legal_version('terms'),
    'privacy', app.current_legal_version('privacy'),
    'seller_mou', app.current_legal_version('seller_mou')
  );
$$;

comment on function public.svc_get_current_legal_versions() is
  'เวอร์ชันปัจจุบันของเอกสารทั้ง 3 ประเภท (service role เท่านั้น)';

create or replace function public.svc_record_consents(
  p_user_id integer,
  p_items jsonb,
  p_source text,
  p_ip inet,
  p_user_agent text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if p_source not in ('signup', 'reaccept') then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'ที่มาของการยอมรับไม่ถูกต้อง';
  end if;

  if not exists (select 1 from public.users where id = p_user_id) then
    raise exception using errcode = 'P0001', message = 'NOT_FOUND', detail = 'ไม่พบผู้ใช้';
  end if;

  if p_source = 'signup' then
    if not (p_items @> '[{"doc_type":"terms"}]'::jsonb and p_items @> '[{"doc_type":"privacy"}]'::jsonb) then
      raise exception using errcode = 'P0001', message = 'CONSENT_REQUIRED',
        detail = 'กรุณายอมรับเงื่อนไขการใช้งานและนโยบายความเป็นส่วนตัวก่อนดำเนินการ';
    end if;
  end if;

  v_count := app.record_consents(p_user_id, p_items, p_source, p_ip, p_user_agent);

  perform app.write_audit(p_user_id, 'service', 'consent.accepted', 'user', p_user_id::text,
    jsonb_build_object('source', p_source, 'count', v_count), p_ip);

  return jsonb_build_object('accepted', v_count);
end;
$$;

comment on function public.svc_record_consents(integer, jsonb, text, inet, text) is
  'บันทึกการยอมรับเอกสารตอนสมัครสมาชิก/ยอมรับใหม่ พร้อม IP และ user-agent (service role เท่านั้น)';

-- ----------------------------------------------------------------------------
-- 10) get_my_profile() — replaced: + needs_consent, pending_consents
--     (copy จาก 20261010000200_foundation.sql ส่วน 11 แล้วเพิ่มสองคีย์)
-- ----------------------------------------------------------------------------

create or replace function public.get_my_profile()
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
    'id', u.id,
    'username', u.username,
    'level', u.level,
    'status', u.status,
    'first_name', u.first_name,
    'last_name', u.last_name,
    'email', u.email,
    'phone', u.phone,
    'avatar_url', u.avatar_url,
    'wallet_balance', u.wallet_balance,
    'address', jsonb_build_object(
      'house_number', u.house_number,
      'village', u.village,
      'soi', u.soi,
      'road', u.road,
      'sub_district', u.sub_district,
      'district', u.district,
      'province', u.province,
      'postal_code', u.postal_code
    ),
    'shop', (
      select jsonb_build_object('id', s.id, 'status', s.status, 'shop_name', s.shop_name)
      from public.shops s
      where s.user_id = u.id
      order by s.id desc
      limit 1
    ),
    'needs_consent', not app.consents_ok(u.id),
    'pending_consents', app.pending_consents(u.id)
  )
  into v_result
  from public.users u
  where u.id = v_uid;

  return v_result;
end;
$$;

comment on function public.get_my_profile() is 'คืนโปรไฟล์ของผู้เรียก (Profile) — ต้องเป็นเซสชันที่ผ่าน 2FA แล้วเท่านั้น; V3 เพิ่ม needs_consent และ pending_consents';

revoke all on function public.get_my_profile() from public, anon;
grant execute on function public.get_my_profile() to authenticated;

-- ----------------------------------------------------------------------------
-- 11) submit_shop_application — replaced: + MOU / consent gate
--     (copy จาก 20261010000400_catalog_stock.sql ล่าสุด แล้วเพิ่มเฉพาะส่วน consent)
-- ----------------------------------------------------------------------------

create or replace function public.submit_shop_application(p_shop jsonb, p_documents jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid integer;
  v_shop_id integer;
  v_existing record;
  v_doc jsonb;
  v_require_docs boolean;
  v_doc_types text[];
  v_mou integer;
  v_mou_at timestamptz;
begin
  v_uid := app.current_user_id();
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'NOT_AUTHENTICATED', detail = 'กรุณาเข้าสู่ระบบ';
  end if;

  select * into v_existing from public.shops where user_id = v_uid;

  if v_existing.id is not null and v_existing.status in ('approved', 'pending') then
    raise exception using errcode = 'P0001', message = 'SHOP_EXISTS', detail = 'คุณมีร้านค้าที่กำลังรอการอนุมัติหรือได้รับการอนุมัติอยู่แล้ว';
  end if;

  -- V3 (BE-2): ต้องยอมรับ MOU ผู้ขายเวอร์ชันปัจจุบัน และเอกสารทั่วไปที่ยังถูกต้อง
  v_mou := app.current_legal_version('seller_mou');
  select c.accepted_at into v_mou_at
  from public.user_consents c
  where c.user_id = v_uid and c.doc_type = 'seller_mou' and c.version = v_mou;

  if v_mou_at is null then
    raise exception using errcode = 'P0001', message = 'CONSENT_REQUIRED', detail = 'กรุณายอมรับบันทึกข้อตกลง (MOU) ผู้ขายก่อนสมัครเปิดร้าน';
  end if;

  if not app.consents_ok(v_uid) then
    raise exception using errcode = 'P0001', message = 'CONSENT_REQUIRED', detail = 'กรุณายอมรับเงื่อนไขการใช้งานและนโยบายความเป็นส่วนตัวก่อนดำเนินการ';
  end if;

  select coalesce(require_shop_verification, false) into v_require_docs
  from public.system_settings where id = 1;

  if v_require_docs then
    select array_agg(distinct d->>'doc_type') into v_doc_types
    from jsonb_array_elements(coalesce(p_documents, '[]'::jsonb)) d;
    if v_doc_types is null
       or not ('id_card' = any(v_doc_types))
       or not ('selfie' = any(v_doc_types))
       or not ('farmer_registration' = any(v_doc_types)) then
      raise exception using errcode = 'P0001', message = 'DOCUMENT_REQUIRED', detail = 'กรุณาแนบเอกสารยืนยันตัวตนให้ครบ (บัตรประชาชน, เซลฟี่คู่บัตร, ทะเบียนเกษตรกร)';
    end if;
  end if;

  for v_doc in select * from jsonb_array_elements(coalesce(p_documents, '[]'::jsonb))
  loop
    if (v_doc->>'storage_path') is not null and (v_doc->>'storage_path') <> '' then
      if (v_doc->>'storage_path') not like (auth.uid()::text || '/shop-docs/%') then
        raise exception using errcode = 'P0001', message = 'INVALID_PATH', detail = 'พาธไฟล์เอกสารไม่ถูกต้อง';
      end if;
    end if;
  end loop;

  if v_existing.id is not null then
    v_shop_id := v_existing.id;
    update public.shops set
      shop_name = coalesce(p_shop->>'shop_name', shop_name),
      category = coalesce(p_shop->>'category', category),
      description = coalesce(p_shop->>'description', description),
      address = coalesce(p_shop->>'address', address),
      age = coalesce((p_shop->>'age')::int, age),
      member_count = coalesce((p_shop->>'member_count')::int, member_count),
      status = 'pending',
      reason = null,
      mou_version = v_mou,
      mou_accepted_at = v_mou_at
    where id = v_shop_id;
  else
    insert into public.shops (user_id, shop_name, category, description, address, age, member_count, status, reason, mou_version, mou_accepted_at)
    values (
      v_uid,
      p_shop->>'shop_name',
      p_shop->>'category',
      p_shop->>'description',
      p_shop->>'address',
      (p_shop->>'age')::int,
      (p_shop->>'member_count')::int,
      'pending',
      null,
      v_mou,
      v_mou_at
    )
    returning id into v_shop_id;
  end if;

  for v_doc in select * from jsonb_array_elements(coalesce(p_documents, '[]'::jsonb))
  loop
    insert into public.shop_documents (shop_id, doc_type, storage_path)
    values (v_shop_id, v_doc->>'doc_type', v_doc->>'storage_path')
    on conflict (shop_id, doc_type) do update set storage_path = excluded.storage_path, uploaded_at = now();
  end loop;

  perform app.write_audit(v_uid, 'user', 'shop.application_submitted', 'shop', v_shop_id::text,
    jsonb_build_object('shop_name', p_shop->>'shop_name', 'mou_version', v_mou));

  return jsonb_build_object('shop_id', v_shop_id, 'status', 'pending');
end;
$$;

comment on function public.submit_shop_application(jsonb, jsonb) is 'ส่งใบสมัครเปิดร้านค้า (สร้างใหม่หรือส่งซ้ำหลังถูกปฏิเสธ) — V3: ต้องยอมรับ MOU ผู้ขายและเอกสารทั่วไปเวอร์ชันปัจจุบัน';
revoke all on function public.submit_shop_application(jsonb, jsonb) from public, anon;
grant execute on function public.submit_shop_application(jsonb, jsonb) to authenticated;

-- ----------------------------------------------------------------------------
-- 12) Grants (สรุป)
-- ----------------------------------------------------------------------------

revoke all on function public.get_current_legal_documents(text[]) from public;
grant execute on function public.get_current_legal_documents(text[]) to anon, authenticated;

revoke all on function public.get_legal_document(text, integer) from public;
grant execute on function public.get_legal_document(text, integer) to anon, authenticated;

revoke all on function public.admin_list_legal_versions(text) from public, anon;
grant execute on function public.admin_list_legal_versions(text) to authenticated;

revoke all on function public.admin_publish_legal_document(text, text, text) from public, anon;
grant execute on function public.admin_publish_legal_document(text, text, text) to authenticated;

revoke all on function public.accept_legal_documents(jsonb, text) from public, anon;
grant execute on function public.accept_legal_documents(jsonb, text) to authenticated;

revoke all on function public.get_my_consents() from public, anon;
grant execute on function public.get_my_consents() to authenticated;

revoke all on function public.svc_get_current_legal_versions() from public, anon, authenticated;
grant execute on function public.svc_get_current_legal_versions() to service_role;

revoke all on function public.svc_record_consents(integer, jsonb, text, inet, text) from public, anon, authenticated;
grant execute on function public.svc_record_consents(integer, jsonb, text, inet, text) to service_role;

commit;
