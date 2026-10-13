/**
 * Blocks the app behind the re-accept screen when the signed-in user has pending legal consents
 * (DESIGN-V3 E.3, section 'Consent' in A.2). Server-side enforcement exists independently
 * (create_order_v2, submit_shop_application, ...). Mounted inside AppUpdateGate in `_layout.tsx`.
 *
 * Always renders `children` (the navigator stays mounted, no `<Redirect>` replacing it). When
 * consent is pending, navigation to `/legal/accept` is pushed via `router.replace` in an effect
 * once the root navigator is ready.
 */
import React, { useEffect } from 'react';
import { useRootNavigationState, usePathname, useRouter, type Href } from 'expo-router';
import { useAuth } from '../context/AuthContext';

/** Paths that stay reachable while consent is pending. */
const EXEMPT_PREFIXES = ['/legal', '/login', '/register'];

export function ConsentGate({ children }: { children: React.ReactNode }) {
  const { status, profile } = useAuth();
  const path = usePathname();
  const router = useRouter();
  const navigationReady = useRootNavigationState()?.key != null;

  const needsConsent = status === 'signedIn' && profile?.needs_consent === true;
  const isExempt = EXEMPT_PREFIXES.some((prefix) => path.startsWith(prefix));
  const shouldRedirect = needsConsent && !isExempt;

  useEffect(() => {
    if (!navigationReady || !shouldRedirect) return;
    router.replace('/legal/accept' as Href);
  }, [navigationReady, shouldRedirect, router]);

  return <>{children}</>;
}
