/**
 * Shared request/response contract types for the auth layer (AUTH-MIGRATION-DESIGN §C, §F, §K).
 * Subset of the V2 `src/types/api.ts`; consent (V3) fields are removed. Screens import from here
 * instead of redefining shapes locally.
 *
 * Naming: `<Name>Input` / `<Name>Output` for RPCs and Edge actions. Action names match the
 * `auth-flow` Edge Function `action` field.
 */

// ---------------------------------------------------------------------------
// Common
// ---------------------------------------------------------------------------

/** Machine codes shared by RPCs (SQLSTATE 28000/42501 or DETAIL) and Edge Functions. */
export type CommonErrorCode =
  | 'NOT_AUTHENTICATED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'VALIDATION_ERROR'
  | 'RATE_LIMITED'
  | 'ACCOUNT_SUSPENDED'
  | 'MAINTENANCE_MODE'
  | 'STEP_UP_REQUIRED'
  | 'INTERNAL'
  | 'UPSTREAM_ERROR';

export interface ProfileAddress {
  house_number: string | null;
  village: string | null;
  soi: string | null;
  road: string | null;
  sub_district: string | null;
  district: string | null;
  province: string | null;
  postal_code: string | null;
}

/**
 * Result of `get_my_profile()` (identity from JWT, 2FA-elevated session required).
 * Assumed shape — the server-side RPC is WP-1/WP-2; keep in sync with it.
 */
export interface Profile {
  id: number;
  username: string;
  /** `staff` = on-site pickup staff. Only admins change levels (`admin_set_user_level`). */
  level: 'user' | 'staff' | 'admin';
  status: 'active' | 'suspended';
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  phone: string | null;
  avatar_url: string | null;
  address: ProfileAddress;
  /** true when the email is a synthetic legacy address and must be replaced (add-email step). */
  legacy_needs_email: boolean;
  email_verified_at: string | null;
  /** true when the user has a payout bank account (`upsert_my_bank_account`). */
  has_bank_account: boolean;
  shop: { id: number; status: 'pending' | 'approved' | 'rejected'; shop_name: string } | null;
}

export interface AuthSessionTokens {
  access_token: string;
  refresh_token: string;
  expires_at: number;
}

/** A row of `private.trusted_devices` as shown in account settings (no secret, no hash). */
export interface TrustedDevice {
  /** uuid of the trusted-device row (`svc_trusted_device_list` device_id). */
  id: string;
  label: string | null;
  created_at: string;
  last_used_at: string | null;
  expires_at: string;
}

// ---------------------------------------------------------------------------
// Edge Function envelope (`_shared/http.ts`)
// ---------------------------------------------------------------------------

export interface EdgeOk<T> {
  ok: true;
  data: T;
}
export interface EdgeFail {
  ok: false;
  error: { code: string; message: string; extra?: Record<string, unknown> };
}
export type EdgeEnvelope<T> = EdgeOk<T> | EdgeFail;

// ---------------------------------------------------------------------------
// Edge Function `auth-flow`
// ---------------------------------------------------------------------------

/** action `register` (new account; a real email is required; OTP is then sent by the app). */
export interface AuthRegisterInput {
  username: string;
  email: string;
  password: string;
  first_name?: string;
  last_name?: string;
}
export interface AuthRegisterOutput {
  email: string;
  masked_email: string;
}

/** action `signup_complete`: called with the Bearer session from `verifyOtp({type:'email'})`. */
export interface AuthSignupCompleteOutput {
  profile: Profile;
}

/**
 * action `login_start`. `device_secret` (optional) is the trusted-device secret from secure
 * storage; the server verifies it (hash, same user, not revoked/expired) before deciding the step.
 */
