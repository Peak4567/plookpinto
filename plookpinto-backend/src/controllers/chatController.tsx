import type { Request, Response } from 'express';
import { pool } from '../server.js';

const getOrCreateConversationId = async (userId: string | number): Promise<number> => {
  const existing = await pool.query('SELECT id FROM conversations WHERE user_id = $1', [userId]);
  if (existing.rows.length > 0) return existing.rows[0].id;

  const created = await pool.query('INSERT INTO conversations (user_id) VALUES ($1) RETURNING id', [userId]);
  return created.rows[0].id;
};

export const getMessages = async (req: Request, res: Response): Promise<void> => {
  const { userId } = req.params;
  try {
    const conversationId = await getOrCreateConversationId(String(userId));
    const result = await pool.query(
      `SELECT id, sender_type, message, created_at FROM messages WHERE conversation_id = $1 ORDER BY created_at ASC`,
      [conversationId]
    );
    await pool.query(
      `UPDATE messages SET is_read = true WHERE conversation_id = $1 AND sender_type = 'admin' AND is_read = false`,
      [conversationId]
    );
    res.status(200).json({ success: true, conversation_id: conversationId, messages: result.rows });
  } catch (error) {
    if (error instanceof Error) console.error('Get Messages Error:', error.message);
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการดึงข้อความ' });
  }
};

export const sendMessage = async (req: Request, res: Response): Promise<void> => {
  const { userId } = req.params;
  const { message } = req.body;
  if (!message || !message.trim()) {
    res.status(400).json({ success: false, error: 'กรุณากรอกข้อความ' });
    return;
  }
  try {
    const conversationId = await getOrCreateConversationId(String(userId));
    const result = await pool.query(
      `INSERT INTO messages (conversation_id, sender_type, message) VALUES ($1, 'user', $2) RETURNING *`,
      [conversationId, message.trim()]
    );
    await pool.query('UPDATE conversations SET updated_at = CURRENT_TIMESTAMP WHERE id = $1', [conversationId]);
    res.status(201).json({ success: true, message: result.rows[0] });
  } catch (error) {
    if (error instanceof Error) console.error('Send Message Error:', error.message);
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการส่งข้อความ' });
  }
};

export const getAllConversations = async (req: Request, res: Response): Promise<void> => {
  try {
    const result = await pool.query(
      `SELECT c.id AS conversation_id, c.updated_at,
              u.id AS user_id,
              COALESCE(NULLIF(TRIM(CONCAT(u.first_name, ' ', u.last_name)), ''), u.username) AS user_name,
              u.avatar_url,
              (SELECT message FROM messages WHERE conversation_id = c.id ORDER BY created_at DESC LIMIT 1) AS last_message,
              (SELECT COUNT(*) FROM messages WHERE conversation_id = c.id AND sender_type = 'user' AND is_read = false) AS unread_count
       FROM conversations c
       JOIN users u ON u.id = c.user_id
       ORDER BY c.updated_at DESC`
    );
    res.status(200).json(result.rows);
  } catch (error) {
    if (error instanceof Error) console.error('Get All Conversations Error:', error.message);
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการดึงข้อมูลแชท' });
  }
};

export const getConversationMessages = async (req: Request, res: Response): Promise<void> => {
  const { conversationId } = req.params;
  try {
    const result = await pool.query(
      `SELECT id, sender_type, message, created_at FROM messages WHERE conversation_id = $1 ORDER BY created_at ASC`,
      [conversationId]
    );
    await pool.query(
      `UPDATE messages SET is_read = true WHERE conversation_id = $1 AND sender_type = 'user' AND is_read = false`,
      [conversationId]
    );
    res.status(200).json(result.rows);
  } catch (error) {
    if (error instanceof Error) console.error('Get Conversation Messages Error:', error.message);
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการดึงข้อความ' });
  }
};

export const sendAdminMessage = async (req: Request, res: Response): Promise<void> => {
  const { conversationId } = req.params;
  const { message } = req.body;
  if (!message || !message.trim()) {
    res.status(400).json({ success: false, error: 'กรุณากรอกข้อความ' });
    return;
  }
  try {
    const result = await pool.query(
      `INSERT INTO messages (conversation_id, sender_type, message) VALUES ($1, 'admin', $2) RETURNING *`,
      [conversationId, message.trim()]
    );
    await pool.query('UPDATE conversations SET updated_at = CURRENT_TIMESTAMP WHERE id = $1', [conversationId]);
    res.status(201).json({ success: true, message: result.rows[0] });
  } catch (error) {
    if (error instanceof Error) console.error('Send Admin Message Error:', error.message);
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการส่งข้อความ' });
  }
};
