/**
 * Shared in-app route whitelist (supabase/DESIGN-NOTIFICATIONS.md B). Used by:
 * - `lib/push.ts` — a tapped push notification only opens whitelisted `data.route` values;
 * - `app/(tabs)/notification/index.tsx` — tapping an inbox message only navigates to whitelisted
 *   routes; the server validates the same list for admin input (`ROUTE_INVALID`).
 * Prefix matching mirrors the server: anything not starting with one of these prefixes is ignored.
 */

export const ALLOWED_ROUTE_PREFIXES: readonly string[] = [
  '/order/',
  '/coupons',
  '/account/',
  '/shop-rating',
  '/notification',
  '/home',
  '/promotions',
  '/review/',
  '/legal/',
  '/wallet',
];

/**
 * True when `route` is a string that starts with an allowed prefix and passes the same extra checks
 * as the server (`app.inbox_route_ok`): length ≤ 200, no whitespace, no backslash, no `..`. Never throws.
 */
export function isAllowedRoute(route: unknown): route is string {
  return (
    typeof route === 'string' &&
    route.length <= 200 &&
    !/\s/.test(route) &&
    !route.includes('\\') &&
    !route.includes('..') &&
    ALLOWED_ROUTE_PREFIXES.some((prefix) => route.startsWith(prefix))
  );
}

export interface RoutePreset {
  label: string;
  route: string;
}

/** Concrete (no-id) destinations an admin can pick for an announcement link. */
export const ANNOUNCEMENT_ROUTE_PRESETS: readonly RoutePreset[] = [
  { label: 'หน้าแรก', route: '/home' },
  { label: 'คูปองของฉัน', route: '/coupons' },
  { label: 'กระเป๋าเงิน', route: '/wallet' },
  { label: 'โปรโมชั่น', route: '/promotions' },
  { label: 'คะแนนร้านค้า (ผู้ขาย)', route: '/shop-rating' },
  { label: 'ตั้งค่าบัญชี', route: '/account/settings' },
  { label: 'ข้อกำหนดการใช้งาน', route: '/legal/terms' },
  { label: 'นโยบายความเป็นส่วนตัว', route: '/legal/privacy' },
];
