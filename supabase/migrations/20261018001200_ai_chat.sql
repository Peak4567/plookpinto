-- ============================================================================
-- Migration: 20261018001200_ai_chat.sql (BE-12 · ผู้ช่วย AI แชท)
-- ที่มา: V3 20261010000800_ai_chat.sql (ปรับตามแผน docs/PORT-V3-PLAN.md §3.9, §8 ข้อ 8)
--
-- เนื้อหา:
--   1) ai_settings (แถวเดียว id=1): model_id (free text, OpenRouter id), max_tokens, temperature,
--      โควตารายวัน/รายนาที, จำนวนประวัติ, ข้อความเสริม system prompt, api_key_hint (มาสก์แล้วเท่านั้น)
--   2) ai_chat_sessions / ai_chat_messages / ai_usage_daily — ประวัติแชทรายผู้ใช้ + โควตา
--   3) คีย์ OpenRouter เก็บใน Supabase Vault (ชื่อ 'plk.ai_openrouter_api_key') — อ่านได้เฉพาะ
--      svc_ai_get_runtime_config() (service_role); ไม่มี RPC ใดคืนค่าคีย์ให้ client
--   4) RPC แอดมิน: get_ai_settings, admin_update_ai_settings, admin_set_ai_api_key, admin_clear_ai_api_key
--   5) RPC ผู้ใช้: list_my_ai_sessions, get_ai_session_messages, delete_my_ai_session
--   6) svc_ai_* (service_role เท่านั้น) ให้ Edge Function ai-chat:
--      runtime config, โควตา (reserve แบบ atomic), ประวัติ, บันทึกการโต้ตอบ, บริบทสินค้า (tool-free)
--   ผู้ช่วยไม่ใช้ tool calling: Edge ฉีดบริบทสินค้าที่อนุมัติแล้วจาก svc_ai_product_context เข้า system prompt
--   ใช้ system_settings.ai_chat_enabled (สร้างใน 20261018000100) เป็นสวิตช์หลัก
--
-- กติกา: RPC ที่ client เรียกได้ไม่มี parameter ตัวตน (ใช้ app.require_*), error แบบ D5
--        (MESSAGE=ไทย, DETAIL=CODE), ตารางเปิด RLS และไม่มี grant ให้ client, ลงทะเบียนท้ายไฟล์
-- ทำซ้ำได้ (idempotent)
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1) ai_settings (แถวเดียว)
-- ----------------------------------------------------------------------------

create table if not exists public.ai_settings (
  id integer primary key default 1 check (id = 1),
  model_id text not null default '',
  max_tokens integer not null default 1024,
  temperature numeric(3,2) not null default 0.40,
  daily_message_limit integer not null default 30,
  per_minute_limit integer not null default 5,
  history_messages integer not null default 12,
  extra_system_prompt text not null default '',
  api_key_hint text null,
  updated_at timestamptz not null default now(),
  updated_by integer null references public.users(id) on delete set null,
  constraint ai_settings_model_id_chk check (char_length(model_id) <= 120
    and (model_id = '' or model_id ~ '^[A-Za-z0-9][A-Za-z0-9._-]*/[A-Za-z0-9][A-Za-z0-9._:-]*$')),
  constraint ai_settings_max_tokens_chk check (max_tokens between 128 and 4096),
  constraint ai_settings_temperature_chk check (temperature between 0 and 2),
  constraint ai_settings_daily_limit_chk check (daily_message_limit between 1 and 1000),
  constraint ai_settings_per_minute_chk check (per_minute_limit between 1 and 60),
  constraint ai_settings_history_chk check (history_messages between 0 and 50),
  constraint ai_settings_extra_prompt_chk check (char_length(extra_system_prompt) <= 2000),
  constraint ai_settings_key_hint_chk check (api_key_hint is null or char_length(api_key_hint) <= 40)
);

comment on table public.ai_settings is 'ค่าตั้งค่าผู้ช่วย AI แชท (แถวเดียว id=1) — แอดมินแก้ไขผ่าน RPC เท่านั้น; คีย์จริงอยู่ใน Vault';
comment on column public.ai_settings.model_id is 'OpenRouter model id เช่น anthropic/claude-haiku-5-5 (ว่าง = ยังไม่ตั้งค่า → AI_DISABLED)';
comment on column public.ai_settings.api_key_hint is 'คีย์ OpenRouter แบบมาสก์ (เช่น sk-or-…abcd) สำหรับแสดงผลเท่านั้น; null = ยังไม่ได้ตั้งคีย์';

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

