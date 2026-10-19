/**
 * Push-notification helpers (ported from V3 DESIGN-V3 E.3; FCM/Android only for the pilot).
 *
 * Rules:
 * - `expo-notifications` is loaded via a guarded `require` so Expo Go, web and any build without
 *   the native module never crash at import time. Every native call is also wrapped in try/catch.
 * - The app never prompts for permission on its own; `enablePush()` is called from the Settings
 *   switch only.
 * - Tokens are never logged.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { Platform } from 'react-native';
import { registerPushToken, unregisterPushToken } from './api/push';
import { isAllowedRoute } from './routes';

export type PushPermission = 'granted' | 'denied' | 'undetermined';
export interface PushState {
  supported: boolean;
  permission: PushPermission;
  enabled: boolean;
  token: string | null;
}

/** AsyncStorage key for the user's preference: 'on' | 'off' (absent = off). */
const PREF_KEY = 'plk_push_pref';
/** AsyncStorage key for the last FCM token registered from this device. */
const TOKEN_KEY = 'plk_push_token';
const CHANNEL_ID = 'default';
const CHANNEL_NAME = 'การแจ้งเตือน';

type NotificationsModule = typeof import('expo-notifications');

let notificationsModule: NotificationsModule | null | undefined;

function loadNotifications(): NotificationsModule | null {
  if (notificationsModule !== undefined) return notificationsModule;
  try {
    // Intentional guarded require (E.3): a missing native module must not crash import time.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    notificationsModule = require('expo-notifications') as NotificationsModule;
  } catch {
    notificationsModule = null;
  }
  return notificationsModule;
}

/** Android only, and not inside Expo Go (remote push is unavailable there). */
function isSupported(): boolean {
  try {
    if (Platform.OS !== 'android') return false;
    if (Constants.executionEnvironment === ExecutionEnvironment.StoreClient) return false;
    return loadNotifications() !== null;
  } catch {
    return false;
  }
}

function toPermission(status: unknown): PushPermission {
  const value = String(status);
  if (value === 'granted') return 'granted';
  if (value === 'denied') return 'denied';
  return 'undetermined';
}

function devLog(message: string): void {
  if (__DEV__) console.warn(`[push] ${message}`);
}

async function readPref(): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(PREF_KEY);
  } catch {
    return null;
  }
}

async function readToken(): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

/** Reads the device FCM token; returns null when unavailable (never throws). */
async function readDeviceToken(N: NotificationsModule): Promise<string | null> {
  try {
    const device = await N.getDevicePushTokenAsync();
    const data: unknown = device?.data;
    return typeof data === 'string' && data.length > 0 ? data : null;
  } catch {
    return null;
  }
}

/** Best-effort server-side detach of a token. Never throws. */
async function detachToken(token: string): Promise<boolean> {
  try {
    await unregisterPushToken({ p_token: token });
    return true;
  } catch {
    devLog('unregister failed');
    return false;
  }
}

/** Remembers the current token; if it changed (FCM rotation), detaches the old one first. */
async function rememberToken(token: string): Promise<void> {
  const previous = await readToken();
  if (previous && previous !== token) await detachToken(previous);
  await AsyncStorage.setItem(TOKEN_KEY, token);
}

/** Current push state for the Settings screen. Never throws. */
export async function getPushState(): Promise<PushState> {
  const supported = isSupported();
  if (!supported) {
    return { supported: false, permission: 'undetermined', enabled: false, token: null };
  }
  let permission: PushPermission = 'undetermined';
  try {
    const N = loadNotifications();
    if (N) permission = toPermission((await N.getPermissionsAsync()).status);
  } catch {
    permission = 'undetermined';
  }
  const enabled = (await readPref()) === 'on';
  const token = await readToken();
  return { supported, permission, enabled, token };
}

/**
 * Asks for permission (system prompt), creates the default channel, reads the FCM token, registers
 * it for the current user and stores the preference as 'on'.
 */
