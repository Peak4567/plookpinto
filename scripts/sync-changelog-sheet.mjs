#!/usr/bin/env node
/**
 * PlookPinto Automated Changelog -> Google Sheets Sync
 *
 * Automatically inspects git commits pushed (via local `.githooks/pre-push` or
 * GitHub Actions), maps changed files to human-readable Thai screen/page/API
 * names, computes the next SemVer version and Log ID, and appends rows to the
 * "รายละเอียดการอัปเดต" tab (plus adds any new version to "ภาพรวมเวอร์ชั่น").
 *
 * Authentication modes (checked in order):
 *   1. GOOGLE_SERVICE_ACCOUNT_JSON / GOOGLE_SERVICE_ACCOUNT_FILE (Sheets API v4)
 *   2. GSHEET_WEBHOOK_URL                                        (Apps Script Web App)
 *   3. --dry-run                                                 (Preview without writing)
 */

import { execSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

/** Load simple KEY=VALUE lines from local env files without overwriting existing env vars. */
function loadLocalEnvFiles() {
  const candidates = [
    path.join(REPO_ROOT, '.env.gsheet.local'),
    path.join(REPO_ROOT, '.env.local'),
    path.join(REPO_ROOT, '.env'),
  ];
  for (const filePath of candidates) {
    if (!fs.existsSync(filePath)) continue;
    try {
      const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || line.startsWith('#')) continue;
        const eqIdx = line.indexOf('=');
        if (eqIdx <= 0) continue;
        const key = line.slice(0, eqIdx).trim();
        let val = line.slice(eqIdx + 1).trim();
        if (
          (val.startsWith('"') && val.endsWith('"')) ||
          (val.startsWith("'") && val.endsWith("'"))
        ) {
          val = val.slice(1, -1);
        }
        if (key && !(key in process.env)) {
          process.env[key] = val;
        }
      }
    } catch {
      // Ignore unreadable env file
    }
  }
}

loadLocalEnvFiles();

const DEFAULT_SPREADSHEET_ID = '19YQJZ56GGhHZBSlPIDJy5u6FQpazf2QwNSX4I778j4k';
const DETAIL_SHEET = 'รายละเอียดการอัปเดต';
const OVERVIEW_SHEET = 'ภาพรวมเวอร์ชั่น';

const args = process.argv.slice(2);
const isDryRun = args.includes('--dry-run');

function getArg(flag) {
  const idx = args.indexOf(flag);
  return idx >= 0 && args[idx + 1] ? args[idx + 1] : '';
}

const SPREADSHEET_ID =
  getArg('--spreadsheet-id') ||
  process.env.GSHEET_SPREADSHEET_ID ||
  DEFAULT_SPREADSHEET_ID;

