import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTH_A, AUTH_B, ISSUER, SESSION_A, SESSION_B, StubPool, bearer, makeKeys, setEnv, signToken, startApp,
  testAuth, HS_SECRET, type RunningApp, type TestKeys,
} from './helpers.js';

/*
 * Auth middleware (src/auth.ts) through the real HTTP stack.
 * Endpoint used: GET /api/payments/config (requireAuth only, no other side effects).
 */

let keys: TestKeys;
let app: RunningApp;
let restoreEnv: () => void;

before(async () => {
  keys = await makeKeys();
});

beforeEach(() => {
  restoreEnv = setEnv({ PAYMENT_PROVIDER: 'mock' });
});

afterEach(async () => {
  await app?.close();
  restoreEnv();
});

after(() => {
  // nothing global to clean up: each test restores its own env and pool
});

describe('requireAuth: rejects missing or invalid tokens with 401', () => {
  it('no Authorization header -> 401 and no database access', async () => {
    app = await startApp({ auth: testAuth(keys) });
    const res = await fetch(`${app.base}/api/payments/config`);
    assert.equal(res.status, 401);
    const body = (await res.json()) as { success: boolean; error: string };
    assert.equal(body.success, false);
    assert.equal(body.error, 'กรุณาเข้าสู่ระบบ');
    assert.equal(app.stub.calls.length, 0);
  });

  it('non-Bearer scheme or garbage token -> 401', async () => {
    app = await startApp({ auth: testAuth(keys) });
    for (const header of ['Basic dXNlcjpwYXNz', 'Bearer', 'Bearer not-a-jwt', 'Bearer a.b.c']) {
      const res = await fetch(`${app.base}/api/payments/config`, { headers: { Authorization: header } });
      assert.equal(res.status, 401, `header: ${header}`);
    }
    assert.equal(app.stub.calls.length, 0);
  });

  it('token signed by another key -> 401', async () => {
    app = await startApp({ auth: testAuth(keys) });
    const forged = await signToken(keys, { key: keys.otherPrivateKey });
    const res = await fetch(`${app.base}/api/payments/config`, { headers: bearer(forged) });
    assert.equal(res.status, 401);
    assert.equal(app.stub.calls.length, 0);
  });

  it('expired token -> 401', async () => {
    app = await startApp({ auth: testAuth(keys) });
    const expired = await signToken(keys, { exp: Math.floor(Date.now() / 1000) - 120 });
    const res = await fetch(`${app.base}/api/payments/config`, { headers: bearer(expired) });
    assert.equal(res.status, 401);
  });

  it('wrong audience -> 401', async () => {
    app = await startApp({ auth: testAuth(keys) });
    const t = await signToken(keys, { aud: 'anon' });
    assert.equal((await fetch(`${app.base}/api/payments/config`, { headers: bearer(t) })).status, 401);
  });

  it('wrong issuer -> 401', async () => {
    app = await startApp({ auth: testAuth(keys) });
    const t = await signToken(keys, { iss: 'https://evil.example.com/auth/v1' });
    assert.equal((await fetch(`${app.base}/api/payments/config`, { headers: bearer(t) })).status, 401);
  });

  it('role other than authenticated -> 401', async () => {
    app = await startApp({ auth: testAuth(keys) });
    const t = await signToken(keys, { role: 'anon' });
    assert.equal((await fetch(`${app.base}/api/payments/config`, { headers: bearer(t) })).status, 401);
  });

  it('unsigned alg=none token -> 401', async () => {
    app = await startApp({ auth: testAuth(keys) });
    const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const t = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({
      sub: AUTH_A, role: 'authenticated', session_id: SESSION_A, aud: 'authenticated', iss: ISSUER,
      exp: Math.floor(Date.now() / 1000) + 300,
    })}.`;
    assert.equal((await fetch(`${app.base}/api/payments/config`, { headers: bearer(t) })).status, 401);
  });

  it('HS256 token when no legacy secret is configured -> 401', async () => {
    app = await startApp({ auth: testAuth(keys, false) });
    const t = await signToken(keys, { alg: 'HS256' });
    assert.equal((await fetch(`${app.base}/api/payments/config`, { headers: bearer(t) })).status, 401);
  });
});

describe('requireAuth: session must be 2FA-bound (svc_session_user)', () => {
  it('valid JWT but svc_session_user returns no row (not elevated / revoked / suspended) -> 401', async () => {
    // Session id does not match the auth user in the stub, so svc_session_user returns nothing.
    app = await startApp({ auth: testAuth(keys) });
    const t = await signToken(keys, { sub: AUTH_A, sessionId: SESSION_B });
    const res = await fetch(`${app.base}/api/payments/config`, { headers: bearer(t) });
    assert.equal(res.status, 401);
    const calls = app.stub.callsMatching('svc_session_user');
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0]?.params, [AUTH_A, SESSION_B]);
  });

  it('valid JWT with an elevated session -> 200 and the session is re-checked on every request', async () => {
    app = await startApp({ auth: testAuth(keys) });
    const t = await signToken(keys, { sub: AUTH_A, sessionId: SESSION_A });
    for (let i = 0; i < 2; i++) {
      const res = await fetch(`${app.base}/api/payments/config`, { headers: bearer(t) });
      assert.equal(res.status, 200);
      assert.deepEqual(await res.json(), { provider: 'mock', mock: false });
    }
    assert.equal(app.stub.callsMatching('svc_session_user').length, 2);
  });

  it('a token for user B cannot reuse user A session id', async () => {
    app = await startApp({ auth: testAuth(keys) });
    const t = await signToken(keys, { sub: AUTH_B, sessionId: SESSION_A });
    assert.equal((await fetch(`${app.base}/api/payments/config`, { headers: bearer(t) })).status, 401);
  });

  it('database failure is 500, not a silent 401 or 200', async () => {
    const stub = new StubPool(() => {
      throw new Error('connection refused');
    });
    app = await startApp({ auth: testAuth(keys), stub });
    const t = await signToken(keys);
    const res = await fetch(`${app.base}/api/payments/config`, { headers: bearer(t) });
    assert.equal(res.status, 500);
  });
});

describe('requireAuth: legacy HS256 fallback', () => {
  it('HS256 token signed with SUPABASE_JWT_SECRET -> 200', async () => {
    app = await startApp({ auth: testAuth(keys, true) });
    const t = await signToken(keys, { alg: 'HS256', sub: AUTH_A, sessionId: SESSION_A });
    const res = await fetch(`${app.base}/api/payments/config`, { headers: bearer(t) });
    assert.equal(res.status, 200);
  });

  it('HS256 token with the wrong secret -> 401', async () => {
    app = await startApp({ auth: testAuth(keys, true) });
    const t = await signToken(keys, {
      alg: 'HS256', key: new TextEncoder().encode(`${HS_SECRET}-wrong`), sub: AUTH_A, sessionId: SESSION_A,
    });
    assert.equal((await fetch(`${app.base}/api/payments/config`, { headers: bearer(t) })).status, 401);
  });
});
