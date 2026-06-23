import type { Request, Response } from 'express';
import { pool } from '../server.js';
export const getPopularProducts = async (req: Request, res: Response): Promise<void> => {
  try {
    const result = await pool.query('SELECT * FROM popular_products ORDER BY id ASC');
    res.status(200).json(result.rows);
  } catch (error) {
    if (error instanceof Error) {
      console.error('❌ Get Popular Products Error:', error.message);
    }
    res.status(500).json({ error: 'เกิดข้อผิดพลาดที่ระบบหลังบ้านในการดึงข้อมูลสินค้า' });
  }
};

// ─── 2. เพิ่มสินค้าใหม่ลงตาราง products (Add Product) ───
export const addProduct = async (req: Request, res: Response): Promise<void> => {
  const { name, price, stock, status, added_by } = req.body;

  if (!name || !price || !stock || !added_by) {
    res.status(400).json({ success: false, error: 'กรุณาส่งข้อมูลสินค้ามาให้ครบถ้วน' });
    return;
  }

  try {
    const result = await pool.query(
      'INSERT INTO products (name, price, stock, status, added_by) VALUES ($1, $2, $3, $4, $5) RETURNING id',
      [name, price, stock, status, added_by]
    );
    
    res.status(201).json({ 
      success: true, 
      message: 'เพิ่มสินค้าลงระบบสำเร็จ', 
      id: result.rows[0].id 
    });
  } catch (error) {
    if (error instanceof Error) {
      console.error('❌ Add Product Database Error:', error.message);
    }
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการบันทึกข้อมูลสินค้า' });
  }
};
export const searchProducts = async (req: Request, res: Response): Promise<void> => {
  const { q } = req.query;
  try {
    const searchQuery = `%${q}%`;
    const result = await pool.query(
      "SELECT id, name, price, 0 AS sold, 'https://via.placeholder.com/150' AS image_url FROM products WHERE name ILIKE $1 AND status = 'อนุมัติ' ORDER BY id DESC",
      [searchQuery]
    );
    res.status(200).json(result.rows);
  } catch (error) {
    res.status(500).json({ error: 'เกิดข้อผิดพลาดในการค้นหาสินค้า' });
  }
};