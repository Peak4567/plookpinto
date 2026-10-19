-- =====================================================================
-- ระบบจัดส่ง + ชำระเงินผ่านธนาคาร (QR) + พักเงิน (escrow) + จ่ายเงินร้านค้า/คืนเงินผู้ซื้อ
-- Order fulfillment + bank payment (Thai QR) + escrow + payouts   (v2: ไม่มีกระเป๋าเงินในแอปอีกต่อไป)
--
-- ภาพรวม (TH):
--   * ผู้ซื้อเลือกวิธีรับสินค้า: home (ไปรษณีย์ไทยส่งถึงบ้าน) หรือ school (รับที่โรงเรียน ประตู 7)
--   * ตะกร้าถูกแยกเป็น 1 คำสั่งซื้อต่อ 1 ร้านค้า (products.added_by) และมี payments 1 รายการต่อการชำระเงิน 1 ครั้ง
--   * ผู้ซื้อสแกน Thai QR จ่ายเข้าบัญชีธนาคารของโรงเรียน (เงินถูก "พัก" ไว้ที่บัญชีโรงเรียน = escrow)
--     ระบบยืนยันการชำระผ่าน payment server (confirm_payment) ไม่มีสลิป
--   * orders: pending_payment -> paid -> preparing -> (home) shipped | (school) to_school -> ready_for_pickup -> completed
--   * จ่ายร้านค้าเป็นรายคำสั่งซื้อ (payouts: seller_payout) เมื่อ
--       home   : ผู้ซื้อกด "ได้รับสินค้าแล้ว" หรือปิดอัตโนมัติ (auto_close_at / shipped_at + home_auto_close_days)
--       school : เจ้าหน้าที่รับของและตรวจแล้ว (staff_receive_order)
--   * คืนเงินผู้ซื้อเป็นการโอนเข้าบัญชีธนาคารผู้ซื้อ (payouts: buyer_refund)
--   * ผู้ซื้อขอคืนสินค้าได้ผ่านตั๋ว (tickets.type = 'return'); ระหว่างรอ แอดมินตัดสิน การปิดอัตโนมัติจะหยุดชั่วคราว
--   * role 'staff' = เจ้าหน้าที่จุดรับสินค้าโรงเรียน
--
-- English summary:
--   Checkout creates one payment (Thai QR into the school bank account) and one order per seller.
--   Stock is reserved at checkout and restored on expiry/cancel. Money stays in the school bank account
--   (escrow) and is paid out per order to the seller's bank account, or refunded to the buyer's bank
--   account. No function here touches users.wallet_balance / wallet_transactions.
--   payments / payouts / user_bank_accounts are reachable only through RPCs (no table grants to app roles).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1) Enum: role 'staff'
--    (ห้ามใช้ค่า 'staff' เป็น enum literal ใน transaction เดียวกัน -> ฟังก์ชันเทียบผ่าน level::text)
-- ---------------------------------------------------------------------
ALTER TYPE public.user_level ADD VALUE IF NOT EXISTS 'staff' BEFORE 'admin';

-- ---------------------------------------------------------------------
-- 2) ล้างของเก่า (ฟังก์ชันทุก overload ที่จะสร้างใหม่/เลิกใช้ + trigger เดิม)
-- ---------------------------------------------------------------------
DROP TRIGGER IF EXISTS orders_guard_shipping ON public.orders;
DROP TRIGGER IF EXISTS orders_guard_protected ON public.orders;
DROP FUNCTION IF EXISTS public.guard_order_shipping();

DO $do$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace
      AND p.proname = ANY (ARRAY[
        'create_order', 'get_payment', 'get_seller_orders', 'seller_confirm_order', 'seller_mark_dropoff',
        'buyer_confirm_received', 'request_return', 'admin_resolve_return', 'admin_set_auto_close',
        'get_pickup_orders', 'staff_receive_order', 'staff_reject_order',
        'cancel_order', 'admin_set_user_level', 'release_order_payment', 'mark_order_handed_to_carrier',
        'auto_complete_orders', 'expire_payments', 'confirm_payment', 'set_payment_qr',
        'claim_payouts', 'complete_payout',
        'upsert_my_bank_account', 'get_my_bank_account',
        'admin_list_payouts', 'admin_retry_payout', 'admin_mark_payout_paid', 'admin_reconciliation',
        '_assert_staff', '_assert_admin', '_refund_order', '_create_payout', '_restock_order',
        -- เลิกใช้ (ระบบกระเป๋าเงิน/escrow wallet แบบเดิม)
        '_wallet_move', '_escrow_user_id'
      ])
  LOOP
    EXECUTE 'DROP FUNCTION ' || r.sig::text;
  END LOOP;
END
$do$;

-- ---------------------------------------------------------------------
-- 3) system_settings
-- ---------------------------------------------------------------------
INSERT INTO public.system_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.system_settings
  ADD COLUMN IF NOT EXISTS home_delivery_fee numeric(10,2) DEFAULT 50,
  ADD COLUMN IF NOT EXISTS home_auto_close_days integer DEFAULT 7,
  ADD COLUMN IF NOT EXISTS school_auto_close_days integer DEFAULT 3,
  ADD COLUMN IF NOT EXISTS payment_expiry_minutes integer DEFAULT 15;

-- เลิกใช้บัญชีกลางแบบกระเป๋าเงิน (ถ้าเคยรัน migration เวอร์ชันแรก) — ผู้ใช้ plookpinto_school ถ้ามีจะคงไว้ไม่แตะต้อง
ALTER TABLE public.system_settings DROP COLUMN IF EXISTS escrow_user_id;

-- ---------------------------------------------------------------------
-- 4) ตารางใหม่: payments / user_bank_accounts / payouts
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payments (
  id serial PRIMARY KEY,
  user_id integer NOT NULL REFERENCES public.users(id),
  amount numeric(10,2) NOT NULL CHECK (amount >= 0),
  status varchar(10) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'paid', 'expired', 'failed', 'cancelled')),
  provider text,
  provider_ref text,
  qr_payload text,
  expires_at timestamptz NOT NULL,
  paid_at timestamptz,
  paid_amount numeric(10,2),
  raw_last_response jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS payments_provider_ref_key
  ON public.payments (provider, provider_ref) WHERE provider_ref IS NOT NULL;
CREATE INDEX IF NOT EXISTS payments_status_expires_idx ON public.payments (status, expires_at);
CREATE INDEX IF NOT EXISTS payments_user_idx ON public.payments (user_id);

