import type { Request, Response } from 'express';
import type { PoolClient } from 'pg';
import { pool } from '../server.js';

// Shared between walletController and orderController (must pass the client from the same active transaction)
export const adjustWalletBalance = async (
  client: PoolClient,
  userId: number | string,
  amount: number,
  type: 'credit' | 'debit',
  reason: string,
  createdBy: string
) => {
  const delta = type === 'credit' ? amount : -amount;

  const userResult = await client.query('SELECT wallet_balance FROM users WHERE id = $1 FOR UPDATE', [userId]);
  if (userResult.rows.length === 0) {
    throw new Error('ไม่พบผู้ใช้งานนี้ในระบบ');
  }
  const currentBalance = Number(userResult.rows[0].wallet_balance);
  const newBalance = currentBalance + delta;
  if (newBalance < 0) {
    throw new Error('ยอดเงินในกระเป๋าไม่เพียงพอ');
  }

  await client.query('UPDATE users SET wallet_balance = $1 WHERE id = $2', [newBalance, userId]);
  await client.query(
    'INSERT INTO wallet_transactions (user_id, amount, type, reason, created_by) VALUES ($1, $2, $3, $4, $5)',
    [userId, amount, type, reason, createdBy]
  );

  return newBalance;
};

export const getWallet = async (req: Request, res: Response): Promise<void> => {
  const { userId } = req.params;
  try {
    const userResult = await pool.query('SELECT wallet_balance FROM users WHERE id = $1', [userId]);
    if (userResult.rows.length === 0) {
      res.status(404).json({ success: false, error: 'ไม่พบผู้ใช้งานนี้ในระบบ' });
      return;
    }

    const txResult = await pool.query(
      `SELECT id, amount, type, reason,
              TO_CHAR(created_at, 'DD Mon YYYY HH24:MI') AS created_at
       FROM wallet_transactions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50`,
      [userId]
    );

    res.status(200).json({
      success: true,
      balance: Number(userResult.rows[0].wallet_balance),
      transactions: txResult.rows,
    });
  } catch (error) {
    if (error instanceof Error) {
      console.error('Get Wallet Database Error:', error.message);
    }
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการดึงข้อมูลกระเป๋าเงิน' });
  }
};

const CHANNEL_LABELS: Record<string, string> = {
  truemoney: 'TrueMoney Wallet',
  promptpay: 'พร้อมเพย์',
  kbank: 'ธนาคารกสิกรไทย',
  scb: 'ธนาคารไทยพาณิชย์',
  ktb: 'ธนาคารกรุงไทย',
  bbl: 'ธนาคารกรุงเทพ',
};

// เติมเงินจำลอง (โหมดสาธิต) — ไม่ได้เชื่อมต่อผู้ให้บริการชำระเงินจริงใดๆ ผู้ใช้กดยืนยันเองหลังสแกน QR
export const topUpWallet = async (req: Request, res: Response): Promise<void> => {
  const { userId } = req.params;
  const { amount, channel } = req.body;

  const numAmount = Number(amount);
  if (!numAmount || numAmount <= 0) {
    res.status(400).json({ success: false, error: 'กรุณาระบุจำนวนเงินให้ถูกต้อง' });
    return;
  }

  const channelLabel = CHANNEL_LABELS[String(channel)] || 'ช่องทางเติมเงิน';

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const newBalance = await adjustWalletBalance(
      client,
      String(userId),
      numAmount,
      'credit',
      `เติมเงินผ่าน ${channelLabel} (โหมดสาธิต)`,
      'user-topup'
    );
    await client.query('COMMIT');
    res.status(200).json({ success: true, message: 'เติมเงินสำเร็จ', balance: newBalance });
  } catch (error) {
    await client.query('ROLLBACK');
    const message = error instanceof Error ? error.message : 'เกิดข้อผิดพลาดในการเติมเงิน';
    console.error('Top Up Wallet Database Error:', message);
    res.status(400).json({ success: false, error: message });
  } finally {
    client.release();
  }
};

export const adminAdjustWallet = async (req: Request, res: Response): Promise<void> => {
  const { userId } = req.params;
  const { amount, type, reason } = req.body;

  const numAmount = Number(amount);
  if (!numAmount || numAmount <= 0 || !['credit', 'debit'].includes(type)) {
    res.status(400).json({ success: false, error: 'กรุณาระบุจำนวนเงินและประเภทรายการให้ถูกต้อง' });
    return;
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const finalReason = reason || (type === 'credit' ? 'แอดมินเติมเงิน' : 'แอดมินหักเงิน');
    const newBalance = await adjustWalletBalance(
      client,
      String(userId),
      numAmount,
      type,
      finalReason,
      'admin'
    );

    try {
      await client.query(
        `INSERT INTO notifications (user_id, category, title, detail, icon, icon_color, link_url, is_read)
         VALUES ($1, 'กระเป๋าเงิน', $2, $3, 'credit-card', $4, '/wallet', false)`,
        [
          userId,
          type === 'credit' ? 'เงินเข้า MyWallet สำเร็จ 💰' : 'หักเงินจาก MyWallet',
          type === 'credit'
            ? `แอดมินได้เติมเงินเข้ากระเป๋าของคุณจำนวน ฿${numAmount.toLocaleString()} (${finalReason})`
            : `แอดมินได้ปรับลดยอดเงินในกระเป๋าของคุณจำนวน ฿${numAmount.toLocaleString()} (${finalReason})`,
          type === 'credit' ? '#5b8c4d' : '#ef4444',
        ]
      );
    } catch (notifErr: any) {
      console.warn('Failed to insert wallet adjust notification:', notifErr?.message);
    }

    await client.query('COMMIT');
    res.status(200).json({ success: true, message: 'ปรับยอดเงินสำเร็จ', balance: newBalance });
  } catch (error) {
    await client.query('ROLLBACK');
    const message = error instanceof Error ? error.message : 'เกิดข้อผิดพลาดในการปรับยอดเงิน';
    if (message !== 'ยอดเงินในกระเป๋าไม่เพียงพอ' && message !== 'ไม่พบผู้ใช้งานนี้ในระบบ') {
      console.error('Admin Adjust Wallet Database Error:', message);
    }
    res.status(400).json({ success: false, error: message });
  } finally {
    client.release();
  }
};
