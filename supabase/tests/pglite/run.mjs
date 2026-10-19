// run.mjs — PGlite migration/smoke harness for PlookPinto (branch feature/bank-payment-escrow)
// Usage: node run.mjs [--second-pass] [--smoke] [--cutover] [--contract]
//
//   Apply order:
//     00_supabase_stubs.sql -> 01_legacy_public.sql -> 01b_legacy_extra.sql
//     -> every supabase/migrations/*.sql in filename order
//     -> _helpers.sql (test.* helpers; not a smoke file)
//   --second-pass : re-run every migration file (idempotency check)
//   --smoke       : run smoke_*.sql by stage (see below); exit 1 on any SQL error,
//                   or when a smoke file that ran reports zero TESTn PASSED notices
//   --cutover     : after the pre-cutover smokes, apply supabase/cutover/20261017000900_auth_cutover_rls.sql
//                   TWICE (idempotency), run the "cutover" smokes, then
//                   supabase/cutover/rollback_auth_cutover.sql, run the "rollback" smokes,
//                   and re-apply cutover so the DB is back in the cutover state
//   --contract    : implies --cutover; then apply supabase/manual/20270101000000_auth_contract.sql
//                   TWICE and run the "contract" smokes
//
//   Smoke stage = the header line `-- stage: pre|cutover|rollback|contract` in the file
//   (default `pre` when absent). Smoke files of a stage that is not reached are reported SKIPPED.
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
// This file lives at <repo>/supabase/tests/pglite/run.mjs
const REPO = path.join(HERE, '..', '..', '..');
const SUPA = path.join(REPO, 'supabase');
const MIG_DIR = path.join(SUPA, 'migrations');
const CUTOVER = path.join(SUPA, 'cutover', '20261017000900_auth_cutover_rls.sql');
const ROLLBACK = path.join(SUPA, 'cutover', 'rollback_auth_cutover.sql');
const CONTRACT = path.join(SUPA, 'manual', '20270101000000_auth_contract.sql');

const STUB_AND_LEGACY_FILES = [
  path.join(HERE, '00_supabase_stubs.sql'),
  path.join(HERE, '01_legacy_public.sql'),
  path.join(HERE, '01b_legacy_extra.sql'),
];

// All migrations of THIS branch, in filename order.
const MIGRATION_FILES = fs.readdirSync(MIG_DIR)
  .filter((n) => n.endsWith('.sql'))
  .sort()
  .map((n) => path.join(MIG_DIR, n));

const HELPERS_FILE = path.join(HERE, '_helpers.sql');
const isMigration = (f) => f.startsWith(MIG_DIR);

const args = new Set(process.argv.slice(2));
const DO_CUTOVER = args.has('--cutover') || args.has('--contract');
const DO_CONTRACT = args.has('--contract');

// Notices (RAISE NOTICE from smoke tests) — collected per smoke file.
let noticeSink = null;
const onNotice = (n) => { if (noticeSink) noticeSink(n.message || String(n)); };

function summarizeNotices(lines) {
  const passed = lines.filter((l) => /^TEST\d+[a-z]? PASSED/.test(l)).length;
  const skipped = lines.filter((l) => /^TEST\d+[a-z]? SKIPPED/.test(l)).length;
  return { passed, skipped };
}

function stageOf(file) {
  const head = fs.readFileSync(file, 'utf8').split('\n').slice(0, 15).join('\n');
  const m = head.match(/^--\s*stage:\s*(\w+)/m);
  return m ? m[1] : 'pre';
}

async function runSmokeFile(db, file) {
  const name = path.basename(file);
  const sql = fs.readFileSync(file, 'utf8');
  const lines = [];
  noticeSink = (m) => lines.push(m);
  // every smoke file starts as the table owner with no JWT claims
  await db.exec(`reset role; select set_config('request.jwt.claims', '', false);`);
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
    return { name, ok: passed > 0, passed, skipped, error: passed > 0 ? null : 'no TESTn PASSED notice' };
  } catch (e) {
    const { passed, skipped } = summarizeNotices(lines);
    console.error(`== ${name}: FAILED (PASSED ${passed} before failure, SKIPPED ${skipped})`);
    console.error(e.message || e);
    return { name, ok: false, passed, skipped, error: e.message || String(e) };
  } finally {
    noticeSink = null;
  }
}

