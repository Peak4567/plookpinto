-- ============================================================================
-- Migration: ai_chat (ai_settings, ai_chat_sessions, ai_chat_messages, ai_usage_daily)
-- วันที่: 2026-10-10
-- Phase: E (ปลอดภัยระหว่างแอปเก่ายังใช้งานอยู่; ai_chat_enabled default false)
-- Owner: BE-4 (ดู supabase/DESIGN-V2.md ส่วน G.1 #8, C.8, D, E.8)
--
-- วัตถุประสงค์
-- ------------
-- สร้างตารางรองรับผู้ช่วย AI แชท (Anthropic) และฟังก์ชัน service-only
-- (svc_ai_*) ที่ Edge Function ai-chat ใช้เป็น "tools" อ่านข้อมูลสินค้า/ร้านค้า
-- ที่อนุมัติแล้วเท่านั้น (อ่านอย่างเดียว ไม่เปิดเผยข้อมูลผู้ใช้คนอื่น)
--
-- ai_settings.model_id เริ่มต้นเป็น 'claude-haiku-5-5' (ประหยัดสุด) และอนุญาต
-- ให้เปลี่ยนเป็น 'claude-sonnet-5-5' เท่านั้น (ใช้เมื่อจำเป็น) ตามนโยบาย
-- ผลิตภัณฑ์ 2026-10-10 (ไม่มี claude-opus-5-5 อีกต่อไป) — ai-chat ปฏิเสธทำงาน
-- (AI_NOT_CONFIGURED) ถ้า model_id ไม่อยู่ใน allow-list นี้; และฟีเจอร์แชตปิดอยู่
-- โดยปริยายเสมอผ่าน system_settings.ai_chat_enabled = false
--
-- Migration นี้ idempotent: รันซ้ำได้โดยไม่ error
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1) ai_settings (แถวเดียว id = 1)
-- ----------------------------------------------------------------------------
create table if not exists public.ai_settings (
  id integer primary key default 1 check (id = 1),
  model_id text not null default 'claude-haiku-5-5',
  max_tokens integer not null default 1024 check (max_tokens between 128 and 4096),
  max_tool_rounds integer not null default 4 check (max_tool_rounds between 1 and 8),
  daily_message_limit integer not null default 30 check (daily_message_limit > 0),
  per_minute_limit integer not null default 5 check (per_minute_limit > 0),
  history_messages integer not null default 12 check (history_messages between 0 and 50),
  extra_system_prompt text not null default '',
  updated_at timestamptz not null default now(),
  updated_by integer null references public.users(id) on delete set null
);

comment on table public.ai_settings is 'ค่าตั้งค่าผู้ช่วย AI แชท (แถวเดียว id=1) แก้ไขได้โดยแอดมินเท่านั้น';
comment on column public.ai_settings.model_id is 'Anthropic model id ที่อนุญาต: claude-haiku-5-5 (ค่าเริ่มต้น ประหยัดสุด) หรือ claude-sonnet-5-5 (ใช้เมื่อจำเป็น); ไม่มี claude-opus-5-5 อีกต่อไปตามนโยบายผลิตภัณฑ์';

-- idempotent fixups for tables created by an older version of this
-- migration (before the model allow-list policy below existed): drop the
-- old placeholder default/value, add the CHECK, and change the default.
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'ai_settings' and column_name = 'model_id') then
    update public.ai_settings set model_id = 'claude-haiku-5-5' where model_id not in ('claude-haiku-5-5', 'claude-sonnet-5-5');
    alter table public.ai_settings alter column model_id set default 'claude-haiku-5-5';
  end if;
end;
$$;

alter table public.ai_settings drop constraint if exists ai_settings_model_id_chk;
alter table public.ai_settings add constraint ai_settings_model_id_chk
  check (model_id in ('claude-haiku-5-5', 'claude-sonnet-5-5'));
comment on column public.ai_settings.daily_message_limit is 'จำนวนข้อความสูงสุดต่อผู้ใช้ต่อวัน (ป้องกันต้นทุนบาน)';
comment on column public.ai_settings.per_minute_limit is 'จำนวนข้อความสูงสุดต่อผู้ใช้ต่อนาที';
comment on column public.ai_settings.history_messages is 'จำนวนข้อความเก่าในห้องแชทที่ส่งกลับไปให้โมเดลเป็นบริบท';
comment on column public.ai_settings.extra_system_prompt is 'ข้อความเสริมต่อท้าย system prompt หลัก (ภาษาไทย) ตั้งค่าได้โดยแอดมิน';

