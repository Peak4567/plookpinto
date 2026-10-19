/**
 * Typed wrappers for push-token RPCs (BE-7 `20261018000500_push_outbox.sql`). Pilot is Android/FCM
 * only. Input keys are the SQL parameter names (`p_*`).
 */
import { callRpc } from './core';

export type PushPlatform = 'android' | 'ios';

export interface RegisterPushTokenInput {
  /** 20..4096 chars, no whitespace (`TOKEN_INVALID` otherwise). */
  p_token: string;
  p_platform: PushPlatform;
}
export interface RegisterPushTokenOutput {
  registered: true;
}

export interface UnregisterPushTokenInput {
  /** Only the caller's own row is removed. */
  p_token: string;
}
export interface UnregisterPushTokenOutput {
  removed: boolean;
}

export function registerPushToken(input: RegisterPushTokenInput): Promise<RegisterPushTokenOutput> {
  return callRpc<RegisterPushTokenOutput>('register_push_token', { ...input });
}

export function unregisterPushToken(input: UnregisterPushTokenInput): Promise<UnregisterPushTokenOutput> {
  return callRpc<UnregisterPushTokenOutput>('unregister_push_token', { ...input });
}
