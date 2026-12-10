const { execSync } = require('child_process');

const args = process.argv.slice(2);
const adbOnly = args.includes('--adb-only');
const onlyWhenNonInteractive = args.includes('--non-interactive-only');
const ports = args
  .filter((arg) => /^\d+$/.test(arg))
  .map((arg) => Number(arg));

function getListeningPidsWindows(port) {
  try {
    const out = execSync('netstat -ano -p tcp', {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const pids = new Set();
    for (const line of out.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('TCP')) continue;
      const parts = trimmed.split(/\s+/);
      // Format: TCP <localAddr> <foreignAddr> <state> <pid>
      if (parts.length < 5) continue;
      const localAddr = parts[1];
      const state = parts[3];
      const pid = Number(parts[4]);
      if (state !== 'LISTENING' || !pid || pid === process.pid) continue;
      if (localAddr.endsWith(`:${port}`)) {
        pids.add(pid);
      }
    }
    return [...pids];
  } catch {
    return [];
  }
}

function getListeningPidsUnix(port) {
  try {
    const out = execSync(`lsof -ti tcp:${port} -sTCP:LISTEN`, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return out
      .split(/\r?\n/)
      .map((s) => Number(s.trim()))
      .filter((pid) => pid && pid !== process.pid);
  } catch {
    return [];
  }
}

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function freePort(port) {
  const isWin = process.platform === 'win32';
  const getPids = isWin ? getListeningPidsWindows : getListeningPidsUnix;
  const pids = getPids(port);
  if (pids.length === 0) return;

  console.log(`🧹 Port ${port} ถูกใช้งานค้างอยู่ (PID: ${pids.join(', ')}) — กำลังปิดโปรเซสเดิม...`);
  for (const pid of pids) {
    try {
      if (isWin) {
        execSync(`taskkill /PID ${pid} /T /F`, { stdio: 'ignore' });
      } else {
        process.kill(pid, 'SIGKILL');
      }
    } catch {
      // Process may have already exited.
    }
  }

  // Wait until the OS releases the listening socket (up to 10s for large Metro/Node trees).
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline && getPids(port).length > 0) {
    sleepSync(200);
  }
}

function setupAdbReverse(reversePorts) {
  try {
    const devicesOut = execSync('adb devices', {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 5000,
    });
    const hasDevice = devicesOut
      .split(/\r?\n/)
      .slice(1)
      .some((line) => /\tdevice\s*$/.test(line));
    if (!hasDevice) return;

    for (const port of reversePorts) {
      try {
        execSync(`adb reverse tcp:${port} tcp:${port}`, {
          stdio: 'ignore',
          timeout: 5000,
        });
      } catch {
        // Ignore individual reverse failures.
      }
    }
    console.log(`📱 ตั้งค่า adb reverse (${reversePorts.join(', ')}) สำหรับ Android Emulator เรียบร้อย`);
  } catch {
    // adb is not installed or no emulator running; skip silently.
  }
}

const shouldFreePorts =
  !adbOnly &&
  ports.length > 0 &&
  (!onlyWhenNonInteractive || !process.stdin.isTTY);

if (shouldFreePorts) {
  for (const port of ports) {
    freePort(port);
  }
}

const reverseTargets = ports.filter((p) => p === 8081 || p === 8001);
setupAdbReverse(reverseTargets.length > 0 ? reverseTargets : [8081, 8001]);
