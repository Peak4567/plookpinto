-- stage: cutover
-- ============================================================================
-- smoke_40b_registry_cutover.sql (BE-0) — ผลของทะเบียนหลัง cutover
--   * ฟังก์ชันที่ลงทะเบียน: authenticated เรียกได้; anon เรียกไม่ได้ (ยกเว้น anon_ok)
--   * ฟังก์ชัน definer ที่ไม่ลงทะเบียน: client เรียกไม่ได้ (cutover 14b revoke)
--   * signature ที่ถูกแทนที่ (supersedes): client เรียกไม่ได้; ตัวที่แทนที่เรียกได้
-- ============================================================================

set client_min_messages = notice;

insert into public.users (username, level) values ('t40_user', 'user');

-- ---------------------------------------------------------------------------
-- TEST1: ฟังก์ชันที่ลงทะเบียน (anon_ok = false): authenticated เรียกได้, anon เรียกไม่ได้
-- ---------------------------------------------------------------------------
do $t$
begin
  perform test.login_as('t40_user', true);
  if public.t40_fn(7) <> 7 then raise exception 'TEST1 FAILED: authenticated เรียก t40_fn ไม่ได้ผล'; end if;
  perform test.logout();
  perform test.as_anon();
  perform test.expect_fail('select public.t40_fn(7)', '42501', null);
  perform test.logout();
  raise notice 'TEST1 PASSED: ฟังก์ชันที่ลงทะเบียน: authenticated เรียกได้; anon เรียกไม่ได้';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST2: anon_ok = true: anon เรียกได้
-- ---------------------------------------------------------------------------
do $t$
begin
  perform test.as_anon();
  if public.t40_public(5) <> 5 then raise exception 'TEST2 FAILED: anon เรียก anon_ok ไม่ได้'; end if;
  perform test.logout();
  raise notice 'TEST2 PASSED: anon_ok = true ทำให้ anon เรียกได้';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST3: definer ที่ไม่ได้ลงทะเบียน และ signature ที่ถูกแทนที่: client เรียกไม่ได้
-- ---------------------------------------------------------------------------
do $t$
begin
  perform test.login_as('t40_user', true);
  perform test.expect_fail('select public.t40_unreg()', '42501', null);
  perform test.expect_fail('select public.t40_old()', '42501', null);
  if public.t40_new() <> 2 then raise exception 'TEST3 FAILED: ตัวที่แทนที่เรียกไม่ได้'; end if;
  perform test.logout();
  raise notice 'TEST3 PASSED: definer ที่ไม่ลงทะเบียนและ supersedes ถูกปิด; ตัวที่แทนที่เรียกได้';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST4: สิทธิ์ของ allow-list: ไม่มี anon execute บน definer นอกรายการ; wrapper ยังมีสิทธิ์
-- ---------------------------------------------------------------------------
do $t$
begin
  if has_function_privilege('anon', 'public.t40_fn(integer)', 'EXECUTE')
     or has_function_privilege('anon', 'public.t40_unreg()', 'EXECUTE') then
    raise exception 'TEST4 FAILED: anon ยัง execute ฟังก์ชันที่ไม่ควรเปิด';
  end if;
  if not has_function_privilege('authenticated', 'public.get_my_profile()', 'EXECUTE') then
    raise exception 'TEST4 FAILED: wrapper get_my_profile ไม่ได้รับสิทธิ์';
  end if;
  raise notice 'TEST4 PASSED: anon ไม่มีสิทธิ์บนฟังก์ชันที่ไม่ได้รับอนุญาต; wrapper ยังมีสิทธิ์';
end
$t$;