CREATE TABLE IF NOT EXISTS public.user_bank_accounts (
  user_id integer PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  bank_code text NOT NULL,
  account_no text NOT NULL CHECK (account_no ~ '^[0-9]{10,15}$'),
  account_name text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- orders / tickets เพิ่มคอลัมน์ก่อนสร้าง payouts (payouts อ้างอิง orders)
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS delivery_method varchar(10) NOT NULL DEFAULT 'home',
  ADD COLUMN IF NOT EXISTS seller_username varchar(50),
  ADD COLUMN IF NOT EXISTS shipping_fee numeric(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS payout_amount numeric(10,2),
  ADD COLUMN IF NOT EXISTS tracking_number varchar(30),
  ADD COLUMN IF NOT EXISTS carrier varchar(30),
  ADD COLUMN IF NOT EXISTS escrow_status varchar(10),
  ADD COLUMN IF NOT EXISTS confirmed_at timestamptz,
  ADD COLUMN IF NOT EXISTS shipped_at timestamptz,
  ADD COLUMN IF NOT EXISTS arrived_at timestamptz,
  ADD COLUMN IF NOT EXISTS completed_at timestamptz,
  ADD COLUMN IF NOT EXISTS released_at timestamptz,
  ADD COLUMN IF NOT EXISTS completion_type varchar(10),
  ADD COLUMN IF NOT EXISTS received_by varchar(50),
  ADD COLUMN IF NOT EXISTS cancel_reason text,
  ADD COLUMN IF NOT EXISTS payment_id integer REFERENCES public.payments(id),
  ADD COLUMN IF NOT EXISTS auto_close_at timestamptz,
  ADD COLUMN IF NOT EXISTS return_status varchar(10),
  ADD COLUMN IF NOT EXISTS return_ticket_id integer REFERENCES public.tickets(id) ON DELETE SET NULL;

ALTER TABLE public.tickets
  ADD COLUMN IF NOT EXISTS order_id integer REFERENCES public.orders(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS public.payouts (
  id serial PRIMARY KEY,
  order_id integer NOT NULL REFERENCES public.orders(id),
  kind varchar(20) NOT NULL CHECK (kind IN ('seller_payout', 'buyer_refund')),
  recipient_user_id integer NOT NULL REFERENCES public.users(id),
  amount numeric(10,2) NOT NULL CHECK (amount > 0),
  status varchar(20) NOT NULL DEFAULT 'awaiting_account'
    CHECK (status IN ('awaiting_account', 'pending', 'processing', 'succeeded', 'failed', 'manual_paid', 'cancelled')),
  bank_code text,
  account_no text,
  account_name text,
  provider text,
  provider_ref text,
  attempts integer NOT NULL DEFAULT 0,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  completed_at timestamptz,
  completed_by varchar(50),
  CONSTRAINT payouts_order_kind_key UNIQUE (order_id, kind)
);

CREATE INDEX IF NOT EXISTS payouts_status_idx ON public.payouts (status);
CREATE INDEX IF NOT EXISTS payouts_recipient_idx ON public.payouts (recipient_user_id, status);

-- เข้าถึงได้ผ่าน RPC เท่านั้น
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_bank_accounts ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.payments FROM anon, authenticated;
REVOKE ALL ON TABLE public.payouts FROM anon, authenticated;
REVOKE ALL ON TABLE public.user_bank_accounts FROM anon, authenticated;
REVOKE ALL ON SEQUENCE public.payments_id_seq FROM anon, authenticated;
REVOKE ALL ON SEQUENCE public.payouts_id_seq FROM anon, authenticated;

-- ---------------------------------------------------------------------
-- 5) orders: constraints + index + backfill
-- ---------------------------------------------------------------------
ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS orders_status_check;
ALTER TABLE public.orders ADD CONSTRAINT orders_status_check
  CHECK (status IN ('pending_payment', 'paid', 'preparing', 'to_school', 'ready_for_pickup', 'shipped', 'completed', 'cancelled'));

ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS orders_delivery_method_check;
ALTER TABLE public.orders ADD CONSTRAINT orders_delivery_method_check
  CHECK (delivery_method IN ('home', 'school'));

ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS orders_escrow_status_check;
ALTER TABLE public.orders ADD CONSTRAINT orders_escrow_status_check
  CHECK (escrow_status IS NULL OR escrow_status IN ('held', 'released', 'refunded'));

ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS orders_completion_type_check;
ALTER TABLE public.orders ADD CONSTRAINT orders_completion_type_check
  CHECK (completion_type IS NULL OR completion_type IN ('buyer', 'auto'));

ALTER TABLE public.orders DROP CONSTRAINT IF EXISTS orders_return_status_check;
ALTER TABLE public.orders ADD CONSTRAINT orders_return_status_check
  CHECK (return_status IS NULL OR return_status IN ('open', 'refunded', 'rejected'));

-- เลขพัสดุหนึ่งเลขใช้ได้กับคำสั่งซื้อเดียว
CREATE UNIQUE INDEX IF NOT EXISTS orders_tracking_number_key
  ON public.orders (tracking_number) WHERE tracking_number IS NOT NULL;

CREATE INDEX IF NOT EXISTS orders_seller_username_idx ON public.orders (seller_username);
CREATE INDEX IF NOT EXISTS orders_status_idx ON public.orders (status);
CREATE INDEX IF NOT EXISTS orders_payment_id_idx ON public.orders (payment_id);

-- Backfill คำสั่งซื้อเก่า: ระบุร้านค้าเมื่อทุกรายการมาจากร้านเดียว (escrow_status คงเป็น NULL = ระบบเก่า จ่ายเงินร้านแล้วตอนชำระ)
UPDATE public.orders o
SET seller_username = s.seller
FROM (
  SELECT oi.order_id, MIN(p.added_by) AS seller
  FROM public.order_items oi
  JOIN public.products p ON p.id = oi.product_id
  GROUP BY oi.order_id
  HAVING COUNT(DISTINCT p.added_by) = 1
) s
WHERE s.order_id = o.id AND o.seller_username IS NULL;

-- ---------------------------------------------------------------------
-- 6) Trigger กันแก้ไขคอลัมน์สำคัญโดยตรงจากแอป (anon/authenticated)
--    RPC แบบ SECURITY DEFINER รันด้วยสิทธิ์เจ้าของ (postgres) จึงผ่านได้
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_order_protected_columns()
RETURNS trigger
LANGUAGE plpgsql
AS $fn$
BEGIN
  IF current_user NOT IN ('postgres', 'service_role', 'supabase_admin')
     AND (NEW.status IS DISTINCT FROM OLD.status
          OR NEW.tracking_number IS DISTINCT FROM OLD.tracking_number
          OR NEW.escrow_status IS DISTINCT FROM OLD.escrow_status
          OR NEW.payout_amount IS DISTINCT FROM OLD.payout_amount
          OR NEW.auto_close_at IS DISTINCT FROM OLD.auto_close_at
          OR NEW.return_status IS DISTINCT FROM OLD.return_status
          OR NEW.return_ticket_id IS DISTINCT FROM OLD.return_ticket_id
          OR NEW.payment_id IS DISTINCT FROM OLD.payment_id
          OR NEW.total_amount IS DISTINCT FROM OLD.total_amount
          OR NEW.subtotal IS DISTINCT FROM OLD.subtotal
          OR NEW.discount_amount IS DISTINCT FROM OLD.discount_amount
          OR NEW.shipping_fee IS DISTINCT FROM OLD.shipping_fee
          OR NEW.user_id IS DISTINCT FROM OLD.user_id
          OR NEW.seller_username IS DISTINCT FROM OLD.seller_username
          OR NEW.delivery_method IS DISTINCT FROM OLD.delivery_method) THEN
    RAISE EXCEPTION 'ไม่สามารถแก้ไขสถานะ เลขพัสดุ หรือข้อมูลการเงินของคำสั่งซื้อโดยตรงได้ กรุณาทำรายการผ่านเมนูในแอป';
  END IF;
  RETURN NEW;
END;
$fn$;

CREATE TRIGGER orders_guard_protected
  BEFORE UPDATE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.guard_order_protected_columns();

-- ---------------------------------------------------------------------
-- 7) ฟังก์ชันภายใน (ไม่เปิดให้แอปเรียก)
-- ---------------------------------------------------------------------

-- ตรวจสิทธิ์ staff/admin คืนค่า username
CREATE FUNCTION public._assert_staff(p_user_id integer)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_username text;
  v_level text;
BEGIN
  SELECT username, level::text INTO v_username, v_level FROM users WHERE id = p_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ไม่พบบัญชีผู้ใช้';
  END IF;
  IF v_level NOT IN ('staff', 'admin') THEN
    RAISE EXCEPTION 'เฉพาะเจ้าหน้าที่หรือผู้ดูแลระบบเท่านั้นที่ทำรายการนี้ได้';
  END IF;
  RETURN v_username;
END;
$fn$;

-- ตรวจสิทธิ์ admin คืนค่า username
CREATE FUNCTION public._assert_admin(p_user_id integer)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_username text;
  v_level text;
BEGIN
  SELECT username, level::text INTO v_username, v_level FROM users WHERE id = p_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ไม่พบบัญชีผู้ใช้';
  END IF;
  IF v_level IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION 'เฉพาะผู้ดูแลระบบเท่านั้นที่ทำรายการนี้ได้';
  END IF;
  RETURN v_username;
END;
$fn$;

-- คืนสต็อกของคำสั่งซื้อ (ผู้เรียกต้องการันตีว่าเรียกครั้งเดียวต่อการเปลี่ยนสถานะ)
CREATE FUNCTION public._restock_order(p_order_id integer)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
BEGIN
  PERFORM 1 FROM products
  WHERE id IN (SELECT product_id FROM order_items WHERE order_id = p_order_id AND product_id IS NOT NULL)
  ORDER BY id
  FOR UPDATE;

  UPDATE products p
  SET stock = p.stock + x.q,
      sold = GREATEST(COALESCE(p.sold, 0) - x.q, 0)
  FROM (
    SELECT product_id, SUM(qty) AS q
    FROM order_items
    WHERE order_id = p_order_id AND product_id IS NOT NULL
    GROUP BY product_id
  ) x
  WHERE p.id = x.product_id;
END;
$fn$;

-- สร้างรายการจ่ายเงิน/คืนเงิน (idempotent ต่อ (order_id, kind))
--   ผู้รับมีบัญชีธนาคาร -> 'pending' พร้อม snapshot บัญชี, ไม่มี -> 'awaiting_account'
CREATE FUNCTION public._create_payout(
  p_order_id integer, p_kind text, p_recipient_user_id integer, p_amount numeric
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_bank text;
  v_no text;
  v_name text;
  v_has boolean;
  v_id integer;
BEGIN
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RETURN NULL;
  END IF;

  SELECT bank_code, account_no, account_name INTO v_bank, v_no, v_name
  FROM user_bank_accounts WHERE user_id = p_recipient_user_id;
  v_has := FOUND;

  INSERT INTO payouts (order_id, kind, recipient_user_id, amount, status, bank_code, account_no, account_name)
  VALUES (
    p_order_id, p_kind, p_recipient_user_id, p_amount,
    CASE WHEN v_has THEN 'pending' ELSE 'awaiting_account' END,
    CASE WHEN v_has THEN v_bank ELSE NULL END,
    CASE WHEN v_has THEN v_no ELSE NULL END,
    CASE WHEN v_has THEN v_name ELSE NULL END
  )
  ON CONFLICT (order_id, kind) DO NOTHING
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$fn$;

-- คืนเงินผู้ซื้อ (สร้าง payout buyer_refund) + คืนสต็อก + ยกเลิกคำสั่งซื้อ (ใช้ได้เฉพาะ escrow_status = 'held')
CREATE FUNCTION public._refund_order(p_order_id integer, p_reason text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_order public.orders;
BEGIN
  SELECT * INTO v_order FROM orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ไม่พบคำสั่งซื้อนี้';
  END IF;
  IF v_order.escrow_status IS DISTINCT FROM 'held' THEN
    RAISE EXCEPTION 'คำสั่งซื้อนี้ไม่ได้อยู่ในสถานะพักเงิน ไม่สามารถคืนเงินได้';
  END IF;

  PERFORM public._create_payout(p_order_id, 'buyer_refund', v_order.user_id, v_order.total_amount);
  PERFORM public._restock_order(p_order_id);

  UPDATE orders
  SET status = 'cancelled', cancel_reason = p_reason, escrow_status = 'refunded'
  WHERE id = p_order_id;
END;
$fn$;

-- ---------------------------------------------------------------------
-- 8) release_order_payment (service_role / ฟังก์ชันภายในเท่านั้น)
--    escrow held -> released + สร้าง payout seller_payout (ยอด payout_amount)
--    ส่วนต่าง (payout เต็มราคา - total หลังโค้ดส่วนลด) คือต้นทุนโปรโมชั่นของโรงเรียน/แพลตฟอร์ม
-- ---------------------------------------------------------------------
CREATE FUNCTION public.release_order_payment(p_order_id integer)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_order public.orders;
  v_seller_id integer;
  v_payout_id integer;
BEGIN
  SELECT * INTO v_order FROM orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ไม่พบคำสั่งซื้อนี้';
  END IF;
  IF v_order.escrow_status IS DISTINCT FROM 'held' THEN
    RAISE EXCEPTION 'คำสั่งซื้อนี้ไม่ได้อยู่ในสถานะพักเงิน (อาจจ่ายเงินให้ร้านค้าหรือคืนเงินไปแล้ว)';
  END IF;
  IF v_order.payout_amount IS NULL THEN
    RAISE EXCEPTION 'คำสั่งซื้อนี้ไม่มียอดจ่ายร้านค้า (payout_amount)';
  END IF;

  SELECT id INTO v_seller_id FROM users WHERE username = v_order.seller_username;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ไม่พบบัญชีร้านค้าผู้ขายของคำสั่งซื้อนี้';
  END IF;

  UPDATE orders SET escrow_status = 'released', released_at = NOW()
  WHERE id = p_order_id
  RETURNING * INTO v_order;

  v_payout_id := public._create_payout(p_order_id, 'seller_payout', v_seller_id, v_order.payout_amount);

  RETURN json_build_object('success', true, 'payout_id', v_payout_id, 'order', to_jsonb(v_order));
END;
$fn$;

-- ---------------------------------------------------------------------
-- 9) mark_order_handed_to_carrier (service_role: เรียกจาก Edge Function verify-shipment หลังตรวจกับไปรษณีย์ไทยแล้ว)
--    home   -> shipped (ยังไม่จ่ายเงินร้านค้า รอผู้ซื้อกดรับ/ปิดอัตโนมัติ)
--    school -> to_school (รอเจ้าหน้าที่รับของ)
-- ---------------------------------------------------------------------
CREATE FUNCTION public.mark_order_handed_to_carrier(
  p_order_id integer, p_tracking_number text, p_carrier text
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_order public.orders;
  v_tracking text := upper(btrim(COALESCE(p_tracking_number, '')));
BEGIN
  IF v_tracking = '' THEN
    RAISE EXCEPTION 'กรุณาระบุเลขพัสดุ';
  END IF;

  SELECT * INTO v_order FROM orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ไม่พบคำสั่งซื้อนี้';
  END IF;
  IF v_order.status <> 'preparing' THEN
    RAISE EXCEPTION 'คำสั่งซื้อนี้ยังไม่ได้ยืนยัน หรือส่งมอบให้ขนส่งไปแล้ว';
  END IF;

  UPDATE orders
  SET status = CASE WHEN delivery_method = 'home' THEN 'shipped' ELSE 'to_school' END,
      tracking_number = v_tracking,
      carrier = NULLIF(btrim(p_carrier), ''),
      shipped_at = NOW()
  WHERE id = p_order_id
  RETURNING * INTO v_order;

  RETURN to_json(v_order);
END;
$fn$;

-- ---------------------------------------------------------------------
-- 10) การชำระเงิน (service-only): set_payment_qr / confirm_payment / expire_payments
-- ---------------------------------------------------------------------

