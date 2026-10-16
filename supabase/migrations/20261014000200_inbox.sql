-- ============================================================================
-- Migration: 20261014000200_inbox.sql (V3.2 in-app notifications inbox + admin announcements)
-- ตาม supabase/DESIGN-NOTIFICATIONS.md (B–D)
--
-- ขอบเขต
--   1) public.inbox_messages / public.inbox_reads (RLS, ไม่มี grant ตรง — เข้าถึงผ่าน RPC)
--   2) helpers ภายใน app.*: inbox_route_ok (whitelist ลิงก์), inbox_audience_match,
--      inbox_visible_to, inbox_unread_count
--   3) app.enqueue_notification (ฉบับล่าสุด): เหมือนเดิมทุกอย่าง + สร้าง inbox ส่วนตัว 1 แถว
--      (ถ้าไม่ถูก dedupe) ยังคงไม่ raise
--   4) RPC ผู้ใช้: list_my_inbox, get_inbox_unread_count, mark_inbox_read, mark_all_inbox_read
--   5) RPC แอดมิน: admin_send_announcement, admin_list_announcements,
--      admin_delete_announcement, admin_search_users_for_announcement
--   6) notification_outbox.kind CHECK += 'announcement' (คงทุก kind เดิม)
--
-- หมายเหตุ retention: ยังไม่มี cron ลบ inbox_messages (แถวที่ deleted_at / expires_at เลยแล้ว
-- ยังคงอยู่ในตาราง) — ตัดสินใจภายหลังเมื่อปริมาณข้อมูลเริ่มมีผล
--
-- ทำซ้ำได้ (idempotent): create ... if not exists, create or replace, drop ... if exists
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1) public.inbox_messages — ข้อความส่วนตัว (user_id ไม่เป็น null) หรือประกาศ/broadcast (user_id เป็น null)
-- ----------------------------------------------------------------------------

create table if not exists public.inbox_messages (
  id bigint generated always as identity primary key,
  user_id integer null references public.users(id) on delete cascade,
  audience text not null default 'user',
  kind text not null,
  title text not null,
  body text not null,
  route text null,
  source text not null,
  created_by integer null references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz null,
  deleted_at timestamptz null,
  batch_id uuid null,
  recipients_estimate integer null
);

alter table public.inbox_messages add column if not exists batch_id uuid null;
alter table public.inbox_messages add column if not exists recipients_estimate integer null;

alter table public.inbox_messages drop constraint if exists inbox_messages_audience_chk;
alter table public.inbox_messages add constraint inbox_messages_audience_chk
  check (audience in ('user', 'all', 'buyers', 'sellers', 'staff', 'admins'));

alter table public.inbox_messages drop constraint if exists inbox_messages_audience_user_chk;
alter table public.inbox_messages add constraint inbox_messages_audience_user_chk
  check ((audience = 'user') = (user_id is not null));

alter table public.inbox_messages drop constraint if exists inbox_messages_title_chk;
alter table public.inbox_messages add constraint inbox_messages_title_chk
  check (char_length(title) between 1 and 100);

alter table public.inbox_messages drop constraint if exists inbox_messages_body_chk;
alter table public.inbox_messages add constraint inbox_messages_body_chk
  check (char_length(body) between 1 and 1000);

alter table public.inbox_messages drop constraint if exists inbox_messages_route_chk;
alter table public.inbox_messages add constraint inbox_messages_route_chk
  check (route is null or char_length(route) <= 200);

alter table public.inbox_messages drop constraint if exists inbox_messages_source_chk;
alter table public.inbox_messages add constraint inbox_messages_source_chk
  check (source in ('system', 'admin'));

comment on table public.inbox_messages is
  'กล่องข้อความในแอป: ข้อความส่วนตัว (user_id) จากระบบ/แอดมิน และประกาศ broadcast (user_id เป็น null, audience) เข้าถึงผ่าน RPC เท่านั้น';
