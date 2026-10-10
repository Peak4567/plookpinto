/**
 * Thin wrappers around the `auth-flow` Edge Function (supabase/DESIGN-V2.md E.1). Screens under
 * `login/*`, `register/*` call these instead of `supabase.rpc('login_user'|'register_user'|…)`
 * directly, so the action name / input shape stays in one place and matches `src/types/api.ts`.
 *
 * `callEdge` already unwraps the `{ok,data|error}` envelope and throws `ApiError` on failure
 * (see `src/lib/api/core.ts`); callers resolve `ApiError.code` to Thai text with
 * `toThaiMessage` from `src/lib/errors.ts`.
 */
import { callEdge } from './core';
import type {
  AuthLegacySetEmailInput,
  AuthLegacySetEmailOutput,
  AuthLoginCompleteInput,
  AuthLoginCompleteOutput,
  AuthLoginStartInput,
  AuthLoginStartOutput,
  AuthRecoverCompleteInput,
  AuthRecoverCompleteOutput,
  AuthRecoverStartInput,
  AuthRecoverStartOutput,
  AuthRegisterInput,
  AuthRegisterOutput,
  AuthResendOtpInput,
  AuthResendOtpOutput,
  AuthSignupCompleteOutput,
} from '../../types/api';

const FN = 'auth-flow';

export function authRegister(input: AuthRegisterInput): Promise<AuthRegisterOutput> {
  return callEdge<AuthRegisterOutput>(FN, { action: 'register', ...input });
}

/** Called with the Bearer session obtained from `supabase.auth.verifyOtp` right after signup. */
export function authSignupComplete(): Promise<AuthSignupCompleteOutput> {
  return callEdge<AuthSignupCompleteOutput>(FN, { action: 'signup_complete' });
}

export function authLoginStart(input: AuthLoginStartInput): Promise<AuthLoginStartOutput> {
  return callEdge<AuthLoginStartOutput>(FN, { action: 'login_start', ...input });
}

export function authLegacySetEmail(input: AuthLegacySetEmailInput): Promise<AuthLegacySetEmailOutput> {
  return callEdge<AuthLegacySetEmailOutput>(FN, { action: 'legacy_set_email', ...input });
}

export function authResendOtp(input: AuthResendOtpInput): Promise<AuthResendOtpOutput> {
  return callEdge<AuthResendOtpOutput>(FN, { action: 'resend_otp', ...input });
}

/** Called with the Bearer session obtained from `supabase.auth.verifyOtp` right after the login OTP. */
export function authLoginComplete(input: AuthLoginCompleteInput): Promise<AuthLoginCompleteOutput> {
  return callEdge<AuthLoginCompleteOutput>(FN, { action: 'login_complete', ...input });
}

export function authRecoverStart(input: AuthRecoverStartInput): Promise<AuthRecoverStartOutput> {
  return callEdge<AuthRecoverStartOutput>(FN, { action: 'recover_start', ...input });
}

export function authRecoverComplete(input: AuthRecoverCompleteInput): Promise<AuthRecoverCompleteOutput> {
  return callEdge<AuthRecoverCompleteOutput>(FN, { action: 'recover_complete', ...input });
}
