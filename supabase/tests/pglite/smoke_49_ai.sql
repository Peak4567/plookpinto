-- stage: pre
-- ============================================================================
-- smoke_49_ai.sql (BE-12) — ผู้ช่วย AI แชท (OpenRouter)
--   migrations: 20261018001200_ai_chat.sql (+ 20261018000050 registry, 20261018000100 ai_chat_enabled)
--   ครอบคลุม: ทะเบียน RPC/สิทธิ์ EXECUTE/ตาราง RLS (ไม่มี grant client), สิทธิ์แอดมิน (42501),
--   ค่าตั้งค่า + การตรวจความถูกต้อง, คีย์ OpenRouter ใน Vault (ไม่คืนค่าจริง, มาสก์, ลบได้),
--   svc_ai_get_runtime_config เฉพาะ service_role, โควตารายวัน (atomic), บริบทสินค้าเฉพาะที่อนุมัติ,
--   ประวัติแชทรายผู้ใช้ (ขอบเขตเจ้าของ), ลบห้องแชท
-- Fixtures: prefix t49_ ; ค่า system_settings/ai_settings ที่ปรับ คืนค่าเดิมเมื่อจบ
-- ============================================================================

set client_min_messages = notice;

-- ---------------------------------------------------------------------------
-- Fixtures (ทำโดยเจ้าของตาราง)
-- ---------------------------------------------------------------------------
insert into users (username, password_hash, level, first_name, last_name)
values
  ('t49_admin',  'x', 'admin', 'Admin', 'Ai'),
  ('t49_user',   'x', 'user',  'Buyer', 'Ai'),
  ('t49_user2',  'x', 'user',  'Buyer2', 'Ai'),
  ('t49_seller', 'x', 'user',  'Seller', 'Ai'),
  ('t49_seller2','x', 'user',  'Seller2', 'Ai')
on conflict do nothing;

insert into shops (user_id, shop_name, status)
select u.id, 't49 ร้านอนุมัติ', 'approved' from users u
 where u.username = 't49_seller'
   and not exists (select 1 from shops s where s.user_id = u.id);

insert into shops (user_id, shop_name, status)
select u.id, 't49 ร้านรออนุมัติ', 'pending' from users u
 where u.username = 't49_seller2'
   and not exists (select 1 from shops s where s.user_id = u.id);

insert into products (name, price, stock, status, added_by) values
  ('t49_pa_กาแฟ', 120, 10, 'อนุมัติ', 't49_seller'),
  ('t49_pb_ลับ',   90, 10, 'รออนุมัติ', 't49_seller'),
  ('t49_pc_ร้านรอ', 50, 10, 'อนุมัติ', 't49_seller2');

-- ---------------------------------------------------------------------------
-- TEST1: ทะเบียน RPC + สิทธิ์ EXECUTE + ตาราง RLS (ไม่มี grant ให้ client)
-- ---------------------------------------------------------------------------
do $t$
declare
  v_sig text;
  v_client text[] := array[
    'public.get_ai_settings()',
    'public.admin_update_ai_settings(boolean,text,integer,numeric,integer,text,integer,integer)',
    'public.admin_set_ai_api_key(text)',
    'public.admin_clear_ai_api_key()',
    'public.list_my_ai_sessions()',
    'public.get_ai_session_messages(uuid)',
    'public.delete_my_ai_session(uuid)'
  ];
  v_svc text[] := array[
    'public.svc_ai_get_runtime_config()',
    'public.svc_ai_usage_reserve(integer,integer)',
    'public.svc_ai_usage_add_tokens(integer,integer,integer)',
    'public.svc_ai_session_history(integer,uuid,integer)',
    'public.svc_ai_append_exchange(integer,uuid,text,text,integer,integer)',
    'public.svc_ai_product_context(text,integer)'
  ];
  v_tbl text;
