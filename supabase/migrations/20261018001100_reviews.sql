-- ============================================================================
-- Migration: 20261018001100_reviews.sql (BE-11 · รีวิวและคะแนน)
-- ที่มา: V3.1 20261014000100_reviews.sql + DESIGN-REVIEWS.md (ปรับเป็นแนวทางของ escrow)
-- เอกสาร: docs/PORT-V3-PLAN.md §3.8, §8
--
-- เนื้อหา:
--   1) system_settings.allow_customer_reviews (มีอยู่แล้ว; add if not exists กันพลาด)
--   2) public.product_reviews (ต่อ 1 บรรทัดสินค้าในออเดอร์) — RLS เปิด, ไม่มี grant ตรง
--   3) helpers ภายใน app.* (สวิตช์, ชื่อปิดบัง, สรุปคะแนน, เส้นตาย, หาร้านจากผู้ขายของออเดอร์)
--   4) RPC ผู้ซื้อ: list_my_reviewable_items, upsert_product_review, delete_my_review
--   5) RPC สาธารณะ (anon ได้): get_product_reviews, get_shop_rating_summary, get_shop_ratings
--   6) RPC เจ้าของร้าน: seller_reply_review, seller_list_reviews
--   7) RPC แอดมิน: admin_list_reviews, admin_moderate_review (audit review.moderated)
--   8) แจ้งเตือน: app.enqueue_notification kind review_received / review_replied
--      (notification_outbox.kind เป็น regex ^[a-z_]{3,40}$ จึงไม่ต้องแก้ CHECK)
--   9) get_public_settings มี allow_customer_reviews อยู่แล้วใน 20261018000700 (ไม่ต้องแทนที่)
--
-- กติกาสำคัญ (แก้ช่องโหว่ bypass การซ่อนของแอดมิน):
--   * รีวิวที่แอดมินจัดการแล้ว (moderated_at is not null) ผู้ซื้อ "แก้ไข / ลบ / สร้างใหม่ (revive)" ไม่ได้
--     ทำให้ผู้ซื้อไม่สามารถหลบการซ่อนด้วยการลบ-แล้วสร้างใหม่ หรือแก้เนื้อหาหลังถูกตรวจแล้ว
--   * สิทธิ์รีวิว: ออเดอร์ของผู้ซื้อ status = 'completed' (ทั้ง home และ school) และ return_status ≠ 'refunded'
--   * เส้นตาย 30 วันนับจาก completed_at; แก้ไขได้ภายใน 7 วันหลังสร้าง
--
-- ทำซ้ำได้ (idempotent): create ... if not exists, create or replace, drop ... if exists
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1) system_settings.allow_customer_reviews (สวิตช์รีวิวทั้งระบบ)
-- ----------------------------------------------------------------------------

alter table public.system_settings
  add column if not exists allow_customer_reviews boolean not null default true;

alter table public.system_settings alter column allow_customer_reviews set default true;

update public.system_settings
   set allow_customer_reviews = true
 where allow_customer_reviews is null;

alter table public.system_settings alter column allow_customer_reviews set not null;

comment on column public.system_settings.allow_customer_reviews is
  'เปิด/ปิดระบบรีวิวสินค้าของลูกค้า (ปิดแล้วสร้าง/แก้ไขรีวิวไม่ได้ แต่ยังอ่านรีวิวเดิมได้)';

-- ----------------------------------------------------------------------------
-- 2) public.product_reviews
-- ----------------------------------------------------------------------------

create table if not exists public.product_reviews (
  id bigint generated always as identity primary key,
  order_id integer not null references public.orders(id) on delete cascade,
  product_id integer not null references public.products(id) on delete cascade,
  shop_id integer not null references public.shops(id) on delete cascade,
  user_id integer not null references public.users(id) on delete cascade,
  rating smallint not null check (rating between 1 and 5),
  comment text null check (char_length(comment) <= 1000),
  photo_paths text[] not null default '{}' check (cardinality(photo_paths) <= 3),
  status text not null default 'visible' check (status in ('visible', 'hidden', 'deleted')),
  moderation_note text null,
  moderated_by integer null references public.users(id) on delete set null,
  moderated_at timestamptz null,
  seller_reply text null check (char_length(seller_reply) <= 500),
  seller_replied_at timestamptz null,
  created_at timestamptz not null default now(),
  edited_at timestamptz null,
  constraint product_reviews_order_product_key unique (order_id, product_id)
);

comment on table public.product_reviews is
  'รีวิวสินค้าของผู้ซื้อ (ต่อ 1 บรรทัดสินค้าในออเดอร์) เข้าถึงผ่าน RPC เท่านั้น ค่าเฉลี่ยคำนวณตอนอ่าน';
