/**
 * Mounted once inside AuthProvider (DESIGN-V3 E.3). Renders nothing. Responsibilities:
 * - installs the notification handlers and routes a tapped notification to a whitelisted screen;
 * - once per sign-in, silently refreshes the FCM token when the user has enabled push
 *   (`refreshPushTokenIfEnabled` itself checks the preference and permission; no prompt is shown).
 */
import { useRouter, type Href } from 'expo-router';
import { useEffect, useRef } from 'react';
import { useAuth } from '../context/AuthContext';
import { installNotificationHandlers, refreshPushTokenIfEnabled } from '../lib/push';

export function PushRegistrar() {
  const { status } = useAuth();
  const router = useRouter();
  const refreshedForSessionRef = useRef(false);

  useEffect(() => {
    return installNotificationHandlers((route) => {
      router.push(route as Href);
    });
  }, [router]);

  useEffect(() => {
    if (status !== 'signedIn') {
      refreshedForSessionRef.current = false;
      return;
    }
    if (refreshedForSessionRef.current) return;
    refreshedForSessionRef.current = true;
    void refreshPushTokenIfEnabled();
  }, [status]);

  return null;
}
