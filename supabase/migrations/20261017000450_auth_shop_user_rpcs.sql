-- ============================================================================
-- Migration: auth_shop_user_rpcs (WP-4, SQL-B3) — แทนการเข้าถึงตารางตรงของแอป
--            สำหรับร้านค้า (shops) และการระงับผู้ใช้ ตามสัญญา C.1 แถว 26–29
-- Owner: WP-4 (backend-dev)  วันที่: 2026-10-17
-- เอกสารอ้างอิง: docs/AUTH-MIGRATION-DESIGN.md §B.1, §C.1 (26–29), §D, §K (Q3, Q2 revoke devices)
--
-- ขอบเขต (expand-only): เพิ่มฟังก์ชันใหม่เท่านั้น ไม่เปลี่ยน RLS/grant ของตารางเดิม
--   (RLS ของ shops และการ revoke ตารางเป็นงาน cutover WP-5)
--
-- ===================== สัญญา (exact signatures) =====================
--   submit_shop_application(p_shop jsonb) returns jsonb
--        -- p_shop keys: shop_name (จำเป็น), category, description, address, age (1..120),
--        --   member_count (1..100), id_card_url, selfie_url, farmer_registration_url
--        --   (ค่าเป็น storage path เท่านั้น ต้องขึ้นต้นด้วย '<auth.uid()>/shop-docs/')
--        -- คืน {shop_id, status:'pending'}; ร้านที่ approved/pending แล้ว => P0001 SHOP_EXISTS
--   get_my_shop() returns jsonb            -- แถว shops ของผู้เรียก หรือ null
--   get_my_shop_followers() returns jsonb  -- [{user_id, display_name, avatar_url, followed_at}] (ร้าน approved เท่านั้น)
--   admin_list_shop_requests(p_status text default null) returns jsonb
--        -- [{shop: {...}, owner: {id, username, first_name, last_name, email}}] เรียง id desc สูงสุด 500
--   admin_review_shop(p_shop_id int, p_decision text, p_reason text default null) returns jsonb
--        -- p_decision: 'approve' | 'reject' (reject ต้องมีเหตุผล) => {shop_id, status}
--   admin_set_user_status(p_user_id int, p_status text, p_reason text default null, p_reset_email boolean default false) returns jsonb
--        -- p_status: 'active' | 'suspended'; suspend => เพิกถอน auth.sessions + trusted devices ทั้งหมด
--        -- => {id, status, reset_email}
--
-- ===================== errors (D5) =====================
--   28000 NOT_AUTHENTICATED (จาก app.require_user) / 42501 (จาก require_admin)
--   P0001: message = ข้อความภาษาไทย, DETAIL = รหัสเครื่อง
--          VALIDATION_ERROR, INVALID_PATH, SHOP_EXISTS, SHOP_NOT_APPROVED, NOT_FOUND, CANNOT_CHANGE_SELF
--
-- Migration นี้ปลอดภัยที่จะรันซ้ำได้หลายครั้ง (idempotent: create or replace / revoke+grant ซ้ำได้)
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1) submit_shop_application(p_shop jsonb) — ยื่นใบสมัครเปิดร้าน (สร้างใหม่ หรือส่งซ้ำหลังถูกปฏิเสธ)
--    ปรับจาก V2 catalog_stock: ไม่มีตาราง shop_documents -> เอกสารเก็บใน shops.*_url (B.2)
--    ไฟล์เอกสารอยู่ใน private-docs (WP-4 storage) ต้องเป็นพาธของผู้ยื่นเองเท่านั้น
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
begin
  if p_shop is null or jsonb_typeof(p_shop) <> 'object' then
    raise exception using errcode = 'P0001', message = 'ข้อมูลใบสมัครไม่ถูกต้อง', detail = 'VALIDATION_ERROR';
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
      reason = null
    where id = v_shop_id;
  else
    insert into public.shops (
      user_id, shop_name, category, description, address, age, member_count,
      id_card_url, selfie_url, farmer_registration_url, status, reason
    ) values (
      v_uid, v_name, v_category, v_description, v_address, v_age, coalesce(v_members, 1),
      v_id_card, v_selfie, v_farmer, 'pending', null
    )
    returning id into v_shop_id;
  end if;

  perform app.write_audit(v_uid, 'user', 'shop.application_submitted', 'shop', v_shop_id::text,
    jsonb_build_object('shop_name', v_name), null);

  return jsonb_build_object('shop_id', v_shop_id, 'status', 'pending');
end;
$$;

comment on function public.submit_shop_application(jsonb) is
  'ยื่นใบสมัครเปิดร้านค้า (สร้างใหม่ หรือส่งซ้ำหลังถูกปฏิเสธ) — ต้องเข้าสู่ระบบ (2FA) และพาธเอกสารต้องอยู่ในโฟลเดอร์ <uid>/shop-docs/';

