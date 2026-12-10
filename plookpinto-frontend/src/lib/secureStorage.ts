/**
 * Encrypted, AsyncStorage-backed implementation of the supabase-js `auth.storage` interface
 * ("LargeSecureStore" pattern, ported from V2 `src/lib/secureStorage.ts`).
 *
 * Why this shape instead of plain `expo-secure-store`: SecureStore (iOS Keychain / Android
 * Keystore) has a hard per-value size limit (~2 KB) that a full Supabase session blob can exceed.
 * So the session itself lives in AsyncStorage as AES-256-CTR ciphertext and only the per-key AES
 * key lives in SecureStore (hardware-backed where available). The ciphertext is useless without
 * the key that never leaves SecureStore.
 *
 * Also holds the 30-day "trusted device" secret (design AUTH-MIGRATION-DESIGN §K Q2). That value is
 * small, so it goes straight into SecureStore, never AsyncStorage.
 */
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { Counter, ModeOfOperation, utils } from 'aes-js';

const IS_WEB = Platform.OS === 'web';

const KEY_BYTES = 32; // AES-256
const IV_BYTES = 16; // AES-CTR counter block size

const bytesToHex = (bytes: Uint8Array): string => utils.hex.fromBytes(bytes);
const hexToBytes = (hex: string): Uint8Array => utils.hex.toBytes(hex);

/** SecureStore keys must match `[A-Za-z0-9._-]+`; sanitize arbitrary supabase-js storage keys
 * (which may contain `:` / `/`) into that charset. */
function sanitizeKeyName(key: string): string {
  return `plk_ls_${key.replace(/[^A-Za-z0-9._-]/g, '_')}`;
}

async function deleteBoth(key: string): Promise<void> {
  const secureKey = sanitizeKeyName(key);
  await Promise.all([
    AsyncStorage.removeItem(key).catch(() => undefined),
    SecureStore.deleteItemAsync(secureKey).catch(() => undefined),
  ]);
}

/**
 * supabase-js-compatible storage adapter: encrypts every value with a random, per-key AES-256
 * key before persisting it, keeping the key in SecureStore and the ciphertext in AsyncStorage.
 */
export const LargeSecureStore = {
  async getItem(key: string): Promise<string | null> {
    if (IS_WEB) {
      try {
        return await AsyncStorage.getItem(key);
      } catch {
        return null;
      }
    }
    try {
      const secureKey = sanitizeKeyName(key);
      const [keyHex, stored] = await Promise.all([
        SecureStore.getItemAsync(secureKey),
        AsyncStorage.getItem(key),
      ]);
      if (!keyHex || !stored) return null;
      if (stored.length <= IV_BYTES * 2) return null;

      const aesKey = hexToBytes(keyHex);
      const counterBytes = hexToBytes(stored.slice(0, IV_BYTES * 2));
      const cipherBytes = hexToBytes(stored.slice(IV_BYTES * 2));

      const decipher = new ModeOfOperation.ctr(aesKey, new Counter(counterBytes));
      return utils.utf8.fromBytes(decipher.decrypt(cipherBytes));
    } catch {
      // Corrupt data / missing key / decode error: treat as "not signed in" and self-heal by
      // wiping the inconsistent pair. Must never throw.
      await deleteBoth(key);
      return null;
    }
  },

  async setItem(key: string, value: string): Promise<void> {
    if (IS_WEB) {
      await AsyncStorage.setItem(key, value);
      return;
    }
    const secureKey = sanitizeKeyName(key);
    const aesKey = await Crypto.getRandomBytesAsync(KEY_BYTES);
    const counterBytes = await Crypto.getRandomBytesAsync(IV_BYTES);
    const cipher = new ModeOfOperation.ctr(aesKey, new Counter(counterBytes));
    const cipherBytes = cipher.encrypt(utils.utf8.toBytes(value));

    const payload = bytesToHex(counterBytes) + bytesToHex(cipherBytes);
    await SecureStore.setItemAsync(secureKey, bytesToHex(aesKey));
    await AsyncStorage.setItem(key, payload);
  },

  async removeItem(key: string): Promise<void> {
    if (IS_WEB) {
      await AsyncStorage.removeItem(key).catch(() => undefined);
      return;
    }
    await deleteBoth(key);
  },
};

/** Legacy SecureStore keys from the pre-Supabase-Auth session model (plaintext user id/level). */
export const LEGACY_SECURE_STORE_KEYS = ['userToken', 'username', 'userId', 'userLevel'] as const;

/** One-time cleanup of the legacy plaintext SecureStore session keys. Safe to call repeatedly;
 * never throws. */
export async function purgeLegacySessionKeys(): Promise<void> {
  if (IS_WEB) return;
  await Promise.all(
    LEGACY_SECURE_STORE_KEYS.map((k) => SecureStore.deleteItemAsync(k).catch(() => undefined))
  );
}

// ---------------------------------------------------------------------------
// Trusted device secret (AUTH-MIGRATION-DESIGN §K Q2: 30-day trusted-device window)
// ---------------------------------------------------------------------------

const TRUSTED_DEVICE_KEY = 'plk_trusted_device_secret';
const TRUSTED_DEVICE_OPTS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

/** Returns the device secret issued by `login_complete`, or null if this device has none. */
export async function getTrustedDeviceSecret(): Promise<string | null> {
  if (IS_WEB) return null;
  try {
    return await SecureStore.getItemAsync(TRUSTED_DEVICE_KEY, TRUSTED_DEVICE_OPTS);
  } catch {
    return null;
  }
}

export async function setTrustedDeviceSecret(secret: string): Promise<void> {
  if (IS_WEB) return;
  await SecureStore.setItemAsync(TRUSTED_DEVICE_KEY, secret, TRUSTED_DEVICE_OPTS);
}

/** Forgets the local device secret (used by "ออกจากระบบทุกอุปกรณ์" — the server revokes all
 * trusted devices, so the local copy is useless afterwards). Never throws. */
export async function clearTrustedDeviceSecret(): Promise<void> {
  if (IS_WEB) return;
  await SecureStore.deleteItemAsync(TRUSTED_DEVICE_KEY, TRUSTED_DEVICE_OPTS).catch(() => undefined);
}
