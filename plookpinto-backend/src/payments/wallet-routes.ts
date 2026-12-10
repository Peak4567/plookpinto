import { Router } from 'express';
import type { Request, RequestHandler, Response } from 'express';
import rateLimit from 'express-rate-limit';
import { verifyAccessToken } from '../auth.js';
import type { AuthOptions } from '../auth.js';
import { getPool } from '../db.js';
import {
  isGatewayReady,
  loadAllGatewayConfigs,
  loadGatewayConfig,
  recordGatewayVerification,
  toPublicGatewayStatus,
  type WalletGatewayId,
} from './gateway-config.js';
import {
  createKBankTopupQr,
  inquireKBankTopup,
  verifyKBankToken,
} from './providers/kbank-dynamic.js';
import {
  createTrueMoneyTopupQr,
  inquireTrueMoneyTopup,
  verifyTrueMoneyToken,
} from './providers/truemoney-qr.js';
import { redact } from './service.js';
import { env, safeError } from './util.js';
import { parseIpAllowlist, tokenMatches } from './webhook-guard.js';

export interface WalletRouterDeps {
  requireAuth: RequestHandler;
  authOptions: AuthOptions;
}

const VALID_PROVIDERS = new Set<WalletGatewayId>(['kbank_qr', 'truemoney_qr']);

function parseProvider(raw: unknown): WalletGatewayId | null {
  return typeof raw === 'string' && VALID_PROVIDERS.has(raw as WalletGatewayId)
    ? (raw as WalletGatewayId)
    : null;
}

function parsePositiveId(raw: unknown): number | null {
  if (typeof raw !== 'string' || !/^\d{1,9}$/.test(raw)) return null;
  const n = Number(raw);
  return n > 0 ? n : null;
}

/**
 * Verifies a Supabase Admin JWT from Pinto Agri-Hub Web Admin (SSR session)
 * or Mobile Admin session: validates signature/issuer via JWKS and checks
 * public.users.level = 'admin' AND status = 'active'.
 */
function createRequireWebAdmin(authOptions: AuthOptions): RequestHandler {
  return async (req, res, next) => {
    const m = /^Bearer\s+(\S+)$/i.exec(req.get('authorization') ?? '');
    const token = m?.[1];
    if (!token) {
      res.status(401).json({ success: false, error: 'กรุณาเข้าสู่ระบบผู้ดูแลระบบ' });
      return;
    }
    try {
      const verified = await verifyAccessToken(token, authOptions);
      const r = await getPool().query(
        `SELECT id, username, level
           FROM public.users
          WHERE auth_user_id = $1::uuid AND level = 'admin' AND status = 'active'
          LIMIT 1`,
        [verified.sub],
      );
      const row = r.rows[0] as { id: number; username: string; level: string } | undefined;
      if (!row) {
        res.status(403).json({ success: false, error: 'เฉพาะผู้ดูแลระบบเท่านั้น' });
        return;
      }
      req.auth = {
        userId: Number(row.id),
        username: row.username,
        level: row.level,
        authUserId: verified.sub,
        sessionId: verified.sessionId,
      };
      next();
    } catch {
      res.status(401).json({ success: false, error: 'เซสชันผู้ดูแลระบบไม่ถูกต้องหรือหมดอายุ' });
    }
  };
}

