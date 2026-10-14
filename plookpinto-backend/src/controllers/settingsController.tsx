import crypto from 'crypto';
import type { Request, Response } from 'express';
import multer from 'multer';
import path from 'path';
import { pool } from '../server.js';

// Public backend URL (default for Android emulator) - configure PUBLIC_BASE_URL in .env for physical devices
// Evaluate at call time because ESM imports execute before dotenv.config() in server.tsx
export const fileUrl = (filename: string) => {
  const base = (process.env.PUBLIC_BASE_URL || 'http://10.0.2.2:8001').replace(/\/$/, '');
  return `${base}/uploads/${filename}`;
};

const storage = multer.diskStorage({
  destination: 'uploads/',
  filename: (req, file, cb) => {
    // Add random suffix to prevent filename collision when multiple files are uploaded within the same millisecond
    const suffix = crypto.randomBytes(6).toString('hex');
    cb(null, `${Date.now()}-${suffix}${path.extname(file.originalname).toLowerCase()}`);
  }
});

export const upload = multer({ storage, limits: { fileSize: 10 * 1024 * 1024 } });

export const getSystemSettings = async (req: Request, res: Response): Promise<void> => {
  try {
    const result = await pool.query('SELECT * FROM system_settings WHERE id = 1');
    if (result.rows.length > 0) {
      res.status(200).json(result.rows[0]);
    } else {
      res.status(404).json({ success: false, error: 'ไม่พบข้อมูลการตั้งค่าระบบ' });
    }
  } catch (error) {
    if (error instanceof Error) {
      console.error('Get Settings Error:', error.message);
    }
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการดึงข้อมูลระบบ' });
  }
};

export const updateSystemSettings = async (req: Request, res: Response): Promise<void> => {
  const {
    is_maintenance_mode,
    allow_new_registrations,
    system_version,
    api_timeout,
    require_shop_verification,
    auto_approve_products,
    allow_customer_reviews,
    enable_cod,
    market_commission_rate,
    min_withdraw_amount,
    app_logo_url
  } = req.body;

  try {
    const result = await pool.query(
      `UPDATE system_settings 
       SET is_maintenance_mode = $1, allow_new_registrations = $2, system_version = $3, 
           api_timeout = $4, require_shop_verification = $5, auto_approve_products = $6, 
           allow_customer_reviews = $7, enable_cod = $8, market_commission_rate = $9, 
           min_withdraw_amount = $10, app_logo_url = $11, updated_at = CURRENT_TIMESTAMP
       WHERE id = 1 RETURNING *`,
      [
        is_maintenance_mode,
        allow_new_registrations,
        system_version,
        api_timeout,
        require_shop_verification,
        auto_approve_products,
        allow_customer_reviews,
        enable_cod,
        market_commission_rate,
        min_withdraw_amount,
        app_logo_url
      ]
    );

    res.status(200).json({
      success: true,
      message: 'อัปเดตตั้งค่าระบบสำเร็จ',
      settings: result.rows[0]
    });
  } catch (error) {
    if (error instanceof Error) {
      console.error('Update Settings Error:', error.message);
    }
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการบันทึกข้อมูลระบบ' });
  }
};

export const getHomeBanners = async (req: Request, res: Response): Promise<void> => {
  try {
    const { activeOnly } = req.query;
    const query = activeOnly === 'true'
      ? 'SELECT * FROM home_banners WHERE is_active = true ORDER BY id ASC'
      : 'SELECT * FROM home_banners ORDER BY id ASC';
    const result = await pool.query(query);
    res.status(200).json(result.rows);
  } catch (error) {
    if (error instanceof Error) {
      console.error('Get Banners Error:', error.message);
    }
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการดึงข้อมูลแบนเนอร์' });
  }
};

export const toggleBannerActive = async (req: Request, res: Response): Promise<void> => {
  const { id } = req.params;
  try {
    const result = await pool.query(
      'UPDATE home_banners SET is_active = NOT is_active WHERE id = $1 RETURNING *',
      [id]
    );
    if (result.rows.length === 0) {
      res.status(404).json({ success: false, error: 'ไม่พบแบนเนอร์นี้' });
      return;
    }
    res.status(200).json({ success: true, banner: result.rows[0] });
  } catch (error) {
    if (error instanceof Error) {
      console.error('Toggle Banner Error:', error.message);
    }
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการอัปเดตแบนเนอร์' });
  }
};

export const addHomeBanner = async (req: Request, res: Response): Promise<void> => {
  if (!req.file) {
    res.status(400).json({ success: false, error: 'กรุณาอัปโหลดไฟล์รูปภาพแบนเนอร์' });
    return;
  }

  const imageUrl = fileUrl(req.file.filename);

  try {
    const result = await pool.query(
      'INSERT INTO home_banners (image_url) VALUES ($1) RETURNING *',
      [imageUrl]
    );
    res.status(201).json(result.rows[0]);
  } catch (error) {
    if (error instanceof Error) {
      console.error('Add Banner Error:', error.message);
    }
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการเพิ่มแบนเนอร์' });
  }
};

export const deleteHomeBanner = async (req: Request, res: Response): Promise<void> => {
  const { id } = req.params;

  try {
    const result = await pool.query('DELETE FROM home_banners WHERE id = $1 RETURNING *', [id]);
    if (result.rows.length > 0) {
      res.status(200).json({ success: true, message: 'ลบแบนเนอร์สำเร็จ' });
    } else {
      res.status(404).json({ success: false, error: 'ไม่พบแบนเนอร์ที่ต้องการลบ' });
    }
  } catch (error) {
    if (error instanceof Error) {
      console.error('Delete Banner Error:', error.message);
    }
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการลบแบนเนอร์' });
  }
};