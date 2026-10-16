-- ============================================================================
-- Migration: legal_consent (BE-8) — เอกสารกฎหมาย + การยอมรับ (consent) + MOU ผู้ขาย
-- Owner: BE-8  วันที่: 2026-10-18
-- เอกสารอ้างอิง: docs/PORT-V3-PLAN.md §0 (กติกา 1-9), §3.6, §8 (ข้อ 2)
-- คัดจาก V3 `20261013000200_legal_consent.sql` (ปรับ: RPC-only ตามกติกา 4, error แบบ D5,
--   ตัดกระเป๋าเงิน/สลิปออกจากข้อความ, เพิ่มข้อ "สินค้าไม่ถูกรับ" ตาม §8.2)
--
-- สัญญาหลัก (exact):
--   public.get_current_legal_documents(p_doc_types text[] default null) -> jsonb        [anon ok]
--   public.get_legal_document(p_doc_type text, p_version integer default null) -> jsonb  [anon ok]
--   public.admin_list_legal_versions(p_doc_type text) -> jsonb                           [admin]
--   public.admin_publish_legal_document(p_doc_type text, p_title text, p_content_md text) -> jsonb [admin]
--   public.accept_legal_documents(p_items jsonb, p_source text default 'reaccept') -> jsonb [authenticated]
--   public.get_my_consents() -> jsonb                                                    [authenticated]
--   public.get_my_profile() -> jsonb  (แทนที่: + needs_consent, pending_consents)        [authenticated]
--   public.submit_shop_application(p_shop jsonb) -> jsonb  (แทนที่: + MOU/consent gate) [authenticated]
--   app.require_consent() returns void    -- ใช้ใน BE-5 (create_order); ไม่ยกเว้น admin/staff
--   public.svc_get_current_legal_versions() -> jsonb                                     [service_role]
--   public.svc_record_consents(p_user_id int, p_items jsonb, p_source text, p_ip inet, p_user_agent text) -> jsonb [service_role]
--   app.current_legal_versions() -> jsonb  (helper ให้ BE-1 get_public_settings เรียกได้; ไม่ใช่ client RPC)
--
-- ข้อควรรู้:
--   * seed ของ seller_mou เป็นค่าทดสอบเท่านั้น — MOU จริงแอดมินอัปโหลดผ่าน admin_publish_legal_document
--   * terms / privacy เป็นฉบับร่าง (ฉบับร่างต้องผ่านการตรวจก่อนใช้งานจริง)
--   * ตารางทั้งหมด RPC-only: RLS เปิด + revoke ทุกสิทธิ์จาก anon/authenticated (กติกา 4)
--   * ข้อผิดพลาด (กติกา 2/D5): errcode P0001 หรือ 28000/42501, message = ไทย, detail = รหัส
--   * ไฟล์นี้ idempotent (รันซ้ำได้)
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1) public.legal_documents — append-only (แก้ไข/ลบไม่ได้)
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

comment on table public.legal_documents is
  'เอกสารกฎหมายที่เผยแพร่แล้ว (append-only) — เวอร์ชันปัจจุบันคือเวอร์ชันสูงสุดของแต่ละ doc_type ห้ามแก้ไขหรือลบ (เผยแพร่เวอร์ชันใหม่แทน) seed เริ่มต้นเป็นฉบับร่าง/ค่าทดสอบ';
comment on column public.legal_documents.doc_type is 'ประเภทเอกสาร: terms (ข้อกำหนดการใช้งาน) / privacy (นโยบายความเป็นส่วนตัว) / seller_mou (บันทึกข้อตกลงผู้ขาย)';
comment on column public.legal_documents.version is 'หมายเลขเวอร์ชัน เริ่มที่ 1 และเพิ่มขึ้นทีละ 1 ต่อ doc_type';
comment on column public.legal_documents.title is 'ชื่อเอกสารที่แสดงให้ผู้ใช้เห็น (3–200 ตัวอักษร)';
comment on column public.legal_documents.content_md is 'เนื้อหาเอกสารรูปแบบ Markdown (สูงสุด 200 KB)';
comment on column public.legal_documents.content_sha256 is 'SHA-256 (hex) ของเนื้อหาที่ normalise แล้ว ใช้ยืนยันว่าเนื้อหาที่ผู้ใช้ยอมรับคือฉบับนี้';
comment on column public.legal_documents.published_by is 'แอดมินที่เผยแพร่ (NULL สำหรับ seed)';