const REPO_URL =
  process.env.GITHUB_SERVER_URL && process.env.GITHUB_REPOSITORY
    ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}`
    : 'https://github.com/Peak4567/plookpinto';

function git(cmd) {
  return execSync(`git ${cmd}`, { encoding: 'utf8', cwd: REPO_ROOT }).trim();
}

const CURRENT_BRANCH =
  getArg('--branch') ||
  process.env.GITHUB_REF_NAME ||
  (() => {
    try {
      return git('branch --show-current');
    } catch {
      return 'main';
    }
  })();

/** Map file path to a human-readable Thai page/module label. */
function describeFile(filePath) {
  const p = filePath.replace(/\\/g, '/');

  // Mobile app screens
  const appMatch = p.match(/^plookpinto-frontend\/src\/app\/\(tabs\)\/(.+)\.tsx?$/);
  if (appMatch) {
    const route = appMatch[1];
    const routeMap = [
      [/^home\//, 'หน้าแรก (home)'],
      [/^search\//, 'หน้าค้นหา (search)'],
      [/^cart\//, 'หน้าตะกร้าสินค้า (cart)'],
      [/^coupons\//, 'หน้าคูปองส่วนลด (coupons)'],
      [/^promotions\//, 'หน้าโปรโมชัน (promotions)'],
      [/^payment\//, 'หน้าชำระเงิน QR (payment)'],
      [/^order\/track\//, 'หน้าติดตามพัสดุ (order/track)'],
      [/^history\//, 'หน้าประวัติคำสั่งซื้อ (history)'],
      [/^review\//, 'หน้ารีวิวสินค้า (review)'],
      [/^login\//, 'หน้าเข้าสู่ระบบ (login)'],
      [/^register\//, 'หน้าสมัครสมาชิก (register)'],
      [/^account\/wallet/, 'หน้ากระเป๋าเงินและเติมเงิน QR (account/wallet)'],
      [/^account\/open-shop\/add-product/, 'หน้าเพิ่ม/แก้ไขสินค้า (open-shop/add-product)'],
      [/^account\/open-shop\//, 'หน้าร้านค้าเกษตรกร (open-shop)'],
      [/^account\/bank-account/, 'หน้าบัญชีธนาคารรับเงิน (bank-account)'],
      [/^account\/change-email/, 'หน้าเปลี่ยนอีเมล (change-email)'],
      [/^account\/change-phone/, 'หน้าเปลี่ยนเบอร์โทร (change-phone)'],
      [/^account\//, 'หน้าบัญชีผู้ใช้ (account)'],
      [/^manage-shop\//, 'หน้าจัดการร้านค้า/สินค้า (manage-shop)'],
      [/^product-stock\//, 'หน้าสต็อกสินค้า (product-stock)'],
      [/^income\//, 'หน้าสรุปรายได้ (income)'],
      [/^order-count\//, 'หน้าจำนวนออเดอร์ (order-count)'],
      [/^shop-rating\//, 'หน้าคะแนนร้านค้า (shop-rating)'],
      [/^chat\//, 'หน้าแชท (chat)'],
      [/^ai-chat\//, 'หน้าแชท AI ผู้ช่วย (ai-chat)'],
      [/^notification\//, 'หน้าแจ้งเตือน (notification)'],
      [/^help-center\//, 'หน้าศูนย์ช่วยเหลือ/แจ้งปัญหา (help-center)'],
      [/^video\//, 'หน้าวิดีโอเกษตร (video)'],
      [/^legal\//, 'หน้าข้อกำหนด/PDPA (legal)'],
      [/^staff\/qc/, 'หน้าพนักงานตรวจ QC (staff/qc)'],
      [/^staff\/pickup/, 'หน้าจุดรับสินค้า (staff/pickup)'],
      [/^staff\/pack-list/, 'หน้าแพ็กสินค้า (staff/pack-list)'],
      [/^staff\/receive/, 'หน้ารับเข้าสินค้า (staff/receive)'],
      [/^staff\//, 'หน้าพนักงาน (staff)'],
      [/^admin\//, 'หน้าแอดมินในแอป (admin)'],
    ];
    for (const [re, label] of routeMap) {
      if (re.test(route)) return `${label} [${route}]`;
    }
    return `หน้าแอป (${route})`;
  }

  if (p.startsWith('plookpinto-frontend/src/components/')) {
    return `UI Component (${path.posix.basename(p)})`;
  }
  if (p.startsWith('plookpinto-frontend/src/lib/') || p.startsWith('plookpinto-frontend/src/context/')) {
    return `App Lib/Context (${path.posix.basename(p)})`;
  }
  if (p.startsWith('plookpinto-frontend/src/theme/')) {
    return `Design Tokens (${path.posix.basename(p)})`;
  }

  // Web Admin (Pinto Agri-Hub)
  const adminPage = p.match(/^plookpinto-admin\/src\/app\/(?:\([^)]+\)\/)?(.+)\/page\.tsx$/);
  if (adminPage) {
    return `Pinto Agri-Hub: หน้า /${adminPage[1]}`;
  }
  if (p === 'plookpinto-admin/src/app/(dashboard)/page.tsx') {
    return 'Pinto Agri-Hub: หน้า Dashboard ภาพรวม';
  }
  if (p.startsWith('plookpinto-admin/src/app/actions/')) {
    return `Pinto Agri-Hub Action (${path.posix.basename(p)})`;
  }
  if (p.startsWith('plookpinto-admin/')) {
    return `Pinto Agri-Hub (${path.posix.basename(p)})`;
  }

  // Backend
  if (p.startsWith('plookpinto-backend/src/payments/providers/')) {
    return `Payment Provider (${path.posix.basename(p)})`;
  }
  if (p.startsWith('plookpinto-backend/src/payments/')) {
    return `Payment/Wallet API (${path.posix.basename(p)})`;
  }
  if (p === 'plookpinto-backend/src/auth-routes.ts') {
    return 'Auth API (auth-routes.ts)';
  }
  if (p.startsWith('plookpinto-backend/')) {
    return `Backend (${path.posix.basename(p)})`;
  }

  // Supabase
  if (p.startsWith('supabase/migrations/')) {
    return `DB Migration (${path.posix.basename(p)})`;
  }
  if (p.startsWith('supabase/functions/')) {
    return `Edge Function (${p.split('/')[2] || path.posix.basename(p)})`;
  }
  if (p.startsWith('supabase/')) {
    return `Supabase (${path.posix.basename(p)})`;
  }
  if (p.startsWith('scripts/') || p.startsWith('.githooks/')) {
    return `Automation Script (${path.posix.basename(p)})`;
  }

  return p;
}

/** Pick exact dropdown value from ตั้งค่าและคู่มือ!A5:A15 */
function classifyModule(files, subject) {
  const s = subject.toLowerCase();

  // 1. Honor explicit Conventional Commit scope first (e.g. feat(ui):, fix(auth):)
  const scopeMatch = s.match(/^[a-z]+\(([^)]+)\)!?:/);
  if (scopeMatch) {
    const scope = scopeMatch[1].trim();
    if (/^(ui|ux|theme|core|design|layout)$/.test(scope)) return 'UI/UX & Core';
    if (/^(auth|otp|login|account|profile|security)$/.test(scope)) return 'Auth & Account';
    if (/^(admin|staff|overview|kri|rbac|portal|school-ops)$/.test(scope)) return 'Admin & Staff';
    if (/^(payment|checkout|qr)$/.test(scope)) return 'Checkout & QR';
    if (/^(escrow|payout|wallet)$/.test(scope)) return 'Escrow & Payout';
    if (/^(cart|promo|coupon|coupons)$/.test(scope)) return 'Cart & Promo';
    if (/^(order|orders|tracking|shipping)$/.test(scope)) return 'Order Tracking';
    if (/^(return|refund|ticket|support)$/.test(scope)) return 'Return & Ticket';
    if (/^(home|search|product|products|shop)$/.test(scope)) return 'Home & Search';
    if (/^(backend|cron|db|migration|ci|dev|infra|hooks)$/.test(scope)) return 'Cron & Backend';
  }

  // 2. Fall back to path/subject heuristics
  const all = files.join('\n').toLowerCase();
  if (/\b(payment|qr|kbank|truemoney|wallet|topup)\b/.test(s)) {
    return 'Checkout & QR';
  }
  if (/\b(otp|auth|login|register|rls|step-up|password|session)\b/.test(s)) {
    return 'Auth & Account';
  }
  if (/plookpinto-admin\/|\/(admin|staff)\//.test(all)) {
    return 'Admin & Staff';
  }
  if (/\/payment\/|payments\/|checkout|qr/.test(all)) {
    return 'Checkout & QR';
  }
  if (/payout|escrow|wallet|bank-account|income/.test(all) || /\b(escrow|payout)\b/.test(s)) {
    return 'Escrow & Payout';
  }
  if (/return|ticket|help-center|report-problem/.test(all)) {
    return 'Return & Ticket';
  }
  if (/\/order\/|\/history\//.test(all) || /\border\b/.test(s)) {
    return 'Order Tracking';
  }
  if (/\/(cart|coupons|promotions)\//.test(all)) {
    return 'Cart & Promo';
  }
  if (/\/(home|search)\//.test(all) && !/components\/ui\//.test(all)) {
    return 'Home & Search';
  }
  if (/plookpinto-backend\/|supabase\/|scripts\/|\.github\/|\.githooks\//.test(all)) {
    return 'Cron & Backend';
  }
  if (/plookpinto-frontend\//.test(all)) {
    return 'UI/UX & Core';
  }
  return 'อื่นๆ (Other)';
}

/** Pick exact dropdown value from ตั้งค่าและคู่มือ!B5:B9 */
function classifyType(subject, body, files) {
  const text = `${subject}\n${body}`.toLowerCase();
  if (/breaking change|^[a-z]+(\([^)]+\))?!:/.test(text)) return 'Breaking Change';
  if (/\b(security|rls|jwt|csrf|xss|auth bypass|step-up|hardening|vulnerability)\b/.test(text)) return 'Security';
  if (/^fix(\([^)]+\))?:|\b(fix|bug|แก้บั๊ก|แก้ไข|error|crash)\b/.test(text)) return 'Bug Fix';
  if (/^feat(\([^)]+\))?:|\b(add|implement|สร้าง|เพิ่ม|update)\b/.test(text)) return 'Feature';
  if (files.some((f) => f.includes('supabase/migrations/'))) return 'Feature';
  return 'Improvement';
}

/** Pick exact dropdown value from ตั้งค่าและคู่มือ!D5:D9 */
function classifyOwner(files, moduleName) {
  if (moduleName === 'Checkout & QR' || moduleName === 'Escrow & Payout') return 'Payment Team';
  if (files.some((f) => f.startsWith('plookpinto-admin/'))) return 'Admin / Product';
  if (files.some((f) => f.startsWith('plookpinto-backend/') || f.startsWith('supabase/'))) {
    return 'Backend Team (Supabase)';
  }
  if (files.some((f) => f.startsWith('plookpinto-frontend/'))) return 'Mobile Team (Expo)';
  return 'Admin / Product';
}

function summarizeImpact(files) {
  const impacts = [];
  const migrations = files.filter((f) => f.startsWith('supabase/migrations/'));
  if (migrations.length > 0) {
    impacts.push(`ต้องรัน DB Migration (${migrations.map((m) => path.posix.basename(m)).join(', ')})`);
  }
  if (files.some((f) => f.endsWith('package.json'))) {
    impacts.push('มีการปรับ dependencies (แนะนำให้รัน npm install)');
  }
  if (files.some((f) => f.includes('.env'))) {
    impacts.push('มีการอัปเดตตัวแปรสภาพแวดล้อม (.env)');
  }
  if (files.some((f) => f.endsWith('app.json'))) {
    impacts.push('มีการปรับตั้งค่า Expo app.json');
  }
  return impacts.length > 0 ? impacts.join('; ') : 'ไม่มีผลกระทบต่อโครงสร้างฐานข้อมูลเดิม';
}

function formatBangkokDate(isoOrUnix) {
  const d = isoOrUnix ? new Date(isoOrUnix) : new Date();
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

function parseSemver(v) {
  const m = String(v || '').trim().match(/^v?(\d+)\.(\d+)\.(\d+)$/);
  if (!m) return null;
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]) };
}

function bumpSemver(current, types) {
  const base = parseSemver(current) || { major: 1, minor: 2, patch: 0 };
  if (types.includes('Breaking Change')) {
    return `v${base.major + 1}.0.0`;
  }
  if (types.includes('Feature')) {
    return `v${base.major}.${base.minor + 1}.0`;
  }
  return `v${base.major}.${base.minor}.${base.patch + 1}`;
}

function getCommitsToLog() {
  const fromArg = getArg('--from') || process.env.GIT_BEFORE_SHA || '';
  const toArg = getArg('--to') || process.env.GIT_AFTER_SHA || 'HEAD';
  const zeroSha = /^0+$/;

  let range;
  if (fromArg && !zeroSha.test(fromArg)) {
    range = `${fromArg}..${toArg}`;
  } else {
    range = `${toArg}~1..${toArg}`;
  }

  let hashes = [];
  try {
    const raw = git(`rev-list --no-merges --reverse ${range}`);
    hashes = raw ? raw.split(/\r?\n/).filter(Boolean) : [];
  } catch {
    const single = git(`rev-parse ${toArg}`);
    hashes = single ? [single] : [];
  }

  // Fallback for merge-only push if no non-merge commits found
  if (hashes.length === 0) {
    try {
      const raw = git(`rev-list --reverse ${range}`);
      hashes = raw ? raw.split(/\r?\n/).filter(Boolean) : [];
    } catch {
      hashes = [];
    }
  }

  const commits = [];
  for (const hash of hashes) {
    const shortHash = git(`rev-parse --short ${hash}`);
    const subject = git(`show -s --format=%s ${hash}`);
    const body = git(`show -s --format=%b ${hash}`);
    const author = git(`show -s --format=%an ${hash}`);
    const authorDate = git(`show -s --format=%aI ${hash}`);
    const filesRaw = git(`diff-tree --no-commit-id --name-only -r ${hash}`);
    const files = filesRaw ? filesRaw.split(/\r?\n/).filter(Boolean) : [];

    if (files.length === 0) continue;

    commits.push({
      hash,
      shortHash,
      subject,
      body,
      author,
      date: formatBangkokDate(authorDate),
      files,
    });
  }
  return commits;
}

/** Rank changed files so user-facing pages, APIs, and migrations appear first in sheet summaries. */
function filePriority(filePath) {
  const p = filePath.replace(/\\/g, '/');
  if (/package-lock\.json$|__tests__\/|\.test\.tsx?$/.test(p)) return 90;
  if (/^plookpinto-frontend\/src\/app\/\(tabs\)\//.test(p)) return 10;
  if (/^plookpinto-admin\/src\/app\/.*page\.tsx$/.test(p)) return 12;
  if (/^plookpinto-backend\/src\/(payments\/|auth-routes)/.test(p)) return 15;
  if (/^supabase\/migrations\//.test(p)) return 18;
  if (/^plookpinto-admin\/src\/app\/actions\//.test(p)) return 25;
  if (/^supabase\/functions\//.test(p)) return 28;
  if (/^plookpinto-frontend\/src\/(components|lib|theme)\//.test(p)) return 35;
  if (/^scripts\/|^\.githooks\/|^\.github\//.test(p)) return 45;
  return 60;
}

function summarizeChangedAreas(files) {
  const sorted = [...files].sort((a, b) => filePriority(a) - filePriority(b));
  const primary = sorted.filter((f) => filePriority(f) < 90);
  const pool = primary.length > 0 ? primary : sorted;
  const uniqueAreas = [...new Set(pool.map(describeFile))];
  const shown = uniqueAreas.slice(0, 8).join(', ');
  const remaining = files.length - Math.min(uniqueAreas.length, 8);
  return remaining > 0 ? `${shown} และอีก ${remaining} ไฟล์ (รวม ${files.length} ไฟล์)` : shown;
}

function buildRowsForCommits(commits, existingDetailRows, overviewValues) {
  let maxLogNum = 0;
  const loggedHashes = new Set();
  for (const row of existingDetailRows) {
    const m = String(row[0] || '').match(/^LOG-(\d+)$/i);
    if (m) maxLogNum = Math.max(maxLogNum, Number(m[1]));
    const note = String(row[10] || '');
    for (const hMatch of note.matchAll(/\b[0-9a-f]{7,40}\b/gi)) {
      loggedHashes.add(hMatch[0].toLowerCase());
    }
  }

  const freshCommits = commits.filter(
    (c) => !loggedHashes.has(c.shortHash.toLowerCase()) && !loggedHashes.has(c.hash.toLowerCase()),
  );
  if (freshCommits.length === 0) {
    return { freshCommits: [], newRows: [], existingVersions: [], totalRowIndex: -1, filterRowIndex: -1, targetVersion: '' };
  }

  const existingVersions = [];
  let totalRowIndex = -1;
  let filterRowIndex = -1;
  for (let i = 0; i < overviewValues.length; i++) {
    const colB = String(overviewValues[i]?.[1] || '').trim();
    if (colB === 'รวมทั้งหมด') totalRowIndex = i;
    if (colB === 'เลือกเวอร์ชั่น:') filterRowIndex = i;
    if (i >= 2 && (totalRowIndex === -1 || i < totalRowIndex) && /^v\d+\.\d+\.\d+$/.test(colB)) {
      existingVersions.push(colB);
    }
  }

  const currentLatestVersion = existingVersions[0] || 'v1.2.0';
  const commitTypes = freshCommits.map((c) => classifyType(c.subject, c.body, c.files));
  const explicitVersion = (process.env.RELEASE_VERSION || getArg('--version') || '').trim();
  const targetVersion = explicitVersion || bumpSemver(currentLatestVersion, commitTypes);
  const branchTag = CURRENT_BRANCH && CURRENT_BRANCH !== 'main' ? ` [branch: ${CURRENT_BRANCH}]` : '';

  const newRows = freshCommits.map((c, idx) => {
    const logId = `LOG-${String(maxLogNum + idx + 1).padStart(3, '0')}`;
    const moduleName = classifyModule(c.files, c.subject);
    const updateType = classifyType(c.subject, c.body, c.files);
    const owner = classifyOwner(c.files, moduleName);
    const impact = summarizeImpact(c.files);
    const techSummary = summarizeChangedAreas(c.files);

    return [
      logId,
      targetVersion,
      c.date,
      moduleName,
      updateType,
      c.subject,
      techSummary,
      impact,
      'Released',
      owner,
      `Commit: ${c.shortHash} (${c.author})${branchTag} ${REPO_URL}/commit/${c.hash}`,
    ];
  });

  return {
    freshCommits,
    newRows,
    existingVersions,
    totalRowIndex,
    filterRowIndex,
    targetVersion,
  };
}

// ---------------------------------------------------------------------------
// Auth Mode 1: Google Sheets API v4 (Service Account JWT, zero external deps)
// ---------------------------------------------------------------------------

function base64Url(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(input, 'utf8');
  return buf.toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

async function getServiceAccountToken(saJson) {
  const sa = typeof saJson === 'string' ? JSON.parse(saJson) : saJson;
  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64Url(
    JSON.stringify({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/spreadsheets',
      aud: 'https://oauth2.googleapis.com/token',
      iat: now,
      exp: now + 3600,
    }),
  );
  const signingInput = `${header}.${claim}`;
  const sign = crypto.createSign('RSA-SHA256');
  sign.update(signingInput);
  const signature = base64Url(sign.sign(sa.private_key));
  const assertion = `${signingInput}.${signature}`;

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  const data = await res.json();
  if (!res.ok || !data.access_token) {
    throw new Error(`OAuth token error: ${JSON.stringify(data)}`);
  }
  return data.access_token;
}

async function sheetsApi(token, endpoint, options = {}) {
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}${endpoint}`;
  const res = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  if (!res.ok) {
    throw new Error(`Sheets API ${res.status}: ${text}`);
  }
  return json;
}