insert into public.ai_settings (id) values (1) on conflict (id) do nothing;

-- ----------------------------------------------------------------------------
-- 2) ai_chat_sessions / ai_chat_messages / ai_usage_daily
-- ----------------------------------------------------------------------------
create table if not exists public.ai_chat_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id integer not null references public.users(id) on delete cascade,
  title text null,
  created_at timestamptz not null default now(),
  last_message_at timestamptz null
);

comment on table public.ai_chat_sessions is 'ห้องแชทผู้ช่วย AI ของผู้ใช้ (เอกชน อ่านได้เฉพาะเจ้าของ)';
comment on column public.ai_chat_sessions.title is 'ชื่อห้องแชท (ค่าเริ่มต้น = ข้อความแรก 40 ตัวอักษร)';

create index if not exists ai_chat_sessions_user_idx
  on public.ai_chat_sessions (user_id, last_message_at desc);

create table if not exists public.ai_chat_messages (
  id bigint generated always as identity primary key,
  session_id uuid not null references public.ai_chat_sessions(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  product_ids integer[] not null default '{}',
  input_tokens integer null,
  output_tokens integer null,
  created_at timestamptz not null default now()
);

comment on table public.ai_chat_messages is 'ข้อความในห้องแชทผู้ช่วย AI (เก็บข้อความที่แสดงผลจริงเท่านั้น ไม่เก็บ tool traffic ดิบ)';
comment on column public.ai_chat_messages.product_ids is 'รหัสสินค้าที่ถูกอ้างถึงในคำตอบนี้ (มาจากผลลัพธ์ของ tools)';

create index if not exists ai_chat_messages_session_idx
  on public.ai_chat_messages (session_id, id);

create table if not exists public.ai_usage_daily (
  user_id integer not null references public.users(id) on delete cascade,
  day date not null,
  messages integer not null default 0,
  input_tokens bigint not null default 0,
  output_tokens bigint not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, day)
);

comment on table public.ai_usage_daily is 'สรุปการใช้งานผู้ช่วย AI แชทต่อผู้ใช้ต่อวัน ใช้จำกัดโควต้ารายวัน';

-- ----------------------------------------------------------------------------
-- 3) RLS: ai_settings (แอดมินเท่านั้น)
-- ----------------------------------------------------------------------------
alter table public.ai_settings enable row level security;

revoke all on public.ai_settings from anon, authenticated;
grant select, update on public.ai_settings to authenticated;

drop policy if exists ai_settings_select_admin on public.ai_settings;
create policy ai_settings_select_admin on public.ai_settings
  for select to authenticated
  using ((select app.is_admin()));

drop policy if exists ai_settings_update_admin on public.ai_settings;
create policy ai_settings_update_admin on public.ai_settings
  for update to authenticated
  using ((select app.is_admin()))
  with check ((select app.is_admin()));

drop trigger if exists ai_settings_touch_updated_at on public.ai_settings;
create trigger ai_settings_touch_updated_at
  before update on public.ai_settings
  for each row execute function app.touch_updated_at();

-- ----------------------------------------------------------------------------
-- 4) RLS: ai_chat_sessions / ai_chat_messages / ai_usage_daily
--    (เขียนทำผ่าน Edge Function ai-chat ด้วย service role เท่านั้น;
--     ผู้ใช้อ่านได้เฉพาะของตัวเอง และลบห้องแชทของตัวเองได้)
-- ----------------------------------------------------------------------------
alter table public.ai_chat_sessions enable row level security;

revoke all on public.ai_chat_sessions from anon, authenticated;
grant select, delete on public.ai_chat_sessions to authenticated;

drop policy if exists ai_chat_sessions_select_own on public.ai_chat_sessions;
create policy ai_chat_sessions_select_own on public.ai_chat_sessions
  for select to authenticated
  using (user_id = (select app.current_user_id()));