alter table public.legal_documents enable row level security;
revoke all on table public.legal_documents from public, anon, authenticated;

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

  raise exception using errcode = 'P0001',
    message = 'เอกสารกฎหมายที่เผยแพร่แล้วแก้ไขหรือลบไม่ได้ (ให้เผยแพร่เป็นเวอร์ชันใหม่แทน)',
    detail = 'LEGAL_DOC_IMMUTABLE';
end;
$$;

comment on function app.legal_documents_immutable() is
  'Trigger BEFORE UPDATE OR DELETE ON legal_documents: ห้ามแก้ไข/ลบ (append-only) เว้นแต่ plk.allow_legal_edit = on';

drop trigger if exists legal_documents_immutable on public.legal_documents;
create trigger legal_documents_immutable
before update or delete on public.legal_documents
for each row execute function app.legal_documents_immutable();

-- ----------------------------------------------------------------------------
-- 2) Seeds — idempotent
--    terms / privacy = ฉบับร่างรอผู้ดูแลตรวจ; seller_mou = ค่าทดสอบเท่านั้น (ห้ามเขียน MOU จริงที่นี่)
-- ----------------------------------------------------------------------------

insert into public.legal_documents (doc_type, version, title, content_md, content_sha256, published_by)
select v.doc_type, v.version, v.title, v.content_md,
       encode(sha256(convert_to(v.content_md, 'UTF8')), 'hex'), null
