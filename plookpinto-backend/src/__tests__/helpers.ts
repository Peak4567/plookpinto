import { once } from 'node:events';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import type { JWTVerifyGetKey } from 'jose';
import { createApp } from '../app.js';
import type { AuthOptions } from '../auth.js';
import { resolveSessionFromDb } from '../auth.js';
import { setPool } from '../db.js';

export const ISSUER = 'https://test-project.supabase.co/auth/v1';
export const HS_SECRET = 'test-legacy-jwt-secret-0123456789abcdef';

export const AUTH_A = '11111111-1111-4111-8111-111111111111';
export const AUTH_B = '22222222-2222-4222-8222-222222222222';
export const AUTH_ADMIN = '33333333-3333-4333-8333-333333333333';
export const SESSION_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
export const SESSION_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
export const SESSION_ADMIN = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

export const USER_A = { id: 1, username: 'alice', level: 'user' };
export const USER_B = { id: 2, username: 'bob', level: 'user' };
export const USER_ADMIN = { id: 3, username: 'root', level: 'admin' };

/** Payment 12 belongs to user B; payment 13 belongs to user A. Both pending with a QR already stored. */
const PAYMENTS: Record<number, { user_id: number; provider_ref: string }> = {
  12: { user_id: USER_B.id, provider_ref: 'MOCK-12' },
  13: { user_id: USER_A.id, provider_ref: 'MOCK-13' },
};

export interface StubResult {
  rows?: unknown[];
  rowCount?: number;
}

export interface StubCall {
  sql: string;
  params: unknown[];
}

type Handler = (sql: string, params: unknown[]) => StubResult | undefined;

/** Minimal stand-in for pg.Pool: records every query and answers from a handler. */
export class StubPool {
  readonly calls: StubCall[] = [];

  constructor(private readonly handler: Handler = defaultHandler) {}

  async query(sql: string, params: unknown[] = []): Promise<{ rows: unknown[]; rowCount: number }> {
    this.calls.push({ sql, params });
    const r = this.handler(sql, params) ?? {};
    const rows = r.rows ?? [];
    return { rows, rowCount: r.rowCount ?? rows.length };
  }

  callsMatching(fragment: string): StubCall[] {
    return this.calls.filter((c) => c.sql.includes(fragment));
  }
}

export const defaultHandler: Handler = (sql, params) => {
  if (sql.includes('svc_session_user')) {
    const [sub, sid] = params as [string, string];
    const map: Record<string, { u: typeof USER_A; sid: string }> = {
      [AUTH_A]: { u: USER_A, sid: SESSION_A },
      [AUTH_B]: { u: USER_B, sid: SESSION_B },
      [AUTH_ADMIN]: { u: USER_ADMIN, sid: SESSION_ADMIN },
    };
    const hit = map[sub];
    if (!hit || hit.sid !== sid) return { rows: [] };
    return { rows: [{ user_id: hit.u.id, username: hit.u.username, level: hit.u.level }] };
  }
  if (sql.includes('FROM payments WHERE id = $1')) {
    const id = Number(params[0]);
    const p = PAYMENTS[id];
    if (!p) return { rows: [] };
    return {
      rows: [{
        id,
        user_id: p.user_id,
        amount: '100.00',
        status: 'pending',
        provider: 'mock',
        provider_ref: p.provider_ref,
        qr_payload: `MOCKQR|${id}|100.00`,
        expires_at: new Date(Date.now() + 10 * 60_000),
      }],
    };
  }
  if (sql.includes('level::text = \'admin\'')) {
    const id = Number(params[0]);
    return { rows: id === USER_ADMIN.id ? [{ '?column?': 1 }] : [] };
  }
  if (sql.includes('FROM payouts p JOIN orders o')) {
    return {
      rows: [{
        bank_code: '004', account_no: '1234567890', account_name: 'Shop, Co', amount: '250.5', reference: 'PP-0001',
      }],
    };
  }
  return { rows: [] };
};

