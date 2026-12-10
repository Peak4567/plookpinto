import cors from 'cors';
import express from 'express';
import type { ErrorRequestHandler, Express } from 'express';
import { authOptionsFromEnv, createRequireAuth } from './auth.js';
import type { AuthOptions } from './auth.js';
import { createAuthRouter } from './auth-routes.js';
import { createPaymentRouter } from './payments/routes.js';
import { createWalletRouter } from './payments/wallet-routes.js';
import { parseIpAllowlist } from './payments/webhook-guard.js';
import { safeError } from './payments/util.js';

export interface AppOptions {
  /** Defaults to authOptionsFromEnv(). Tests inject a local JWKS and a stub session resolver. */
  auth?: AuthOptions;
}

/** TRUST_PROXY: hop count, or a proxy address/keyword such as "loopback". Needed behind Caddy for real client IPs. */
const parseTrustProxy = (raw: string): boolean | number | string => {
  if (raw === 'false') return false;
  if (raw === 'true') throw new Error('TRUST_PROXY=true is not allowed (use a hop count or "loopback")');
  if (/^\d+$/.test(raw)) return Number(raw);
  return raw;
};

/** Builds the Express app without side effects (no listen, no worker, no DB connection). */
export function createApp(options: AppOptions = {}): Express {
  const app = express();

  const trustProxy = (process.env['TRUST_PROXY'] ?? '').trim();
  if (trustProxy) app.set('trust proxy', parseTrustProxy(trustProxy));

  const origins = (process.env['CORS_ORIGINS'] ?? '')
    .split(',').map((s) => s.trim()).filter((s) => s.length > 0);
  // The native app does not need CORS. With no allowlist, no CORS headers are sent at all.
  app.use(cors({
    origin: origins.length > 0 ? origins : false,
    methods: ['GET', 'POST'],
    allowedHeaders: ['Authorization', 'Content-Type'],
  }));

  app.use(express.json({ limit: '100kb' }));

  const auth = options.auth ?? authOptionsFromEnv();
  const requireAuth = createRequireAuth(auth);
  app.use('/api/auth', createAuthRouter());
  app.use('/api/payments', createPaymentRouter({ requireAuth }));
  app.use('/api/wallet', createWalletRouter({ requireAuth, authOptions: auth }));

  // Everything else (including the removed legacy /api/* and /uploads) is a 404.
  app.use((_req, res) => {
    res.status(404).json({ success: false, error: 'ไม่พบเส้นทาง' });
  });

  const onError: ErrorRequestHandler = (err: unknown, _req, res, _next) => {
    const status = (err as { status?: unknown } | null)?.status;
    if (typeof status === 'number' && status >= 400 && status < 500) {
      res.status(status).json({
        success: false,
        error: status === 413 ? 'ข้อมูลมีขนาดใหญ่เกินไป' : 'รูปแบบข้อมูลไม่ถูกต้อง',
      });
      return;
    }
    console.error(`[server] unhandled error: ${safeError(err)}`);
    res.status(500).json({ success: false, error: 'เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์' });
  };
  app.use(onError);

  // Validate the allowlist early so a typo fails at startup rather than on the first webhook.
  parseIpAllowlist((process.env['WEBHOOK_ALLOWED_IPS'] ?? '').trim());

  return app;
}