begin
  foreach v_sig in array v_client loop
    if not exists (select 1 from app.client_rpc_registry r where r.sig = v_sig and not r.anon_ok) then
      raise exception 'TEST1 FAILED: ไม่ได้ลงทะเบียน % (anon_ok=false)', v_sig;
    end if;
    if not has_function_privilege('authenticated', v_sig, 'EXECUTE') then
      raise exception 'TEST1 FAILED: authenticated ต้องเรียก % ได้', v_sig;
    end if;
    if has_function_privilege('anon', v_sig, 'EXECUTE') then
      raise exception 'TEST1 FAILED: anon ต้องเรียก % ไม่ได้', v_sig;
    end if;
  end loop;

  foreach v_sig in array v_svc loop
    if has_function_privilege('authenticated', v_sig, 'EXECUTE')
       or has_function_privilege('anon', v_sig, 'EXECUTE') then
      raise exception 'TEST1 FAILED: svc % ต้องเป็น service_role เท่านั้น', v_sig;
    end if;
    if not has_function_privilege('service_role', v_sig, 'EXECUTE') then
      raise exception 'TEST1 FAILED: service_role ต้องเรียก % ได้', v_sig;
    end if;
  end loop;

  foreach v_tbl in array array['ai_settings', 'ai_chat_sessions', 'ai_chat_messages', 'ai_usage_daily'] loop
    if not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
                   where n.nspname = 'public' and c.relname = v_tbl and c.relrowsecurity) then
      raise exception 'TEST1 FAILED: RLS ของ % ต้องเปิด', v_tbl;
    end if;
    if has_table_privilege('anon', 'public.' || v_tbl, 'SELECT')
       or has_table_privilege('authenticated', 'public.' || v_tbl, 'SELECT')
       or has_table_privilege('authenticated', 'public.' || v_tbl, 'INSERT')
       or has_table_privilege('authenticated', 'public.' || v_tbl, 'UPDATE')
       or has_table_privilege('authenticated', 'public.' || v_tbl, 'DELETE') then
      raise exception 'TEST1 FAILED: % ต้องไม่มี grant ให้ client', v_tbl;
    end if;
  end loop;

  raise notice 'TEST1 PASSED: ลงทะเบียน 7 RPC ของ client, svc_* เป็น service_role เท่านั้น, ตาราง AI เปิด RLS และไม่มี grant ให้ client';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST2: สิทธิ์แอดมิน — ผู้ใช้ทั่วไปเรียก RPC แอดมินไม่ได้; ตารางตรงและ svc_* ก็ไม่ได้
-- ---------------------------------------------------------------------------
do $t$
begin
  perform test.login_as('t49_user', true);

  perform test.expect_fail('select public.get_ai_settings()', '42501', null);
  perform test.expect_fail('select public.admin_update_ai_settings(p_enabled => true)', '42501', null);
  perform test.expect_fail('select public.admin_set_ai_api_key(''sk-or-v1-TESTKEY0123456789abcd'')', '42501', null);
  perform test.expect_fail('select public.admin_clear_ai_api_key()', '42501', null);
  perform test.expect_fail('select count(*) from public.ai_settings', '42501', null);
  perform test.expect_fail('select count(*) from public.ai_chat_messages', '42501', null);
  perform test.expect_fail('select public.svc_ai_get_runtime_config()', '42501', null);
  perform test.expect_fail('select public.svc_ai_usage_reserve(1, 1)', '42501', null);

  perform test.logout();
  perform test.as_anon();
  perform test.expect_fail('select public.get_ai_settings()', '42501', null);
  perform test.expect_fail('select public.list_my_ai_sessions()', '42501', null);
  perform test.logout();

  raise notice 'TEST2 PASSED: ผู้ใช้ทั่วไปและ anon เรียก RPC แอดมิน/svc_* และอ่านตารางตรงไม่ได้ (42501)';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST3: แอดมินอ่านค่า — ไม่มีคีย์จริงในผลลัพธ์, ค่าเริ่มต้นปิดอยู่, แนะนำโมเดล
-- ---------------------------------------------------------------------------
do $t$
declare
  v_s jsonb;
begin
  perform test.login_as('t49_admin', true);
  v_s := public.get_ai_settings();

  if (v_s ? 'api_key') or (v_s->>'api_key_set')::boolean then
    raise exception 'TEST3 FAILED: ยังไม่ได้ตั้งคีย์ต้อง api_key_set=false และไม่มีฟิลด์ api_key: %', v_s;
  end if;
  if (v_s->>'ready')::boolean then
    raise exception 'TEST3 FAILED: ยังไม่มีคีย์/โมเดลต้อง ready=false';
  end if;
  if jsonb_array_length(v_s->'suggested_models') < 2
     or not (v_s->'suggested_models') @> '["anthropic/claude-haiku-5-5"]'::jsonb then
    raise exception 'TEST3 FAILED: ต้องแนะนำ model id: %', v_s->'suggested_models';
  end if;
  if (v_s->>'enabled')::boolean then
    raise exception 'TEST3 FAILED: ค่าเริ่มต้นต้องปิด AI (ai_chat_enabled=false)';
  end if;

  perform test.logout();
  raise notice 'TEST3 PASSED: แอดมินอ่านค่าได้ โดยไม่มีคีย์จริง, ค่าเริ่มต้นปิด, มีรายการโมเดลแนะนำ';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST4: บันทึกค่าตั้งค่า + การตรวจความถูกต้อง
