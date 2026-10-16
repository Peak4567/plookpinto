-- stage: pre
-- ============================================================================
-- smoke_40_registry.sql (BE-0) — ทดสอบ API ของทะเบียน RPC (app.register_client_rpc)
--   * ลงทะเบียนซ้ำได้ (idempotent) และปรับ anon_ok ได้
--   * ปฏิเสธ: รูปแบบ signature ผิด, ไม่พบฟังก์ชัน, มีพารามิเตอร์ identity, แทนที่ตัวเอง
--   * ตารางทะเบียนไม่มีสิทธิ์ให้ client
-- ไฟล์นี้สร้างฟังก์ชันตัวอย่าง t40_* ที่ smoke_40b (stage cutover) ใช้ตรวจผลหลัง cutover
-- ============================================================================

set client_min_messages = notice;

create or replace function public.t40_fn(p_x integer)
returns integer language sql security definer set search_path = '' as $$ select p_x $$;

create or replace function public.t40_public(p_x integer)
returns integer language sql security definer set search_path = '' as $$ select p_x $$;

create or replace function public.t40_old()
returns integer language sql security definer set search_path = '' as $$ select 1 $$;

create or replace function public.t40_new()
returns integer language sql security definer set search_path = '' as $$ select 2 $$;

create or replace function public.t40_unreg()
returns integer language sql security definer set search_path = '' as $$ select 3 $$;

create or replace function public.t40_bad(p_user_id integer)
returns integer language sql security definer set search_path = '' as $$ select p_user_id $$;

-- ---------------------------------------------------------------------------
-- TEST1: ลงทะเบียน + ลงทะเบียนซ้ำ (idempotent) + ปรับ anon_ok
-- ---------------------------------------------------------------------------
do $t$
declare
  v_n integer;
  v_anon boolean;
begin
  perform app.register_client_rpc('public.t40_fn(integer)');
  perform app.register_client_rpc('public.t40_fn(integer)');
  select count(*) into v_n from app.client_rpc_registry where sig = 'public.t40_fn(integer)';
  if v_n <> 1 then raise exception 'TEST1 FAILED: ลงทะเบียนซ้ำได้แถวซ้ำ (%)', v_n; end if;
  perform app.register_client_rpc('public.t40_public(integer)', p_anon_ok => true);
  select anon_ok into v_anon from app.client_rpc_registry where sig = 'public.t40_public(integer)';
  if v_anon is not true then raise exception 'TEST1 FAILED: anon_ok ไม่ถูกตั้ง'; end if;
  perform app.register_client_rpc('public.t40_public(integer)', p_anon_ok => false);
  select anon_ok into v_anon from app.client_rpc_registry where sig = 'public.t40_public(integer)';
  if v_anon is not false then raise exception 'TEST1 FAILED: anon_ok ไม่ถูกปรับกลับ'; end if;
  perform app.register_client_rpc('public.t40_public(integer)', p_anon_ok => true);
  raise notice 'TEST1 PASSED: ลงทะเบียนซ้ำได้ (แถวเดียว) และปรับ anon_ok ได้';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST2: ปฏิเสธรูปแบบ/ฟังก์ชันไม่พบ/พารามิเตอร์ identity/แทนที่ตัวเอง
-- ---------------------------------------------------------------------------
do $t$
begin
  perform test.expect_fail($$select app.register_client_rpc('bad sig')$$, '22023', 'INVALID_SIGNATURE');
  perform test.expect_fail($$select app.register_client_rpc('public.t40_nope(integer)')$$, 'P0002', 'SIGNATURE_NOT_FOUND');
  perform test.expect_fail($$select app.register_client_rpc('public.t40_bad(integer)')$$, '22023', 'IDENTITY_PARAM_FORBIDDEN');
  perform test.expect_fail($$select app.register_client_rpc('public.t40_new()', false, 'public.t40_new()')$$, '22023', 'SELF_SUPERSEDE');
  raise notice 'TEST2 PASSED: รูปแบบผิด/ไม่พบฟังก์ชัน/มี p_user_id/แทนที่ตัวเอง ถูกปฏิเสธ';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST3: แทนที่ (supersedes) — บันทึกความสัมพันธ์ไว้; ตารางทะเบียนไม่มีสิทธิ์ client
-- ---------------------------------------------------------------------------
do $t$
declare
  v_sup text;
begin
  perform app.register_client_rpc('public.t40_old()');
  perform app.register_client_rpc('public.t40_new()', false, 'public.t40_old()');
  select supersedes into v_sup from app.client_rpc_registry where sig = 'public.t40_new()';
  if v_sup is distinct from 'public.t40_old()' then raise exception 'TEST3 FAILED: supersedes ไม่ถูกบันทึก'; end if;

  perform test.as_authenticated();
  perform test.expect_fail('select count(*) from app.client_rpc_registry', '42501', null);
  perform test.logout();
  raise notice 'TEST3 PASSED: supersedes ถูกบันทึก; authenticated อ่านทะเบียนไม่ได้';
end
$t$;