comment on column public.inbox_messages.audience is 'user = ส่วนตัว (user_id ต้องไม่ null); อื่น ๆ = กลุ่มผู้รับของ broadcast';
comment on column public.inbox_messages.source is 'system = สร้างอัตโนมัติจาก app.enqueue_notification; admin = ประกาศจากแอดมิน';
comment on column public.inbox_messages.route is 'ลิงก์ภายในแอป (ต้องผ่าน app.inbox_route_ok) หรือ null';
comment on column public.inbox_messages.batch_id is 'กลุ่มของการส่งประกาศ 1 ครั้ง (ส่งหลายคนแชร์ batch เดียวกัน) ใช้จัดกลุ่มและลบทั้งชุด';
comment on column public.inbox_messages.recipients_estimate is 'จำนวนผู้รับตอนส่ง (เฉพาะแถว broadcast; แถวส่วนตัวคำนวณจากจำนวนแถวใน batch)';

create index if not exists inbox_messages_user_created_idx
  on public.inbox_messages (user_id, created_at desc)
  where deleted_at is null;
create index if not exists inbox_messages_audience_created_idx
  on public.inbox_messages (audience, created_at desc)
  where user_id is null and deleted_at is null;
create index if not exists inbox_messages_batch_idx
  on public.inbox_messages (batch_id)
  where batch_id is not null;
create index if not exists inbox_messages_admin_created_idx
  on public.inbox_messages (created_by, created_at desc)
  where source = 'admin';

alter table public.inbox_messages enable row level security;
revoke all on table public.inbox_messages from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 2) public.inbox_reads — การอ่านแล้วของผู้ใช้ต่อข้อความ
-- ----------------------------------------------------------------------------

create table if not exists public.inbox_reads (
  message_id bigint not null references public.inbox_messages(id) on delete cascade,
  user_id integer not null references public.users(id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (message_id, user_id)
);

comment on table public.inbox_reads is 'ผู้ใช้อ่านข้อความในกล่องแล้ว (เข้าถึงผ่าน RPC เท่านั้น)';

create index if not exists inbox_reads_user_idx on public.inbox_reads (user_id);

alter table public.inbox_reads enable row level security;
revoke all on table public.inbox_reads from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 3) helpers ภายใน (ไม่ให้ anon/authenticated เรียกตรง)
-- ----------------------------------------------------------------------------