comment on column public.product_reviews.user_id is 'ผู้ซื้อผู้เขียนรีวิว (ห้ามเปิดเผยต่อสาธารณะ)';
comment on column public.product_reviews.shop_id is 'ร้านของสินค้า (หาจาก orders.seller_username ตอนสร้างรีวิว)';
comment on column public.product_reviews.status is 'visible = แสดง, hidden = แอดมินซ่อน, deleted = ผู้ซื้อลบ (soft delete)';
comment on column public.product_reviews.moderated_at is 'เวลาที่แอดมินจัดการรีวิวครั้งล่าสุด (not null = ผู้ซื้อแก้/ลบ/สร้างใหม่ไม่ได้)';
comment on column public.product_reviews.photo_paths is 'พาธรูปใน bucket public-media รูปแบบ <auth.uid()>/reviews/<file> (≤ 3 รูป)';
comment on column public.product_reviews.edited_at is 'เวลาที่ผู้ซื้อแก้ไขรีวิวครั้งล่าสุด (แก้ได้ภายใน 7 วันหลัง created_at)';

create index if not exists product_reviews_product_status_created_idx
  on public.product_reviews (product_id, status, created_at desc);
create index if not exists product_reviews_shop_status_idx
  on public.product_reviews (shop_id, status);
create index if not exists product_reviews_user_idx
  on public.product_reviews (user_id);

alter table public.product_reviews enable row level security;
revoke all on table public.product_reviews from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 3) helpers ภายใน (ไม่ให้ anon/authenticated เรียกตรง)
-- ----------------------------------------------------------------------------

-- สวิตช์รีวิวทั้งระบบ (ไม่มีแถว/ค่า null ⇒ เปิด)
create or replace function app.reviews_enabled()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select s.allow_customer_reviews from public.system_settings s where s.id = 1), true);
$$;
comment on function app.reviews_enabled() is 'true เมื่อระบบรีวิวเปิดอยู่ (system_settings.allow_customer_reviews)';

-- ชื่อผู้รีวิวแบบปิดบัง: "สมชาย ก." / ชื่ออย่างเดียว / username ที่ปิดบัง ("Pe***")
create or replace function app.review_masked_name(p_user_id integer)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (
      select case
               when nullif(btrim(u.first_name), '') is not null and nullif(btrim(u.last_name), '') is not null
                 then btrim(u.first_name) || ' ' || left(btrim(u.last_name), 1) || '.'
               when nullif(btrim(u.first_name), '') is not null
                 then btrim(u.first_name)
               when nullif(btrim(u.username), '') is not null
                 then left(btrim(u.username), 2) || '***'
               else null
             end
        from public.users u
       where u.id = p_user_id
    ),
    'ผู้ซื้อ'
  );
$$;
comment on function app.review_masked_name(integer) is 'ชื่อผู้รีวิวที่แสดงต่อสาธารณะ (ปิดบัง) ไม่เคยคืน user_id/โทรศัพท์/อีเมล';

-- รูปแบบรีวิวสาธารณะ (ไม่มี user_id)
create or replace function app.review_public_item(p public.product_reviews)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p.id,
    'rating', p.rating,
    'comment', p.comment,
    'photo_paths', to_jsonb(p.photo_paths),
    'reviewer_name', app.review_masked_name(p.user_id),
    'created_at', p.created_at,
    'edited', p.edited_at is not null,
    'seller_reply', p.seller_reply,
    'seller_replied_at', p.seller_replied_at
  );
$$;
comment on function app.review_public_item(public.product_reviews) is 'แปลงแถวรีวิวเป็น JSON สาธารณะ (ไม่มี user_id)';

