-- stage: pre
-- ============================================================================
-- smoke_49b_ai_quota_release.sql — ทดสอบการแก้รีวิว (PORT-V3-PLAN §8 ข้อ 9)
--   migration: 20261018001200_ai_chat.sql (svc_ai_usage_release)
--   ครอบคลุม: จอง -> คืนโควตา 1 หน่วย, ไม่ต่ำกว่า 0, สิทธิ์ execute เฉพาะ service_role
-- Fixtures: prefix rvai_
-- ============================================================================

set client_min_messages = notice;

insert into users (username, password_hash, level, first_name, last_name, phone)
values ('rvai_user', 'x', 'user', 'Ai', 'Rvai', '0800009301')
on conflict do nothing;

do $t$
declare
  v_uid integer := (select id from users where username = 'rvai_user');
  v_r jsonb;
  v_msgs integer;
begin
  v_r := public.svc_ai_usage_reserve(v_uid, 10);
  v_r := public.svc_ai_usage_reserve(v_uid, 10);
  select messages into v_msgs from ai_usage_daily where user_id = v_uid and day = app.bkk_today();
  if v_msgs <> 2 then
    raise exception 'TEST1 FAILED: ตั้งต้นต้องมี 2 หน่วย (ได้ %)', v_msgs;
  end if;

  perform public.svc_ai_usage_release(v_uid);
  select messages into v_msgs from ai_usage_daily where user_id = v_uid and day = app.bkk_today();
  if v_msgs <> 1 then
    raise exception 'TEST1 FAILED: คืนโควตา 1 หน่วยต้องเหลือ 1 (ได้ %)', v_msgs;
  end if;

  perform public.svc_ai_usage_release(v_uid);
  perform public.svc_ai_usage_release(v_uid);
  select messages into v_msgs from ai_usage_daily where user_id = v_uid and day = app.bkk_today();
  if v_msgs <> 0 then
    raise exception 'TEST1 FAILED: โควตาต้องไม่ต่ำกว่า 0 (ได้ %)', v_msgs;
  end if;
  raise notice 'TEST1 PASSED: svc_ai_usage_release คืนโควตา 1 หน่วยและไม่ต่ำกว่า 0';
end
$t$;

do $t$
begin
  if has_function_privilege('anon', 'public.svc_ai_usage_release(integer)', 'execute')
     or has_function_privilege('authenticated', 'public.svc_ai_usage_release(integer)', 'execute')
     or not has_function_privilege('service_role', 'public.svc_ai_usage_release(integer)', 'execute') then
    raise exception 'TEST2 FAILED: svc_ai_usage_release ต้องเป็น service_role เท่านั้น';
  end if;
  raise notice 'TEST2 PASSED: svc_ai_usage_release เฉพาะ service_role';
end
$t$;

do $t$
begin
  raise notice 'smoke_49b: ครบทุกเคส (แก้รีวิว ai quota release)';
end
$t$;
