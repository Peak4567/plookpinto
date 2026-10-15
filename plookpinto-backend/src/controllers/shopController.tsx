import type { Request, Response } from 'express';
import { pool } from '../server.js';
import { fileUrl } from './settingsController.js';

export const applyForShop = async (req: Request, res: Response): Promise<void> => {
  const { user_id, shop_name, category, description, address, age, member_count } = req.body;
  const files = req.files as { [field: string]: Express.Multer.File[] } | undefined;

  if (!user_id || !shop_name) {
    res.status(400).json({ success: false, error: 'กรุณากรอกชื่อร้านค้าและระบุผู้สมัครให้ครบถ้วน' });
    return;
  }

  const idCardFile = files?.id_card?.[0];
  const farmerRegFile = files?.farmer_registration?.[0];
  const selfieFile = files?.selfie?.[0];

  if (!idCardFile) {
    res.status(400).json({ success: false, error: 'กรุณาแนบไฟล์สำเนาบัตรประชาชน' });
    return;
  }
  if (!selfieFile) {
    res.status(400).json({ success: false, error: 'กรุณาแนบภาพถ่ายหน้าตัวเองเพื่อยืนยันตัวตน' });
    return;
  }

<<<<<<< HEAD
  const idCardUrl = fileUrl(idCardFile.filename);
  const farmerRegUrl = farmerRegFile ? fileUrl(farmerRegFile.filename) : null;
=======
  const idCardUrl = `http://10.0.2.2:8001/uploads/${idCardFile.filename}`;
  const farmerRegUrl = farmerRegFile ? `http://10.0.2.2:8001/uploads/${farmerRegFile.filename}` : null;
  const selfieUrl = `http://10.0.2.2:8001/uploads/${selfieFile.filename}`;
  const ageValue = age ? Number(age) : null;
  const memberCountValue = member_count ? Number(member_count) : null;
>>>>>>> 7fe44027ab5e241096e2af30143405539168b699

  try {
    const result = await pool.query(
      `INSERT INTO shops (user_id, shop_name, category, description, id_card_url, farmer_registration_url, selfie_url, address, age, member_count, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'pending')
       ON CONFLICT (user_id)
       DO UPDATE SET shop_name = $2, category = $3, description = $4,
                     id_card_url = $5, farmer_registration_url = $6,
                     selfie_url = $7, address = $8, age = $9, member_count = $10,
                     status = 'pending', reason = NULL
       RETURNING *`,
      [user_id, shop_name, category || null, description || null, idCardUrl, farmerRegUrl, selfieUrl, address || null, ageValue, memberCountValue]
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
  const { shop_name, category, description, address, age, member_count } = req.body;

  if (!shop_name || !shop_name.trim()) {
    res.status(400).json({ success: false, error: 'กรุณากรอกชื่อร้านค้า' });
    return;
  }

  try {
    const result = await pool.query(
      `UPDATE shops SET shop_name = $1, category = $2, description = $3, address = $4, age = $5, member_count = $6 WHERE user_id = $7 RETURNING *`,
      [shop_name.trim(), category || null, description || null, address || null, age ? Number(age) : null, member_count ? Number(member_count) : null, userId]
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

// ─── สมาชิกในร้าน ───
export const getShopMembers = async (req: Request, res: Response): Promise<void> => {
  const { shopId } = req.params;
  try {
    const result = await pool.query(
      `SELECT id, name, role, phone, TO_CHAR(created_at, 'DD Mon YYYY') AS created_at
       FROM shop_members WHERE shop_id = $1 ORDER BY created_at DESC`,
      [shopId]
    );
    res.status(200).json(result.rows);
  } catch (error) {
    if (error instanceof Error) console.error('Get Shop Members Error:', error.message);
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการดึงข้อมูลสมาชิกร้าน' });
  }
};

export const addShopMember = async (req: Request, res: Response): Promise<void> => {
  const { shopId } = req.params;
  const { name, role, phone } = req.body;
  if (!name || !String(name).trim()) {
    res.status(400).json({ success: false, error: 'กรุณากรอกชื่อสมาชิก' });
    return;
  }
  try {
    const result = await pool.query(
      `INSERT INTO shop_members (shop_id, name, role, phone) VALUES ($1, $2, $3, $4) RETURNING *`,
      [shopId, String(name).trim(), role || null, phone || null]
    );
    res.status(201).json({ success: true, member: result.rows[0] });
  } catch (error) {
    if (error instanceof Error) console.error('Add Shop Member Error:', error.message);
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการเพิ่มสมาชิกร้าน' });
  }
};

export const deleteShopMember = async (req: Request, res: Response): Promise<void> => {
  const { shopId, memberId } = req.params;
  try {
    const result = await pool.query(
      'DELETE FROM shop_members WHERE id = $1 AND shop_id = $2 RETURNING id',
      [memberId, shopId]
    );
    if (result.rows.length === 0) {
      res.status(404).json({ success: false, error: 'ไม่พบสมาชิกนี้ในร้าน' });
      return;
    }
    res.status(200).json({ success: true, message: 'ลบสมาชิกออกจากร้านสำเร็จ' });
  } catch (error) {
    if (error instanceof Error) console.error('Delete Shop Member Error:', error.message);
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการลบสมาชิกร้าน' });
  }
};

// ─── ผู้ติดตามร้าน ───
export const getShopFollowers = async (req: Request, res: Response): Promise<void> => {
  const { shopId } = req.params;
  try {
    const result = await pool.query(
      `SELECT f.id, f.user_id, TO_CHAR(f.created_at, 'DD Mon YYYY') AS followed_at,
              COALESCE(NULLIF(TRIM(CONCAT(u.first_name, ' ', u.last_name)), ''), u.username) AS name,
              u.avatar_url
       FROM shop_followers f
       JOIN users u ON u.id = f.user_id
       WHERE f.shop_id = $1
       ORDER BY f.created_at DESC`,
      [shopId]
    );
    res.status(200).json(result.rows);
  } catch (error) {
    if (error instanceof Error) console.error('Get Shop Followers Error:', error.message);
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการดึงข้อมูลผู้ติดตาม' });
  }
};

export const followShop = async (req: Request, res: Response): Promise<void> => {
  const { shopId } = req.params;
  const { user_id } = req.body;
  if (!user_id) {
    res.status(400).json({ success: false, error: 'ไม่พบข้อมูลผู้ใช้งาน' });
    return;
  }
  try {
    await pool.query(
      `INSERT INTO shop_followers (shop_id, user_id) VALUES ($1, $2) ON CONFLICT (shop_id, user_id) DO NOTHING`,
      [shopId, user_id]
    );
    res.status(201).json({ success: true, message: 'ติดตามร้านค้าแล้ว' });
  } catch (error) {
    if (error instanceof Error) console.error('Follow Shop Error:', error.message);
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการติดตามร้านค้า' });
  }
};

export const removeFollower = async (req: Request, res: Response): Promise<void> => {
  const { shopId, userId } = req.params;
  try {
    const result = await pool.query(
      'DELETE FROM shop_followers WHERE shop_id = $1 AND user_id = $2 RETURNING id',
      [shopId, userId]
    );
    if (result.rows.length === 0) {
      res.status(404).json({ success: false, error: 'ไม่พบผู้ติดตามนี้' });
      return;
    }
    res.status(200).json({ success: true, message: 'นำผู้ติดตามออกสำเร็จ' });
  } catch (error) {
    if (error instanceof Error) console.error('Remove Follower Error:', error.message);
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการนำผู้ติดตามออก' });
  }
};

// ─── คลิปวิดีโอของร้าน ───
export const getShopVideos = async (req: Request, res: Response): Promise<void> => {
  const { shopId } = req.params;
  try {
    const result = await pool.query(
      `SELECT id, video_url, caption, TO_CHAR(created_at, 'DD Mon YYYY HH24:MI') AS created_at
       FROM shop_videos WHERE shop_id = $1 ORDER BY created_at DESC`,
      [shopId]
    );
    res.status(200).json(result.rows);
  } catch (error) {
    if (error instanceof Error) console.error('Get Shop Videos Error:', error.message);
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการดึงข้อมูลวิดีโอ' });
  }
};

export const addShopVideo = async (req: Request, res: Response): Promise<void> => {
  const { shopId } = req.params;
  const { caption } = req.body;
  if (!req.file) {
    res.status(400).json({ success: false, error: 'กรุณาแนบไฟล์วิดีโอ' });
    return;
  }
  const videoUrl = `http://10.0.2.2:8001/uploads/${req.file.filename}`;
  try {
    const result = await pool.query(
      `INSERT INTO shop_videos (shop_id, video_url, caption) VALUES ($1, $2, $3) RETURNING *`,
      [shopId, videoUrl, caption || null]
    );
    res.status(201).json({ success: true, message: 'อัปโหลดวิดีโอสำเร็จ', video: result.rows[0] });
  } catch (error) {
    if (error instanceof Error) console.error('Add Shop Video Error:', error.message);
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการอัปโหลดวิดีโอ' });
  }
};

export const deleteShopVideo = async (req: Request, res: Response): Promise<void> => {
  const { shopId, videoId } = req.params;
  try {
    const result = await pool.query(
      'DELETE FROM shop_videos WHERE id = $1 AND shop_id = $2 RETURNING id',
      [videoId, shopId]
    );
    if (result.rows.length === 0) {
      res.status(404).json({ success: false, error: 'ไม่พบวิดีโอนี้' });
      return;
    }
    res.status(200).json({ success: true, message: 'ลบวิดีโอสำเร็จ' });
  } catch (error) {
    if (error instanceof Error) console.error('Delete Shop Video Error:', error.message);
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการลบวิดีโอ' });
  }
};
