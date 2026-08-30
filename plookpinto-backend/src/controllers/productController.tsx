import type { Request, Response } from 'express';
import { pool } from '../server.js';

export const getPopularProducts = async (req: Request, res: Response): Promise<void> => {
  try {
    const result = await pool.query(
      `SELECT p.id, p.name, p.price, p.image_url, p.sold,
              COALESCE(s.shop_name, 'ร้านค้า PlookPinto') AS shop_name
       FROM products p
       LEFT JOIN users u ON u.username = p.added_by
       LEFT JOIN shops s ON s.user_id = u.id
       WHERE p.status = 'อนุมัติ'
       ORDER BY p.is_promoted DESC, p.sold DESC, p.created_at DESC
       LIMIT 20`
    );
    res.status(200).json(result.rows);
  } catch (error) {
    if (error instanceof Error) {
      console.error('Get Popular Products Error:', error.message);
    }
    res.status(500).json({ error: 'เกิดข้อผิดพลาดที่ระบบหลังบ้านในการดึงข้อมูลสินค้า' });
  }
};

export const getProductDetail = async (req: Request, res: Response): Promise<void> => {
  const { id } = req.params;
  try {
    const result = await pool.query(
      `SELECT p.id, p.name, p.price, p.stock, p.image_url, p.sold,
              COALESCE(s.shop_name, 'ร้านค้า PlookPinto') AS shop_name
       FROM products p
       LEFT JOIN users u ON u.username = p.added_by
       LEFT JOIN shops s ON s.user_id = u.id
       WHERE p.id = $1 AND p.status = 'อนุมัติ'`,
      [id]
    );
    if (result.rows.length === 0) {
      res.status(404).json({ success: false, error: 'ไม่พบสินค้านี้ในระบบ' });
      return;
    }
    res.status(200).json({ success: true, product: result.rows[0] });
  } catch (error) {
    if (error instanceof Error) console.error('Get Product Detail Error:', error.message);
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการดึงข้อมูลสินค้า' });
  }
};

export const getAllProductsAdmin = async (req: Request, res: Response): Promise<void> => {
  try {
    const result = await pool.query(
      `SELECT id, name, price, stock, status, image_url, sold, added_by, is_promoted,
              TO_CHAR(created_at, 'YYYY-MM-DD') AS created_at
       FROM products ORDER BY created_at DESC`
    );
    res.status(200).json(result.rows);
  } catch (error) {
    if (error instanceof Error) console.error('Get All Products Admin Error:', error.message);
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการดึงข้อมูลสินค้า' });
  }
};

export const updateProductStatus = async (req: Request, res: Response): Promise<void> => {
  const { id } = req.params;
  const { status } = req.body;
  if (!['อนุมัติ', 'รออนุมัติ', 'ปฏิเสธ'].includes(status)) {
    res.status(400).json({ success: false, error: 'สถานะไม่ถูกต้อง' });
    return;
  }
  try {
    const result = await pool.query('UPDATE products SET status = $1 WHERE id = $2 RETURNING *', [status, id]);
    if (result.rows.length === 0) {
      res.status(404).json({ success: false, error: 'ไม่พบสินค้านี้ในระบบ' });
      return;
    }
    res.status(200).json({ success: true, product: result.rows[0] });
  } catch (error) {
    if (error instanceof Error) console.error('Update Product Status Error:', error.message);
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการอัปเดตสถานะสินค้า' });
  }
};

export const togglePromoted = async (req: Request, res: Response): Promise<void> => {
  const { id } = req.params;
  try {
    const result = await pool.query(
      'UPDATE products SET is_promoted = NOT is_promoted WHERE id = $1 RETURNING *',
      [id]
    );
    if (result.rows.length === 0) {
      res.status(404).json({ success: false, error: 'ไม่พบสินค้านี้ในระบบ' });
      return;
    }
    res.status(200).json({ success: true, product: result.rows[0] });
  } catch (error) {
    if (error instanceof Error) console.error('Toggle Promoted Error:', error.message);
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการอัปเดตสินค้าโปรโมชั่น' });
  }
};

