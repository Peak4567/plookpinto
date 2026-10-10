/**
 * Backwards-compatible session API (F.1): the *shape* of `Session` and every exported function
 * signature is unchanged from the pre-V2 SecureStore-token model, so screens not yet migrated by
 * FE-2..FE-5 keep compiling and keep working in a best-effort way. Internally everything now
 * derives from the Supabase Auth session + the 2FA-elevated `get_my_profile()` RPC (B.1/B.4) —
 * there is no more hand-rolled token in SecureStore.
 *
 * Owns the module-level `Profile` cache that `AuthContext` reads/writes (exported here, not from
 * AuthContext, so this file has no React dependency and can be imported from anywhere, including
 * non-component code).
 */
import { supabase } from './supabase';
import { ApiError, callRpc } from './api/core';
import { clearPersistedCart } from '../context/CartContext';
import { purgeLegacySessionKeys, LEGACY_SECURE_STORE_KEYS } from './secureStorage';
import type { Profile } from '../types/api';

export type Session = { userId: string; username: string; userLevel: string | null };

/** Legacy SecureStore keys from the pre-Supabase-Auth model. Kept under the old export name for
 * any code still referencing it; new code should import `LEGACY_SECURE_STORE_KEYS` from
 * `./secureStorage` directly. */
export const SESSION_KEYS = LEGACY_SECURE_STORE_KEYS;
export const LEGACY_SESSION_KEYS = LEGACY_SECURE_STORE_KEYS;

let cachedProfile: Profile | null = null;

/** Current in-memory profile, if any was already loaded this process. Never triggers a fetch. */
export function getCachedProfile(): Profile | null {
  return cachedProfile;
}

/** Overwrites the in-memory profile cache (used by `AuthContext` after login/logout/refresh). */
export function setCachedProfile(profile: Profile | null): void {
  cachedProfile = profile;
}

function profileToSession(profile: Profile): Session {
  return { userId: String(profile.id), username: profile.username, userLevel: profile.level };
}

/** Fetches `get_my_profile()` and updates the cache. Returns null (and clears the cache) on any
 * failure, including the expected `NOT_AUTHENTICATED` for a non-elevated/absent session. */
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

/** Returns the current session, or null if not signed in or not 2FA-elevated (B.1 — a
 * non-elevated Supabase session is treated exactly like being signed out). Uses the cached
 * profile when available; otherwise fetches it once. */
export async function getSession(): Promise<Session | null> {
  const { data } = await supabase.auth.getSession();
  if (!data.session) {
    cachedProfile = null;
    return null;
  }
  const profile = cachedProfile ?? (await fetchProfile());
  return profile ? profileToSession(profile) : null;
}

/**
 * @deprecated No-op kept only for API compatibility with screens not yet migrated (F.1) — the
 * Supabase Auth session + server-side profile are now the source of truth, so there is nothing
 * client-supplied left to "save". Calling this simply refreshes the profile cache from the
 * server so a subsequent `getSession()` is up to date.
 */
export async function saveSession(_user?: {
  id: number | string;
  username: string;
  level?: string | null;
}): Promise<void> {
  await fetchProfile();
}

/** @deprecated No-op — level now always comes from the server-trusted profile. */
export async function setSessionLevel(_level: string): Promise<void> {
  // intentionally empty
}

/** Signs out of this device only (`scope:'local'`), clears the cached profile and the cart, and
 * purges any leftover legacy SecureStore keys. */
export async function clearSession(): Promise<void> {
  cachedProfile = null;
  try {
    await supabase.auth.signOut({ scope: 'local' });
  } catch {
    // ignore — local state below is cleared regardless
  }
  try {
    await clearPersistedCart();
  } catch {
    // ignore
  }
  await purgeLegacySessionKeys();
}

/** Signs out of every device/session for this user (`scope:'global'`) — "ออกจากระบบทุกอุปกรณ์". */
export async function signOutEverywhere(): Promise<void> {
  cachedProfile = null;
  try {
    await supabase.auth.signOut({ scope: 'global' });
  } catch {
    // ignore
  }
  try {
    await clearPersistedCart();
  } catch {
    // ignore
  }
  await purgeLegacySessionKeys();
}

/** Re-fetches the current user's level (and full profile) from the server. Same return shape as
 * the pre-V2 version: `error:true` means the fetch itself failed (not "no session"). */
export async function fetchCurrentUserLevel(): Promise<{
  session: Session | null;
  level: string | null;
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
    // NOT_AUTHENTICATED means "no elevated session" (treat like signed-out, no error banner);
    // anything else (network, Postgres, unexpected) is a real fetch failure the caller should
    // let the user retry.
    const isAuthGap = err instanceof ApiError && err.code === 'NOT_AUTHENTICATED';
    return { session: null, level: null, error: !isAuthGap };
  }
}
