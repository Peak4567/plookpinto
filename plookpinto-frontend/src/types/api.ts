import type { OrderStatus } from '../lib/shipping';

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

/** Optional self-reported profile fields (`update_my_profile_fields`). */
export type ProfileGender = 'male' | 'female' | 'other' | 'unspecified';

/**
 * Result of `get_my_profile()` (identity from JWT, 2FA-elevated session required).
 * Keep in sync with `supabase/migrations/20261020000000_profile_fields.sql`.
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
  /** Optional self-reported fields (null = not set). Written only via `update_my_profile_fields`. */
  gender: ProfileGender | null;
  birth_date: string | null;
  bio: string | null;
  wallet_balance?: number;
  address: ProfileAddress;
  /** true when the email is a synthetic legacy address and must be replaced (add-email step). */
  legacy_needs_email: boolean;
  email_verified_at: string | null;
  /** true when the user has a payout bank account (`upsert_my_bank_account`). */
  has_bank_account: boolean;
  shop: { id: number; status: 'pending' | 'approved' | 'rejected'; shop_name: string } | null;
  /** true when terms/privacy (current versions) are not yet accepted (`get_my_profile`). */
  needs_consent?: boolean;
  /** Current terms/privacy versions the user has not accepted yet. */
  pending_consents?: PendingConsent[];
}

/** A legal document version the user still has to accept (`get_my_profile().pending_consents`). */
export interface PendingConsent {
  doc_type: 'terms' | 'privacy' | 'seller_mou';
  version: number;
  title: string;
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
  /** Required by the server (`CONSENT_REQUIRED`): current terms version the user accepted. */
  accepted_terms_version: number;
  /** Required by the server (`CONSENT_REQUIRED`): current privacy version the user accepted. */
  accepted_privacy_version: number;
}
export interface AuthRegisterOutput {
  email: string;
  masked_email: string;
}

/**
 * action `signup_complete`: called with the Bearer session from `verifyOtp({type:'email'})`.
 * The same consent versions as `register` are required and recorded here (`CONSENT_OUTDATED` = 409).
 */
export interface AuthSignupCompleteInput {
  accepted_terms_version: number;
  accepted_privacy_version: number;
}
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
export type AuthStepUpPurpose = 'bank_account' | 'change_email' | 'change_phone';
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

// ---------------------------------------------------------------------------
// Shared types for the V3 port (docs/PORT-V3-PLAN.md FE-0). Contracts follow §3.2/§3.4/§3.7;
// the backend WPs must return these shapes. Names are stable: later FE packages import from here.
// ---------------------------------------------------------------------------

/** Pickup (school) — `preview_pickup_date()` (authenticated; estimate only). */
export interface PickupPreview {
  enabled: boolean;
  pickup_date: string | null; // 'YYYY-MM-DD' (Asia/Bangkok)
  is_after_cutoff: boolean;
  order_cutoff_time: string; // 'HH:MI'
  pickup_start_time: string;
  pickup_deadline_time: string;
  location: string;
  cap_remaining: number | null;
  is_estimate: true;
}

/** Pickup (school) — `get_order_pickup(p_order_id)`. `pickup_code` is shown to the buyer/admin only (null otherwise). */
export interface OrderPickup {
  order_id: number;
  status: OrderStatus;
  pickup_date: string | null; // 'YYYY-MM-DD'
  pickup_code: string | null; // 4 digits
  buyer_arrived_at: string | null;
  location: string;
  pickup_start_time: string; // 'HH:MI'
  pickup_deadline_time: string; // 'HH:MI'
  can_mark_arrived: boolean;
  postponed_count: number;
  /** เวลาที่เจ้าหน้าที่ส่งมอบแล้ว (null = ยังไม่ส่งมอบ). ผู้ซื้อกด "ได้รับสินค้าแล้ว" ได้เมื่อมีค่านี้เท่านั้น. */
  handed_over_at?: string | null;
}

/** Pickup (school) — `mark_order_arrived(p_order_id)`. */
export interface MarkArrivedOutput {
  order_id: number;
  buyer_arrived_at: string;
}

/**
 * Pickup (staff) — `staff_handover_order(p_order_id, p_code)` success (BE-2, ASSUMED until BE-2 lands).
 * Per PORT-V3-PLAN §8.1 this only records the physical handover (`handed_over_at/by`); it does NOT
 * complete the order. The buyer's "ได้รับสินค้าแล้ว" completes it.
 */
export interface HandoverOutput {
  ok: true;
  order_id: number;
  handed_over_at: string;
  handover_seconds: number | null;
  was_unclaimed: boolean;
}

/** Coupons (§3.4 / §8.3–4). `shop` = deducted from that shop's payout; `school` = school-funded. */
export type CouponFunder = 'shop' | 'school';

/** Public settings subset used by the escrow app (`get_public_settings()` — see lib/settings.ts). */
export interface PublicFulfillment {
  /** Separate switch (§8.6), independent of `orders_paused`. Same value as `school_delivery_enabled`. */
  pickup_enabled: boolean;
  school_delivery_enabled: boolean;
  shipping_enabled: boolean;
  pickup_location: string;
  order_cutoff_time: string;
  pickup_start_time: string;
  pickup_deadline_time: string;
  pickup_reminder_minutes: number;
  pickup_max_advance_days: number;
  daily_order_cap: number | null;
  weekends_closed: boolean;
  /** Optional: วันปิดยอดอัตโนมัติของออเดอร์รับที่โรงเรียนหลังพร้อมรับ (ค่าเริ่มต้น 3 ถ้าไม่มี). */
  school_auto_close_days?: number;
}

export interface PublicLegalVersions {
  terms: number;
  privacy: number;
  seller_mou: number;
}

export interface PublicSettings {
  is_maintenance_mode: boolean;
  allow_new_registrations: boolean;
  version: PublicSettingsVersion;
  image_limit: { enabled: boolean; max_kb: number; max_dimension: number; jpeg_quality: number };
  refund_window_hours: number;
  ai_chat_enabled: boolean;
  orders_paused: boolean;
  orders_paused_message: string | null;
  coupon_valid_days: number;
  fulfillment: PublicFulfillment;
  legal: PublicLegalVersions;
  /** Optional: older backends may omit it. */
  allow_customer_reviews?: boolean;
}

export interface PublicSettingsVersion {
  latest: string | null;
  min_supported: string | null;
  store_url: string | null;
  message: string | null;
}