from (values ('terms', 1, 'ฉบับร่าง – ข้อกำหนดการใช้งาน PlookPinto', $md$# ข้อกำหนดการใช้งาน PlookPinto (ฉบับร่าง – รอผู้ดูแลตรวจ)

> เอกสารนี้เป็นฉบับร่างที่จัดทำจากแผนโครงการ ผู้ดูแลระบบต้องให้ผู้บริหารโครงการหรือที่ปรึกษากฎหมายตรวจสอบ แล้วอัปโหลดฉบับจริงก่อนเปิดใช้งานจริง

## 1. ผู้ให้บริการ
PlookPinto ("ปลูกปิ่นโต") เป็นโครงการวิสาหกิจจำลองเพื่อการศึกษาของนักเรียน โรงเรียนชลประทานวิทยา ("โครงการ") ทำหน้าที่เป็นตัวกลางให้ผู้ปกครองสั่งจองสินค้าเกษตรสดจากเกษตรกรและร้านค้าในเครือข่ายท้องถิ่น

## 2. การสั่งซื้อและการชำระเงิน
- ผู้ซื้อสั่งจองล่วงหน้า (Pre-order) และชำระเงินผ่านแอปด้วย QR ของธนาคาร ผ่านระบบชำระเงินของผู้ให้บริการธนาคาร
- วันและเวลารับสินค้าที่แน่นอนจะแสดงในแอปหลังชำระเงินสำเร็จ
- วันเสาร์ อาทิตย์ และวันหยุดของโรงเรียนไม่มีรอบรับสินค้า
- โครงการอาจจำกัดจำนวนออเดอร์ต่อวัน หากเต็มระบบจะเลื่อนวันรับไปวันทำการถัดไป
- เงินที่ชำระจะพักไว้ที่บัญชีของโครงการ และโอนให้ร้านค้าตามเงื่อนไขของแต่ละคำสั่งซื้อ

## 3. การรับสินค้าที่โรงเรียน
- ผู้ซื้อรับสินค้าที่ประตู 7 ภายในวันและเวลาที่แอปแจ้ง โดยแสดงรหัส 4 หลักให้เจ้าหน้าที่ตรวจ และกดยืนยัน "ได้รับสินค้าแล้ว" ในแอปหลังรับสินค้า
- สินค้าที่ไม่ถูกรับตามกำหนดจะอยู่ในสถานะ "ไม่ถูกรับ" ผู้ซื้อยังสามารถมารับได้ในวันรับถัดไปด้วยรหัสเดิม
- โครงการอาจจัดการสินค้าที่ไม่ถูกรับตามดุลยพินิจที่เหมาะสม และไม่รับประกันความสดใหม่ของสินค้าที่ไม่ถูกรับ
- ระบบจะไม่ยกเลิกหรือคืนเงินสินค้าที่ไม่ถูกรับโดยอัตโนมัติ ผู้ดูแลระบบพิจารณาเป็นรายกรณี
- มีบริการจัดส่งพัสดุเป็นทางเลือกเมื่อโครงการเปิดให้บริการ

## 4. การเคลมและการชดเชย
- แจ้งเคลมพร้อมภาพถ่ายภายใน 24 ชั่วโมงหลังรับสินค้า
- การชดเชยทำเป็นคูปองส่วนลดในแอปเป็นหลัก การคืนเงินเข้าบัญชีธนาคารเป็นดุลยพินิจของผู้ดูแลระบบ
- คูปองเป็นไปตามเงื่อนไขที่แสดงในแอป และมีวันหมดอายุตามที่แจ้ง

## 5. ความรับผิดชอบ
- [รอผู้บริหารโครงการและที่ปรึกษากฎหมายกำหนด: ความรับผิดกรณีผู้บริโภคเจ็บป่วยหลังบริโภคสินค้า]
- ผู้ซื้อต้องให้ข้อมูลที่ถูกต้องและรักษาบัญชีของตนเอง

## 6. การระงับบัญชี
โครงการอาจระงับบัญชีที่ใช้งานผิดวัตถุประสงค์หรือมีพฤติกรรมทุจริต

## 7. การติดต่อ
ติดต่อโครงการผ่านเมนู ศูนย์ช่วยเหลือ หรือแชทในแอป

## 8. การแก้ไขข้อกำหนด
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
- ประวัติคำสั่งซื้อ หลักฐานการชำระเงิน (เลขอ้างอิงการชำระ) และรูปหลักฐานการเคลม
- โทเคนสำหรับการแจ้งเตือนบนอุปกรณ์ (เมื่อผู้ใช้เปิดการแจ้งเตือน)
- บันทึกการยอมรับเอกสาร (เวอร์ชัน เวลา และที่อยู่ไอพีขณะสมัคร)
- ผู้ขาย: เอกสารยืนยันตัวตนร้านค้า

## 3. วัตถุประสงค์
ให้บริการสั่งซื้อและรับสินค้า ตรวจสอบการชำระเงิน ป้องกันการทุจริต แจ้งสถานะคำสั่งซื้อ ดูแลหลังการขาย และปฏิบัติตามกฎหมายที่เกี่ยวข้อง

## 4. การเปิดเผยข้อมูล
- ร้านค้าที่ถูกสั่งซื้อ: ชื่อผู้ซื้อและรายการสินค้า (ที่อยู่เฉพาะกรณีจัดส่ง)
- เจ้าหน้าที่หน้างานของโครงการ: ชื่อ-นามสกุลและรายการสินค้าเพื่อส่งมอบ ไม่เห็นเบอร์โทรและที่อยู่
- ผู้ให้บริการระบบ: ฐานข้อมูลและพื้นที่จัดเก็บไฟล์ บริการชำระเงินผ่านธนาคาร ขนส่ง และบริการแจ้งเตือน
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

-- MOU ผู้ขาย: ค่าทดสอบเท่านั้น (owner requirement: ห้ามเขียนเนื้อหา MOU จริงในไฟล์นี้)
insert into public.legal_documents (doc_type, version, title, content_md, content_sha256, published_by)
select v.doc_type, v.version, v.title, v.content_md,
       encode(sha256(convert_to(v.content_md, 'UTF8')), 'hex'), null
from (values ('seller_mou', 1, 'MOU (ค่าทดสอบ)', $md$# MOU (ค่าทดสอบ)
เอกสารนี้เป็นค่าทดสอบ แอดมินต้องอัปโหลดไฟล์ .md ฉบับจริง$md$)) as v(doc_type, version, title, content_md)
on conflict (doc_type, version) do nothing;

-- ----------------------------------------------------------------------------
-- 3) public.user_consents — หลักฐานการยอมรับ (RPC-only; เก็บไว้หลังลบบัญชี)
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
  'บันทึกการยอมรับเอกสารของผู้ใช้ (หลักฐานการยินยอม) — เก็บไว้หลังลบบัญชี ห้ามเขียนตรงจาก client';
comment on column public.user_consents.content_sha256 is 'SHA-256 ของเนื้อหาที่ผู้ใช้ยอมรับ (ตรงกับ legal_documents.content_sha256)';
comment on column public.user_consents.source is 'ที่มาของการยอมรับ: signup / reaccept / shop_apply / privacy_screen';
comment on column public.user_consents.ip is 'IP ของผู้ใช้ (ข้อมูลส่วนบุคคลตาม PDPA) เก็บเฉพาะเป็นหลักฐานการยินยอม — บันทึกเฉพาะเมื่อยอมรับผ่าน Edge Function';
comment on column public.user_consents.user_agent is 'User-Agent ของอุปกรณ์ (ข้อมูลส่วนบุคคลตาม PDPA) สูงสุด 200 ตัวอักษร';

alter table public.user_consents enable row level security;
revoke all on table public.user_consents from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 4) shops.mou_version / mou_accepted_at
-- ----------------------------------------------------------------------------