-- B: ลิงก์ในแอปที่อนุญาต (เซิร์ฟเวอร์ตรวจ ทั้งฝั่งแอดมินและฝั่งระบบ)
create or replace function app.inbox_route_ok(p_route text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_route is not null
     and char_length(p_route) between 2 and 200
     and p_route !~ '\s'
     and position('\' in p_route) = 0
     and position('..' in p_route) = 0
     and exists (
       select 1
         from unnest(array[
           '/order/', '/coupons', '/account/', '/shop-rating', '/notification',
           '/home', '/promotions', '/review/', '/legal/', '/wallet'
         ]) as pfx
        where left(p_route, char_length(pfx)) = pfx
     );
$$;
comment on function app.inbox_route_ok(text) is 'true เมื่อลิงก์อยู่ในรายการที่อนุญาต (prefix whitelist) และไม่มีช่องว่าง/แบ็กสแลช/..';

-- B: สมาชิกของกลุ่มผู้รับ (users.status ต้อง active)
create or replace function app.inbox_audience_match(p_user_id integer, p_audience text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.users u
     where u.id = p_user_id
       and u.status = 'active'
       and (
            p_audience = 'all'
         or (p_audience = 'buyers' and u.level = 'user')
         or (p_audience = 'staff' and u.level = 'staff')
         or (p_audience = 'admins' and u.level = 'admin')
         or (p_audience = 'sellers' and exists (
               select 1 from public.shops s
                where s.user_id = u.id and s.status = 'approved'))
       )
  );
$$;
comment on function app.inbox_audience_match(integer, text) is 'true เมื่อผู้ใช้ (active) อยู่ในกลุ่ม audience: all / buyers / sellers / staff / admins';

-- B: ข้อความนี้ผู้ใช้เห็นหรือไม่ (ไม่ถูกลบ, ไม่หมดอายุ, ส่วนตัวของตัวเอง หรือ broadcast ที่ตรงกลุ่ม
-- และสร้างภายใน 30 วันก่อนวันสมัคร/ก่อนผู้ใช้ถูกสร้าง)
create or replace function app.inbox_visible_to(p_uid integer, p_msg public.inbox_messages)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_msg.deleted_at is null
     and (p_msg.expires_at is null or p_msg.expires_at > now())
     and (
       (p_msg.user_id is not null and p_msg.user_id = p_uid)
       or (
         p_msg.user_id is null
         and exists (
           select 1 from public.users u
            where u.id = p_uid
              and p_msg.created_at >= u.created_at - interval '30 days'
         )
         and app.inbox_audience_match(p_uid, p_msg.audience)
       )
     );
$$;
comment on function app.inbox_visible_to(integer, public.inbox_messages) is 'true เมื่อผู้ใช้เห็นข้อความนี้ในกล่อง (ส่วนตัว หรือ broadcast ที่ตรงกลุ่มและไม่เก่ากว่า 30 วันก่อนสมัคร)';

-- D: จำนวนที่ยังไม่อ่าน
create or replace function app.inbox_unread_count(p_uid integer)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer
    from public.inbox_messages m
   where m.deleted_at is null
     and (m.user_id = p_uid or m.user_id is null)
     and app.inbox_visible_to(p_uid, m)
     and not exists (
       select 1 from public.inbox_reads r
        where r.message_id = m.id and r.user_id = p_uid
     );
$$;
comment on function app.inbox_unread_count(integer) is 'จำนวนข้อความในกล่องของผู้ใช้ที่ยังไม่อ่าน';

revoke all on function app.inbox_route_ok(text) from public, anon, authenticated;
revoke all on function app.inbox_audience_match(integer, text) from public, anon, authenticated;
revoke all on function app.inbox_visible_to(integer, public.inbox_messages) from public, anon, authenticated;
revoke all on function app.inbox_unread_count(integer) from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 4) app.enqueue_notification (ฉบับล่าสุด) — ห้าม raise
--    เดิม: เข้าคิว push (notification_outbox) ด้วย dedupe_key
--    เพิ่ม: ถ้าเข้าคิวจริง (ไม่ถูก dedupe) สร้างข้อความส่วนตัวใน inbox_messages 1 แถว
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
declare
  v_data jsonb;
  v_outbox_id bigint;
  v_route text;
begin
  -- บังคับค่าทุกตัวของ data ให้เป็น string (ค่า null กลายเป็นสตริงว่าง)
  v_data := coalesce(
    (select jsonb_object_agg(e.key, coalesce(e.value #>> '{}', ''))
       from jsonb_each(coalesce(p_data, '{}'::jsonb)) e),
    '{}'::jsonb
  );

  insert into public.notification_outbox (user_id, kind, title, body, data, dedupe_key)
  values (p_user_id, p_kind, p_title, p_body, v_data, p_dedupe_key)
  on conflict (dedupe_key) where dedupe_key is not null do nothing
  returning id into v_outbox_id;

  -- ถูก dedupe (มีรายการเดิมแล้ว) ⇒ ไม่สร้าง inbox ซ้ำ
  if v_outbox_id is null then
    return;
  end if;

  v_route := nullif(v_data->>'route', '');
  if v_route is not null and not app.inbox_route_ok(v_route) then
    v_route := null;
  end if;

  insert into public.inbox_messages (user_id, audience, kind, title, body, route, source)
  values (
    p_user_id,
    'user',
    p_kind,
    left(coalesce(nullif(btrim(p_title), ''), 'แจ้งเตือน'), 100),
    left(coalesce(nullif(btrim(p_body), ''), coalesce(nullif(btrim(p_title), ''), 'แจ้งเตือนใหม่')), 1000),
    v_route,
    'system'
  );
exception when others then
  -- การแจ้งเตือนต้องไม่ทำให้ธุรกรรมชำระเงิน/สั่งซื้อล้ม: กลืน error และบันทึกเฉพาะ SQLSTATE
  raise warning 'enqueue_notification skipped (sqlstate %)', sqlstate;
end;
$$;

comment on function app.enqueue_notification(integer, text, text, text, jsonb, text) is
  'เพิ่มรายการเข้าคิวแจ้งเตือน (dedupe_key กันซ้ำ) และสร้างข้อความ inbox ส่วนตัวเมื่อเข้าคิวจริง — ไม่ raise error เด็ดขาด';

revoke all on function app.enqueue_notification(integer, text, text, text, jsonb, text) from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 5) kind CHECK ของ notification_outbox += 'announcement' (คงทุก kind เดิม)
-- ----------------------------------------------------------------------------
alter table public.notification_outbox drop constraint if exists notification_outbox_kind_check;
alter table public.notification_outbox add constraint notification_outbox_kind_check check (kind in (
  'payment_confirmed', 'order_ready', 'pickup_reminder', 'pickup_postponed',
  'refund_decided', 'shipment_update', 'coupon_issued',
  'review_received', 'review_replied', 'announcement'
));

-- ----------------------------------------------------------------------------
-- 6) RPC ผู้ใช้ (D)
-- ----------------------------------------------------------------------------

-- list_my_inbox: ข้อความส่วนตัว + broadcast ที่ตรงกลุ่ม ใหม่สุดก่อน (cursor = id)
create or replace function public.list_my_inbox(
  p_limit integer default 30,
  p_before_id bigint default null,
  p_unread_only boolean default false
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid integer := app.current_user_id();
  v_limit integer := least(greatest(coalesce(p_limit, 30), 1), 100);
  v_rows jsonb;
  v_next bigint := null;
  v_unread integer;
begin
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'NOT_AUTHENTICATED', detail = 'กรุณาเข้าสู่ระบบ';
  end if;

  -- ดึง limit+1 แถวเพื่อรู้ว่ามีหน้าถัดไปหรือไม่
  select coalesce(jsonb_agg(t.item order by t.id desc), '[]'::jsonb)
    into v_rows
    from (
      select m.id,
             jsonb_build_object(
               'id', m.id,
               'kind', m.kind,
               'title', m.title,
               'body', m.body,
               'route', m.route,
               'source', m.source,
               'created_at', m.created_at,
               'is_read', exists (
                 select 1 from public.inbox_reads r
                  where r.message_id = m.id and r.user_id = v_uid
               )
             ) as item
        from public.inbox_messages m
       where (p_before_id is null or m.id < p_before_id)
         and m.deleted_at is null
         and (m.user_id = v_uid or m.user_id is null)
         and app.inbox_visible_to(v_uid, m)
         and (
           not coalesce(p_unread_only, false)
           or not exists (
             select 1 from public.inbox_reads r2
              where r2.message_id = m.id and r2.user_id = v_uid
           )
         )
       order by m.id desc
       limit v_limit + 1
    ) t;

  if jsonb_array_length(v_rows) > v_limit then
    v_next := ((v_rows -> (v_limit - 1)) ->> 'id')::bigint;
    v_rows := v_rows - v_limit;
  end if;

  v_unread := app.inbox_unread_count(v_uid);

  return jsonb_build_object(
    'items', v_rows,
    'unread_count', v_unread,
    'next_before_id', v_next
  );
end;
$$;
comment on function public.list_my_inbox(integer, bigint, boolean) is
  'กล่องข้อความของฉัน (ส่วนตัว + broadcast ที่ตรงกลุ่ม) ใหม่สุดก่อน มี cursor p_before_id และกรองยังไม่อ่านได้';

create or replace function public.get_inbox_unread_count()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid integer := app.current_user_id();
begin
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'NOT_AUTHENTICATED', detail = 'กรุณาเข้าสู่ระบบ';
  end if;

  return jsonb_build_object('unread_count', app.inbox_unread_count(v_uid));
end;
$$;
comment on function public.get_inbox_unread_count() is 'จำนวนข้อความที่ยังไม่อ่านของผู้เรียก';

-- mark_inbox_read: เฉพาะ id ที่ผู้เรียกเห็น (id อื่นถูกเพิกเฉย) คืนจำนวนที่ถูกทำเครื่องหมายใหม่
create or replace function public.mark_inbox_read(p_ids bigint[])
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid integer := app.current_user_id();
  v_ids bigint[];
  v_marked integer := 0;
begin
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'NOT_AUTHENTICATED', detail = 'กรุณาเข้าสู่ระบบ';
  end if;

  if cardinality(coalesce(p_ids, '{}'::bigint[])) > 200 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'ทำเครื่องหมายอ่านได้สูงสุด 200 รายการต่อครั้ง';
  end if;

  v_ids := array(
    select distinct x from unnest(coalesce(p_ids, '{}'::bigint[])) as x where x is not null
  );

  if cardinality(v_ids) = 0 then
    return jsonb_build_object('marked', 0);
  end if;

  insert into public.inbox_reads (message_id, user_id)
  select m.id, v_uid
    from public.inbox_messages m
   where m.id = any(v_ids)
     and m.deleted_at is null
     and (m.user_id = v_uid or m.user_id is null)
     and app.inbox_visible_to(v_uid, m)
  on conflict (message_id, user_id) do nothing;
  get diagnostics v_marked = row_count;

  return jsonb_build_object('marked', v_marked);
end;
$$;
comment on function public.mark_inbox_read(bigint[]) is 'ทำเครื่องหมายอ่านแล้ว (≤ 200 id; id ที่ผู้เรียกไม่เห็นถูกเพิกเฉย) คืนจำนวนที่ถูกทำเครื่องหมายใหม่';

create or replace function public.mark_all_inbox_read()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid integer := app.current_user_id();
  v_marked integer := 0;
begin
  if v_uid is null then
    raise exception using errcode = 'P0001', message = 'NOT_AUTHENTICATED', detail = 'กรุณาเข้าสู่ระบบ';
  end if;

  insert into public.inbox_reads (message_id, user_id)
  select m.id, v_uid
    from public.inbox_messages m
   where m.deleted_at is null
     and (m.user_id = v_uid or m.user_id is null)
     and app.inbox_visible_to(v_uid, m)
  on conflict (message_id, user_id) do nothing;
  get diagnostics v_marked = row_count;

  return jsonb_build_object('marked', v_marked);
end;
$$;
comment on function public.mark_all_inbox_read() is 'ทำเครื่องหมายอ่านทั้งหมดในกล่องของผู้เรียก คืนจำนวนที่ถูกทำเครื่องหมายใหม่';

-- ----------------------------------------------------------------------------
-- 7) RPC แอดมิน (D)
-- ----------------------------------------------------------------------------

-- admin_send_announcement: ส่วนตัวหลายคน (users) = 1 แถวต่อผู้ใช้ แชร์ batch_id; อื่น ๆ = 1 แถว broadcast
-- send_push: เข้าคิว push ให้ผู้รับทุกคนโดยไม่สร้างแถว inbox เพิ่ม
create or replace function public.admin_send_announcement(
  p_audience text,
  p_user_ids integer[] default null,
  p_title text default null,
  p_body text default null,
  p_route text default null,
  p_send_push boolean default true,
  p_expires_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin integer := app.current_user_id();
  v_title text := btrim(coalesce(p_title, ''));
  v_body text := btrim(coalesce(p_body, ''));
  v_route text := nullif(btrim(coalesce(p_route, '')), '');
  v_send_push boolean := coalesce(p_send_push, true);
  v_ids integer[];
  v_targets integer[];
  v_n integer;
  v_recent integer;
  v_batch uuid := gen_random_uuid();
  v_id bigint;
  v_push integer := 0;
  v_data jsonb;
begin
  if not app.is_admin() then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'ไม่มีสิทธิ์เข้าถึง';
  end if;

  if p_audience is null or p_audience not in ('all', 'buyers', 'sellers', 'staff', 'admins', 'users') then
    raise exception using errcode = 'P0001', message = 'AUDIENCE_INVALID', detail = 'กลุ่มผู้รับไม่ถูกต้อง';
  end if;

  if char_length(v_title) < 1 or char_length(v_title) > 100 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'หัวข้อต้องมี 1–100 ตัวอักษร';
  end if;

  if char_length(v_body) < 1 or char_length(v_body) > 1000 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'เนื้อหาต้องมี 1–1000 ตัวอักษร';
  end if;

  if v_route is not null and not app.inbox_route_ok(v_route) then
    raise exception using errcode = 'P0001', message = 'ROUTE_INVALID', detail = 'ลิงก์ในแอปไม่ถูกต้อง';
  end if;

  if p_expires_at is not null and p_expires_at <= now() then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'วันหมดอายุต้องเป็นเวลาในอนาคต';
  end if;

  -- ผู้รับ: ระบุรายคน (ต้องเป็นผู้ใช้ active) หรือกลุ่ม
  if p_audience = 'users' then
    if p_user_ids is null or cardinality(p_user_ids) = 0 then
      raise exception using errcode = 'P0001', message = 'RECIPIENTS_REQUIRED', detail = 'กรุณาเลือกผู้รับอย่างน้อย 1 คน';
    end if;

    v_ids := array(select distinct x from unnest(p_user_ids) as x where x is not null);
    if cardinality(v_ids) > 500 then
      raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'เลือกผู้รับได้สูงสุด 500 คนต่อครั้ง';
    end if;

    v_targets := array(
      select u.id from public.users u
       where u.id = any(v_ids) and u.status = 'active'
       order by u.id
    );
  else
    v_targets := array(
      select u.id from public.users u
       where app.inbox_audience_match(u.id, p_audience)
       order by u.id
    );
  end if;

  v_n := coalesce(cardinality(v_targets), 0);

  if p_audience = 'users' and v_n = 0 then
    raise exception using errcode = 'P0001', message = 'RECIPIENTS_REQUIRED', detail = 'กรุณาเลือกผู้รับอย่างน้อย 1 คน';
  end if;

  if v_send_push and v_n > 10000 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'ส่งแจ้งเตือนเด้งได้สูงสุด 10,000 ผู้รับต่อครั้ง';
  end if;

  -- จำกัดอัตรา: ไม่เกิน 20 การส่งต่อแอดมินต่อชั่วโมง (นับ batch ที่สร้างในชั่วโมงที่ผ่านมา รวมที่ลบแล้ว)
  perform pg_advisory_xact_lock(hashtext('inbox_announce:' || v_admin::text));
  select count(distinct coalesce(m.batch_id::text, m.id::text)) into v_recent
    from public.inbox_messages m
   where m.source = 'admin'
     and m.created_by = v_admin
     and m.created_at > now() - interval '1 hour';
  if v_recent >= 20 then
    raise exception using errcode = 'P0001', message = 'RATE_LIMITED', detail = 'ส่งประกาศได้สูงสุด 20 ครั้งต่อชั่วโมง กรุณารอสักครู่';
  end if;

  if p_audience = 'users' then
    insert into public.inbox_messages (
      user_id, audience, kind, title, body, route, source, created_by,
      expires_at, batch_id, recipients_estimate
    )
    select t.uid, 'user', 'announcement', v_title, v_body, v_route, 'admin', v_admin,
           p_expires_at, v_batch, v_n
      from unnest(v_targets) as t(uid);
  else
    insert into public.inbox_messages (
      user_id, audience, kind, title, body, route, source, created_by,
      expires_at, batch_id, recipients_estimate
    )
    values (
      null, p_audience, 'announcement', v_title, v_body, v_route, 'admin', v_admin,
      p_expires_at, v_batch, v_n
    );
  end if;

  select min(m.id) into v_id from public.inbox_messages m where m.batch_id = v_batch;

  -- push: เข้าคิว outbox เท่านั้น (ไม่สร้างแถว inbox ซ้ำ)
  if v_send_push and v_n > 0 then
    v_data := jsonb_build_object('batch_id', v_batch::text);
    if v_route is not null then
      v_data := v_data || jsonb_build_object('route', v_route);
    end if;

    insert into public.notification_outbox (user_id, kind, title, body, data, dedupe_key)
    select t.uid, 'announcement', v_title, v_body, v_data,
           'announcement:' || v_batch::text || ':' || t.uid::text
      from unnest(v_targets) as t(uid)
    on conflict (dedupe_key) where dedupe_key is not null do nothing;
    get diagnostics v_push = row_count;
  end if;

  perform app.write_audit(v_admin, 'admin', 'notification.announcement_sent', 'inbox_batch', v_batch::text,
    jsonb_build_object(
      'audience', p_audience,
      'recipients_estimate', v_n,
      'send_push', v_send_push,
      'push_enqueued', v_push,
      'route', v_route
    ), null);

  return jsonb_build_object(
    'id', v_id,
    'batch_id', v_batch,
    'recipients_estimate', v_n,
    'push_enqueued', v_push
  );
end;
$$;
comment on function public.admin_send_announcement(text, integer[], text, text, text, boolean, timestamptz) is
  'แอดมินส่งประกาศ: audience (all/buyers/sellers/staff/admins/users) + หัวข้อ/เนื้อหา/ลิงก์ (whitelist) + push ทางเลือก + วันหมดอายุ; จำกัด 20 ครั้งต่อชั่วโมง';

-- admin_list_announcements: ประวัติการส่ง (จัดกลุ่มตาม batch) ใหม่สุดก่อน รวมที่ลบแล้ว
create or replace function public.admin_list_announcements(
  p_limit integer default 50,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_items jsonb;
begin
  if not app.is_admin() then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'ไม่มีสิทธิ์เข้าถึง';
  end if;

  with rows_ as (
    select m.*, coalesce(m.batch_id::text, 'id:' || m.id::text) as gk
      from public.inbox_messages m
     where m.source = 'admin'
  ),
  grp as (
    select distinct on (r.gk) r.*
      from rows_ r
     order by r.gk, r.id
  ),
  stats as (
    select r.gk,
           count(*)::integer as row_count,
           count(rd.message_id)::integer as read_count
      from rows_ r
      left join public.inbox_reads rd on rd.message_id = r.id
     group by r.gk
  ),
  page as (
    select g.*, s.row_count, s.read_count
      from grp g
      join stats s on s.gk = g.gk
     order by g.created_at desc, g.id desc
     limit v_limit offset v_offset
  )
  select coalesce(
           jsonb_agg(
             jsonb_build_object(
               'id', p.id,
               'batch_id', p.batch_id,
               'audience', case when p.user_id is not null then 'users' else p.audience end,
               'title', p.title,
               'body', p.body,
               'route', p.route,
               'created_at', p.created_at,
               'created_by_name', (
                 select coalesce(nullif(btrim(concat_ws(' ', u.first_name, u.last_name)), ''), u.username)
                   from public.users u
                  where u.id = p.created_by
               ),
               'expires_at', p.expires_at,
               'deleted_at', p.deleted_at,
               'recipients_estimate', case when p.user_id is not null then p.row_count else p.recipients_estimate end,
               'read_count', p.read_count
             )
             order by p.created_at desc, p.id desc
           ),
           '[]'::jsonb
         )
    into v_items
    from page p;

  return jsonb_build_object('items', v_items);
end;
$$;
comment on function public.admin_list_announcements(integer, integer) is
  'แอดมิน: ประวัติประกาศ (จัดกลุ่มตาม batch) พร้อมจำนวนผู้รับและจำนวนที่อ่านแล้ว รวมรายการที่ลบแล้ว (deleted_at)';

-- admin_delete_announcement: ลบแบบ soft ทั้ง batch ที่ p_id อยู่ (ผู้ใช้จะไม่เห็นอีก)
create or replace function public.admin_delete_announcement(p_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin integer := app.current_user_id();
  v_batch uuid;
  v_rows integer := 0;
begin
  if not app.is_admin() then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'ไม่มีสิทธิ์เข้าถึง';
  end if;

  if p_id is null then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'ไม่ระบุประกาศ';
  end if;

  select m.batch_id into v_batch
    from public.inbox_messages m
   where m.id = p_id
     and m.source = 'admin';

  if not found then
    raise exception using errcode = 'P0001', message = 'NOT_FOUND', detail = 'ไม่พบประกาศ';
  end if;

  update public.inbox_messages m
     set deleted_at = now()
   where m.source = 'admin'
     and m.deleted_at is null
     and (m.id = p_id or (v_batch is not null and m.batch_id = v_batch));
  get diagnostics v_rows = row_count;

  perform app.write_audit(v_admin, 'admin', 'notification.announcement_deleted', 'inbox_batch',
    coalesce(v_batch::text, p_id::text), jsonb_build_object('rows', v_rows), null);

  return jsonb_build_object('deleted', v_rows > 0, 'rows', v_rows);
end;
$$;
comment on function public.admin_delete_announcement(bigint) is
  'แอดมินลบประกาศ (soft delete ทั้ง batch) ผู้ใช้จะไม่เห็นอีก คืน deleted (boolean) และ rows';

-- admin_search_users_for_announcement: ค้นหาผู้รับ (ไม่คืนโทรศัพท์/อีเมล)
create or replace function public.admin_search_users_for_announcement(
  p_query text,
  p_limit integer default 20
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_q text := btrim(coalesce(p_query, ''));
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 50);
  v_pattern text;
  v_result jsonb;
begin
  if not app.is_admin() then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'ไม่มีสิทธิ์เข้าถึง';
  end if;

  if char_length(v_q) < 2 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'คำค้นต้องมีอย่างน้อย 2 ตัวอักษร';
  end if;

  if char_length(v_q) > 100 then
    raise exception using errcode = 'P0001', message = 'VALIDATION_ERROR', detail = 'คำค้นต้องไม่เกิน 100 ตัวอักษร';
  end if;

  v_pattern := '%' || replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%';

  select coalesce(
           jsonb_agg(
             jsonb_build_object(
               'id', x.id,
               'display_name', x.display_name,
               'username', x.username,
               'level', x.level
             )
             order by x.display_name, x.id
           ),
           '[]'::jsonb
         )
    into v_result
    from (
      select u.id,
             coalesce(nullif(btrim(concat_ws(' ', u.first_name, u.last_name)), ''), u.username) as display_name,
             u.username,
             u.level::text as level
        from public.users u
       where u.status = 'active'
         and (
              u.username ilike v_pattern
           or concat_ws(' ', u.first_name, u.last_name) ilike v_pattern
         )
       order by u.id
       limit v_limit
    ) x;

  return v_result;
end;
$$;
comment on function public.admin_search_users_for_announcement(text, integer) is
  'แอดมิน: ค้นหาผู้ใช้ active ตามชื่อ/username สำหรับเลือกผู้รับประกาศ (ไม่คืนโทรศัพท์/อีเมล)';

-- ----------------------------------------------------------------------------
-- 8) grants ของ RPC ใหม่
-- ----------------------------------------------------------------------------
revoke all on function public.list_my_inbox(integer, bigint, boolean) from public, anon;
grant execute on function public.list_my_inbox(integer, bigint, boolean) to authenticated;

revoke all on function public.get_inbox_unread_count() from public, anon;
grant execute on function public.get_inbox_unread_count() to authenticated;

revoke all on function public.mark_inbox_read(bigint[]) from public, anon;
grant execute on function public.mark_inbox_read(bigint[]) to authenticated;

revoke all on function public.mark_all_inbox_read() from public, anon;
grant execute on function public.mark_all_inbox_read() to authenticated;

revoke all on function public.admin_send_announcement(text, integer[], text, text, text, boolean, timestamptz) from public, anon;
grant execute on function public.admin_send_announcement(text, integer[], text, text, text, boolean, timestamptz) to authenticated;

revoke all on function public.admin_list_announcements(integer, integer) from public, anon;
grant execute on function public.admin_list_announcements(integer, integer) to authenticated;

revoke all on function public.admin_delete_announcement(bigint) from public, anon;
grant execute on function public.admin_delete_announcement(bigint) to authenticated;

revoke all on function public.admin_search_users_for_announcement(text, integer) from public, anon;
grant execute on function public.admin_search_users_for_announcement(text, integer) to authenticated;

commit;
