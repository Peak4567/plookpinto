// run.mjs — PGlite migration harness for PlookPinto (V2 + V3)
// Usage: node run.mjs [--second-pass] [--smoke]
//   --second-pass : re-run every migration file (idempotency check)
//   --smoke       : run smoke.sql, then every smoke_v3_*.sql in name order
//
// V3 migrations that do not exist yet (other packages still in progress) are
// SKIPPED with a warning instead of failing the run.
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import fs from 'node:fs';
import path from 'node:path';

const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]):/, '$1:'));
// This file lives at <repo>/supabase/tests/pglite/run.mjs
const REPO = path.join(HERE, '..', '..', '..');
const MIG_DIR = path.join(REPO, 'supabase', 'migrations');

const STUB_AND_V2_FILES = [
  path.join(HERE, '00_supabase_stubs.sql'),
  path.join(HERE, '01_legacy_public.sql'),
  path.join(HERE, '01b_legacy_extra.sql'),
  path.join(MIG_DIR, '20261005000000_app_version_policy.sql'),
  path.join(MIG_DIR, '20261010000100_emergency_hotfix.sql'),
  path.join(MIG_DIR, '20261010000200_foundation.sql'),
  path.join(MIG_DIR, '20261010000300_storage.sql'),
  path.join(MIG_DIR, '20261010000400_catalog_stock.sql'),
  path.join(MIG_DIR, '20261010000500_orders_wallet_refunds.sql'),
  path.join(MIG_DIR, '20261010000600_payments.sql'),
  path.join(MIG_DIR, '20261010000700_shipping.sql'),
  path.join(MIG_DIR, '20261010000800_ai_chat.sql'),
  path.join(MIG_DIR, '20261010000900_cutover_rls.sql'),
  path.join(MIG_DIR, '20261010001000_cron_jobs.sql'),
  path.join(MIG_DIR, '20261010001100_security_hardening.sql'),
  path.join(MIG_DIR, '20261010001200_shop_social.sql'),
  path.join(MIG_DIR, '20261010001300_slip_failure_handling.sql'),
  path.join(MIG_DIR, '20261010001400_ratelimit_cleanup.sql'),
];

// V3 migrations in apply order (DESIGN-V3 F.1). M1 must be applied alone on
// the real project; here each file is its own exec call, so that holds too.
const V3_MIGRATION_FILES = [
  '20261013000100_staff_role_enum.sql',       // M1  BE-1
  '20261013000200_legal_consent.sql',         // M2  BE-2
  '20261013000300_account_deletion.sql',      // M3  BE-2
  '20261013000400_settings_v3.sql',           // M4  BE-1
  '20261013000500_push_outbox.sql',           // M5  BE-10
  '20261013000600_coupons.sql',               // M6  BE-3
  '20261013000700_pickup_core.sql',           // M7  BE-4
  '20261013000710_checkout_v3.sql',           // M7b BE-5
  '20261013000720_sales_v3.sql',              // M7c BE-5
  '20261013000800_orders_integration.sql',    // M8  BE-6
  '20261013000900_pickup_staff_ops.sql',      // M9  BE-7
  '20261013001000_qc.sql',                    // M10 BE-8
  '20261013001100_finance_kri.sql',           // M11 BE-9
  '20261013001200_cron_jobs_v3.sql',          // M12 BE-1
  '20261014000100_reviews.sql',               // M13 reviews (DESIGN-REVIEWS)
  '20261014000200_inbox.sql',                 // M14 inbox + announcements (DESIGN-NOTIFICATIONS)
];

// Build the list: V2 files as-is; V3 files only when present on disk.
const files = [];
for (const f of STUB_AND_V2_FILES) files.push(f);
for (const name of V3_MIGRATION_FILES) {
  const full = path.join(MIG_DIR, name);
  if (fs.existsSync(full)) {
    files.push(full);
  } else {
    console.warn(`SKIP: ${name} (ไฟล์ยังไม่มี — รอแพ็กเกจที่เป็นเจ้าของ)`);
  }
}

