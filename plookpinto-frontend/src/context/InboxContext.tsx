/**
 * Unread count for the in-app inbox (supabase/DESIGN-NOTIFICATIONS.md F). Mounted inside
 * ConsentGate in `app/(tabs)/_layout.tsx` (after AuthProvider, so `useAuth()` is available).
 *
 * - Only fetches while `useAuth().status === 'signedIn'`; signing out resets the count to 0.
 * - Refreshes on sign-in, on app foreground, every 60 s while the app is active, and on demand via
 *   `refresh()` (the inbox screen calls it on focus and after marking messages read).
 * - The interval and AppState listener are cleared on sign-out and on unmount.
 * - Failures keep the last known count (a flaky network must not flash the badge to 0).
 */
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { useAuth } from './AuthContext';
import { getInboxUnreadCount } from '../lib/api/inbox';

export const INBOX_POLL_INTERVAL_MS = 60_000;

interface InboxContextValue {
  unreadCount: number;
  /** Re-fetches the unread count. Resolves even on failure (the previous count is kept). */
  refresh: () => Promise<void>;
  /** Sets the count locally after a successful mark-read / mark-all (avoids a round-trip). */
  setUnreadCount: (count: number) => void;
}

const InboxContext = createContext<InboxContextValue | undefined>(undefined);

export function InboxProvider({ children }: { children: React.ReactNode }) {
  const { status } = useAuth();
  const [unreadCount, setUnreadCountState] = useState(0);
  const mountedRef = useRef(true);
  // Bumped on sign-out / unmount so a response from a previous session is discarded.
  const generationRef = useRef(0);
  const signedInRef = useRef(false);

  const setUnreadCount = useCallback((count: number) => {
    if (mountedRef.current) setUnreadCountState(Math.max(0, count));
  }, []);

  const refresh = useCallback(async (): Promise<void> => {
    if (!signedInRef.current) return;
    const gen = generationRef.current;
    try {
      const count = await getInboxUnreadCount();
      if (gen !== generationRef.current || !mountedRef.current) return;
      setUnreadCountState(Math.max(0, count));
    } catch {
      // keep the last known count; the next poll / foreground will retry
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      generationRef.current += 1;
    };
  }, []);

  useEffect(() => {
    if (status !== 'signedIn') {
      signedInRef.current = false;
      generationRef.current += 1;
      setUnreadCountState(0);
      return;
    }

    signedInRef.current = true;
    void refresh();

    const interval = setInterval(() => {
      if (AppState.currentState === 'active') void refresh();
    }, INBOX_POLL_INTERVAL_MS);

    const appStateSub = AppState.addEventListener('change', (state: AppStateStatus) => {
      if (state === 'active') void refresh();
    });

    return () => {
      clearInterval(interval);
      appStateSub.remove();
    };
  }, [status, refresh]);

  const value: InboxContextValue = { unreadCount, refresh, setUnreadCount };

  return <InboxContext.Provider value={value}>{children}</InboxContext.Provider>;
}

export function useInbox(): InboxContextValue {
  const ctx = useContext(InboxContext);
  if (!ctx) throw new Error('useInbox must be used within an InboxProvider');
  return ctx;
}
