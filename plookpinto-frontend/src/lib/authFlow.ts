/**
 * Auth flows (`src/lib/authFlow.ts`).
 *
 * [OTP DISABLED TEMPORARILY]
 * All OTP / 2FA / step-up verification flows are commented out below.
 * Registration and login now run directly against backend `/api/auth/*` + `supabase.auth.signInWithPassword`
 * without requiring email OTP.
 */
import { supabase } from './supabase';
import { ApiError, callRpc } from './api/core';
import { PAYMENT_API_URL } from './payments';
import { ERROR_MESSAGES_TH } from './errors';
import type { Profile } from '../types/api';

/* [OTP DISABLED TEMPORARILY] Original OTP authFlow imports:
import { authLoginComplete, authLoginStart, authStepUpComplete, authChangeEmailComplete } from './api/auth';
import { getTrustedDeviceSecret, setTrustedDeviceSecret } from './secureStorage';
import type {
  AuthLoginStartOutput,
  AuthStepUpCompleteOutput,
  AuthChangeEmailCompleteOutput,
} from '../types/api';
*/

async function authBackendPost<T>(path: string, payload: Record<string, unknown>): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(`${PAYMENT_API_URL}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const body = (await res.json().catch(() => null)) as
      | (T & { success?: boolean; code?: string; error?: string })
      | null;
    if (!res.ok || !body?.success) {
      const code = body?.code || 'INTERNAL_ERROR';
      const msg = body?.error || ERROR_MESSAGES_TH[code] || 'ไม่สามารถดำเนินการได้ กรุณาลองใหม่อีกครั้ง';
      throw new ApiError(code, msg, body?.error);
    }
    return body as T;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (err instanceof Error && err.name === 'AbortError') {
      throw new ApiError('NETWORK_ERROR', 'เชื่อมต่อเซิร์ฟเวอร์ใช้เวลานานเกินไป กรุณาลองใหม่อีกครั้ง');
    }
    if (err instanceof TypeError) {
      throw new ApiError('NETWORK_ERROR', 'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้ กรุณาตรวจสอบอินเทอร์เน็ต');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Direct registration without OTP:
 * 1) Creates confirmed account + profile + legal consents via backend `/api/auth/register`
 * 2) Signs in via `supabase.auth.signInWithPassword`
 * 3) Loads and returns `get_my_profile()`
 */
export async function registerDirect(input: {
  username: string;
  email: string;
  password: string;
  accepted_terms_version: number;
  accepted_privacy_version: number;
}): Promise<Profile> {
  const created = await authBackendPost<{ success: true; user_id: number; username: string; email: string }>(
    '/auth/register',
    input,
  );

  const { error } = await supabase.auth.signInWithPassword({
    email: created.email,
    password: input.password,
  });
  if (error) {
    throw new ApiError('NOT_AUTHENTICATED', 'สมัครสมาชิกสำเร็จ แต่เข้าสู่ระบบไม่สำเร็จ กรุณาลองเข้าสู่ระบบใหม่อีกครั้ง', error.message);
  }

  return callRpc<Profile>('get_my_profile');
}

/**
 * Direct login without OTP (supports both username and email):
 * 1) Resolves identifier (username or email) to email via backend `/api/auth/resolve-email`
 * 2) Signs in via `supabase.auth.signInWithPassword`
 * 3) Loads and returns `get_my_profile()`
 */
export async function loginDirect(input: { identifier: string; password: string }): Promise<Profile> {
  const trimmed = input.identifier.trim();
  const resolved = await authBackendPost<{ success: true; email: string }>('/auth/resolve-email', {
    identifier: trimmed,
  });

  const { error } = await supabase.auth.signInWithPassword({
    email: resolved.email,
    password: input.password,
  });
  if (error) {
    throw new ApiError('INVALID_CREDENTIALS', 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง', error.message);
  }

  return callRpc<Profile>('get_my_profile');
}

/* ============================================================================
 * [OTP DISABLED TEMPORARILY] Original multi-step OTP auth flows (preserved)
 * ============================================================================

export type LoginStartResult =
  | { step: 'trusted'; profile: Profile }
  | Exclude<AuthLoginStartOutput, { step: 'trusted' }>;

export async function loginStart(input: { identifier: string; password: string }): Promise<LoginStartResult> {
  const deviceSecret = await getTrustedDeviceSecret();
  const out = await authLoginStart({
    identifier: input.identifier,
    password: input.password,
    ...(deviceSecret ? { device_secret: deviceSecret } : {}),
  });

  if (out.step === 'trusted') {
    const { error } = await supabase.auth.setSession({
      access_token: out.session.access_token,
      refresh_token: out.session.refresh_token,
    });
    if (error) {
      throw new ApiError('NOT_AUTHENTICATED', ERROR_MESSAGES_TH.NOT_AUTHENTICATED, error.message);
    }
    return { step: 'trusted', profile: out.profile };
  }
  return out;
}

export async function loginComplete(challengeId: string, deviceLabel?: string): Promise<Profile> {
  const out = await authLoginComplete({
    challenge_id: challengeId,
    ...(deviceLabel ? { device_label: deviceLabel } : {}),
  });
  if (out.device_secret) {
    try {
      await setTrustedDeviceSecret(out.device_secret);
    } catch (err) {
      if (__DEV__) console.warn('[authFlow] could not store trusted-device secret:', err);
    }
  }
  return out.profile;
}

async function verifyOtpOrThrow(params: { email: string; token: string; type: 'email' | 'email_change' }) {
  const { error } = await supabase.auth.verifyOtp(params);
  if (error) {
    throw new ApiError('OTP_INVALID', ERROR_MESSAGES_TH.OTP_INVALID, error.message);
  }
}

export async function runStepUp(input: {
  challengeId: string;
  email: string;
  otp: string;
  onOtpVerified?: () => void;
}): Promise<AuthStepUpCompleteOutput> {
  await verifyOtpOrThrow({ email: input.email, token: input.otp, type: 'email' });
  input.onOtpVerified?.();
  return authStepUpComplete({ challenge_id: input.challengeId });
}

export async function runEmailChange(input: {
  challengeId: string;
  newEmail: string;
  otp: string;
  onOtpVerified?: () => void;
}): Promise<AuthChangeEmailCompleteOutput> {
  await verifyOtpOrThrow({ email: input.newEmail, token: input.otp, type: 'email_change' });
  input.onOtpVerified?.();
  return authChangeEmailComplete({ challenge_id: input.challengeId });
}
============================================================================ */
