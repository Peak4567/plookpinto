import dotenv from 'dotenv';
dotenv.config(); 

import cors from 'cors';
import express from 'express';
import multer from 'multer';
import pg from 'pg';
import totalRoutes from './routes.js';

const { Pool } = pg;
const app = express();

app.use(cors());
app.use(express.json());

app.use('/uploads', express.static('uploads'));

const connectionString = process.env.DATABASE_URL || 'postgresql://postgres:peak@localhost:5432/plookpinto_db';
const isLocal = connectionString.includes('localhost') || connectionString.includes('127.0.0.1');

const pool = new Pool({
  connectionString,
  ssl: isLocal ? undefined : { rejectUnauthorized: false },
});

const initAuthSchema = async () => {
  try {
    await pool.query(`
      ALTER TABLE users ADD COLUMN IF NOT EXISTS email VARCHAR(255);
      ALTER TABLE users ADD COLUMN IF NOT EXISTS google_id VARCHAR(255);
      ALTER TABLE users ADD COLUMN IF NOT EXISTS facebook_id VARCHAR(255);
      ALTER TABLE users ADD COLUMN IF NOT EXISTS auth_provider VARCHAR(50);
      ALTER TABLE users ADD COLUMN IF NOT EXISTS gender VARCHAR(20);
      ALTER TABLE users ADD COLUMN IF NOT EXISTS birth_date VARCHAR(20);
      ALTER TABLE users ADD COLUMN IF NOT EXISTS bio TEXT;
    `);
    console.log('✅ โครงสร้างตาราง users สำหรับ Google, Facebook, และโปรไฟล์ละเอียดพร้อมใช้งานแล้ว');
  } catch (err: any) {
    console.warn('⚠️ Init social auth columns warning:', err.message);
  }
};

const initNotificationSchema = async () => {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS notifications (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        category VARCHAR(100) NOT NULL DEFAULT 'อัปเดตระบบ',
        title VARCHAR(255) NOT NULL,
        detail TEXT NOT NULL,
        icon VARCHAR(50) DEFAULT 'bell',
        icon_color VARCHAR(20) DEFAULT '#5b8c4d',
        is_read BOOLEAN DEFAULT false,
        link_url VARCHAR(255) DEFAULT NULL,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS user_notification_reads (
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        notification_id INTEGER NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
        read_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (user_id, notification_id)
      );

      CREATE INDEX IF NOT EXISTS idx_notifications_user_id ON notifications(user_id);
      CREATE INDEX IF NOT EXISTS idx_notifications_created_at ON notifications(created_at DESC);
    `);
    console.log('✅ โครงสร้างตาราง notifications พร้อมใช้งานแล้ว');
  } catch (err: any) {
    console.warn('⚠️ Init notification schema warning:', err.message);
  }
};

const initChatSchema = async () => {
  try {
    await pool.query(`
      ALTER TABLE messages ALTER COLUMN sender_type TYPE character varying(20);
      ALTER TABLE messages DROP CONSTRAINT IF EXISTS messages_sender_type_check;
      ALTER TABLE messages ADD CONSTRAINT messages_sender_type_check CHECK (sender_type IN ('user', 'admin', 'ai', 'system'));

      ALTER TABLE conversations ADD COLUMN IF NOT EXISTS status VARCHAR(50) DEFAULT 'ai';
      ALTER TABLE conversations ADD COLUMN IF NOT EXISTS needs_admin BOOLEAN DEFAULT false;
      ALTER TABLE conversations ADD COLUMN IF NOT EXISTS escalated_at TIMESTAMP WITH TIME ZONE;
      ALTER TABLE conversations ADD COLUMN IF NOT EXISTS escalation_reason TEXT;
    `);
    console.log('✅ โครงสร้างตาราง chat (messages & conversations) พร้อมใช้งานแล้ว');
  } catch (err: any) {
    console.warn('⚠️ Init chat schema warning:', err.message);
  }
};

const initOrderSchema = async () => {
  try {
    await pool.query(`
      ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_method VARCHAR(50) DEFAULT 'promptpay';
      ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_status_check;
      ALTER TABLE orders ADD CONSTRAINT orders_status_check CHECK (status IN ('pending', 'paid', 'shipped', 'toShip', 'toReceive', 'toRate', 'completed', 'cancelled'));
    `);
    console.log('✅ โครงสร้างตาราง orders พร้อมใช้งานแล้ว');
  } catch (err: any) {
    console.warn('⚠️ Init order schema warning:', err.message);
  }
};

pool.on('connect', () => {
  console.log('✅ Node.js หลังบ้านเชื่อมต่อ PostgreSQL ในคอมสำเร็จแล้ว!');
  initAuthSchema().catch(() => {});
  initNotificationSchema().catch(() => {});
  initChatSchema().catch(() => {});
  initOrderSchema().catch(() => {});
});

pool.on('error', (err) => {
  console.error('❌ เกิดข้อผิดพลาดกับ PostgreSQL Pool:', err.message);
});

app.use('/api', totalRoutes); 

// Always return errors as JSON (e.g. file too large, malformed JSON body) instead of Express default HTML page
app.use((err: any, req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (err instanceof multer.MulterError) {
    const message = err.code === 'LIMIT_FILE_SIZE' ? 'ไฟล์มีขนาดใหญ่เกินไป (สูงสุด 10MB)' : `อัปโหลดไฟล์ไม่สำเร็จ: ${err.message}`;
    res.status(400).json({ success: false, error: message });
    return;
  }
  if (err?.type === 'entity.parse.failed') {
    res.status(400).json({ success: false, error: 'รูปแบบข้อมูลที่ส่งมาไม่ถูกต้อง' });
    return;
  }
  console.error('Unhandled Error:', err);
  res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์' });
});

const PORT = Number(process.env.PORT) || 8001;
app.listen(PORT, '0.0.0.0', () => {
  console.log(`🚀 ระบบหลังบ้านโครงสร้างแบบแยกส่วน (.tsx) รันสแตนด์บายแล้วที่ Port ${PORT}`);
});

export { pool };
