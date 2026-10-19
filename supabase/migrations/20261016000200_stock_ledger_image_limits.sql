-- ============================================================================
-- Migration: stock_ledger_image_limits (ported ideas from plookpinto/20261010000400_catalog_stock.sql
--            and plookpinto/20261010000200_foundation.sql — rewritten for the escrow branch)
-- วันที่: 2026-10-16
--
-- 1) public.stock_movements  สมุดบันทึกทุกการเปลี่ยนแปลง products.stock (trigger อัตโนมัติ)
--    - reason: order | cancel_restock | return_restock | seller_restock | seller_adjust | admin_adjust
--    - ครอบคลุมการตัดสต็อกตอนสั่งซื้อ (create_order) และการคืนสต็อก (_restock_order) ของ escrow
-- 2) RPC (ทุกตัวรับ p_user_id และตรวจสิทธิ์ภายใน ไม่ใช้ auth.uid()/app.*)
--    - seller_adjust_stock(p_user_id, p_product_id, p_delta, p_reason, p_note) -> {product_id, stock, movement_id}
--    - get_stock_movements(p_user_id, p_product_id, p_limit)                  -> [{id, delta, stock_after, reason, note, order_id, actor_name, created_at}]
--    - get_upload_limits()  (anon ได้)                                       -> {product_image_max_kb, product_image_max_dimension}
-- 3) system_settings.product_image_max_kb / product_image_max_dimension (ค่าเริ่ม 1024 KB / 1600 px)
--    + sync ขนาดไฟล์สูงสุดของ storage bucket 'product-images' (ถ้ามี bucket นั้น; ล้มเหลวได้แค่ WARNING)
--
-- ความเข้ากันได้กับ escrow (20261015000000_order_fulfillment.sql) — ไม่แก้ไฟล์นั้น:
--   * create_order: INSERT order_items ก่อนแล้วจึง UPDATE products.stock -> trigger ที่ order_items
--     ตั้ง GUC reason='order' + order_id + actor (ผู้ซื้อ) ให้ก่อน จึงบันทึกได้ครบ
--   * _restock_order / revive / ตัดสต็อกอื่น ๆ ที่ไม่มี GUC: ค่าเริ่มต้น "ลด = order, เพิ่ม = cancel_restock"
--     (order_id เป็น NULL) — หากต้องการ reason/order_id ที่แม่นขึ้น ดู docs/INTEGRATION-NOTES.md ข้อเสนอแก้ escrow
--
-- Idempotent: รันซ้ำได้ (CREATE OR REPLACE / IF NOT EXISTS / DROP ... IF EXISTS ก่อนสร้างทุกครั้ง)
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1) system_settings: ขนาดรูปสินค้า
-- ----------------------------------------------------------------------------
INSERT INTO public.system_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.system_settings
  ADD COLUMN IF NOT EXISTS product_image_max_kb integer NOT NULL DEFAULT 1024,
  ADD COLUMN IF NOT EXISTS product_image_max_dimension integer NOT NULL DEFAULT 1600;

COMMENT ON COLUMN public.system_settings.product_image_max_kb IS 'ขนาดไฟล์รูปสินค้าสูงสุด (KB) หลังบีบอัดในแอป; ใช้ตั้ง file_size_limit ของ bucket product-images';
COMMENT ON COLUMN public.system_settings.product_image_max_dimension IS 'ความกว้าง/ยาวสูงสุดของรูปสินค้า (px) ก่อนอัปโหลด';

ALTER TABLE public.system_settings DROP CONSTRAINT IF EXISTS system_settings_product_image_max_kb_chk;
ALTER TABLE public.system_settings ADD CONSTRAINT system_settings_product_image_max_kb_chk
  CHECK (product_image_max_kb BETWEEN 100 AND 20480);

ALTER TABLE public.system_settings DROP CONSTRAINT IF EXISTS system_settings_product_image_max_dimension_chk;
ALTER TABLE public.system_settings ADD CONSTRAINT system_settings_product_image_max_dimension_chk
  CHECK (product_image_max_dimension BETWEEN 320 AND 4096);

-- sync ขนาดไฟล์ของ bucket เมื่อแอดมินเปลี่ยนค่า (ล้มเหลวได้ — แค่แจ้งเตือน ไม่ทำให้การบันทึกค่าล้มเหลว)
CREATE OR REPLACE FUNCTION public._apply_product_image_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
BEGIN
  BEGIN
    UPDATE storage.buckets
    SET file_size_limit = NEW.product_image_max_kb::bigint * 1024
    WHERE id = 'product-images';
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'ปรับ file_size_limit ของ bucket product-images ไม่สำเร็จ: %', SQLERRM;
  END;
  RETURN NEW;