comment on table public.ai_chat_sessions is 'ห้องแชทผู้ช่วย AI ของผู้ใช้ (เข้าถึงผ่าน RPC ของเจ้าของเท่านั้น)';

create index if not exists ai_chat_sessions_user_idx
  on public.ai_chat_sessions (user_id, last_message_at desc);

create table if not exists public.ai_chat_messages (
  id bigint generated always as identity primary key,
  session_id uuid not null references public.ai_chat_sessions(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null check (char_length(content) between 1 and 10000),
  input_tokens integer null,
  output_tokens integer null,
  created_at timestamptz not null default now()
);

comment on table public.ai_chat_messages is 'ข้อความในห้องแชท (เก็บเฉพาะข้อความที่แสดงผลจริง)';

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

comment on table public.ai_usage_daily is 'สรุปการใช้ผู้ช่วย AI ต่อผู้ใช้ต่อวัน (วันตาม Asia/Bangkok) ใช้จำกัดโควตา';

-- ----------------------------------------------------------------------------
-- 3) RLS: deny-by-default (ไม่มี policy, ไม่มี grant ให้ client; เข้าถึงผ่าน RPC / service_role)
-- ----------------------------------------------------------------------------

alter table public.ai_settings enable row level security;
alter table public.ai_chat_sessions enable row level security;
alter table public.ai_chat_messages enable row level security;
alter table public.ai_usage_daily enable row level security;

revoke all on table public.ai_settings from public, anon, authenticated;
revoke all on table public.ai_chat_sessions from public, anon, authenticated;
revoke all on table public.ai_chat_messages from public, anon, authenticated;
revoke all on table public.ai_usage_daily from public, anon, authenticated;

drop trigger if exists ai_settings_touch_updated_at on public.ai_settings;
create trigger ai_settings_touch_updated_at
  before update on public.ai_settings
  for each row execute function app.touch_updated_at();

-- ----------------------------------------------------------------------------
-- 4) svc_ai_get_runtime_config() — service_role เท่านั้น; คืนค่าคีย์ (อ่านจาก Vault) ให้ Edge ใช้เรียก OpenRouter
-- ----------------------------------------------------------------------------

create or replace function public.svc_ai_get_runtime_config()
returns jsonb
language plpgsql
security definer
set search_path = ''
stable
as $fn$
declare
  v_s public.ai_settings%rowtype;
  v_enabled boolean;
  v_key text;
begin
  select * into v_s from public.ai_settings where id = 1;
  select ss.ai_chat_enabled into v_enabled from public.system_settings ss where ss.id = 1;

  select ds.decrypted_secret into v_key
    from vault.decrypted_secrets ds
   where ds.name = 'plk.ai_openrouter_api_key';

  return jsonb_build_object(
    'enabled', coalesce(v_enabled, false),
    'model_id', nullif(v_s.model_id, ''),
    'max_tokens', v_s.max_tokens,
    'temperature', v_s.temperature,
    'daily_message_limit', v_s.daily_message_limit,
    'per_minute_limit', v_s.per_minute_limit,
    'history_messages', v_s.history_messages,
    'extra_system_prompt', v_s.extra_system_prompt,
    'api_key', v_key
  );
end;
$fn$;

comment on function public.svc_ai_get_runtime_config() is 'ค่าตั้งค่าขณะทำงานของผู้ช่วย AI รวมคีย์ OpenRouter (service_role เท่านั้น — ห้ามส่งต่อให้ client)';

-- ----------------------------------------------------------------------------
-- 5) โควตา: reserve แบบ atomic (นับก่อนเรียกโมเดล) และบวกโทเคนหลังได้คำตอบ
-- ----------------------------------------------------------------------------