-- เก็บ QR หลังเรียกธนาคารสำเร็จ
CREATE FUNCTION public.set_payment_qr(
  p_payment_id integer, p_provider text, p_provider_ref text, p_qr_payload text, p_raw jsonb
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_pay public.payments;
BEGIN
  SELECT * INTO v_pay FROM payments WHERE id = p_payment_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ไม่พบรายการชำระเงิน';
  END IF;
  IF v_pay.status <> 'pending' THEN
    RAISE EXCEPTION 'รายการชำระเงินนี้ไม่อยู่ในสถานะรอชำระ';
  END IF;

  UPDATE payments
  SET provider = p_provider,
      provider_ref = NULLIF(btrim(p_provider_ref), ''),
      qr_payload = p_qr_payload,
      raw_last_response = p_raw
  WHERE id = p_payment_id
  RETURNING * INTO v_pay;

  RETURN json_build_object('success', true, 'payment_id', v_pay.id, 'provider', v_pay.provider,
                           'provider_ref', v_pay.provider_ref, 'expires_at', v_pay.expires_at);
END;
$fn$;

-- ยืนยันการชำระเงิน (idempotent)
--   * รับสถานะ pending / expired / cancelled / failed (ธนาคารยืนยันว่าจ่ายแล้วถือเป็นข้อเท็จจริง) -> paid
--   * ยอดที่จ่ายไม่ตรง -> payments.status = 'failed' เก็บ raw แล้ว "คืนค่า success=false" (ไม่ RAISE
--     เพราะ RAISE จะ rollback การบันทึกสถานะ failed)
--   * orders pending_payment -> paid + escrow 'held'
--   * ถ้าคำสั่งซื้อถูกยกเลิกเพราะหมดเวลาไปแล้ว: พยายามจองสต็อกใหม่ ถ้าครบทุกชิ้น -> กลับเป็น paid/held
--     ถ้าไม่ครบ -> คงเป็น cancelled และสร้าง payout buyer_refund (escrow 'refunded')
--   * คำสั่งซื้อที่ถูกแอดมินยกเลิกระหว่างรอชำระ -> สร้าง payout buyer_refund เช่นกัน
CREATE FUNCTION public.confirm_payment(
  p_payment_id integer, p_paid_amount numeric, p_provider_ref text, p_raw jsonb
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_pay public.payments;
  v_ref text := NULLIF(btrim(p_provider_ref), '');
  v_ord record;
  v_exp_ids integer[] := '{}';
  v_ok boolean;
  v_outcome text := 'confirmed';
BEGIN
  SELECT * INTO v_pay FROM payments WHERE id = p_payment_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ไม่พบรายการชำระเงิน';
  END IF;

  IF v_pay.status = 'paid' THEN
    RETURN json_build_object('success', true, 'already_paid', true, 'outcome', 'already_paid',
                             'status', 'paid', 'payment_id', v_pay.id);
  END IF;

  IF p_paid_amount IS NULL OR abs(p_paid_amount - v_pay.amount) > 0.001 THEN
    UPDATE payments
    SET status = 'failed',
        paid_amount = p_paid_amount,
        provider_ref = COALESCE(provider_ref, v_ref),
        raw_last_response = p_raw
    WHERE id = p_payment_id;
    RETURN json_build_object('success', false, 'error', 'amount_mismatch', 'status', 'failed',
                             'payment_id', v_pay.id, 'expected_amount', v_pay.amount,
                             'paid_amount', p_paid_amount,
                             'message', 'ยอดเงินที่ได้รับไม่ตรงกับยอดที่ต้องชำระ');
  END IF;

  UPDATE payments
  SET status = 'paid', paid_at = NOW(), paid_amount = p_paid_amount,
      provider_ref = COALESCE(provider_ref, v_ref),
      raw_last_response = p_raw
  WHERE id = p_payment_id;

  FOR v_ord IN
    SELECT id, status, escrow_status, cancel_reason, user_id, total_amount
    FROM orders WHERE payment_id = p_payment_id ORDER BY id FOR UPDATE
  LOOP
    IF v_ord.status = 'pending_payment' THEN
      UPDATE orders SET status = 'paid', escrow_status = 'held' WHERE id = v_ord.id;
    ELSIF v_ord.status = 'cancelled' AND v_ord.escrow_status IS NULL THEN
      IF v_ord.cancel_reason = 'หมดเวลาชำระเงิน' THEN
        v_exp_ids := v_exp_ids || v_ord.id;
      ELSE
        -- ถูกยกเลิกโดยแอดมิน/เจ้าหน้าที่ระหว่างรอชำระ แต่ผู้ซื้อจ่ายมาแล้ว -> คืนเงิน (สต็อกคืนไปแล้ว)
        UPDATE orders SET escrow_status = 'refunded' WHERE id = v_ord.id;
        PERFORM public._create_payout(v_ord.id, 'buyer_refund', v_ord.user_id, v_ord.total_amount);
        v_outcome := 'refunded_after_cancel';
      END IF;
    END IF;
  END LOOP;

  IF array_length(v_exp_ids, 1) IS NOT NULL THEN
    PERFORM 1 FROM products
    WHERE id IN (SELECT product_id FROM order_items WHERE order_id = ANY (v_exp_ids) AND product_id IS NOT NULL)
    ORDER BY id
    FOR UPDATE;

    SELECT NOT EXISTS (
      SELECT 1
      FROM (
        SELECT product_id, SUM(qty) AS q
        FROM order_items
        WHERE order_id = ANY (v_exp_ids) AND product_id IS NOT NULL
        GROUP BY product_id
      ) x
      LEFT JOIN products p ON p.id = x.product_id
      WHERE p.id IS NULL OR p.stock < x.q
    ) INTO v_ok;

    IF v_ok THEN
      UPDATE products p
      SET stock = p.stock - x.q, sold = COALESCE(p.sold, 0) + x.q
      FROM (
        SELECT product_id, SUM(qty) AS q
        FROM order_items
        WHERE order_id = ANY (v_exp_ids) AND product_id IS NOT NULL
        GROUP BY product_id
      ) x
      WHERE p.id = x.product_id;

      UPDATE orders SET status = 'paid', escrow_status = 'held', cancel_reason = NULL
      WHERE id = ANY (v_exp_ids);
      v_outcome := 'revived_after_expiry';
    ELSE
      UPDATE orders
      SET escrow_status = 'refunded',
          cancel_reason = 'หมดเวลาชำระเงิน (ได้รับเงินหลังหมดเวลาและสินค้าหมด จึงคืนเงินให้ผู้ซื้อ)'
      WHERE id = ANY (v_exp_ids);

      FOR v_ord IN
        SELECT id, user_id, total_amount FROM orders WHERE id = ANY (v_exp_ids) ORDER BY id
      LOOP
        PERFORM public._create_payout(v_ord.id, 'buyer_refund', v_ord.user_id, v_ord.total_amount);
      END LOOP;
      v_outcome := 'refunded_after_expiry';
    END IF;
  END IF;

  RETURN json_build_object('success', true, 'status', 'paid', 'outcome', v_outcome, 'payment_id', v_pay.id,
    'order_ids', COALESCE((SELECT json_agg(id ORDER BY id) FROM orders WHERE payment_id = p_payment_id), '[]'::json));
END;
$fn$;

-- ตัดรายการที่หมดเวลา: pending (และ failed ที่ยังมีคำสั่งซื้อค้าง) เมื่อเลย expires_at + grace
--   orders pending_payment -> cancelled ('หมดเวลาชำระเงิน') + คืนสต็อก (ทำครั้งเดียวตามการเปลี่ยนสถานะ)
--   payment server ต้อง inquiry กับธนาคารก่อนหมดเวลาจริง; grace ช่วยกันกรณีจ่ายใกล้หมดเวลา
CREATE FUNCTION public.expire_payments(p_grace_minutes integer DEFAULT 10)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_pay record;
  v_ord record;
  v_count integer := 0;
BEGIN
  FOR v_pay IN
    SELECT p.id
    FROM payments p
    WHERE p.expires_at < NOW() - make_interval(mins => GREATEST(COALESCE(p_grace_minutes, 10), 0))
      AND (p.status = 'pending'
           OR (p.status = 'failed'
               AND EXISTS (SELECT 1 FROM orders o WHERE o.payment_id = p.id AND o.status = 'pending_payment')))
    ORDER BY p.id
    FOR UPDATE OF p SKIP LOCKED
  LOOP
    UPDATE payments SET status = 'expired' WHERE id = v_pay.id AND status = 'pending';

    FOR v_ord IN
      SELECT id FROM orders WHERE payment_id = v_pay.id AND status = 'pending_payment' ORDER BY id FOR UPDATE
    LOOP
      UPDATE orders SET status = 'cancelled', cancel_reason = 'หมดเวลาชำระเงิน' WHERE id = v_ord.id;
      PERFORM public._restock_order(v_ord.id);
    END LOOP;

    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$fn$;

-- ---------------------------------------------------------------------
-- 11) create_order: แยกคำสั่งซื้อตามร้านค้า, จองสต็อก, สร้างรายการชำระเงิน (ยังไม่หักเงินใด ๆ)
-- ---------------------------------------------------------------------
CREATE FUNCTION public.create_order(
  p_user_id integer,
  p_items jsonb,
  p_promo_code text DEFAULT NULL,
  p_shipping_address text DEFAULT NULL,
  p_delivery_method text DEFAULT 'school'
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_method text := p_delivery_method;
  v_address text := NULLIF(btrim(p_shipping_address), '');
  v_promo_input text := NULLIF(btrim(p_promo_code), '');
  v_elem jsonb;
  v_rec record;
  v_product record;
  v_seller record;
  v_promo public.promo_codes%ROWTYPE;
  v_lines jsonb := '[]'::jsonb;
  v_subtotal numeric := 0;
  v_discount numeric := 0;
  v_applied_promo text := NULL;
  v_fee numeric := 0;
  v_i integer := 0;
  v_alloc numeric := 0;
  v_share numeric;
  v_order_id integer;
  v_order public.orders;
  v_orders jsonb := '[]'::jsonb;
  v_grand numeric := 0;
  v_expiry_min integer;
  v_payment public.payments;
BEGIN
  IF v_method IS NULL OR v_method NOT IN ('home', 'school') THEN
    RAISE EXCEPTION 'วิธีรับสินค้าไม่ถูกต้อง (ต้องเป็นจัดส่งถึงบ้านหรือรับที่โรงเรียน)';
  END IF;
  IF v_method = 'home' AND v_address IS NULL THEN
    RAISE EXCEPTION 'กรุณาระบุที่อยู่จัดส่ง';
  END IF;

  IF p_user_id IS NULL OR NOT EXISTS (SELECT 1 FROM users WHERE id = p_user_id) THEN
    RAISE EXCEPTION 'ไม่พบบัญชีผู้ใช้';
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'ไม่มีสินค้าในตะกร้า';
  END IF;

  FOR v_elem IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    IF jsonb_typeof(v_elem) <> 'object'
       OR COALESCE(v_elem->>'product_id', '') !~ '^[0-9]{1,9}$'
       OR COALESCE(v_elem->>'qty', '') !~ '^[0-9]{1,6}$' THEN
      RAISE EXCEPTION 'ข้อมูลสินค้าในตะกร้าไม่ถูกต้อง';
    END IF;
    IF (v_elem->>'qty')::integer < 1 THEN
      RAISE EXCEPTION 'ข้อมูลสินค้าในตะกร้าไม่ถูกต้อง';
    END IF;
  END LOOP;

  -- รวมจำนวนสินค้าซ้ำ และล็อกสินค้าเรียงตาม id เพื่อกัน deadlock
  FOR v_rec IN
    SELECT (e->>'product_id')::integer AS product_id, SUM((e->>'qty')::integer)::integer AS qty
    FROM jsonb_array_elements(p_items) e
    GROUP BY 1
    ORDER BY 1
  LOOP
    SELECT id, name, price, stock, image_url, added_by INTO v_product
    FROM products WHERE id = v_rec.product_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'ไม่พบสินค้ารหัส #%', v_rec.product_id;
    END IF;
    IF v_product.stock < v_rec.qty THEN
      RAISE EXCEPTION 'สินค้า "%" มีไม่เพียงพอ (คงเหลือ % ชิ้น)', v_product.name, v_product.stock;
    END IF;

    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'product_id', v_product.id,
      'name', v_product.name,
      'image_url', v_product.image_url,
      'price', v_product.price,
      'qty', v_rec.qty,
      'subtotal', v_product.price * v_rec.qty,
      'seller', v_product.added_by
    ));
    v_subtotal := v_subtotal + v_product.price * v_rec.qty;
  END LOOP;

  -- โค้ดส่วนลด: ตรวจกับยอดรวมทั้งตะกร้า
  IF v_promo_input IS NOT NULL THEN
    SELECT * INTO v_promo FROM promo_codes
    WHERE upper(code) = upper(v_promo_input)
      AND is_active = true
      AND (expires_at IS NULL OR expires_at > NOW());
    IF NOT FOUND THEN
      RAISE EXCEPTION 'โค้ดส่วนลดไม่ถูกต้องหรือหมดอายุแล้ว';
    END IF;
    IF v_subtotal < v_promo.min_order_amount THEN
      RAISE EXCEPTION 'ยอดสั่งซื้อขั้นต่ำ ฿% จึงจะใช้โค้ดนี้ได้', to_char(v_promo.min_order_amount, 'FM999,999,990');
    END IF;
    IF v_promo.discount_type = 'percent' THEN
      v_discount := ROUND(v_subtotal * v_promo.discount_value / 100, 0);
    ELSE
      v_discount := v_promo.discount_value;
    END IF;
    v_discount := LEAST(v_discount, v_subtotal);
    v_applied_promo := v_promo.code;
  END IF;

  IF v_method = 'home' THEN
    SELECT COALESCE(home_delivery_fee, 50) INTO v_fee FROM system_settings WHERE id = 1;
    v_fee := COALESCE(v_fee, 50);
  END IF;

  SELECT COALESCE(payment_expiry_minutes, 15) INTO v_expiry_min FROM system_settings WHERE id = 1;
  v_expiry_min := COALESCE(v_expiry_min, 15);

  -- รายการชำระเงิน (ยอดรวมอัปเดตหลังสร้างคำสั่งซื้อครบ เพื่อให้เท่ากับผลรวม total_amount พอดี)
  INSERT INTO payments (user_id, amount, status, expires_at)
  VALUES (p_user_id, 0, 'pending', NOW() + make_interval(mins => v_expiry_min))
  RETURNING * INTO v_payment;

  -- หนึ่งคำสั่งซื้อต่อหนึ่งร้านค้า
  FOR v_seller IN
    SELECT l->>'seller' AS seller,
           SUM((l->>'subtotal')::numeric) AS sub,
           MIN((l->>'product_id')::integer) AS first_pid,
           COUNT(*) OVER () AS n
    FROM jsonb_array_elements(v_lines) l
    GROUP BY l->>'seller'
    ORDER BY MIN((l->>'product_id')::integer)
  LOOP
    v_i := v_i + 1;

    -- แบ่งส่วนลดตามสัดส่วน; ร้านสุดท้ายรับส่วนที่เหลือเพื่อให้ผลรวมตรงพอดี
    IF v_discount = 0 THEN
      v_share := 0;
    ELSIF v_i = v_seller.n THEN
      v_share := GREATEST(0, LEAST(v_discount - v_alloc, v_seller.sub));
    ELSE
      v_share := ROUND(v_discount * v_seller.sub / v_subtotal, 2);
    END IF;
    v_alloc := v_alloc + v_share;

    v_order_id := nextval(pg_get_serial_sequence('public.orders', 'id'));

    INSERT INTO orders (
      id, order_no, user_id, subtotal, discount_amount, promo_code, total_amount, status,
      shipping_address, delivery_method, seller_username, shipping_fee, payout_amount, escrow_status, payment_id
    ) VALUES (
      v_order_id, 'ORD-' || lpad(v_order_id::text, 5, '0'), p_user_id, v_seller.sub, v_share,
      CASE WHEN v_share > 0 THEN v_applied_promo ELSE NULL END,
      v_seller.sub - v_share + v_fee, 'pending_payment',
      v_address, v_method, v_seller.seller, v_fee, v_seller.sub + v_fee, NULL, v_payment.id
    )
    RETURNING * INTO v_order;

    FOR v_rec IN
      SELECT * FROM jsonb_to_recordset(v_lines)
        AS x(product_id integer, name text, image_url text, price numeric, qty integer, subtotal numeric, seller text)
      WHERE x.seller = v_seller.seller
    LOOP
      INSERT INTO order_items (order_id, product_id, product_name, image_url, price, qty, subtotal)
      VALUES (v_order.id, v_rec.product_id, v_rec.name, v_rec.image_url, v_rec.price, v_rec.qty, v_rec.subtotal);

      UPDATE products
      SET stock = stock - v_rec.qty, sold = COALESCE(sold, 0) + v_rec.qty
      WHERE id = v_rec.product_id;
    END LOOP;

    v_orders := v_orders || jsonb_build_array(to_jsonb(v_order));
    v_grand := v_grand + v_order.total_amount;
  END LOOP;

  IF v_grand <= 0 THEN
    RAISE EXCEPTION 'ยอดชำระต้องมากกว่า 0 บาท';
  END IF;

  UPDATE payments SET amount = v_grand WHERE id = v_payment.id
  RETURNING * INTO v_payment;

  RETURN json_build_object(
    'success', true,
    'payment', json_build_object('id', v_payment.id, 'amount', v_payment.amount, 'expires_at', v_payment.expires_at),
    'order', v_orders->0,
    'orders', v_orders
  );
