/**
 * Guard for buyer/seller screens (AUTH-MIGRATION-DESIGN §F.2, WP-11). Redirects to `/login` when the
 * user is signed out. `ready` is true only once a 2FA-elevated `profile` is loaded; screens should
 * wait for it before issuing identity-dependent calls. Identity is never read from SecureStore.
 */
import { useEffect } from 'react';
import { useRouter } from 'expo-router';
import { useAuth, type AuthStatus } from '../context/AuthContext';
import type { Profile } from '../types/api';

export function useRequireAuth(): { ready: boolean; status: AuthStatus; profile: Profile | null } {
  const { status, profile } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (status === 'signedOut') router.replace('/login');
  }, [status, router]);

  return { ready: status === 'signedIn' && profile !== null, status, profile };
}