create or replace function public.svc_ai_usage_reserve(
  p_user_id integer,
  p_daily_limit integer
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_day date := app.bkk_today();
  v_count integer;
  v_reset timestamptz := ((app.bkk_today() + 1)::timestamp at time zone 'Asia/Bangkok');
begin
  if p_user_id is null or p_daily_limit is null or p_daily_limit < 1 then
    return jsonb_build_object('allowed', false, 'messages', 0, 'reset_at', v_reset);
  end if;

  insert into public.ai_usage_daily as d (user_id, day, messages)
  values (p_user_id, v_day, 1)
  on conflict (user_id, day) do update
    set messages = d.messages + 1,
        updated_at = now()
    where d.messages < p_daily_limit
  returning d.messages into v_count;

  if v_count is null then
    select d.messages into v_count from public.ai_usage_daily d
     where d.user_id = p_user_id and d.day = v_day;
    return jsonb_build_object('allowed', false, 'messages', coalesce(v_count, 0), 'reset_at', v_reset);
  end if;

  return jsonb_build_object('allowed', true, 'messages', v_count, 'reset_at', v_reset);
end;
$fn$;

create or replace function public.svc_ai_usage_add_tokens(
  p_user_id integer,
  p_input_tokens integer,
  p_output_tokens integer
) returns void
language sql
security definer
set search_path = ''
as $fn$
  update public.ai_usage_daily
     set input_tokens = input_tokens + greatest(coalesce(p_input_tokens, 0), 0),
         output_tokens = output_tokens + greatest(coalesce(p_output_tokens, 0), 0),
         updated_at = now()
   where user_id = p_user_id
     and day = app.bkk_today();
$fn$;

-- คืนโควตา 1 หน่วยเมื่อการเรียกโมเดลล้มเหลว (ไม่นับข้อความที่ไม่ได้คำตอบ) — ไม่ให้ต่ำกว่า 0
create or replace function public.svc_ai_usage_release(
  p_user_id integer
) returns void
language sql
security definer
set search_path = ''
as $fn$
  update public.ai_usage_daily
     set messages = greatest(messages - 1, 0),
         updated_at = now()
   where user_id = p_user_id
     and day = app.bkk_today()
     and messages > 0;
$fn$;

-- ----------------------------------------------------------------------------
-- 6) ประวัติแชท (service_role) — ตรวจความเป็นเจ้าของห้องแชททุกครั้ง
-- ----------------------------------------------------------------------------

create or replace function public.svc_ai_session_history(
  p_user_id integer,
  p_session_id uuid,
  p_limit integer default 12
) returns jsonb
language plpgsql
security definer
set search_path = ''
stable
as $fn$
declare
  v_out jsonb;
begin
  if p_session_id is null then
    return '[]'::jsonb;
  end if;

  if not exists (
    select 1 from public.ai_chat_sessions s
     where s.id = p_session_id and s.user_id = p_user_id
  ) then
    raise exception using errcode = 'P0001', message = 'ไม่พบห้องแชทนี้', detail = 'NOT_FOUND';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('role', m.role, 'content', m.content) order by m.id), '[]'::jsonb)
    into v_out
    from (
      select x.id, x.role, x.content
        from public.ai_chat_messages x
       where x.session_id = p_session_id
       order by x.id desc
       limit greatest(coalesce(p_limit, 0), 0)
    ) m;

  return v_out;
end;
$fn$;

-- ----------------------------------------------------------------------------
-- 7) บันทึกการโต้ตอบ 1 รอบ (ข้อความผู้ใช้ + คำตอบ) ในทรานแซกชันเดียว (service_role)
--    p_session_id = null → สร้างห้องใหม่ (title = ข้อความแรก 40 ตัวอักษร)
-- ----------------------------------------------------------------------------

create or replace function public.svc_ai_append_exchange(
  p_user_id integer,
  p_session_id uuid,
  p_user_text text,
  p_assistant_text text,
  p_input_tokens integer default null,
  p_output_tokens integer default null
) returns uuid
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_sid uuid;
begin
  if p_session_id is null then
    insert into public.ai_chat_sessions (user_id, title)
    values (p_user_id, left(btrim(p_user_text), 40))
    returning id into v_sid;
  else
    select s.id into v_sid from public.ai_chat_sessions s
     where s.id = p_session_id and s.user_id = p_user_id;
    if v_sid is null then
      raise exception using errcode = 'P0001', message = 'ไม่พบห้องแชทนี้', detail = 'NOT_FOUND';
    end if;
  end if;

  insert into public.ai_chat_messages (session_id, role, content)
  values (v_sid, 'user', p_user_text);

  insert into public.ai_chat_messages (session_id, role, content, input_tokens, output_tokens)
  values (v_sid, 'assistant', p_assistant_text, p_input_tokens, p_output_tokens);

  update public.ai_chat_sessions set last_message_at = now() where id = v_sid;

  return v_sid;