revoke all on function public.submit_shop_application(jsonb) from public, anon;
grant execute on function public.submit_shop_application(jsonb) to authenticated;

-- ----------------------------------------------------------------------------
-- 2) get_my_shop() — ร้านของผู้เรียก (ทุกสถานะ) หรือ null
-- ----------------------------------------------------------------------------

create or replace function public.get_my_shop()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid integer := app.require_user();
  v_row public.shops%rowtype;
begin
  select * into v_row from public.shops where user_id = v_uid;
  if not found then
    return null;
  end if;
  return to_jsonb(v_row);
end;
$$;

comment on function public.get_my_shop() is
  'คืนแถวร้านค้าของผู้เรียก (ทุกสถานะ รวม reason) หรือ null ถ้ายังไม่เคยสมัคร';

revoke all on function public.get_my_shop() from public, anon;
grant execute on function public.get_my_shop() to authenticated;

-- ----------------------------------------------------------------------------
-- 3) get_my_shop_followers() — รายชื่อผู้ติดตามร้านของผู้เรียก (ร้าน approved เท่านั้น)
--    ปรับจาก V2 seller_list_followers: คืนเฉพาะชื่อที่แสดงและรูป (ไม่คืนอีเมล/เบอร์)
--    ถ้าไม่มีตาราง shop_followers ในฐานข้อมูล คืน [] (ตาม V2)
-- ----------------------------------------------------------------------------

create or replace function public.get_my_shop_followers()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid integer := app.require_user();
  v_shop_id integer := app.current_shop_id();
  v_result jsonb;
begin
  if v_shop_id is null then
    raise exception using errcode = 'P0001', message = 'ต้องมีร้านค้าที่ได้รับการอนุมัติก่อน', detail = 'SHOP_NOT_APPROVED';
  end if;

  if to_regclass('public.shop_followers') is null then
    return '[]'::jsonb;
  end if;

  select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb) into v_result
  from (
    select
      f.user_id as user_id,
      case
        when btrim(concat(coalesce(u.first_name, ''), ' ', coalesce(u.last_name, ''))) <> ''
          then btrim(concat(coalesce(u.first_name, ''), ' ', coalesce(u.last_name, '')))
        else u.username
      end as display_name,
      u.avatar_url as avatar_url,
      f.created_at as followed_at
    from public.shop_followers f
    join public.users u on u.id = f.user_id
    where f.shop_id = v_shop_id
    order by f.created_at desc
    limit 500
  ) t;

  return v_result;
end;
$$;

comment on function public.get_my_shop_followers() is
  'เจ้าของร้าน (approved, ผ่าน 2FA) ดูรายชื่อผู้ติดตาม {user_id, display_name, avatar_url, followed_at} สูงสุด 500 แถว';

revoke all on function public.get_my_shop_followers() from public, anon;
grant execute on function public.get_my_shop_followers() to authenticated;

-- ----------------------------------------------------------------------------
-- 4) admin_list_shop_requests(p_status) — แอดมินดูใบสมัครเปิดร้าน
-- ----------------------------------------------------------------------------

create or replace function public.admin_list_shop_requests(p_status text default null)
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

  if p_status is not null and p_status not in ('pending', 'approved', 'rejected') then
    raise exception using errcode = 'P0001', message = 'สถานะไม่ถูกต้อง', detail = 'VALIDATION_ERROR';
  end if;

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'shop', to_jsonb(x.s),
      'owner', jsonb_build_object(
        'id', x.u_id, 'username', x.u_username, 'first_name', x.u_first_name,
        'last_name', x.u_last_name, 'email', x.u_email
      )
    )
    order by x.s_id desc
  ), '[]'::jsonb) into v_result
  from (
    select
      s.id as s_id, s, u.id as u_id, u.username as u_username,
      u.first_name as u_first_name, u.last_name as u_last_name, u.email as u_email
    from public.shops s
    join public.users u on u.id = s.user_id
    where p_status is null or s.status = p_status::public.shop_status
    order by s.id desc
    limit 500
  ) x;

  return v_result;
end;
$$;

comment on function public.admin_list_shop_requests(text) is
  'แอดมินดึงรายการใบสมัครเปิดร้าน (กรองตามสถานะได้; null = ทั้งหมด) สูงสุด 500 รายการ';

revoke all on function public.admin_list_shop_requests(text) from public, anon;
grant execute on function public.admin_list_shop_requests(text) to authenticated;

-- ----------------------------------------------------------------------------
-- 5) admin_review_shop(p_shop_id, p_decision, p_reason) — อนุมัติ/ปฏิเสธร้าน
-- ----------------------------------------------------------------------------

