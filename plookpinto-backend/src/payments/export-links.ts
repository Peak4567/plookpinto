import { createHash, randomBytes } from 'node:crypto';

/*
 * One-time download links for the payout CSV (docs/AUTH-MIGRATION-DESIGN.md §E.2).
 * A browser opened via Linking.openURL cannot send an Authorization header, so an admin first
 * requests a link (Bearer + admin) and then opens the URL once within 60 seconds.
 * Tokens live only in memory and are stored as SHA-256 hashes. Consuming a token deletes it.
 */

export const EXPORT_LINK_TTL_MS = 60_000;
const MAX_PENDING = 500;

interface Entry {
  adminId: number;
  status: string;
  expiresAt: number;
}

const pending = new Map<string, Entry>();

const keyOf = (token: string): string => createHash('sha256').update(token).digest('hex');

const sweep = (now: number): void => {
  for (const [k, e] of pending) {
    if (e.expiresAt <= now) pending.delete(k);
  }
};

/** Returns the raw token, or null when too many links are pending. */
export function issueExportLink(adminId: number, status: string, now: number = Date.now()): string | null {
  sweep(now);
  if (pending.size >= MAX_PENDING) return null;
  const token = randomBytes(32).toString('base64url');
  pending.set(keyOf(token), { adminId, status, expiresAt: now + EXPORT_LINK_TTL_MS });
  return token;
}

/** One-time: the entry is removed on the first call even when it has expired. */
export function consumeExportLink(
  token: string,
  now: number = Date.now(),
): { adminId: number; status: string } | null {
  if (token.length === 0 || token.length > 128) return null;
  const k = keyOf(token);
  const entry = pending.get(k);
  if (!entry) return null;
  pending.delete(k);
  if (entry.expiresAt <= now) return null;
  return { adminId: entry.adminId, status: entry.status };
}

/** Test helper. */
export const _resetExportLinksForTests = (): void => {
  pending.clear();
};