end;
$fn$;

-- ----------------------------------------------------------------------------
-- 8) บริบทสินค้า (tool-free) — เฉพาะสินค้า status='อนุมัติ' ของร้านที่ approved; ไม่มีข้อมูลส่วนตัว
--    เลือกสินค้าที่ชื่อตรงกับคำในข้อความก่อน แล้วตามด้วยสินค้าขายดี; จำกัด ≤ 40 รายการ
-- ----------------------------------------------------------------------------

create or replace function public.svc_ai_product_context(
  p_message text,
  p_limit integer default 25
) returns table (
  product_id integer,
  name text,
  price numeric,
  sale_price numeric,
  stock integer,
  image_url text,
  shop_name text,
  sold integer
)
language sql
security definer
set search_path = ''
stable
as $fn$
  with terms as (
    select distinct lower(btrim(t.w)) as term
      from regexp_split_to_table(left(coalesce(p_message, ''), 1000), '\s+') as t(w)
     where char_length(btrim(t.w)) between 2 and 40
     limit 5
  ),
  base as (
    select p.id, p.name, p.price, p.sale_price, p.stock, p.image_url, s.shop_name, p.sold,
           exists (
             select 1 from terms tm where strpos(lower(p.name), tm.term) > 0
           ) as hit
      from public.products p
      join public.users u on u.username::text = p.added_by::text
      join public.shops s on s.user_id = u.id
     where p.status = 'อนุมัติ'
       and s.status = 'approved'
  )
  select b.id, b.name::text, b.price, b.sale_price, b.stock, b.image_url::text, b.shop_name::text, b.sold
    from base b
   order by b.hit desc, b.sold desc, b.id desc
   limit greatest(1, least(coalesce(p_limit, 25), 40));
$fn$;

-- ----------------------------------------------------------------------------
-- 9) RPC แอดมิน: ตั้งค่า / คีย์ (ตรวจ admin ด้วย app.require_admin)
-- ----------------------------------------------------------------------------

create or replace function public.get_ai_settings()
returns jsonb
language plpgsql
security definer
set search_path = ''
stable
as $fn$
declare
  v_s public.ai_settings%rowtype;
  v_enabled boolean;
begin
  perform app.require_admin();

  select * into v_s from public.ai_settings where id = 1;
  select ss.ai_chat_enabled into v_enabled from public.system_settings ss where ss.id = 1;

  return jsonb_build_object(
    'enabled', coalesce(v_enabled, false),
    'model_id', v_s.model_id,
    'max_tokens', v_s.max_tokens,
    'temperature', v_s.temperature,
    'daily_message_limit', v_s.daily_message_limit,
    'per_minute_limit', v_s.per_minute_limit,
    'history_messages', v_s.history_messages,
    'extra_system_prompt', v_s.extra_system_prompt,
    'api_key_set', v_s.api_key_hint is not null,
    'api_key_hint', v_s.api_key_hint,
    'ready', (v_s.api_key_hint is not null and v_s.model_id <> ''),
    'suggested_models', jsonb_build_array('anthropic/claude-haiku-5-5', 'anthropic/claude-sonnet-5-5'),
    'updated_at', v_s.updated_at
  );
end;
$fn$;

comment on function public.get_ai_settings() is 'ค่าผู้ช่วย AI สำหรับแอดมิน (ไม่คืนคีย์จริง — คืนเฉพาะ api_key_set และ api_key_hint ที่มาสก์แล้ว)';

