import { Router } from 'express';
import type { Request, RequestHandler, Response } from 'express';
import rateLimit from 'express-rate-limit';
import { requireAdmin } from '../auth.js';
import { getPool } from '../db.js';
import { collectProviderName, getCollectProviderById } from './registry.js';
import { markMockPaid } from './providers/mock.js';
import {
  HttpError, canInquire, getOrCreateQr, inquireAndConfirm, loadPayment,
} from './service.js';
import { ProviderNotConfiguredError, env, money2, safeError } from './util.js';
import { consumeExportLink, issueExportLink, EXPORT_LINK_TTL_MS } from './export-links.js';
import { parseIpAllowlist, tokenMatches } from './webhook-guard.js';

/*
 * /api/payments/* (docs/AUTH-MIGRATION-DESIGN.md §E.2)
 *  - Every user-facing endpoint takes the caller from the verified JWT (req.auth). user_id in body/query is ignored.
 *  - Webhooks are server-to-server: shared token (mandatory) + optional IP allowlist, no Bearer.
 *  - Mock pay exists only when PAYMENT_PROVIDER=mock, ALLOW_MOCK_PAY=true and NODE_ENV!=='production'.
 *  - Payout CSV: admin requests a one-time link, then the browser downloads it (no header needed).
 * The legacy /api/* routes (login, products, ...) were removed; anything outside this router is a 404.
 */

const PAYOUT_STATUSES = ['awaiting_account', 'pending', 'processing', 'succeeded', 'failed', 'manual_paid'];

const parseId = (v: unknown): number | null => {
  if (typeof v !== 'string' || !/^\d{1,9}$/.test(v)) return null;
  const n = Number(v);
  return n > 0 ? n : null;
};

const callerId = (req: Request): number => {
  // requireAuth always runs first on these routes; reaching here without it is a programming error.
  if (!req.auth) throw new Error('caller identity missing (requireAuth not applied)');
  return req.auth.userId;
};

