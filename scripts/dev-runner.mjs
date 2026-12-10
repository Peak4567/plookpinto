#!/usr/bin/env node
/**
 * Staggered dev runner for PlookPinto monorepo.
 * Starts BACKEND + ADMIN first, waits briefly for ADMIN (port 3000) to bind
 * so Next.js and Expo Metro don't thrash disk I/O simultaneously (especially on USB HDDs),
 * then starts FRONTEND (Expo Metro).
 */

import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const isWin = process.platform === 'win32';
const mobileOnly = process.argv.includes('--mobile-only');
const noAndroidLaunch = process.argv.includes('--no-android');
const noWebLaunch = process.argv.includes('--no-web');

const COLORS = {
  BACKEND: '\x1b[34m',
  ADMIN: '\x1b[35m',
  FRONTEND: '\x1b[32m',
  ANDROID: '\x1b[36m',
  WEB: '\x1b[33m',
  RESET: '\x1b[0m',
};

const children = [];
let shuttingDown = false;

function prefixStream(stream, label, isErr = false) {
  let buf = '';
  const color = COLORS[label] || '';
  const out = isErr ? process.stderr : process.stdout;
  stream.on('data', (chunk) => {
    buf += chunk.toString('utf8');
    const lines = buf.split(/\r?\n/);
    buf = lines.pop() ?? '';
    for (const line of lines) {
      out.write(`${color}[${label}]${COLORS.RESET} ${line}\n`);
    }
  });
  stream.on('end', () => {
    if (buf) out.write(`${color}[${label}]${COLORS.RESET} ${buf}\n`);
  });
}

function startService(label, command, cwd) {
  const child = spawn(command, {
    cwd,
    shell: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: process.env,
  });
  children.push({ label, child });
  prefixStream(child.stdout, label, false);
  prefixStream(child.stderr, label, true);
  child.on('exit', (code) => {
    if (!shuttingDown) {
      console.log(`${COLORS[label] || ''}[${label}]${COLORS.RESET} exited with code ${code ?? 0}`);
    }
  });
  return child;
}

function isPortOpen(port) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host: '127.0.0.1', port });
    socket.setTimeout(500);
    socket.on('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.on('error', () => {
      socket.destroy();
      resolve(false);
    });
    socket.on('timeout', () => {
      socket.destroy();
      resolve(false);
    });
  });
}

async function waitForPort(port, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline && !shuttingDown) {
    if (await isPortOpen(port)) return true;
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

function cleanup() {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const { child } of children) {
    if (!child.pid) continue;
    try {
      if (isWin) {
        execSync(`taskkill /PID ${child.pid} /T /F`, { stdio: 'ignore' });
      } else {
        child.kill('SIGTERM');
      }
    } catch {
      // already exited
    }
  }
  process.exit(0);
}

process.on('SIGINT', cleanup);
process.on('SIGTERM', cleanup);

async function warmAdminRoute(timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    await fetch('http://127.0.0.1:3000/login', { signal: controller.signal });
  } catch {
    // Best-effort warmup; proceed to start Expo even if warmup times out
  } finally {
    clearTimeout(timer);
  }
}

function logAndroid(msg) {
  console.log(`${COLORS.ANDROID}[ANDROID]${COLORS.RESET} ${msg}`);
}

function logWeb(msg) {
  console.log(`${COLORS.WEB}[WEB]${COLORS.RESET} ${msg}`);
}

function openInBrowser(url, label) {
  if (noWebLaunch || shuttingDown) return;
  try {
    if (isWin) {
      const p = spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' });
      p.unref();
    } else if (process.platform === 'darwin') {
      const p = spawn('open', [url], { detached: true, stdio: 'ignore' });
      p.unref();
    } else {
      const p = spawn('xdg-open', [url], { detached: true, stdio: 'ignore' });
      p.unref();
    }
    logWeb(`เปิด ${label} ในเบราว์เซอร์อัตโนมัติ: ${url}`);
  } catch (err) {
    logWeb(`ไม่สามารถเปิด ${url} อัตโนมัติได้: ${err instanceof Error ? err.message : String(err)}`);
  }
}

async function launchAdminWebInBrowser() {
  if (mobileOnly || noWebLaunch || shuttingDown) return;
  const ok = await waitForPort(3000, 120000);
  if (!ok || shuttingDown) return;
  // Pre-compile /login before opening the browser tab so the page renders immediately
  await warmAdminRoute(30000);
  if (shuttingDown) return;
  openInBrowser('http://localhost:3000', 'เว็บแอดมิน (Pinto Agri-Hub)');
}

async function launchFrontendWebInBrowser() {
  if (noWebLaunch || shuttingDown) return;
  const ok = await waitForMetroReady(180000);
  if (!ok || shuttingDown) return;
  openInBrowser('http://localhost:8081', 'เว็บแอป PlookPinto (Expo Web)');
}

function findAndroidBin(name) {
  const exe = isWin ? `${name}.exe` : name;
  const sdkRoot =
    process.env.ANDROID_HOME ||
    process.env.ANDROID_SDK_ROOT ||
    (isWin && process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Android', 'Sdk') : '');
  const candidates = [
    sdkRoot ? path.join(sdkRoot, 'platform-tools', exe) : '',
    sdkRoot ? path.join(sdkRoot, 'emulator', exe) : '',
  ].filter(Boolean);

  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return name;
}

function getConnectedAndroidDevice(adbBin) {
  try {
    const out = execSync(`"${adbBin}" devices`, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 5000,
    });
    for (const line of out.split(/\r?\n/).slice(1)) {
      const m = line.trim().match(/^(\S+)\s+device$/);
      if (m) return m[1];
    }
  } catch {
    // adb unavailable
  }
  return null;
}

