const fs = require('fs');
const path = require('path');
const { execSync, spawn } = require('child_process');

const rootDir = path.resolve(__dirname, '..');
const frontendModules = path.join(rootDir, 'plookpinto-frontend', 'node_modules');
const backendModules = path.join(rootDir, 'plookpinto-backend', 'node_modules');
const rootModules = path.join(rootDir, 'node_modules');

const needsInstall = !fs.existsSync(rootModules) || !fs.existsSync(backendModules) || !fs.existsSync(frontendModules);

if (needsInstall) {
  console.log('\n============================================================');
  console.log('🌱 PlookPinto: ตรวจพบการเปิดโปรเจกต์ครั้งแรก');
  console.log('📦 กำลังติดตั้ง Dependencies ทั้งหมด (Root, Backend, Frontend)...');
  console.log('⏳ กรุณารอสักครู่ (ขั้นตอนนี้ทำเพียงครั้งแรกครั้งเดียว)...');
  console.log('============================================================\n');

  try {
    execSync('npm run setup', { cwd: rootDir, stdio: 'inherit' });
    console.log('\n✅ ติดตั้ง Dependencies สำเร็จครบทุกโฟลเดอร์เรียบร้อย!\n');
  } catch (err) {
    console.error('❌ เกิดข้อผิดพลาดในการติดตั้ง Dependencies:', err.message);
    process.exit(1);
  }
}

const isWeb = process.argv.includes('--web');
const devCommand = isWeb ? 'dev:web' : 'dev';

console.log(`🚀 กำลังสตาร์ท PlookPinto Platform (${isWeb ? 'Backend + Web Browser' : 'Backend + Expo Mobile'})...`);
const devProcess = spawn('npm', ['run', devCommand], { cwd: rootDir, stdio: 'inherit', shell: true });

devProcess.on('exit', (code) => {
  process.exit(code || 0);
});