END;
$fn$;

-- ข้อมูลการชำระเงินของผู้ซื้อ (เจ้าของเท่านั้น)
CREATE FUNCTION public.get_payment(p_payment_id integer, p_user_id integer)
RETURNS json
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_pay public.payments;
BEGIN
  SELECT * INTO v_pay FROM payments WHERE id = p_payment_id;
  IF NOT FOUND OR v_pay.user_id IS DISTINCT FROM p_user_id THEN
    RAISE EXCEPTION 'ไม่พบรายการชำระเงินนี้';
  END IF;

  RETURN json_build_object(
    'id', v_pay.id,
    'amount', v_pay.amount,
    'status', v_pay.status,
    'expires_at', v_pay.expires_at,
    'qr_payload', v_pay.qr_payload,
    'provider', v_pay.provider,
    'orders', COALESCE((
      SELECT json_agg(json_build_object('id', o.id, 'order_no', o.order_no, 'total_amount', o.total_amount) ORDER BY o.id)
      FROM orders o WHERE o.payment_id = v_pay.id
    ), '[]'::json)
  );
END;
$fn$;

-- ---------------------------------------------------------------------
-- 12) ฝั่งร้านค้า (ไม่เห็นคำสั่งซื้อที่ยังไม่ชำระ/ยกเลิกก่อนชำระ)
-- ---------------------------------------------------------------------
CREATE FUNCTION public.get_seller_orders(p_seller_username text)
RETURNS json
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $fn$
  SELECT COALESCE(json_agg(row_to_json(t) ORDER BY t.created_at DESC), '[]'::json)
  FROM (
    SELECT o.id, o.order_no, o.status, o.delivery_method, o.subtotal, o.discount_amount,
           o.total_amount, o.shipping_fee, o.payout_amount, o.escrow_status, o.created_at,
           o.shipping_address, o.tracking_number, o.carrier, o.confirmed_at, o.shipped_at,
           o.arrived_at, o.completed_at, o.released_at, o.cancel_reason, o.return_status,
           COALESCE(NULLIF(btrim(concat(u.first_name, ' ', u.last_name)), ''), u.username) AS buyer_name,
           u.phone AS buyer_phone,
           (SELECT COALESCE(json_agg(json_build_object(
                     'id', oi.id, 'product_id', oi.product_id, 'product_name', oi.product_name,
                     'image_url', oi.image_url, 'price', oi.price, 'qty', oi.qty, 'subtotal', oi.subtotal
                   ) ORDER BY oi.id), '[]'::json)
            FROM order_items oi WHERE oi.order_id = o.id) AS items
    FROM orders o
    JOIN users u ON u.id = o.user_id
    WHERE o.seller_username = p_seller_username
      AND o.status <> 'pending_payment'
      AND NOT (o.status = 'cancelled' AND o.escrow_status IS NULL AND o.payment_id IS NOT NULL)
  ) t;
