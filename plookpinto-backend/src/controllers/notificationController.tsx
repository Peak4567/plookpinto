import type { Request, Response } from 'express';
import { pool } from '../server.js';

/**
 * ดึงรายการแจ้งเตือนของผู้ใช้คนปัจจุบัน (รวมทั้งที่เจาะจงรายบุคคล และที่บรอดแคสต์ถึงทุกคน)
 */
export const getMyNotifications = async (req: Request, res: Response): Promise<void> => {
  const { userId } = req.params;
  const uid = Number(userId);

  if (!uid || isNaN(uid)) {
    res.status(400).json({ success: false, error: 'รหัสผู้ใช้ไม่ถูกต้อง' });
    return;
  }

  try {
    const result = await pool.query(
      `SELECT 
         n.id,
         n.user_id,
         n.category,
         n.title,
         n.detail,
         n.icon,
         n.icon_color,
         n.link_url,
         n.created_at,
         CASE 
           WHEN n.user_id IS NOT NULL THEN n.is_read
           ELSE EXISTS(
             SELECT 1 FROM user_notification_reads unr 
             WHERE unr.notification_id = n.id AND unr.user_id = $1
           )
         END AS is_read
       FROM notifications n
       WHERE n.user_id = $1 OR n.user_id IS NULL
       ORDER BY n.created_at DESC`,
      [uid]
    );

    res.status(200).json({
      success: true,
      notifications: result.rows.map((row) => ({
        id: String(row.id),
        user_id: row.user_id,
        category: row.category,
        title: row.title,
        detail: row.detail,
        icon: row.icon || 'bell',
        iconColor: row.icon_color || '#5b8c4d',
        link_url: row.link_url,
        unread: !row.is_read,
        created_at: row.created_at,
      })),
    });
  } catch (error: any) {
    console.error('Get My Notifications Error:', error.message);
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการดึงข้อมูลการแจ้งเตือน' });
  }
};

/**
 * นับจำนวนการแจ้งเตือนที่ยังไม่ได้อ่าน
 */
export const getUnreadCount = async (req: Request, res: Response): Promise<void> => {
  const { userId } = req.params;
  const uid = Number(userId);

  if (!uid || isNaN(uid)) {
    res.status(400).json({ success: false, error: 'รหัสผู้ใช้ไม่ถูกต้อง' });
    return;
  }

  try {
    const result = await pool.query(
      `SELECT COUNT(*)::int AS unread_count
       FROM notifications n
       WHERE (n.user_id = $1 OR n.user_id IS NULL)
         AND (
           (n.user_id IS NOT NULL AND n.is_read = false)
           OR
           (n.user_id IS NULL AND NOT EXISTS(
             SELECT 1 FROM user_notification_reads unr WHERE unr.notification_id = n.id AND unr.user_id = $1
           ))
         )`,
      [uid]
    );

    res.status(200).json({
      success: true,
      unreadCount: result.rows[0]?.unread_count || 0,
    });
  } catch (error: any) {
    console.error('Get Unread Count Error:', error.message);
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาด' });
  }
};

/**
 * ทำเครื่องหมายการแจ้งเตือนว่าอ่านแล้ว
 */
export const markNotificationAsRead = async (req: Request, res: Response): Promise<void> => {
  const { id } = req.params;
  const { userId } = req.body;
  const notifId = Number(id);
  const uid = Number(userId);

  if (!notifId || isNaN(notifId)) {
    res.status(400).json({ success: false, error: 'รหัสการแจ้งเตือนไม่ถูกต้อง' });
    return;
  }

  try {
    // อัปเดตตาราง notifications หากเป็นการแจ้งเตือนรายบุคคล
    if (uid && !isNaN(uid)) {
      await pool.query(
        `UPDATE notifications SET is_read = true WHERE id = $1 AND user_id = $2`,
        [notifId, uid]
      );
      // บันทึกใน user_notification_reads เผื่อกรณีที่เป็นการแจ้งเตือนทุกคน (user_id IS NULL)
      await pool.query(
        `INSERT INTO user_notification_reads (user_id, notification_id)
         VALUES ($1, $2)
         ON CONFLICT (user_id, notification_id) DO NOTHING`,
        [uid, notifId]
      );
    } else {
      await pool.query(`UPDATE notifications SET is_read = true WHERE id = $1`, [notifId]);
    }

    res.status(200).json({ success: true, message: 'อ่านการแจ้งเตือนแล้ว' });
  } catch (error: any) {
    console.error('Mark As Read Error:', error.message);
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาด' });
  }
};

