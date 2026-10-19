import type { Request, Response } from 'express';
import { pool } from '../server.js';

export const getActivePromos = async (req: Request, res: Response): Promise<void> => {
  try {
    const result = await pool.query(
      `SELECT * FROM promo_codes
       WHERE is_active = true AND (expires_at IS NULL OR expires_at > NOW())
       ORDER BY created_at DESC`
    );
    res.status(200).json(result.rows);
  } catch (error) {
    if (error instanceof Error) console.error('Get Active Promos Error:', error.message);
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการดึงข้อมูลโปรโมชั่น' });
  }
};

export const validatePromo = async (req: Request, res: Response): Promise<void> => {
  const { code } = req.body;
  const subtotal = Number(req.body.subtotal);
  if (!code) {
    res.status(400).json({ success: false, error: 'กรุณากรอกโค้ดส่วนลด' });
    return;
  }
  if (!Number.isFinite(subtotal) || subtotal < 0) {
    res.status(400).json({ success: false, error: 'ยอดสั่งซื้อไม่ถูกต้อง' });
    return;
  }

  try {
    const result = await pool.query(
      `SELECT * FROM promo_codes WHERE UPPER(code) = UPPER($1) AND is_active = true AND (expires_at IS NULL OR expires_at > NOW())`,
      [code]
    );
    if (result.rows.length === 0) {
      res.status(404).json({ success: false, error: 'โค้ดส่วนลดไม่ถูกต้องหรือหมดอายุแล้ว' });
      return;
    }

    const promo = result.rows[0];
    if (Number(subtotal) < Number(promo.min_order_amount)) {
      res.status(400).json({
        success: false,
        error: `ยอดสั่งซื้อขั้นต่ำ ฿${Number(promo.min_order_amount).toLocaleString()} จึงจะใช้โค้ดนี้ได้`,
      });
      return;
    }

    const discount =
      promo.discount_type === 'percent'
        ? Math.round((Number(subtotal) * Number(promo.discount_value)) / 100)
        : Number(promo.discount_value);

    res.status(200).json({ success: true, promo, discount: Math.min(discount, Number(subtotal)) });
  } catch (error) {
    if (error instanceof Error) console.error('Validate Promo Error:', error.message);
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการตรวจสอบโค้ดส่วนลด' });
  }
};

export const getAllPromos = async (req: Request, res: Response): Promise<void> => {
  try {
    const result = await pool.query('SELECT * FROM promo_codes ORDER BY created_at DESC');
    res.status(200).json(result.rows);
  } catch (error) {
    if (error instanceof Error) console.error('Get All Promos Error:', error.message);
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการดึงข้อมูลโปรโมชั่น' });
  }
};

export const createPromo = async (req: Request, res: Response): Promise<void> => {
  const { code, title, discount_type, discount_value, min_order_amount, expires_at } = req.body;

  if (!code || !title || !discount_type || !discount_value) {
    res.status(400).json({ success: false, error: 'กรุณากรอกข้อมูลโปรโมชั่นให้ครบถ้วน' });
    return;
  }

  try {
    const result = await pool.query(
      `INSERT INTO promo_codes (code, title, discount_type, discount_value, min_order_amount, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [code.trim().toUpperCase(), title.trim(), discount_type, discount_value, min_order_amount || 0, expires_at || null]
    );
    res.status(201).json({ success: true, message: 'สร้างโปรโมชั่นสำเร็จ', promo: result.rows[0] });
  } catch (error) {
    if ((error as { code?: string })?.code === '23505') {
      res.status(400).json({ success: false, error: 'โค้ดนี้ถูกใช้งานไปแล้ว กรุณาใช้โค้ดอื่น' });
      return;
    }
    if (error instanceof Error) console.error('Create Promo Error:', error.message);
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการสร้างโปรโมชั่น' });
  }
};

export const updatePromo = async (req: Request, res: Response): Promise<void> => {
  const { id } = req.params;
  const { title, discount_type, discount_value, min_order_amount, expires_at, is_active } = req.body;

  const fields: Record<string, unknown> = { title, discount_type, discount_value, min_order_amount, expires_at, is_active };
  const setClauses: string[] = [];
  const values: unknown[] = [];
  Object.entries(fields).forEach(([key, value]) => {
    if (value !== undefined) {
      values.push(value);
      setClauses.push(`${key} = $${values.length}`);
    }
  });

  if (setClauses.length === 0) {
    res.status(400).json({ success: false, error: 'ไม่มีข้อมูลให้บันทึก' });
    return;
  }
  values.push(id);

  try {
    const result = await pool.query(
      `UPDATE promo_codes SET ${setClauses.join(', ')} WHERE id = $${values.length} RETURNING *`,
      values
    );
    if (result.rows.length === 0) {
      res.status(404).json({ success: false, error: 'ไม่พบโปรโมชั่นนี้' });
      return;
    }
    res.status(200).json({ success: true, promo: result.rows[0] });
  } catch (error) {
    if (error instanceof Error) console.error('Update Promo Error:', error.message);
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการแก้ไขโปรโมชั่น' });
  }
};

export const deletePromo = async (req: Request, res: Response): Promise<void> => {
  const { id } = req.params;
  try {
    const result = await pool.query('DELETE FROM promo_codes WHERE id = $1 RETURNING id', [id]);
    if (result.rows.length === 0) {
      res.status(404).json({ success: false, error: 'ไม่พบโปรโมชั่นนี้' });
      return;
    }
    res.status(200).json({ success: true, message: 'ลบโปรโมชั่นสำเร็จ' });
  } catch (error) {
    if (error instanceof Error) console.error('Delete Promo Error:', error.message);
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการลบโปรโมชั่น' });
  }
};
