-- ============================================================================
-- 00_supabase_stubs.sql
-- Reconstructs the parts of the Supabase platform surface that the
-- PlookPinto V2 migrations assume exist (roles, auth schema, storage schema,
-- vault schema, cron schema, net schema). This is NOT a faithful copy of
-- Supabase's internal implementation (those are closed-source / much more
-- elaborate) — it is a best-effort stub that supports the exact subset of
-- behaviour the migrations and smoke tests exercise.
--
-- FIDELITY NOTES (read before trusting any smoke-test result against this):
--   * auth.uid()/auth.role()/auth.jwt() mimic the real GoTrue/PostgREST
--     contract: they read the GUC `request.jwt.claims` (a JSON string) the
--     same way supabase-postgrest-net does. We set this GUC manually with
--     `select set_config('request.jwt.claims', '{"sub":"...", ...}', true)`
--     in tests instead of using a real JWT — functionally equivalent for
--     RLS purposes but does NOT exercise real JWT verification/expiry.
--   * auth.users / auth.identities / auth.sessions are plain tables with
--     only the columns the migrations reference. Real GoTrue tables have
--     many more columns/constraints/triggers (MFA, SSO, etc.) that are
--     entirely absent here.
--   * There is no real `supabase_auth_admin` and no GoTrue server: nothing
--     in this harness calls signUp/signInWithPassword etc. We simulate the
--     *effects* GoTrue would have (inserting into auth.users/auth.sessions)
--     directly in SQL during smoke tests.
--   * storage.buckets/storage.objects are plain tables with RLS, matching
--     the columns the migrations use (id, name, bucket_id, owner, metadata).
--     storage.foldername() is reimplemented (split name on '/', drop last
--     segment). No real file storage, no signed URLs, no upload size
--     enforcement beyond what the migrations encode as SQL triggers.
--   * vault.secrets/vault.decrypted_secrets/vault.create_secret/
--     vault.update_secret are a trivial unencrypted stand-in (pgsodium/
--     Supabase Vault is not available in PGlite). Good enough to prove the
--     svc_secret_* wrapper SQL logic; provides NO real encryption-at-rest
--     guarantee — that part can only be verified against the real project.
--   * cron.schedule()/cron.unschedule() and net.http_post() are no-op stubs
--     that just record their arguments in a log table, so the migration
--     that calls them succeeds and we can assert *that it was called with
--     the right arguments*. They do not actually run anything on a
--     schedule or make any HTTP call.
--   * supabase_admin / supabase_auth_admin / authenticator roles are
--     created only to the extent other stubs reference them (ownership).
--     We do not reproduce Supabase's exact role/privilege graph.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Roles
-- ----------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin noinherit bypassrls;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'supabase_admin') then
    create role supabase_admin noinherit createrole createdb;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticator') then
    create role authenticator noinherit login;
  end if;
end;
$$;

grant anon, authenticated, service_role to authenticator;
grant anon, authenticated, service_role to current_user;

-- ----------------------------------------------------------------------------
-- extensions schema + extensions actually bundled by PGlite
-- ----------------------------------------------------------------------------
create schema if not exists extensions;
-- NOTE: real Supabase installs pgcrypto/pg_trgm into the `extensions`
-- schema and adds it to every role's search_path. PGlite's bundled
-- contrib modules are simpler to load directly into `public` (matching
-- how gen_random_uuid()/gin_trgm_ops are used unqualified throughout the
-- migrations) — behaviourally equivalent for our purposes.
create extension if not exists pgcrypto schema public;
create extension if not exists pg_trgm schema public;
-- keep a gen_random_uuid() alias in extensions. too, since some stub code
-- below references extensions.gen_random_uuid() explicitly
create or replace function extensions.gen_random_uuid()
returns uuid language sql as $$ select public.gen_random_uuid() $$;
grant usage on schema extensions to anon, authenticated, service_role;

-- pg_cron / pg_net / supabase_vault are NOT bundled by PGlite -> stub schemas below.

-- ----------------------------------------------------------------------------
-- auth schema
-- ----------------------------------------------------------------------------
create schema if not exists auth;
grant usage on schema auth to anon, authenticated, service_role;

create table if not exists auth.users (
  id uuid primary key default extensions.gen_random_uuid(),
  email text,
  encrypted_password text,
  email_confirmed_at timestamptz,
  invited_at timestamptz,
  raw_app_meta_data jsonb not null default '{}'::jsonb,
  raw_user_meta_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_sign_in_at timestamptz
);

create table if not exists auth.identities (
  id uuid primary key default extensions.gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provider_id text not null,
  provider text not null default 'email',
  identity_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists auth.sessions (
  id uuid primary key default extensions.gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  not_after timestamptz
);

grant select on auth.users, auth.identities, auth.sessions to anon, authenticated, service_role;
grant all on auth.users, auth.identities, auth.sessions to service_role;

-- auth.uid()/auth.role()/auth.jwt(): mirror Supabase's real implementation,
-- reading GUC request.jwt.claims (set by PostgREST per-request; set manually
-- by our smoke tests via `select set_config('request.jwt.claims', '...', true)`).
create or replace function auth.jwt() returns jsonb
language sql stable
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claims', true), ''),
    '{}'
  )::jsonb
$$;

create or replace function auth.uid() returns uuid
language sql stable
as $$
  select
    coalesce(
      nullif(current_setting('request.jwt.claim.sub', true), ''),
      (auth.jwt() ->> 'sub')
    )::uuid
$$;

create or replace function auth.role() returns text
language sql stable
as $$
  select
    coalesce(
      nullif(current_setting('request.jwt.claim.role', true), ''),
      (auth.jwt() ->> 'role')
    )::text
