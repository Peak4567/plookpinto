/**
 * Multi-step auth flows built on `src/lib/api/auth.ts` (AUTH-MIGRATION-DESIGN §K Q2/Q5/Q6).
 * No React here. Screens and AuthContext adopt the returned profile themselves.
 *
 * Order rules the server enforces:
 *  - login:        login_start -> (trusted: setSession, done) | (otp: verifyOtp('email') then login_complete)
 *  - step-up:      step_up_start -> verifyOtp(type 'email', user's email) -> step_up_complete
 *  - email change: step_up (fresh) -> change_email_start(new_email) -> verifyOtp(type 'email_change',
 *                  NEW address) -> change_email_complete
 */
import { supabase } from './supabase';
import { ApiError } from './api/core';
import { authLoginComplete, authLoginStart, authStepUpComplete, authChangeEmailComplete } from './api/auth';
import { ERROR_MESSAGES_TH } from './errors';
import { getTrustedDeviceSecret, setTrustedDeviceSecret } from './secureStorage';
import type {
  AuthLoginStartOutput,
  AuthStepUpCompleteOutput,
  AuthChangeEmailCompleteOutput,
  Profile,
} from '../types/api';

/** Result of `loginStart`: either a finished trusted-device login, or an OTP/add-email step. */
export type LoginStartResult =
  | { step: 'trusted'; profile: Profile }
  | Exclude<AuthLoginStartOutput, { step: 'trusted' }>;

/**
 * Password login step 1. Sends the stored trusted-device secret when present. On `trusted` the
 * session is installed immediately (`setSession`). The caller then adopts `profile`
 * (`setSessionFromFlow`). Otherwise the caller continues with the OTP (see module comment).
 */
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

/**
 * Login step 2 (OTP path only), called AFTER `supabase.auth.verifyOtp` succeeded and the caller
 * has set the auth bind-pending flag. Stores the new trusted-device secret when the server issues
 * one (shown once). Returns the profile to adopt.
 */
export async function loginComplete(challengeId: string, deviceLabel?: string): Promise<Profile> {
  const out = await authLoginComplete({
    challenge_id: challengeId,
    ...(deviceLabel ? { device_label: deviceLabel } : {}),
  });
  if (out.device_secret) {
    // A SecureStore failure must not turn a successful login into a bind failure (the next login
    // simply asks for OTP again).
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

/**
 * Step-up (K Q6): verifies the OTP sent to the user's own email by `authStepUpStart`, then completes
 * the grant. The verified session replaces the current one (expected). `email` is the user's
 * `profile.email`. Retry the blocked action after this resolves.
 */
export async function runStepUp(input: {
  challengeId: string;
  email: string;
  otp: string;
  /** Called once the OTP session is established (before step_up_complete), for profile re-sync on failure. */
  onOtpVerified?: () => void;
}): Promise<AuthStepUpCompleteOutput> {
  await verifyOtpOrThrow({ email: input.email, token: input.otp, type: 'email' });
  input.onOtpVerified?.();
  return authStepUpComplete({ challenge_id: input.challengeId });
}

/**
 * Email change (K Q5), step 2: verifies the OTP sent to the NEW address by `authChangeEmailStart`,
 * then completes. The server notifies the old address. Requires a fresh step-up beforehand.
 */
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