alter table public.shops
  add column if not exists mou_version integer null,
  add column if not exists mou_accepted_at timestamptz null;

comment on column public.shops.mou_version is 'เวอร์ชัน MOU ผู้ขายที่ร้านนี้ยอมรับตอนส่งใบสมัคร (ไม่บังคับให้ร้านเดิมยอมรับเวอร์ชันใหม่)';
comment on column public.shops.mou_accepted_at is 'เวลาที่ยอมรับ MOU ผู้ขายตอนส่งใบสมัคร';

-- ----------------------------------------------------------------------------
-- 5) Helpers (internal)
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

create or replace function app.current_legal_versions()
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

comment on function app.current_legal_versions() is 'เวอร์ชันปัจจุบันของเอกสารทั้ง 3 ประเภท (internal; BE-1 get_public_settings เรียกได้)';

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

comment on function app.consents_ok(integer) is 'true เมื่อผู้ใช้ยอมรับข้อกำหนดและนโยบายความเป็นส่วนตัวของเวอร์ชันปัจจุบันแล้ว (internal)';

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

-- บันทึกการยอมรับ (internal) — ตรวจทุกรายการก่อนเขียนเสมอ; ถ้ามีรายการใดไม่ถูกต้องจะ raise โดยไม่เขียนอะไรเลย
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
    raise exception using errcode = 'P0001', message = 'รายการเอกสารไม่ถูกต้อง (ต้องมี 1–3 รายการ)', detail = 'VALIDATION_ERROR';
  end if;

  for v_item in select value from jsonb_array_elements(p_items) loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception using errcode = 'P0001', message = 'รายการเอกสารไม่ถูกต้อง', detail = 'VALIDATION_ERROR';
    end if;

    v_type := v_item ->> 'doc_type';
    if v_type is null or v_type not in ('terms', 'privacy', 'seller_mou') then
      raise exception using errcode = 'P0001', message = 'ประเภทเอกสารไม่ถูกต้อง', detail = 'VALIDATION_ERROR';
    end if;
    if v_type = any(v_seen) then
      raise exception using errcode = 'P0001', message = 'ห้ามส่งเอกสารประเภทเดียวกันซ้ำ', detail = 'VALIDATION_ERROR';
    end if;
    v_seen := v_seen || v_type;

    if jsonb_typeof(v_item -> 'version') <> 'number' then
      raise exception using errcode = 'P0001', message = 'เวอร์ชันเอกสารไม่ถูกต้อง', detail = 'VALIDATION_ERROR';
    end if;
    v_ver_text := v_item ->> 'version';
    if v_ver_text !~ '^[0-9]{1,9}$' then
      raise exception using errcode = 'P0001', message = 'เวอร์ชันเอกสารไม่ถูกต้อง', detail = 'VALIDATION_ERROR';
    end if;
    v_ver := v_ver_text::integer;

    v_cur := app.current_legal_version(v_type);
    if v_cur is null or v_ver <> v_cur then
      raise exception using errcode = 'P0001',
        message = 'เอกสารมีการอัปเดต กรุณาอ่านและยอมรับเวอร์ชันล่าสุด',
        detail = 'CONSENT_OUTDATED';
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