-- สรุปคะแนนจากรีวิว status = visible เท่านั้น (product หรือ shop หรือทั้งคู่เป็น null = ทั้งหมด)
create or replace function app.review_summary(p_product_id integer, p_shop_id integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_count integer;
  v_avg numeric;
  v_dist jsonb;
begin
  select count(*)::integer,
         round(avg(r.rating)::numeric, 2),
         jsonb_build_object(
           '1', count(*) filter (where r.rating = 1),
           '2', count(*) filter (where r.rating = 2),
           '3', count(*) filter (where r.rating = 3),
           '4', count(*) filter (where r.rating = 4),
           '5', count(*) filter (where r.rating = 5)
         )
    into v_count, v_avg, v_dist
    from public.product_reviews r
   where r.status = 'visible'
     and (p_product_id is null or r.product_id = p_product_id)
     and (p_shop_id is null or r.shop_id = p_shop_id);

  return jsonb_build_object(
    'avg_rating', v_avg,
    'count', coalesce(v_count, 0),
    'distribution', v_dist
  );
end;
$$;
comment on function app.review_summary(integer, integer) is 'สรุปคะแนนรีวิวที่แสดงได้ (visible): avg_rating (2 ตำแหน่ง หรือ null), count, distribution';

-- จุดเริ่มนับเส้นตาย 30 วัน = เวลาที่ออเดอร์เสร็จสมบูรณ์ (completed_at; escrow ตั้งค่านี้ทุกครั้งที่ completed)
create or replace function app.review_base_at(p_order public.orders)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(p_order.completed_at, p_order.created_at);
$$;
comment on function app.review_base_at(public.orders) is 'เวลาเริ่มนับกำหนดรีวิว (30 วัน) = completed_at (สำรองด้วย created_at)';

-- ร้านของสินค้าในออเดอร์: ผู้ขายของออเดอร์ (orders.seller_username; สำรองด้วย products.added_by) → ร้านของผู้ขายนั้น
create or replace function app.review_order_shop_id(p_order public.orders, p_product_id integer)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select s.id
    from public.shops s
    join public.users u on u.id = s.user_id
   where u.username = coalesce(
           nullif(p_order.seller_username, ''),
           (select pr.added_by::text from public.products pr where pr.id = p_product_id)
         )
   order by (s.status::text = 'approved') desc, s.id
   limit 1;
$$;
comment on function app.review_order_shop_id(public.orders, integer) is 'ร้านของสินค้าในออเดอร์ (ตามผู้ขายของออเดอร์ เหมือนการหาร้านของ escrow) หรือ null';

revoke all on function app.reviews_enabled() from public, anon, authenticated;
revoke all on function app.review_masked_name(integer) from public, anon, authenticated;
revoke all on function app.review_public_item(public.product_reviews) from public, anon, authenticated;
revoke all on function app.review_summary(integer, integer) from public, anon, authenticated;
revoke all on function app.review_base_at(public.orders) from public, anon, authenticated;
revoke all on function app.review_order_shop_id(public.orders, integer) from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 4) RPC ผู้ซื้อ
-- ----------------------------------------------------------------------------

-- list_my_reviewable_items: บรรทัดสินค้าของออเดอร์ที่เสร็จสมบูรณ์ (completed) ที่ยังอยู่ในกำหนด 30 วัน
-- หรือมีรีวิวของฉันอยู่แล้ว (แสดงเพื่อดู/แก้ไข) สูงสุด 100 บรรทัด ใหม่สุดก่อน
create or replace function public.list_my_reviewable_items(p_order_id integer default null)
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
  with lines as (
    select o.id as order_id,
           oi.product_id,
           oi.product_name,
           oi.image_url,
           app.review_order_shop_id(o, oi.product_id) as shop_id,
           app.review_base_at(o) + interval '30 days' as deadline_at,
           row_number() over (partition by o.id, oi.product_id order by oi.id) as rn
      from public.orders o
      join public.order_items oi on oi.order_id = o.id and oi.product_id is not null
     where o.user_id = v_uid
       and o.status = 'completed'
       and o.return_status is distinct from 'refunded'
       and (p_order_id is null or o.id = p_order_id)
  ),
  picked as (
    select l.order_id, l.product_id, l.product_name, l.image_url, l.shop_id, l.deadline_at,
           r.id as review_id, r.rating, r.comment, r.photo_paths, r.status as review_status,
           r.created_at as review_created_at, r.moderated_at as review_moderated_at
      from lines l
      left join public.product_reviews r
        on r.order_id = l.order_id and r.product_id = l.product_id and r.status <> 'deleted'
     where l.rn = 1
       and (now() <= l.deadline_at or r.id is not null)
     order by l.order_id desc, l.product_id
     limit 100
  )
  select coalesce(
           jsonb_agg(
             jsonb_build_object(
               'order_id', k.order_id,
               'product_id', k.product_id,
               'product_name', k.product_name,
               'image_url', k.image_url,
               'shop_id', k.shop_id,
               'shop_name', s.shop_name,
               'deadline_at', k.deadline_at,
               'review', case
                 when k.review_id is null then null
                 else jsonb_build_object(
                   'id', k.review_id,
                   'rating', k.rating,
                   'comment', k.comment,
                   'photo_paths', to_jsonb(k.photo_paths),
                   'created_at', k.review_created_at,
                   'hidden_by_admin', k.review_status = 'hidden',
                   'editable', k.review_moderated_at is null
                               and k.review_status = 'visible'
                               and now() < k.review_created_at + interval '7 days'
                 )
               end
             )
             order by k.order_id desc, k.product_id
           ),
           '[]'::jsonb
         )
    into v_result
    from picked k
    left join public.shops s on s.id = k.shop_id;

  return v_result;