-- ---------------------------------------------------------------------------
do $t$
declare
  v_msg text;
  v_s jsonb;
begin
  perform test.login_as('t49_admin', true);

  v_msg := test.expect_fail('select public.admin_update_ai_settings(p_model_id => ''bad model'')', 'P0001', 'VALIDATION_ERROR');
  if v_msg <> 'รูปแบบ model id ไม่ถูกต้อง (ตัวอย่าง: anthropic/claude-haiku-5-5)' then
    raise exception 'TEST4 FAILED: ข้อความ error ของ model id ต้องเป็นภาษาไทย: %', v_msg;
  end if;
  v_msg := test.expect_fail('select public.admin_update_ai_settings(p_model_id => ''noslash'')', 'P0001', 'VALIDATION_ERROR');
  v_msg := test.expect_fail('select public.admin_update_ai_settings(p_temperature => 2.5)', 'P0001', 'VALIDATION_ERROR');
  v_msg := test.expect_fail('select public.admin_update_ai_settings(p_max_tokens => 50)', 'P0001', 'VALIDATION_ERROR');
  v_msg := test.expect_fail('select public.admin_update_ai_settings(p_daily_message_limit => 0)', 'P0001', 'VALIDATION_ERROR');
  v_msg := test.expect_fail('select public.admin_update_ai_settings(p_per_minute_limit => 61)', 'P0001', 'VALIDATION_ERROR');
  v_msg := test.expect_fail('select public.admin_update_ai_settings(p_history_messages => 51)', 'P0001', 'VALIDATION_ERROR');
  v_msg := test.expect_fail('select public.admin_update_ai_settings(p_extra_system_prompt => repeat(''ก'', 2001))', 'P0001', 'VALIDATION_ERROR');

  v_s := public.admin_update_ai_settings(
    p_enabled => true,
    p_model_id => 'anthropic/claude-haiku-5-5',
    p_max_tokens => 800,
    p_temperature => 0.3,
    p_daily_message_limit => 3,
    p_extra_system_prompt => 'ทดสอบ t49',
    p_per_minute_limit => 2,
    p_history_messages => 4
  );

  if v_s->>'model_id' <> 'anthropic/claude-haiku-5-5'
     or (v_s->>'max_tokens')::int <> 800
     or (v_s->>'temperature')::numeric <> 0.30
     or (v_s->>'daily_message_limit')::int <> 3
     or (v_s->>'per_minute_limit')::int <> 2
     or (v_s->>'history_messages')::int <> 4
     or v_s->>'extra_system_prompt' <> 'ทดสอบ t49'
     or not (v_s->>'enabled')::boolean then
    raise exception 'TEST4 FAILED: ค่าที่บันทึกไม่ตรง: %', v_s;
  end if;

  -- ค่า null = ไม่เปลี่ยน
  v_s := public.admin_update_ai_settings(p_max_tokens => 900);
  if (v_s->>'max_tokens')::int <> 900 or v_s->>'model_id' <> 'anthropic/claude-haiku-5-5' then
    raise exception 'TEST4 FAILED: null ต้องคงค่าเดิม: %', v_s;
  end if;

  perform test.logout();
  if not (select ai_chat_enabled from public.system_settings where id = 1) then
    raise exception 'TEST4 FAILED: system_settings.ai_chat_enabled ต้องถูกเปิด';
  end if;
  if (select count(*) from public.audit_log where action = 'ai.settings_updated') < 2 then
    raise exception 'TEST4 FAILED: ต้องมี audit ai.settings_updated';
  end if;

  raise notice 'TEST4 PASSED: ตรวจค่าที่ไม่ถูกต้องทุกข้อ (ไทย/VALIDATION_ERROR), บันทึกค่า, null คงค่าเดิม, audit ทำงาน';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST5: คีย์ OpenRouter — ตรวจรูปแบบ, เก็บใน Vault, แสดงเป็นค่ามาสก์เท่านั้น, ลบได้