-- ตรวจการยอมรับก่อนทำรายการ (ใช้ใน BE-5 create_order) — ไม่ยกเว้น admin/staff
create or replace function app.require_consent()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid integer := app.require_user();
begin
  if not app.consents_ok(v_uid) then
    raise exception using errcode = '42501',
      message = 'กรุณายอมรับเงื่อนไขการใช้งานและนโยบายความเป็นส่วนตัวก่อนดำเนินการ',
      detail = 'CONSENT_REQUIRED';
  end if;
end;
$$;

comment on function app.require_consent() is 'ผู้เรียกต้องยอมรับ terms/privacy เวอร์ชันปัจจุบัน (42501 CONSENT_REQUIRED ถ้าไม่ได้); ไม่ยกเว้น admin/staff';

revoke all on function app.current_legal_version(text) from public, anon, authenticated;
revoke all on function app.current_legal_versions() from public, anon, authenticated;
revoke all on function app.consents_ok(integer) from public, anon, authenticated;
revoke all on function app.pending_consents(integer) from public, anon, authenticated;
revoke all on function app.record_consents(integer, jsonb, text, inet, text) from public, anon, authenticated;
revoke all on function app.require_consent() from public, anon;
grant execute on function app.require_consent() to authenticated;

-- ----------------------------------------------------------------------------
-- 6) RPC: เอกสารปัจจุบัน / เอกสารรายเวอร์ชัน (anon ได้ — anon_ok)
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
    raise exception using errcode = 'P0001', message = 'ประเภทเอกสารไม่ถูกต้อง', detail = 'VALIDATION_ERROR';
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
    raise exception using errcode = 'P0001', message = 'ประเภทเอกสารไม่ถูกต้อง', detail = 'VALIDATION_ERROR';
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
    raise exception using errcode = 'P0001', message = 'ไม่พบเอกสารที่ต้องการ', detail = 'NOT_FOUND';
  end if;

  return v_result;
end;
$$;

comment on function public.get_legal_document(text, integer) is
  'คืนเอกสารกฎหมายตามประเภทและเวอร์ชัน (ค่าเริ่มต้น = เวอร์ชันปัจจุบัน) — ทุกเวอร์ชันอ่านได้เพื่อความโปร่งใส (anon ได้)';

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
  v_result jsonb;
begin
  perform app.require_admin();

  if p_doc_type is null or p_doc_type not in ('terms', 'privacy', 'seller_mou') then
    raise exception using errcode = 'P0001', message = 'ประเภทเอกสารไม่ถูกต้อง', detail = 'VALIDATION_ERROR';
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
  v_uid integer;
  v_title text;
  v_content text;
  v_version integer;
  v_sha text;
  v_published_at timestamptz;
begin
  perform app.require_admin();
  v_uid := app.current_user_id();

  if p_doc_type is null or p_doc_type not in ('terms', 'privacy', 'seller_mou') then
    raise exception using errcode = 'P0001', message = 'ประเภทเอกสารไม่ถูกต้อง', detail = 'VALIDATION_ERROR';
  end if;

  v_title := btrim(coalesce(p_title, ''));
  if char_length(v_title) < 3 or char_length(v_title) > 200 then
    raise exception using errcode = 'P0001', message = 'ชื่อเอกสารต้องมี 3–200 ตัวอักษร', detail = 'VALIDATION_ERROR';
  end if;

  -- normalise: ตัด BOM ต้นไฟล์, CRLF -> LF, ตัดช่องว่าง/บรรทัดว่างท้ายไฟล์
  v_content := coalesce(p_content_md, '');
  if left(v_content, 1) = chr(65279) then
    v_content := substr(v_content, 2);
  end if;
  v_content := replace(v_content, chr(13) || chr(10), chr(10));
  v_content := regexp_replace(v_content, '\s+$', '');

  if char_length(v_content) < 20 then
    raise exception using errcode = 'P0001', message = 'เนื้อหาเอกสารสั้นเกินไป (ต้องมีอย่างน้อย 20 ตัวอักษร)', detail = 'VALIDATION_ERROR';
  end if;

  if octet_length(v_content) > 204800 then
    raise exception using errcode = 'P0001', message = 'ไฟล์ใหญ่เกิน 200 KB', detail = 'CONTENT_TOO_LARGE';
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
  'เผยแพร่เอกสารกฎหมายเป็นเวอร์ชันใหม่ (append-only, สูงสุด 200 KB) — เอกสาร terms/privacy ใหม่ทำให้ผู้ใช้ต้องยอมรับอีกครั้ง';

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
  v_uid integer := app.require_user();
  v_accepted jsonb;