END;
$fn$;

DROP TRIGGER IF EXISTS system_settings_apply_product_image_limit ON public.system_settings;
CREATE TRIGGER system_settings_apply_product_image_limit
  AFTER UPDATE OF product_image_max_kb ON public.system_settings
  FOR EACH ROW EXECUTE FUNCTION public._apply_product_image_limit();

-- ค่าเริ่มต้นตอนรัน migration (ถ้ามีตาราง storage.buckets และ bucket product-images แล้ว)
DO $do$
BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL THEN
    UPDATE storage.buckets
    SET file_size_limit = (SELECT product_image_max_kb::bigint * 1024 FROM public.system_settings WHERE id = 1)
    WHERE id = 'product-images';
  END IF;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'ปรับ file_size_limit ของ bucket product-images ตอน migration ไม่สำเร็จ: %', SQLERRM;
END
$do$;

-- ----------------------------------------------------------------------------
-- 2) stock_movements: สมุดบันทึกสต็อก
--    ไม่มี CHECK ที่ stock_after / reason ระดับตาราง เพื่อไม่ให้ trigger ทำให้การอัปเดตสต็อกของ escrow ล้มเหลว
--    (trigger เป็นผู้คัดกรอง reason ให้อยู่ในชุดที่กำหนดเสมอ)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.stock_movements (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  product_id integer NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  delta integer NOT NULL CHECK (delta <> 0),
  stock_after integer NOT NULL,
  reason text NOT NULL CHECK (reason IN (
    'order', 'cancel_restock', 'return_restock', 'seller_restock', 'seller_adjust', 'admin_adjust'
  )),
  order_id integer NULL REFERENCES public.orders(id) ON DELETE SET NULL,
  actor_user_id integer NULL REFERENCES public.users(id) ON DELETE SET NULL,
  note text NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.stock_movements IS 'สมุดบันทึกการเปลี่ยนแปลง products.stock ทุกครั้ง (เขียนโดย trigger products_stock_ledger เท่านั้น)';
COMMENT ON COLUMN public.stock_movements.delta IS 'จำนวนที่เปลี่ยนแปลง (+ เพิ่ม / - ลด)';
COMMENT ON COLUMN public.stock_movements.stock_after IS 'สต็อกคงเหลือหลังการเปลี่ยนแปลงนี้';

CREATE INDEX IF NOT EXISTS stock_movements_product_id_idx ON public.stock_movements (product_id, id DESC);
CREATE INDEX IF NOT EXISTS stock_movements_order_id_idx ON public.stock_movements (order_id);

ALTER TABLE public.stock_movements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.stock_movements FROM anon, authenticated;
REVOKE ALL ON SEQUENCE public.stock_movements_id_seq FROM anon, authenticated;

-- ----------------------------------------------------------------------------
-- 3) Trigger: บริบทการตัดสต็อกจากการสั่งซื้อ (order_items BEFORE INSERT)
--    create_order แทรก order_items แล้วค่อย UPDATE products.stock ของรายการนั้น
--    จึงตั้ง GUC ให้ trigger ของ products บันทึก reason='order' และ order_id ได้ถูกต้อง
--    (trigger ของ products จะรีเซ็ต GUC ทันทีหลังใช้ จึงไม่ค้างไปยังการเปลี่ยนสต็อกครั้งถัดไป)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._order_items_stock_context()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
BEGIN
  PERFORM set_config('plk.stock_reason', 'order', true);
  PERFORM set_config('plk.stock_order_id', NEW.order_id::text, true);
  PERFORM set_config('plk.stock_actor_id', COALESCE((SELECT o.user_id::text FROM orders o WHERE o.id = NEW.order_id), ''), true);
  PERFORM set_config('plk.stock_note', '', true);
  RETURN NEW;
END;
$fn$;

DROP TRIGGER IF EXISTS order_items_stock_context ON public.order_items;
CREATE TRIGGER order_items_stock_context
  BEFORE INSERT ON public.order_items
  FOR EACH ROW EXECUTE FUNCTION public._order_items_stock_context();

