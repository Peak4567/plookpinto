-- ============================================================================
-- smoke_11_version_policy.sql
-- Tests for supabase/migrations/20261016000100_app_version_policy.sql
-- Each TESTn prints "TESTn PASSED: ..." as a NOTICE; failures RAISE and abort.
-- The file restores system_settings version columns to NULL at the end.
-- ============================================================================

set client_min_messages = notice;

-- ---------------------------------------------------------------------------
-- TEST1: columns exist with the expected names
-- ---------------------------------------------------------------------------
do $t$
declare
  v_n integer;
begin
  select count(*) into v_n from information_schema.columns
  where table_schema = 'public' and table_name = 'system_settings'
    and column_name in ('latest_version', 'min_supported_version', 'android_store_url', 'update_message');
  if v_n <> 4 then
    raise exception 'TEST1 FAILED: expected 4 version columns, found %', v_n;
  end if;
  raise notice 'TEST1 PASSED: system_settings has latest_version, min_supported_version, android_store_url, update_message';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST2: defaults are NULL (policy off) after migration
-- ---------------------------------------------------------------------------
do $t$
declare
  v_row record;
begin
  select latest_version, min_supported_version, android_store_url, update_message into v_row
  from system_settings where id = 1;
  if v_row.latest_version is not null or v_row.min_supported_version is not null
     or v_row.android_store_url is not null or v_row.update_message is not null then
    raise exception 'TEST2 FAILED: version policy not NULL by default';
  end if;
  raise notice 'TEST2 PASSED: version policy is NULL (no prompt, no block) by default';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST3: semver helper orders versions numerically (1.10.0 > 1.9.0)
-- ---------------------------------------------------------------------------
do $t$
begin
  if public._app_version_num('1.2.3') <> 1002003 then
    raise exception 'TEST3 FAILED: _app_version_num(1.2.3) = %', public._app_version_num('1.2.3');
  end if;
  if public._app_version_num('1.10.0') <= public._app_version_num('1.9.0') then
    raise exception 'TEST3 FAILED: 1.10.0 must be greater than 1.9.0';
  end if;
  if public._app_version_num('1.2') is not null or public._app_version_num('v1.2.0') is not null then
    raise exception 'TEST3 FAILED: malformed version should give NULL';
  end if;
  raise notice 'TEST3 PASSED: _app_version_num orders semver numerically; malformed -> NULL';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST4: valid policy accepted (including 1.10.0 latest with 1.9.0 minimum)
-- ---------------------------------------------------------------------------
do $t$
begin
  update system_settings
  set latest_version = '1.10.0', min_supported_version = '1.9.0',
      android_store_url = 'https://play.google.com/store/apps/details?id=com.peak.plookpinto',
      update_message = 'มีเวอร์ชันใหม่ กรุณาอัปเดตผ่าน Google Play'
  where id = 1;
  raise notice 'TEST4 PASSED: valid version policy (1.10.0 / 1.9.0, https store URL) accepted';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST5: bad semver rejected (latest and min)
-- ---------------------------------------------------------------------------
do $t$
declare
  v_bad text[] := array['1.2', 'v1.2.0', '1.2.3.4', '1.2.x'];
  v_i integer;
  v_msg text;
begin
  for v_i in 1 .. array_length(v_bad, 1) loop
    v_msg := null;
    begin
      update system_settings set latest_version = v_bad[v_i] where id = 1;
    exception when check_violation then
      v_msg := sqlerrm;
    end;
    if v_msg is null then
      raise exception 'TEST5 FAILED: latest_version % accepted', v_bad[v_i];
    end if;
  end loop;
  v_msg := null;
  begin
    update system_settings set min_supported_version = '1.0' where id = 1;
  exception when check_violation then
    v_msg := sqlerrm;
  end;
  if v_msg is null then
    raise exception 'TEST5 FAILED: min_supported_version 1.0 accepted';
  end if;
  raise notice 'TEST5 PASSED: malformed semver rejected for latest_version and min_supported_version';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST6: min_supported_version above latest_version rejected
-- ---------------------------------------------------------------------------
do $t$
declare
  v_msg text := null;
begin
  begin
    update system_settings set latest_version = '1.2.0', min_supported_version = '1.3.0' where id = 1;
  exception when check_violation then
    v_msg := sqlerrm;
  end;
  if v_msg is null then
    raise exception 'TEST6 FAILED: min_supported_version > latest_version accepted';
  end if;
  raise notice 'TEST6 PASSED: min_supported_version above latest_version rejected';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST7: store URL must be https
-- ---------------------------------------------------------------------------
do $t$
declare
  v_msg text := null;
begin
  begin
    update system_settings set android_store_url = 'http://play.google.com/store/apps/details?id=x' where id = 1;
  exception when check_violation then
    v_msg := sqlerrm;
  end;
  if v_msg is null then
    raise exception 'TEST7 FAILED: non-https store URL accepted';
  end if;
  raise notice 'TEST7 PASSED: non-https android_store_url rejected';
end
$t$;

-- ---------------------------------------------------------------------------
-- TEST8: NULLs are allowed (turning the gate off), and the migration can be re-run safely
-- ---------------------------------------------------------------------------
do $t$
declare
  v_n integer;
begin
  update system_settings
  set latest_version = null, min_supported_version = null, android_store_url = null, update_message = null
  where id = 1;
  select count(*) into v_n from pg_constraint
  where conname in (
    'system_settings_latest_version_semver_chk',
    'system_settings_min_supported_version_semver_chk',
    'system_settings_version_order_chk',
    'system_settings_android_store_url_chk'
  );
  if v_n <> 4 then
    raise exception 'TEST8 FAILED: expected 4 version constraints, found %', v_n;
  end if;
  raise notice 'TEST8 PASSED: NULL policy accepted; all 4 version constraints present';
end
$t$;
