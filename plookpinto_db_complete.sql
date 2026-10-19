-- ============================================================
-- PlookPinto Database Complete Schema & Seed Data
-- Database Engine: PostgreSQL 14+ / Supabase
-- ============================================================

-- 1. EXTENSIONS
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 2. CUSTOM TYPES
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

-- 3. TABLES

-- Users Table
CREATE TABLE IF NOT EXISTS public.users (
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

-- Shops Table
CREATE TABLE IF NOT EXISTS public.shops (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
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

-- Shop Members Table
CREATE TABLE IF NOT EXISTS public.shop_members (
  id SERIAL PRIMARY KEY,
  shop_id INTEGER NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
  name VARCHAR(255) NOT NULL,
  role VARCHAR(100),
  phone VARCHAR(50),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Shop Followers Table
CREATE TABLE IF NOT EXISTS public.shop_followers (
  id SERIAL PRIMARY KEY,
  shop_id INTEGER NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (shop_id, user_id)
);

-- Shop Videos Table
CREATE TABLE IF NOT EXISTS public.shop_videos (
  id SERIAL PRIMARY KEY,
  shop_id INTEGER NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
  video_url TEXT NOT NULL,
  caption TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Products Table
CREATE TABLE IF NOT EXISTS public.products (
  id SERIAL PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  price NUMERIC NOT NULL,
  stock INTEGER NOT NULL,
  status VARCHAR(50) DEFAULT 'อนุมัติแล้ว',
  added_by VARCHAR(100) NOT NULL,
  created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  image_url VARCHAR(255),
  sold INTEGER DEFAULT 0,
  is_promoted BOOLEAN NOT NULL DEFAULT false,
  sale_price NUMERIC
);

-- Orders Table
CREATE TABLE IF NOT EXISTS public.orders (
  id SERIAL PRIMARY KEY,
  buyer_id INTEGER NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  total_price NUMERIC(10,2) NOT NULL,
  status VARCHAR(50) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'shipped', 'toShip', 'toReceive', 'toRate', 'completed', 'cancelled')),
  delivery_address TEXT,
  payment_method VARCHAR(50) DEFAULT 'promptpay',
  created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Order Items Table
CREATE TABLE IF NOT EXISTS public.order_items (
  id SERIAL PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  quantity INTEGER NOT NULL,
  price_per_unit NUMERIC(10,2) NOT NULL
);

-- Wallet Transactions Table
CREATE TABLE IF NOT EXISTS public.wallet_transactions (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  amount NUMERIC NOT NULL,
  type VARCHAR(50) NOT NULL,
  reason VARCHAR(255),
  created_by VARCHAR(100) DEFAULT 'system',
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Promo Codes Table
CREATE TABLE IF NOT EXISTS public.promo_codes (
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

-- Home Banners Table
CREATE TABLE IF NOT EXISTS public.home_banners (
  id SERIAL PRIMARY KEY,
  image_url VARCHAR(255) NOT NULL,
  created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  is_active BOOLEAN NOT NULL DEFAULT true
);

-- System Settings Table
CREATE TABLE IF NOT EXISTS public.system_settings (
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

-- Tickets Table
CREATE TABLE IF NOT EXISTS public.tickets (
  id SERIAL PRIMARY KEY,
  ticket_no VARCHAR(100) NOT NULL,
  user_id INTEGER NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  type VARCHAR(100) NOT NULL DEFAULT 'other',
  subject VARCHAR(255) NOT NULL,
  message TEXT NOT NULL,
  status public.ticket_status NOT NULL DEFAULT 'open',
  admin_note TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Conversations Table
CREATE TABLE IF NOT EXISTS public.conversations (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  status VARCHAR(50) DEFAULT 'ai',
  needs_admin BOOLEAN DEFAULT false,
  escalated_at TIMESTAMP WITH TIME ZONE,
  escalation_reason TEXT,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Messages Table
CREATE TABLE IF NOT EXISTS public.messages (
  id SERIAL PRIMARY KEY,
  conversation_id INTEGER NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  sender_type VARCHAR(20) NOT NULL CHECK (sender_type IN ('user', 'admin', 'ai', 'system')),
  message TEXT NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Notifications Table
CREATE TABLE IF NOT EXISTS public.notifications (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES public.users(id) ON DELETE CASCADE,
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

-- User Notification Reads Table
CREATE TABLE IF NOT EXISTS public.user_notification_reads (
  user_id INTEGER NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  notification_id INTEGER NOT NULL REFERENCES public.notifications(id) ON DELETE CASCADE,
  read_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, notification_id)
);

-- Popular Products Table
CREATE TABLE IF NOT EXISTS public.popular_products (
  id SERIAL PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  shop_name VARCHAR(255) NOT NULL,
  price INTEGER NOT NULL,
  image_url TEXT NOT NULL,
  created_at TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 4. STORED FUNCTIONS (FOR AUTH & RPC)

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

-- 5. VIEWS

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

-- 6. SEED DATA

-- System Settings
INSERT INTO public.system_settings (id, app_logo_url, is_maintenance_mode, allow_new_registrations)
VALUES (1, NULL, false, true)
ON CONFLICT (id) DO NOTHING;

-- Admin User: Peak (Password: plookpinto1234)
INSERT INTO public.users (
  id, username, password_hash, level, email, first_name, last_name, phone, address, wallet_balance
)
VALUES (
  1,
  'Peak',
  crypt('plookpinto1234', gen_salt('bf', 10)),
  'admin',
  'peak@example.com',
  'Sarunyakorn',
  'Thepsuntorn',
  '0812345678',
  'กรุงเทพมหานคร',
  1000.00
)
ON CONFLICT (username) DO NOTHING;

-- Test User: Test (Password: password123)
INSERT INTO public.users (
  id, username, password_hash, level, email, first_name, last_name, phone, address, wallet_balance
)
VALUES (
  2,
  'Test',
  crypt('password123', gen_salt('bf', 10)),
  'user',
  'test@example.com',
  'ผู้ใช้',
  'ทดสอบ',
  '0899999999',
  'นนทบุรี',
  500.00
)
ON CONFLICT (username) DO NOTHING;

-- Reset sequence to avoid id conflict on new inserts
SELECT setval('users_id_seq', (SELECT MAX(id) FROM users));

-- Promo Codes
INSERT INTO public.promo_codes (code, title, discount_type, discount_value, min_order_amount, is_active)
VALUES 
  ('WELCOME50', 'ส่วนลดต้อนรับสมาชิกใหม่', 'fixed', 50, 100, true),
  ('PLOOK10', 'ส่วนลดผลผลิตเกษตร 10%', 'percentage', 10, 0, true)
ON CONFLICT (code) DO NOTHING;

-- Home Banners
INSERT INTO public.home_banners (image_url, is_active)
VALUES 
  ('https://images.unsplash.com/photo-1592417817098-8f3d6eb19675?w=800&q=80', true),
  ('https://images.unsplash.com/photo-1615678815958-5910c6811c25?w=800&q=80', true),
  ('https://images.unsplash.com/photo-1585320806297-9794b3e4eeae?w=800&q=80', true)
ON CONFLICT DO NOTHING;
