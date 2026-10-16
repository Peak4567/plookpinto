/**
 * Thin wrappers around the `auth-flow` Edge Function (AUTH-MIGRATION-DESIGN §A.4, §K). Screens call
 * these instead of RPCs, so action names and I/O shapes live in one place (`src/types/api.ts`).
 *
 * `callEdge` unwraps the envelope and throws `ApiError`; resolve `ApiError.code` with `toThaiMessage`.
 * Consent: `register` and `signup_complete` require the current terms/privacy versions (see types).
 */
import { callEdge } from './core';
import type {
  AuthAddEmailInput,
  AuthAddEmailOutput,
  AuthChangeEmailCompleteInput,
  AuthChangeEmailCompleteOutput,
  AuthChangeEmailStartInput,
  AuthChangeEmailStartOutput,
  AuthListDevicesOutput,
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
  AuthRevokeDeviceInput,
  AuthRevokeDeviceOutput,
  AuthSignOutEverywhereOutput,
  AuthSignupCompleteInput,
  AuthSignupCompleteOutput,
  AuthStepUpCompleteInput,
  AuthStepUpCompleteOutput,
  AuthStepUpStartInput,
  AuthStepUpStartOutput,
} from '../../types/api';

const FN = 'auth-flow';

/** Creates the account (email required). The app then verifies the OTP with `verifyOtp({type:'email'})`
 * and calls `authSignupComplete` with that Bearer session. */
export function authRegister(input: AuthRegisterInput): Promise<AuthRegisterOutput> {
  return callEdge<AuthRegisterOutput>(FN, { action: 'register', ...input });
}

/** Binds the freshly verified signup session. Requires the Bearer session from `verifyOtp`. */
export function authSignupComplete(input: AuthSignupCompleteInput): Promise<AuthSignupCompleteOutput> {
  return callEdge<AuthSignupCompleteOutput>(FN, { action: 'signup_complete', ...input });
}

/**
 * Password check, then either an OTP challenge, an add-email challenge, or (with a valid
 * `device_secret`) a trusted-device session. See `AuthLoginStartOutput`.
 */
export function authLoginStart(input: AuthLoginStartInput): Promise<AuthLoginStartOutput> {
  return callEdge<AuthLoginStartOutput>(FN, { action: 'login_start', ...input });
}

/** Legacy account without a real email: sets it and sends the OTP (design A.4). */
export function authAddEmail(input: AuthAddEmailInput): Promise<AuthAddEmailOutput> {
  return callEdge<AuthAddEmailOutput>(FN, { action: 'legacy_set_email', ...input });
}

export function authResendOtp(input: AuthResendOtpInput): Promise<AuthResendOtpOutput> {
  return callEdge<AuthResendOtpOutput>(FN, { action: 'resend_otp', ...input });
}

/**
 * Binds the OTP-verified session to 2FA. Requires the Bearer session from `verifyOtp`.
 * Pass `device_secret` when the device already has one. The response may carry a new one to store.
 */
export function authLoginComplete(input: AuthLoginCompleteInput): Promise<AuthLoginCompleteOutput> {
  return callEdge<AuthLoginCompleteOutput>(FN, { action: 'login_complete', ...input });
}

export function authRecoverStart(input: AuthRecoverStartInput): Promise<AuthRecoverStartOutput> {
  return callEdge<AuthRecoverStartOutput>(FN, { action: 'recover_start', ...input });
}

export function authRecoverComplete(input: AuthRecoverCompleteInput): Promise<AuthRecoverCompleteOutput> {
  return callEdge<AuthRecoverCompleteOutput>(FN, { action: 'recover_complete', ...input });
}

/** Starts a step-up (fresh OTP) for a sensitive action (K Q6). Requires an active session. */
export function authStepUpStart(input: AuthStepUpStartInput): Promise<AuthStepUpStartOutput> {
  return callEdge<AuthStepUpStartOutput>(FN, { action: 'step_up_start', ...input });
}

/** Completes the step-up after `verifyOtp`. Requires the Bearer session from that verification. */
export function authStepUpComplete(input: AuthStepUpCompleteInput): Promise<AuthStepUpCompleteOutput> {
  return callEdge<AuthStepUpCompleteOutput>(FN, { action: 'step_up_complete', ...input });
}

/** Email change, step 1 (K Q5). Needs a fresh step-up grant; OTP goes to the NEW address. */
export function authChangeEmailStart(input: AuthChangeEmailStartInput): Promise<AuthChangeEmailStartOutput> {
  return callEdge<AuthChangeEmailStartOutput>(FN, { action: 'change_email_start', ...input });
}

/** Email change, step 2 after verifying the new-address OTP. The old address gets a notice. */
export function authChangeEmailComplete(
  input: AuthChangeEmailCompleteInput
): Promise<AuthChangeEmailCompleteOutput> {
  return callEdge<AuthChangeEmailCompleteOutput>(FN, { action: 'change_email_complete', ...input });
}

/** Trusted devices of the current user (no secrets returned). */
export function authListDevices(): Promise<AuthListDevicesOutput> {
  return callEdge<AuthListDevicesOutput>(FN, { action: 'list_devices' });
}

export function authRevokeDevice(input: AuthRevokeDeviceInput): Promise<AuthRevokeDeviceOutput> {
  return callEdge<AuthRevokeDeviceOutput>(FN, { action: 'revoke_device', ...input });
}

/**
 * Revokes every trusted device and every session of the user on the server. Call it BEFORE the
 * local `supabase.auth.signOut`, while the Bearer session is still valid.
 */
export function authSignOutEverywhere(): Promise<AuthSignOutEverywhereOutput> {
  return callEdge<AuthSignOutEverywhereOutput>(FN, { action: 'sign_out_everywhere' });
}
