import type { Request, Response } from 'express';
import { pool } from '../server.js';
import { processAIMessage } from './aiAssistant.js';

interface ConversationRow {
  id: number;
  user_id: number;
  status: string;
  needs_admin: boolean;
  escalation_reason?: string | null;
}

const getOrCreateConversation = async (userId: string | number): Promise<ConversationRow> => {
  const existing = await pool.query(
    'SELECT id, user_id, status, needs_admin, escalation_reason FROM conversations WHERE user_id = $1',
    [userId]
  );
  if (existing.rows.length > 0) return existing.rows[0];

  const created = await pool.query(
    `INSERT INTO conversations (user_id, status, needs_admin)
     VALUES ($1, 'ai', false)
     RETURNING id, user_id, status, needs_admin, escalation_reason`,
    [userId]
  );
  return created.rows[0];
};

/**
 * ผู้ใช้: ดึงข้อความแชททั้งหมดของตนเอง
 */
export const getMessages = async (req: Request, res: Response): Promise<void> => {
  const { userId } = req.params;
  try {
    const conv = await getOrCreateConversation(String(userId));

    const result = await pool.query(
      `SELECT id, sender_type, message, is_read, created_at
       FROM messages
       WHERE conversation_id = $1
       ORDER BY created_at ASC`,
      [conv.id]
    );

    // ทำเครื่องหมายว่าผู้ใช้อ่านข้อความจาก admin และ ai แล้ว
    await pool.query(
      `UPDATE messages SET is_read = true
       WHERE conversation_id = $1 AND sender_type IN ('admin', 'ai') AND is_read = false`,
      [conv.id]
    );

    // ทำเครื่องหมายว่าผู้ใช้อ่านการแจ้งเตือนแชทแล้ว
    await pool.query(
      `UPDATE notifications SET is_read = true
       WHERE user_id = $1 AND link_url = '/chat' AND is_read = false`,
      [userId]
    );

    res.status(200).json({
      success: true,
      conversation_id: conv.id,
      status: conv.status || 'ai',
      needs_admin: Boolean(conv.needs_admin),
      escalation_reason: conv.escalation_reason,
      messages: result.rows,
    });
  } catch (error: any) {
    console.error('Get Messages Error:', error.message);
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการดึงข้อความ' });
  }
};

/**
 * ผู้ใช้: ส่งข้อความแชท (AI ประมวลผลและตอบอัตโนมัติทันที หากตอบไม่ได้จะส่งต่อให้แอดมิน)
 */
