import type { Request, Response } from 'express';
import { pool } from '../server.js';
import { adjustWalletBalance } from './walletController.js';

interface CartItemInput {
  product_id: number;
  qty: number;
}

export const createOrder = async (req: Request, res: Response): Promise<void> => {
  const { user_id, items, promo_code, shipping_address } = req.body as {
    user_id: number;
    items: CartItemInput[];
    promo_code?: string;
    shipping_address?: string;
  };

  if (!user_id || !Array.isArray(items) || items.length === 0) {
    res.status(400).json({ success: false, error: 'ไม่มีสินค้าในตะกร้า' });
    return;
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    let subtotal = 0;
    const resolvedItems: { product_id: number; name: string; image_url: string | null; price: number; qty: number; subtotal: number; added_by: string }[] = [];

    for (const item of items) {
      const productResult = await client.query(
        'SELECT id, name, price, stock, image_url, added_by FROM products WHERE id = $1 FOR UPDATE',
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

    await adjustWalletBalance(client, user_id, totalAmount, 'debit', `ชำระค่าสินค้า (${resolvedItems.length} รายการ)`, 'system');

    const countResult = await client.query('SELECT COUNT(*) FROM orders');
    const orderNo = `ORD-${String(Number(countResult.rows[0].count) + 1).padStart(5, '0')}`;

    const orderResult = await client.query(
      `INSERT INTO orders (order_no, user_id, subtotal, discount_amount, promo_code, total_amount, shipping_address)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [orderNo, user_id, subtotal, discountAmount, appliedPromoCode, totalAmount, shipping_address || null]
    );
    const order = orderResult.rows[0];

    for (const item of resolvedItems) {
      await client.query(
        `INSERT INTO order_items (order_id, product_id, product_name, image_url, price, qty, subtotal)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [order.id, item.product_id, item.name, item.image_url, item.price, item.qty, item.subtotal]
      );
      await client.query('UPDATE products SET stock = stock - $1, sold = sold + $1 WHERE id = $2', [item.qty, item.product_id]);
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
    res.status(201).json({ success: true, message: 'สั่งซื้อสำเร็จ ชำระเงินผ่าน MyWallet เรียบร้อยแล้ว', order, items: resolvedItems });
  } catch (error) {
    await client.query('ROLLBACK');
    const message = error instanceof Error ? error.message : 'เกิดข้อผิดพลาดในการสั่งซื้อ';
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
  if (!['paid', 'preparing', 'shipped', 'completed', 'cancelled'].includes(status)) {
    res.status(400).json({ success: false, error: 'สถานะไม่ถูกต้อง' });
    return;
  }
  try {
    const result = await pool.query('UPDATE orders SET status = $1 WHERE id = $2 RETURNING *', [status, id]);
    if (result.rows.length === 0) {
      res.status(404).json({ success: false, error: 'ไม่พบคำสั่งซื้อนี้' });
      return;
    }
    res.status(200).json({ success: true, order: result.rows[0] });
  } catch (error) {
    if (error instanceof Error) console.error('Update Order Status Error:', error.message);
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการอัปเดตสถานะคำสั่งซื้อ' });
  }
};