export async function enablePush(): Promise<{
  ok: boolean;
  reason?: 'UNSUPPORTED' | 'DENIED' | 'NO_TOKEN' | 'ERROR';
}> {
  if (!isSupported()) return { ok: false, reason: 'UNSUPPORTED' };
  const N = loadNotifications();
  if (!N) return { ok: false, reason: 'UNSUPPORTED' };

  try {
    const permission = await N.requestPermissionsAsync();
    if (!permission.granted) return { ok: false, reason: 'DENIED' };

    try {
      await N.setNotificationChannelAsync(CHANNEL_ID, {
        name: CHANNEL_NAME,
        importance: N.AndroidImportance.HIGH,
      });
    } catch {
      devLog('channel setup failed');
    }

    const token = await readDeviceToken(N);
    if (!token) return { ok: false, reason: 'NO_TOKEN' };

    await registerPushToken({ p_token: token, p_platform: 'android' });
    await rememberToken(token);
    await AsyncStorage.setItem(PREF_KEY, 'on');
    return { ok: true };
  } catch {
    devLog('enable failed');
    return { ok: false, reason: 'ERROR' };
  }
}

/** Detaches the stored token from the server (best effort), then stores the preference as 'off'. */
export async function disablePush(): Promise<void> {
  try {
    const token = await readToken();
    if (token) {
      const detached = await detachToken(token);
      if (detached) await AsyncStorage.removeItem(TOKEN_KEY);
    }
  } catch {
    // ignore storage errors
  }
  try {
    await AsyncStorage.setItem(PREF_KEY, 'off');
  } catch {
    // ignore storage errors
  }
}

/**
 * Silent re-registration (no permission prompt): used on sign-in / app start when the preference is
 * on and permission is already granted. The server upsert moves the token to the logged-in user.
 */
export async function refreshPushTokenIfEnabled(): Promise<void> {
  try {
    if (!isSupported()) return;
    if ((await readPref()) !== 'on') return;
    const N = loadNotifications();
    if (!N) return;
    const permission = await N.getPermissionsAsync();
    if (!permission.granted) return;
    const token = await readDeviceToken(N);
    if (!token) return;
    await registerPushToken({ p_token: token, p_platform: 'android' });
    await rememberToken(token);
  } catch {
    devLog('refresh failed');
  }
}

/**
 * Called before sign-out (while the session is still valid) so the server stops pushing to this
 * device for the signing-out user. Keeps the stored token if the call fails, and always clears the
 * per-device push preference so the next user is not auto-registered. Never throws.
 */
export async function unregisterCurrentDevice(): Promise<void> {
  try {
    const token = await readToken();
    if (token) {
      const detached = await detachToken(token);
      if (detached) await AsyncStorage.removeItem(TOKEN_KEY);
    }
  } catch {
    // best effort only
  }
  // The preference is stored per device, not per user. Clear it on sign-out so the next user who
  // signs in on this device is not silently re-registered for the previous user's preference.
  try {
    await AsyncStorage.removeItem(PREF_KEY);
  } catch {
    // ignore storage errors
  }
}

/**
 * Installs the foreground presentation handler and a tap listener. `onRoute` receives only
 * whitelisted routes from the notification's `data.route`. Returns an unsubscribe function.
 */
export function installNotificationHandlers(onRoute: (route: string) => void): () => void {
  if (!isSupported()) return () => {};
  const N = loadNotifications();
  if (!N) return () => {};

  let subscription: { remove: () => void } | null = null;
  try {
    N.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });
    subscription = N.addNotificationResponseReceivedListener((response) => {
      try {
        const route: unknown = response.notification.request.content.data?.route;
        if (typeof route === 'string' && isAllowedRoute(route)) onRoute(route);
      } catch {
        // ignore malformed payloads
      }
    });
  } catch {
    devLog('handler setup failed');
  }

  return () => {
    try {
      subscription?.remove();
    } catch {
      // ignore
    }
  };
}