-- ----------------------------------------------------------------------------
-- 4) Trigger: บันทึก stock_movements ทุกครั้งที่ products.stock เปลี่ยน
--    GUC (ถ้าตั้งไว้ และค่าอยู่ในชุดที่รองรับ):
--      plk.stock_reason, plk.stock_order_id, plk.stock_actor_id, plk.stock_note
--    ค่าเริ่มต้นเมื่อไม่มี GUC: INSERT -> seller_restock, ลด -> order, เพิ่ม -> cancel_restock
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._products_stock_ledger()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_delta integer;
  v_reason text;
  v_order_id integer;
  v_actor_id integer;
  v_note text;
BEGIN
  -- อ่านบริบทแล้ว "ใช้ครั้งเดียว" (รีเซ็ตทันที) เพื่อไม่ให้ค่าค้างไปปนกับการเปลี่ยนสต็อกครั้งถัดไปในธุรกรรมเดียวกัน
  v_reason := NULLIF(current_setting('plk.stock_reason', true), '');
  v_order_id := NULLIF(current_setting('plk.stock_order_id', true), '')::integer;
  v_actor_id := NULLIF(current_setting('plk.stock_actor_id', true), '')::integer;
  v_note := NULLIF(current_setting('plk.stock_note', true), '');
  PERFORM set_config('plk.stock_reason', '', true);
  PERFORM set_config('plk.stock_order_id', '', true);
  PERFORM set_config('plk.stock_actor_id', '', true);
  PERFORM set_config('plk.stock_note', '', true);

  v_delta := NEW.stock - CASE WHEN TG_OP = 'UPDATE' THEN OLD.stock ELSE 0 END;
  IF v_delta = 0 THEN
    RETURN NEW;
  END IF;

  IF v_reason IS NULL OR v_reason NOT IN ('order', 'cancel_restock', 'return_restock', 'seller_restock', 'seller_adjust', 'admin_adjust') THEN
    v_reason := CASE
      WHEN TG_OP = 'INSERT' THEN 'seller_restock'
      WHEN v_delta > 0 THEN 'cancel_restock'
      ELSE 'order'
    END;
    v_order_id := NULL;
  END IF;

  INSERT INTO stock_movements (product_id, delta, stock_after, reason, order_id, actor_user_id, note)
  VALUES (NEW.id, v_delta, NEW.stock, v_reason, v_order_id, v_actor_id, v_note);

  RETURN NEW;
END;
$fn$;

DROP TRIGGER IF EXISTS products_stock_ledger ON public.products;
CREATE TRIGGER products_stock_ledger
  AFTER INSERT OR UPDATE OF stock ON public.products
  FOR EACH ROW EXECUTE FUNCTION public._products_stock_ledger();

