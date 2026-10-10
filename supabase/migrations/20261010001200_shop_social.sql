-- ============================================================================
-- Migration: shop_social
-- Phase: E
-- Owner: backend-dev (coordinator follow-up, frontend bug sweep)
-- วันที่: 2026-10-10
--
-- ปัญหา: หลัง cutover RLS, public.users เปิด RLS แบบ "own row only" ทำให้
-- ผู้ขายอ่านชื่อ/รูปของผู้ติดตามร้านตัวเองไม่ได้ (join users ไม่เห็นแถวคนอื่น)
-- และ policy shop_followers_delete_own อนุญาตให้ลบได้เฉพาะ user_id = ตัวเอง
-- (ผู้ติดตามลบตัวเองออกได้ แต่ผู้ขายลบผู้ติดตามไม่ได้) จึงต้องมี RPC
-- SECURITY DEFINER สองตัวให้ผู้ขาย (เจ้าของร้านที่ approved และผ่าน 2FA) ใช้
--
-- shop_followers เป็นตารางเก่า (legacy) ที่อาจไม่มีในฐานข้อมูลใหม่/harness —
-- ครอบด้วย to_regclass guard ที่รันไทม์ (ไม่ใช่ตอนสร้างฟังก์ชัน เพราะ
-- plpgsql ไม่ validate object ที่อ้างถึงตอน CREATE FUNCTION อยู่แล้ว)
--
-- Migration นี้ปลอดภัยที่จะรันซ้ำได้หลายครั้ง (idempotent)
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- seller_list_followers() — รายชื่อผู้ติดตามร้านของผู้เรียก (เจ้าของร้านที่
-- approved + ผ่าน 2FA เท่านั้น) เรียงจากติดตามล่าสุดก่อน สูงสุด 500 รายการ
-- คืนค่า jsonb array ของ {user_id, display_name, avatar_url, followed_at}
-- ----------------------------------------------------------------------------

create or replace function public.seller_list_followers()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_shop_id integer := app.current_shop_id();
  v_result jsonb;
begin
  if v_shop_id is null then
    raise exception using errcode = 'P0001', message = 'SHOP_NOT_APPROVED', detail = 'ต้องมีร้านค้าที่ได้รับการอนุมัติ';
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
comment on function public.seller_list_followers() is
  'ผู้ขาย (เจ้าของร้าน approved, ผ่าน 2FA) ดูรายชื่อผู้ติดตามร้านตัวเอง — {user_id, display_name, avatar_url, followed_at} เรียงใหม่สุดก่อน สูงสุด 500 แถว';

revoke all on function public.seller_list_followers() from public, anon, authenticated;
grant execute on function public.seller_list_followers() to authenticated;

-- ----------------------------------------------------------------------------
-- seller_remove_follower(p_user_id) — ผู้ขายลบผู้ติดตามออกจากร้านตัวเอง
-- raise NOT_FOUND ถ้า p_user_id ไม่ได้ติดตามร้านของผู้เรียกอยู่
-- ----------------------------------------------------------------------------

create or replace function public.seller_remove_follower(p_user_id integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop_id integer := app.current_shop_id();
  v_deleted integer;
begin
  if v_shop_id is null then
    raise exception using errcode = 'P0001', message = 'SHOP_NOT_APPROVED', detail = 'ต้องมีร้านค้าที่ได้รับการอนุมัติ';
  end if;

  if to_regclass('public.shop_followers') is null then
    raise exception using errcode = 'P0001', message = 'NOT_FOUND', detail = 'ไม่พบผู้ติดตามนี้ในร้านของคุณ';
  end if;

  delete from public.shop_followers where shop_id = v_shop_id and user_id = p_user_id;
  get diagnostics v_deleted = row_count;

  if v_deleted = 0 then
    raise exception using errcode = 'P0001', message = 'NOT_FOUND', detail = 'ไม่พบผู้ติดตามนี้ในร้านของคุณ';
  end if;

  perform app.write_audit(
    app.current_user_id(), 'user', 'shop.follower_removed', 'shop', v_shop_id::text,
    jsonb_build_object('removed_user_id', p_user_id), null
  );

  return jsonb_build_object('ok', true);
end;
$$;
comment on function public.seller_remove_follower(integer) is
  'ผู้ขาย (เจ้าของร้าน approved, ผ่าน 2FA) ลบผู้ติดตามออกจากร้านตัวเอง — raise NOT_FOUND ถ้าผู้ใช้นี้ไม่ได้ติดตามร้านของผู้เรียกอยู่';

revoke all on function public.seller_remove_follower(integer) from public, anon, authenticated;
grant execute on function public.seller_remove_follower(integer) to authenticated;

commit;
