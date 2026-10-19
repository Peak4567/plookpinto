-- ============================================================================
-- Migration: client_rpc_registry (BE-0) — ทะเบียน RPC ที่ client (authenticated / anon) เรียกได้
-- Owner: BE-0 (backend-dev)  วันที่: 2026-10-18
-- เอกสารอ้างอิง: docs/PORT-V3-PLAN.md §0 (กติกา 1-3), §3.1, §8
--
-- หลักการ:
--   * RPC ใหม่ทุกตัวที่ client เรียกได้ต้องลงทะเบียนที่นี่ (ท้ายไฟล์ migration ของตน):
--       select app.register_client_rpc('public.fn(int,text)', anon_ok => false, supersedes => null);
--   * cutover (20261017000900) อ่านทะเบียนนี้เพื่อ: เพิ่ม allow-list, grant authenticated (และ anon เฉพาะ anon_ok),
--     และ self-check จะ fail ถ้า signature ในทะเบียนไม่มีจริง หรือ anon เรียกได้โดยไม่ได้รับอนุญาต
--   * supersedes = signature เก่าที่ถูกแทนที่ (ถอดออกจาก allow-list และถูก revoke โดย cutover 14b)
--   * ห้ามลงทะเบียนฟังก์ชันที่มีพารามิเตอร์ identity (p_user_id, p_admin_user_id, p_actor_user_id,
--     p_staff_user_id, p_seller_username) — ใช้ app.require_user()/require_staff()/require_admin() แทน
--   * รูปแบบ signature: 'public.ชื่อ(ชนิด,ชนิด)' ตามชนิดมาตรฐานของ Postgres (เช่น integer, text, jsonb)
--   * ตารางนี้ไม่มีสิทธิ์ให้ client (RLS เปิด, ไม่มี policy)
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1) ตารางทะเบียน
-- ----------------------------------------------------------------------------

create table if not exists app.client_rpc_registry (
  sig text primary key,
  anon_ok boolean not null default false,
  supersedes text null,
  registered_at timestamptz not null default now(),
  constraint client_rpc_registry_sig_fmt_chk check (sig ~ '^public\.[a-z_][a-z0-9_]*\(.*\)$'),
  constraint client_rpc_registry_supersedes_fmt_chk check (supersedes is null or supersedes ~ '^public\.[a-z_][a-z0-9_]*\(.*\)$')
);

comment on table app.client_rpc_registry is
  'ทะเบียน RPC ที่ client เรียกได้ (authenticated; anon เฉพาะ anon_ok) — cutover ใช้เป็น allow-list; ตัวนี้ไม่มีสิทธิ์ให้ client';

alter table app.client_rpc_registry enable row level security;
revoke all on table app.client_rpc_registry from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 2) ลงทะเบียน (idempotent) — ตรวจว่ามีฟังก์ชันจริง, ไม่มีพารามิเตอร์ identity, ไม่แทนที่ตัวเอง
-- ----------------------------------------------------------------------------

create or replace function app.register_client_rpc(
  p_sig text,
  p_anon_ok boolean default false,
  p_supersedes text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_oid oid;
  v_args text;
begin
  if p_sig is null or p_sig !~ '^public\.[a-z_][a-z0-9_]*\(.*\)$' then
    raise exception using errcode = '22023', message = 'รูปแบบ signature ไม่ถูกต้อง', detail = 'INVALID_SIGNATURE';
  end if;

  v_oid := to_regprocedure(p_sig);
  if v_oid is null then
    raise exception using errcode = 'P0002', message = 'ไม่พบฟังก์ชันตาม signature ที่ลงทะเบียน: ' || p_sig, detail = 'SIGNATURE_NOT_FOUND';
  end if;

  v_args := pg_get_function_identity_arguments(v_oid);
  if exists (
    select 1
    from unnest(array['p_user_id', 'p_admin_user_id', 'p_actor_user_id', 'p_staff_user_id', 'p_seller_username']) n
    where v_args ~ ('(^|, )' || n || ' ')
  ) then
    raise exception using errcode = '22023',
      message = 'ฟังก์ชันที่ client เรียกห้ามรับพารามิเตอร์ตัวตน (ใช้ app.require_user() แทน)',
      detail = 'IDENTITY_PARAM_FORBIDDEN';
  end if;

  if p_supersedes is not null and p_supersedes = p_sig then
    raise exception using errcode = '22023', message = 'signature ที่แทนที่ต้องไม่ใช่ตัวเอง', detail = 'SELF_SUPERSEDE';
  end if;

  insert into app.client_rpc_registry (sig, anon_ok, supersedes)
  values (p_sig, coalesce(p_anon_ok, false), p_supersedes)
  on conflict (sig) do update
    set anon_ok = excluded.anon_ok,
        supersedes = excluded.supersedes,
        registered_at = now();
end;
$$;

comment on function app.register_client_rpc(text, boolean, text) is
  'ลงทะเบียน RPC ที่ client เรียกได้ (ใช้ท้ายไฟล์ migration ของฟังก์ชันนั้น); anon_ok = อนุญาต anon; supersedes = signature เก่าที่ถูกถอด';

revoke all on function app.register_client_rpc(text, boolean, text) from public, anon, authenticated;

commit;