$$;

grant execute on function auth.jwt() to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
grant execute on function auth.role() to anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- storage schema
-- ----------------------------------------------------------------------------
create schema if not exists storage;
grant usage on schema storage to anon, authenticated, service_role;

create table if not exists storage.buckets (
  id text primary key,
  name text not null,
  owner uuid,
  public boolean not null default false,
  file_size_limit bigint,
  allowed_mime_types text[],
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists storage.objects (
  id uuid primary key default extensions.gen_random_uuid(),
  bucket_id text references storage.buckets(id),
  name text,
  owner uuid,
  metadata jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_accessed_at timestamptz not null default now()
);

alter table storage.objects enable row level security;
alter table storage.buckets enable row level security;

-- storage.foldername(name): same semantics as Supabase's real helper
-- (splits the object path on '/' and drops the last segment == filename).
create or replace function storage.foldername(name text)
returns text[]
language sql stable
as $$
  select case
    when name is null then '{}'::text[]
    else (string_to_array(name, '/'))[1 : array_length(string_to_array(name, '/'), 1) - 1]
  end
$$;

grant select, insert, update, delete on storage.buckets, storage.objects to anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- vault schema (trivial unencrypted stand-in — see fidelity notes above)
-- ----------------------------------------------------------------------------
create schema if not exists vault;
grant usage on schema vault to service_role;

create table if not exists vault.secrets (
  id uuid primary key default extensions.gen_random_uuid(),
  name text unique,
  description text not null default '',
  secret text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace view vault.decrypted_secrets as
  select id, name, description, secret as decrypted_secret, created_at, updated_at
  from vault.secrets;

create or replace function vault.create_secret(p_secret text, p_name text default null, p_description text default '')
returns uuid
language plpgsql
as $$
declare
  v_id uuid;
begin
  insert into vault.secrets (name, description, secret)
  values (p_name, coalesce(p_description, ''), p_secret)
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function vault.update_secret(p_id uuid, p_secret text default null, p_name text default null, p_description text default null)
returns void
language plpgsql
as $$
begin
  update vault.secrets
     set secret = coalesce(p_secret, secret),
         name = coalesce(p_name, name),
         description = coalesce(p_description, description),
         updated_at = now()
   where id = p_id;
end;
$$;

grant all on vault.secrets to service_role;
grant select on vault.decrypted_secrets to service_role;
grant execute on function vault.create_secret(text, text, text) to service_role;
grant execute on function vault.update_secret(uuid, text, text, text) to service_role;

-- ----------------------------------------------------------------------------
-- cron schema (pg_cron is not bundled in PGlite -> no-op stub that just logs
-- what would have been scheduled, so migrations calling cron.schedule() /
-- cron.unschedule() succeed and we can assert the call arguments)
-- ----------------------------------------------------------------------------
create schema if not exists cron;

create table if not exists cron.job (
  jobid bigint generated always as identity primary key,
  jobname text unique,
  schedule text,
  command text,
  active boolean not null default true
);

create or replace function cron.schedule(job_name text, schedule text, command text)
returns bigint
language plpgsql
as $$
declare
  v_id bigint;
begin
  delete from cron.job where jobname = job_name;
  insert into cron.job (jobname, schedule, command) values (job_name, schedule, command)
  returning jobid into v_id;
  return v_id;
end;
$$;

create or replace function cron.unschedule(job_name text)
returns boolean
language plpgsql
as $$
begin
  delete from cron.job where jobname = job_name;
  return true;
end;
$$;

grant usage on schema cron to postgres, service_role, supabase_admin;
grant execute on function cron.schedule(text, text, text) to postgres, service_role, supabase_admin;
grant execute on function cron.unschedule(text) to postgres, service_role, supabase_admin;

-- `CREATE EXTENSION IF NOT EXISTS pg_cron` (used by the order-fulfillment migration) fails in PGlite
-- with "extension pg_cron is not available" because no control file exists. PostgreSQL checks
-- pg_extension BEFORE looking for the control file when IF NOT EXISTS is given, so registering a
-- placeholder pg_extension row makes that statement a no-op. Cron behaviour itself is the stub above.
do $$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    insert into pg_catalog.pg_extension (oid, extname, extowner, extnamespace, extrelocatable, extversion, extconfig, extcondition)
    values (
      (select (coalesce(max(e.oid::bigint), 16000) + 1)::oid from pg_catalog.pg_extension e),
      'pg_cron', (select oid from pg_roles where rolname = current_user), 'pg_catalog'::regnamespace, false, '1.6', null, null
    );
  end if;
end;
$$;

-- ----------------------------------------------------------------------------
-- net schema (pg_net stub — logs calls instead of performing real HTTP)
-- ----------------------------------------------------------------------------
create schema if not exists net;

create table if not exists net.http_request_log (
  id bigint generated always as identity primary key,
  url text,
  method text,
  headers jsonb,
  body jsonb,
  created_at timestamptz not null default now()
);

create or replace function net.http_post(
  url text,
  body jsonb default '{}'::jsonb,
  params jsonb default '{}'::jsonb,
  headers jsonb default '{}'::jsonb,
  timeout_milliseconds int default 5000
) returns bigint
language plpgsql
as $$
declare
  v_id bigint;
begin
  insert into net.http_request_log (url, method, headers, body)
  values (url, 'POST', headers, body)
  returning id into v_id;
  return v_id;
end;
$$;

grant usage on schema net to postgres, service_role, supabase_admin;
grant execute on function net.http_post(text, jsonb, jsonb, jsonb, int) to postgres, service_role, supabase_admin;
