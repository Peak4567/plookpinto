#!/usr/bin/env node
/**
 * Builds and installs the native PlookPinto Android Debug APK (com.peak.plookpinto)
 * directly onto the connected Android Studio Emulator / device.
 * Auto-detects the device ABI (e.g. x86_64) to build ~4x faster.
 */

import { execSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const androidDir = path.join(rootDir, 'plookpinto-frontend', 'android');
const isWin = process.platform === 'win32';

const sdkRoot =
  process.env.ANDROID_HOME ||
  process.env.ANDROID_SDK_ROOT ||
  (isWin && process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Android', 'Sdk') : '');

const adbBin =
  sdkRoot && fs.existsSync(path.join(sdkRoot, 'platform-tools', isWin ? 'adb.exe' : 'adb'))
    ? path.join(sdkRoot, 'platform-tools', isWin ? 'adb.exe' : 'adb')
    : 'adb';

let abi = 'x86_64';
try {
  const detected = execSync(`"${adbBin}" shell getprop ro.product.cpu.abi`, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    timeout: 5000,
  }).trim();
  if (detected) abi = detected;
} catch {
  console.warn('⚠️ ไม่พบ Android Emulator ที่เชื่อมต่อ — จะ build สำหรับ x86_64 (โปรดเปิด Emulator ก่อนติดตั้ง)');
}

const env = { ...process.env };
const pathKey = Object.keys(env).find((k) => k.toLowerCase() === 'path') || (isWin ? 'Path' : 'PATH');
const pathSep = isWin ? ';' : ':';
const extraPaths = [path.dirname(process.execPath)];

if (isWin) {
  // Prefer JDK 20/21/17 if installed (avoids JDK 25 restricted-method stderr warnings in Prefab/CMake)
  const jdkCandidates = [
    'C:\\Program Files\\Java\\jdk-21',
    'C:\\Program Files\\Java\\jdk-20',
    'C:\\Program Files\\Java\\jdk-17',
    env.JAVA_HOME || '',
    'C:\\Program Files\\Android\\Android Studio\\jbr',
  ].filter(Boolean);
  const chosenJdk = jdkCandidates.find((p) => fs.existsSync(path.join(p, 'bin', 'java.exe')));
  if (chosenJdk) {
    env.JAVA_HOME = chosenJdk;
    extraPaths.unshift(path.join(chosenJdk, 'bin'));
  }
}

env[pathKey] = [...extraPaths, env[pathKey] || ''].filter(Boolean).join(pathSep);

const gradlew = isWin ? 'gradlew.bat' : './gradlew';
console.log(`🔨 กำลัง build และติดตั้งแอป PlookPinto (com.peak.plookpinto) สำหรับ ABI: ${abi}...`);

const result = spawnSync(gradlew, ['installDebug', `-PreactNativeArchitectures=${abi}`, '--no-daemon'], {
  cwd: androidDir,
  env,
  stdio: 'inherit',
  shell: isWin,
});

if (result.status !== 0) {
  process.exit(result.status ?? 1);
}

console.log('✅ ติดตั้งแอป PlookPinto ลงบน Android เรียบร้อย! รัน "npm run dev" เพื่อเปิดแอปใช้งานได้เลย');
