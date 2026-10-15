import { timingSafeEqual } from 'node:crypto';
import { Router } from 'express';
import type { Request, Response } from 'express';
import { pool } from '../server.js';
import { collectProviderName, getCollectProviderById } from './registry.js';
import { markMockPaid } from './providers/mock.js';
import {
  HttpError, canInquire, getOrCreateQr, inquireAndConfirm, loadPayment,
} from './service.js';
import { ProviderNotConfiguredError, env, money2, safeError } from './util.js';

const router = Router();

const parseId = (v: unknown): number | null => {
  if (typeof v !== 'string' || !/^\d{1,9}$/.test(v)) return null;
  const n = Number(v);
  return n > 0 ? n : null;
};

const userIdOf = (v: unknown): string | null => {
  const s = typeof v === 'number' ? String(v) : v;
  return typeof s === 'string' && /^\d{1,9}$/.test(s) ? s : null;
};

const fail = (res: Response, err: unknown): void => {
  if (err instanceof HttpError) {
    res.status(err.status).json({ success: false, error: err.message });
    return;
  }
  if (err instanceof ProviderNotConfiguredError) {
    console.error(`[payments] ${err.message}`);
    res.status(503).json({ success: false, error: 'ระบบชำระเงินยังไม่ได้ตั้งค่า (provider not configured)' });
    return;
  }
  console.error(`[payments] error: ${safeError(err)}`);
  res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในระบบชำระเงิน' });
};

router.get('/config', (_req: Request, res: Response): void => {
  const provider = collectProviderName();
  res.json({ provider, mock: provider === 'mock' });
});

router.post('/checkout/:paymentId/qr', async (req: Request, res: Response): Promise<void> => {
  const paymentId = parseId(req.params['paymentId']);
  const userId = userIdOf(req.body?.user_id);
  if (!paymentId || !userId) {
    res.status(400).json({ success: false, error: 'ข้อมูลไม่ถูกต้อง' });
    return;
  }
  try {
    const qr = await getOrCreateQr(paymentId, userId);
    res.json({ success: true, ...qr });
  } catch (err) {
    fail(res, err);
  }
});

router.get('/checkout/:paymentId/status', async (req: Request, res: Response): Promise<void> => {
  const paymentId = parseId(req.params['paymentId']);
  const userId = userIdOf(req.query['user_id']);
  if (!paymentId || !userId) {
    res.status(400).json({ success: false, error: 'ข้อมูลไม่ถูกต้อง' });
    return;
  }
  try {
    let p = await loadPayment(paymentId);
    if (!p) throw new HttpError(404, 'ไม่พบรายการชำระเงิน');
    if (String(p.user_id) !== userId) throw new HttpError(403, 'ไม่มีสิทธิ์เข้าถึงรายการนี้');
    if (p.status === 'pending' && p.provider_ref && canInquire(p.id, 5000)) {
      await inquireAndConfirm(p);
      p = (await loadPayment(paymentId)) ?? p;
    }
    res.json({ success: true, status: p.status, expires_at: p.expires_at, provider: p.provider });
  } catch (err) {
    fail(res, err);
  }
});

const tokenOk = (req: Request): boolean => {
  const expected = env('PAYMENT_WEBHOOK_TOKEN');
  if (!expected) return true;
  const q = req.query['token'];
  const given = (typeof q === 'string' ? q : '') || String(req.headers['x-webhook-token'] ?? '');
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
};

const flatHeaders = (req: Request): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(req.headers)) {
    if (typeof v === 'string') out[k] = v;
    else if (Array.isArray(v)) out[k] = v.join(',');
  }
  return out;
};