export const sendMessage = async (req: Request, res: Response): Promise<void> => {
  const { userId } = req.params;
  const { message } = req.body;

  if (!message || !message.trim()) {
    res.status(400).json({ success: false, error: 'กรุณากรอกข้อความ' });
    return;
  }

  const cleanText = message.trim();

  try {
    const conv = await getOrCreateConversation(String(userId));

    // 1. บันทึกข้อความของผู้ใช้
    const userMsgResult = await pool.query(
      `INSERT INTO messages (conversation_id, sender_type, message, is_read)
       VALUES ($1, 'user', $2, false)
       RETURNING id, sender_type, message, created_at`,
      [conv.id, cleanText]
    );
    const userMsg = userMsgResult.rows[0];

    // ตรวจสอบว่าแอดมินกำลังคุยสดอยู่หรือไม่ (admin_active)
    if (conv.status === 'admin_active' && !cleanText.toLowerCase().includes('คุยกับ ai')) {
      // แอดมินกำลังคุยสดอยู่ ให้บันทึกข้อความและแจ้งเตือนแอดมินโดยไม่ให้ AI แทรก
      await pool.query(
        `UPDATE conversations 
         SET needs_admin = true, updated_at = CURRENT_TIMESTAMP 
         WHERE id = $1`,
        [conv.id]
      );

      try {
        const userRes = await pool.query(
          `SELECT username, first_name, last_name FROM users WHERE id = $1`,
          [userId]
        );
        const senderName = userRes.rows[0]
          ? [userRes.rows[0].first_name, userRes.rows[0].last_name].filter(Boolean).join(' ') || userRes.rows[0].username
          : `ผู้ใช้งาน #${userId}`;

        const adminUsers = await pool.query(
          `SELECT id FROM users WHERE level = 'admin'`
        );
        for (const adm of adminUsers.rows) {
          await pool.query(
            `INSERT INTO notifications (user_id, category, title, detail, icon, icon_color, link_url, is_read)
             VALUES ($1, 'แชทสนับสนุนลูกค้า', $2, $3, 'comments', '#ef4444', $4, false)`,
            [
              adm.id,
              `ข้อความใหม่จาก ${senderName} 💬`,
              cleanText.length > 70 ? cleanText.slice(0, 67) + '...' : cleanText,
              `/admin/chats/${conv.id}`,
            ]
          );
        }
      } catch (err: any) {
        console.warn('Failed to insert admin message notification:', err.message);
      }

      res.status(201).json({
        success: true,
        user_message: userMsg,
        ai_message: null,
        conversation_status: 'admin_active',
        needs_admin: true,
      });
      return;
    }

    // 2. เรียกใช้งาน PlookPinto AI Assistant
    const aiResult = processAIMessage(cleanText);

    let newStatus = 'ai';
    let needsAdmin = false;
    let escalationReason: string | null = null;

    if (aiResult.shouldEscalate) {
      newStatus = 'waiting_admin';
      needsAdmin = true;
      escalationReason = aiResult.escalationReason || 'ผู้ใช้ขอติดต่อแอดมิน';

      // สร้างการแจ้งเตือนในระบบให้แอดมินทุกคนรับทราบ
      try {
        const adminUsers = await pool.query(
          `SELECT id FROM users WHERE level = 'admin'`
        );
        for (const adm of adminUsers.rows) {
          await pool.query(
            `INSERT INTO notifications (user_id, category, title, detail, icon, icon_color, link_url, is_read)
             VALUES ($1, 'แชทสนับสนุนลูกค้า', 'ลูกค้ารอแอดมินตอบแชท ⚠️', $2, 'comments', '#ef4444', $3, false)`,
            [
              adm.id,
              `ผู้ใช้งาน #${userId} รอเจ้าหน้าที่ตอบแชท: ${escalationReason}`,
              `/admin/chats/${conv.id}`,
            ]
          );
        }
      } catch (err: any) {
        console.warn('Failed to insert admin chat notification:', err.message);
      }
    }

    // บันทึกคำตอบของ AI ลงฐานข้อมูล (ตั้งค่า is_read เป็น false เพื่อให้ขึ้นแจ้งเตือนและ Badge สีแดงที่ icon แชท)
    const aiMsgResult = await pool.query(
      `INSERT INTO messages (conversation_id, sender_type, message, is_read)
       VALUES ($1, 'ai', $2, false)
       RETURNING id, sender_type, message, created_at`,
      [conv.id, aiResult.message]
    );
    const aiMsg = aiMsgResult.rows[0];

    // สร้างการแจ้งเตือนในระบบให้ผู้ใช้รับทราบว่ามีแชทตอบกลับ (แสดงในช่องแจ้งเตือน)
    try {
      await pool.query(
        `INSERT INTO notifications (user_id, category, title, detail, icon, icon_color, link_url, is_read)
         VALUES ($1, 'แชทสนับสนุนลูกค้า', 'น้องปลูกปิ่นโต AI ตอบกลับแชทแล้ว 🤖', $2, 'comments', '#5b8c4d', '/chat', false)`,
        [
          userId,
          aiResult.message.length > 70 ? aiResult.message.slice(0, 67) + '...' : aiResult.message,
        ]
      );
    } catch (notifErr: any) {
      console.warn('Failed to insert user chat notification for AI reply:', notifErr.message);
    }

    // อัปเดตสถานะห้องสนทนา
    await pool.query(
      `UPDATE conversations
       SET status = $1,
           needs_admin = $2,
           escalation_reason = $3,
           escalated_at = CASE WHEN $2 = true THEN CURRENT_TIMESTAMP ELSE escalated_at END,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $4`,
      [newStatus, needsAdmin, escalationReason, conv.id]
    );

    res.status(201).json({
      success: true,
      user_message: userMsg,
      ai_message: aiMsg,
      conversation_status: newStatus,
      needs_admin: needsAdmin,
      suggested_actions: aiResult.suggestedActions || [],
    });
  } catch (error: any) {
    console.error('Send Message Error:', error.message);
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการส่งข้อความ' });
  }
};