-- ---------------------------------------------------------------------------
do $t$
declare
  v_msg text;
  v_key text := 'sk-or-v1-T49SECRETKEY0123456789ABCD';
  v_r jsonb;
  v_s jsonb;
  v_n integer;
begin
  perform test.login_as('t49_admin', true);

  v_msg := test.expect_fail('select public.admin_set_ai_api_key(''abc'')', 'P0001', 'VALIDATION_ERROR');
  v_msg := test.expect_fail('select public.admin_set_ai_api_key(''anthropic-key-0123456789012345'')', 'P0001', 'VALIDATION_ERROR');

  v_r := public.admin_set_ai_api_key(v_key);
  if v_r->>'api_key_hint' <> 'sk-or-…ABCD' or not (v_r->>'api_key_set')::boolean then
    raise exception 'TEST5 FAILED: hint ต้องเป็น sk-or-…ABCD: %', v_r;
  end if;
  if strpos(v_r::text, v_key) > 0 then
    raise exception 'TEST5 FAILED: ผลลัพธ์ต้องไม่มีคีย์จริง';
  end if;

  v_s := public.get_ai_settings();
  if strpos(v_s::text, 'T49SECRETKEY') > 0 or not (v_s->>'api_key_set')::boolean
     or v_s->>'api_key_hint' <> 'sk-or-…ABCD' then
    raise exception 'TEST5 FAILED: get_ai_settings ต้องคืนเฉพาะค่ามาสก์: %', v_s;
  end if;

  -- ตั้งซ้ำ = แทนที่ ไม่เกิดแถวซ้ำ
  perform public.admin_set_ai_api_key('sk-or-v1-T49OTHERKEY0123456789WXYZ');
  perform test.logout();
  select count(*) into v_n from vault.secrets where name = 'plk.ai_openrouter_api_key';
  if v_n <> 1 then
    raise exception 'TEST5 FAILED: ต้องมี secret ชื่อนี้เพียง 1 แถว (ได้ %)', v_n;
  end if;
  if (select decrypted_secret from vault.decrypted_secrets where name = 'plk.ai_openrouter_api_key') <> 'sk-or-v1-T49OTHERKEY0123456789WXYZ' then
    raise exception 'TEST5 FAILED: ค่าใน Vault ต้องเป็นคีย์ล่าสุด';
  end if;

  perform test.login_as('t49_admin', true);
  v_r := public.admin_clear_ai_api_key();
  perform test.logout();
  if (v_r->>'api_key_set')::boolean then
    raise exception 'TEST5 FAILED: หลังลบ api_key_set ต้องเป็น false';
  end if;
  if exists (select 1 from vault.secrets where name = 'plk.ai_openrouter_api_key') then
    raise exception 'TEST5 FAILED: หลังลบต้องไม่มี secret ใน Vault';
  end if;

  raise notice 'TEST5 PASSED: คีย์ตรวจรูปแบบ, เก็บใน Vault (แทนที่ได้), แสดงเฉพาะค่ามาสก์, ลบออกจาก Vault ได้';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST6: svc_ai_get_runtime_config — service_role เท่านั้น; เปิด/ปิด และคีย์ตามสถานะ
-- ---------------------------------------------------------------------------
do $t$
declare
  v_cfg jsonb;
  v_key text := 'sk-or-v1-T49RUNTIMEKEY0123456789RT99';