create or replace function public.admin_update_ai_settings(
  p_enabled boolean default null,
  p_model_id text default null,
  p_max_tokens integer default null,
  p_temperature numeric default null,
  p_daily_message_limit integer default null,
  p_extra_system_prompt text default null,
  p_per_minute_limit integer default null,
  p_history_messages integer default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_admin integer := app.require_user();
  v_model text;
  v_prompt text;
begin
  perform app.require_admin();

  v_model := case when p_model_id is null then null else btrim(p_model_id) end;
  v_prompt := case when p_extra_system_prompt is null then null else btrim(p_extra_system_prompt) end;

  if v_model is not null and (char_length(v_model) > 120
     or (v_model <> '' and v_model !~ '^[A-Za-z0-9][A-Za-z0-9._-]*/[A-Za-z0-9][A-Za-z0-9._:-]*$')) then
    raise exception using errcode = 'P0001', message = 'รูปแบบ model id ไม่ถูกต้อง (ตัวอย่าง: anthropic/claude-haiku-5-5)', detail = 'VALIDATION_ERROR';
  end if;
  if p_max_tokens is not null and p_max_tokens not between 128 and 4096 then
    raise exception using errcode = 'P0001', message = 'max_tokens ต้องอยู่ระหว่าง 128 ถึง 4096', detail = 'VALIDATION_ERROR';
  end if;
  if p_temperature is not null and (p_temperature < 0 or p_temperature > 2) then
    raise exception using errcode = 'P0001', message = 'temperature ต้องอยู่ระหว่าง 0 ถึง 2', detail = 'VALIDATION_ERROR';
  end if;
  if p_daily_message_limit is not null and p_daily_message_limit not between 1 and 1000 then
    raise exception using errcode = 'P0001', message = 'โควตาต่อวันต้องอยู่ระหว่าง 1 ถึง 1000', detail = 'VALIDATION_ERROR';
  end if;
  if p_per_minute_limit is not null and p_per_minute_limit not between 1 and 60 then
    raise exception using errcode = 'P0001', message = 'โควตาต่อนาทีต้องอยู่ระหว่าง 1 ถึง 60', detail = 'VALIDATION_ERROR';
  end if;
  if p_history_messages is not null and p_history_messages not between 0 and 50 then
    raise exception using errcode = 'P0001', message = 'จำนวนข้อความย้อนหลังต้องอยู่ระหว่าง 0 ถึง 50', detail = 'VALIDATION_ERROR';
  end if;
  if v_prompt is not null and char_length(v_prompt) > 2000 then
    raise exception using errcode = 'P0001', message = 'ข้อความเสริม system prompt ต้องไม่เกิน 2000 ตัวอักษร', detail = 'VALIDATION_ERROR';
  end if;

  update public.ai_settings
     set model_id = coalesce(v_model, model_id),
         max_tokens = coalesce(p_max_tokens, max_tokens),
         temperature = coalesce(round(p_temperature, 2), temperature),
         daily_message_limit = coalesce(p_daily_message_limit, daily_message_limit),
         per_minute_limit = coalesce(p_per_minute_limit, per_minute_limit),
         history_messages = coalesce(p_history_messages, history_messages),
         extra_system_prompt = coalesce(v_prompt, extra_system_prompt),
         updated_by = v_admin
   where id = 1;

  if p_enabled is not null then
    update public.system_settings set ai_chat_enabled = p_enabled where id = 1;
  end if;

  perform app.write_audit(v_admin, 'admin', 'ai.settings_updated', 'ai_settings', '1',
    jsonb_build_object(
      'enabled', p_enabled,
      'model_id', v_model,
      'max_tokens', p_max_tokens,
      'temperature', p_temperature,
      'daily_message_limit', p_daily_message_limit,
      'per_minute_limit', p_per_minute_limit,
      'history_messages', p_history_messages,
      'extra_system_prompt_changed', v_prompt is not null
    ));

  return public.get_ai_settings();
end;
$fn$;

comment on function public.admin_update_ai_settings(boolean, text, integer, numeric, integer, text, integer, integer) is
  'แอดมินแก้ค่าผู้ช่วย AI (null = ไม่เปลี่ยน; model_id ว่าง = ยกเลิกการตั้งโมเดล) และบันทึก audit ai.settings_updated (ไม่บันทึกเนื้อหาคีย์)';

create or replace function public.admin_set_ai_api_key(p_api_key text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_admin integer := app.require_user();
  v_key text := btrim(coalesce(p_api_key, ''));
  v_secret_id uuid;
  v_hint text;
begin
  perform app.require_admin();

  if char_length(v_key) < 20 or char_length(v_key) > 300 or v_key !~ '^sk-or-[A-Za-z0-9_-]+$' then
    raise exception using errcode = 'P0001', message = 'รูปแบบคีย์ OpenRouter ไม่ถูกต้อง (ต้องขึ้นต้นด้วย sk-or-)', detail = 'VALIDATION_ERROR';
  end if;

  select s.id into v_secret_id from vault.secrets s where s.name = 'plk.ai_openrouter_api_key';
  if v_secret_id is null then
    perform vault.create_secret(v_key, 'plk.ai_openrouter_api_key', 'OpenRouter API key สำหรับผู้ช่วย AI (ใช้ฝั่ง Edge เท่านั้น)');
  else
    perform vault.update_secret(v_secret_id, v_key);
  end if;

  v_hint := left(v_key, 6) || '…' || right(v_key, 4);

  update public.ai_settings
     set api_key_hint = v_hint,
         updated_by = v_admin
   where id = 1;

  perform app.write_audit(v_admin, 'admin', 'ai.api_key_set', 'ai_settings', '1', '{}'::jsonb);

  return jsonb_build_object('api_key_set', true, 'api_key_hint', v_hint);
end;
$fn$;

comment on function public.admin_set_ai_api_key(text) is 'แอดมินตั้ง/เปลี่ยนคีย์ OpenRouter (เก็บใน Vault; ตอบเฉพาะค่ามาสก์; audit ไม่บันทึกคีย์)';

create or replace function public.admin_clear_ai_api_key()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_admin integer := app.require_user();
begin
  perform app.require_admin();

  delete from vault.secrets where name = 'plk.ai_openrouter_api_key';

  update public.ai_settings
     set api_key_hint = null,
         updated_by = v_admin
   where id = 1;

  perform app.write_audit(v_admin, 'admin', 'ai.api_key_cleared', 'ai_settings', '1', '{}'::jsonb);

  return jsonb_build_object('api_key_set', false, 'api_key_hint', null);
end;
$fn$;

comment on function public.admin_clear_ai_api_key() is 'แอดมินลบคีย์ OpenRouter ออกจาก Vault';

-- ----------------------------------------------------------------------------
-- 10) RPC ผู้ใช้: ดู/ลบห้องแชทของตัวเอง
-- ----------------------------------------------------------------------------

create or replace function public.list_my_ai_sessions()
returns jsonb
language plpgsql
security definer
set search_path = ''
stable
as $fn$
declare
  v_uid integer := app.require_user();
  v_out jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', q.id,
           'title', q.title,
           'created_at', q.created_at,
           'last_message_at', q.last_message_at
         ) order by q.sort_at desc), '[]'::jsonb)
    into v_out
    from (
      select s.id, s.title, s.created_at, s.last_message_at,
             coalesce(s.last_message_at, s.created_at) as sort_at
        from public.ai_chat_sessions s
       where s.user_id = v_uid
       order by sort_at desc
       limit 50
    ) q;

  return v_out;