/**
 * ทำเครื่องหมายอ่านทั้งหมด
 */
export const markAllAsRead = async (req: Request, res: Response): Promise<void> => {
  const { userId } = req.body;
  const uid = Number(userId);

  if (!uid || isNaN(uid)) {
    res.status(400).json({ success: false, error: 'รหัสผู้ใช้ไม่ถูกต้อง' });
    return;
  }

  try {
    // 1. อ่านการแจ้งเตือนส่วนบุคคลของ user นี้
    await pool.query(`UPDATE notifications SET is_read = true WHERE user_id = $1`, [uid]);

    // 2. บันทึกว่าอ่านการแจ้งเตือนสาธารณะ (user_id IS NULL) ครบทุกอัน
    await pool.query(
      `INSERT INTO user_notification_reads (user_id, notification_id)
       SELECT $1, id FROM notifications WHERE user_id IS NULL
       ON CONFLICT (user_id, notification_id) DO NOTHING`,
      [uid]
    );

    res.status(200).json({ success: true, message: 'อ่านการแจ้งเตือนทั้งหมดแล้ว' });
  } catch (error: any) {
    console.error('Mark All As Read Error:', error.message);
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาด' });
  }
};

/**
 * แอดมิน: ดึงรายการการแจ้งเตือนทั้งหมดในระบบ
 */
export const getAllNotificationsAdmin = async (req: Request, res: Response): Promise<void> => {
  try {
    const result = await pool.query(
      `SELECT 
         n.id,
         n.user_id,
         n.category,
         n.title,
         n.detail,
         n.icon,
         n.icon_color,
         n.is_read,
         n.link_url,
         n.created_at,
         n.updated_at,
         u.username,
         u.first_name,
         u.last_name,
         u.email
       FROM notifications n
       LEFT JOIN users u ON u.id = n.user_id
       ORDER BY n.created_at DESC`
    );

    const notifications = result.rows.map((row) => {
      const recipientName = row.user_id
        ? [row.first_name, row.last_name].filter(Boolean).join(' ').trim() || row.username || `User #${row.user_id}`
        : 'ทุกคน (Broadcast)';

      return {
        id: String(row.id),
        user_id: row.user_id,
        is_broadcast: row.user_id === null,
        recipient_name: recipientName,
        recipient_username: row.username || null,
        recipient_email: row.email || null,
        category: row.category,
        title: row.title,
        detail: row.detail,
        icon: row.icon || 'bell',
        iconColor: row.icon_color || '#5b8c4d',
        link_url: row.link_url,
        is_read: row.is_read,
        created_at: row.created_at,
        updated_at: row.updated_at,
      };
    });

    res.status(200).json({ success: true, notifications });
  } catch (error: any) {
    console.error('Get All Notifications Admin Error:', error.message);
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการดึงข้อมูลการแจ้งเตือน' });
  }
};

/**
 * แอดมิน: สร้างการแจ้งเตือนใหม่ (เลือกเจาะจงรายบุคคล หรือ ส่งให้ทุกคน)
 */
