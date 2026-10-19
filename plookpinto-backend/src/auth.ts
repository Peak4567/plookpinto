import type { RequestHandler } from 'express';
import { decodeProtectedHeader, jwtVerify, createRemoteJWKSet } from 'jose';
import type { JWTVerifyGetKey } from 'jose';
import { getPool } from './db.js';

/*
 * Supabase JWT verification (docs/AUTH-MIGRATION-DESIGN.md §E.1).
 *  1. `Authorization: Bearer <access_token>` is required.
 *  2. The token is verified with jose: asymmetric (JWKS from SUPABASE_URL) or, when the project still
 *     signs with the legacy secret, HS256 with SUPABASE_JWT_SECRET. issuer = <SUPABASE_URL>/auth/v1,
 *     audience = 'authenticated', role = 'authenticated', session_id claim required.
 *  3. The session is resolved with svc_session_user(sub, session_id) on EVERY request. It returns nothing
 *     unless the session is 2FA-elevated, still exists in auth.sessions and the user is active, so sign-out
 *     and suspension take effect immediately even though the JWT lives for 15 minutes.
 * Failures are answered with 401 and one generic message (no oracle about which check failed).
 */

export const UNAUTHENTICATED_MESSAGE = 'กรุณาเข้าสู่ระบบ';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKEN_RE = /^[A-Za-z0-9._-]{1,8192}$/;
const ASYMMETRIC_ALGS = ['ES256', 'RS256', 'EdDSA'];

export interface AuthContext {
  userId: number;
  username: string;
  level: string;
  authUserId: string;
  sessionId: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

export interface SessionUser {
  userId: number;
  username: string;
  level: string;
}

export type SessionResolver = (authUserId: string, sessionId: string) => Promise<SessionUser | null>;

export interface AuthOptions {
  /** `<SUPABASE_URL>/auth/v1`. Empty = not configured (every request is rejected). */
  issuer: string;
  /** Verifies asymmetric tokens (ES256/RS256/EdDSA). */
  jwks?: JWTVerifyGetKey | undefined;
  /** Legacy HS256 secret (SUPABASE_JWT_SECRET). */
  hs256Secret?: Uint8Array | undefined;
  resolveSession: SessionResolver;
}

export class AuthError extends Error {}

export interface VerifiedToken {
  sub: string;
  sessionId: string;
}

export async function verifyAccessToken(token: string, opts: AuthOptions): Promise<VerifiedToken> {
  if (!TOKEN_RE.test(token)) throw new AuthError('malformed token');
  if (!opts.issuer) throw new AuthError('auth issuer not configured');

  const header = decodeProtectedHeader(token);
  const common = { issuer: opts.issuer, audience: 'authenticated' };
  let payload: Record<string, unknown>;

  if (header.alg === 'HS256') {
    if (!opts.hs256Secret) throw new AuthError('HS256 not configured');
    ({ payload } = await jwtVerify(token, opts.hs256Secret, { ...common, algorithms: ['HS256'] }));
  } else if (header.alg !== undefined && ASYMMETRIC_ALGS.includes(header.alg)) {
    if (!opts.jwks) throw new AuthError('JWKS not configured');
    ({ payload } = await jwtVerify(token, opts.jwks, { ...common, algorithms: ASYMMETRIC_ALGS }));
  } else {
    throw new AuthError('unsupported alg');
  }

  const sub = payload['sub'];
  const sessionId = payload['session_id'];
  if (payload['role'] !== 'authenticated') throw new AuthError('role is not authenticated');
  if (typeof sub !== 'string' || !UUID_RE.test(sub)) throw new AuthError('invalid sub');
  if (typeof sessionId !== 'string' || !UUID_RE.test(sessionId)) throw new AuthError('missing session_id');
  return { sub, sessionId };
}

const deny = (res: Parameters<RequestHandler>[1]): void => {
  res.status(401).json({ success: false, error: UNAUTHENTICATED_MESSAGE });
};

/** Express middleware. Sets req.auth on success; 401 on any token/session failure. DB errors go to next(err). */
export function createRequireAuth(opts: AuthOptions): RequestHandler {
  return async (req, res, next) => {
    const m = /^Bearer\s+(\S+)$/i.exec(req.get('authorization') ?? '');
    const token = m?.[1];
    if (!token) {
      deny(res);
      return;
    }

    let verified: VerifiedToken;
    try {
      verified = await verifyAccessToken(token, opts);
    } catch {
      deny(res);
      return;
    }

    const user = await opts.resolveSession(verified.sub, verified.sessionId);
    if (!user) {
      deny(res);
      return;
    }

    req.auth = {
      userId: user.userId,
      username: user.username,
      level: user.level,
      authUserId: verified.sub,
      sessionId: verified.sessionId,
    };
    next();
  };
}

/** Requires req.auth.level === 'admin'. Must run after createRequireAuth. */
export const requireAdmin: RequestHandler = (req, res, next) => {
  if (req.auth?.level !== 'admin') {
    res.status(403).json({ success: false, error: 'เฉพาะผู้ดูแลระบบเท่านั้น' });
    return;
  }
  next();
};

/** Production resolver: the single SQL check described in §B.4 / §C.2. Runs as the owner role. */
export const resolveSessionFromDb: SessionResolver = async (authUserId, sessionId) => {
  const r = await getPool().query(
    'SELECT user_id, username, level FROM public.svc_session_user($1::uuid, $2::uuid)',
    [authUserId, sessionId],
  );
  const row = r.rows[0] as { user_id: number | string; username: string; level: string } | undefined;
  if (!row) return null;
  return { userId: Number(row.user_id), username: row.username, level: row.level };
};

/** Builds the options from env. Reads env at call time (server.tsx calls this after dotenv). */
export function authOptionsFromEnv(): AuthOptions {
  const supabaseUrl = (process.env['SUPABASE_URL'] ?? '').trim().replace(/\/+$/, '');
  const secret = (process.env['SUPABASE_JWT_SECRET'] ?? '').trim();
  const issuer = supabaseUrl ? `${supabaseUrl}/auth/v1` : '';
  const opts: AuthOptions = { issuer, resolveSession: resolveSessionFromDb };
  if (issuer) {
    opts.jwks = createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`), {
      cacheMaxAge: 10 * 60_000,
      cooldownDuration: 30_000,
    });
  }
  if (secret) opts.hs256Secret = new TextEncoder().encode(secret);
  return opts;
}