drop policy if exists ai_chat_sessions_delete_own on public.ai_chat_sessions;
create policy ai_chat_sessions_delete_own on public.ai_chat_sessions
  for delete to authenticated
  using (user_id = (select app.current_user_id()));

alter table public.ai_chat_messages enable row level security;

revoke all on public.ai_chat_messages from anon, authenticated;
grant select on public.ai_chat_messages to authenticated;

drop policy if exists ai_chat_messages_select_own on public.ai_chat_messages;
create policy ai_chat_messages_select_own on public.ai_chat_messages
  for select to authenticated
  using (exists (
    select 1 from public.ai_chat_sessions s
    where s.id = ai_chat_messages.session_id
      and s.user_id = (select app.current_user_id())
  ));

alter table public.ai_usage_daily enable row level security;

revoke all on public.ai_usage_daily from anon, authenticated;
grant select on public.ai_usage_daily to authenticated;

drop policy if exists ai_usage_daily_select_own on public.ai_usage_daily;
create policy ai_usage_daily_select_own on public.ai_usage_daily
  for select to authenticated
  using (user_id = (select app.current_user_id()));

drop policy if exists ai_usage_daily_select_admin on public.ai_usage_daily;
create policy ai_usage_daily_select_admin on public.ai_usage_daily
  for select to authenticated
  using ((select app.is_admin()));

-- ----------------------------------------------------------------------------
-- 5) get_ai_settings() — ใช้โดยหน้าแอดมิน (ตรวจ admin เองในฟังก์ชันเพื่อคืน error ที่อ่านง่าย)
-- ----------------------------------------------------------------------------
create or replace function public.get_ai_settings()
returns public.ai_settings
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_row public.ai_settings;
begin
  if not (select app.is_admin()) then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN', detail = 'ต้องเป็นผู้ดูแลระบบ';
  end if;
  select * into v_row from public.ai_settings where id = 1;
  return v_row;
end;
$fn$;

revoke all on function public.get_ai_settings() from public, anon;
grant execute on function public.get_ai_settings() to authenticated;