const isMigration = (f) => f.startsWith(MIG_DIR);

// Notices (RAISE NOTICE from smoke tests) — counted per smoke file.
let noticeSink = null;
const onNotice = (n) => { if (noticeSink) noticeSink(n.message || String(n)); };

function summarizeNotices(lines) {
  const passed = lines.filter((l) => /^TEST\d+[a-z]? PASSED/.test(l)).length;
  const skipped = lines.filter((l) => /^TEST\d+[a-z]? SKIPPED/.test(l)).length;
  return { passed, skipped };
}

async function runSmokeFile(db, file) {
  const name = path.basename(file);
  const sql = fs.readFileSync(file, 'utf8');
  const lines = [];
  noticeSink = (m) => lines.push(m);
  try {
    const results = await db.exec(sql, { onNotice });
    results.forEach((r, i) => {
      if (r.rows && r.rows.length) {
        console.log(`-- ${name} statement ${i} --`);
        console.table(r.rows);
      }
    });
    const { passed, skipped } = summarizeNotices(lines);
    console.log(`== ${name}: OK (PASSED ${passed}, SKIPPED ${skipped})`);
    return { name, ok: true, passed, skipped };
  } catch (e) {
    const { passed, skipped } = summarizeNotices(lines);
    console.error(`== ${name}: FAILED (PASSED ${passed} before failure, SKIPPED ${skipped})`);
    console.error(e.message || e);
    return { name, ok: false, passed, skipped };
  } finally {
    noticeSink = null;
  }
}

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
    const migFiles = files.filter(isMigration);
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
    // Real Supabase grants service_role broad direct table access (not
    // just BYPASSRLS) across public/private/storage/auth by default —
    // our stub roles don't get that automatically, so grant it here
    // before running smoke tests that call service_role directly
    // (mirrors reality; SECURITY DEFINER svc_* functions don't need this
    // since they run as the owner, but a few smoke-test assertions poke
    // tables directly as service_role to verify state).
    // 01_legacy_public.sql sets client_min_messages = warning for the session,
    // which would hide the RAISE NOTICE 'TESTn PASSED' lines we count below.
    await db.exec(`
      set client_min_messages = notice;
      grant all privileges on all tables in schema public, private, storage, auth to service_role;
      grant all privileges on all sequences in schema public, private, storage, auth to service_role;
    `);
    console.log('\n== Running smoke tests ==');

    // Consent fixture for users 1-3 must exist before smoke.sql (M7b checkout
    // requires consent). Runs before smoke.sql; see pre_smoke_consents.sql.
    await db.exec(fs.readFileSync(path.join(HERE, 'pre_smoke_consents.sql'), 'utf8'));

    const summary = [];
    const smokeFile = path.join(HERE, 'smoke.sql');
    if (fs.existsSync(smokeFile)) {
      summary.push(await runSmokeFile(db, smokeFile));
    }

    // V3 smoke files: smoke_v3_00_fixtures.sql first, then name order.
    const v3Smoke = fs.readdirSync(HERE)
      .filter((n) => /^smoke_v3_.*\.sql$/.test(n))
      .sort();
    if (v3Smoke.length === 0) {
      console.warn('WARN: ไม่พบไฟล์ smoke_v3_*.sql');
    }
    for (const n of v3Smoke) {
      summary.push(await runSmokeFile(db, path.join(HERE, n)));
    }

    const failed = summary.filter((s) => !s.ok);
    console.log('\n== Smoke summary ==');
    console.table(summary.map((s) => ({
      file: s.name,
      result: s.ok ? 'OK' : 'FAILED',
      passed: s.passed,
      skipped: s.skipped,
    })));
    if (failed.length > 0) {
      process.exitCode = 1;
    } else {
      console.log('Smoke tests completed without SQL error (see notices above for per-test results).');
    }
  }

  await db.close();
}

main();