async function applyFile(db, label, file) {
  process.stdout.write(`== ${label} ... `);
  try {
    await db.exec(fs.readFileSync(file, 'utf8'));
    console.log('OK');
  } catch (e) {
    console.log('FAIL');
    console.error(`---- ERROR in ${file} (${label}) ----`);
    console.error(e.message || e);
    throw e;
  }
}

async function main() {
  const db = new PGlite({ extensions: { pgcrypto, pg_trgm } });
  const summary = [];
  let failedHard = false;

  try {
    for (const f of [...STUB_AND_LEGACY_FILES, ...MIGRATION_FILES]) {
      await applyFile(db, path.basename(f), f);
    }
    console.log('\nAll files applied successfully (first pass).');

    if (args.has('--second-pass')) {
      console.log('\n== Re-running MIGRATION files only (idempotency check) ==');
      for (const f of MIGRATION_FILES.filter(isMigration)) {
        await applyFile(db, 're-run ' + path.basename(f), f);
      }
      console.log('\nAll migration files are idempotent (second pass OK).');
    }

    await applyFile(db, '_helpers.sql', HELPERS_FILE);

    const runStage = async (stage) => {
      const smokeFiles = fs.readdirSync(HERE)
        .filter((n) => /^smoke_.*\.sql$/.test(n))
        .sort()
        .map((n) => path.join(HERE, n));
      console.log(`\n== Smoke stage: ${stage} ==`);
      for (const f of smokeFiles) {
        const st = stageOf(f);
        if (st !== stage) continue;
        summary.push({ stage, ...(await runSmokeFile(db, f)) });
      }
    };

    if (args.has('--smoke')) {
      // Real Supabase grants service_role broad direct table access by default;
      // our stub roles do not, so grant it here before smoke tests that poke
      // tables directly as service_role. SECURITY DEFINER RPCs do not need this.
      // The legacy dump sets client_min_messages = warning, which would hide the
      // RAISE NOTICE 'TESTn PASSED' lines counted below.
      await db.exec(`
        set client_min_messages = notice;
        grant all privileges on all tables in schema public, storage, auth to service_role;
        grant all privileges on all sequences in schema public, storage, auth to service_role;
      `);
      await runStage('pre');

      // smoke files of stages that are not requested are reported as skipped
      const skippedStages = [];
      if (!DO_CUTOVER) skippedStages.push('cutover', 'rollback', 'contract');
      for (const f of fs.readdirSync(HERE).filter((n) => /^smoke_.*\.sql$/.test(n))) {
        const st = stageOf(path.join(HERE, f));
        if (skippedStages.includes(st)) summary.push({ stage: st, name: f, ok: true, passed: 0, skipped: 0, note: 'SKIPPED (stage not requested)' });
      }
    }

    if (DO_CUTOVER) {
      await applyFile(db, 'cutover #1', CUTOVER);
      await applyFile(db, 'cutover #2 (idempotency)', CUTOVER);
      if (args.has('--smoke')) await runStage('cutover');
      await applyFile(db, 'rollback', ROLLBACK);
      if (args.has('--smoke')) await runStage('rollback');
      await applyFile(db, 'cutover (re-apply after rollback)', CUTOVER);
    }

    if (DO_CONTRACT) {
      // จำลองการ import ผู้ใช้เดิมทั้งหมดเข้า Supabase Auth ก่อน contract (contract ปฏิเสธถ้ายังมีผู้ใช้ไม่มี auth_user_id)
      await db.exec(`select test.link_legacy_users();`);
      await applyFile(db, 'contract #1', CONTRACT);
      await applyFile(db, 'contract #2 (idempotency)', CONTRACT);
      if (args.has('--smoke')) await runStage('contract');
    }
  } catch (e) {
    failedHard = true;
    process.exitCode = 1;
  }

  if (args.has('--smoke')) {
    console.log('\n== Smoke summary ==');
    console.table(summary.map((s) => ({
      stage: s.stage,
      file: s.name,
      result: s.note ? 'SKIPPED' : (s.ok ? 'OK' : 'FAILED'),
      passed: s.passed,
      skipped: s.skipped,
    })));
    const failed = summary.filter((s) => !s.ok);
    const totalPassed = summary.reduce((a, s) => a + s.passed, 0);
    console.log(`Total TEST PASSED: ${totalPassed}`);
    if (failed.length > 0) {
      process.exitCode = 1;
      for (const s of failed) console.error(`FAILED: ${s.name} -> ${s.error}`);
    }
  }
  if (failedHard) console.error('Harness stopped on a hard error (see above).');

  await db.close();
}

main();
