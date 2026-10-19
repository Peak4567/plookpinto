import type { Request, Response } from 'express';
import { pool } from '../server.js';
import { adjustWalletBalance } from './walletController.js';

interface CartItemInput {
  product_id: number;
  qty: number;
}

export const createOrder = async (req: Request, res: Response): Promise<void> => {
  const { user_id, items, promo_code, shipping_address, status: requestedStatus, payment_method } = req.body as {
    user_id: number;
    items: CartItemInput[];
    promo_code?: string;
    shipping_address?: string;
    status?: string;
    payment_method?: string;
  };

  if (!user_id || !Array.isArray(items) || items.length === 0) {
    res.status(400).json({ success: false, error: 'ไม่มีสินค้าในตะกร้า' });
    return;
  }

  // Validate item quantity: must be a positive integer (negative qty produces negative total, which debits as credit)
  // Also merge duplicate items to correctly validate total stock requirements
  const mergedQty = new Map<number, number>();
  for (const item of items) {
    const productId = Number(item?.product_id);
    const qty = Number(item?.qty);
    if (!Number.isInteger(productId) || productId <= 0 || !Number.isInteger(qty) || qty <= 0) {
      res.status(400).json({ success: false, error: 'ข้อมูลสินค้าในตะกร้าไม่ถูกต้อง' });
      return;
    }
    mergedQty.set(productId, (mergedQty.get(productId) || 0) + qty);
  }

  const isPending = requestedStatus === 'pending';

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    let subtotal = 0;
    const resolvedItems: { product_id: number; name: string; image_url: string | null; price: number; qty: number; subtotal: number; added_by: string }[] = [];

    for (const [productId, qty] of mergedQty) {
      const item = { product_id: productId, qty };
      const productResult = await client.query(
        "SELECT id, name, price, stock, image_url, added_by FROM products WHERE id = $1 AND status = 'อนุมัติ' FOR UPDATE",
        [item.product_id]
      );
      if (productResult.rows.length === 0) {
        throw new Error(`ไม่พบสินค้ารหัส #${item.product_id}`);
      }
      const product = productResult.rows[0];
      if (product.stock < item.qty) {
        throw new Error(`สินค้า "${product.name}" มีไม่เพียงพอ (คงเหลือ ${product.stock} ชิ้น)`);
      }
      const lineSubtotal = Number(product.price) * item.qty;
      subtotal += lineSubtotal;
      resolvedItems.push({
        product_id: product.id,
        name: product.name,
        image_url: product.image_url,
        price: Number(product.price),
        qty: item.qty,
        subtotal: lineSubtotal,
        added_by: product.added_by,
      });
    }

    let discountAmount = 0;
    let appliedPromoCode: string | null = null;
    if (promo_code) {
      const promoResult = await client.query(
        `SELECT * FROM promo_codes WHERE UPPER(code) = UPPER($1) AND is_active = true AND (expires_at IS NULL OR expires_at > NOW())`,
        [promo_code]
      );
      if (promoResult.rows.length === 0) {
        throw new Error('โค้ดส่วนลดไม่ถูกต้องหรือหมดอายุแล้ว');
      }
      const promo = promoResult.rows[0];
      if (subtotal < Number(promo.min_order_amount)) {
        throw new Error(`ยอดสั่งซื้อขั้นต่ำ ฿${Number(promo.min_order_amount).toLocaleString()} จึงจะใช้โค้ดนี้ได้`);
      }
      discountAmount =
        promo.discount_type === 'percent'
          ? Math.round((subtotal * Number(promo.discount_value)) / 100)
          : Number(promo.discount_value);
      discountAmount = Math.min(discountAmount, subtotal);
      appliedPromoCode = promo.code;
    }

    const totalAmount = subtotal - discountAmount;
    const method = payment_method || 'promptpay';

    // Only debit wallet immediately if NOT pending payment AND method is 'wallet'
    if (!isPending && method === 'wallet') {
      await adjustWalletBalance(client, user_id, totalAmount, 'debit', `ชำระค่าสินค้า (${resolvedItems.length} รายการ)`, 'system');
    }

    // Lock order number generation to run sequentially, preventing duplicates during concurrent checkouts (auto-released on COMMIT/ROLLBACK)
    await client.query("SELECT pg_advisory_xact_lock(hashtext('orders_order_no'))");
    const countResult = await client.query('SELECT COUNT(*) FROM orders');
    const orderNo = `ORD-${String(Number(countResult.rows[0].count) + 1).padStart(5, '0')}`;

    const orderStatus = isPending ? 'pending' : 'paid';
    const orderResult = await client.query(
      `INSERT INTO orders (order_no, user_id, subtotal, discount_amount, promo_code, total_amount, shipping_address, status, payment_method)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
      [orderNo, user_id, subtotal, discountAmount, appliedPromoCode, totalAmount, shipping_address || null, orderStatus, method]
    );
    const order = orderResult.rows[0];

    for (const item of resolvedItems) {
      await client.query(
        `INSERT INTO order_items (order_id, product_id, product_name, image_url, price, qty, subtotal)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [order.id, item.product_id, item.name, item.image_url, item.price, item.qty, item.subtotal]
      );

      // Only deduct stock immediately if NOT pending payment
      if (!isPending) {
        await client.query('UPDATE products SET stock = stock - $1, sold = sold + $1 WHERE id = $2', [item.qty, item.product_id]);
      }
    }

    // จ่ายเงินเข้ากระเป๋าเจ้าของร้านโดยตรงตามสินค้าที่ขายได้ (เต็มราคา ไม่หักส่วนลดโปรโมชั่นซึ่งเป็นต้นทุนของแพลตฟอร์ม)
    const earningsBySeller = new Map<string, number>();
    for (const item of resolvedItems) {
      if (!item.added_by) continue;
      earningsBySeller.set(item.added_by, (earningsBySeller.get(item.added_by) || 0) + item.subtotal);
    }
    for (const [sellerUsername, amount] of earningsBySeller) {
      const sellerResult = await client.query('SELECT id FROM users WHERE username = $1', [sellerUsername]);
      if (sellerResult.rows.length === 0) continue;
      const sellerId = sellerResult.rows[0].id;
      await adjustWalletBalance(client, sellerId, amount, 'credit', `ขายสินค้า คำสั่งซื้อ ${orderNo}`, 'system');
    }

    await client.query('COMMIT');
    res.status(201).json({
      success: true,
      message: isPending ? 'สร้างคำสั่งซื้อเรียบร้อยแล้ว รอชำระเงิน' : 'สั่งซื้อสำเร็จ ชำระเงินผ่าน MyWallet เรียบร้อยแล้ว',
      order,
      items: resolvedItems
    });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    const message = error instanceof Error ? error.message : 'เกิดข้อผิดพลาดในการสั่งซื้อ';
    res.status(400).json({ success: false, error: message });
  } finally {
    client.release();
  }
};