$fn$;

-- ร้านค้ายืนยันคำสั่งซื้อ: paid -> preparing
CREATE FUNCTION public.seller_confirm_order(p_order_id integer, p_seller_username text)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_order public.orders;
BEGIN
  SELECT * INTO v_order FROM orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ไม่พบคำสั่งซื้อนี้';
  END IF;
  IF v_order.seller_username IS DISTINCT FROM p_seller_username THEN
    RAISE EXCEPTION 'คำสั่งซื้อนี้ไม่ใช่ของร้านคุณ';
  END IF;
  IF v_order.status = 'pending_payment' THEN
    RAISE EXCEPTION 'คำสั่งซื้อนี้ยังไม่ได้ชำระเงิน';
  END IF;
  IF v_order.status <> 'paid' THEN
    RAISE EXCEPTION 'คำสั่งซื้อนี้ถูกยืนยันไปแล้วหรือถูกยกเลิก';
  END IF;

  UPDATE orders SET status = 'preparing', confirmed_at = NOW()
  WHERE id = p_order_id
  RETURNING * INTO v_order;

  RETURN json_build_object('success', true, 'order', to_jsonb(v_order));
END;
$fn$;

-- ร้านค้านำสินค้ามาส่งที่โรงเรียนเอง (เฉพาะ school): preparing -> to_school
CREATE FUNCTION public.seller_mark_dropoff(p_order_id integer, p_seller_username text)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_order public.orders;
BEGIN
  SELECT * INTO v_order FROM orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ไม่พบคำสั่งซื้อนี้';
  END IF;
  IF v_order.seller_username IS DISTINCT FROM p_seller_username THEN
    RAISE EXCEPTION 'คำสั่งซื้อนี้ไม่ใช่ของร้านคุณ';
  END IF;
  IF v_order.delivery_method <> 'school' THEN
    RAISE EXCEPTION 'คำสั่งซื้อนี้เป็นแบบจัดส่งถึงบ้าน ไม่ต้องนำสินค้ามาส่งที่โรงเรียน';
  END IF;
  IF v_order.status <> 'preparing' THEN
    RAISE EXCEPTION 'ต้องยืนยันคำสั่งซื้อก่อน หรือคำสั่งซื้อนี้ส่งมอบไปแล้ว/ถูกยกเลิก';
  END IF;

  UPDATE orders SET status = 'to_school', shipped_at = NOW()
  WHERE id = p_order_id
  RETURNING * INTO v_order;

  RETURN json_build_object('success', true, 'order', to_jsonb(v_order));
END;
$fn$;

-- ---------------------------------------------------------------------
-- 13) ฝั่งผู้ซื้อ
-- ---------------------------------------------------------------------
-- ผู้ซื้อกด "ได้รับสินค้าแล้ว": shipped -> completed (+ปล่อยเงินให้ร้านค้า), ready_for_pickup -> completed (เงินปล่อยไปแล้วตอนเจ้าหน้าที่รับของ)
CREATE FUNCTION public.buyer_confirm_received(p_order_id integer, p_user_id integer)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_order public.orders;
BEGIN
  SELECT * INTO v_order FROM orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ไม่พบคำสั่งซื้อนี้';
  END IF;
  IF v_order.user_id IS DISTINCT FROM p_user_id THEN
    RAISE EXCEPTION 'คำสั่งซื้อนี้ไม่ใช่ของคุณ';
  END IF;
  IF v_order.status NOT IN ('shipped', 'ready_for_pickup') THEN
    RAISE EXCEPTION 'ยังไม่สามารถยืนยันการรับสินค้าได้ (สินค้ายังไม่ถูกจัดส่ง/ยังไม่พร้อมรับ หรือคำสั่งซื้อปิดไปแล้ว)';
  END IF;
  IF v_order.return_status = 'open' THEN
    RAISE EXCEPTION 'มีคำขอคืนสินค้าที่รอแอดมินตรวจสอบ ไม่สามารถยืนยันการรับสินค้าได้';
  END IF;

  UPDATE orders SET status = 'completed', completed_at = NOW(), completion_type = 'buyer'
  WHERE id = p_order_id
  RETURNING * INTO v_order;

  -- ออเดอร์ระบบเก่า (escrow_status เป็น NULL) ร้านค้าได้รับเงินไปแล้วตอนชำระ จึงไม่จ่ายซ้ำ
  IF v_order.delivery_method = 'home' AND v_order.escrow_status = 'held' THEN
    PERFORM public.release_order_payment(p_order_id);
    SELECT * INTO v_order FROM orders WHERE id = p_order_id;
  END IF;

  RETURN json_build_object('success', true, 'order', to_jsonb(v_order));
END;
$fn$;

-- ขอคืนสินค้า: สร้างตั๋ว (type 'return') + ตั้ง return_status = 'open' (หยุดปิดอัตโนมัติ)
CREATE FUNCTION public.request_return(p_order_id integer, p_user_id integer, p_reason text)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_order public.orders;
  v_reason text := NULLIF(btrim(p_reason), '');
  v_tid integer;
  v_ticket_no text;
BEGIN
  IF v_reason IS NULL THEN
    RAISE EXCEPTION 'กรุณาระบุเหตุผลที่ขอคืนสินค้า';
  END IF;

  SELECT * INTO v_order FROM orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ไม่พบคำสั่งซื้อนี้';
  END IF;
  IF v_order.user_id IS DISTINCT FROM p_user_id THEN
    RAISE EXCEPTION 'คำสั่งซื้อนี้ไม่ใช่ของคุณ';
  END IF;
  IF v_order.return_status IS NOT NULL THEN
    RAISE EXCEPTION 'คำสั่งซื้อนี้มีการขอคืนสินค้าแล้ว';
  END IF;
  IF NOT (v_order.status IN ('shipped', 'ready_for_pickup')
          OR (v_order.status = 'completed' AND v_order.completed_at IS NOT NULL
              AND v_order.completed_at >= NOW() - INTERVAL '24 hours')) THEN
    RAISE EXCEPTION 'ขอคืนสินค้าได้เฉพาะคำสั่งซื้อที่จัดส่งแล้ว/พร้อมรับ หรือเพิ่งเสร็จสิ้นภายใน 24 ชั่วโมง';
  END IF;

  v_tid := nextval(pg_get_serial_sequence('public.tickets', 'id'));
  v_ticket_no := 'TK-' || lpad(v_tid::text, 5, '0');

  INSERT INTO tickets (id, ticket_no, user_id, type, subject, message, order_id)
  VALUES (v_tid, v_ticket_no, p_user_id, 'return', 'ขอคืนสินค้า ' || v_order.order_no, v_reason, p_order_id);

  UPDATE orders SET return_status = 'open', return_ticket_id = v_tid WHERE id = p_order_id;

  RETURN json_build_object('success', true, 'ticket_id', v_tid, 'ticket_no', v_ticket_no);
END;
$fn$;