begin
  perform test.login_as('t49_admin', true);
  perform public.admin_set_ai_api_key(v_key);
  perform test.logout();

  execute 'set role service_role';
  v_cfg := public.svc_ai_get_runtime_config();
  execute 'reset role';

  if v_cfg->>'api_key' <> v_key
     or v_cfg->>'model_id' <> 'anthropic/claude-haiku-5-5'
     or (v_cfg->>'max_tokens')::int <> 900
     or (v_cfg->>'temperature')::numeric <> 0.30
     or (v_cfg->>'daily_message_limit')::int <> 3
     or (v_cfg->>'per_minute_limit')::int <> 2
     or (v_cfg->>'history_messages')::int <> 4
     or v_cfg->>'extra_system_prompt' <> 'ทดสอบ t49'
     or not (v_cfg->>'enabled')::boolean then
    raise exception 'TEST6 FAILED: runtime config ไม่ตรง: %', v_cfg;
  end if;

  -- ปิด AI → enabled=false
  perform test.login_as('t49_admin', true);
  perform public.admin_update_ai_settings(p_enabled => false);
  perform test.logout();
  execute 'set role service_role';
  v_cfg := public.svc_ai_get_runtime_config();
  execute 'reset role';
  if (v_cfg->>'enabled')::boolean then
    raise exception 'TEST6 FAILED: ai_chat_enabled=false ต้องได้ enabled=false';
  end if;

  -- เปิดกลับ
  perform test.login_as('t49_admin', true);
  perform public.admin_update_ai_settings(p_enabled => true);
  perform test.logout();

  raise notice 'TEST6 PASSED: runtime config คืนคีย์เฉพาะ service_role, สะท้อนสวิตช์ ai_chat_enabled';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST7: โควตารายวัน (atomic) + บันทึกโทเคน
-- ---------------------------------------------------------------------------
do $t$
declare
  v_uid integer := (select id from users where username = 't49_user');
  v_r jsonb;
begin
  execute 'set role service_role';
  v_r := public.svc_ai_usage_reserve(v_uid, 0);
  if (v_r->>'allowed')::boolean then
    raise exception 'TEST7 FAILED: โควตา 0 ต้องไม่อนุญาต';
  end if;

  v_r := public.svc_ai_usage_reserve(v_uid, 2);
  if not (v_r->>'allowed')::boolean or (v_r->>'messages')::int <> 1 or (v_r->>'reset_at') is null then
    raise exception 'TEST7 FAILED: ครั้งที่ 1 ต้องอนุญาต: %', v_r;
  end if;
  v_r := public.svc_ai_usage_reserve(v_uid, 2);
  if not (v_r->>'allowed')::boolean or (v_r->>'messages')::int <> 2 then
    raise exception 'TEST7 FAILED: ครั้งที่ 2 ต้องอนุญาต: %', v_r;
  end if;
  v_r := public.svc_ai_usage_reserve(v_uid, 2);
  if (v_r->>'allowed')::boolean or (v_r->>'messages')::int <> 2 then
    raise exception 'TEST7 FAILED: ครั้งที่ 3 ต้องถูกปฏิเสธและไม่นับเพิ่ม: %', v_r;
  end if;

  perform public.svc_ai_usage_add_tokens(v_uid, 10, 20);
  execute 'reset role';

  if (select input_tokens from public.ai_usage_daily where user_id = v_uid and day = app.bkk_today()) <> 10
     or (select output_tokens from public.ai_usage_daily where user_id = v_uid and day = app.bkk_today()) <> 20 then
    raise exception 'TEST7 FAILED: โทเคนต้องถูกบวกเข้าแถวของวันนี้';
  end if;

  raise notice 'TEST7 PASSED: โควตาปฏิเสธเมื่อครบ (ไม่นับเพิ่ม), โควตา 0 ปฏิเสธ, บันทึกโทเคนรายวัน';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST8: บริบทสินค้า — เฉพาะสินค้า อนุมัติ + ร้าน approved; ชื่อที่ตรงกับข้อความอยู่ก่อน
-- ---------------------------------------------------------------------------
do $t$
declare
  v_n integer;
  v_first text;
begin
  execute 'set role service_role';
  select count(*) into v_n from public.svc_ai_product_context('t49', 50)
   where name like 't49_%';
  if v_n <> 1 then
    raise exception 'TEST8 FAILED: ต้องเห็นเฉพาะสินค้าอนุมัติของร้านอนุมัติ (1 รายการ) ได้ %', v_n;
  end if;

  if exists (select 1 from public.svc_ai_product_context('t49', 50) where name in ('t49_pb_ลับ', 't49_pc_ร้านรอ')) then
    raise exception 'TEST8 FAILED: สินค้ารออนุมัติ/ร้านรออนุมัติต้องไม่ถูกส่งเข้าบริบท';
  end if;

  select name into v_first from public.svc_ai_product_context('อยากได้ t49_pa_กาแฟ ราคาเท่าไหร่', 10) limit 1;
  if v_first <> 't49_pa_กาแฟ' then
    raise exception 'TEST8 FAILED: สินค้าที่ชื่อตรงกับข้อความต้องมาก่อน: %', v_first;
  end if;

  execute 'reset role';
  raise notice 'TEST8 PASSED: บริบทสินค้าคัดเฉพาะสินค้าอนุมัติของร้านที่ approved และจัดลำดับตามคำในข้อความ';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST9: ประวัติแชท — บันทึกรอบคำถาม/คำตอบ, ขอบเขตเจ้าของ, ลบห้องของตัวเอง
