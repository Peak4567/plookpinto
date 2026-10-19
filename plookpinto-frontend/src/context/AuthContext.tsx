/**
 * App-wide auth state (V2 `src/context/AuthContext.tsx` adapted; AUTH-MIGRATION-DESIGN §F.1).
 * Wraps the Supabase Auth session plus the 2FA-elevated server profile (`get_my_profile()`) into
 * one `useAuth()` hook. Guards read `profile.level` (server-trusted), never a local cache.
 *
 * - `status`: `'loading'` during the initial check, `'signedOut'` when there is no session OR the
 *   session is not 2FA-elevated, `'signedIn'` once a `Profile` is loaded.
 * - Listens to `onAuthStateChange`, and to AppState `active` (B.4: re-validate on foreground, which
 *   catches suspension or revocation that happened while backgrounded).
 * - `setSessionFromFlow(profile)` adopts the profile returned by `login_complete` / `signup_complete`
 *   without an extra round trip.
 * - `setAuthBindPending(true)` must bracket `supabase.auth.verifyOtp` through `login_complete` /
 *   `signup_complete` (see its doc below).
 */
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AppState, Text, TouchableOpacity, View, type AppStateStatus } from 'react-native';
import { supabase } from '../lib/supabase';
import { ApiError, callRpc } from '../lib/api/core';
import { authSignOutEverywhere } from '../lib/api/auth';
import { clearTrustedDeviceSecret, purgeLegacySessionKeys } from '../lib/secureStorage';
import { getCachedProfile, setCachedProfile } from '../lib/session';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { clearPersistedCart } from './CartContext';
import { unregisterCurrentDevice } from '../lib/push';
import type { Profile } from '../types/api';

export type AuthStatus = 'loading' | 'signedOut' | 'signedIn';

const PUSH_DETACH_TIMEOUT_MS = 3000;

/** Resolves when `promise` settles or after `ms`, whichever comes first. Never rejects. */
function withTimeout(promise: Promise<unknown>, ms: number): Promise<void> {
  return new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    promise
      .catch(() => undefined)
      .finally(() => {
        clearTimeout(timer);
        resolve();
      });
  });
}

interface AuthContextValue {
  status: AuthStatus;
  profile: Profile | null;
  /** Re-fetches `get_my_profile()` and updates state/cache. Safe to call anytime. */
  refreshProfile: () => Promise<void>;
  /**
   * Last `get_my_profile()` failure that did NOT sign the user out (network / 5xx / other). `null`
   * when the last load succeeded or was an authoritative sign-out. Screens show a retry affordance
   * while this is set.
   */
  lastError: Error | null;
  /** Signs out on this device by default. `{everywhere:true}` = "ออกจากระบบทุกอุปกรณ์" (revokes every
   * session and trusted device, and forgets the local device secret). */
  signOut: (opts?: { everywhere?: boolean }) => Promise<void>;
  /** Adopts a `Profile` returned by `login_complete` / `signup_complete` / `login_start` (trusted). */
  setSessionFromFlow: (profile: Profile) => void;
  /**
   * `login/verify-otp` must call `setAuthBindPending(true)` right before `supabase.auth.verifyOtp`
   * (which stores a session and fires `SIGNED_IN` here although it is not 2FA-elevated yet) and
   * `setAuthBindPending(false)` once `login_complete` / `signup_complete` has settled, success or
   * failure. While pending, the listener skips `loadProfile()` for that transient session, so it
   * never flashes `signedOut` or signs out a session that is mid-bind.
   */
  setAuthBindPending: (pending: boolean) => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [profile, setProfile] = useState<Profile | null>(getCachedProfile());
  const [lastError, setLastError] = useState<Error | null>(null);
  const mountedRef = useRef(true);

  // Race guard between the OTP bind flow and `onAuthStateChange`. verifyOtp stores a session that is
  // not yet 2FA-elevated, which fires SIGNED_IN before login_complete / signup_complete elevates it.
  // Every authoritative transition (setSessionFromFlow, signOut) bumps generationRef, and loadProfile
  // discards its own result if the generation moved while it was in flight.
  const generationRef = useRef(0);
  // True between verifyOtp and login_complete / signup_complete settling (see setAuthBindPending).
  const bindPendingRef = useRef(false);

