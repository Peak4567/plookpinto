import dotenv from 'dotenv';
dotenv.config();

import fs from 'fs';
import path from 'path';
import pg from 'pg';
import { fileURLToPath } from 'url';

const { Pool } = pg;
const __dirname = path.dirname(fileURLToPath(import.meta.url));

function getDatabaseConnectionString() {
  if (process.env.DATABASE_URL && process.env.DATABASE_URL.trim().length > 0) {
    return process.env.DATABASE_URL.trim();
  }
  if (process.env.DB_HOST && process.env.DB_USER) {
    const user = encodeURIComponent(process.env.DB_USER);
    const pass = process.env.DB_PASSWORD ? `:${encodeURIComponent(process.env.DB_PASSWORD)}` : '';
    const host = process.env.DB_HOST;
    const port = process.env.DB_PORT || '5432';
    const db = process.env.DB_NAME || 'postgres';
    return `postgresql://${user}${pass}@${host}:${port}/${db}`;
  }
  return 'postgresql://postgres:postgres@localhost:5432/plookpinto_db';
}

const connectionString = getDatabaseConnectionString();
const isLocal = connectionString.includes('localhost') || connectionString.includes('127.0.0.1');

console.log('🚀 เริ่มต้นการติดตั้งและตั้งค่าฐานข้อมูล PlookPinto (Schema & Seed Data)...');
console.log(`📡 Database Destination: ${isLocal ? 'Localhost / Docker' : 'Cloud / Remote'}`);

const sqlPath = path.resolve(__dirname, '../../plookpinto_db_complete.sql');
if (!fs.existsSync(sqlPath)) {
  console.error(`❌ ไม่พบไฟล์ SQL: ${sqlPath}`);
  process.exit(1);
}

const sqlContent = fs.readFileSync(sqlPath, 'utf8');

const pool = new Pool({
  connectionString,
  ssl: isLocal ? undefined : { rejectUnauthorized: false },
});

async function initDatabase() {
  try {
    console.log('⏳ กำลังรัน SQL Script...');
    await pool.query(sqlContent);
    console.log('✅ ติดตั้งฐานข้อมูล Schema, ตาราง, ฟังก์ชัน RPC (login_user, register_user), และข้อมูลเริ่มต้นสำเร็จแล้ว!');
    console.log('\n👤 บัญชีเริ่มต้นสำหรับทดสอบ:');
    console.log('   - แอดมิน (Admin):  username: Peak   | password: plookpinto1234');
    console.log('   - ผู้ใช้ (User):    username: Test   | password: password123');
  } catch (err) {
    console.error('❌ เกิดข้อผิดพลาดขณะรัน SQL Script:', err.message);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

initDatabase();