async function syncViaServiceAccount(commits, saJson) {
  const token = await getServiceAccountToken(saJson);

  const [detailRes, overviewRes] = await Promise.all([
    sheetsApi(token, `/values/${encodeURIComponent(`'${DETAIL_SHEET}'!A2:K`)}`),
    sheetsApi(token, `/values/${encodeURIComponent(`'${OVERVIEW_SHEET}'!A1:B30`)}`),
  ]);

  const {
    freshCommits,
    newRows,
    existingVersions,
    totalRowIndex,
    filterRowIndex,
    targetVersion,
  } = buildRowsForCommits(commits, detailRes.values || [], overviewRes.values || []);

  if (freshCommits.length === 0) {
    console.log('✅ All commits in this push are already logged in Google Sheets.');
    return;
  }

  await sheetsApi(
    token,
    `/values/${encodeURIComponent(`'${DETAIL_SHEET}'!A:K`)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
    {
      method: 'POST',
      body: JSON.stringify({ values: newRows }),
    },
  );
  console.log(`✅ Appended ${newRows.length} row(s) (${targetVersion}) to '${DETAIL_SHEET}'.`);

  if (!existingVersions.includes(targetVersion) && totalRowIndex > 2) {
    const insertAt = 3;
    await sheetsApi(token, ':batchUpdate', {
      method: 'POST',
      body: JSON.stringify({
        requests: [
          {
            insertDimension: {
              range: {
                sheetId: 0,
                dimension: 'ROWS',
                startIndex: insertAt,
                endIndex: insertAt + 1,
              },
              inheritFromBefore: true,
            },
          },
          {
            copyPaste: {
              source: {
                sheetId: 0,
                startRowIndex: 2,
                endRowIndex: 3,
                startColumnIndex: 1,
                endColumnIndex: 10,
              },
              destination: {
                sheetId: 0,
                startRowIndex: insertAt,
                endRowIndex: insertAt + 1,
                startColumnIndex: 1,
                endColumnIndex: 10,
              },
              pasteType: 'PASTE_NORMAL',
            },
          },
        ],
      }),
    });

    const updatedVersions = [targetVersion, ...existingVersions].map((v) => [v]);
    await sheetsApi(
      token,
      `/values/${encodeURIComponent(`'${OVERVIEW_SHEET}'!B3:B${2 + updatedVersions.length}`)}?valueInputOption=USER_ENTERED`,
      {
        method: 'PUT',
        body: JSON.stringify({ values: updatedVersions }),
      },
    );

    if (filterRowIndex >= 0) {
      const newFilterRow1Based = filterRowIndex + 2;
      await sheetsApi(
        token,
        `/values/${encodeURIComponent(`'${OVERVIEW_SHEET}'!C${newFilterRow1Based}`)}?valueInputOption=USER_ENTERED`,
        {
          method: 'PUT',
          body: JSON.stringify({ values: [[targetVersion]] }),
        },
      );
    }
    console.log(`✅ Registered new version ${targetVersion} in '${OVERVIEW_SHEET}'.`);
  }
}

// ---------------------------------------------------------------------------
// Auth Mode 2: Google Apps Script Webhook (1-minute setup, works locally + CI)
// ---------------------------------------------------------------------------

async function syncViaWebhook(commits, webhookUrl) {
  const commitTypes = commits.map((c) => classifyType(c.subject, c.body, c.files));
  const branchTag = CURRENT_BRANCH && CURRENT_BRANCH !== 'main' ? ` [branch: ${CURRENT_BRANCH}]` : '';
  const payload = {
    secret: process.env.GSHEET_WEBHOOK_SECRET || '',
    bumpHint: commitTypes.includes('Breaking Change')
      ? 'major'
      : commitTypes.includes('Feature')
        ? 'minor'
        : 'patch',
    explicitVersion: (process.env.RELEASE_VERSION || getArg('--version') || '').trim(),
    entries: commits.map((c) => {
      const moduleName = classifyModule(c.files, c.subject);
      const updateType = classifyType(c.subject, c.body, c.files);
      const owner = classifyOwner(c.files, moduleName);
      const techSummary = summarizeChangedAreas(c.files);

      return {
        hash: c.shortHash,
        date: c.date,
        module: moduleName,
        type: updateType,
        title: c.subject,
        details: techSummary,
        impact: summarizeImpact(c.files),
        qaStatus: 'Released',
        owner,
        notes: `Commit: ${c.shortHash} (${c.author})${branchTag} ${REPO_URL}/commit/${c.hash}`,
      };
    }),
  };

  const res = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    redirect: 'follow',
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Webhook error ${res.status}: ${text}`);
  }
  console.log('✅ Synced to Google Sheets via Apps Script webhook:', text);
}