end;
$fn$;

create or replace function public.get_ai_session_messages(p_session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
stable
as $fn$
declare
  v_uid integer := app.require_user();
  v_session public.ai_chat_sessions%rowtype;
  v_msgs jsonb;
begin
  select * into v_session from public.ai_chat_sessions s
   where s.id = p_session_id and s.user_id = v_uid;
  if not found then
    raise exception using errcode = 'P0001', message = 'ไม่พบห้องแชทนี้', detail = 'NOT_FOUND';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', m.id, 'role', m.role, 'content', m.content, 'created_at', m.created_at
         ) order by m.id), '[]'::jsonb)
    into v_msgs
    from (
      select x.id, x.role, x.content, x.created_at
        from public.ai_chat_messages x
       where x.session_id = v_session.id
       order by x.id desc
       limit 200
    ) m;

  return jsonb_build_object(
    'session', jsonb_build_object('id', v_session.id, 'title', v_session.title, 'created_at', v_session.created_at),
    'messages', v_msgs
  );
end;
$fn$;

create or replace function public.delete_my_ai_session(p_session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_uid integer := app.require_user();
  v_deleted uuid;
begin
  delete from public.ai_chat_sessions s
   where s.id = p_session_id and s.user_id = v_uid
  returning s.id into v_deleted;

  if v_deleted is null then
    raise exception using errcode = 'P0001', message = 'ไม่พบห้องแชทนี้', detail = 'NOT_FOUND';
  end if;

  return jsonb_build_object('deleted', true, 'id', v_deleted);
end;
$fn$;

-- ----------------------------------------------------------------------------
-- 11) grants
--   client RPC: authenticated เท่านั้น (ไม่ anon); svc_*: service_role เท่านั้น
-- ----------------------------------------------------------------------------

