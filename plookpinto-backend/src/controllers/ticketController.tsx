import type { Request, Response } from 'express';
import { pool } from '../server.js';

export const createTicket = async (req: Request, res: Response): Promise<void> => {
  const { user_id, type, subject, message } = req.body;

  if (!user_id || !subject || !message) {
    res.status(400).json({ success: false, error: 'กรุณากรอกหัวข้อและรายละเอียดปัญหาให้ครบถ้วน' });
    return;
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Lock ticket number generation to prevent duplicates when submitted concurrently
    await client.query("SELECT pg_advisory_xact_lock(hashtext('tickets_ticket_no'))");
    const countResult = await client.query('SELECT COUNT(*) FROM tickets');
    const nextNo = Number(countResult.rows[0].count) + 1;
    const ticketNo = `TK-${String(nextNo).padStart(4, '0')}`;

    const result = await client.query(
      `INSERT INTO tickets (ticket_no, user_id, type, subject, message)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [ticketNo, user_id, type || 'other', subject.trim(), message.trim()]
    );
    await client.query('COMMIT');

    res.status(201).json({ success: true, message: 'ส่งรายงานปัญหาเรียบร้อยแล้ว ทีมงานจะดำเนินการโดยเร็วที่สุด', ticket: result.rows[0] });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    if (error instanceof Error) {
      console.error('Create Ticket Database Error:', error.message);
    }
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการส่งรายงานปัญหา' });
  } finally {
    client.release();
  }
};

export const getMyTickets = async (req: Request, res: Response): Promise<void> => {
  const { userId } = req.params;
  try {
    const result = await pool.query(
      `SELECT id, ticket_no, type, subject, message, status, admin_note,
              TO_CHAR(created_at, 'DD Mon YYYY HH24:MI') AS created_at
       FROM tickets WHERE user_id = $1 ORDER BY created_at DESC`,
      [userId]
    );
    res.status(200).json(result.rows);
  } catch (error) {
    if (error instanceof Error) {
      console.error('Get My Tickets Database Error:', error.message);
    }
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการดึงข้อมูลรายงานปัญหา' });
  }
};

export const getAllTickets = async (req: Request, res: Response): Promise<void> => {
  try {
    const result = await pool.query(
      `SELECT t.id, t.ticket_no, t.type, t.subject, t.message, t.status, t.admin_note,
              TO_CHAR(t.created_at, 'DD Mon YYYY HH24:MI') AS created_at,
              COALESCE(NULLIF(TRIM(CONCAT(u.first_name, ' ', u.last_name)), ''), u.username) AS reporter_name,
              COALESCE(u.email, '') AS reporter_email
       FROM tickets t
       JOIN users u ON u.id = t.user_id
       ORDER BY t.created_at DESC`
    );

    const tickets = result.rows.map((row) => ({
      id: String(row.id),
      ticket_no: row.ticket_no,
      type: row.type,
      subject: row.subject,
      message: row.message,
      reporter_name: row.reporter_name,
      reporter_email: row.reporter_email,
      status: row.status,
      created_at: row.created_at,
      admin_note: row.admin_note || undefined,
    }));

    res.status(200).json(tickets);
  } catch (error) {
    if (error instanceof Error) {
      console.error('Get All Tickets Database Error:', error.message);
    }
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการดึงข้อมูลรายงานปัญหา' });
  }
};

export const updateTicket = async (req: Request, res: Response): Promise<void> => {
  const { id } = req.params;
  const { status, admin_note } = req.body;

  if (!['open', 'in_progress', 'resolved'].includes(status)) {
    res.status(400).json({ success: false, error: 'สถานะไม่ถูกต้อง' });
    return;
  }

  try {
    const result = await pool.query(
      `UPDATE tickets SET status = $1, admin_note = $2 WHERE id = $3 RETURNING *`,
      [status, admin_note || null, id]
    );

    if (result.rows.length === 0) {
      res.status(404).json({ success: false, error: 'ไม่พบรายงานปัญหานี้' });
      return;
    }

    res.status(200).json({ success: true, ticket: result.rows[0] });
  } catch (error) {
    if (error instanceof Error) {
      console.error('Update Ticket Database Error:', error.message);
    }
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการอัปเดตรายงานปัญหา' });
  }
};