export const payOrder = async (req: Request, res: Response): Promise<void> => {
  const { id } = req.params;
  const { user_id, payment_method } = req.body as { user_id: number | string; payment_method?: string };
  const method = payment_method || 'promptpay';

  if (!id || !user_id) {
    res.status(400).json({ success: false, error: 'ข้อมูลสำหรับชำระเงินไม่ครบถ้วน' });
    return;
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const orderResult = await client.query(
      'SELECT id, order_no, user_id, total_amount, status FROM orders WHERE id = $1 FOR UPDATE',
      [id]
    );
    if (orderResult.rows.length === 0) {
      throw new Error('ไม่พบคำสั่งซื้อนี้ในระบบ');
    }
    const order = orderResult.rows[0];

    if (String(order.user_id) !== String(user_id)) {
      throw new Error('คุณไม่มีสิทธิ์ในการชำระเงินคำสั่งซื้อนี้');
    }

    if (order.status !== 'pending') {
      if (order.status === 'paid' || order.status === 'shipped' || order.status === 'completed') {
        throw new Error('คำสั่งซื้อนี้ได้รับการชำระเงินเรียบร้อยแล้ว');
      }
      throw new Error(`คำสั่งซื้อนี้อยู่ในสถานะ ${order.status} ไม่สามารถชำระเงินได้`);
    }

    // Check items and stock
    const itemsResult = await client.query(
      'SELECT product_id, product_name, qty, subtotal, price, image_url FROM order_items WHERE order_id = $1',
      [order.id]
    );
    if (itemsResult.rows.length === 0) {
      throw new Error('ไม่พบรายการสินค้าในคำสั่งซื้อนี้');
    }

    for (const item of itemsResult.rows) {
      if (!item.product_id) continue;
      const productResult = await client.query(
        "SELECT id, name, stock FROM products WHERE id = $1 FOR UPDATE",
        [item.product_id]
      );
      if (productResult.rows.length === 0) {
        throw new Error(`ไม่พบสินค้า "${item.product_name}" ในระบบ`);
      }
      const product = productResult.rows[0];
      if (Number(product.stock) < Number(item.qty)) {
        throw new Error(`สินค้า "${product.name}" มีไม่เพียงพอ (คงเหลือ ${product.stock} ชิ้น)`);
      }
    }

    const totalAmount = Number(order.total_amount);

    // 1. Debit Wallet only if payment_method is 'wallet'. Otherwise, it is direct payment via PromptPay QR / Bank transfer (จำลองจ่ายเงินเลยไม่ต้องเติมเงิน)
    if (method === 'wallet') {
      await adjustWalletBalance(
        client,
        order.user_id,
        totalAmount,
        'debit',
        `ชำระค่าสินค้าคำสั่งซื้อ ${order.order_no} ผ่าน MyWallet`,
        'system'
      );
    }

    // 2. Deduct Stock
    for (const item of itemsResult.rows) {
      if (!item.product_id) continue;
      await client.query(
        'UPDATE products SET stock = stock - $1, sold = sold + $1 WHERE id = $2',
        [item.qty, item.product_id]
      );
    }

    // 3. Update order status to 'paid' and record payment_method
    const updatedOrder = await client.query(
      'UPDATE orders SET status = $1, payment_method = $2 WHERE id = $3 RETURNING *',
      ['paid', method, order.id]
    );

    // 4. Pay sellers their earnings
    const earningsBySeller = new Map<string, number>();
    for (const item of itemsResult.rows) {
      const pRes = await client.query('SELECT added_by FROM products WHERE id = $1', [item.product_id]);
      const addedBy = pRes.rows[0]?.added_by;
      if (addedBy) {
        earningsBySeller.set(addedBy, (earningsBySeller.get(addedBy) || 0) + Number(item.subtotal));
      }
    }
    for (const [sellerUsername, amount] of earningsBySeller) {
      const sellerResult = await client.query('SELECT id FROM users WHERE username = $1', [sellerUsername]);
      if (sellerResult.rows.length === 0) continue;
      const sellerId = sellerResult.rows[0].id;
      await adjustWalletBalance(client, sellerId, amount, 'credit', `ขายสินค้า คำสั่งซื้อ ${order.order_no}`, 'system');
    }

    // 5. Create notification for user
    try {
      await client.query(
        `INSERT INTO notifications (user_id, category, title, detail, icon, icon_color, link_url, is_read)
         VALUES ($1, 'คำสั่งซื้อ', 'ชำระเงินคำสั่งซื้อสำเร็จแล้ว 🎉', $2, 'shopping-bag', '#5b8c4d', '/history', false)`,
        [order.user_id, `คำสั่งซื้อ ${order.order_no} ยอด ฿${totalAmount.toLocaleString()} ได้รับการชำระเรียบร้อยแล้ว เตรียมจัดส่งสินค้า`]
      );
    } catch (notifErr: any) {
      console.warn('Failed to insert order payment notification:', notifErr.message);
    }

    await client.query('COMMIT');
    res.status(200).json({
      success: true,
      message: 'ชำระเงินสำเร็จ ตัดสต็อกสินค้าเรียบร้อยแล้ว',
      order: updatedOrder.rows[0],
      items: itemsResult.rows,
    });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    const message = error instanceof Error ? error.message : 'เกิดข้อผิดพลาดในการชำระเงิน';
    res.status(400).json({ success: false, error: message });
  } finally {
    client.release();
  }
};