// ─── 2. เพิ่มสินค้าใหม่ลงตาราง products (Add Product) ───
export const addProduct = async (req: Request, res: Response): Promise<void> => {
  const { name, price, stock, added_by, sale_price } = req.body;
  const imageUrl = req.file ? `http://10.0.2.2:8001/uploads/${req.file.filename}` : null;

  if (!name || !price || !stock || !added_by) {
    res.status(400).json({ success: false, error: 'กรุณาส่งข้อมูลสินค้ามาให้ครบถ้วน' });
    return;
  }

  const salePriceValue = sale_price ? Number(sale_price) : null;

  try {
    const result = await pool.query(
      `INSERT INTO products (name, price, stock, status, added_by, image_url, sale_price)
       VALUES ($1, $2, $3, 'รออนุมัติ', $4, $5, $6) RETURNING *`,
      [name, price, stock, added_by, imageUrl, salePriceValue]
    );

    res.status(201).json({
      success: true,
      message: 'เพิ่มสินค้าลงระบบสำเร็จ รอการอนุมัติจากแอดมิน',
      product: result.rows[0],
    });
  } catch (error) {
    if (error instanceof Error) {
      console.error('❌ Add Product Database Error:', error.message);
    }
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการบันทึกข้อมูลสินค้า' });
  }
};

export const updateProduct = async (req: Request, res: Response): Promise<void> => {
  const { id } = req.params;
  const { name, price, stock, sale_price } = req.body;
  const imageUrl = req.file ? `http://10.0.2.2:8001/uploads/${req.file.filename}` : undefined;

  const setClauses: string[] = [];
  const values: unknown[] = [];

  const fields: Record<string, unknown> = { name, price, stock };
  if (sale_price !== undefined) fields.sale_price = sale_price === '' ? null : Number(sale_price);
  if (imageUrl !== undefined) fields.image_url = imageUrl;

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

  // แก้ไขสินค้าแล้วต้องรอการอนุมัติใหม่อีกครั้ง
  setClauses.push(`status = 'รออนุมัติ'`);
  values.push(id);

  try {
    const result = await pool.query(
      `UPDATE products SET ${setClauses.join(', ')} WHERE id = $${values.length} RETURNING *`,
      values
    );

    if (result.rows.length === 0) {
      res.status(404).json({ success: false, error: 'ไม่พบสินค้านี้ในระบบ' });
      return;
    }

    res.status(200).json({ success: true, message: 'แก้ไขข้อมูลสินค้าสำเร็จ', product: result.rows[0] });
  } catch (error) {
    if (error instanceof Error) {
      console.error('Update Product Database Error:', error.message);
    }
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการแก้ไขข้อมูลสินค้า' });
  }
};

export const deleteProduct = async (req: Request, res: Response): Promise<void> => {
  const { id } = req.params;
  try {
    const result = await pool.query('DELETE FROM products WHERE id = $1 RETURNING id', [id]);
    if (result.rows.length === 0) {
      res.status(404).json({ success: false, error: 'ไม่พบสินค้านี้ในระบบ' });
      return;
    }
    res.status(200).json({ success: true, message: 'ลบสินค้าสำเร็จ' });
  } catch (error) {
    if (error instanceof Error) {
      console.error('Delete Product Database Error:', error.message);
    }
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการลบสินค้า' });
  }
};

export const getMyProducts = async (req: Request, res: Response): Promise<void> => {
  const { username } = req.params;
  try {
    const result = await pool.query(
      `SELECT id, name, price, sale_price, stock, status, image_url, sold,
              TO_CHAR(created_at, 'YYYY-MM-DD') AS created_at
       FROM products WHERE added_by = $1 ORDER BY created_at DESC`,
      [username]
    );
    res.status(200).json(result.rows);
  } catch (error) {
    if (error instanceof Error) {
      console.error('Get My Products Database Error:', error.message);
    }
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการดึงข้อมูลสินค้า' });
  }
};

export const searchProducts = async (req: Request, res: Response): Promise<void> => {
  const { q } = req.query;
  try {
    const searchQuery = `%${q}%`;
    const result = await pool.query(
      `SELECT p.id, p.name, p.price, p.sold, p.image_url,
              COALESCE(s.shop_name, 'ร้านค้า PlookPinto') AS shop_name
       FROM products p
       LEFT JOIN users u ON u.username = p.added_by
       LEFT JOIN shops s ON s.user_id = u.id
       WHERE p.name ILIKE $1 AND p.status = 'อนุมัติ'
       ORDER BY p.id DESC`,
      [searchQuery]
    );
    res.status(200).json(result.rows);
  } catch (error) {
    res.status(500).json({ error: 'เกิดข้อผิดพลาดในการค้นหาสินค้า' });
  }
};