-- แอดมินตัดสินคำขอคืนสินค้า: refund (เฉพาะเงินยังพักอยู่) | reject
CREATE FUNCTION public.admin_resolve_return(
  p_order_id integer, p_admin_user_id integer, p_decision text, p_note text DEFAULT NULL
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_admin text;
  v_order public.orders;
  v_note text := NULLIF(btrim(p_note), '');
BEGIN
  v_admin := public._assert_admin(p_admin_user_id);
  IF p_decision IS NULL OR p_decision NOT IN ('refund', 'reject') THEN
    RAISE EXCEPTION 'การตัดสินใจไม่ถูกต้อง (ต้องเป็น refund หรือ reject)';
  END IF;

  SELECT * INTO v_order FROM orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ไม่พบคำสั่งซื้อนี้';
  END IF;
  IF v_order.return_status IS DISTINCT FROM 'open' THEN
    RAISE EXCEPTION 'คำสั่งซื้อนี้ไม่มีคำขอคืนสินค้าที่รอดำเนินการ';
  END IF;

  IF p_decision = 'refund' THEN
    IF v_order.escrow_status IS DISTINCT FROM 'held' THEN
      RAISE EXCEPTION 'เงินโอนให้ร้านค้าแล้ว ต้องดำเนินการคืนเงินนอกระบบ';
    END IF;
    PERFORM public._refund_order(p_order_id, COALESCE('คืนสินค้า/คืนเงิน: ' || v_note, 'คืนสินค้า/คืนเงินตามคำขอของผู้ซื้อ'));
    UPDATE orders SET return_status = 'refunded' WHERE id = p_order_id;
  ELSE
    UPDATE orders SET return_status = 'rejected' WHERE id = p_order_id;
  END IF;

  IF v_order.return_ticket_id IS NOT NULL THEN
    UPDATE tickets
    SET status = 'resolved'::public.ticket_status, admin_note = p_note
    WHERE id = v_order.return_ticket_id;
  END IF;

  SELECT * INTO v_order FROM orders WHERE id = p_order_id;
  RETURN json_build_object('success', true, 'decision', p_decision, 'order', to_jsonb(v_order));
END;
$fn$;

-- แอดมินตั้ง/ล้างวันปิดยอดอัตโนมัติ (เฉพาะ home ที่ shipped)
CREATE FUNCTION public.admin_set_auto_close(p_order_id integer, p_admin_user_id integer, p_close_at timestamptz)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_order public.orders;
BEGIN
  PERFORM public._assert_admin(p_admin_user_id);

  SELECT * INTO v_order FROM orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ไม่พบคำสั่งซื้อนี้';
  END IF;
  IF v_order.delivery_method <> 'home' OR v_order.status <> 'shipped' THEN
    RAISE EXCEPTION 'ตั้งวันปิดยอดได้เฉพาะคำสั่งซื้อแบบจัดส่งถึงบ้านที่อยู่ระหว่างจัดส่ง';
  END IF;

  UPDATE orders SET auto_close_at = p_close_at WHERE id = p_order_id
  RETURNING * INTO v_order;

  RETURN json_build_object('success', true, 'order', to_jsonb(v_order));
END;
$fn$;

-- ---------------------------------------------------------------------
-- 14) ฝั่งเจ้าหน้าที่จุดรับสินค้า (staff / admin)
-- ---------------------------------------------------------------------
CREATE FUNCTION public.get_pickup_orders(p_staff_user_id integer)
RETURNS json
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $fn$
BEGIN
  PERFORM public._assert_staff(p_staff_user_id);

  RETURN (
    SELECT COALESCE(json_agg(row_to_json(t) ORDER BY t.created_at DESC), '[]'::json)
    FROM (
      SELECT o.id, o.order_no, o.status, o.delivery_method, o.total_amount, o.payout_amount,
             o.escrow_status, o.created_at, o.confirmed_at, o.shipped_at, o.arrived_at, o.completed_at,
             o.received_by, o.tracking_number, o.carrier, o.seller_username, o.return_status, sh.shop_name,
             COALESCE(NULLIF(btrim(concat(u.first_name, ' ', u.last_name)), ''), u.username) AS buyer_name,
             u.phone AS buyer_phone,
             (SELECT COALESCE(json_agg(json_build_object(
                       'id', oi.id, 'product_id', oi.product_id, 'product_name', oi.product_name,
                       'image_url', oi.image_url, 'price', oi.price, 'qty', oi.qty, 'subtotal', oi.subtotal
                     ) ORDER BY oi.id), '[]'::json)
              FROM order_items oi WHERE oi.order_id = o.id) AS items
      FROM orders o
      JOIN users u ON u.id = o.user_id
      LEFT JOIN users su ON su.username = o.seller_username
      LEFT JOIN LATERAL (
        SELECT s.shop_name FROM shops s
        WHERE s.user_id = su.id
        ORDER BY (s.status::text = 'approved') DESC, s.created_at DESC
        LIMIT 1
      ) sh ON true
      WHERE o.delivery_method = 'school'
        AND o.status <> 'pending_payment'
        AND (
          o.status IN ('preparing', 'to_school', 'ready_for_pickup')
          OR (o.status = 'completed'
              AND (o.completed_at AT TIME ZONE 'Asia/Bangkok')::date = (NOW() AT TIME ZONE 'Asia/Bangkok')::date)
        )
    ) t
  );
END;
$fn$;

-- เจ้าหน้าที่รับของที่โรงเรียนและตรวจแล้ว: preparing/to_school -> ready_for_pickup + ปล่อยเงินให้ร้านค้า
CREATE FUNCTION public.staff_receive_order(p_order_id integer, p_staff_user_id integer)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_staff text;
  v_order public.orders;
BEGIN
  v_staff := public._assert_staff(p_staff_user_id);

  SELECT * INTO v_order FROM orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ไม่พบคำสั่งซื้อนี้';
  END IF;
  IF v_order.delivery_method <> 'school' THEN
    RAISE EXCEPTION 'คำสั่งซื้อนี้เป็นแบบจัดส่งถึงบ้าน ไม่ผ่านจุดรับสินค้าโรงเรียน';
  END IF;
  IF v_order.status NOT IN ('preparing', 'to_school') THEN
    RAISE EXCEPTION 'คำสั่งซื้อนี้ไม่อยู่ในสถานะที่รับสินค้าเข้าได้ (รับไปแล้ว ยกเลิก หรือร้านยังไม่ยืนยัน)';
  END IF;
  IF v_order.escrow_status IS DISTINCT FROM 'held' THEN
    RAISE EXCEPTION 'คำสั่งซื้อนี้ไม่ได้อยู่ในสถานะพักเงิน';
  END IF;

  PERFORM public.release_order_payment(p_order_id);

  UPDATE orders SET status = 'ready_for_pickup', arrived_at = NOW(), received_by = v_staff
  WHERE id = p_order_id
  RETURNING * INTO v_order;

  RETURN json_build_object('success', true, 'order', to_jsonb(v_order));
END;
$fn$;

-- เจ้าหน้าที่ปฏิเสธสินค้า (ไม่ตรง/เสียหาย): สร้างรายการคืนเงินผู้ซื้อ + คืนสต็อก + ยกเลิก
CREATE FUNCTION public.staff_reject_order(p_order_id integer, p_staff_user_id integer, p_reason text)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_order public.orders;
  v_reason text := NULLIF(btrim(p_reason), '');
BEGIN
  PERFORM public._assert_staff(p_staff_user_id);
  IF v_reason IS NULL THEN
    RAISE EXCEPTION 'กรุณาระบุเหตุผลที่ปฏิเสธสินค้า';
  END IF;

  SELECT * INTO v_order FROM orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ไม่พบคำสั่งซื้อนี้';
  END IF;
  IF v_order.delivery_method <> 'school' THEN
    RAISE EXCEPTION 'คำสั่งซื้อนี้เป็นแบบจัดส่งถึงบ้าน ไม่ผ่านจุดรับสินค้าโรงเรียน';
  END IF;
  IF v_order.status NOT IN ('preparing', 'to_school') THEN
    RAISE EXCEPTION 'คำสั่งซื้อนี้ไม่อยู่ในสถานะที่ปฏิเสธได้';
  END IF;

  PERFORM public._refund_order(p_order_id, v_reason);

  SELECT * INTO v_order FROM orders WHERE id = p_order_id;
  RETURN json_build_object('success', true, 'order', to_jsonb(v_order));
END;
$fn$;

-- staff/admin ยกเลิกคำสั่งซื้อ (pending_payment/paid/preparing/to_school)
--   pending_payment -> ยกเลิก + คืนสต็อก (ยังไม่มีเงินเข้า) และยกเลิก payment ถ้าไม่มีคำสั่งซื้อค้างชำระเหลือ
--   escrow 'held'   -> สร้างรายการคืนเงินผู้ซื้อ + คืนสต็อก
--   escrow NULL     -> ออเดอร์ระบบเก่า: เปลี่ยนสถานะเป็น cancelled เท่านั้น ไม่ย้ายเงิน/ไม่คืนสต็อก
CREATE FUNCTION public.cancel_order(p_order_id integer, p_actor_user_id integer, p_reason text DEFAULT NULL)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_actor text;
  v_order public.orders;
  v_reason text;
BEGIN
  v_actor := public._assert_staff(p_actor_user_id);
  v_reason := COALESCE(NULLIF(btrim(p_reason), ''), 'ยกเลิกโดย ' || v_actor);

  SELECT * INTO v_order FROM orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ไม่พบคำสั่งซื้อนี้';
  END IF;
  IF v_order.status NOT IN ('pending_payment', 'paid', 'preparing', 'to_school') THEN
    RAISE EXCEPTION 'ยกเลิกได้เฉพาะคำสั่งซื้อที่ยังไม่ถูกส่งมอบสำเร็จ (รอชำระเงิน/รอร้านยืนยัน/กำลังเตรียม/กำลังส่งมาโรงเรียน)';
  END IF;

  IF v_order.status = 'pending_payment' THEN
    UPDATE orders SET status = 'cancelled', cancel_reason = v_reason WHERE id = p_order_id;
    PERFORM public._restock_order(p_order_id);
    IF v_order.payment_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM orders WHERE payment_id = v_order.payment_id AND status = 'pending_payment') THEN
      UPDATE payments SET status = 'cancelled' WHERE id = v_order.payment_id AND status = 'pending';
    END IF;
  ELSIF v_order.escrow_status = 'held' THEN
    PERFORM public._refund_order(p_order_id, v_reason);
  ELSIF v_order.escrow_status IS NULL THEN
    UPDATE orders SET status = 'cancelled', cancel_reason = v_reason WHERE id = p_order_id;
  ELSE
    RAISE EXCEPTION 'ไม่สามารถยกเลิกได้ เนื่องจากเงินถูกจ่ายให้ร้านค้าหรือคืนผู้ซื้อไปแล้ว';
  END IF;

  SELECT * INTO v_order FROM orders WHERE id = p_order_id;
  RETURN json_build_object('success', true, 'order', to_jsonb(v_order));