/**
 * ผู้ใช้: กดปุ่มขอคุยกับแอดมินโดยตรง (Escalate to Admin)
 */
export const escalateChat = async (req: Request, res: Response): Promise<void> => {
  const { userId } = req.params;
  const { reason } = req.body;

  try {
    const conv = await getOrCreateConversation(String(userId));
    const escReason = reason || 'ผู้ใช้กดขอติดต่อเจ้าหน้าที่แอดมิน';

    const sysMsgText =
      '🌱 น้องปลูกปิ่นโตได้ส่งต่อคำขอของคุณให้ "เจ้าหน้าที่แอดมิน" แล้วครับ! แอดมินจะเข้ามาตอบในแชทนี้โดยเร็วที่สุดครับ (คุณสามารถพิมพ์รายละเอียดเรื่องที่ต้องการสอบถามทิ้งไว้ได้เลยครับ)';

    const sysMsgResult = await pool.query(
      `INSERT INTO messages (conversation_id, sender_type, message, is_read)
       VALUES ($1, 'ai', $2, true)
       RETURNING id, sender_type, message, created_at`,
      [conv.id, sysMsgText]
    );

    await pool.query(
      `UPDATE conversations
       SET status = 'waiting_admin',
           needs_admin = true,
           escalation_reason = $1,
           escalated_at = CURRENT_TIMESTAMP,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $2`,
      [escReason, conv.id]
    );

    // แจ้งเตือนแอดมินทุกคน
    try {
      const adminUsers = await pool.query(
        `SELECT id FROM users WHERE level = 'admin'`
      );
      for (const adm of adminUsers.rows) {
        await pool.query(
          `INSERT INTO notifications (user_id, category, title, detail, icon, icon_color, link_url, is_read)
           VALUES ($1, 'แชทสนับสนุนลูกค้า', 'ลูกค้ารอแอดมินตอบแชท ⚠️', $2, 'comments', '#ef4444', $3, false)`,
          [adm.id, `ผู้ใช้งาน #${userId} ขอติดต่อเจ้าหน้าที่: ${escReason}`, `/admin/chats/${conv.id}`]
        );
      }
    } catch (err: any) {
      console.warn('Failed to insert admin chat notification in escalateChat:', err.message);
    }

    res.status(200).json({
      success: true,
      message: 'ส่งต่อให้แอดมินเรียบร้อยแล้ว',
      ai_message: sysMsgResult.rows[0],
      status: 'waiting_admin',
    });
  } catch (error: any) {
    console.error('Escalate Chat Error:', error.message);
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาด' });
  }
};

/**
 * ผู้ใช้หรือแอดมิน: สลับกลับมาให้ AI ดูแลต่อ (Switch back to AI)
 */