export interface TestKeys {
  privateKey: CryptoKey;
  otherPrivateKey: CryptoKey;
  jwks: JWTVerifyGetKey;
}

export async function makeKeys(): Promise<TestKeys> {
  const { publicKey, privateKey } = await generateKeyPair('ES256', { extractable: true });
  const other = await generateKeyPair('ES256', { extractable: true });
  const jwk = await exportJWK(publicKey);
  jwk.kid = 'test-kid';
  jwk.alg = 'ES256';
  jwk.use = 'sig';
  return { privateKey, otherPrivateKey: other.privateKey, jwks: createLocalJWKSet({ keys: [jwk] }) };
}

export interface TokenOptions {
  sub?: string;
  sessionId?: string;
  role?: string;
  aud?: string;
  iss?: string;
  /** Absolute epoch seconds. Default: 15 minutes from now. */
  exp?: number;
  key?: CryptoKey | Uint8Array;
  alg?: 'ES256' | 'HS256';
}

export async function signToken(keys: TestKeys, opts: TokenOptions = {}): Promise<string> {
  const alg = opts.alg ?? 'ES256';
  const key: CryptoKey | Uint8Array = opts.key ?? (alg === 'HS256' ? new TextEncoder().encode(HS_SECRET) : keys.privateKey);
  const header = alg === 'ES256' ? { alg, kid: 'test-kid' } : { alg };
  return new SignJWT({ role: opts.role ?? 'authenticated', session_id: opts.sessionId ?? SESSION_A })
    .setProtectedHeader(header)
    .setSubject(opts.sub ?? AUTH_A)
    .setIssuer(opts.iss ?? ISSUER)
    .setAudience(opts.aud ?? 'authenticated')
    .setIssuedAt()
    .setExpirationTime(opts.exp ?? Math.floor(Date.now() / 1000) + 900)
    .sign(key);
}

export function testAuth(keys: TestKeys, withSecret = false): AuthOptions {
  const auth: AuthOptions = { issuer: ISSUER, jwks: keys.jwks, resolveSession: resolveSessionFromDb };
  if (withSecret) auth.hs256Secret = new TextEncoder().encode(HS_SECRET);
  return auth;
}

export interface RunningApp {
  base: string;
  stub: StubPool;
  close(): Promise<void>;
}

/** Starts the Express app on a random local port with a fresh stub pool. Env must be set before calling. */
export async function startApp(opts: { auth: AuthOptions; stub?: StubPool }): Promise<RunningApp> {
  const stub = opts.stub ?? new StubPool();
  setPool(stub as unknown as import('pg').Pool);
  const app = createApp({ auth: opts.auth });
  const server: Server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  return {
    base: `http://127.0.0.1:${port}`,
    stub,
    close: async () => {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      setPool(null);
    },
  };
}

const MANAGED_ENV = [
  'NODE_ENV', 'PAYMENT_PROVIDER', 'ALLOW_MOCK_PAY', 'PAYMENT_WEBHOOK_TOKEN', 'WEBHOOK_ALLOWED_IPS',
  'PUBLIC_BASE_URL', 'CORS_ORIGINS', 'TRUST_PROXY', 'PAYOUT_CSV_COLUMNS', 'DATABASE_URL',
];

/** Sets env for one test and returns a restore function. Unset keys are removed. */
export function setEnv(vars: Record<string, string | undefined>): () => void {
  const saved: Record<string, string | undefined> = {};
  for (const k of MANAGED_ENV) saved[k] = process.env[k];
  for (const [k, v] of Object.entries(vars)) saved[k] = saved[k] ?? process.env[k];
  for (const k of MANAGED_ENV) delete process.env[k];
  process.env['DATABASE_URL'] = 'postgresql://stub@localhost:5432/stub';
  process.env['NODE_ENV'] = 'test';
  for (const [k, v] of Object.entries(vars)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  return () => {
    for (const k of MANAGED_ENV) {
      const v = saved[k];
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  };
}

export const bearer = (token: string): Record<string, string> => ({ Authorization: `Bearer ${token}` });