END;
$fn$;

-- ---------------------------------------------------------------------
-- 15) ปิดออเดอร์อัตโนมัติ (service-only; pg_cron รายชั่วโมง)
--     home   : shipped และถึงเวลา COALESCE(auto_close_at, shipped_at + home_auto_close_days) -> completed (auto) + ปล่อยเงินร้านค้า
--     school : ready_for_pickup เกิน school_auto_close_days (นับจาก arrived_at) -> completed (auto) (เงินปล่อยไปแล้ว)
--     ข้ามคำสั่งซื้อที่มีคำขอคืนสินค้าค้างอยู่ (return_status = 'open')
--     ออเดอร์ระบบเก่าที่ shipped_at เป็น NULL และไม่มี auto_close_at จะไม่ถูกปิดอัตโนมัติ
-- ---------------------------------------------------------------------
CREATE FUNCTION public.auto_complete_orders()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_home_days integer;
  v_school_days integer;
  v_count integer := 0;
  v_n integer;
  r record;
  v_order public.orders;
BEGIN
  SELECT COALESCE(home_auto_close_days, 7), COALESCE(school_auto_close_days, 3)
  INTO v_home_days, v_school_days
  FROM system_settings WHERE id = 1;
  v_home_days := COALESCE(v_home_days, 7);
  v_school_days := COALESCE(v_school_days, 3);

  FOR r IN
    SELECT id FROM orders
    WHERE status = 'shipped'
      AND delivery_method = 'home'
      AND return_status IS DISTINCT FROM 'open'
      AND NOW() >= COALESCE(auto_close_at, shipped_at + make_interval(days => v_home_days))
    ORDER BY id
  LOOP
    BEGIN
      SELECT * INTO v_order FROM orders WHERE id = r.id FOR UPDATE;
      IF v_order.status = 'shipped' AND v_order.return_status IS DISTINCT FROM 'open' THEN
        UPDATE orders SET status = 'completed', completed_at = NOW(), completion_type = 'auto'
        WHERE id = r.id;
        IF v_order.escrow_status = 'held' THEN
          PERFORM public.release_order_payment(r.id);
        END IF;
        v_count := v_count + 1;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'auto_complete_orders: order % failed: %', r.id, SQLERRM;
    END;
  END LOOP;

  UPDATE orders
  SET status = 'completed', completed_at = NOW(), completion_type = 'auto'
  WHERE status = 'ready_for_pickup'
    AND delivery_method = 'school'
    AND return_status IS DISTINCT FROM 'open'
    AND arrived_at < NOW() - make_interval(days => v_school_days);
  GET DIAGNOSTICS v_n = ROW_COUNT;

  RETURN v_count + v_n;
END;
$fn$;

-- แอดมินเปลี่ยนสิทธิ์ผู้ใช้ (user / staff / admin)
CREATE FUNCTION public.admin_set_user_level(p_admin_user_id integer, p_target_user_id integer, p_level text)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_admin_level text;
BEGIN
  SELECT level::text INTO v_admin_level FROM users WHERE id = p_admin_user_id;
  IF v_admin_level IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION 'เฉพาะผู้ดูแลระบบเท่านั้นที่เปลี่ยนสิทธิ์ผู้ใช้ได้';
  END IF;
  IF p_level NOT IN ('user', 'staff', 'admin') THEN
    RAISE EXCEPTION 'สิทธิ์ผู้ใช้ไม่ถูกต้อง';
  END IF;

  UPDATE users SET level = p_level::public.user_level WHERE id = p_target_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ไม่พบบัญชีผู้ใช้';
  END IF;
  RETURN json_build_object('success', true);
END;
$fn$;

-- ---------------------------------------------------------------------
-- 16) บัญชีธนาคารของผู้ใช้ (ผู้ซื้อ = รับเงินคืน, ร้านค้า = รับเงินขาย)
-- ---------------------------------------------------------------------
CREATE FUNCTION public.get_my_bank_account(p_user_id integer)
RETURNS json
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $fn$
  SELECT json_build_object('bank_code', b.bank_code, 'account_no', b.account_no,
                           'account_name', b.account_name, 'updated_at', b.updated_at)
  FROM user_bank_accounts b
  WHERE b.user_id = p_user_id;
$fn$;

CREATE FUNCTION public.upsert_my_bank_account(
  p_user_id integer, p_bank_code text, p_account_no text, p_account_name text
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_bank text := upper(btrim(COALESCE(p_bank_code, '')));
  v_no text := regexp_replace(COALESCE(p_account_no, ''), '[[:space:]-]', '', 'g');
  v_name text := btrim(COALESCE(p_account_name, ''));
  v_promoted integer;
BEGIN
  IF p_user_id IS NULL OR NOT EXISTS (SELECT 1 FROM users WHERE id = p_user_id) THEN
    RAISE EXCEPTION 'ไม่พบบัญชีผู้ใช้';
  END IF;
  IF v_bank NOT IN ('KBANK', 'SCB', 'BAY', 'BBL', 'KTB', 'TTB', 'GSB', 'BAAC', 'KKP', 'UOB', 'CIMB', 'LHB') THEN
    RAISE EXCEPTION 'ธนาคารไม่ถูกต้อง';
  END IF;
  IF v_no !~ '^[0-9]{10,15}$' THEN
    RAISE EXCEPTION 'เลขบัญชีต้องเป็นตัวเลข 10-15 หลัก';
  END IF;
  IF v_name = '' OR char_length(v_name) > 100 THEN
    RAISE EXCEPTION 'กรุณาระบุชื่อบัญชี (ไม่เกิน 100 ตัวอักษร)';
  END IF;

  INSERT INTO user_bank_accounts (user_id, bank_code, account_no, account_name, updated_at)
  VALUES (p_user_id, v_bank, v_no, v_name, NOW())
  ON CONFLICT (user_id) DO UPDATE
  SET bank_code = EXCLUDED.bank_code, account_no = EXCLUDED.account_no,
      account_name = EXCLUDED.account_name, updated_at = NOW();

  UPDATE payouts
  SET status = 'pending', bank_code = v_bank, account_no = v_no, account_name = v_name
  WHERE recipient_user_id = p_user_id AND status = 'awaiting_account';
  GET DIAGNOSTICS v_promoted = ROW_COUNT;

  RETURN json_build_object('success', true, 'promoted_payouts', v_promoted,
    'account', json_build_object('bank_code', v_bank, 'account_no', v_no, 'account_name', v_name));
END;
$fn$;

-- ---------------------------------------------------------------------
-- 17) แอดมิน: รายการจ่ายเงิน / คืนเงิน / กระทบยอด
-- ---------------------------------------------------------------------
CREATE FUNCTION public.admin_list_payouts(p_admin_user_id integer, p_status text DEFAULT NULL)
RETURNS json
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $fn$
BEGIN
  PERFORM public._assert_admin(p_admin_user_id);
  IF p_status IS NOT NULL
     AND p_status NOT IN ('awaiting_account', 'pending', 'processing', 'succeeded', 'failed', 'manual_paid') THEN
    RAISE EXCEPTION 'สถานะไม่ถูกต้อง';
  END IF;

  RETURN (
    SELECT COALESCE(json_agg(row_to_json(t) ORDER BY t.created_at DESC, t.id DESC), '[]'::json)
    FROM (
      SELECT po.id, po.order_id, o.order_no, po.kind, po.recipient_user_id,
             u.username AS recipient_username,
             COALESCE(NULLIF(btrim(concat(u.first_name, ' ', u.last_name)), ''), u.username) AS recipient_name,
             po.amount, po.status, po.bank_code,
             CASE WHEN po.account_no IS NULL THEN NULL
                  WHEN char_length(po.account_no) > 4
                    THEN repeat('•', char_length(po.account_no) - 4) || right(po.account_no, 4)
                  ELSE po.account_no END AS account_no,
             po.account_name, po.provider, po.provider_ref, po.attempts, po.last_error,
             po.created_at, po.processed_at, po.completed_at, po.completed_by
      FROM payouts po
      JOIN orders o ON o.id = po.order_id
      JOIN users u ON u.id = po.recipient_user_id
      WHERE p_status IS NULL OR po.status = p_status
    ) t
  );
END;
$fn$;

-- failed -> pending (ใช้บัญชีล่าสุดของผู้รับถ้ามี เผื่อผู้ใช้แก้เลขบัญชีแล้ว)
CREATE FUNCTION public.admin_retry_payout(p_payout_id integer, p_admin_user_id integer)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_po public.payouts;
  v_bank text;
  v_no text;
  v_name text;
  v_has boolean;
BEGIN
  PERFORM public._assert_admin(p_admin_user_id);

  SELECT * INTO v_po FROM payouts WHERE id = p_payout_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ไม่พบรายการจ่ายเงินนี้';
  END IF;
  IF v_po.status <> 'failed' THEN
    RAISE EXCEPTION 'ลองใหม่ได้เฉพาะรายการที่โอนไม่สำเร็จ (failed)';
  END IF;

  SELECT bank_code, account_no, account_name INTO v_bank, v_no, v_name
  FROM user_bank_accounts WHERE user_id = v_po.recipient_user_id;
  v_has := FOUND;

  UPDATE payouts
  SET status = 'pending',
      bank_code = CASE WHEN v_has THEN v_bank ELSE bank_code END,
      account_no = CASE WHEN v_has THEN v_no ELSE account_no END,
      account_name = CASE WHEN v_has THEN v_name ELSE account_name END
  WHERE id = p_payout_id
  RETURNING * INTO v_po;

  RETURN json_build_object('success', true, 'payout_id', v_po.id, 'status', v_po.status);
END;
$fn$;

-- pending/failed/processing -> manual_paid (แอดมินโอนเองผ่าน KBiz bulk แล้ว)
CREATE FUNCTION public.admin_mark_payout_paid(p_payout_id integer, p_admin_user_id integer, p_reference text DEFAULT NULL)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_admin text;
  v_po public.payouts;