export const switchToAI = async (req: Request, res: Response): Promise<void> => {
  const { userId } = req.params;

  try {
    const conv = await getOrCreateConversation(String(userId));

    const switchMsg =
      '🌱 น้องปลูกปิ่นโต AI กลับมาพร้อมดูแลคุณแล้วครับ! มีอะไรเกี่ยวกับแอพสอบถามได้ทันทีเลยครับ';

    const msgResult = await pool.query(
      `INSERT INTO messages (conversation_id, sender_type, message, is_read)
       VALUES ($1, 'ai', $2, true)
       RETURNING id, sender_type, message, created_at`,
      [conv.id, switchMsg]
    );

    await pool.query(
      `UPDATE conversations
       SET status = 'ai',
           needs_admin = false,
           escalation_reason = NULL,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [conv.id]
    );

    res.status(200).json({
      success: true,
      message: 'สลับมาคุยกับ AI เรียบร้อยแล้ว',
      ai_message: msgResult.rows[0],
      status: 'ai',
    });
  } catch (error: any) {
    console.error('Switch to AI Error:', error.message);
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาด' });
  }
};

/**
 * แอดมิน: ดึงรายการแชทของลูกค้าทุกคน พร้อมสถานะ (รอแอดมิน / AI ดูแล / แอดมินกำลังคุย)
 */
export const getAllConversations = async (req: Request, res: Response): Promise<void> => {
  try {
    const result = await pool.query(
      `SELECT c.id AS conversation_id,
              c.status,
              c.needs_admin,
              c.escalation_reason,
              c.escalated_at,
              c.updated_at,
              u.id AS user_id,
              COALESCE(NULLIF(TRIM(CONCAT(u.first_name, ' ', u.last_name)), ''), u.username) AS user_name,
              u.username,
              u.email,
              u.avatar_url,
              (SELECT message FROM messages WHERE conversation_id = c.id ORDER BY created_at DESC LIMIT 1) AS last_message,
              (SELECT sender_type FROM messages WHERE conversation_id = c.id ORDER BY created_at DESC LIMIT 1) AS last_sender,
              (SELECT COUNT(*) FROM messages WHERE conversation_id = c.id AND sender_type = 'user' AND is_read = false)::int AS unread_count
       FROM conversations c
       JOIN users u ON u.id = c.user_id
       ORDER BY 
         CASE WHEN c.needs_admin = true THEN 0 ELSE 1 END,
         c.updated_at DESC`
    );

    res.status(200).json({ success: true, conversations: result.rows });
  } catch (error: any) {
    console.error('Get All Conversations Error:', error.message);
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการดึงข้อมูลแชท' });
  }
};

/**
 * แอดมิน: ดึงข้อความในห้องแชทของลูกค้า
 */
export const getConversationMessages = async (req: Request, res: Response): Promise<void> => {
  const { conversationId } = req.params;
  try {
    const convInfo = await pool.query(
      `SELECT c.id, c.user_id, c.status, c.needs_admin, c.escalation_reason,
              COALESCE(NULLIF(TRIM(CONCAT(u.first_name, ' ', u.last_name)), ''), u.username) AS user_name,
              u.username, u.email, u.avatar_url
       FROM conversations c
       JOIN users u ON u.id = c.user_id
       WHERE c.id = $1`,
      [conversationId]
    );

    if (convInfo.rows.length === 0) {
      res.status(404).json({ success: false, error: 'ไม่พบห้องแชทนี้' });
      return;
    }

    const result = await pool.query(
      `SELECT id, sender_type, message, is_read, created_at
       FROM messages
       WHERE conversation_id = $1
       ORDER BY created_at ASC`,
      [conversationId]
    );

    // ทำเครื่องหมายว่าแอดมินอ่านข้อความของผู้ใช้แล้ว
    await pool.query(
      `UPDATE messages SET is_read = true
       WHERE conversation_id = $1 AND sender_type = 'user' AND is_read = false`,
      [conversationId]
    );

    // ทำเครื่องหมายว่าแอดมินอ่านการแจ้งเตือนของแชทนี้แล้ว
    await pool.query(
      `UPDATE notifications SET is_read = true
       WHERE link_url = $1 AND is_read = false`,
      [`/admin/chats/${conversationId}`]
    );

    res.status(200).json({
      success: true,
      conversation: convInfo.rows[0],
      messages: result.rows,
    });
  } catch (error: any) {
    console.error('Get Conversation Messages Error:', error.message);
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการดึงข้อความ' });
  }
};

/**
 * แอดมิน: ตอบกลับลูกค้า (บันทึกข้อความ ส่งการแจ้งเตือนหาลูกค้า และปรับสถานะเป็น admin_active)
 */
export const sendAdminMessage = async (req: Request, res: Response): Promise<void> => {
  const { conversationId } = req.params;
  const { message } = req.body;

  if (!message || !message.trim()) {
    res.status(400).json({ success: false, error: 'กรุณากรอกข้อความ' });
    return;
  }

  const cleanText = message.trim();

  try {
    // 1. บันทึกข้อความแอดมิน
    const result = await pool.query(
      `INSERT INTO messages (conversation_id, sender_type, message, is_read)
       VALUES ($1, 'admin', $2, false)
       RETURNING *`,
      [conversationId, cleanText]
    );

    // 2. ปรับสถานะห้องสนทนาเป็น admin_active และเคลียร์ needs_admin
    const convResult = await pool.query(
      `UPDATE conversations
       SET status = 'admin_active',
           needs_admin = false,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1
       RETURNING user_id`,
      [conversationId]
    );

    const targetUserId = convResult.rows[0]?.user_id;

    // 3. ส่ง Notification รายบุคคลแจ้งเตือนลูกค้า
    if (targetUserId) {
      try {
        await pool.query(
          `INSERT INTO notifications (user_id, category, title, detail, icon, icon_color, link_url)
           VALUES ($1, 'แชทสนับสนุนลูกค้า', 'แอดมินได้ตอบกลับข้อความของคุณแล้ว 💬', $2, 'comments', '#5b8c4d', '/chat')`,
          [targetUserId, cleanText.length > 60 ? cleanText.slice(0, 57) + '...' : cleanText]
        );
      } catch (notifErr: any) {
        console.warn('Failed to send customer notification:', notifErr.message);
      }
    }

    res.status(201).json({ success: true, message: result.rows[0] });
  } catch (error: any) {
    console.error('Send Admin Message Error:', error.message);
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการส่งข้อความ' });
  }
};

/**
 * แอดมิน: เริ่มแชทกับลูกค้าคนใดก็ได้ในระบบ (ค้นหาผู้ใช้ แล้วเปิดห้องแชทได้ทันที)
 */
export const startAdminChatWithUser = async (req: Request, res: Response): Promise<void> => {
  const { userId } = req.params;
  const uid = Number(userId);

  if (!uid || isNaN(uid)) {
    res.status(400).json({ success: false, error: 'รหัสผู้ใช้ไม่ถูกต้อง' });
    return;
  }

  try {
    const conv = await getOrCreateConversation(uid);

    // ปรับสถานะเป็น admin_active
    await pool.query(
      `UPDATE conversations SET status = 'admin_active', updated_at = CURRENT_TIMESTAMP WHERE id = $1`,
      [conv.id]
    );

    res.status(200).json({
      success: true,
      conversation_id: conv.id,
      user_id: uid,
      status: 'admin_active',
    });
  } catch (error: any) {
    console.error('Start Admin Chat Error:', error.message);
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาด' });
  }
};

/**
 * แอดมิน: ส่งต่อห้องแชทกลับไปให้ AI ดูแล (Mark Resolved / Handover to AI)
 */
export const resolveAdminChat = async (req: Request, res: Response): Promise<void> => {
  const { conversationId } = req.params;

  try {
    await pool.query(
      `UPDATE conversations
       SET status = 'ai',
           needs_admin = false,
           escalation_reason = NULL,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1`,
      [conversationId]
    );

    // ใส่ข้อความระบบแจ้งในแชท
    await pool.query(
      `INSERT INTO messages (conversation_id, sender_type, message, is_read)
       VALUES ($1, 'system', 'แอดมินได้เสร็จสิ้นการดูแลในเคสนี้แล้ว ระบบ AI น้องปลูกปิ่นโตจะคอยช่วยเหลือคุณต่อไปครับ', true)`,
      [conversationId]
    );

    res.status(200).json({ success: true, message: 'ส่งต่อให้ AI เรียบร้อยแล้ว' });
  } catch (error: any) {
    console.error('Resolve Admin Chat Error:', error.message);
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาด' });
  }
};