router.post('/webhook/:provider', (req: Request, res: Response): void => {
  const providerId = String(req.params['provider'] ?? '');
  const provider = getCollectProviderById(providerId);
  if (!provider) {
    res.status(404).json({ success: false });
    return;
  }
  if (!tokenOk(req)) {
    console.warn(`[payments] webhook ${providerId}: bad token`);
    res.status(401).json({ success: false });
    return;
  }

  const body: unknown = req.body;
  const txId = body !== null && typeof body === 'object' ? (body as Record<string, unknown>)['transactionId'] : undefined;
  // Ack shape works for SCB (resCode "00") and is harmless for other banks.
  res.status(200).json({
    success: true, resCode: '00', resDesc: 'success', ...(typeof txId === 'string' ? { transactionId: txId } : {}),
  });

  void (async () => {
    try {
      const parsed = provider.parseWebhook(flatHeaders(req), body);
      if (!parsed) {
        console.warn(`[payments] webhook ${providerId}: unparseable payload`);
        return;
      }
      let id = parsed.paymentId ?? null;
      if (id === null && parsed.providerRef) {
        const r = await pool.query('SELECT id FROM payments WHERE provider_ref = $1 LIMIT 1', [parsed.providerRef]);
        const row = r.rows[0] as { id: number } | undefined;
        id = row ? row.id : null;
      }
      if (id === null) {
        console.warn(`[payments] webhook ${providerId}: payment not found`);
        return;
      }
      const p = await loadPayment(id);
      if (!p || p.status !== 'pending') return;
      if (parsed.providerRef && p.provider_ref && parsed.providerRef !== p.provider_ref) {
        console.warn(`[payments] webhook ${providerId}: ref mismatch for #${id}`);
        return;
      }
      if (!canInquire(p.id, 1000)) return;
      // Webhook is only a hint: confirmation always comes from the bank inquiry.
      await inquireAndConfirm(p);
    } catch (err) {
      console.error(`[payments] webhook ${providerId} error: ${safeError(err)}`);
    }
  })();
});

router.post('/mock/:paymentId/pay', async (req: Request, res: Response): Promise<void> => {
  if (collectProviderName() !== 'mock') {
    res.status(404).json({ success: false });
    return;
  }
  const paymentId = parseId(req.params['paymentId']);
  if (!paymentId) {
    res.status(400).json({ success: false, error: 'ข้อมูลไม่ถูกต้อง' });
    return;
  }
  try {
    const p = await loadPayment(paymentId);
    if (!p) throw new HttpError(404, 'ไม่พบรายการชำระเงิน');
    if (!p.provider_ref) throw new HttpError(409, 'ยังไม่ได้สร้าง QR');
    markMockPaid(p.id, p.amount);
    await inquireAndConfirm(p);
    const after = await loadPayment(paymentId);
    res.json({ success: true, status: after?.status ?? p.status });
  } catch (err) {
    fail(res, err);
  }
});

const CSV_COLUMNS: Record<string, string> = {
  payout_id: 'p.id',
  bank_code: 'p.bank_code',
  account_no: 'p.account_no',
  account_name: 'p.account_name',
  amount: 'p.amount',
  reference: 'o.order_no',
  kind: 'p.kind',
  status: 'p.status',
};
const PAYOUT_STATUSES = ['awaiting_account', 'pending', 'processing', 'succeeded', 'failed', 'manual_paid'];

const csvCell = (name: string, v: unknown): string => {
  let s: string;
  if (name === 'amount') s = money2(Number(v));
  else s = v === null || v === undefined ? '' : String(v);
  if (name !== 'amount' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`; // spreadsheet formula injection guard
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

router.get('/admin/payouts/export.csv', async (req: Request, res: Response): Promise<void> => {
  const adminId = userIdOf(req.query['admin_user_id']);
  const statusQ = typeof req.query['status'] === 'string' ? req.query['status'] : 'pending';
  if (!adminId || !PAYOUT_STATUSES.includes(statusQ)) {
    res.status(400).json({ success: false, error: 'ข้อมูลไม่ถูกต้อง' });
    return;
  }
  try {
    const a = await pool.query(`SELECT 1 FROM users WHERE id = $1 AND level::text = 'admin'`, [adminId]);
    if (a.rowCount === 0) throw new HttpError(403, 'เฉพาะผู้ดูแลระบบเท่านั้น');

    const cols = env('PAYOUT_CSV_COLUMNS', 'bank_code,account_no,account_name,amount,reference')
      .split(',').map((c) => c.trim()).filter((c) => c in CSV_COLUMNS);
    if (cols.length === 0) throw new Error('PAYOUT_CSV_COLUMNS has no valid columns');

    const select = cols.map((c) => `${CSV_COLUMNS[c]} AS ${c}`).join(', ');
    const r = await pool.query(
      `SELECT ${select} FROM payouts p JOIN orders o ON o.id = p.order_id WHERE p.status = $1 ORDER BY p.id`,
      [statusQ],
    );
    const lines = [cols.join(',')];
    for (const row of r.rows as Record<string, unknown>[]) {
      lines.push(cols.map((c) => csvCell(c, row[c])).join(','));
    }
    console.log(`[payments] payout CSV exported by admin #${adminId}: ${r.rows.length} rows (${statusQ})`);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="payouts-${statusQ}-${new Date().toISOString().slice(0, 10)}.csv"`);
    const bom = String.fromCharCode(0xfeff);
    res.send(bom + lines.join('\r\n') + '\r\n');
  } catch (err) {
    fail(res, err);
  }
});

export default router;
