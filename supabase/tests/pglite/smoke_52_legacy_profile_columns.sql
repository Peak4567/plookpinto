-- stage: pre
-- ============================================================================
-- smoke_52_legacy_profile_columns.sql
-- ทดสอบ app.normalize_profile_field_columns() ใน 20261020000000_profile_fields.sql
--   ฐานข้อมูลจริงมี gender / birth_date เป็น VARCHAR(20) จาก SQL เก่า (plookpinto_db_complete.sql)
--   * จำลองคอลัมน์แบบเก่า + ค่าหลายรูปแบบ แล้วเรียกตัวแปลง
--   * birth_date กลายเป็น date: YYYY-MM-DD / DD/MM/YYYY (ค.ศ. และ พ.ศ.) แปลงถูก, รูปแบบอื่น / วันที่ไม่มีจริง / อนาคต => NULL
--   * gender: ค่าไทย/ตัวย่อ map เป็นค่ามาตรฐาน, ค่าอื่น => NULL; bio ยาวเกิน 500 ถูกตัด
--   * CHECK ถูกสร้างกลับ และเรียกซ้ำได้ (idempotent)
-- Fixtures: lp52_ prefix
-- ============================================================================

-- จำลองสภาพฐานข้อมูลจริง (คอลัมน์ข้อความอิสระ ไม่มี CHECK)
-- ปิด trigger ของ users ระหว่างจำลอง: ฟังก์ชัน trigger ที่ cache plan ไว้ตอนคอลัมน์ยังเป็น date
-- จะใช้กับแถวที่คอลัมน์เป็น varchar ไม่ได้ (เกิดเฉพาะในเทสต์ที่เปลี่ยนชนิดกลับไปมาใน session เดียว)
alter table public.users disable trigger user;
do $t$
begin
  alter table public.users drop constraint if exists users_gender_chk;
  alter table public.users drop constraint if exists users_birth_date_min_chk;
  alter table public.users drop constraint if exists users_bio_len_chk;
  alter table public.users alter column gender type varchar(20);
  alter table public.users alter column birth_date type varchar(20) using birth_date::text;

  insert into public.users (username, level, first_name, gender, birth_date, bio) values
    ('lp52_iso',   'user', 'A', 'ชาย',     '1990-05-17', repeat('x', 600)),
    ('lp52_th',    'user', 'B', 'หญิง',    '17/05/2533', null),
    ('lp52_ce',    'user', 'C', 'F',       '1/2/1985',   'สวัสดี'),
    ('lp52_bad',   'user', 'D', 'alien',   '31/02/2000', null),
    ('lp52_text',  'user', 'E', 'male',    'ไม่บอก',      null),
    ('lp52_old',   'user', 'F', 'ไม่ระบุ', '1850-01-01', null),
    ('lp52_future','user', 'G', null,      '2999-01-01', null);

  perform app.normalize_profile_field_columns();
end
$t$;
alter table public.users enable trigger user;

do $t$
declare
  v_type text;
  r record;
begin

  select data_type into v_type from information_schema.columns
   where table_schema = 'public' and table_name = 'users' and column_name = 'birth_date';
  if v_type <> 'date' then
    raise exception 'TEST1 FAILED: birth_date ยังเป็น % ไม่ใช่ date', v_type;
  end if;
  select data_type into v_type from information_schema.columns
   where table_schema = 'public' and table_name = 'users' and column_name = 'gender';
  if v_type <> 'text' then
    raise exception 'TEST1 FAILED: gender ยังเป็น % ไม่ใช่ text', v_type;
  end if;
  raise notice 'TEST1 PASSED: แปลงชนิดคอลัมน์เก่า (varchar) เป็น date / text';

  for r in
    select u.username, u.gender, u.birth_date, char_length(u.bio) as bio_len, x.want_gender, x.want_date
      from public.users u
      join (values
        ('lp52_iso',    'male',        date '1990-05-17'),
        ('lp52_th',     'female',      date '1990-05-17'),
        ('lp52_ce',     'female',      date '1985-02-01'),
        ('lp52_bad',    null,          null::date),
        ('lp52_text',   'male',        null::date),
        ('lp52_old',    'unspecified', null::date),
        ('lp52_future', null,          null::date)
      ) as x(username, want_gender, want_date) on x.username = u.username
  loop
    if r.gender is distinct from r.want_gender or r.birth_date is distinct from r.want_date then
      raise exception 'TEST2 FAILED: % ได้ gender=% birth_date=% (คาด % / %)',
        r.username, r.gender, r.birth_date, r.want_gender, r.want_date;
    end if;
  end loop;
  if (select char_length(bio) from public.users where username = 'lp52_iso') <> 500 then
    raise exception 'TEST2 FAILED: bio ยาวเกินไม่ถูกตัดเหลือ 500';
  end if;
  raise notice 'TEST2 PASSED: ค่าเก่าถูก map / แปลง / ล้างเป็น NULL ถูกต้อง และ bio ถูกตัดเหลือ 500';

  perform test.expect_fail(
    $$update public.users set gender = 'alien' where username = 'lp52_iso'$$, '23514', null);
  perform test.expect_fail(
    $$update public.users set birth_date = date '1800-01-01' where username = 'lp52_iso'$$, '23514', null);
  perform app.normalize_profile_field_columns();
  if (select birth_date from public.users where username = 'lp52_th') <> date '1990-05-17' then
    raise exception 'TEST3 FAILED: เรียกซ้ำแล้วค่าเปลี่ยน';
  end if;
  raise notice 'TEST3 PASSED: CHECK ถูกสร้างกลับ และเรียกตัวแปลงซ้ำได้โดยค่าไม่เปลี่ยน';

  delete from public.users where username like 'lp52\_%';
end
$t$;
