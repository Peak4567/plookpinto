import { afterEach, beforeEach, describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTH_A, AUTH_ADMIN, AUTH_B, bearer, makeKeys, setEnv, signToken, startApp, testAuth,
  type RunningApp, type TestKeys,
} from './helpers.js';

/*
 * /api/payments/* ownership, mock gate, webhook, legacy 404s, payout CSV links.
 * Payment 12 belongs to user B (bob), payment 13 belongs to user A (alice) — see helpers.ts.
 */

let keys: TestKeys;
let app: RunningApp | undefined;
let restoreEnv: () => void;

before(async () => {
  keys = await makeKeys();
});

beforeEach(() => {
  restoreEnv = setEnv({ PAYMENT_PROVIDER: 'mock', PUBLIC_BASE_URL: 'https://pay.example.test' });
});

afterEach(async () => {
  await app?.close();
  app = undefined;
  restoreEnv();
});

const json = (method: string, body: unknown, headers: Record<string, string> = {}) => ({
  method,
  headers: { 'Content-Type': 'application/json', ...headers },
  body: JSON.stringify(body),
});

describe('mock pay is disabled by default', () => {
  it('no flags: 404 even with a valid token for the payment owner', async () => {
    app = await startApp({ auth: testAuth(keys) });
    const t = await signToken(keys, { sub: AUTH_A });
    const res = await fetch(`${app.base}/api/payments/mock/13/pay`, { method: 'POST', headers: bearer(t) });
    assert.equal(res.status, 404);
    assert.equal(app.stub.callsMatching('confirm_payment').length, 0);
  });

  it('no flags: 404 without any token too (gate runs before auth)', async () => {
    app = await startApp({ auth: testAuth(keys) });
    const res = await fetch(`${app.base}/api/payments/mock/13/pay`, { method: 'POST' });
    assert.equal(res.status, 404);
  });

  it('ALLOW_MOCK_PAY=true but NODE_ENV=production -> 404', async () => {
    restoreEnv();
    restoreEnv = setEnv({ PAYMENT_PROVIDER: 'mock', ALLOW_MOCK_PAY: 'true', NODE_ENV: 'production' });
    app = await startApp({ auth: testAuth(keys) });
    const t = await signToken(keys, { sub: AUTH_A });
    const res = await fetch(`${app.base}/api/payments/mock/13/pay`, { method: 'POST', headers: bearer(t) });
    assert.equal(res.status, 404);
  });

  it('ALLOW_MOCK_PAY=true but provider is not mock -> 404', async () => {
    restoreEnv();
    restoreEnv = setEnv({ PAYMENT_PROVIDER: 'kbank-openapi', ALLOW_MOCK_PAY: 'true' });
    app = await startApp({ auth: testAuth(keys) });
    const t = await signToken(keys, { sub: AUTH_A });
    const res = await fetch(`${app.base}/api/payments/mock/13/pay`, { method: 'POST', headers: bearer(t) });
    assert.equal(res.status, 404);
  });

  it('config reports mock=false unless mock pay is actually allowed', async () => {
    app = await startApp({ auth: testAuth(keys) });
    const t = await signToken(keys, { sub: AUTH_A });
    const res = await fetch(`${app.base}/api/payments/config`, { headers: bearer(t) });
    assert.deepEqual(await res.json(), { provider: 'mock', mock: false });
  });

  it('flags on (dev): owner can pay their own mock payment', async () => {
    restoreEnv();
    restoreEnv = setEnv({ PAYMENT_PROVIDER: 'mock', ALLOW_MOCK_PAY: 'true' });
    app = await startApp({ auth: testAuth(keys) });
    const t = await signToken(keys, { sub: AUTH_A });
    const res = await fetch(`${app.base}/api/payments/mock/13/pay`, { method: 'POST', headers: bearer(t) });
    assert.equal(res.status, 200);
    assert.equal(app.stub.callsMatching('confirm_payment').length, 1);
  });
});

