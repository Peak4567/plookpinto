/**
 * Thin wrappers around the `auth-flow` Edge Function (supabase/DESIGN-V2.md E.1, extended by
 * supabase/DESIGN-V3.md C.1). Screens under `login/*`, `register/*` call these instead of
 * `supabase.rpc('login_user'|'register_user'|…)` directly, so the action name / input shape stays
 * in one place and matches `src/types/api.ts`.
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

/**
 * V3 consent fields (C.1): the versions of terms + privacy the user ticked on the register screen.
 * The server compares them with the current versions (`CONSENT_REQUIRED` / `CONSENT_OUTDATED`).
 */
export interface AuthConsentVersions {
  accepted_terms_version: number;
  accepted_privacy_version: number;
}

export type AuthRegisterWithConsentInput = AuthRegisterInput & AuthConsentVersions;

export type AuthSignupCompleteInput = AuthConsentVersions;

export function authRegister(input: AuthRegisterWithConsentInput): Promise<AuthRegisterOutput> {
  return callEdge<AuthRegisterOutput>(FN, { action: 'register', ...input });
}

/**
 * Called with the Bearer session obtained from `supabase.auth.verifyOtp` right after signup.
 * Sends the consent versions again; the server re-validates them BEFORE binding the session.
 */
export function authSignupComplete(input: AuthSignupCompleteInput): Promise<AuthSignupCompleteOutput> {
  return callEdge<AuthSignupCompleteOutput>(FN, {
    action: 'signup_complete',
    accepted_terms_version: input.accepted_terms_version,
    accepted_privacy_version: input.accepted_privacy_version,
  });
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
