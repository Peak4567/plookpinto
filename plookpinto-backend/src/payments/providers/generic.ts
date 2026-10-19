import type { CollectProvider } from '../types.js';
import { mapInquiry, parseWebhookFields } from '../status-map.js';
import type { HttpOptions } from '../util.js';
import {
  env, getPath, httpRequest, money2, requireEnv, str, ProviderNotConfiguredError,
} from '../util.js';

export interface GenericConfig {
  id: string;
  prefix: string;
  required: string[];
  defaultBase: string;
  defaultTokenPath: string;
  defaultQrPath: string;
}

const fill = (tpl: string, vars: Record<string, string>): string =>
  tpl.replace(/\{(\w+)\}/g, (_m, k: string) => vars[k] ?? '');

/**
 * Config-driven OAuth2 (client credentials) QR collection adapter used for banks whose
 * endpoints/fields are login-gated (Krungsri, BBL). EVERYTHING here is UNCONFIRMED and
 * configurable via env: <P>_BASE_URL, <P>_TOKEN_PATH, <P>_QR_CREATE_PATH, <P>_QR_CREATE_BODY (JSON
 * template with {paymentId} {amount} {ref} {reference} {expiresAt}), <P>_QR_PAYLOAD_PATH,
 * <P>_INQUIRY_PATH ({ref}), <P>_INQUIRY_METHOD, <P>_INQUIRY_BODY, and the <P>_INQ_* status mapping.
 */
export const makeGenericProvider = (cfg: GenericConfig): CollectProvider => {
  const P = cfg.prefix;
  const base = (): string => env(`${P}_BASE_URL`, cfg.defaultBase).replace(/\/+$/, '');
  let token: { value: string; expiresAt: number } | null = null;

  const getToken = async (): Promise<string> => {
    if (token && token.expiresAt > Date.now() + 60_000) return token.value;
    const e = requireEnv(cfg.id, cfg.required);
    const basic = Buffer.from(`${e[`${P}_CLIENT_ID`]}:${e[`${P}_CLIENT_SECRET`]}`).toString('base64');
    const res = await httpRequest(`${base()}${env(`${P}_TOKEN_PATH`, cfg.defaultTokenPath)}`, {
      method: 'POST',
      headers: { authorization: `Basic ${basic}`, 'content-type': 'application/x-www-form-urlencoded' },
      body: 'grant_type=client_credentials',
    });
    const access = str(getPath(res.json, 'access_token'));
    if (res.status !== 200 || !access) throw new Error(`${cfg.id} token request failed (HTTP ${res.status})`);
    const ttl = Number(getPath(res.json, 'expires_in')) || 1800;
    token = { value: access, expiresAt: Date.now() + ttl * 1000 };
    return access;
  };

  const call = async (method: string, path: string, body?: string) => {
    const t = await getToken();
    const opts: HttpOptions = {
      method,
      headers: { authorization: `Bearer ${t}`, 'content-type': 'application/json' },
    };
    if (body !== undefined) opts.body = body;
    return httpRequest(`${base()}${path}`, opts);
  };

  const refFor = (paymentId: number): string => {
    const suffix = Math.floor(Date.now() / 1000).toString(36).slice(-6).toUpperCase().padStart(6, '0');
    return `PP${String(paymentId).padStart(7, '0')}${suffix}`;
  };

  return {
    id: cfg.id,

    async createPayment({ paymentId, amount, reference, expiresAt }) {
      requireEnv(cfg.id, cfg.required);
      const tpl = env(
        `${P}_QR_CREATE_BODY`,
        '{"amount":"{amount}","currency":"THB","reference1":"{ref}","reference2":"{paymentId}"}',
      );
      const ref = refFor(paymentId);
      const body = fill(tpl, {
        paymentId: String(paymentId),
        amount: money2(amount),
        ref,
        reference: reference.replace(/[^A-Za-z0-9]/g, ''),
        expiresAt: expiresAt.toISOString(),
      });
      try {
        JSON.parse(body);
      } catch {
        throw new Error(`${cfg.id}: ${P}_QR_CREATE_BODY is not valid JSON after substitution`);
      }
      const res = await call('POST', env(`${P}_QR_CREATE_PATH`, cfg.defaultQrPath), body);
      const qr = str(getPath(res.json, env(`${P}_QR_PAYLOAD_PATH`, 'qrCode')));
      if (res.status >= 300 || !qr) throw new Error(`${cfg.id} QR create failed (HTTP ${res.status})`);
      return { providerRef: ref, qrPayload: qr, raw: res.json };
    },

    async getPaymentStatus(providerRef) {
      const rawPath = env(`${P}_INQUIRY_PATH`);
      if (!rawPath) throw new ProviderNotConfiguredError(cfg.id, [`${P}_INQUIRY_PATH`]);
      const path = fill(rawPath, { ref: encodeURIComponent(providerRef) });
      const method = env(`${P}_INQUIRY_METHOD`, 'GET').toUpperCase();
      const tpl = env(`${P}_INQUIRY_BODY`);
      const body = method === 'GET' || !tpl ? undefined : fill(tpl, { ref: providerRef });
      const res = await call(method, path, body);
      if (res.status >= 500) throw new Error(`${cfg.id} inquiry failed (HTTP ${res.status})`);
      const mapped = mapInquiry(P, res.json, {
        statusPath: 'status',
        paidValues: 'PAID,SUCCESS',
        failedValues: 'FAILED',
        expiredValues: 'EXPIRED',
        amountPath: 'amount',
      });
      return { ...mapped, raw: res.json };
    },

    parseWebhook(_headers, webhookBody) {
      return parseWebhookFields(P, webhookBody, { refPath: 'reference1', paymentIdPath: 'reference2' });
    },
  };
};
