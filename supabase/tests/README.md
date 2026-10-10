# Supabase V2 migration/function tests

This directory holds **local-only** test harnesses for `supabase/migrations/**`
and `supabase/functions/**`. Nothing here ever talks to the real Supabase
project (`ppuuyzsyroexgoluabon`) — everything runs against an in-process
Postgres (PGlite, Postgres compiled to WASM, no Docker/network required).

## 1. Migrations: `pglite/` (PGlite harness)

Runs every migration for real, in order, against a from-scratch Postgres,
then runs a set of RLS/business-logic smoke tests.

```bash
cd supabase/tests/pglite
npm install
node run.mjs                        # apply stubs + legacy schema + all migrations once
node run.mjs --second-pass          # ...then re-apply all migrations again (idempotency check)
node run.mjs --smoke                # ...then run smoke.sql (RLS, orders, refunds, payments, shipments, AI tools)
node run.mjs --second-pass --smoke  # all of the above
```

Files:
- `00_supabase_stubs.sql` — reconstructs the slice of the Supabase platform
  (roles, `auth`, `storage`, `vault`, `cron`, `net` schemas) that the
  migrations depend on but that doesn't exist in plain Postgres/PGlite.
  **This is a best-effort stub, not a copy of Supabase's real
  implementation** — see the fidelity notes at the top of the file before
  trusting any specific result against it.
- `01_legacy_public.sql` — the pre-V2 production schema, reconstructed from
  `plookpinto_db_backup_20260830_0757.sql` (schema + seed data, taken
  verbatim where possible).
- `01b_legacy_extra.sql` — a few extra legacy objects that exist in the live
  app/code but weren't in that dump (`products.sale_price`,
  `shops.selfie_url/address/age/member_count`, `shop_members`,
  `shop_followers`, `shop_videos`, `v_products_with_shop`, legacy RPC stubs,
  plus a second seller + shop + product for more realistic RLS testing).
- `run.mjs` — the Node/PGlite runner described above.
- `smoke.sql` — the actual smoke test assertions (RLS, `create_order_v2`,
  stock ledger invariant, refunds, `svc_confirm_payment` idempotency,
  `upsert_shipment`, `get_public_settings`, AI tool read-only scope, product
  delete permissions, carriers column grants). Any failed assertion raises
  a SQL exception, which aborts the script with a non-zero exit code.

PGlite only bundles a subset of Postgres extensions; this harness uses the
ones the migrations actually need (`pgcrypto`, `pg_trgm`) and stubs the rest
(`pg_cron` -> `cron.*` tables/no-op functions that log what would have been
scheduled, `pg_net` -> `net.http_post()` logging to a table, Supabase Vault
-> a plain unencrypted `vault.secrets` table).

Known harness-only quirks (documented inline in the SQL where they bit us):
the whole multi-statement file passed to `db.exec()` runs as **one single
implicit transaction** (unlike real Supabase, where every PostgREST/RPC call
is its own transaction) — this made the raw `pg_dump` header's
`SET search_path = '';` / `SET row_security = off;` persist for the rest of
the session, and made transaction-local `set_config(..., true)` GUCs used by
the stock ledger leak between unrelated statements in `smoke.sql`. Both are
worked around in the harness scripts, not by weakening any real migration.

## 2. Edge Functions: `deno check` / `deno test`

```bash
npx -y deno check --node-modules-dir=none supabase/functions/<name>/index.ts
npx -y deno test  --node-modules-dir=none supabase/functions/_shared/promptpay.test.ts
```

`--node-modules-dir=none` is needed because the repo has a root
`package.json` (frontend/backend monorepo) that otherwise makes Deno try to
resolve `npm:` specifiers via a local `node_modules` folder instead of its
own global npm cache.

## What this does NOT verify

- Nothing here exercises real Supabase Auth (GoTrue), real Storage (signed
  URLs, actual file upload limits), real Vault encryption, real `pg_cron`
  scheduling, real `pg_net` HTTP calls, or any external API (SlipOK,
  EasySlip, Thailand Post, Anthropic). Those need a real Supabase project
  and real credentials — see DESIGN-V2.md's "VERIFY" markers for exactly
  which behaviors still need to be hand-confirmed by Peak4567 before go-live.
