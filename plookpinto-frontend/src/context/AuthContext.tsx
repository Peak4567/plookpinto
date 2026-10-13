/**
 * App-wide auth state (F.1). Wraps the Supabase Auth session + the 2FA-elevated server profile
 * (`get_my_profile()`, B.1/B.4) into one `useAuth()` hook that FE-2..FE-5 screens read instead of
 * touching `supabase.auth` or `session.ts` directly.
 *
 * - `status`: `'loading'` while the initial check is in flight, `'signedOut'` when there is no
 *   Supabase session OR the session exists but isn't 2FA-elevated (both are "no access" per B.1),
 *   `'signedIn'` once a `Profile` has been loaded.
 * - Listens to `supabase.auth.onAuthStateChange` (sign-in/out/refresh from anywhere, incl. the
 *   `auth-flow` Edge Function's own session calls) and to `AppState` foreground transitions (B.4:
 *   re-validate/refresh whenever the app comes back to the foreground).
 * - `setSessionFromFlow(profile)` lets `login_complete` / `signup_complete` (FE-2) hand over the
 *   `Profile` they already received, avoiding a redundant `get_my_profile()` round-trip.
 */
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { supabase } from '../lib/supabase';
import { ApiError, callRpc } from '../lib/api/core';
import { purgeLegacySessionKeys } from '../lib/secureStorage';
import { getCachedProfile, setCachedProfile } from '../lib/session';
import { unregisterCurrentDevice } from '../lib/push';
import { clearPersistedCart } from './CartContext';
import type { Profile } from '../types/api';

export type AuthStatus = 'loading' | 'signedOut' | 'signedIn';

interface AuthContextValue {
  status: AuthStatus;
  profile: Profile | null;
  /** Re-fetches `get_my_profile()` and updates state/cache. Safe to call anytime (e.g. after the
   * user edits their profile/address). */
  refreshProfile: () => Promise<void>;
  /**
   * Last `get_my_profile()` failure that did NOT sign the user out (network / 5xx / other errors).
   * `null` when the last load succeeded or was an authoritative sign-out. Screens show a retry
   * affordance (call `refreshProfile`) while this is set.
   */
  lastError: Error | null;
  /** Signs out locally by default; pass `{everywhere:true}` for "ออกจากระบบทุกอุปกรณ์" (global
   * sign-out — revokes every session, per B.4). */
  signOut: (opts?: { everywhere?: boolean }) => Promise<void>;
  /** Adopts a `Profile` already returned by `auth-flow` (`login_complete`/`signup_complete`)
   * without an extra round-trip. */
  setSessionFromFlow: (profile: Profile) => void;
  /**
   * MUST-FIX #1: `login/verify-otp.tsx` must call `setAuthBindPending(true)` right before
   * `supabase.auth.verifyOtp(...)` (which stores a session and fires `SIGNED_IN` here even
   * though it isn't 2FA-elevated yet) and `setAuthBindPending(false)` once
   * `login_complete`/`signup_complete` has settled (success or failure). While pending, the
   * `onAuthStateChange` listener skips `loadProfile()` for that transient session so it never
   * flashes `signedOut`/auto-signs-out a session that's mid-bind.
   */
  setAuthBindPending: (pending: boolean) => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [profile, setProfile] = useState<Profile | null>(getCachedProfile());
  const [lastError, setLastError] = useState<Error | null>(null);
  const mountedRef = useRef(true);

  // Guards the race between the OTP bind flow and `onAuthStateChange` (MUST-FIX #1): verifyOtp
  // stores a (not-yet-2FA-elevated) session, which fires a `SIGNED_IN` event here *before*
  // `login_complete`/`signup_complete` has actually elevated it server-side. The listener's
  // `loadProfile()` for that session legitimately gets `NOT_AUTHENTICATED` — but if that call is
  // slow and resolves *after* `setSessionFromFlow(profile)` already applied the real, bound
  // profile, its stale `catch` would incorrectly flip the user back to signedOut. Every call that
  // represents an authoritative state transition (`setSessionFromFlow`, `signOut`) bumps
  // `generationRef`; `loadProfile` captures the generation before awaiting and discards its own
  // result if the generation moved on while it was in flight.
  const generationRef = useRef(0);
  // See `setAuthBindPending` doc on `AuthContextValue` — true while `login/verify-otp.tsx` is
  // between `verifyOtp` and `login_complete`/`signup_complete` settling.
  const bindPendingRef = useRef(false);