begin
  if p_source is null or p_source not in ('reaccept', 'shop_apply', 'privacy_screen') then
    raise exception using errcode = 'P0001', message = 'ที่มาของการยอมรับไม่ถูกต้อง', detail = 'VALIDATION_ERROR';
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
  'ผู้ใช้ยอมรับเอกสารเวอร์ชันปัจจุบัน (1–3 รายการ ห้ามซ้ำประเภท) — เวอร์ชันไม่ตรงปัจจุบันคืน CONSENT_OUTDATED และไม่บันทึกอะไรเลย';

create or replace function public.get_my_consents()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid integer := app.require_user();
  v_accepted jsonb;
begin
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
-- 9) service role (Edge Function auth-flow)
-- ----------------------------------------------------------------------------

create or replace function public.svc_get_current_legal_versions()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select app.current_legal_versions();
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
    raise exception using errcode = 'P0001', message = 'ที่มาของการยอมรับไม่ถูกต้อง', detail = 'VALIDATION_ERROR';
  end if;

  if not exists (select 1 from public.users where id = p_user_id) then
    raise exception using errcode = 'P0001', message = 'ไม่พบผู้ใช้', detail = 'NOT_FOUND';
  end if;

  if p_source = 'signup' then
    if not (p_items @> '[{"doc_type":"terms"}]'::jsonb and p_items @> '[{"doc_type":"privacy"}]'::jsonb) then
      raise exception using errcode = 'P0001',
        message = 'กรุณายอมรับเงื่อนไขการใช้งานและนโยบายความเป็นส่วนตัวก่อนดำเนินการ',
        detail = 'CONSENT_REQUIRED';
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
-- 10) get_my_profile() — แทนที่ (คัดจาก 20261017000200 + needs_consent, pending_consents)
-- ----------------------------------------------------------------------------

create or replace function public.get_my_profile()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid integer := app.require_user();
  v_result jsonb;
begin
  select jsonb_build_object(
    'id', u.id,
    'username', u.username,
    'level', u.level::text,
    'status', u.status,
    'first_name', u.first_name,
    'last_name', u.last_name,
    'email', u.email,
    'email_verified_at', u.email_verified_at,
    'legacy_needs_email', u.legacy_needs_email,
    'phone', u.phone,
    'avatar_url', u.avatar_url,
    'has_bank_account', exists (select 1 from public.user_bank_accounts b where b.user_id = u.id),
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

comment on function public.get_my_profile() is
  'คืนโปรไฟล์ของผู้เรียก — ต้องเป็นเซสชันที่ผ่าน 2FA แล้วเท่านั้น (ไม่ผ่าน => 28000); มี needs_consent และ pending_consents';

revoke all on function public.get_my_profile() from public, anon;
grant execute on function public.get_my_profile() to authenticated;

-- ----------------------------------------------------------------------------
-- 11) submit_shop_application(jsonb) — แทนที่ (คัดจาก 20261017000450 + MOU/consent gate)
-- ----------------------------------------------------------------------------

