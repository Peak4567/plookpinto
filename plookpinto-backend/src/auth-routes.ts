import { Router } from 'express';
import { getPool } from './db.js';
import { safeError } from './payments/util.js';

const USERNAME_RE = /^[A-Za-z0-9_.-]{3,30}$/;
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const MIN_PASSWORD_LENGTH = 8;

function toPositiveInt(raw: unknown): number | null {
  if (typeof raw !== 'number' || !Number.isSafeInteger(raw) || raw < 1) return null;
  return raw;
}

function getClientIp(reqIp: string | undefined): string | null {
  if (!reqIp) return null;
  const cleaned = reqIp.replace(/^::ffff:/, '').trim();
  return cleaned || null;
}

/**
 * Direct authentication helper routes while OTP / email confirmation is temporarily disabled.
 * - POST /api/auth/register      : creates a confirmed Supabase Auth user + public.users + consents (no SMTP/OTP).
 * - POST /api/auth/resolve-email : resolves username -> email so the client can sign in via supabase.auth.signInWithPassword.
 */
export function createAuthRouter(): Router {
  const router = Router();

  router.post('/register', async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const username = typeof body['username'] === 'string' ? body['username'].trim() : '';
    const email = typeof body['email'] === 'string' ? body['email'].trim().toLowerCase() : '';
    const password = typeof body['password'] === 'string' ? body['password'] : '';
    const termsVersion = toPositiveInt(body['accepted_terms_version']);
    const privacyVersion = toPositiveInt(body['accepted_privacy_version']);

    if (!USERNAME_RE.test(username)) {
      res.status(400).json({
        success: false,
        code: 'USERNAME_INVALID',
        error: 'ชื่อผู้ใช้ต้องเป็น a-z A-Z 0-9 _ . - ยาว 3-30 ตัวอักษร',
      });
      return;
    }
    if (!EMAIL_RE.test(email)) {
      res.status(400).json({
        success: false,
        code: 'VALIDATION_ERROR',
        error: 'รูปแบบอีเมลไม่ถูกต้อง',
      });
      return;
    }
    if (password.length < MIN_PASSWORD_LENGTH || /\s/.test(password)) {
      res.status(400).json({
        success: false,
        code: 'VALIDATION_ERROR',
        error: `รหัสผ่านต้องมีอย่างน้อย ${MIN_PASSWORD_LENGTH} ตัวอักษร และไม่มีเว้นวรรค`,
      });
      return;
    }
    if (termsVersion === null || privacyVersion === null) {
      res.status(400).json({
        success: false,
        code: 'CONSENT_REQUIRED',
        error: 'กรุณายอมรับข้อกำหนดการใช้งานและนโยบายความเป็นส่วนตัวก่อนลงทะเบียน',
      });
      return;
    }

    const client = await getPool().connect();
    try {
      await client.query('BEGIN');

      const settingsRes = await client.query<{ allow_new_registrations: boolean | null }>(
        'SELECT allow_new_registrations FROM public.system_settings WHERE id = 1',
      );
      if (settingsRes.rows[0]?.allow_new_registrations === false) {
        await client.query('ROLLBACK');
        res.status(403).json({
          success: false,
          code: 'REGISTRATION_CLOSED',
          error: 'ระบบปิดรับสมัครสมาชิกชั่วคราว',
        });
        return;
      }

      const usernameExists = await client.query(
        'SELECT 1 FROM public.users WHERE lower(username) = lower($1) LIMIT 1',
        [username],
      );
      if (usernameExists.rowCount && usernameExists.rowCount > 0) {
        await client.query('ROLLBACK');
        res.status(409).json({
          success: false,
          code: 'USERNAME_TAKEN',
          error: 'ชื่อผู้ใช้นี้ถูกใช้งานแล้ว',
        });
        return;
      }

      const emailExists = await client.query(
        `SELECT 1 FROM public.users WHERE lower(email) = $1
         UNION ALL
         SELECT 1 FROM auth.users WHERE lower(email) = $1
         LIMIT 1`,
        [email],
      );
      if (emailExists.rowCount && emailExists.rowCount > 0) {
        await client.query('ROLLBACK');
        res.status(409).json({
          success: false,
          code: 'EMAIL_TAKEN',
          error: 'อีเมลนี้ถูกใช้งานแล้ว',
        });
        return;
      }

      // Create confirmed auth.users record (fires app.on_auth_user_created -> inserts public.users)
      const insertAuth = await client.query<{ id: string }>(
        `INSERT INTO auth.users (
           id, instance_id, email, encrypted_password, email_confirmed_at,
           raw_app_meta_data, raw_user_meta_data, created_at, updated_at, role, aud,
           is_super_admin, confirmation_token, recovery_token, email_change_token_new, email_change
         ) VALUES (
           gen_random_uuid(),
           '00000000-0000-0000-0000-000000000000',
           $1,
           crypt($2, gen_salt('bf')),
           now(),
           '{"provider":"email","providers":["email"]}'::jsonb,
           jsonb_build_object('username', $3::text),
           now(),
           now(),
           'authenticated',
           'authenticated',
           false, '', '', '', ''
         )
         RETURNING id`,
        [email, password, username],
      );
      const authUserId = insertAuth.rows[0]?.id;
      if (!authUserId) {
        throw new Error('Failed to insert auth.users');
      }

      await client.query(
        `INSERT INTO auth.identities (
           id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
         ) VALUES (
           gen_random_uuid(),
           $1::uuid,
           jsonb_build_object('sub', $1::text, 'email', $2::text, 'email_verified', true),
           'email',
           $1::text,
           now(),
           now(),
           now()
         )`,
        [authUserId, email],
      );

      const userRes = await client.query<{ id: number }>(
        `UPDATE public.users
         SET signup_bound_at = now(),
             email_verified_at = coalesce(email_verified_at, now())
         WHERE auth_user_id = $1::uuid
         RETURNING id`,
        [authUserId],
      );
      const userId = userRes.rows[0]?.id;
      if (!userId) {
        throw new Error('User profile row was not created by trigger');
      }

      const consentItems = [
        { doc_type: 'terms', version: termsVersion },
        { doc_type: 'privacy', version: privacyVersion },
      ];
      await client.query(
        'SELECT public.svc_record_consents($1::int, $2::jsonb, $3::text, $4::inet, $5::text)',
        [
          userId,
          JSON.stringify(consentItems),
          'signup',
          getClientIp(req.ip),
          req.get('user-agent') ?? null,
        ],
      );

      await client.query('COMMIT');
      res.json({
        success: true,
        user_id: userId,
        username,
        email,
      });
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      const pgErr = err as { detail?: string; message?: string; code?: string };
      if (pgErr.detail === 'CONSENT_OUTDATED') {
        res.status(409).json({
          success: false,
          code: 'CONSENT_OUTDATED',
          error: pgErr.message || 'เอกสารกฎหมายมีการอัปเดต กรุณายอมรับฉบับล่าสุด',
        });
        return;
      }
      if (pgErr.message === 'USERNAME_TAKEN') {
        res.status(409).json({ success: false, code: 'USERNAME_TAKEN', error: 'ชื่อผู้ใช้นี้ถูกใช้งานแล้ว' });
        return;
      }
      if (pgErr.message === 'USERNAME_INVALID') {
        res.status(400).json({
          success: false,
          code: 'USERNAME_INVALID',
          error: 'ชื่อผู้ใช้ต้องเป็น a-z A-Z 0-9 _ . - ยาว 3-30 ตัวอักษร',
        });
        return;
      }
      if (pgErr.message === 'REGISTRATION_CLOSED') {
        res.status(403).json({ success: false, code: 'REGISTRATION_CLOSED', error: 'ระบบปิดรับสมัครสมาชิกชั่วคราว' });
        return;
      }
      if (pgErr.code === '23505') {
        res.status(409).json({
          success: false,
          code: 'EMAIL_TAKEN',
          error: 'ชื่อผู้ใช้หรืออีเมลนี้ถูกใช้งานแล้ว',
        });
        return;
      }
      console.error(`[auth] register failed: ${safeError(err)}`);
      res.status(500).json({
        success: false,
        code: 'INTERNAL_ERROR',
        error: 'ไม่สามารถสมัครสมาชิกได้ในขณะนี้ กรุณาลองใหม่อีกครั้ง',
      });
    } finally {
      client.release();
    }
  });

  router.post('/resolve-email', async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const identifier = typeof body['identifier'] === 'string' ? body['identifier'].trim() : '';
    if (!identifier) {
      res.status(400).json({
        success: false,
        code: 'VALIDATION_ERROR',
        error: 'กรุณากรอกชื่อผู้ใช้หรืออีเมล',
      });
      return;
    }

    try {
      const r = await getPool().query<{
        email: string | null;
        status: string;
        auth_user_id: string | null;
      }>(
        'SELECT email, status, auth_user_id FROM public.svc_resolve_login_identifier($1)',
        [identifier],
      );
      const row = r.rows[0];

      if (!row) {
        if (identifier.includes('@')) {
          res.json({ success: true, email: identifier.toLowerCase() });
          return;
        }
        res.status(401).json({
          success: false,
          code: 'INVALID_CREDENTIALS',
          error: 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง',
        });
        return;
      }

      if (row.status !== 'active') {
        res.status(403).json({
          success: false,
          code: 'ACCOUNT_SUSPENDED',
          error: 'บัญชีนี้ถูกระงับการใช้งาน กรุณาติดต่อผู้ดูแลระบบ',
        });
        return;
      }

      if (!row.email) {
        res.status(400).json({
          success: false,
          code: 'VALIDATION_ERROR',
          error: 'บัญชีนี้ยังไม่มีอีเมล กรุณาติดต่อผู้ดูแลระบบ',
        });
        return;
      }

      // Ensure legacy/previous unconfirmed email accounts can sign in while OTP is disabled
      if (row.auth_user_id) {
        await getPool().query(
          `UPDATE auth.users
           SET email_confirmed_at = now(), updated_at = now()
           WHERE id = $1::uuid AND email_confirmed_at IS NULL`,
          [row.auth_user_id],
        );
      }

      res.json({ success: true, email: row.email.toLowerCase() });
    } catch (err) {
      console.error(`[auth] resolve-email failed: ${safeError(err)}`);
      res.status(500).json({
        success: false,
        code: 'INTERNAL_ERROR',
        error: 'ไม่สามารถตรวจสอบบัญชีได้ในขณะนี้',
      });
    }
  });

  return router;
}