  const loadProfile = useCallback(async (): Promise<void> => {
    const startGen = generationRef.current;
    try {
      const nextProfile = await callRpc<Profile>('get_my_profile');
      if (generationRef.current !== startGen) return; // superseded by a newer state transition
      setCachedProfile(nextProfile);
      if (!mountedRef.current) return;
      setProfile(nextProfile);
      setStatus('signedIn');
      setLastError(null);
    } catch (err) {
      if (generationRef.current !== startGen) return; // superseded by a newer state transition
      const error = err instanceof Error ? err : new Error(String(err));
      const isAuthGap = err instanceof ApiError && err.code === 'NOT_AUTHENTICATED';

      if (!isAuthGap) {
        // Network / 5xx / other failures are NOT evidence that the user is signed out. Keep the
        // previous status + profile and expose the error so screens can offer a retry.
        if (mountedRef.current) setLastError(error);
        if (__DEV__) console.warn('[AuthContext] get_my_profile failed:', err);
        return;
      }

      // Only NOT_AUTHENTICATED (confirmed missing/revoked/unelevated session) signs the user out.
      if (mountedRef.current) setLastError(null);
      setCachedProfile(null);
      if (mountedRef.current) {
        setProfile(null);
        setStatus('signedOut');
      }
      // NICE-TO-HAVE #3: a Supabase session exists but isn't (or no longer is) 2FA-elevated and
      // no bind is in flight — don't leave a dangling local session. Skipped while
      // `bindPendingRef` is set so we never sign out the very session `login_complete` /
      // `signup_complete` is about to elevate (MUST-FIX #1).
      if (!bindPendingRef.current) {
        supabase.auth.signOut({ scope: 'local' }).catch(() => {});
      }
    }
  }, []);

  const bootstrap = useCallback(async () => {
    await purgeLegacySessionKeys();
    const { data } = await supabase.auth.getSession();
    if (!data.session) {
      setCachedProfile(null);
      if (mountedRef.current) {
        setProfile(null);
        setStatus('signedOut');
      }
      return;
    }
    await loadProfile();
  }, [loadProfile]);

  useEffect(() => {
    mountedRef.current = true;
    bootstrap();

    const { data: authSub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT' || !session) {
        generationRef.current += 1;
        setCachedProfile(null);
        setProfile(null);
        setStatus('signedOut');
        return;
      }
      if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') {
        // MUST-FIX #1: `verifyOtp` fires `SIGNED_IN` for a session that isn't 2FA-elevated yet;
        // let `login_complete`/`signup_complete` be the one to resolve this session's status.
        if (bindPendingRef.current) return;
        loadProfile();
      }
    });

    // B.4: on foreground, make sure we have a live/refreshed session and re-validate the
    // profile (catches server-side suspension or revocation that happened while backgrounded).
    const appStateSub = AppState.addEventListener('change', (state: AppStateStatus) => {
      if (state !== 'active') return;
      supabase.auth.getSession().then(({ data }) => {
        if (data.session) {
          if (bindPendingRef.current) return;
          loadProfile();
        } else if (mountedRef.current) {
          generationRef.current += 1;
          setCachedProfile(null);
          setProfile(null);
          setStatus('signedOut');
        }
      });
    });

    return () => {
      mountedRef.current = false;
      authSub.subscription.unsubscribe();
      appStateSub.remove();
    };
  }, [bootstrap, loadProfile]);

  const refreshProfile = useCallback(() => loadProfile(), [loadProfile]);
  // Note: refreshProfile resolves even on failure (error is exposed via `lastError`).

  const signOut = useCallback(async (opts?: { everywhere?: boolean }) => {
    generationRef.current += 1; // invalidate any in-flight loadProfile (MUST-FIX #1)
    setCachedProfile(null);
    setProfile(null);
    setLastError(null);
    setStatus('signedOut');
    // E.3: detach this device's push token while the session is still valid (best effort).
    // F5: race against a 3 s timeout so a slow/offline network can never block sign-out.
    try {
      await Promise.race([
        unregisterCurrentDevice(),
        new Promise<void>((resolve) => setTimeout(resolve, 3000)),
      ]);
    } catch {
      // never block sign-out on push cleanup
    }
    try {
      await supabase.auth.signOut({ scope: opts?.everywhere ? 'global' : 'local' });
    } catch {
      // local state above is already cleared regardless of network failure
    }
    try {
      await clearPersistedCart();
    } catch {
      // ignore
    }
  }, []);

  const setSessionFromFlow = useCallback((nextProfile: Profile) => {
    generationRef.current += 1; // invalidate any in-flight loadProfile (MUST-FIX #1)
    setCachedProfile(nextProfile);
    setProfile(nextProfile);
    setStatus('signedIn');
  }, []);

  const setAuthBindPending = useCallback((pending: boolean) => {
    bindPendingRef.current = pending;
    // A profile load that started before the bind must not flip the status to signed-out mid-bind.
    if (pending) generationRef.current += 1;
  }, []);

  const value: AuthContextValue = {
    status,
    profile,
    refreshProfile,
    lastError,
    signOut,
    setSessionFromFlow,
    setAuthBindPending,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within an AuthProvider');
  return ctx;
}