BEGIN
  v_admin := public._assert_admin(p_admin_user_id);

  SELECT * INTO v_po FROM payouts WHERE id = p_payout_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ไม่พบรายการจ่ายเงินนี้';
  END IF;
  IF v_po.status NOT IN ('pending', 'failed', 'processing') THEN
    RAISE EXCEPTION 'ทำเครื่องหมายว่าโอนแล้วได้เฉพาะรายการที่รอโอน/กำลังโอน/โอนไม่สำเร็จ';
  END IF;
  -- ออเดอร์ที่ยกเลิกและคืนเงินผู้ซื้อแล้ว ห้ามจ่ายเงินให้ร้านซ้ำ
  IF v_po.kind = 'seller_payout' AND EXISTS (
       SELECT 1 FROM orders o WHERE o.id = v_po.order_id AND o.escrow_status = 'refunded') THEN
    RAISE EXCEPTION 'ออเดอร์นี้ถูกยกเลิกและคืนเงินผู้ซื้อแล้ว ไม่สามารถจ่ายเงินให้ร้านได้'
      USING ERRCODE = 'P0001', DETAIL = 'ORDER_REFUNDED';
  END IF;

  UPDATE payouts
  SET status = 'manual_paid', provider = 'manual', provider_ref = NULLIF(btrim(p_reference), ''),
      completed_at = NOW(), completed_by = v_admin, last_error = NULL
  WHERE id = p_payout_id
  RETURNING * INTO v_po;

  RETURN json_build_object('success', true, 'payout_id', v_po.id, 'status', v_po.status);
END;
$fn$;

-- กระทบยอดรายวัน (เขตเวลา Asia/Bangkok): เงินเข้า / เงินออก / ยอดที่ยังพักอยู่ / ยอดรอโอน
CREATE FUNCTION public.admin_reconciliation(p_admin_user_id integer, p_date date DEFAULT NULL)
RETURNS json
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_date date := COALESCE(p_date, (NOW() AT TIME ZONE 'Asia/Bangkok')::date);
  v_in_n integer;
  v_in numeric;
  v_sp_n integer;
  v_sp numeric;
  v_rf_n integer;
  v_rf numeric;
  v_held_n integer;
  v_held numeric;
  v_pend_n integer;
  v_pend numeric;
BEGIN
  PERFORM public._assert_admin(p_admin_user_id);

  SELECT COUNT(*), COALESCE(SUM(COALESCE(paid_amount, amount)), 0) INTO v_in_n, v_in
  FROM payments
  WHERE status = 'paid' AND (paid_at AT TIME ZONE 'Asia/Bangkok')::date = v_date;

  SELECT COUNT(*), COALESCE(SUM(amount), 0) INTO v_sp_n, v_sp
  FROM payouts
  WHERE kind = 'seller_payout' AND status IN ('succeeded', 'manual_paid')
    AND (completed_at AT TIME ZONE 'Asia/Bangkok')::date = v_date;

  SELECT COUNT(*), COALESCE(SUM(amount), 0) INTO v_rf_n, v_rf
  FROM payouts
  WHERE kind = 'buyer_refund' AND status IN ('succeeded', 'manual_paid')
    AND (completed_at AT TIME ZONE 'Asia/Bangkok')::date = v_date;

  SELECT COUNT(*), COALESCE(SUM(total_amount), 0) INTO v_held_n, v_held
  FROM orders WHERE escrow_status = 'held';

  SELECT COUNT(*), COALESCE(SUM(amount), 0) INTO v_pend_n, v_pend
  FROM payouts WHERE status IN ('awaiting_account', 'pending', 'processing', 'failed');

  RETURN json_build_object(
    'date', v_date,
    'money_in', v_in, 'money_in_count', v_in_n,
    'money_out', v_sp + v_rf, 'money_out_count', v_sp_n + v_rf_n,
    'seller_payouts', v_sp, 'seller_payouts_count', v_sp_n,
    'refunds', v_rf, 'refunds_count', v_rf_n,
    'held_balance', v_held, 'held_orders_count', v_held_n,
    'pending_payouts_amount', v_pend, 'pending_payouts_count', v_pend_n
  );
END;
$fn$;

-- ---------------------------------------------------------------------
-- 18) Payout worker (service-only)
-- ---------------------------------------------------------------------
-- รับงาน: pending -> processing (attempts+1) ด้วย FOR UPDATE SKIP LOCKED
CREATE FUNCTION public.claim_payouts(p_limit integer DEFAULT 10)
RETURNS SETOF public.payouts
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
BEGIN
  RETURN QUERY
  WITH picked AS (
    -- ข้ามการจ่ายให้ร้านของออเดอร์ที่ถูกยกเลิกและคืนเงินผู้ซื้อแล้ว (escrow_status = refunded)
    SELECT p.id FROM payouts p
    WHERE p.status = 'pending'
      AND NOT (p.kind = 'seller_payout' AND EXISTS (
        SELECT 1 FROM orders o WHERE o.id = p.order_id AND o.escrow_status = 'refunded'))
    ORDER BY p.id
    LIMIT GREATEST(COALESCE(p_limit, 10), 0)
    FOR UPDATE SKIP LOCKED
  ),
  upd AS (
    UPDATE payouts po
    SET status = 'processing', attempts = po.attempts + 1, processed_at = NOW()
    FROM picked
    WHERE po.id = picked.id
    RETURNING po.*
  )
  SELECT * FROM upd ORDER BY id;
END;
$fn$;

-- ปิดงาน: processing -> succeeded / failed
CREATE FUNCTION public.complete_payout(
  p_payout_id integer, p_success boolean, p_provider text, p_provider_ref text, p_error text
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_po public.payouts;
BEGIN
  SELECT * INTO v_po FROM payouts WHERE id = p_payout_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ไม่พบรายการจ่ายเงินนี้';
  END IF;
  IF v_po.status <> 'processing' THEN
    RAISE EXCEPTION 'รายการจ่ายเงินนี้ไม่ได้อยู่ในสถานะกำลังโอน (สถานะปัจจุบัน: %)', v_po.status;
  END IF;

  IF COALESCE(p_success, false) THEN
    UPDATE payouts
    SET status = 'succeeded', provider = COALESCE(p_provider, provider),
        provider_ref = COALESCE(NULLIF(btrim(p_provider_ref), ''), provider_ref),
        last_error = NULL, completed_at = NOW()
    WHERE id = p_payout_id
    RETURNING * INTO v_po;
  ELSE
    UPDATE payouts
    SET status = 'failed', provider = COALESCE(p_provider, provider),
        provider_ref = COALESCE(NULLIF(btrim(p_provider_ref), ''), provider_ref),
        last_error = left(COALESCE(p_error, 'unknown error'), 500)
    WHERE id = p_payout_id
    RETURNING * INTO v_po;
  END IF;

  RETURN json_build_object('success', true, 'payout_id', v_po.id, 'status', v_po.status);
END;
$fn$;

-- ---------------------------------------------------------------------
-- 19) สิทธิ์การเรียกใช้ (Supabase ให้ anon/authenticated/service_role เป็นค่าเริ่มต้น -> เพิกถอนให้ชัด)
-- ---------------------------------------------------------------------
-- ภายใน
REVOKE ALL ON FUNCTION public._assert_staff(integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._assert_admin(integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._restock_order(integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._create_payout(integer, text, integer, numeric) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._refund_order(integer, text) FROM PUBLIC, anon, authenticated;

-- service-only (payment server / Edge Function / pg_cron)
REVOKE ALL ON FUNCTION public.release_order_payment(integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mark_order_handed_to_carrier(integer, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.auto_complete_orders() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.set_payment_qr(integer, text, text, text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.confirm_payment(integer, numeric, text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.expire_payments(integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.claim_payouts(integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.complete_payout(integer, boolean, text, text, text) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.release_order_payment(integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.mark_order_handed_to_carrier(integer, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.auto_complete_orders() TO service_role;
GRANT EXECUTE ON FUNCTION public.set_payment_qr(integer, text, text, text, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.confirm_payment(integer, numeric, text, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.expire_payments(integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_payouts(integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.complete_payout(integer, boolean, text, text, text) TO service_role;

-- app-facing
REVOKE ALL ON FUNCTION public.create_order(integer, jsonb, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_payment(integer, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_seller_orders(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.seller_confirm_order(integer, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.seller_mark_dropoff(integer, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.buyer_confirm_received(integer, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.request_return(integer, integer, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_resolve_return(integer, integer, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_set_auto_close(integer, integer, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_pickup_orders(integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.staff_receive_order(integer, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.staff_reject_order(integer, integer, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.cancel_order(integer, integer, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_set_user_level(integer, integer, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_my_bank_account(integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.upsert_my_bank_account(integer, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_list_payouts(integer, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_retry_payout(integer, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_mark_payout_paid(integer, integer, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_reconciliation(integer, date) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.create_order(integer, jsonb, text, text, text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_payment(integer, integer) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_seller_orders(text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.seller_confirm_order(integer, text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.seller_mark_dropoff(integer, text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.buyer_confirm_received(integer, integer) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.request_return(integer, integer, text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_resolve_return(integer, integer, text, text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_set_auto_close(integer, integer, timestamptz) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_pickup_orders(integer) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.staff_receive_order(integer, integer) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.staff_reject_order(integer, integer, text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.cancel_order(integer, integer, text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_set_user_level(integer, integer, text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_my_bank_account(integer) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.upsert_my_bank_account(integer, text, text, text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_list_payouts(integer, text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_retry_payout(integer, integer) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_mark_payout_paid(integer, integer, text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_reconciliation(integer, date) TO anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- 20) pg_cron: ปิดออเดอร์อัตโนมัติรายชั่วโมง + ตัดรายการชำระเงินที่หมดเวลาทุกนาที
-- ---------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS pg_cron;

DO $do$
BEGIN
  BEGIN
    PERFORM cron.unschedule('plookpinto-auto-complete-orders');
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;
  PERFORM cron.schedule('plookpinto-auto-complete-orders', '0 * * * *', 'SELECT public.auto_complete_orders()');

  BEGIN
    PERFORM cron.unschedule('plookpinto-expire-payments');
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;
  PERFORM cron.schedule('plookpinto-expire-payments', '* * * * *', 'SELECT public.expire_payments()');
END
$do$;