create or replace function public.admin_review_shop(p_shop_id integer, p_decision text, p_reason text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin integer;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_status text;
  v_found integer;
begin
  perform app.require_admin();
  v_admin := app.current_user_id();

  if p_decision is null or p_decision not in ('approve', 'reject') then
    raise exception using errcode = 'P0001', message = 'คำสั่งต้องเป็น approve หรือ reject', detail = 'VALIDATION_ERROR';
  end if;

  if p_decision = 'reject' and v_reason is null then
    raise exception using errcode = 'P0001', message = 'กรุณาระบุเหตุผลในการปฏิเสธ', detail = 'VALIDATION_ERROR';
  end if;

  if v_reason is not null and char_length(v_reason) > 500 then
    raise exception using errcode = 'P0001', message = 'เหตุผลยาวเกินไป (ไม่เกิน 500 ตัวอักษร)', detail = 'VALIDATION_ERROR';
  end if;

  select s.id into v_found from public.shops s where s.id = p_shop_id for update;
  if v_found is null then
    raise exception using errcode = 'P0001', message = 'ไม่พบร้านค้า', detail = 'NOT_FOUND';
  end if;

  v_status := case when p_decision = 'approve' then 'approved' else 'rejected' end;

  update public.shops
     set status = v_status::public.shop_status,
         reason = case when p_decision = 'reject' then v_reason else null end
   where id = p_shop_id;

  perform app.write_audit(v_admin, 'admin', 'shop.' || v_status, 'shop', p_shop_id::text,
    jsonb_build_object('reason', v_reason), null);

  return jsonb_build_object('shop_id', p_shop_id, 'status', v_status);
end;
$$;

comment on function public.admin_review_shop(integer, text, text) is
  'แอดมินอนุมัติ (approve) หรือปฏิเสธ (reject, ต้องมีเหตุผล) ใบสมัครเปิดร้าน';

revoke all on function public.admin_review_shop(integer, text, text) from public, anon;
grant execute on function public.admin_review_shop(integer, text, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 6) admin_set_user_status(p_user_id, p_status, p_reason, p_reset_email)
--    แทนการลบผู้ใช้ตรงจากแอป (ปรับจาก V2 foundation §14)
--    ระงับ => เพิกถอน auth.sessions + 2FA sessions + trusted devices ทั้งหมดทันที
-- ----------------------------------------------------------------------------

create or replace function public.admin_set_user_status(
  p_user_id integer,
  p_status text,
  p_reason text default null,
  p_reset_email boolean default false
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin integer;
  v_auth_user_id uuid;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_found integer;
begin
  perform app.require_admin();
  v_admin := app.current_user_id();

  if p_user_id = v_admin then
    raise exception using errcode = 'P0001', message = 'ไม่สามารถเปลี่ยนสถานะบัญชีของตัวเองได้', detail = 'CANNOT_CHANGE_SELF';
  end if;

  if p_status is null or p_status not in ('active', 'suspended') then
    raise exception using errcode = 'P0001', message = 'สถานะไม่ถูกต้อง', detail = 'VALIDATION_ERROR';
  end if;

  if v_reason is not null and char_length(v_reason) > 500 then
    raise exception using errcode = 'P0001', message = 'เหตุผลยาวเกินไป (ไม่เกิน 500 ตัวอักษร)', detail = 'VALIDATION_ERROR';
  end if;

  select u.id, u.auth_user_id into v_found, v_auth_user_id
  from public.users u where u.id = p_user_id for update;
  if v_found is null then
    raise exception using errcode = 'P0001', message = 'ไม่พบผู้ใช้', detail = 'NOT_FOUND';
  end if;

  update public.users
     set status = p_status,
         legacy_needs_email = case when coalesce(p_reset_email, false) then true else legacy_needs_email end
   where id = p_user_id;

  if p_status = 'suspended' then
    if v_auth_user_id is not null then
      perform public.svc_revoke_user_sessions(v_auth_user_id);
    end if;
    perform public.svc_trusted_device_revoke_all(p_user_id);
  end if;

  perform app.write_audit(v_admin, 'admin', 'user.status_changed', 'user', p_user_id::text,
    jsonb_build_object('status', p_status, 'reason', v_reason, 'reset_email', coalesce(p_reset_email, false)), null);

  return jsonb_build_object('id', p_user_id, 'status', p_status, 'reset_email', coalesce(p_reset_email, false));
end;
$$;

comment on function public.admin_set_user_status(integer, text, text, boolean) is
  'แอดมินระงับ/ปลดระงับผู้ใช้ (แทนการลบจากแอป); ระงับ => เพิกถอนเซสชันและอุปกรณ์ที่เชื่อถือทั้งหมด; reset_email => บังคับเพิ่มอีเมลใหม่ตอนล็อกอินครั้งถัดไป';

revoke all on function public.admin_set_user_status(integer, text, text, boolean) from public, anon;
grant execute on function public.admin_set_user_status(integer, text, text, boolean) to authenticated;

commit;