-- ----------------------------------------------------------------------------
-- 5) RPC: ผู้ขาย (เจ้าของสินค้า) หรือแอดมิน ปรับสต็อก
--    seller_restock : ต้องเป็นบวก
--    seller_adjust  : บวกหรือลบ (เช่น ของเสีย/นับสต็อกใหม่)
--    admin_adjust   : เฉพาะแอดมิน
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.seller_adjust_stock(
  p_user_id integer,
  p_product_id integer,
  p_delta integer,
  p_reason text,
  p_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_username text;
  v_level text;
  v_is_admin boolean;
  v_reason text := btrim(COALESCE(p_reason, ''));
  v_note text := NULLIF(btrim(COALESCE(p_note, '')), '');
  v_product public.products%ROWTYPE;
  v_new integer;
  v_movement_id bigint;
BEGIN
  SELECT username, level::text INTO v_username, v_level FROM users WHERE id = p_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ไม่พบบัญชีผู้ใช้';
  END IF;
  v_is_admin := (v_level = 'admin');

  IF p_delta IS NULL OR p_delta = 0 OR abs(p_delta) > 100000 THEN
    RAISE EXCEPTION 'จำนวนที่ปรับต้องไม่เป็น 0 และไม่เกิน 100,000';
  END IF;
  IF v_reason NOT IN ('seller_restock', 'seller_adjust', 'admin_adjust') THEN
    RAISE EXCEPTION 'เหตุผลการปรับสต็อกไม่ถูกต้อง';
  END IF;
  IF v_reason = 'admin_adjust' AND NOT v_is_admin THEN
    RAISE EXCEPTION 'เฉพาะผู้ดูแลระบบเท่านั้นที่ใช้เหตุผล admin_adjust ได้';
  END IF;
  IF v_reason = 'seller_restock' AND p_delta < 0 THEN
    RAISE EXCEPTION 'การเติมสต็อกต้องเป็นจำนวนบวก (ใช้ seller_adjust สำหรับการลด)';
  END IF;
  IF v_note IS NOT NULL AND char_length(v_note) > 200 THEN
    RAISE EXCEPTION 'หมายเหตุยาวเกิน 200 ตัวอักษร';
  END IF;

  SELECT * INTO v_product FROM products WHERE id = p_product_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ไม่พบสินค้า';
  END IF;
  IF NOT v_is_admin AND v_product.added_by IS DISTINCT FROM v_username THEN
    RAISE EXCEPTION 'ไม่มีสิทธิ์แก้ไขสต็อกของสินค้านี้';
  END IF;

  v_new := v_product.stock + p_delta;
  IF v_new < 0 THEN
    RAISE EXCEPTION 'สต็อกจะติดลบ ไม่สามารถปรับได้ (คงเหลือ % ชิ้น)', v_product.stock;
  END IF;

  PERFORM set_config('plk.stock_reason', v_reason, true);
  PERFORM set_config('plk.stock_order_id', '', true);
  PERFORM set_config('plk.stock_actor_id', p_user_id::text, true);
  PERFORM set_config('plk.stock_note', COALESCE(v_note, ''), true);

  UPDATE products SET stock = v_new WHERE id = p_product_id;

  PERFORM set_config('plk.stock_reason', '', true);
  PERFORM set_config('plk.stock_order_id', '', true);
  PERFORM set_config('plk.stock_actor_id', '', true);
  PERFORM set_config('plk.stock_note', '', true);

  SELECT id INTO v_movement_id FROM stock_movements
  WHERE product_id = p_product_id ORDER BY id DESC LIMIT 1;

  RETURN jsonb_build_object('product_id', p_product_id, 'stock', v_new, 'movement_id', v_movement_id);
END;
$fn$;

-- ----------------------------------------------------------------------------
-- 6) RPC: ประวัติสต็อก (เจ้าของสินค้า หรือแอดมินเท่านั้น), ใหม่สุดก่อน, จำกัด 1..200 แถว
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_stock_movements(
  p_user_id integer,
  p_product_id integer,
  p_limit integer DEFAULT 50
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_username text;
  v_level text;
  v_owner text;
BEGIN
  SELECT username, level::text INTO v_username, v_level FROM users WHERE id = p_user_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ไม่พบบัญชีผู้ใช้';
  END IF;

  SELECT added_by INTO v_owner FROM products WHERE id = p_product_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ไม่พบสินค้า';
  END IF;
  IF v_level IS DISTINCT FROM 'admin' AND v_owner IS DISTINCT FROM v_username THEN
    RAISE EXCEPTION 'ไม่มีสิทธิ์ดูประวัติสต็อกของสินค้านี้';
  END IF;

  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
             'id', t.id,
             'delta', t.delta,
             'stock_after', t.stock_after,
             'reason', t.reason,
             'note', t.note,
             'order_id', t.order_id,
             'actor_name', t.actor_name,
             'created_at', t.created_at
           ) ORDER BY t.id DESC)
    FROM (
      SELECT sm.id, sm.delta, sm.stock_after, sm.reason, sm.note, sm.order_id,
             u.username AS actor_name, sm.created_at
      FROM stock_movements sm
      LEFT JOIN users u ON u.id = sm.actor_user_id
      WHERE sm.product_id = p_product_id
      ORDER BY sm.id DESC
      LIMIT GREATEST(LEAST(COALESCE(p_limit, 50), 200), 1)
    ) t
  ), '[]'::jsonb);
END;
$fn$;

-- ----------------------------------------------------------------------------
-- 7) RPC: ขนาดรูปสินค้าที่แอปใช้ (anon เรียกได้ — ค่าไม่ใช่ข้อมูลส่วนตัว)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_upload_limits()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $fn$
  SELECT jsonb_build_object(
    'product_image_max_kb',
      COALESCE((SELECT s.product_image_max_kb FROM system_settings s WHERE s.id = 1), 1024),
    'product_image_max_dimension',
      COALESCE((SELECT s.product_image_max_dimension FROM system_settings s WHERE s.id = 1), 1600)
  );
$fn$;

-- ----------------------------------------------------------------------------
-- 8) สิทธิ์การเรียกใช้ (ให้ชัด ตามแพตเทิร์นของ escrow migration)
-- ----------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public._apply_product_image_limit() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._order_items_stock_context() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._products_stock_ledger() FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.seller_adjust_stock(integer, integer, integer, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_stock_movements(integer, integer, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_upload_limits() FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.seller_adjust_stock(integer, integer, integer, text, text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_stock_movements(integer, integer, integer) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_upload_limits() TO anon, authenticated, service_role;