export const createNotification = async (req: Request, res: Response): Promise<void> => {
  const { user_id, category, title, detail, icon, icon_color, link_url } = req.body;

  if (!title || !title.trim()) {
    res.status(400).json({ success: false, error: 'กรุณากรอกหัวข้อการแจ้งเตือน' });
    return;
  }
  if (!detail || !detail.trim()) {
    res.status(400).json({ success: false, error: 'กรุณากรอกรายละเอียดการแจ้งเตือน' });
    return;
  }

  // กำหนด target user_id (ถ้าส่ง 'all' หรือ null หรือว่าง แปลว่า broadcast)
  let targetUserId: number | null = null;
  if (user_id && user_id !== 'all' && user_id !== '') {
    targetUserId = Number(user_id);
    if (isNaN(targetUserId)) {
      res.status(400).json({ success: false, error: 'รหัสผู้ใช้ที่ระบุไม่ถูกต้อง' });
      return;
    }
  }

  try {
    const result = await pool.query(
      `INSERT INTO notifications (user_id, category, title, detail, icon, icon_color, link_url)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [
        targetUserId,
        category?.trim() || (targetUserId ? 'แจ้งเตือนรายบุคคล' : 'อัปเดตระบบ'),
        title.trim(),
        detail.trim(),
        icon?.trim() || 'bell',
        icon_color?.trim() || '#5b8c4d',
        link_url?.trim() || null,
      ]
    );

    res.status(201).json({
      success: true,
      message: targetUserId ? 'ส่งการแจ้งเตือนรายบุคคลเรียบร้อยแล้ว' : 'ส่งการแจ้งเตือนถึงทุกคนเรียบร้อยแล้ว',
      notification: result.rows[0],
    });
  } catch (error: any) {
    console.error('Create Notification Error:', error.message);
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการสร้างการแจ้งเตือน' });
  }
};

/**
 * แอดมิน: แก้ไขการแจ้งเตือน (สามารถแก้หัวข้อ ข้อความ หมวดหมู่ ผู้รับ ไอคอน สี ได้)
 */
export const updateNotification = async (req: Request, res: Response): Promise<void> => {
  const { id } = req.params;
  const { user_id, category, title, detail, icon, icon_color, link_url } = req.body;

  const notifId = Number(id);
  if (!notifId || isNaN(notifId)) {
    res.status(400).json({ success: false, error: 'รหัสการแจ้งเตือนไม่ถูกต้อง' });
    return;
  }

  if (!title || !title.trim()) {
    res.status(400).json({ success: false, error: 'กรุณากรอกหัวข้อการแจ้งเตือน' });
    return;
  }
  if (!detail || !detail.trim()) {
    res.status(400).json({ success: false, error: 'กรุณากรอกรายละเอียดการแจ้งเตือน' });
    return;
  }

  let targetUserId: number | null = null;
  if (user_id && user_id !== 'all' && user_id !== '') {
    targetUserId = Number(user_id);
    if (isNaN(targetUserId)) {
      res.status(400).json({ success: false, error: 'รหัสผู้ใช้ที่ระบุไม่ถูกต้อง' });
      return;
    }
  }

  try {
    const result = await pool.query(
      `UPDATE notifications 
       SET user_id = $1,
           category = $2,
           title = $3,
           detail = $4,
           icon = $5,
           icon_color = $6,
           link_url = $7,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $8
       RETURNING *`,
      [
        targetUserId,
        category?.trim() || (targetUserId ? 'แจ้งเตือนรายบุคคล' : 'อัปเดตระบบ'),
        title.trim(),
        detail.trim(),
        icon?.trim() || 'bell',
        icon_color?.trim() || '#5b8c4d',
        link_url?.trim() || null,
        notifId,
      ]
    );

    if (result.rows.length === 0) {
      res.status(404).json({ success: false, error: 'ไม่พบรายการแจ้งเตือนที่ต้องการแก้ไข' });
      return;
    }

    res.status(200).json({
      success: true,
      message: 'แก้ไขข้อมูลการแจ้งเตือนสำเร็จแล้ว',
      notification: result.rows[0],
    });
  } catch (error: any) {
    console.error('Update Notification Error:', error.message);
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการแก้ไขการแจ้งเตือน' });
  }
};

/**
 * แอดมิน: ลบการแจ้งเตือน
 */
export const deleteNotification = async (req: Request, res: Response): Promise<void> => {
  const { id } = req.params;
  const notifId = Number(id);

  if (!notifId || isNaN(notifId)) {
    res.status(400).json({ success: false, error: 'รหัสการแจ้งเตือนไม่ถูกต้อง' });
    return;
  }

  try {
    const result = await pool.query(`DELETE FROM notifications WHERE id = $1 RETURNING id`, [notifId]);

    if (result.rows.length === 0) {
      res.status(404).json({ success: false, error: 'ไม่พบรายการแจ้งเตือนที่ต้องการลบ' });
      return;
    }

    res.status(200).json({ success: true, message: 'ลบการแจ้งเตือนเรียบร้อยแล้ว' });
  } catch (error: any) {
    console.error('Delete Notification Error:', error.message);
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการลบการแจ้งเตือน' });
  }
};