-- ----------------------------------------------------------------------------
-- 6) svc_ai_* — เครื่องมือ (tools) อ่านข้อมูลอย่างเดียว ให้ Edge Function ai-chat ใช้
--    เฉพาะสินค้าของร้านค้าที่ได้รับการอนุมัติ (status='อนุมัติ' และ shops.status='approved')
--    จำกัดจำนวนแถวที่คืน ≤ 10 และฟิลด์ที่คืนเป็น whitelist ตาม DESIGN-V2.md E.8
-- ----------------------------------------------------------------------------
create or replace function public.svc_ai_search_products(
  p_query text,
  p_min_price numeric default null,
  p_max_price numeric default null,
  p_in_stock_only boolean default false,
  p_limit integer default 10
) returns table (
  product_id integer,
  name text,
  price numeric,
  sale_price numeric,
  stock integer,
  shop_id integer,
  shop_name text,
  sold integer
)
language sql
security definer
set search_path = ''
stable
as $fn$
  select p.id, p.name, p.price, p.sale_price, p.stock, p.shop_id, s.shop_name, p.sold
  from public.products p
  join public.shops s on s.id = p.shop_id
  where p.status = 'อนุมัติ'
    and s.status = 'approved'
    and (
      p_query is null or p_query = '' or
      p.name ilike '%' || p_query || '%' or
      coalesce(p.description, '') ilike '%' || p_query || '%' or
      -- BUGFIX (found by PGlite harness, supabase/tests/pglite): this
      -- function has `set search_path = ''`, so the unqualified pg_trgm
      -- function `similarity()` was unresolvable at runtime ("function
      -- similarity(...) does not exist"). Schema-qualified to public,
      -- matching the unqualified `create extension if not exists pg_trgm;`
      -- in 20261010000400_catalog_stock.sql (which installs into public on
      -- a standard search_path). VERIFY on the real project: if pg_trgm is
      -- already installed in a different schema there, requalify to match.
      public.similarity(p.name, p_query) > 0.2
    )
    and (p_min_price is null or coalesce(p.sale_price, p.price) >= p_min_price)
    and (p_max_price is null or coalesce(p.sale_price, p.price) <= p_max_price)
    and (not coalesce(p_in_stock_only, false) or p.stock > 0)
  order by
    case when p_query is null or p_query = '' then 0 else public.similarity(p.name, p_query) end desc,
    p.sold desc,
    p.id desc
  limit greatest(1, least(coalesce(p_limit, 10), 10));
$fn$;

create or replace function public.svc_ai_get_product(p_product_id integer)
returns table (
  product_id integer,
  name text,
  description text,
  price numeric,
  sale_price numeric,
  stock integer,
  sold integer,
  shop_id integer,
  shop_name text,
  created_at timestamptz
)
language sql
security definer
set search_path = ''
stable
as $fn$
  select p.id, p.name, p.description, p.price, p.sale_price, p.stock, p.sold, p.shop_id, s.shop_name, p.created_at
  from public.products p
  join public.shops s on s.id = p.shop_id
  where p.id = p_product_id
    and p.status = 'อนุมัติ'
    and s.status = 'approved';
$fn$;

create or replace function public.svc_ai_get_shop(
  p_shop_id integer default null,
  p_shop_name text default null
) returns table (
  shop_id integer,
  shop_name text,
  category text,
  description text,
  product_count bigint,
  followers bigint
)
language sql
security definer
set search_path = ''
stable
as $fn$
  select
    s.id,
    s.shop_name,
    s.category,
    s.description,
    (select count(*) from public.products p where p.shop_id = s.id and p.status = 'อนุมัติ'),
    (select count(*) from public.shop_followers f where f.shop_id = s.id)
  from public.shops s
  where s.status = 'approved'
    and (
      (p_shop_id is not null and s.id = p_shop_id)
      or (p_shop_name is not null and s.shop_name ilike '%' || p_shop_name || '%')
    )
  limit 1;
$fn$;

create or replace function public.svc_ai_list_shop_products(
  p_shop_id integer,
  p_limit integer default 10
) returns table (
  product_id integer,
  name text,
  price numeric,
  sale_price numeric,
  stock integer,
  shop_id integer,
  shop_name text,
  sold integer
)
language sql
security definer
set search_path = ''
stable
as $fn$
  select p.id, p.name, p.price, p.sale_price, p.stock, p.shop_id, s.shop_name, p.sold
  from public.products p
  join public.shops s on s.id = p.shop_id
  where p.shop_id = p_shop_id
    and p.status = 'อนุมัติ'
    and s.status = 'approved'
  order by p.sold desc, p.id desc
  limit greatest(1, least(coalesce(p_limit, 10), 10));
$fn$;

create or replace function public.svc_ai_usage_increment(
  p_user_id integer,
  p_input_tokens integer default 0,
  p_output_tokens integer default 0
) returns public.ai_usage_daily
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_row public.ai_usage_daily;
begin
  insert into public.ai_usage_daily (user_id, day, messages, input_tokens, output_tokens, updated_at)
  values (p_user_id, (now() at time zone 'Asia/Bangkok')::date, 1, coalesce(p_input_tokens, 0), coalesce(p_output_tokens, 0), now())
  on conflict (user_id, day) do update
    set messages = public.ai_usage_daily.messages + 1,
        input_tokens = public.ai_usage_daily.input_tokens + coalesce(p_input_tokens, 0),
        output_tokens = public.ai_usage_daily.output_tokens + coalesce(p_output_tokens, 0),
        updated_at = now()
  returning * into v_row;
  return v_row;
end;
$fn$;

revoke all on function public.svc_ai_search_products(text, numeric, numeric, boolean, integer) from public, anon, authenticated;
grant execute on function public.svc_ai_search_products(text, numeric, numeric, boolean, integer) to service_role;

revoke all on function public.svc_ai_get_product(integer) from public, anon, authenticated;
grant execute on function public.svc_ai_get_product(integer) to service_role;

revoke all on function public.svc_ai_get_shop(integer, text) from public, anon, authenticated;
grant execute on function public.svc_ai_get_shop(integer, text) to service_role;

revoke all on function public.svc_ai_list_shop_products(integer, integer) from public, anon, authenticated;
grant execute on function public.svc_ai_list_shop_products(integer, integer) to service_role;

revoke all on function public.svc_ai_usage_increment(integer, integer, integer) from public, anon, authenticated;
grant execute on function public.svc_ai_usage_increment(integer, integer, integer) to service_role;

commit;
