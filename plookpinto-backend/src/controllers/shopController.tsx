import type { Request, Response } from 'express';
import { pool } from '../server.js';
import { fileUrl } from './settingsController.js';

export const applyForShop = async (req: Request, res: Response): Promise<void> => {
  const { user_id, shop_name, category, description } = req.body;
  const files = req.files as { [field: string]: Express.Multer.File[] } | undefined;

  if (!user_id || !shop_name) {
    res.status(400).json({ success: false, error: 'กรุณากรอกชื่อร้านค้าและระบุผู้สมัครให้ครบถ้วน' });
    return;
  }

  const idCardFile = files?.id_card?.[0];
  const farmerRegFile = files?.farmer_registration?.[0];

  if (!idCardFile) {
    res.status(400).json({ success: false, error: 'กรุณาแนบไฟล์สำเนาบัตรประชาชน' });
    return;
  }

  const idCardUrl = fileUrl(idCardFile.filename);
  const farmerRegUrl = farmerRegFile ? fileUrl(farmerRegFile.filename) : null;

  try {
    const result = await pool.query(
      `INSERT INTO shops (user_id, shop_name, category, description, id_card_url, farmer_registration_url, status)
       VALUES ($1, $2, $3, $4, $5, $6, 'pending')
       ON CONFLICT (user_id)
       DO UPDATE SET shop_name = $2, category = $3, description = $4,
                     id_card_url = $5, farmer_registration_url = $6,
                     status = 'pending', reason = NULL
       RETURNING *`,
      [user_id, shop_name, category || null, description || null, idCardUrl, farmerRegUrl]
    );

    res.status(201).json({ success: true, message: 'ส่งใบสมัครเปิดร้านค้าเรียบร้อยแล้ว รอการตรวจสอบจากแอดมิน', shop: result.rows[0] });
  } catch (error) {
    if (error instanceof Error) {
      console.error('Apply For Shop Database Error:', error.message);
    }
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการส่งใบสมัครเปิดร้านค้า' });
  }
};

export const getMyShop = async (req: Request, res: Response): Promise<void> => {
  const { userId } = req.params;

  try {
    const result = await pool.query('SELECT * FROM shops WHERE user_id = $1', [userId]);
    if (result.rows.length === 0) {
      res.status(200).json({ success: true, shop: null });
      return;
    }
    res.status(200).json({ success: true, shop: result.rows[0] });
  } catch (error) {
    if (error instanceof Error) {
      console.error('Get My Shop Database Error:', error.message);
    }
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการดึงข้อมูลร้านค้า' });
  }
};

export const updateMyShop = async (req: Request, res: Response): Promise<void> => {
  const { userId } = req.params;
  const { shop_name, category, description } = req.body;

  if (!shop_name || !shop_name.trim()) {
    res.status(400).json({ success: false, error: 'กรุณากรอกชื่อร้านค้า' });
    return;
  }

  try {
    const result = await pool.query(
      `UPDATE shops SET shop_name = $1, category = $2, description = $3 WHERE user_id = $4 RETURNING *`,
      [shop_name.trim(), category || null, description || null, userId]
    );

    if (result.rows.length === 0) {
      res.status(404).json({ success: false, error: 'ไม่พบร้านค้าของคุณในระบบ' });
      return;
    }

    res.status(200).json({ success: true, message: 'แก้ไขข้อมูลร้านค้าสำเร็จ', shop: result.rows[0] });
  } catch (error) {
    if (error instanceof Error) {
      console.error('Update My Shop Database Error:', error.message);
    }
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการแก้ไขข้อมูลร้านค้า' });
  }
};

export const getAllShopRequests = async (req: Request, res: Response): Promise<void> => {
  try {
    const result = await pool.query(
      `SELECT s.id, s.shop_name, s.category, s.status, s.reason,
              TO_CHAR(s.created_at, 'YYYY-MM-DD') AS submitted_at,
              COALESCE(NULLIF(TRIM(CONCAT(u.first_name, ' ', u.last_name)), ''), u.username) AS owner_name,
              COALESCE(u.email, '') AS owner_email
       FROM shops s
       JOIN users u ON u.id = s.user_id
       ORDER BY s.created_at DESC`
    );

    const shops = result.rows.map((row) => ({
      id: String(row.id),
      shop_name: row.shop_name,
      owner_name: row.owner_name,
      owner_email: row.owner_email,
      category: row.category || 'ไม่ระบุหมวดหมู่',
      submitted_at: row.submitted_at,
      status: row.status,
      reason: row.reason || undefined,
    }));

    res.status(200).json(shops);
  } catch (error) {
    if (error instanceof Error) {
      console.error('Get All Shop Requests Database Error:', error.message);
    }
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการดึงข้อมูลคำขอร้านค้า' });
  }
};

export const updateShopRequest = async (req: Request, res: Response): Promise<void> => {
  const { id } = req.params;
  const { status, reason } = req.body;

  if (!['pending', 'approved', 'rejected'].includes(status)) {
    res.status(400).json({ success: false, error: 'สถานะไม่ถูกต้อง' });
    return;
  }

  try {
    const result = await pool.query(
      `UPDATE shops SET status = $1, reason = $2 WHERE id = $3 RETURNING *`,
      [status, status === 'rejected' ? reason || null : null, id]
    );

    if (result.rows.length === 0) {
      res.status(404).json({ success: false, error: 'ไม่พบคำขอร้านค้านี้' });
      return;
    }

    res.status(200).json({ success: true, shop: result.rows[0] });
  } catch (error) {
    if (error instanceof Error) {
      console.error('Update Shop Request Database Error:', error.message);
    }
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการอัปเดตคำขอร้านค้า' });
  }
};