export interface AuthLoginStartInput {
  identifier: string;
  password: string;
  device_secret?: string;
}
export type AuthLoginStartOutput =
  /** OTP is required (new device, expired/revoked device, after reset, step-up, ...). */
  | { step: 'otp'; challenge_id: string; email: string; masked_email: string }
  /** Legacy account without a real email: call `authAddEmail` first (design A.4). */
  | { step: 'add_email'; challenge_id: string }
  /**
   * Trusted device accepted, no OTP (WP-7b). The server already bound the session to 2FA. No
   * challenge_id. The client calls `supabase.auth.setSession(session)` and adopts `profile`.
   */
  | { step: 'trusted'; session: AuthSessionTokens; profile: Profile };

/** action `legacy_set_email` (design A.4 name; the orchestrator's "add_email" = this action). */
export interface AuthAddEmailInput {
  challenge_id: string;
  email: string;
}
export interface AuthAddEmailOutput {
  step: 'otp';
  challenge_id: string;
  email: string;
  masked_email: string;
}

/** action `resend_otp`. */
export type AuthResendOtpInput = { challenge_id: string } | { email: string; purpose: 'signup' };
export interface AuthResendOtpOutput {
  masked_email: string;
  next_allowed_at: string;
}

/**
 * action `login_complete`: called with the Bearer session from `verifyOtp` (amr must contain otp).
 * `device_secret` is optional; the server returns a NEW `device_secret` once on a successful
 * OTP login (K Q2) — store it with `setTrustedDeviceSecret`.
 */
export interface AuthLoginCompleteInput {
  challenge_id: string;
  /** Optional label for the new trusted device row (e.g. device model), max 100 chars. */
  device_label?: string;
}
export interface AuthLoginCompleteOutput {
  profile: Profile;
  /** Present when the server issued a (new) trusted-device secret. Shown once. */
  device_secret?: string;
  device_expires_at?: string;
}

/** action `recover_start` / `recover_complete` (forgot password, 2-step OTP). */
export interface AuthRecoverStartInput {
  identifier: string;
}
export interface AuthRecoverStartOutput {
  sent: true;
}
export interface AuthRecoverCompleteInput {
  identifier: string;
  code: string;
  new_password: string;
}
export interface AuthRecoverCompleteOutput {
  reset: true;
}

/**
 * action `step_up_start` (K Q6): sends an OTP to the user's email for a sensitive action.
 * `purpose` decides which action the resulting grant unlocks.
 */
export type AuthStepUpPurpose = 'bank_account' | 'change_email';
export interface AuthStepUpStartInput {
  purpose: AuthStepUpPurpose;
}
export interface AuthStepUpStartOutput {
  step: 'otp';
  challenge_id: string;
  masked_email: string;
}
/** action `step_up_complete`: called with the Bearer session from `verifyOtp` for the step-up. */
export interface AuthStepUpCompleteInput {
  challenge_id: string;
}
export interface AuthStepUpCompleteOutput {
  granted: true;
  /** ISO time when the 10-minute window ends (one-time use). */
  expires_at: string;
}

/**
 * action `change_email_start` (K Q5): requires a fresh step-up grant. OTP goes to the NEW email.
 */
export interface AuthChangeEmailStartInput {
  new_email: string;
}
export interface AuthChangeEmailStartOutput {
  step: 'otp';
  challenge_id: string;
  masked_email: string;
}
/** action `change_email_complete`: verified OTP for the new address; server notifies the old one. */
export interface AuthChangeEmailCompleteInput {
  challenge_id: string;
}
export interface AuthChangeEmailCompleteOutput {
  email: string;
}

/** action `list_devices`. */
export interface AuthListDevicesOutput {
  devices: TrustedDevice[];
}
/** action `revoke_device`. */
export interface AuthRevokeDeviceInput {
  device_id: string;
}
export interface AuthRevokeDeviceOutput {
  revoked: true;
}

/** action `sign_out_everywhere`: revokes all trusted devices and all sessions of the user. */
export interface AuthSignOutEverywhereOutput {
  signed_out: true;
}
