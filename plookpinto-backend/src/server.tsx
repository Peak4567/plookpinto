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
    `);
    console.log('✅ โครงสร้างตาราง users สำหรับ Google และ Facebook ล็อกอินพร้อมใช้งานแล้ว');
  } catch (err: any) {
    console.warn('⚠️ Init social auth columns warning:', err.message);
  }
};

pool.on('connect', () => {
  console.log('✅ Node.js หลังบ้านเชื่อมต่อ PostgreSQL ในคอมสำเร็จแล้ว!');
  initAuthSchema().catch(() => {});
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
