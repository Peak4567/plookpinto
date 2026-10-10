// run.mjs — PGlite migration harness for PlookPinto V2
// Usage: node run.mjs [--second-pass] [--smoke]
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import fs from 'node:fs';
import path from 'node:path';

const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]):/, '$1:'));
// This file lives at <repo>/supabase/tests/pglite/run.mjs
const REPO = path.join(HERE, '..', '..', '..');

const files = [
  path.join(HERE, '00_supabase_stubs.sql'),
  path.join(HERE, '01_legacy_public.sql'),
  path.join(HERE, '01b_legacy_extra.sql'),
  path.join(REPO, 'supabase/migrations/20261005000000_app_version_policy.sql'),
  path.join(REPO, 'supabase/migrations/20261010000100_emergency_hotfix.sql'),
  path.join(REPO, 'supabase/migrations/20261010000200_foundation.sql'),
  path.join(REPO, 'supabase/migrations/20261010000300_storage.sql'),
  path.join(REPO, 'supabase/migrations/20261010000400_catalog_stock.sql'),
  path.join(REPO, 'supabase/migrations/20261010000500_orders_wallet_refunds.sql'),
  path.join(REPO, 'supabase/migrations/20261010000600_payments.sql'),
  path.join(REPO, 'supabase/migrations/20261010000700_shipping.sql'),
  path.join(REPO, 'supabase/migrations/20261010000800_ai_chat.sql'),
  path.join(REPO, 'supabase/migrations/20261010000900_cutover_rls.sql'),
  path.join(REPO, 'supabase/migrations/20261010001000_cron_jobs.sql'),
  path.join(REPO, 'supabase/migrations/20261010001100_security_hardening.sql'),
  path.join(REPO, 'supabase/migrations/20261010001200_shop_social.sql'),
  path.join(REPO, 'supabase/migrations/20261010001300_slip_failure_handling.sql'),
  path.join(REPO, 'supabase/migrations/20261010001400_ratelimit_cleanup.sql'),
];

async function main() {
  const db = new PGlite({ extensions: { pgcrypto, pg_trgm } });
  for (const f of files) {
    const sql = fs.readFileSync(f, 'utf8');
    process.stdout.write(`== running ${path.basename(f)} ... `);
    try {
      await db.exec(sql);
      console.log('OK');
    } catch (e) {
      console.log('FAIL');
      console.error(`---- ERROR in ${f} ----`);
      console.error(e.message || e);
      process.exitCode = 1;
      await db.close();
      return;
    }
  }
  console.log('\nAll files applied successfully (first pass).');

  if (process.argv.includes('--second-pass')) {
    console.log('\n== Re-running MIGRATION files only (idempotency check) ==');
    const migFiles = files.filter(f => f.includes('supabase/migrations') || f.includes('supabase\\migrations'));
    for (const f of migFiles) {
      const sql = fs.readFileSync(f, 'utf8');
      process.stdout.write(`== re-running ${path.basename(f)} ... `);
      try {
        await db.exec(sql);
        console.log('OK');
      } catch (e) {
        console.log('FAIL (NOT IDEMPOTENT)');
        console.error(`---- ERROR in ${f} (second pass) ----`);
        console.error(e.message || e);
        process.exitCode = 1;
        await db.close();
        return;
      }
    }
    console.log('\nAll migration files are idempotent (second pass OK).');
  }

  if (process.argv.includes('--smoke')) {
    const smokeFile = path.join(HERE, 'smoke.sql');
    if (fs.existsSync(smokeFile)) {
      // Real Supabase grants service_role broad direct table access (not
      // just BYPASSRLS) across public/private/storage/auth by default —
      // our stub roles don't get that automatically, so grant it here
      // before running smoke tests that call service_role directly
      // (mirrors reality; SECURITY DEFINER svc_* functions don't need this
      // since they run as the owner, but a few smoke-test assertions poke
      // tables directly as service_role to verify state).
      await db.exec(`
        grant all privileges on all tables in schema public, private, storage, auth to service_role;
        grant all privileges on all sequences in schema public, private, storage, auth to service_role;
      `);
      console.log('\n== Running smoke tests ==');
      const sql = fs.readFileSync(smokeFile, 'utf8');
      try {
        const results = await db.exec(sql);
        results.forEach((r, i) => {
          if (r.rows && r.rows.length) {
            console.log(`-- statement ${i} --`);
            console.table(r.rows);
          }
        });
        console.log('\nSmoke tests completed without SQL error (see output above for assertion results).');
      } catch (e) {
        console.error('SMOKE TEST FAILED');
        console.error(e.message || e);
        process.exitCode = 1;
      }
    }
  }

  await db.close();
}

main();