-- ---------------------------------------------------------------------------
do $t$
declare
  v_uid integer := (select id from users where username = 't49_user');
  v_uid2 integer := (select id from users where username = 't49_user2');
  v_sid uuid;
  v_hist jsonb;
  v_list jsonb;
  v_msg text;
  v_detail jsonb;
  v_r jsonb;
begin
  execute 'set role service_role';
  v_sid := public.svc_ai_append_exchange(v_uid, null, 'ถามเรื่อง t49_pa_กาแฟ', 'มีกาแฟราคา 120 บาท', 5, 7);
  v_hist := public.svc_ai_session_history(v_uid, v_sid, 12);
  if jsonb_array_length(v_hist) <> 2 or v_hist->0->>'role' <> 'user' or v_hist->1->>'role' <> 'assistant' then
    raise exception 'TEST9 FAILED: ประวัติต้องมี 2 ข้อความเรียงผู้ใช้ก่อน: %', v_hist;
  end if;
  execute 'reset role';

  if (select title from public.ai_chat_sessions where id = v_sid) <> 'ถามเรื่อง t49_pa_กาแฟ' then
    raise exception 'TEST9 FAILED: title ต้องเป็นข้อความแรก';
  end if;

  -- ผู้ใช้อื่นเพิ่มข้อความในห้องนี้ไม่ได้ / อ่านประวัติไม่ได้
  execute 'set role service_role';
  v_msg := test.expect_fail(format('select public.svc_ai_append_exchange(%s, %L::uuid, ''x'', ''y'', 1, 1)', v_uid2, v_sid), 'P0001', 'NOT_FOUND');
  v_msg := test.expect_fail(format('select public.svc_ai_session_history(%s, %L::uuid, 12)', v_uid2, v_sid), 'P0001', 'NOT_FOUND');
  execute 'reset role';

  -- ผู้ใช้ 2 ไม่เห็นห้องของผู้ใช้ 1
  perform test.login_as('t49_user2', true);
  v_list := public.list_my_ai_sessions();
  if jsonb_array_length(v_list) <> 0 then
    raise exception 'TEST9 FAILED: ผู้ใช้อื่นต้องไม่เห็นห้องแชท: %', v_list;
  end if;
  v_msg := test.expect_fail(format('select public.get_ai_session_messages(%L::uuid)', v_sid), 'P0001', 'NOT_FOUND');
  v_msg := test.expect_fail(format('select public.delete_my_ai_session(%L::uuid)', v_sid), 'P0001', 'NOT_FOUND');
  perform test.logout();

  -- เจ้าของเห็นและอ่านได้
  perform test.login_as('t49_user', true);
  v_list := public.list_my_ai_sessions();
  if jsonb_array_length(v_list) <> 1 or (v_list->0->>'id')::uuid <> v_sid then
    raise exception 'TEST9 FAILED: เจ้าของต้องเห็นห้องของตน: %', v_list;
  end if;
  v_detail := public.get_ai_session_messages(v_sid);
  if jsonb_array_length(v_detail->'messages') <> 2 or v_detail->'session'->>'title' <> 'ถามเรื่อง t49_pa_กาแฟ' then
    raise exception 'TEST9 FAILED: รายละเอียดห้องไม่ถูกต้อง: %', v_detail;
  end if;

  v_r := public.delete_my_ai_session(v_sid);
  if not (v_r->>'deleted')::boolean then
    raise exception 'TEST9 FAILED: เจ้าของต้องลบห้องได้';
  end if;
  perform test.logout();

  if exists (select 1 from public.ai_chat_messages where session_id = v_sid) then
    raise exception 'TEST9 FAILED: ลบห้องแล้วข้อความต้องถูกลบตาม (cascade)';
  end if;

  raise notice 'TEST9 PASSED: บันทึกรอบแชท, ขอบเขตเจ้าของ (อ่าน/ลบ/เพิ่มข้อความ) ถูกต้อง, ลบห้องแล้วข้อความหายตาม';
end
$t$;