export const getMyOrders = async (req: Request, res: Response): Promise<void> => {
  const { userId } = req.params;
  try {
    const ordersResult = await pool.query(
      `SELECT id, order_no, subtotal, discount_amount, promo_code, total_amount, status,
              TO_CHAR(created_at, 'DD Mon YYYY HH24:MI') AS created_at
       FROM orders WHERE user_id = $1 ORDER BY created_at DESC`,
      [userId]
    );

    const orders = await Promise.all(
      ordersResult.rows.map(async (order) => {
        const itemsResult = await pool.query('SELECT * FROM order_items WHERE order_id = $1', [order.id]);
        return { ...order, items: itemsResult.rows };
      })
    );

    res.status(200).json(orders);
  } catch (error) {
    if (error instanceof Error) console.error('Get My Orders Error:', error.message);
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการดึงข้อมูลคำสั่งซื้อ' });
  }
};

export const getOrderById = async (req: Request, res: Response): Promise<void> => {
  const { id } = req.params;
  try {
    const orderResult = await pool.query(
      `SELECT id, order_no, subtotal, discount_amount, promo_code, total_amount, status,
              TO_CHAR(created_at, 'DD Mon YYYY HH24:MI') AS created_at
       FROM orders WHERE id = $1`,
      [id]
    );
    if (orderResult.rows.length === 0) {
      res.status(404).json({ success: false, error: 'ไม่พบคำสั่งซื้อนี้' });
      return;
    }
    const itemsResult = await pool.query('SELECT * FROM order_items WHERE order_id = $1', [id]);
    res.status(200).json({ success: true, order: { ...orderResult.rows[0], items: itemsResult.rows } });
  } catch (error) {
    if (error instanceof Error) console.error('Get Order By Id Error:', error.message);
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการดึงข้อมูลคำสั่งซื้อ' });
  }
};

