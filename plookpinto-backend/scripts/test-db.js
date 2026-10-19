import dotenv from 'dotenv';
dotenv.config();

import pg from 'pg';

const { Pool } = pg;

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

console.log('🔍 กำลังทดสอบการเชื่อมต่อฐานข้อมูล PostgreSQL...');
console.log(`📡 Connection Target: ${isLocal ? 'Localhost / Docker' : 'Cloud (Supabase / Remote)'}`);

const pool = new Pool({
  connectionString,
  ssl: isLocal ? undefined : { rejectUnauthorized: false },
});

async function testConnection() {
  try {
    const res = await pool.query('SELECT current_database(), current_user, version();');
    const { current_database, current_user } = res.rows[0];
    console.log(`✅ เชื่อมต่อฐานข้อมูลสำเร็จ!`);
    console.log(`   - Database: ${current_database}`);
    console.log(`   - User: ${current_user}`);

    // Check Tables
    const tablesRes = await pool.query(`
      SELECT table_name 
      FROM information_schema.tables 
      WHERE table_schema='public' AND table_type='BASE TABLE'
      ORDER BY table_name;
    `);
    const tables = tablesRes.rows.map(r => r.table_name);
    console.log(`📊 จำนวนตารางทั้งหมด: ${tables.length} ตาราง`);
    console.log(`   (${tables.join(', ')})`);

    // Check Users
    if (tables.includes('users')) {
      const usersRes = await pool.query('SELECT count(*) as total FROM users;');
      console.log(`👥 จำนวนบัญชีผู้ใช้ในระบบ: ${usersRes.rows[0].total} บัญชี`);
    }

    // Check Functions
    const fnRes = await pool.query(`
      SELECT proname 
      FROM pg_proc 
      WHERE proname IN ('login_user', 'register_user', 'forgot_password_reset');
    `);
    const functions = fnRes.rows.map(r => r.proname);
    console.log(`⚙️ ฟังก์ชัน RPC: ${functions.length}/3 พร้อมใช้งาน (${functions.join(', ')})`);

    console.log('\n🎉 ทุกอย่างพร้อมสำหรับการพัฒนาต่อแล้ว!');
  } catch (err) {
    console.error('❌ ไม่สามารถเชื่อมต่อฐานข้อมูลได้:', err.message);
    console.log('\n💡 ข้อแนะนำสำหรับ Dev:');
    console.log('1. ตรวจสอบไฟล์ plookpinto-backend/.env ว่าใส่ DATABASE_URL ถูกต้องหรือไม่');
    console.log('2. หากต้องการรันฐานข้อมูลในเครื่องแบบง่ายๆ ใช้คำสั่ง: npm run docker:up');
    console.log('3. หากต้องการทดสอบเชื่อมต่อ Supabase ตรวจสอบว่าโปรเจกต์ไม่ได้อยู่ในสถานะ Paused');
    process.exit(1);
  } finally {
    await pool.end();
  }
}

testConnection();
