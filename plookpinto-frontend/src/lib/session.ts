/**
 * Session helpers (V2 `src/lib/session.ts` adapted). The source of truth is the Supabase Auth
 * session plus the 2FA-elevated server profile (`get_my_profile()`). No token or user id is kept
 * in SecureStore any more.
 *
 * Owns the module-level profile cache that `AuthContext` reads and writes. It lives here, not in
 * AuthContext, so this file has no React dependency. Cart clearing is NOT done here; it belongs to
 * `AuthContext.signOut` (CartContext is a React module).
 */
import { supabase } from './supabase';
import { ApiError, callRpc } from './api/core';
import { authSignOutEverywhere } from './api/auth';
import { clearTrustedDeviceSecret, purgeLegacySessionKeys } from './secureStorage';
import type { Profile } from '../types/api';

export type Session = { userId: string; username: string; userLevel: Profile['level'] | null };

let cachedProfile: Profile | null = null;

/** Current in-memory profile, if one was already loaded this process. Never fetches. */
export function getCachedProfile(): Profile | null {
  return cachedProfile;
}

/** Overwrites the in-memory profile cache (used by `AuthContext`). */
export function setCachedProfile(profile: Profile | null): void {
  cachedProfile = profile;
}

function profileToSession(profile: Profile): Session {
  return { userId: String(profile.id), username: profile.username, userLevel: profile.level };
}

/** Fetches `get_my_profile()` and updates the cache. Returns null (and clears the cache) on any
 * failure, including the expected `NOT_AUTHENTICATED` for a missing or non-elevated session. */
async function fetchProfile(): Promise<Profile | null> {
  try {
    const profile = await callRpc<Profile>('get_my_profile');
    cachedProfile = profile;
    return profile;
  } catch {
    cachedProfile = null;
    return null;
  }
}

/** Current session, or null when signed out or not 2FA-elevated (a non-elevated Supabase session
 * counts as signed out). Uses the cached profile when available. */
export async function getSession(): Promise<Session | null> {
  const { data } = await supabase.auth.getSession();
  if (!data.session) {
    cachedProfile = null;
    return null;
  }
  const profile = cachedProfile ?? (await fetchProfile());
  return profile ? profileToSession(profile) : null;
}

/** Signs out of this device only (`scope:'local'`). Keeps the trusted-device secret on purpose,
 * so the next login on this device can skip the OTP (K Q2). Clears legacy keys. Never throws. */
export async function clearSession(): Promise<void> {
  cachedProfile = null;
  try {
    await supabase.auth.signOut({ scope: 'local' });
  } catch {
    // local state is cleared regardless
  }
  await purgeLegacySessionKeys();
}

/** "ออกจากระบบทุกอุปกรณ์": signs out every session (`scope:'global'`) and forgets the local
 * trusted-device secret. The server revokes all trusted devices on this action (K Q2). */
export async function signOutEverywhere(): Promise<void> {
  cachedProfile = null;
  try {
    await authSignOutEverywhere(); // server first, while the Bearer session is valid
  } catch {
    // ignore: local sign-out below still happens
  }
  try {
    await supabase.auth.signOut({ scope: 'global' });
  } catch {
    // ignore: local state is cleared below
  }
  await clearTrustedDeviceSecret();
  await purgeLegacySessionKeys();
}

/**
 * Re-fetches the current user's profile from the server. `error: true` means the fetch itself
 * failed (network, 5xx). `NOT_AUTHENTICATED` is "no elevated session", not an error.
 */
export async function fetchCurrentUserLevel(): Promise<{
  session: Session | null;
  level: Profile['level'] | null;
  error: boolean;
}> {
  const { data } = await supabase.auth.getSession();
  if (!data.session) return { session: null, level: null, error: false };

  try {
    const profile = await callRpc<Profile>('get_my_profile');
    cachedProfile = profile;
    return { session: profileToSession(profile), level: profile.level, error: false };
  } catch (err) {
    cachedProfile = null;
    const isAuthGap = err instanceof ApiError && err.code === 'NOT_AUTHENTICATED';
    return { session: null, level: null, error: !isAuthGap };
  }
}