export const getAllOrders = async (req: Request, res: Response): Promise<void> => {
  try {
    const result = await pool.query(
      `SELECT o.id, o.order_no, o.total_amount, o.status,
              TO_CHAR(o.created_at, 'DD Mon YYYY HH24:MI') AS created_at,
              COALESCE(NULLIF(TRIM(CONCAT(u.first_name, ' ', u.last_name)), ''), u.username) AS buyer_name,
              (SELECT COUNT(*) FROM order_items WHERE order_id = o.id) AS item_count
       FROM orders o
       JOIN users u ON u.id = o.user_id
       ORDER BY o.created_at DESC`
    );
    res.status(200).json(result.rows);
  } catch (error) {
    if (error instanceof Error) console.error('Get All Orders Error:', error.message);
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการดึงข้อมูลคำสั่งซื้อ' });
  }
};

export const updateOrderStatus = async (req: Request, res: Response): Promise<void> => {
  const { id } = req.params;
  const { status } = req.body;
  if (!['pending', 'paid', 'shipped', 'completed', 'cancelled'].includes(status)) {
    res.status(400).json({ success: false, error: 'สถานะไม่ถูกต้อง' });
    return;
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const current = await client.query('SELECT id, user_id, order_no, status, total_amount FROM orders WHERE id = $1 FOR UPDATE', [id]);
    if (current.rows.length === 0) {
      await client.query('ROLLBACK');
      res.status(404).json({ success: false, error: 'ไม่พบคำสั่งซื้อนี้' });
      return;
    }
    const order = current.rows[0];

    // Closed orders (completed/cancelled) cannot change status again, preventing double refunds
    if (order.status === 'cancelled' || order.status === 'completed') {
      await client.query('ROLLBACK');
      res.status(400).json({ success: false, error: 'คำสั่งซื้อนี้ปิดไปแล้ว ไม่สามารถเปลี่ยนสถานะได้' });
      return;
    }

    if (status === 'cancelled') {
      // Refund wallet balance and restore product stock only if order was already paid
      if (order.status !== 'pending') {
        const refund = Number(order.total_amount);
        if (refund > 0) {
          await adjustWalletBalance(client, order.user_id, refund, 'credit', `คืนเงินคำสั่งซื้อ ${order.order_no}`, 'system');
        }
        const orderItems = await client.query('SELECT product_id, qty FROM order_items WHERE order_id = $1', [id]);
        for (const item of orderItems.rows) {
          if (item.product_id == null) continue;
          await client.query(
            'UPDATE products SET stock = stock + $1, sold = GREATEST(sold - $1, 0) WHERE id = $2',
            [item.qty, item.product_id]
          );
        }
      }
    }

    const result = await client.query('UPDATE orders SET status = $1 WHERE id = $2 RETURNING *', [status, id]);
    await client.query('COMMIT');
    res.status(200).json({ success: true, order: result.rows[0] });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    if (error instanceof Error) console.error('Update Order Status Error:', error.message);
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการอัปเดตสถานะคำสั่งซื้อ' });
  } finally {
    client.release();
  }
};