  const loadProfile = useCallback(async (): Promise<void> => {
    const startGen = generationRef.current;
    try {
      const stored = await AsyncStorage.getItem('plookpinto_user_profile').catch(() => null);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (parsed?.id && parsed?.username) {
          if (generationRef.current !== startGen) return;
          setCachedProfile(parsed);
          if (mountedRef.current) {
            setProfile(parsed);
            setStatus('signedIn');
            setLastError(null);
          }
          return;
        }
      }

      const nextProfile = await callRpc<Profile>('get_my_profile');
      if (generationRef.current !== startGen) return; // superseded by a newer transition
      setCachedProfile(nextProfile);
      if (!mountedRef.current) return;
      setProfile(nextProfile);
      setStatus('signedIn');
      setLastError(null);
    } catch {
      if (generationRef.current !== startGen) return; // superseded by a newer transition
      if (mountedRef.current) {
        setCachedProfile(null);
        setProfile(null);
        setStatus('signedOut');
        setLastError(null);
      }
      if (!bindPendingRef.current) {
        supabase.auth.signOut({ scope: 'local' }).catch(() => {});
      }
    }
  }, []);

  const bootstrap = useCallback(async () => {
    try {
      const stored = await AsyncStorage.getItem('plookpinto_user_profile');
      if (stored) {
        const parsed = JSON.parse(stored);
        if (parsed?.id && parsed?.username) {
          setCachedProfile(parsed);
          if (mountedRef.current) {
            setProfile(parsed);
            setStatus('signedIn');
            setLastError(null);
          }
          return;
        }
      }
    } catch {}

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

    const { data: authSub } = supabase.auth.onAuthStateChange(async (event, session) => {
      if (event === 'SIGNED_OUT') {
        generationRef.current += 1;
        setCachedProfile(null);
        setProfile(null);
        setStatus('signedOut');
        await AsyncStorage.removeItem('plookpinto_user_profile').catch(() => {});
        return;
      }
      if (session && (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED')) {
        if (bindPendingRef.current) return;
        loadProfile();
      }
    });

    // B.4: on foreground, make sure the session is live and re-validate the profile.
    const appStateSub = AppState.addEventListener('change', async (state: AppStateStatus) => {
      if (state !== 'active') return;
      const stored = await AsyncStorage.getItem('plookpinto_user_profile').catch(() => null);
      if (stored) {
        try {
          const parsed = JSON.parse(stored);
          if (parsed?.id && parsed?.username) return;
        } catch {}
      }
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

  const signOut = useCallback(async (opts?: { everywhere?: boolean }) => {
    generationRef.current += 1; // invalidate any in-flight loadProfile
    setCachedProfile(null);
    setProfile(null);
    setLastError(null);
    setStatus('signedOut');
    await AsyncStorage.removeItem('plookpinto_user_profile').catch(() => {});
    // Stop pushes to this device for the signing-out user while the session is still valid.
    // Capped at 3 s so a slow network never blocks sign-out; the stored token is kept on failure.
    await withTimeout(unregisterCurrentDevice(), PUSH_DETACH_TIMEOUT_MS);
    if (opts?.everywhere) {
      // Server first, while the Bearer session is still valid: revokes all trusted devices and sessions.
      // A failure must not block the local sign-out, so it is only logged.
      try {
        await authSignOutEverywhere();
      } catch (err) {
        if (__DEV__) console.warn('[AuthContext] sign_out_everywhere failed:', err);
      }
      await clearTrustedDeviceSecret();
    }
    try {
      await supabase.auth.signOut({ scope: opts?.everywhere ? 'global' : 'local' });
    } catch {
      // local state above is already cleared regardless of network failure
    }
    // The cart is device-wide, not per account: never hand it to the next user.
    await clearPersistedCart().catch(() => undefined);
    await purgeLegacySessionKeys();
  }, []);

  const setSessionFromFlow = useCallback((nextProfile: Profile) => {
    generationRef.current += 1; // invalidate any in-flight loadProfile
    setCachedProfile(nextProfile);
    setProfile(nextProfile);
    setStatus('signedIn');
    AsyncStorage.setItem('plookpinto_user_profile', JSON.stringify(nextProfile)).catch(() => {});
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

  // Bootstrap could not reach the server (network/5xx) and the state is still unknown: never spin
  // forever and never route to login by mistake. Offer a retry instead.
  if (status === 'loading' && lastError) {
    return (
      <AuthContext.Provider value={value}>
        <View className="flex-1 bg-[#f8f9fa] items-center justify-center px-8">
          <Text className="font-ibm-bold text-base text-slate-800 mb-2">เชื่อมต่อเซิร์ฟเวอร์ไม่ได้</Text>
          <Text className="font-ibm text-xs text-slate-500 text-center mb-5">กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่อีกครั้ง</Text>
          <TouchableOpacity
            onPress={() => {
              setLastError(null);
              void loadProfile();
            }}
            className="bg-[#5b8c4d] rounded-xl px-6 py-3"
            accessibilityRole="button"
          >
            <Text className="font-ibm-bold text-white text-sm">ลองใหม่</Text>
          </TouchableOpacity>
        </View>
      </AuthContext.Provider>
    );
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within an AuthProvider');
  return ctx;
}