async function main() {
  const commits = getCommitsToLog();
  if (commits.length === 0) {
    console.log('ℹ️ No file-changing commits found in range. Skipping.');
    return;
  }

  if (isDryRun) {
    const preview = commits.map((c, idx) => {
      const moduleName = classifyModule(c.files, c.subject);
      const updateType = classifyType(c.subject, c.body, c.files);
      return {
        logId: `LOG-NEW-${idx + 1}`,
        date: c.date,
        module: moduleName,
        type: updateType,
        title: c.subject,
        details: summarizeChangedAreas(c.files),
        impact: summarizeImpact(c.files),
        qaStatus: 'Released',
        owner: classifyOwner(c.files, moduleName),
        notes: `Commit: ${c.shortHash} (${c.author}) [${CURRENT_BRANCH}]`,
      };
    });
    console.log(JSON.stringify(preview, null, 2));
    return;
  }

  let saJson = (process.env.GOOGLE_SERVICE_ACCOUNT_JSON || '').trim();
  const saFile = (process.env.GOOGLE_SERVICE_ACCOUNT_FILE || '').trim();
  if (!saJson && saFile && fs.existsSync(saFile)) {
    saJson = fs.readFileSync(saFile, 'utf8').trim();
  }
  const webhookUrl = (process.env.GSHEET_WEBHOOK_URL || '').trim();

  if (saJson) {
    await syncViaServiceAccount(commits, saJson);
  } else if (webhookUrl) {
    await syncViaWebhook(commits, webhookUrl);
  } else {
    console.warn(
      '⚠️ [changelog-hook] ยังไม่ได้ตั้งค่า GSHEET_WEBHOOK_URL ใน .env.gsheet.local\n' +
        '   วิธีเปิดใช้งานใน 1 นาที:\n' +
        '   1) เปิด Google Sheet -> Extensions -> Apps Script -> วางโค้ดจาก scripts/google-apps-script-changelog.gs\n' +
        '   2) กด Deploy -> New deployment -> Web app (Execute as: Me, Who has access: Anyone)\n' +
        '   3) นำ URL ไปใส่ในไฟล์ .env.gsheet.local: GSHEET_WEBHOOK_URL=https://script.google.com/macros/s/.../exec',
    );
    process.exitCode = 0;
  }
}

main().catch((err) => {
  console.error('❌ Changelog sync failed:', err);
  process.exit(1);
});