const warnIgnoredUserId = (req: Request, where: string): void => {
  const body = req.body as unknown;
  const inBody = body !== null && typeof body === 'object' && 'user_id' in body;
  if (inBody || req.query['user_id'] !== undefined) {
    console.warn(`[payments] ${where}: client-supplied user_id ignored (using verified identity)`);
  }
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

/** Mock payment is a development tool: never in production, and only with an explicit flag. */
export const mockPayAllowed = (): boolean =>
  collectProviderName() === 'mock'
  && env('ALLOW_MOCK_PAY') === 'true'
  && (process.env['NODE_ENV'] ?? '') !== 'production';

const audit = async (
  actorId: number,
  action: string,
  entityType: string,
  entityId: string | null,
  details: Record<string, unknown>,
  ip: string | undefined,
): Promise<void> => {
  // Fail closed: the caller must not get the link / the CSV if the audit row cannot be written.
  await getPool().query('SELECT public.svc_write_audit($1,$2,$3,$4,$5,$6::jsonb,$7::inet) AS r', [
    actorId, 'admin', action, entityType, entityId, JSON.stringify(details), ip ?? null,
  ]);
};

const limiter = (windowMs: number, max: number, byUser = false): RequestHandler => rateLimit({
  windowMs,
  limit: max,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { success: false, error: 'ส่งคำขอถี่เกินไป กรุณาลองใหม่ภายหลัง' },
  ...(byUser ? { keyGenerator: (req: Request) => `user:${req.auth?.userId ?? 'anon'}` } : {}),
});

export interface PaymentRouterDeps {
  requireAuth: RequestHandler;
}

export function createPaymentRouter(deps: PaymentRouterDeps): Router {
  const { requireAuth } = deps;
  const router = Router();

  // Per-IP and per-user quotas (fixed windows, in memory). Each app instance gets its own stores.
  const ipLimit = limiter(60_000, 120);
  const userLimit = limiter(60_000, 30, true);
  const exportLinkLimit = limiter(60_000, 10);
  const csvLimit = limiter(60_000, 30);

  const mockGate: RequestHandler = (_req, res, next) => {
    if (!mockPayAllowed()) {
      res.status(404).json({ success: false });
      return;
    }
    next();
  };

  router.get('/config', requireAuth, ipLimit, (_req: Request, res: Response): void => {
    const provider = collectProviderName();
    res.json({ provider, mock: provider === 'mock' && mockPayAllowed() });
  });

  router.post('/checkout/:paymentId/qr', requireAuth, ipLimit, userLimit, async (req: Request, res: Response): Promise<void> => {
    const paymentId = parseId(req.params['paymentId']);
    if (!paymentId) {
      res.status(400).json({ success: false, error: 'ข้อมูลไม่ถูกต้อง' });
      return;
    }
    warnIgnoredUserId(req, 'qr');
    try {
      // getOrCreateQr returns 403 when the payment belongs to another user.
      const qr = await getOrCreateQr(paymentId, String(callerId(req)));
      res.json({ success: true, ...qr });
    } catch (err) {
      fail(res, err);
    }
  });

  router.get('/checkout/:paymentId/status', requireAuth, ipLimit, userLimit, async (req: Request, res: Response): Promise<void> => {
    const paymentId = parseId(req.params['paymentId']);
    if (!paymentId) {
      res.status(400).json({ success: false, error: 'ข้อมูลไม่ถูกต้อง' });
      return;
    }
    warnIgnoredUserId(req, 'status');
    try {
      let p = await loadPayment(paymentId);
      if (!p) throw new HttpError(404, 'ไม่พบรายการชำระเงิน');
      if (String(p.user_id) !== String(callerId(req))) throw new HttpError(403, 'ไม่มีสิทธิ์เข้าถึงรายการนี้');
      if (p.status === 'pending' && p.provider_ref && canInquire(p.id, 5000)) {
        await inquireAndConfirm(p);
        p = (await loadPayment(paymentId)) ?? p;
      }
      res.json({ success: true, status: p.status, expires_at: p.expires_at, provider: p.provider });
    } catch (err) {
      fail(res, err);
    }
  });

  // Server-to-server. No Bearer. Token mandatory (fail closed when not configured).
  router.post('/webhook/:provider', (req: Request, res: Response): void => {
    const expectedToken = env('PAYMENT_WEBHOOK_TOKEN');
    if (!expectedToken) {
      console.error('[payments] webhook rejected: PAYMENT_WEBHOOK_TOKEN is not configured');
      res.status(503).json({ success: false, error: 'webhook not configured' });
      return;
    }

    const ipAllowed = parseIpAllowlist(env('WEBHOOK_ALLOWED_IPS'));
    if (ipAllowed && !ipAllowed(req.ip)) {
      console.warn(`[payments] webhook ${String(req.params['provider'])}: source IP not allowed`);
      res.status(403).json({ success: false });
      return;
    }

    const q = req.query['token'];
    const given = typeof q === 'string' ? q : (req.get('x-webhook-token') ?? '');
    if (!tokenMatches(given, expectedToken)) {
      console.warn(`[payments] webhook ${String(req.params['provider'])}: bad token`);
      res.status(401).json({ success: false });
      return;
    }

    const providerId = String(req.params['provider'] ?? '');
    const provider = getCollectProviderById(providerId);
    if (!provider) {
      res.status(404).json({ success: false });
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
          const r = await getPool().query('SELECT id FROM payments WHERE provider_ref = $1 LIMIT 1', [parsed.providerRef]);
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

  router.post('/mock/:paymentId/pay', mockGate, requireAuth, ipLimit, userLimit, async (req: Request, res: Response): Promise<void> => {
    const paymentId = parseId(req.params['paymentId']);
    if (!paymentId) {
      res.status(400).json({ success: false, error: 'ข้อมูลไม่ถูกต้อง' });
      return;
    }
    try {
      const p = await loadPayment(paymentId);
      if (!p) throw new HttpError(404, 'ไม่พบรายการชำระเงิน');
      if (String(p.user_id) !== String(callerId(req))) throw new HttpError(403, 'ไม่มีสิทธิ์เข้าถึงรายการนี้');
      if (!p.provider_ref) throw new HttpError(409, 'ยังไม่ได้สร้าง QR');
      markMockPaid(p.id, p.amount);
      await inquireAndConfirm(p);
      const after = await loadPayment(paymentId);
      res.json({ success: true, status: after?.status ?? p.status });
    } catch (err) {
      fail(res, err);
    }
  });

  // Step 1 of the payout CSV download: admin only, audited, returns a one-time URL valid for 60 s.
  router.post('/admin/payouts/export-link', requireAuth, requireAdmin, exportLinkLimit, async (req: Request, res: Response): Promise<void> => {
    const status: unknown = (req.body as Record<string, unknown> | undefined)?.['status'];
    if (typeof status !== 'string' || !PAYOUT_STATUSES.includes(status)) {
      res.status(400).json({ success: false, error: 'ข้อมูลไม่ถูกต้อง' });
      return;
    }
    const base = env('PUBLIC_BASE_URL').replace(/\/+$/, '');
    if (!base) {
      console.error('[payments] export-link: PUBLIC_BASE_URL is not configured');
      res.status(503).json({ success: false, error: 'ระบบยังไม่ได้ตั้งค่า PUBLIC_BASE_URL' });
      return;
    }
    try {
      const adminId = callerId(req);
      await audit(adminId, 'payout.export_link', 'payout', null, { status }, req.ip);
      const token = issueExportLink(adminId, status);
      if (!token) {
        res.status(429).json({ success: false, error: 'มีคำขอส่งออกค้างอยู่มาก กรุณาลองใหม่ภายหลัง' });
        return;
      }
      res.json({
        success: true,
        url: `${base}/api/payments/admin/payouts/export.csv?t=${token}`,
        expires_in: EXPORT_LINK_TTL_MS / 1000,
      });
    } catch (err) {
      fail(res, err);
    }
  });

  // Step 2: the browser opens the one-time URL. No Bearer (a browser cannot send one here).
  router.get('/admin/payouts/export.csv', csvLimit, async (req: Request, res: Response): Promise<void> => {
    const t = req.query['t'];
    const link = typeof t === 'string' ? consumeExportLink(t) : null;
    if (!link) {
      res.status(401).json({ success: false, error: 'ลิงก์ดาวน์โหลดไม่ถูกต้องหรือหมดอายุ' });
      return;
    }
    try {
      // Re-check the admin role at download time, not only when the link was issued.
      const a = await getPool().query(`SELECT 1 FROM users WHERE id = $1 AND level::text = 'admin'`, [link.adminId]);
      if (a.rowCount === 0) throw new HttpError(403, 'เฉพาะผู้ดูแลระบบเท่านั้น');

      const cols = env('PAYOUT_CSV_COLUMNS', 'bank_code,account_no,account_name,amount,reference')
        .split(',').map((c) => c.trim()).filter((c) => c in CSV_COLUMNS);
      if (cols.length === 0) throw new Error('PAYOUT_CSV_COLUMNS has no valid columns');

      const select = cols.map((c) => `${CSV_COLUMNS[c]} AS ${c}`).join(', ');
      const r = await getPool().query(
        `SELECT ${select} FROM payouts p JOIN orders o ON o.id = p.order_id WHERE p.status = $1 ORDER BY p.id`,
        [link.status],
      );

      await audit(link.adminId, 'payout.export_csv', 'payout', null, { status: link.status, rows: r.rows.length }, req.ip);

      const lines = [cols.join(',')];
      for (const row of r.rows as Record<string, unknown>[]) {
        lines.push(cols.map((c) => csvCell(c, row[c])).join(','));
      }
      const bom = String.fromCharCode(0xfeff);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="payouts-${link.status}-${new Date().toISOString().slice(0, 10)}.csv"`);
      res.setHeader('Cache-Control', 'no-store');
      res.send(bom + lines.join('\r\n') + '\r\n');
    } catch (err) {
      fail(res, err);
    }
  });

  return router;
}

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

const csvCell = (name: string, v: unknown): string => {
  let s: string;
  if (name === 'amount') s = money2(Number(v));
  else s = v === null || v === undefined ? '' : String(v);
  if (name !== 'amount' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`; // spreadsheet formula injection guard
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

const flatHeaders = (req: Request): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(req.headers)) {
    if (typeof v === 'string') out[k] = v;
    else if (Array.isArray(v)) out[k] = v.join(',');
  }
  return out;
};