revoke all on function public.get_ai_settings() from public, anon;
grant execute on function public.get_ai_settings() to authenticated;

revoke all on function public.admin_update_ai_settings(boolean, text, integer, numeric, integer, text, integer, integer) from public, anon;
grant execute on function public.admin_update_ai_settings(boolean, text, integer, numeric, integer, text, integer, integer) to authenticated;

revoke all on function public.admin_set_ai_api_key(text) from public, anon;
grant execute on function public.admin_set_ai_api_key(text) to authenticated;

revoke all on function public.admin_clear_ai_api_key() from public, anon;
grant execute on function public.admin_clear_ai_api_key() to authenticated;

revoke all on function public.list_my_ai_sessions() from public, anon;
grant execute on function public.list_my_ai_sessions() to authenticated;

revoke all on function public.get_ai_session_messages(uuid) from public, anon;
grant execute on function public.get_ai_session_messages(uuid) to authenticated;

revoke all on function public.delete_my_ai_session(uuid) from public, anon;
grant execute on function public.delete_my_ai_session(uuid) to authenticated;

revoke all on function public.svc_ai_get_runtime_config() from public, anon, authenticated;
grant execute on function public.svc_ai_get_runtime_config() to service_role;

revoke all on function public.svc_ai_usage_reserve(integer, integer) from public, anon, authenticated;
grant execute on function public.svc_ai_usage_reserve(integer, integer) to service_role;

revoke all on function public.svc_ai_usage_add_tokens(integer, integer, integer) from public, anon, authenticated;
grant execute on function public.svc_ai_usage_add_tokens(integer, integer, integer) to service_role;

revoke all on function public.svc_ai_usage_release(integer) from public, anon, authenticated;
grant execute on function public.svc_ai_usage_release(integer) to service_role;

revoke all on function public.svc_ai_session_history(integer, uuid, integer) from public, anon, authenticated;
grant execute on function public.svc_ai_session_history(integer, uuid, integer) to service_role;

revoke all on function public.svc_ai_append_exchange(integer, uuid, text, text, integer, integer) from public, anon, authenticated;
grant execute on function public.svc_ai_append_exchange(integer, uuid, text, text, integer, integer) to service_role;

revoke all on function public.svc_ai_product_context(text, integer) from public, anon, authenticated;
grant execute on function public.svc_ai_product_context(text, integer) to service_role;

-- ----------------------------------------------------------------------------
-- 12) ลงทะเบียน RPC ที่ client เรียกได้ (BE-0 registry)
-- ----------------------------------------------------------------------------

select app.register_client_rpc('public.get_ai_settings()', p_anon_ok => false, p_supersedes => null);
select app.register_client_rpc('public.admin_update_ai_settings(boolean,text,integer,numeric,integer,text,integer,integer)', p_anon_ok => false, p_supersedes => null);
select app.register_client_rpc('public.admin_set_ai_api_key(text)', p_anon_ok => false, p_supersedes => null);
select app.register_client_rpc('public.admin_clear_ai_api_key()', p_anon_ok => false, p_supersedes => null);
select app.register_client_rpc('public.list_my_ai_sessions()', p_anon_ok => false, p_supersedes => null);
select app.register_client_rpc('public.get_ai_session_messages(uuid)', p_anon_ok => false, p_supersedes => null);
select app.register_client_rpc('public.delete_my_ai_session(uuid)', p_anon_ok => false, p_supersedes => null);

commit;
