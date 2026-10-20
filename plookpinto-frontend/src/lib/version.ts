/** Helpers for the in-app version-policy / forced-update feature.
 * Pure version-comparison utilities plus a single Supabase fetch — no React Native UI here. */

import Constants, { ExecutionEnvironment } from 'expo-constants';
import { supabase } from './supabase';

/** Parses a "x.y.z" string into a 3-tuple of numbers, or null if any part is missing/non-numeric.
 * Missing trailing parts are treated as 0 (e.g. "1.2" -> [1, 2, 0]). */
function parseVersionParts(input: string): [number, number, number] | null {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (trimmed === '') return null;

  const parts = trimmed.split('.');
  if (parts.length > 3) return null;

  const numbers: number[] = [];
  for (const part of parts) {
    if (!/^\d+$/.test(part)) return null;
    numbers.push(Number(part));
  }
  while (numbers.length < 3) numbers.push(0);

  return [numbers[0], numbers[1], numbers[2]];
}

/** True if `s` is a valid "x.y.z" (or "x.y" / "x") semver-ish version string.
 * Lenient — use this for reading/comparing already-stored values, never for validating
 * new input that will be written back to the database. */
export function isValidVersion(s: string): boolean {
  return parseVersionParts(s) !== null;
}

/** True if `s` is strictly "x.y.z" (three numeric parts, no missing/extra parts).
 * The `system_settings` table enforces this exact shape with a CHECK constraint
 * (`^\d+\.\d+\.\d+$`), so any value written back to the DB must pass this, not
 * just `isValidVersion`. */
export function isStrictVersion(s: string): boolean {
  if (typeof s !== 'string') return false;
  return /^\d+\.\d+\.\d+$/.test(s.trim());
}

/** Compares two "x.y.z" version strings.
 * Returns negative if a < b, positive if a > b, 0 if equal.
 * Invalid versions are treated as lower than any valid version (and equal to each other). */
export function compareVersions(a: string, b: string): number {
  const partsA = parseVersionParts(a);
  const partsB = parseVersionParts(b);

  if (partsA === null && partsB === null) return 0;
  if (partsA === null) return -1;
  if (partsB === null) return 1;

  for (let i = 0; i < 3; i++) {
    if (partsA[i] !== partsB[i]) return partsA[i] - partsB[i];
  }
  return 0;
}

/** Returns the version of the app that is actually installed on the device.
 * In Expo Go there is no native build version, so it falls back to the manifest's version. */
export function getInstalledVersion(): string {
  // The app.json `version` is the version string baked into the native build, so it matches the
  // installed build for store releases (Expo Go falls back to the same manifest value).
  const raw =
    Constants.executionEnvironment === ExecutionEnvironment.StoreClient
      ? Constants.expoConfig?.version
      : Constants.expoConfig?.version;
  return normalizeInstalledVersion(raw);
}

/** Builds have shipped with decorated versions such as "beta-v.1.0.0". Treating those as invalid
 * made every policy look newer (and even force-blocked the app), so pull out the numeric "x.y.z". */
export function normalizeInstalledVersion(raw: string | null | undefined): string {
  if (typeof raw !== 'string') return '0.0.0';
  if (isValidVersion(raw)) return raw.trim();
  const match = raw.match(/\d+(?:\.\d+){0,2}/);
  return match ? match[0] : '0.0.0';
}

export interface VersionPolicy {
  latest: string | null;
  minSupported: string | null;
  storeUrl: string | null;
  message: string | null;
}

export interface VersionPolicyFetchResult {
  /** False when the fetch itself failed (network/Supabase error) — callers must keep using
   * whatever policy they already had (e.g. while offline), never treat this as "no policy". */
  ok: boolean;
  /** Null when the fetch succeeded but the backend has no usable policy (columns missing,
   * row missing, or values invalid/empty) — callers should treat this as "no policy configured". */
  policy: VersionPolicy | null;
}

/** Reads the version-policy columns from `system_settings`.
 * `ok: false` means the fetch itself failed — the caller should keep its last known policy and
 * not treat the app as unblocked. `ok: true, policy: null` means the fetch succeeded but there is
 * genuinely no policy configured (columns absent/invalid or both empty) — the caller should clear
 * any previous policy in that case. */
export async function fetchVersionPolicy(): Promise<VersionPolicyFetchResult> {
  try {
    const { data, error } = await supabase.from('system_settings').select('*').limit(1).maybeSingle();
    if (error) return { ok: false, policy: null };
    if (!data) return { ok: true, policy: null };

    const latestRaw = (data as Record<string, unknown>).latest_version;
    const minRaw = (data as Record<string, unknown>).min_supported_version;
    const storeUrlRaw = (data as Record<string, unknown>).android_store_url;
    const messageRaw = (data as Record<string, unknown>).update_message;

    const latest = typeof latestRaw === 'string' && isValidVersion(latestRaw) ? latestRaw.trim() : null;
    const minSupported = typeof minRaw === 'string' && isValidVersion(minRaw) ? minRaw.trim() : null;
    const storeUrl =
      typeof storeUrlRaw === 'string' && /^(https:\/\/|market:\/\/)/.test(storeUrlRaw.trim())
        ? storeUrlRaw.trim()
        : null;
    const message = typeof messageRaw === 'string' && messageRaw.trim() !== '' ? messageRaw.trim() : null;

    if (latest === null && minSupported === null) return { ok: true, policy: null };

    return { ok: true, policy: { latest, minSupported, storeUrl, message } };
  } catch {
    return { ok: false, policy: null };
  }
}