describe('user A cannot act on user B payment', () => {
  it('QR request for B payment with A token -> 403, nothing written', async () => {
    app = await startApp({ auth: testAuth(keys) });
    const t = await signToken(keys, { sub: AUTH_A });
    const res = await fetch(`${app.base}/api/payments/checkout/12/qr`, { method: 'POST', headers: bearer(t) });
    assert.equal(res.status, 403);
    assert.equal(app.stub.callsMatching('set_payment_qr').length, 0);
  });

  it('status request for B payment with A token -> 403, no bank inquiry or confirm', async () => {
    app = await startApp({ auth: testAuth(keys) });
    const t = await signToken(keys, { sub: AUTH_A });
    const res = await fetch(`${app.base}/api/payments/checkout/12/status`, { headers: bearer(t) });
    assert.equal(res.status, 403);
    assert.equal(app.stub.callsMatching('confirm_payment').length, 0);
  });

  it('mock pay of B payment with A token -> 403 (flags on)', async () => {
    restoreEnv();
    restoreEnv = setEnv({ PAYMENT_PROVIDER: 'mock', ALLOW_MOCK_PAY: 'true' });
    app = await startApp({ auth: testAuth(keys) });
    const t = await signToken(keys, { sub: AUTH_A });
    const res = await fetch(`${app.base}/api/payments/mock/12/pay`, { method: 'POST', headers: bearer(t) });
    assert.equal(res.status, 403);
    assert.equal(app.stub.callsMatching('confirm_payment').length, 0);
  });

  it('B owner can request the QR for B payment (positive control)', async () => {
    app = await startApp({ auth: testAuth(keys) });
    const t = await signToken(keys, { sub: AUTH_B, sessionId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' });
    const res = await fetch(`${app.base}/api/payments/checkout/12/qr`, { method: 'POST', headers: bearer(t) });
    assert.equal(res.status, 200);
    const body = (await res.json()) as { success: boolean; qr_payload: string };
    assert.equal(body.success, true);
    assert.equal(body.qr_payload, 'MOCKQR|12|100.00');
  });

  it('client-supplied user_id in body is ignored: A cannot claim B identity', async () => {
    app = await startApp({ auth: testAuth(keys) });
    const t = await signToken(keys, { sub: AUTH_A });
    // Payment 12 is B's. Body says user 1 (A). Result must still be 403 because identity comes from the JWT.
    const res = await fetch(`${app.base}/api/payments/checkout/12/qr`, json('POST', { user_id: 1 }, bearer(t)));
    assert.equal(res.status, 403);
  });

  it('client-supplied user_id in query is ignored on status', async () => {
    app = await startApp({ auth: testAuth(keys) });
    const t = await signToken(keys, { sub: AUTH_A });
    const res = await fetch(`${app.base}/api/payments/checkout/12/status?user_id=2`, { headers: bearer(t) });
    assert.equal(res.status, 403);
  });

  it('own payment with a spoofed user_id in body still works using the JWT identity', async () => {
    app = await startApp({ auth: testAuth(keys) });
    const t = await signToken(keys, { sub: AUTH_A });
    const res = await fetch(`${app.base}/api/payments/checkout/13/qr`, json('POST', { user_id: 2 }, bearer(t)));
    assert.equal(res.status, 200);
  });

  it('QR and status without a token -> 401 and no database access', async () => {
    app = await startApp({ auth: testAuth(keys) });
    const qr = await fetch(`${app.base}/api/payments/checkout/13/qr`, { method: 'POST' });
    const st = await fetch(`${app.base}/api/payments/checkout/13/status?user_id=1`);
    assert.equal(qr.status, 401);
    assert.equal(st.status, 401);
    assert.equal(app.stub.calls.length, 0);
  });
});

describe('webhook is server-to-server (token + optional IP allowlist, no Bearer)', () => {
  const hook = (provider: string, query = '', headers: Record<string, string> = {}, body: unknown = {}) =>
    fetch(`${app?.base}/api/payments/webhook/${provider}${query}`, json('POST', body, headers));

  it('without a token -> 401 (no Bearer needed, token is what matters)', async () => {
    restoreEnv();
    restoreEnv = setEnv({ PAYMENT_PROVIDER: 'mock', PAYMENT_WEBHOOK_TOKEN: 'hook-secret-123' });
    app = await startApp({ auth: testAuth(keys) });
    const res = await hook('mock');
    assert.equal(res.status, 401);
  });

  it('wrong token -> 401', async () => {
    restoreEnv();
    restoreEnv = setEnv({ PAYMENT_PROVIDER: 'mock', PAYMENT_WEBHOOK_TOKEN: 'hook-secret-123' });
    app = await startApp({ auth: testAuth(keys) });
    assert.equal((await hook('mock', '?token=nope')).status, 401);
    assert.equal((await hook('mock', '', { 'x-webhook-token': 'hook-secret-12' })).status, 401);
  });

  it('token not configured on the server -> 503 (fail closed, never open)', async () => {
    app = await startApp({ auth: testAuth(keys) });
    const res = await hook('mock', '?token=anything');
    assert.equal(res.status, 503);
  });

  it('correct token in query or header -> 200', async () => {
    restoreEnv();
    restoreEnv = setEnv({ PAYMENT_PROVIDER: 'mock', PAYMENT_WEBHOOK_TOKEN: 'hook-secret-123' });
    app = await startApp({ auth: testAuth(keys) });
    assert.equal((await hook('mock', '?token=hook-secret-123')).status, 200);
    assert.equal((await hook('mock', '', { 'x-webhook-token': 'hook-secret-123' })).status, 200);
  });

  it('unknown provider with a valid token -> 404', async () => {
    restoreEnv();
    restoreEnv = setEnv({ PAYMENT_PROVIDER: 'mock', PAYMENT_WEBHOOK_TOKEN: 'hook-secret-123' });
    app = await startApp({ auth: testAuth(keys) });
    assert.equal((await hook('nope', '?token=hook-secret-123')).status, 404);
  });

  it('IP allowlist that excludes the caller -> 403 even with the right token', async () => {
    restoreEnv();
    restoreEnv = setEnv({
      PAYMENT_PROVIDER: 'mock', PAYMENT_WEBHOOK_TOKEN: 'hook-secret-123', WEBHOOK_ALLOWED_IPS: '203.0.113.7,198.51.100.0/24',
    });
    app = await startApp({ auth: testAuth(keys) });
    assert.equal((await hook('mock', '?token=hook-secret-123')).status, 403);
  });

  it('IP allowlist that includes the caller (loopback) -> 200', async () => {
    restoreEnv();
    restoreEnv = setEnv({
      PAYMENT_PROVIDER: 'mock', PAYMENT_WEBHOOK_TOKEN: 'hook-secret-123', WEBHOOK_ALLOWED_IPS: '127.0.0.1/32',
    });
    app = await startApp({ auth: testAuth(keys) });
    assert.equal((await hook('mock', '?token=hook-secret-123')).status, 200);
  });
});

describe('legacy /api/* routes and /uploads are gone', () => {
  it('old routes answer 404 (JSON)', async () => {
    app = await startApp({ auth: testAuth(keys) });
    const paths: [string, string][] = [
      ['GET', '/api/popular-products'],
      ['POST', '/api/login'],
      ['GET', '/api/system-settings'],
      ['GET', '/api/admin/users'],
      ['GET', '/uploads/1782485603522.jpeg'],
    ];
    const base = app.base;
    for (const [method, path] of paths) {
      const res = await fetch(`${base}${path}`, { method });
      assert.equal(res.status, 404, `${method} ${path}`);
    }
  });
});

describe('payout CSV: admin-only export link and one-time download', () => {
  it('export-link without a token -> 401', async () => {
    app = await startApp({ auth: testAuth(keys) });
    const res = await fetch(`${app.base}/api/payments/admin/payouts/export-link`, json('POST', { status: 'pending' }));
    assert.equal(res.status, 401);
  });

  it('export-link by a non-admin -> 403', async () => {
    app = await startApp({ auth: testAuth(keys) });
    const t = await signToken(keys, { sub: AUTH_A });
    const res = await fetch(`${app.base}/api/payments/admin/payouts/export-link`, json('POST', { status: 'pending' }, bearer(t)));
    assert.equal(res.status, 403);
    assert.equal(app.stub.callsMatching('svc_write_audit').length, 0);
  });

  it('invalid status -> 400', async () => {
    app = await startApp({ auth: testAuth(keys) });
    const t = await signToken(keys, { sub: AUTH_ADMIN, sessionId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' });
    const res = await fetch(`${app.base}/api/payments/admin/payouts/export-link`, json('POST', { status: "pending' OR 1=1" }, bearer(t)));
    assert.equal(res.status, 400);
  });

  it('admin gets a one-time URL, the action is audited, and the CSV downloads once', async () => {
    app = await startApp({ auth: testAuth(keys) });
    const t = await signToken(keys, { sub: AUTH_ADMIN, sessionId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' });
    const linkRes = await fetch(`${app.base}/api/payments/admin/payouts/export-link`, json('POST', { status: 'pending' }, bearer(t)));
    assert.equal(linkRes.status, 200);
    const link = (await linkRes.json()) as { url: string };
    assert.match(link.url, /^https:\/\/pay\.example\.test\/api\/payments\/admin\/payouts\/export\.csv\?t=[A-Za-z0-9_-]{43}$/);
    assert.equal(app.stub.callsMatching('svc_write_audit').length, 1);

    // The link carries PUBLIC_BASE_URL (a fake host in tests); send the request to the local server instead.
    const localUrl = link.url.replace('https://pay.example.test', app.base);
    const csv = await fetch(localUrl);
    assert.equal(csv.status, 200);
    assert.match(csv.headers.get('content-type') ?? '', /text\/csv/);
    // Read raw bytes: fetch's text() strips a leading BOM, which would hide the thing we want to check.
    const bytes = Buffer.from(await csv.arrayBuffer());
    assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'UTF-8 BOM');
    const text = bytes.toString('utf8');
    assert.match(text, /^﻿bank_code,account_no,account_name,amount,reference\r\n/);
    assert.match(text, /004,1234567890,"Shop, Co",250\.50,PP-0001/);
    assert.equal(app.stub.callsMatching('svc_write_audit').length, 2, 'download is audited too');

    const again = await fetch(localUrl);
    assert.equal(again.status, 401, 'token is single use');
  });

  it('a made-up token -> 401', async () => {
    app = await startApp({ auth: testAuth(keys) });
    const res = await fetch(`${app.base}/api/payments/admin/payouts/export.csv?t=not-a-real-token`);
    assert.equal(res.status, 401);
  });

  it('no PUBLIC_BASE_URL -> 503 (never build links from the Host header)', async () => {
    restoreEnv();
    restoreEnv = setEnv({ PAYMENT_PROVIDER: 'mock' });
    app = await startApp({ auth: testAuth(keys) });
    const t = await signToken(keys, { sub: AUTH_ADMIN, sessionId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' });
    const res = await fetch(`${app.base}/api/payments/admin/payouts/export-link`, json('POST', { status: 'pending' }, bearer(t)));
    assert.equal(res.status, 503);
  });
});
