import bcrypt from 'bcryptjs';
import type { Request, Response } from 'express';
import { pool } from '../server.js';

export const register = async (req: Request, res: Response): Promise<void> => {
  const { username, password } = req.body;

  if (!username || !password) {
    res.status(400).json({ success: false, error: 'กรุณากรอกข้อมูลให้ครบถ้วน' });
    return;
  }

  try {
    const userCheck = await pool.query('SELECT id FROM users WHERE username = $1', [username]);
    if (userCheck.rows.length > 0) {
      res.status(400).json({ success: false, error: 'ชื่อบัญชีนี้ถูกใช้งานไปแล้ว' });
      return;
    }
    
    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(password, salt);
    
    const newUser = await pool.query(
      'INSERT INTO users (username, password_hash) VALUES ($1, $2) RETURNING id, username, level',
      [username, passwordHash]
    );

    res.status(201).json({
      success: true,
      message: 'สมัครสมาชิกสำเร็จ!',
      user: newUser.rows[0],
    });
  } catch (error) {
    if (error instanceof Error) {
      console.error('Register Database Error:', error.message);
    }
    res.status(500).json({ success: false, error: 'เซิร์ฟเวอร์หลังบ้านเกิดข้อผิดพลาดในการบันทึกข้อมูล' });
  }
};

// ─── 2. เข้าสู่ระบบ (Login) ───
export const login = async (req: Request, res: Response): Promise<void> => {
  const { username, password } = req.body;

  if (!username || !password) {
    res.status(400).json({ success: false, error: 'กรุณากรอกชื่อบัญชีและรหัสผ่านให้ครบถ้วน' });
    return;
  }

  try {
    const result = await pool.query('SELECT * FROM users WHERE username = $1', [username]);
    if (result.rows.length === 0) {
      res.status(400).json({ success: false, error: 'ไม่พบชื่อบัญชีนี้ในระบบ' });
      return;
    }

    const user = result.rows[0];

    const isMatch = await bcrypt.compare(password, user.password_hash);
    if (!isMatch) {
      res.status(400).json({ success: false, error: 'รหัสผ่านไม่ถูกต้องครับ' });
      return;
    }

    res.status(200).json({
      success: true,
      message: 'เข้าสู่ระบบสำเร็จ ยินดีต้อนรับกลับครับ!',
      user: { id: user.id, username: user.username, level: user.level }
    });
  } catch (error) {
    if (error instanceof Error) {
      console.error('Login Database Error:', error.message);
    }
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดที่ระบบหลังบ้านในการตรวจสอบข้อมูล' });
  }
};

// ─── 3. ลืมรหัสผ่าน (Forgot Password) ───
export const forgotPassword = async (req: Request, res: Response): Promise<void> => {
  const { username } = req.body;

  if (!username) {
    res.status(400).json({ success: false, error: 'กรุณากรอกชื่อบัญชีผู้ใช้ครับ พีค' });
    return;
  }

  try {
    const userCheck = await pool.query('SELECT id FROM users WHERE username = $1', [username]);
    if (userCheck.rows.length === 0) {
      res.status(404).json({ success: false, error: 'ไม่พบชื่อบัญชีผู้ใช้นี้ในระบบคอมครับ' });
      return;
    }

    const temporaryPassword = 'Plook' + Math.floor(10000 + Math.random() * 90000);

    const salt = await bcrypt.genSalt(10);
    const hashedTempPassword = await bcrypt.hash(temporaryPassword, salt);

    await pool.query(
      'UPDATE users SET password_hash = $1 WHERE username = $2',
      [hashedTempPassword, username]
    );

    res.status(200).json({
      success: true,
      message: 'รีเซ็ตรหัสผ่านสำเร็จเรียบร้อยแล้ว',
      temporaryPassword: temporaryPassword,
    });
  } catch (error) {
    if (error instanceof Error) {
      console.error('Forgot Password Database Error:', error.message);
    }
    res.status(500).json({ success: false, error: 'เซิร์ฟเวอร์หลังบ้านเกิดข้อผิดพลาดในการอัปเดตรหัสผ่านใหม่' });
  }
};

export const checkUserLevel = async (req: Request, res: Response): Promise<void> => {
  try {
    const { username } = req.params;
    
    const result = await pool.query(
      `SELECT id, username, level, first_name, last_name, email, phone, address, avatar_url,
              house_number, village, soi, road, sub_district, district, province, postal_code
       FROM users WHERE username = $1`,
      [username]
    );

    if (result.rows.length > 0) {
      res.json({ success: true, user: result.rows[0] });
    } else {
      res.status(404).json({ success: false, message: 'ไม่พบผู้ใช้งาน' });
    }
  } catch (error) {
    if (error instanceof Error) {
      console.error('❌ Check Level Database Error:', error.message);
    }
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการเชื่อมต่อฐานข้อมูล' });
  }
};