async function ensureAndroidDevice(adbBin) {
  let serial = getConnectedAndroidDevice(adbBin);
  if (serial) return serial;

  const emulatorBin = findAndroidBin('emulator');
  let avds = [];
  try {
    const out = execSync(`"${emulatorBin}" -list-avds`, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 5000,
    });
    avds = out.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  } catch {
    return null;
  }
  if (avds.length === 0) return null;

  const avd = avds[0];
  logAndroid(`กำลังเปิด Android Emulator (${avd}) อัตโนมัติ...`);
  const emu = spawn(emulatorBin, ['-avd', avd, '-no-snapshot-load'], {
    detached: true,
    stdio: 'ignore',
  });
  emu.unref();

  const deadline = Date.now() + 90000;
  while (Date.now() < deadline && !shuttingDown) {
    serial = getConnectedAndroidDevice(adbBin);
    if (serial) {
      try {
        const booted = execSync(`"${adbBin}" -s ${serial} shell getprop sys.boot_completed`, {
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'ignore'],
          timeout: 5000,
        }).trim();
        if (booted === '1') return serial;
      } catch {
        // still booting
      }
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  return getConnectedAndroidDevice(adbBin);
}

async function waitForMetroReady(timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline && !shuttingDown) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2000);
    try {
      const res = await fetch('http://127.0.0.1:8081/status', { signal: controller.signal });
      const text = await res.text();
      if (res.ok && text.includes('packager-status:running')) {
        return true;
      }
    } catch {
      // Metro not ready yet
    } finally {
      clearTimeout(timer);
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  return false;
}

const APP_PACKAGE = 'com.peak.plookpinto';
const APP_ACTIVITY = `${APP_PACKAGE}/.MainActivity`;

function isPackageInstalled(adbBin, serial, pkg) {
  try {
    const out = execSync(`"${adbBin}" -s ${serial} shell pm list packages ${pkg}`, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 5000,
    });
    return out.includes(`package:${pkg}`);
  } catch {
    return false;
  }
}

async function launchAppOnAndroid() {
  if (noAndroidLaunch || shuttingDown) return;
  const adbBin = findAndroidBin('adb');

  logAndroid('รอ Metro Bundler (พอร์ต 8081) พร้อมเพื่อเปิดแอป PlookPinto บน Android Emulator อัตโนมัติ...');
  const metroOk = await waitForMetroReady(180000);
  if (!metroOk || shuttingDown) return;

  const serial = await ensureAndroidDevice(adbBin);
  if (!serial || shuttingDown) {
    logAndroid('ไม่พบ Android Emulator หรืออุปกรณ์ที่เชื่อมต่อ (ข้ามการเปิดแอปอัตโนมัติ)');
    return;
  }

  try {
    execSync(`"${adbBin}" -s ${serial} reverse tcp:8081 tcp:8081`, { stdio: 'ignore', timeout: 5000 });
    execSync(`"${adbBin}" -s ${serial} reverse tcp:8001 tcp:8001`, { stdio: 'ignore', timeout: 5000 });

    if (isPackageInstalled(adbBin, serial, APP_PACKAGE)) {
      // Force-stop first so a fresh Metro connection is established cleanly
      try {
        execSync(`"${adbBin}" -s ${serial} shell am force-stop ${APP_PACKAGE}`, {
          stdio: 'ignore',
          timeout: 5000,
        });
      } catch {
        // ignore
      }
      execSync(`"${adbBin}" -s ${serial} shell am start -n ${APP_ACTIVITY}`, {
        stdio: 'ignore',
        timeout: 10000,
      });
      logAndroid(`เปิดแอป PlookPinto (${APP_PACKAGE}) บน ${serial} อัตโนมัติเรียบร้อย! (ไม่ต้องผ่าน Expo Go)`);
    } else {
      logAndroid(`ยังไม่ได้ติดตั้งแอป ${APP_PACKAGE} บน ${serial} — รัน "npm run android:install" เพื่อติดตั้งแอปพร้อมโลโก้`);
      execSync(
        `"${adbBin}" -s ${serial} shell am start -a android.intent.action.VIEW -d "exp://127.0.0.1:8081" host.exp.exponent`,
        { stdio: 'ignore', timeout: 10000 },
      );
      logAndroid(`เปิดสำรองผ่าน Expo Go บน ${serial} แทน`);
    }
  } catch (err) {
    logAndroid(`ไม่สามารถเปิดแอปบน ${serial} อัตโนมัติได้: ${err instanceof Error ? err.message : String(err)}`);
  }
}

async function main() {
  startService('BACKEND', 'npm run dev --prefix plookpinto-backend', rootDir);

  if (!mobileOnly) {
    startService('ADMIN', 'npm run dev --prefix plookpinto-admin', rootDir);
    launchAdminWebInBrowser();

    // Wait for Next.js to bind port 3000 (max 15s) so Next.js & Metro don't thrash USB HDD simultaneously
    await waitForPort(3000, 15000);
    if (shuttingDown) return;
  }

  startService('FRONTEND', 'npx expo start', path.join(rootDir, 'plookpinto-frontend'));
  launchFrontendWebInBrowser();
  launchAppOnAndroid();
}

main();