export function createWalletRouter(deps: WalletRouterDeps): Router {
  const { requireAuth, authOptions } = deps;
  const requireWebAdmin = createRequireWebAdmin(authOptions);
  const router = Router();

  const ipLimit = rateLimit({
    windowMs: 60_000,
    limit: 120,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { success: false, error: 'ส่งคำขอถี่เกินไป กรุณาลองใหม่ภายหลัง' },
  });

  // 1. Public/Customer: check live readiness of KBank QR & TrueMoney QR (no secrets ever returned)
  router.get('/gateways', requireAuth, ipLimit, async (_req: Request, res: Response): Promise<void> => {
    try {
      const rows = await loadAllGatewayConfigs();
      res.json({
        success: true,
        gateways: rows.map(toPublicGatewayStatus),
      });
    } catch (err) {
      console.error(`[wallet] gateways error: ${safeError(err)}`);
      res.status(500).json({ success: false, error: 'ไม่สามารถตรวจสอบสถานะช่องทางเติมเงินได้' });
    }
  });

  // 2. Customer: create a live QR top-up (KBank QR or TrueMoney QR)
  router.post('/topup', requireAuth, ipLimit, async (req: Request, res: Response): Promise<void> => {
    const userId = req.auth?.userId;
    if (!userId) {
      res.status(401).json({ success: false, error: 'กรุณาเข้าสู่ระบบ' });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const provider = parseProvider(body['provider']);
    const amount = Number(body['amount']);

    if (!provider) {
      res.status(400).json({ success: false, error: 'กรุณาเลือกช่องทางเติมเงิน (KBank QR หรือ TrueMoney QR)' });
      return;
    }
    if (!Number.isFinite(amount) || amount < 1 || amount > 100_000) {
      res.status(400).json({ success: false, error: 'กรุณาระบุจำนวนเงินตั้งแต่ 1 ถึง 100,000 บาท' });
      return;
    }

    const roundedAmount = Math.round(amount * 100) / 100;

    try {
      const cfg = await loadGatewayConfig(provider);
      if (!cfg || !isGatewayReady(cfg)) {
        res.status(503).json({
          success: false,
          code: 'GATEWAY_NOT_READY',
          error: 'ระบบยังไม่สามารถใช้งานได้ (กรุณารอผู้ดูแลระบบตั้งค่าและยืนยัน Token ของช่องทางนี้)',
        });
        return;
      }

      const insertRes = await getPool().query(
        `INSERT INTO public.wallet_topups (user_id, amount, provider, status, expires_at)
         VALUES ($1, $2, $3, 'pending', NOW() + INTERVAL '15 minutes')
         RETURNING id, amount, provider, status, expires_at`,
        [userId, roundedAmount, provider],
      );
      const topup = insertRes.rows[0] as {
        id: number;
        amount: string;
        provider: WalletGatewayId;
        status: string;
        expires_at: Date;
      };

      const reference = `WT${topup.id}`;
      try {
        const created =
          provider === 'kbank_qr'
            ? await createKBankTopupQr(cfg, { topupId: topup.id, amount: roundedAmount, reference })
            : await createTrueMoneyTopupQr(cfg, { topupId: topup.id, amount: roundedAmount, reference });

        await getPool().query(
          `UPDATE public.wallet_topups
              SET provider_ref = $2,
                  qr_payload = $3,
                  raw_last_response = $4::jsonb
            WHERE id = $1`,
          [topup.id, created.providerRef, created.qrPayload, JSON.stringify(redact(created.raw) ?? null)],
        );

        res.json({
          success: true,
          topup: {
            id: topup.id,
            amount: Number(topup.amount),
            provider: topup.provider,
            qr_payload: created.qrPayload,
            expires_at: topup.expires_at,
            status: 'pending',
          },
        });
      } catch (providerErr) {
        await getPool().query(
          `UPDATE public.wallet_topups SET status = 'failed' WHERE id = $1`,
          [topup.id],
        );
        console.error(`[wallet] create QR failed (${provider}): ${safeError(providerErr)}`);
        res.status(502).json({
          success: false,
          error: providerErr instanceof Error ? providerErr.message : 'ไม่สามารถสร้าง QR Code ได้ กรุณาลองใหม่',
        });
      }
    } catch (err) {
      console.error(`[wallet] topup error: ${safeError(err)}`);
      res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดในการสร้างรายการเติมเงิน' });
    }
  });

  // 3. Customer: poll top-up payment status (inquires bank/TrueMoney and credits wallet when paid)
  router.get('/topup/:topupId/status', requireAuth, ipLimit, async (req: Request, res: Response): Promise<void> => {
    const userId = req.auth?.userId;
    const topupId = parsePositiveId(req.params['topupId']);
    if (!userId || !topupId) {
      res.status(400).json({ success: false, error: 'ข้อมูลไม่ถูกต้อง' });
      return;
    }

    try {
      const r = await getPool().query(
        `SELECT id, user_id, amount, provider, status, provider_ref, expires_at
           FROM public.wallet_topups
          WHERE id = $1`,
        [topupId],
      );
      const topup = r.rows[0] as {
        id: number;
        user_id: number;
        amount: string;
        provider: WalletGatewayId;
        status: string;
        provider_ref: string | null;
        expires_at: Date;
      } | undefined;

      if (!topup) {
        res.status(404).json({ success: false, error: 'ไม่พบรายการเติมเงิน' });
        return;
      }
      if (Number(topup.user_id) !== Number(userId)) {
        res.status(403).json({ success: false, error: 'ไม่มีสิทธิ์เข้าถึงรายการนี้' });
        return;
      }

      let currentStatus = topup.status;
      let newBalance: number | undefined;

      if (currentStatus === 'pending' && topup.expires_at && new Date(topup.expires_at).getTime() <= Date.now()) {
        await getPool().query(`UPDATE public.wallet_topups SET status = 'expired' WHERE id = $1 AND status = 'pending'`, [topup.id]);
        currentStatus = 'expired';
      }

      if (currentStatus === 'pending' && topup.provider_ref) {
        const cfg = await loadGatewayConfig(topup.provider);
        if (cfg && isGatewayReady(cfg)) {
          try {
            const inquiry =
              topup.provider === 'kbank_qr'
                ? await inquireKBankTopup(cfg, topup.provider_ref)
                : await inquireTrueMoneyTopup(cfg, topup.provider_ref);

            if (inquiry.status === 'paid') {
              const paidAmount = inquiry.paidAmount ?? Number(topup.amount);
              const confirmRes = await getPool().query(
                `SELECT public.confirm_wallet_topup($1, $2, $3, $4::jsonb) AS r`,
                [topup.id, paidAmount, topup.provider_ref, JSON.stringify(redact(inquiry.raw) ?? null)],
              );
              const payload = (confirmRes.rows[0] as { r?: { status?: string; new_balance?: number } })?.r;
              currentStatus = payload?.status ?? 'paid';
              newBalance = payload?.new_balance;
            } else if (inquiry.status === 'expired' || inquiry.status === 'failed') {
              await getPool().query(
                `UPDATE public.wallet_topups SET status = $2 WHERE id = $1 AND status = 'pending'`,
                [topup.id, inquiry.status],
              );
              currentStatus = inquiry.status;
            }
          } catch (inqErr) {
            console.warn(`[wallet] inquiry warning #${topup.id}: ${safeError(inqErr)}`);
          }
        }
      }

      if (newBalance === undefined) {
        const balRes = await getPool().query('SELECT COALESCE(wallet_balance, 0) AS bal FROM public.users WHERE id = $1', [userId]);
        newBalance = Number((balRes.rows[0] as { bal?: string })?.bal ?? 0);
      }

      res.json({
        success: true,
        status: currentStatus,
        amount: Number(topup.amount),
        new_balance: newBalance,
      });
    } catch (err) {
      console.error(`[wallet] status error: ${safeError(err)}`);
      res.status(500).json({ success: false, error: 'ไม่สามารถตรวจสอบสถานะการเติมเงินได้' });
    }
  });

  // 4. Server-to-server webhook for KBank / TrueMoney top-up confirmation
  router.post('/webhook/:provider', async (req: Request, res: Response): Promise<void> => {
    const expectedToken = env('PAYMENT_WEBHOOK_TOKEN');
    if (!expectedToken) {
      res.status(503).json({ success: false, error: 'webhook not configured' });
      return;
    }
    const ipAllowed = parseIpAllowlist(env('WEBHOOK_ALLOWED_IPS'));
    if (ipAllowed && !ipAllowed(req.ip)) {
      res.status(403).json({ success: false });
      return;
    }
    const q = req.query['token'];
    const given = typeof q === 'string' ? q : (req.get('x-webhook-token') ?? '');
    if (!tokenMatches(given, expectedToken)) {
      res.status(401).json({ success: false });
      return;
    }

    const provider = parseProvider(req.params['provider']);
    if (!provider) {
      res.status(404).json({ success: false });
      return;
    }

    res.status(200).json({ success: true, resCode: '00', resDesc: 'success' });

    const body = (req.body ?? {}) as Record<string, unknown>;
    const providerRef = String(
      body['partnerTxnUid'] ?? body['transaction_id'] ?? body['id'] ?? '',
    ).trim();
    if (!providerRef) return;

    void (async () => {
      try {
        const r = await getPool().query(
          `SELECT id, amount, provider, status, provider_ref
             FROM public.wallet_topups
            WHERE provider = $1 AND provider_ref = $2 AND status = 'pending'
            LIMIT 1`,
          [provider, providerRef],
        );
        const topup = r.rows[0] as { id: number; amount: string; provider: WalletGatewayId; provider_ref: string } | undefined;
        if (!topup) return;
        const cfg = await loadGatewayConfig(provider);
        if (!cfg || !isGatewayReady(cfg)) return;

        const inquiry =
          provider === 'kbank_qr'
            ? await inquireKBankTopup(cfg, topup.provider_ref)
            : await inquireTrueMoneyTopup(cfg, topup.provider_ref);
        if (inquiry.status === 'paid') {
          const paidAmount = inquiry.paidAmount ?? Number(topup.amount);
          await getPool().query(
            `SELECT public.confirm_wallet_topup($1, $2, $3, $4::jsonb)`,
            [topup.id, paidAmount, topup.provider_ref, JSON.stringify(redact(inquiry.raw) ?? null)],
          );
          console.log(`[wallet] topup #${topup.id} confirmed via webhook (${provider})`);
        }
      } catch (err) {
        console.error(`[wallet] webhook error (${provider}): ${safeError(err)}`);
      }
    })();
  });

  // 5. Admin: live-test and verify saved KBank / TrueMoney Token -> unlocks QR top-up immediately if valid!
  router.post('/admin/gateways/:provider/verify', requireWebAdmin, ipLimit, async (req: Request, res: Response): Promise<void> => {
    const provider = parseProvider(req.params['provider']);
    if (!provider) {
      res.status(400).json({ success: false, error: 'ผู้ให้บริการไม่ถูกต้อง' });
      return;
    }

    try {
      const cfg = await loadGatewayConfig(provider);
      if (!cfg) {
        res.status(404).json({ success: false, error: 'ไม่พบการตั้งค่าผู้ให้บริการนี้' });
        return;
      }

      const result =
        provider === 'kbank_qr'
          ? await verifyKBankToken(cfg)
          : await verifyTrueMoneyToken(cfg);

      const updated = await recordGatewayVerification(
        provider,
        result.ok,
        result.message,
        req.auth!.userId,
        true,
      );

      res.status(result.ok ? 200 : 422).json({
        success: result.ok,
        ready: updated ? isGatewayReady(updated) : false,
        status: updated?.last_check_status ?? (result.ok ? 'ready' : 'error'),
        message: result.message,
      });
    } catch (err) {
      console.error(`[wallet] verify gateway error (${provider}): ${safeError(err)}`);
      res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดขณะตรวจสอบ Token' });
    }
  });

  return router;
}