create or replace function public.submit_shop_application(p_shop jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid integer := app.require_user();
  v_doc_prefix text := auth.uid()::text || '/shop-docs/';
  v_existing public.shops%rowtype;
  v_shop_id integer;
  v_name text;
  v_category text;
  v_description text;
  v_address text;
  v_age integer;
  v_members integer;
  v_id_card text;
  v_selfie text;
  v_farmer text;
  v_mou integer;
  v_mou_at timestamptz;
begin
  if p_shop is null or jsonb_typeof(p_shop) <> 'object' then
    raise exception using errcode = 'P0001', message = 'ข้อมูลใบสมัครไม่ถูกต้อง', detail = 'VALIDATION_ERROR';
  end if;

  -- BE-8: ต้องยอมรับ MOU ผู้ขายเวอร์ชันปัจจุบัน และ terms/privacy เวอร์ชันปัจจุบัน
  v_mou := app.current_legal_version('seller_mou');
  select c.accepted_at into v_mou_at
  from public.user_consents c
  where c.user_id = v_uid and c.doc_type = 'seller_mou' and c.version = v_mou;

  if v_mou_at is null then
    raise exception using errcode = 'P0001', message = 'กรุณายอมรับบันทึกข้อตกลง (MOU) ผู้ขายก่อนสมัครเปิดร้าน', detail = 'CONSENT_REQUIRED';
  end if;

  if not app.consents_ok(v_uid) then
    raise exception using errcode = 'P0001', message = 'กรุณายอมรับเงื่อนไขการใช้งานและนโยบายความเป็นส่วนตัวก่อนดำเนินการ', detail = 'CONSENT_REQUIRED';
  end if;

  -- ตรวจข้อมูลพื้นฐาน
  v_name := btrim(coalesce(p_shop->>'shop_name', ''));
  if char_length(v_name) < 1 or char_length(v_name) > 150 then
    raise exception using errcode = 'P0001', message = 'กรุณาระบุชื่อร้านค้า (ไม่เกิน 150 ตัวอักษร)', detail = 'VALIDATION_ERROR';
  end if;

  v_category := nullif(btrim(coalesce(p_shop->>'category', '')), '');
  if v_category is not null and char_length(v_category) > 100 then
    raise exception using errcode = 'P0001', message = 'หมวดหมู่ร้านค้ายาวเกินไป (ไม่เกิน 100 ตัวอักษร)', detail = 'VALIDATION_ERROR';
  end if;

  v_description := nullif(btrim(coalesce(p_shop->>'description', '')), '');
  if v_description is not null and char_length(v_description) > 2000 then
    raise exception using errcode = 'P0001', message = 'คำอธิบายร้านค้ายาวเกินไป (ไม่เกิน 2000 ตัวอักษร)', detail = 'VALIDATION_ERROR';
  end if;

  v_address := nullif(btrim(coalesce(p_shop->>'address', '')), '');
  if v_address is not null and char_length(v_address) > 500 then
    raise exception using errcode = 'P0001', message = 'ที่อยู่ยาวเกินไป (ไม่เกิน 500 ตัวอักษร)', detail = 'VALIDATION_ERROR';
  end if;

  if coalesce(p_shop->>'age', '') <> '' then
    if (p_shop->>'age') !~ '^[0-9]{1,3}$' or (p_shop->>'age')::int not between 1 and 120 then
      raise exception using errcode = 'P0001', message = 'อายุไม่ถูกต้อง (1–120 ปี)', detail = 'VALIDATION_ERROR';
    end if;
    v_age := (p_shop->>'age')::int;
  end if;

  if coalesce(p_shop->>'member_count', '') <> '' then
    if (p_shop->>'member_count') !~ '^[0-9]{1,3}$' or (p_shop->>'member_count')::int not between 1 and 100 then
      raise exception using errcode = 'P0001', message = 'จำนวนสมาชิกไม่ถูกต้อง (1–100 คน)', detail = 'VALIDATION_ERROR';
    end if;
    v_members := (p_shop->>'member_count')::int;
  end if;

  -- ตรวจพาธเอกสาร: ต้องอยู่ในโฟลเดอร์ของผู้ยื่นเอง และไม่มี '..'
  v_id_card := nullif(btrim(coalesce(p_shop->>'id_card_url', '')), '');
  v_selfie := nullif(btrim(coalesce(p_shop->>'selfie_url', '')), '');
  v_farmer := nullif(btrim(coalesce(p_shop->>'farmer_registration_url', '')), '');

  if (v_id_card is not null and (left(v_id_card, char_length(v_doc_prefix)) <> v_doc_prefix or position('..' in v_id_card) > 0))
     or (v_selfie is not null and (left(v_selfie, char_length(v_doc_prefix)) <> v_doc_prefix or position('..' in v_selfie) > 0))
     or (v_farmer is not null and (left(v_farmer, char_length(v_doc_prefix)) <> v_doc_prefix or position('..' in v_farmer) > 0)) then
    raise exception using errcode = 'P0001', message = 'พาธไฟล์เอกสารไม่ถูกต้อง', detail = 'INVALID_PATH';
  end if;

  -- ล็อกแถวร้านของผู้ใช้ (กันการส่งซ้ำพร้อมกัน)
  select * into v_existing from public.shops where user_id = v_uid for update;

  if found and v_existing.status in ('approved', 'pending') then
    raise exception using errcode = 'P0001', message = 'คุณมีร้านค้าที่กำลังรอการอนุมัติหรือได้รับการอนุมัติอยู่แล้ว', detail = 'SHOP_EXISTS';
  end if;

  if found then
    v_shop_id := v_existing.id;
    update public.shops set
      shop_name = v_name,
      category = coalesce(v_category, category),
      description = coalesce(v_description, description),
      address = coalesce(v_address, address),
      age = coalesce(v_age, age),
      member_count = coalesce(v_members, member_count),
      id_card_url = coalesce(v_id_card, id_card_url),
      selfie_url = coalesce(v_selfie, selfie_url),
      farmer_registration_url = coalesce(v_farmer, farmer_registration_url),
      status = 'pending',
      reason = null,
      mou_version = v_mou,
      mou_accepted_at = v_mou_at
    where id = v_shop_id;
  else
    insert into public.shops (
      user_id, shop_name, category, description, address, age, member_count,
      id_card_url, selfie_url, farmer_registration_url, status, reason, mou_version, mou_accepted_at
    ) values (
      v_uid, v_name, v_category, v_description, v_address, v_age, coalesce(v_members, 1),
      v_id_card, v_selfie, v_farmer, 'pending', null, v_mou, v_mou_at
    )
    returning id into v_shop_id;
  end if;

  perform app.write_audit(v_uid, 'user', 'shop.application_submitted', 'shop', v_shop_id::text,
    jsonb_build_object('shop_name', v_name, 'mou_version', v_mou), null);

  return jsonb_build_object('shop_id', v_shop_id, 'status', 'pending');
end;
$$;

comment on function public.submit_shop_application(jsonb) is
  'ยื่นใบสมัครเปิดร้านค้า (สร้างใหม่ หรือส่งซ้ำหลังถูกปฏิเสธ) — ต้องเข้าสู่ระบบ (2FA), ยอมรับ MOU ผู้ขาย/terms/privacy เวอร์ชันปัจจุบัน และพาธเอกสารต้องอยู่ในโฟลเดอร์ <uid>/shop-docs/';

revoke all on function public.submit_shop_application(jsonb) from public, anon;
grant execute on function public.submit_shop_application(jsonb) to authenticated;

-- ----------------------------------------------------------------------------
-- 12) Grants (สรุป)
-- ----------------------------------------------------------------------------