end;
$$;
comment on function public.list_my_reviewable_items(integer) is 'รายการสินค้าที่รีวิวได้ของผู้ซื้อ (ออเดอร์ completed, ยังไม่เลย 30 วัน หรือมีรีวิวอยู่แล้ว) พร้อมรีวิวของฉัน';

-- upsert_product_review: สร้างใหม่ หรือแก้ไขรีวิวของฉัน (ภายใน 7 วันหลังสร้าง, และยังไม่ถูกแอดมินจัดการ)
create or replace function public.upsert_product_review(
  p_order_id integer,
  p_product_id integer,
  p_rating integer,
  p_comment text default null,
  p_photo_paths text[] default '{}'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid integer := app.require_user();
  v_auth uuid := auth.uid();
  v_comment text := nullif(btrim(p_comment), '');
  v_photos text[] := coalesce(p_photo_paths, '{}'::text[]);
  v_path text;
  v_prefix text;
  v_order public.orders%rowtype;
  v_shop_id integer;
  v_owner integer;
  v_review public.product_reviews%rowtype;
  v_found boolean;
  v_id bigint;
  v_created boolean;
begin
  if not app.reviews_enabled() then
    raise exception using errcode = 'P0001', message = 'REVIEWS_DISABLED', detail = 'ระบบรีวิวปิดอยู่ชั่วคราว';
  end if;

  if p_rating is null or p_rating not between 1 and 5 then
    raise exception using errcode = 'P0001', message = 'RATING_INVALID', detail = 'กรุณาให้คะแนน 1–5 ดาว';
  end if;

  if p_order_id is null or p_product_id is null then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'ข้อมูลไม่ครบถ้วน';
  end if;

  if v_comment is not null and char_length(v_comment) > 1000 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'ความคิดเห็นต้องไม่เกิน 1000 ตัวอักษร';
  end if;

  if cardinality(v_photos) > 3 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'แนบรูปได้สูงสุด 3 รูป';
  end if;

  -- รูปต้องอยู่ในโฟลเดอร์ของผู้เรียกเท่านั้น: <auth.uid()>/reviews/...
  v_prefix := v_auth::text || '/reviews/%';
  foreach v_path in array v_photos loop
    if v_path is null
       or char_length(v_path) < 1
       or char_length(v_path) > 300
       or position('..' in v_path) > 0
       or position('\' in v_path) > 0
       or v_path not like v_prefix then
      raise exception using errcode = 'P0001', message = 'INVALID_PATH', detail = 'พาธรูปภาพไม่ถูกต้อง';
    end if;
  end loop;

  -- ออเดอร์ต้องเป็นของผู้เรียก และเสร็จสมบูรณ์แล้ว (ไม่ถูกคืนเงิน)
  select o.* into v_order
    from public.orders o
   where o.id = p_order_id
     and o.user_id = v_uid;

  if not found
     or v_order.status <> 'completed'
     or v_order.return_status is not distinct from 'refunded' then
    raise exception using errcode = 'P0001', message = 'REVIEW_NOT_ELIGIBLE', detail = 'รีวิวได้เฉพาะสินค้าในคำสั่งซื้อที่ได้รับแล้ว';
  end if;

  if not exists (
    select 1 from public.order_items oi
     where oi.order_id = p_order_id
       and oi.product_id = p_product_id
  ) then
    raise exception using errcode = 'P0001', message = 'REVIEW_NOT_ELIGIBLE', detail = 'รีวิวได้เฉพาะสินค้าในคำสั่งซื้อที่ได้รับแล้ว';
  end if;

  v_shop_id := app.review_order_shop_id(v_order, p_product_id);
  if v_shop_id is null then
    raise exception using errcode = 'P0001', message = 'REVIEW_NOT_ELIGIBLE', detail = 'รีวิวได้เฉพาะสินค้าในคำสั่งซื้อที่ได้รับแล้ว';
  end if;

  select r.* into v_review
    from public.product_reviews r
   where r.order_id = p_order_id
     and r.product_id = p_product_id
   for update;
  v_found := found;

  if v_found and v_review.user_id = v_uid and v_review.status <> 'deleted' then
    -- แก้ไขรีวิวของตัวเอง: ห้ามถ้าแอดมินจัดการแล้ว (กัน bypass การซ่อน) และภายใน 7 วันหลังสร้าง
    if v_review.status = 'hidden' or v_review.moderated_at is not null then
      raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'รีวิวนี้ถูกผู้ดูแลตรวจสอบแล้ว แก้ไขไม่ได้';
    end if;

    if now() > v_review.created_at + interval '7 days' then
      raise exception using errcode = 'P0001', message = 'REVIEW_EDIT_EXPIRED', detail = 'แก้ไขรีวิวได้ภายใน 7 วันหลังรีวิว';
    end if;

    update public.product_reviews
       set rating = p_rating::smallint,
           comment = v_comment,
           photo_paths = v_photos,
           edited_at = now()
     where id = v_review.id
    returning id into v_id;

    v_created := false;
  else
    -- รีวิวใหม่ (หรือรีวิวเดิมที่ผู้ซื้อลบไปแล้วและยังไม่เคยถูกแอดมินจัดการ ถูกเริ่มใหม่)
    if v_found and v_review.user_id <> v_uid then
      raise exception using errcode = 'P0001', message = 'REVIEW_NOT_ELIGIBLE', detail = 'รีวิวได้เฉพาะสินค้าในคำสั่งซื้อที่ได้รับแล้ว';
    end if;

    -- รีวิวที่แอดมินจัดการแล้วและถูกลบ ไม่ฟื้นกลับเป็น visible โดยผู้ซื้อ
    if v_found and v_review.moderated_at is not null then
      raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'รีวิวนี้ถูกผู้ดูแลตรวจสอบแล้ว สร้างใหม่ไม่ได้';
    end if;

    if app.review_base_at(v_order) + interval '30 days' < now() then
      raise exception using errcode = 'P0001', message = 'REVIEW_WINDOW_CLOSED', detail = 'เลยกำหนดเวลารีวิวแล้ว';
    end if;

    if v_found then
      update public.product_reviews
         set status = 'visible',
             shop_id = v_shop_id,
             rating = p_rating::smallint,
             comment = v_comment,
             photo_paths = v_photos,
             created_at = now(),
             edited_at = null,
             seller_reply = null,
             seller_replied_at = null
       where id = v_review.id
      returning id into v_id;
    else
      insert into public.product_reviews (order_id, product_id, shop_id, user_id, rating, comment, photo_paths)
      values (p_order_id, p_product_id, v_shop_id, v_uid, p_rating::smallint, v_comment, v_photos)
      returning id into v_id;
    end if;

    v_created := true;

    -- แจ้งเจ้าของร้าน (enqueue ไม่ raise อยู่แล้ว จึงไม่กระทบรีวิวหลัก)
    select s.user_id into v_owner from public.shops s where s.id = v_shop_id;
    if v_owner is not null then
      perform app.enqueue_notification(
        v_owner,
        'review_received',
        'มีรีวิวใหม่',
        'ได้รับรีวิวใหม่ ' || p_rating::text || ' ดาว',
        jsonb_build_object('route', '/shop-rating', 'review_id', v_id::text, 'product_id', p_product_id::text),
        null
      );
    end if;
  end if;

  return jsonb_build_object('id', v_id, 'created', v_created);
end;
$$;
comment on function public.upsert_product_review(integer, integer, integer, text, text[]) is 'สร้างหรือแก้ไขรีวิวสินค้าของผู้ซื้อ (ตรวจสิทธิ์ สถานะออเดอร์ กำหนดเวลา และพาธรูป)';

-- delete_my_review: ลบแบบ soft (status = deleted) เฉพาะรีวิวของตัวเอง ที่ยังไม่ถูกแอดมินจัดการ
create or replace function public.delete_my_review(p_review_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid integer := app.require_user();
  v_review public.product_reviews%rowtype;
begin
  select r.* into v_review
    from public.product_reviews r
   where r.id = p_review_id
     and r.user_id = v_uid
     and r.status <> 'deleted'
   for update;

  if not found then
    raise exception using errcode = 'P0001', message = 'REVIEW_NOT_FOUND', detail = 'ไม่พบรีวิว';
  end if;

  -- รีวิวที่แอดมินซ่อน/จัดการแล้ว ผู้ซื้อลบเองไม่ได้ (กันหลบการตรวจสอบ)
  if v_review.status = 'hidden' or v_review.moderated_at is not null then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'รีวิวนี้ถูกผู้ดูแลตรวจสอบแล้ว ลบเองไม่ได้';
  end if;

  update public.product_reviews set status = 'deleted' where id = v_review.id;

  return jsonb_build_object('id', v_review.id, 'status', 'deleted');
end;
$$;
comment on function public.delete_my_review(bigint) is 'ผู้ซื้อลบรีวิวของตัวเอง (soft delete) — ไม่ได้ถ้าแอดมินซ่อน/จัดการแล้ว';

-- ----------------------------------------------------------------------------
-- 5) RPC สาธารณะ (anon + authenticated)
-- ----------------------------------------------------------------------------

create or replace function public.get_product_reviews(
  p_product_id integer,
  p_limit integer default 20,
  p_offset integer default 0,
  p_rating integer default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 50);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_items jsonb;
begin
  if p_product_id is null then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'ไม่ระบุสินค้า';
  end if;

  if p_rating is not null and p_rating not between 1 and 5 then
    raise exception using errcode = 'P0001', message = 'RATING_INVALID', detail = 'กรุณาให้คะแนน 1–5 ดาว';
  end if;

  select coalesce(jsonb_agg(x.item order by x.created_at desc, x.id desc), '[]'::jsonb)
    into v_items
    from (
      select app.review_public_item(r) as item, r.created_at, r.id
        from public.product_reviews r
       where r.product_id = p_product_id
         and r.status = 'visible'
         and (p_rating is null or r.rating = p_rating)
       order by r.created_at desc, r.id desc
       limit v_limit offset v_offset
    ) x;

  return jsonb_build_object(
    'summary', app.review_summary(p_product_id, null),
    'items', v_items
  );
end;
$$;
comment on function public.get_product_reviews(integer, integer, integer, integer) is 'รีวิวสาธารณะของสินค้า: สรุปคะแนน (ทั้งสินค้า) + รายการ (visible เท่านั้น, limit ≤ 50)';

create or replace function public.get_shop_rating_summary(p_shop_id integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_recent jsonb;
begin
  if p_shop_id is null then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'ไม่ระบุร้านค้า';
  end if;

  select coalesce(jsonb_agg(x.item order by x.created_at desc, x.id desc), '[]'::jsonb)
    into v_recent
    from (
      select app.review_public_item(r) as item, r.created_at, r.id
        from public.product_reviews r
       where r.shop_id = p_shop_id
         and r.status = 'visible'
       order by r.created_at desc, r.id desc
       limit 5
    ) x;

  return app.review_summary(null, p_shop_id) || jsonb_build_object('recent', v_recent);
end;
$$;
comment on function public.get_shop_rating_summary(integer) is 'สรุปคะแนนของร้าน (visible) + รีวิวล่าสุด 5 รายการ';

create or replace function public.get_shop_ratings(p_shop_ids integer[])
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  if p_shop_ids is null then
    return '[]'::jsonb;
  end if;

  if cardinality(p_shop_ids) > 100 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'ขอข้อมูลร้านได้สูงสุด 100 ร้านต่อครั้ง';
  end if;

  with ids as (
    select distinct x as shop_id from unnest(p_shop_ids) as x where x is not null
  ),
  agg as (
    select r.shop_id,
           round(avg(r.rating)::numeric, 2) as avg_rating,
           count(*)::integer as cnt
      from public.product_reviews r
     where r.status = 'visible'
       and r.shop_id in (select i.shop_id from ids i)
     group by r.shop_id
  )
  select coalesce(
           jsonb_agg(
             jsonb_build_object(
               'shop_id', i.shop_id,
               'avg_rating', a.avg_rating,
               'count', coalesce(a.cnt, 0)
             )
             order by i.shop_id
           ),
           '[]'::jsonb
         )
    into v_result
    from ids i
    left join agg a on a.shop_id = i.shop_id;

  return v_result;
end;
$$;
comment on function public.get_shop_ratings(integer[]) is 'คะแนนเฉลี่ยและจำนวนรีวิวของหลายร้าน (สูงสุด 100) สำหรับการ์ดร้านค้า';

-- ----------------------------------------------------------------------------
-- 6) RPC เจ้าของร้าน
-- ----------------------------------------------------------------------------

-- seller_reply_review: ตอบกลับ 1 ครั้ง (แก้ได้) ; ค่าว่าง/null = ลบการตอบ
create or replace function public.seller_reply_review(p_review_id bigint, p_reply text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid integer := app.require_user();
  v_review public.product_reviews%rowtype;
  v_reply text := nullif(btrim(p_reply), '');
  v_out public.product_reviews%rowtype;
begin
  select r.* into v_review
    from public.product_reviews r
   where r.id = p_review_id
     and r.status <> 'deleted'
   for update;

  if not found then
    raise exception using errcode = 'P0001', message = 'REVIEW_NOT_FOUND', detail = 'ไม่พบรีวิว';
  end if;

  if not app.owns_shop(v_review.shop_id) then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'ไม่มีสิทธิ์เข้าถึง';
  end if;

  if v_reply is not null and char_length(v_reply) > 500 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'การตอบกลับต้องไม่เกิน 500 ตัวอักษร';
  end if;

  update public.product_reviews
     set seller_reply = v_reply,
         seller_replied_at = case when v_reply is null then null else now() end
   where id = v_review.id
  returning * into v_out;

  -- แจ้งผู้รีวิวเมื่อมีการตอบใหม่/เปลี่ยนข้อความ
  if v_reply is not null and v_review.seller_reply is distinct from v_reply then
    perform app.enqueue_notification(
      v_review.user_id,
      'review_replied',
      'ร้านค้าตอบกลับรีวิวของคุณ',
      'ร้านค้าได้ตอบกลับรีวิวของคุณแล้ว',
      jsonb_build_object('route', '/order/track/' || v_review.order_id::text, 'review_id', v_review.id::text),
      null
    );
  end if;

  return jsonb_build_object(
    'id', v_out.id,
    'seller_reply', v_out.seller_reply,
    'seller_replied_at', v_out.seller_replied_at
  );
end;
$$;
comment on function public.seller_reply_review(bigint, text) is 'เจ้าของร้านตอบกลับรีวิวของร้านตัวเอง (1 การตอบ แก้ไขได้, ค่าว่าง = ลบ)';

-- seller_list_reviews: รีวิวของร้านตัวเอง (visible + hidden มีป้ายสถานะ) + สรุปคะแนนที่แสดงได้
create or replace function public.seller_list_reviews(
  p_limit integer default 50,
  p_offset integer default 0,
  p_unreplied_only boolean default false
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid integer := app.require_user();
  v_shop integer := app.current_shop_id();
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 50);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_items jsonb;
begin
  if v_shop is null then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'ไม่มีสิทธิ์เข้าถึง';
  end if;

  select coalesce(jsonb_agg(x.item order by x.created_at desc, x.id desc), '[]'::jsonb)
    into v_items
    from (
      select app.review_public_item(r)
               || jsonb_build_object('product_id', r.product_id, 'product_name', p.name, 'status', r.status) as item,
             r.created_at,
             r.id
        from public.product_reviews r
        left join public.products p on p.id = r.product_id
       where r.shop_id = v_shop
         and r.status in ('visible', 'hidden')
         and (not coalesce(p_unreplied_only, false) or r.seller_reply is null)
       order by r.created_at desc, r.id desc
       limit v_limit offset v_offset
    ) x;

  return jsonb_build_object(
    'summary', app.review_summary(null, v_shop),
    'items', v_items
  );
end;
$$;
comment on function public.seller_list_reviews(integer, integer, boolean) is 'รีวิวของร้านตัวเอง (visible + hidden พร้อมสถานะ) สำหรับเจ้าของร้าน';

-- ----------------------------------------------------------------------------
-- 7) RPC แอดมิน
-- ----------------------------------------------------------------------------

create or replace function public.admin_list_reviews(
  p_status text default null,
  p_limit integer default 50,
  p_offset integer default 0,
  p_search text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 50);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_search text := btrim(coalesce(p_search, ''));
  v_pattern text;
  v_items jsonb;
begin
  perform app.require_admin();

  if p_status is not null and p_status not in ('visible', 'hidden', 'deleted') then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'สถานะรีวิวไม่ถูกต้อง';
  end if;

  if char_length(v_search) > 100 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'คำค้นต้องไม่เกิน 100 ตัวอักษร';
  end if;

  if v_search <> '' then
    v_pattern := '%' || replace(replace(replace(v_search, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  select coalesce(jsonb_agg(x.item order by x.created_at desc, x.id desc), '[]'::jsonb)
    into v_items
    from (
      select app.review_public_item(r)
               || jsonb_build_object(
                    'product_name', p.name,
                    'shop_name', s.shop_name,
                    'status', r.status,
                    'moderation_note', r.moderation_note,
                    'moderated_at', r.moderated_at,
                    'order_id', r.order_id
                  ) as item,
             r.created_at,
             r.id
        from public.product_reviews r
        left join public.products p on p.id = r.product_id
        left join public.shops s on s.id = r.shop_id
       where (p_status is null or r.status = p_status)
         and (v_pattern is null
              or r.comment ilike v_pattern
              or p.name ilike v_pattern
              or s.shop_name ilike v_pattern)
       order by r.created_at desc, r.id desc
       limit v_limit offset v_offset
    ) x;

  return jsonb_build_object('items', v_items);
end;
$$;
comment on function public.admin_list_reviews(text, integer, integer, text) is 'แอดมิน: รายการรีวิวทั้งหมด (กรองสถานะ/ค้นหา) พร้อมชื่อสินค้า/ร้านและเหตุผลการซ่อน';

-- admin_moderate_review: ซ่อน/แสดงรีวิว (visible|hidden) พร้อมหมายเหตุ + audit
create or replace function public.admin_moderate_review(
  p_review_id bigint,
  p_status text,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin integer := app.require_user();
  v_review public.product_reviews%rowtype;
  v_note text := nullif(btrim(p_note), '');
begin
  perform app.require_admin();

  if p_status is null or p_status not in ('visible', 'hidden') then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'สถานะต้องเป็น visible หรือ hidden';
  end if;

  if v_note is not null and char_length(v_note) > 500 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'หมายเหตุต้องไม่เกิน 500 ตัวอักษร';
  end if;

  select r.* into v_review
    from public.product_reviews r
   where r.id = p_review_id
     and r.status <> 'deleted'
   for update;

  if not found then
    raise exception using errcode = 'P0001', message = 'REVIEW_NOT_FOUND', detail = 'ไม่พบรีวิว';
  end if;

  update public.product_reviews
     set status = p_status,
         moderation_note = v_note,
         moderated_by = v_admin,
         moderated_at = now()
   where id = v_review.id;

  perform app.write_audit(v_admin, 'admin', 'review.moderated', 'product_review', p_review_id::text,
    jsonb_build_object('from', v_review.status, 'to', p_status, 'note', v_note));

  return jsonb_build_object('id', p_review_id, 'status', p_status);
end;
$$;
comment on function public.admin_moderate_review(bigint, text, text) is 'แอดมินซ่อน/แสดงรีวิว (visible|hidden) พร้อมหมายเหตุ และบันทึก audit review.moderated';

-- ----------------------------------------------------------------------------
-- 8) grants (client เข้าถึงผ่าน RPC เท่านั้น; anon เฉพาะ RPC สาธารณะ 3 ตัว)
-- ----------------------------------------------------------------------------

revoke all on function public.list_my_reviewable_items(integer) from public, anon;
grant execute on function public.list_my_reviewable_items(integer) to authenticated;

revoke all on function public.upsert_product_review(integer, integer, integer, text, text[]) from public, anon;
grant execute on function public.upsert_product_review(integer, integer, integer, text, text[]) to authenticated;

revoke all on function public.delete_my_review(bigint) from public, anon;
grant execute on function public.delete_my_review(bigint) to authenticated;

revoke all on function public.get_product_reviews(integer, integer, integer, integer) from public;
grant execute on function public.get_product_reviews(integer, integer, integer, integer) to anon, authenticated;

revoke all on function public.get_shop_rating_summary(integer) from public;
grant execute on function public.get_shop_rating_summary(integer) to anon, authenticated;

revoke all on function public.get_shop_ratings(integer[]) from public;
grant execute on function public.get_shop_ratings(integer[]) to anon, authenticated;

revoke all on function public.seller_reply_review(bigint, text) from public, anon;
grant execute on function public.seller_reply_review(bigint, text) to authenticated;

revoke all on function public.seller_list_reviews(integer, integer, boolean) from public, anon;
grant execute on function public.seller_list_reviews(integer, integer, boolean) to authenticated;

revoke all on function public.admin_list_reviews(text, integer, integer, text) from public, anon;
grant execute on function public.admin_list_reviews(text, integer, integer, text) to authenticated;

revoke all on function public.admin_moderate_review(bigint, text, text) from public, anon;
grant execute on function public.admin_moderate_review(bigint, text, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 9) ลงทะเบียน RPC ที่ client เรียกได้ (BE-0 registry)
-- ----------------------------------------------------------------------------

select app.register_client_rpc(p_sig => 'public.list_my_reviewable_items(integer)', p_anon_ok => false, p_supersedes => null);
select app.register_client_rpc(p_sig => 'public.upsert_product_review(integer,integer,integer,text,text[])', p_anon_ok => false, p_supersedes => null);
select app.register_client_rpc(p_sig => 'public.delete_my_review(bigint)', p_anon_ok => false, p_supersedes => null);
select app.register_client_rpc(p_sig => 'public.get_product_reviews(integer,integer,integer,integer)', p_anon_ok => true, p_supersedes => null);
select app.register_client_rpc(p_sig => 'public.get_shop_rating_summary(integer)', p_anon_ok => true, p_supersedes => null);
select app.register_client_rpc(p_sig => 'public.get_shop_ratings(integer[])', p_anon_ok => true, p_supersedes => null);
select app.register_client_rpc(p_sig => 'public.seller_reply_review(bigint,text)', p_anon_ok => false, p_supersedes => null);
select app.register_client_rpc(p_sig => 'public.seller_list_reviews(integer,integer,boolean)', p_anon_ok => false, p_supersedes => null);
select app.register_client_rpc(p_sig => 'public.admin_list_reviews(text,integer,integer,text)', p_anon_ok => false, p_supersedes => null);
select app.register_client_rpc(p_sig => 'public.admin_moderate_review(bigint,text,text)', p_anon_ok => false, p_supersedes => null);