// ─── 5. ดึงรายชื่อผู้ใช้ทั้งหมด (Admin: Get All Users) ───
export const getAllUsers = async (req: Request, res: Response): Promise<void> => {
  try {
    const result = await pool.query(
      `SELECT id, username, level, first_name, last_name, email, phone, address, avatar_url,
              TO_CHAR(created_at, 'YYYY-MM-DD') AS created_at
       FROM users
       ORDER BY created_at DESC`
    );

    const users = result.rows.map((row) => ({
      id: String(row.id),
      name: [row.first_name, row.last_name].filter(Boolean).join(' ') || row.username,
      first_name: row.first_name || '',
      last_name: row.last_name || '',
      email: row.email || '',
      phone: row.phone || '',
      address: row.address || '',
      avatar_url: row.avatar_url || '',
      role: row.level === 'admin' ? 'admin' : 'buyer',
      status: 'active',
      created_at: row.created_at,
    }));

    res.status(200).json(users);
  } catch (error) {
    if (error instanceof Error) {
      console.error('Get All Users Database Error:', error.message);
    }
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการดึงข้อมูลผู้ใช้ทั้งหมด' });
  }
};

// ─── 5b. แก้ไขข้อมูลผู้ใช้ (Update User: profile fields and/or address fields) ───
const UPDATABLE_USER_FIELDS = [
  'first_name', 'last_name', 'email', 'phone', 'address',
  'house_number', 'village', 'soi', 'road', 'sub_district', 'district', 'province', 'postal_code',
] as const;

export const updateUser = async (req: Request, res: Response): Promise<void> => {
  const { id } = req.params;

  const setClauses: string[] = [];
  const values: unknown[] = [];

  UPDATABLE_USER_FIELDS.forEach((field) => {
    const value = req.body[field];
    if (value !== undefined) {
      values.push(value === '' ? null : value);
      setClauses.push(`${field} = $${values.length}`);
    }
  });

  if (setClauses.length === 0) {
    res.status(400).json({ success: false, error: 'ไม่มีข้อมูลให้บันทึก' });
    return;
  }

  values.push(id);

  try {
    const result = await pool.query(
      `UPDATE users
       SET ${setClauses.join(', ')}
       WHERE id = $${values.length}
       RETURNING id, username, first_name, last_name, email, phone, address,
                 house_number, village, soi, road, sub_district, district, province, postal_code, avatar_url`,
      values
    );

    if (result.rows.length === 0) {
      res.status(404).json({ success: false, error: 'ไม่พบผู้ใช้งานนี้ในระบบ' });
      return;
    }

    res.status(200).json({ success: true, message: 'อัปเดตข้อมูลผู้ใช้สำเร็จ', user: result.rows[0] });
  } catch (error) {
    if ((error as { code?: string })?.code === '23505') {
      res.status(400).json({ success: false, error: 'อีเมลนี้ถูกใช้งานโดยผู้ใช้อื่นแล้ว' });
      return;
    }
    if (error instanceof Error) {
      console.error('Update User Database Error:', error.message);
    }
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการอัปเดตข้อมูลผู้ใช้' });
  }
};

// ─── 5c. แก้ไขรูปโปรไฟล์ผู้ใช้ (Admin: Update User Avatar) ───
export const updateUserAvatar = async (req: Request, res: Response): Promise<void> => {
  const { id } = req.params;

  if (!req.file) {
    res.status(400).json({ success: false, error: 'กรุณาอัปโหลดไฟล์รูปภาพ' });
    return;
  }

  const avatarUrl = `http://10.0.2.2:8001/uploads/${req.file.filename}`;

  try {
    const result = await pool.query(
      'UPDATE users SET avatar_url = $1 WHERE id = $2 RETURNING id, avatar_url',
      [avatarUrl, id]
    );

    if (result.rows.length === 0) {
      res.status(404).json({ success: false, error: 'ไม่พบผู้ใช้งานนี้ในระบบ' });
      return;
    }

    res.status(200).json({ success: true, avatar_url: result.rows[0].avatar_url });
  } catch (error) {
    if (error instanceof Error) {
      console.error('Update Avatar Database Error:', error.message);
    }
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการอัปเดตรูปโปรไฟล์' });
  }
};

// ─── 5d. ลบผู้ใช้ (Admin: Delete User) ───
export const deleteUser = async (req: Request, res: Response): Promise<void> => {
  const { id } = req.params;

  try {
    const result = await pool.query('DELETE FROM users WHERE id = $1 RETURNING id', [id]);

    if (result.rows.length === 0) {
      res.status(404).json({ success: false, error: 'ไม่พบผู้ใช้งานนี้ในระบบ' });
      return;
    }

    res.status(200).json({ success: true, message: 'ลบผู้ใช้งานสำเร็จ' });
  } catch (error) {
    if (error instanceof Error) {
      console.error('Delete User Database Error:', error.message);
    }
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการลบผู้ใช้งาน' });
  }
};

// ─── 6. ดึงข้อมูลผู้ใช้ปัจจุบัน (Get Current User) ───
export const getCurrentUser = async (req: Request, res: Response): Promise<void> => {
  try {
    const result = await pool.query('SELECT username FROM users LIMIT 1');

    if (result.rows.length > 0) {
      res.status(200).json(result.rows[0]);
    } else {
      res.status(200).json({ username: 'ไม่ระบุ' });
    }
  } catch (error) {
    if (error instanceof Error) {
      console.error('Get Current User Database Error:', error.message);
    }
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดที่ระบบหลังบ้านในการดึงข้อมูลผู้ใช้' });
  }
};