revoke all on function public.get_current_legal_documents(text[]) from public, anon, authenticated;
grant execute on function public.get_current_legal_documents(text[]) to anon, authenticated;

revoke all on function public.get_legal_document(text, integer) from public, anon, authenticated;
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

-- ----------------------------------------------------------------------------
-- 13) ลงทะเบียน RPC ที่ client เรียกได้ (กติกา 3 / registry BE-0)
-- ----------------------------------------------------------------------------

select app.register_client_rpc('public.get_current_legal_documents(text[])', p_anon_ok => true, p_supersedes => null);
select app.register_client_rpc('public.get_legal_document(text,integer)', p_anon_ok => true, p_supersedes => null);
select app.register_client_rpc('public.admin_list_legal_versions(text)', p_anon_ok => false, p_supersedes => null);
select app.register_client_rpc('public.admin_publish_legal_document(text,text,text)', p_anon_ok => false, p_supersedes => null);
select app.register_client_rpc('public.accept_legal_documents(jsonb,text)', p_anon_ok => false, p_supersedes => null);
select app.register_client_rpc('public.get_my_consents()', p_anon_ok => false, p_supersedes => null);
select app.register_client_rpc('public.get_my_profile()', p_anon_ok => false, p_supersedes => null);
select app.register_client_rpc('public.submit_shop_application(jsonb)', p_anon_ok => false, p_supersedes => null);

commit;
