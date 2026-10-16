/** In-memory cache around `get_public_settings()` (E.2) — a cheap, anon-callable RPC that every
 * screen needing version policy / image limits / payment config / maintenance mode reads, so we
 * avoid hammering it on every render. Cache lives for the process lifetime only (no persistence —
 * nothing here is sensitive, but it's also not worth persisting across app restarts). */
import { callRpc } from './api/core';
import type { PublicSettings } from '../types/api';

const CACHE_TTL_MS = 5 * 60 * 1000;

let cached: PublicSettings | null = null;
let cachedAt = 0;
let inFlight: Promise<PublicSettings | null> | null = null;

/** Fetches `get_public_settings()`, cached in memory for 5 minutes. Pass `{force:true}` to
 * bypass the cache (e.g. right after an admin changes settings). Returns `null` only if the
 * call itself failed and nothing is cached yet — callers should treat that as "unknown" and
 * fall back to safe defaults, not as "no settings configured". */
export async function getPublicSettings(opts?: { force?: boolean }): Promise<PublicSettings | null> {
  const force = opts?.force ?? false;
  const fresh = !force && cached !== null && Date.now() - cachedAt < CACHE_TTL_MS;
  if (fresh) return cached;

  if (inFlight && !force) return inFlight;

  const promise = callRpc<PublicSettings>('get_public_settings', {})
    .then((data) => {
      cached = data;
      cachedAt = Date.now();
      return data;
    })
    .catch(() => cached) // keep serving the last known-good value on transient failure
    .finally(() => {
      inFlight = null;
    });

  inFlight = promise;
  return promise;
}

/** Clears the cache (e.g. after `signOut`, or in tests). */
export function clearPublicSettingsCache(): void {
  cached = null;
  cachedAt = 0;
  inFlight = null;
}
