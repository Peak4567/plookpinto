/**
 * Encrypted, AsyncStorage-backed implementation of the supabase-js `auth.storage` interface
 * ("LargeSecureStore" pattern — see supabase/DESIGN-V2.md section B.5).
 *
 * Why this shape instead of plain `expo-secure-store`: SecureStore (iOS Keychain / Android
 * Keystore) has a hard per-value size limit (~2 KB) that a full Supabase session blob (access +
 * refresh token + metadata) can exceed. So the *session itself* lives in AsyncStorage (unlimited
 * size, but NOT encrypted at rest on either platform) and only a small, fixed-size AES-256 key
 * lives in SecureStore (hardware-backed on supported devices). Every value written through this
 * store therefore ends up as ciphertext in AsyncStorage, decryptable only with the matching key
 * that never leaves SecureStore.
 *
 * Why `expo-crypto` + `aes-js` and not a native crypto library: both are pure JS / Expo-module
 * based with no extra native linking beyond what Expo already provides, so this works unmodified
 * in Expo Go *and* in release builds (no custom native module, no config plugin beyond the ones
 * already present). `expo-crypto`'s `getRandomBytesAsync` gives us a CSPRNG-backed key and IV.
 * `aes-js` is a small, dependency-free, pure-JS AES implementation (no native bindings, so it
 * can't break on a given RN/Hermes version) — acceptable here because the cost of encrypting a
 * ~1-2 KB session blob with a software AES-CTR stream cipher on each refresh is negligible, and
 * the real security boundary is "the AES key is hardware-backed and the ciphertext is useless
 * without it", not raw cipher throughput. If a future audit wants a faster or audited-native
 * implementation, this file is the only place that needs to change (the public interface below
 * is what callers depend on).
 */
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Counter, ModeOfOperation, utils } from 'aes-js';

const KEY_BYTES = 32; // AES-256
const IV_BYTES = 16; // AES-CTR counter block size

const bytesToHex = (bytes: Uint8Array): string => utils.hex.fromBytes(bytes);
const hexToBytes = (hex: string): Uint8Array => utils.hex.toBytes(hex);

/** SecureStore keys must match `[A-Za-z0-9._-]+`; sanitize arbitrary supabase-js storage keys
 * (which may contain `:` / `/`) into that charset without losing uniqueness. */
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
    try {
      const secureKey = sanitizeKeyName(key);
      const [keyHex, stored] = await Promise.all([
        SecureStore.getItemAsync(secureKey),
        AsyncStorage.getItem(key),
      ]);
      if (!keyHex || !stored) return null;
      if (stored.length <= IV_BYTES * 2) return null;

      const aesKey = hexToBytes(keyHex);
      const counterHex = stored.slice(0, IV_BYTES * 2);
      const cipherHex = stored.slice(IV_BYTES * 2);
      const counterBytes = hexToBytes(counterHex);
      const cipherBytes = hexToBytes(cipherHex);

      const decipher = new ModeOfOperation.ctr(aesKey, new Counter(counterBytes));
      const plainBytes = decipher.decrypt(cipherBytes);
      return utils.utf8.fromBytes(plainBytes);
    } catch {
      // Any failure (corrupt data, missing key, decode error) must not throw — treat as "not
      // signed in" and self-heal by wiping the inconsistent pair.
      await deleteBoth(key);
      return null;
    }
  },

  async setItem(key: string, value: string): Promise<void> {
    const secureKey = sanitizeKeyName(key);
    const aesKey = await Crypto.getRandomBytesAsync(KEY_BYTES);
    const counterBytes = await Crypto.getRandomBytesAsync(IV_BYTES);
    const cipher = new ModeOfOperation.ctr(aesKey, new Counter(counterBytes));
    const plainBytes = utils.utf8.toBytes(value);
    const cipherBytes = cipher.encrypt(plainBytes);

    const payload = bytesToHex(counterBytes) + bytesToHex(cipherBytes);
    await SecureStore.setItemAsync(secureKey, bytesToHex(aesKey));
    await AsyncStorage.setItem(key, payload);
  },

  async removeItem(key: string): Promise<void> {
    await deleteBoth(key);
  },
};

/** Legacy SecureStore keys from the pre-Supabase-Auth session model (see src/lib/session.ts).
 * Exported for `purgeLegacySessionKeys` and for anything that needs the literal list. */
export const LEGACY_SECURE_STORE_KEYS = ['userToken', 'username', 'userId', 'userLevel'] as const;

/** One-time cleanup: removes the legacy plaintext SecureStore session keys. Safe to call every
 * app start — becomes a no-op once the keys are gone. Never throws. */
export async function purgeLegacySessionKeys(): Promise<void> {
  await Promise.all(
    LEGACY_SECURE_STORE_KEYS.map((k) => SecureStore.deleteItemAsync(k).catch(() => undefined))
  );
}
