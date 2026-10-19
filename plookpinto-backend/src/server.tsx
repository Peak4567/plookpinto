import dotenv from 'dotenv';
dotenv.config();

import { createApp } from './app.js';
import { checkConfig } from './config.js';
import { getPool } from './db.js';
import { startWorker } from './payments/worker.js';

const report = checkConfig();
for (const w of report.warnings) console.warn(`[config] warning: ${w}`);
if (report.errors.length > 0) {
  for (const e of report.errors) console.error(`[config] error: ${e}`);
  process.exit(1);
}

// Fail fast on connection setup (no network call happens until the first query).
getPool();

const app = createApp();

<<<<<<< HEAD
function getDatabaseConnectionString(): string {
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

const pool = new Pool({
  connectionString,
  ssl: isLocal ? undefined : { rejectUnauthorized: false },
});

/**
 * Initializes database schemas, types, tables, and functions once at startup.
 * Guarantees that whether using local PostgreSQL, Docker, or Supabase,
 * all tables and stored procedures (including login_user and register_user) exist.
 */
const initializeDatabase = async () => {
  try {
    // 1. Extensions
    await pool.query('CREATE EXTENSION IF NOT EXISTS pgcrypto;');

    // 2. Custom Types
    await pool.query(`
      DO $$ BEGIN
        CREATE TYPE public.user_level AS ENUM ('user', 'admin');
      EXCEPTION WHEN duplicate_object THEN null;
      END $$;

      DO $$ BEGIN
        CREATE TYPE public.shop_status AS ENUM ('pending', 'approved', 'rejected');
      EXCEPTION WHEN duplicate_object THEN null;
      END $$;

      DO $$ BEGIN
        CREATE TYPE public.ticket_status AS ENUM ('open', 'in_progress', 'resolved');
      EXCEPTION WHEN duplicate_object THEN null;
      END $$;
    `);

    // 3. Core Tables
    await pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        username VARCHAR(100) NOT NULL UNIQUE,
        password_hash VARCHAR(255) NOT NULL,
        level public.user_level NOT NULL DEFAULT 'user',
        email VARCHAR(255),
        first_name VARCHAR(100),
        last_name VARCHAR(100),
        phone VARCHAR(50),
        address TEXT,
        avatar_url TEXT,
        house_number VARCHAR(50),
        village VARCHAR(100),
        soi VARCHAR(100),
        road VARCHAR(100),
        sub_district VARCHAR(100),
        district VARCHAR(100),
        province VARCHAR(100),
        postal_code VARCHAR(20),
        wallet_balance NUMERIC NOT NULL DEFAULT 0,
        google_id VARCHAR(255),
        facebook_id VARCHAR(255),
        auth_provider VARCHAR(50),
        gender VARCHAR(20),
        birth_date VARCHAR(20),
        bio TEXT,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS shops (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        shop_name VARCHAR(255) NOT NULL,
        category VARCHAR(100),
        description TEXT,
        address TEXT,
        age INTEGER,
        member_count INTEGER,
        id_card_url TEXT,
        farmer_registration_url TEXT,
        selfie_url TEXT,
        status public.shop_status NOT NULL DEFAULT 'pending',
        reason TEXT,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS shop_members (
        id SERIAL PRIMARY KEY,
        shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
        name VARCHAR(255) NOT NULL,
        role VARCHAR(100),
        phone VARCHAR(50),
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS shop_followers (
        id SERIAL PRIMARY KEY,
        shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS shop_videos (
        id SERIAL PRIMARY KEY,
        shop_id INTEGER NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
        video_url TEXT NOT NULL,
        caption TEXT,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS products (
        id SERIAL PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        price NUMERIC NOT NULL,
        stock INTEGER NOT NULL,
        status VARCHAR(50) DEFAULT 'รออนุมัติ',
        added_by VARCHAR(100) NOT NULL,
        created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        image_url VARCHAR(255),
        sold INTEGER DEFAULT 0,
        is_promoted BOOLEAN NOT NULL DEFAULT false,
        sale_price NUMERIC
      );

      CREATE TABLE IF NOT EXISTS orders (
        id SERIAL PRIMARY KEY,
        buyer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        total_price NUMERIC(10,2) NOT NULL,
        status VARCHAR(50) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'shipped', 'toShip', 'toReceive', 'toRate', 'completed', 'cancelled')),
        delivery_address TEXT,
        payment_method VARCHAR(50) DEFAULT 'promptpay',
        created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS order_items (
        id SERIAL PRIMARY KEY,
        order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
        product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        quantity INTEGER NOT NULL,
        price_per_unit NUMERIC(10,2) NOT NULL
      );

      CREATE TABLE IF NOT EXISTS wallet_transactions (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        amount NUMERIC NOT NULL,
        type VARCHAR(50) NOT NULL,
        reason VARCHAR(255),
        created_by VARCHAR(100) DEFAULT 'system',
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS promo_codes (
        id SERIAL PRIMARY KEY,
        code VARCHAR(100) NOT NULL UNIQUE,
        title VARCHAR(255) NOT NULL,
        discount_type VARCHAR(50) NOT NULL,
        discount_value NUMERIC NOT NULL,
        min_order_amount NUMERIC NOT NULL DEFAULT 0,
        is_active BOOLEAN NOT NULL DEFAULT true,
        expires_at TIMESTAMP WITH TIME ZONE,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS home_banners (
        id SERIAL PRIMARY KEY,
        image_url VARCHAR(255) NOT NULL,
        created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        is_active BOOLEAN NOT NULL DEFAULT true
      );

      CREATE TABLE IF NOT EXISTS system_settings (
        id SERIAL PRIMARY KEY,
        app_logo_url VARCHAR(255),
        is_maintenance_mode BOOLEAN DEFAULT false,
        allow_new_registrations BOOLEAN DEFAULT true,
        system_version VARCHAR(50) DEFAULT '1.0.4',
        api_timeout INTEGER DEFAULT 5000,
        max_upload_size INTEGER DEFAULT 5,
        require_shop_verification BOOLEAN DEFAULT true,
        auto_approve_products BOOLEAN DEFAULT false,
        allow_customer_reviews BOOLEAN DEFAULT true,
        enable_cod BOOLEAN DEFAULT true,
        market_commission_rate NUMERIC DEFAULT 2.50,
        min_withdraw_amount NUMERIC DEFAULT 100.00,
        updated_at TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS tickets (
        id SERIAL PRIMARY KEY,
        ticket_no VARCHAR(100) NOT NULL,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        type VARCHAR(100) NOT NULL DEFAULT 'other',
        subject VARCHAR(255) NOT NULL,
        message TEXT NOT NULL,
        status public.ticket_status NOT NULL DEFAULT 'open',
        admin_note TEXT,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS conversations (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        status VARCHAR(50) DEFAULT 'ai',
        needs_admin BOOLEAN DEFAULT false,
        escalated_at TIMESTAMP WITH TIME ZONE,
        escalation_reason TEXT,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS messages (
        id SERIAL PRIMARY KEY,
        conversation_id INTEGER NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
        sender_type VARCHAR(20) NOT NULL CHECK (sender_type IN ('user', 'admin', 'ai', 'system')),
        message TEXT NOT NULL,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );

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

      CREATE TABLE IF NOT EXISTS popular_products (
        id SERIAL PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        shop_name VARCHAR(255) NOT NULL,
        price INTEGER NOT NULL,
        image_url TEXT NOT NULL,
        created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // 4. Stored Functions for direct RPC support (login_user, register_user, forgot_password_reset)
    await pool.query(`
      CREATE OR REPLACE FUNCTION public.login_user(p_username text, p_password text)
      RETURNS json
      LANGUAGE plpgsql
      AS $$
      DECLARE
        v_user users%ROWTYPE;
      BEGIN
        SELECT * INTO v_user FROM users WHERE username = p_username;
        IF NOT FOUND THEN
          RAISE EXCEPTION 'ไม่พบชื่อบัญชีนี้ในระบบ';
        END IF;
        IF v_user.password_hash != crypt(p_password, v_user.password_hash) THEN
          RAISE EXCEPTION 'รหัสผ่านไม่ถูกต้องครับ';
        END IF;
        RETURN json_build_object('id', v_user.id, 'username', v_user.username, 'level', v_user.level);
      END;
      $$;

      CREATE OR REPLACE FUNCTION public.register_user(p_username text, p_password text)
      RETURNS json
      LANGUAGE plpgsql
      AS $$
      DECLARE
        v_user users%ROWTYPE;
      BEGIN
        IF p_username IS NULL OR p_password IS NULL OR p_username = '' OR p_password = '' THEN
          RAISE EXCEPTION 'กรุณากรอกข้อมูลให้ครบถ้วน';
        END IF;
        IF EXISTS (SELECT 1 FROM users WHERE username = p_username) THEN
          RAISE EXCEPTION 'ชื่อบัญชีนี้ถูกใช้งานไปแล้ว';
        END IF;
        INSERT INTO users (username, password_hash)
        VALUES (p_username, crypt(p_password, gen_salt('bf', 10)))
        RETURNING * INTO v_user;
        RETURN json_build_object('id', v_user.id, 'username', v_user.username, 'level', v_user.level);
      END;
      $$;

      CREATE OR REPLACE FUNCTION public.forgot_password_reset(p_username text)
      RETURNS json
      LANGUAGE plpgsql
      AS $$
      DECLARE
        v_temp_password text;
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM users WHERE username = p_username) THEN
          RAISE EXCEPTION 'ไม่พบชื่อบัญชีผู้ใช้นี้ในระบบคอมครับ';
        END IF;
        v_temp_password := 'Plook' || floor(random() * 90000 + 10000)::text;
        UPDATE users SET password_hash = crypt(v_temp_password, gen_salt('bf', 10)) WHERE username = p_username;
        RETURN json_build_object('temporaryPassword', v_temp_password);
      END;
      $$;
    `);

    // 5. Views
    await pool.query(`
      CREATE OR REPLACE VIEW public.v_products_with_shop AS
      SELECT p.id,
             p.name,
             p.price,
             p.stock,
             p.status,
             p.added_by,
             p.created_at,
             p.image_url,
             p.sold,
             p.is_promoted,
             p.sale_price,
             COALESCE(s.shop_name, 'ร้านค้า PlookPinto') AS shop_name
      FROM products p
      LEFT JOIN users u ON u.username = p.added_by
      LEFT JOIN shops s ON s.user_id = u.id;
    `);

    // 6. Default Settings & Admin Seed
    await pool.query(`
      INSERT INTO system_settings (id, app_logo_url, is_maintenance_mode, allow_new_registrations)
      VALUES (1, NULL, false, true)
      ON CONFLICT (id) DO NOTHING;
    `);

    console.log('✅ ฐานข้อมูล PostgreSQL และโครงสร้าง Schema (Tables, Views, RPCs) พร้อมใช้งานเรียบร้อยแล้ว');
  } catch (err: any) {
    console.warn('⚠️ เกิดข้อผิดพลาดขณะเริ่มต้น Schema:', err.message);
  }
};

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
app.listen(PORT, '0.0.0.0', async () => {
  console.log(`🚀 เซิร์ฟเวอร์หลังบ้านรันสแตนด์บายแล้วที่ Port ${PORT}`);
  console.log(`📡 เชื่อมต่อฐานข้อมูล: ${isLocal ? 'Local PostgreSQL' : 'Cloud PostgreSQL (Supabase)'}`);
  await initializeDatabase();
});

export { pool };
=======
const PORT = Number(process.env['PORT']) || 8001;
app.listen(PORT, '0.0.0.0', (error?: Error) => {
  if (error) {
    console.error(`[server] cannot listen on port ${PORT}:`, error.message);
    process.exit(1);
  }
  console.log(`[server] payment server listening on port ${PORT}`);
});

if (process.env['DISABLE_WORKER'] !== 'true') {
  startWorker();
}
>>>>>>> f74a1a351b2d661dcd48e0ba2b4c9c9fec4116ec
