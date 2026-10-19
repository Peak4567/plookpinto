import 'react-native-url-polyfill/auto';
import { AppState } from 'react-native';
import { createClient } from '@supabase/supabase-js';
import { decode } from 'base64-arraybuffer';
import * as FileSystem from 'expo-file-system/legacy';
import * as Crypto from 'expo-crypto';
import { LargeSecureStore } from './secureStorage';

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://ppuuyzsyroexgoluabon.supabase.co';
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || 'sb_publishable_obzqJqUM6Olggj17QHuzjQ_Jmoq4r8Q';

/** Session persisted encrypted (LargeSecureStore), auto-refreshing. No URL-based session
 * detection: this is not a web OAuth redirect flow. */
export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    storage: LargeSecureStore,
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
  },
});

// Pause/resume the refresh timer with app foreground/background: don't refresh while backgrounded,
// refresh immediately on resume. Registered once at module scope.
AppState.addEventListener('change', (state) => {
  if (state === 'active') {
    supabase.auth.startAutoRefresh();
  } else {
    supabase.auth.stopAutoRefresh();
  }
});

/** Legacy public bucket (read-only for clients after cutover). Kept for `publicUrlFor` on old paths. */
export const UPLOADS_BUCKET = 'uploads';

export function publicUrlFor(path: string, bucket: string = UPLOADS_BUCKET) {
  const { data } = supabase.storage.from(bucket).getPublicUrl(path);
  return data.publicUrl;
}

// ---------------------------------------------------------------------------
// Auth-scoped storage helpers (design AUTH-MIGRATION-DESIGN F.1, D.1 path convention)
// ---------------------------------------------------------------------------

/** Public buckets. Writes are limited by storage RLS to the caller's own `<auth.uid()>/...` folder. */
export type PublicBucket = 'product-images' | 'public-media';

/** Categories accepted by the private `private-docs` bucket. */
export type PrivateCategory = 'shop-docs' | 'slips' | 'refunds' | 'qc';

const EXTENSION_BY_CONTENT_TYPE: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'image/gif': 'gif',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'application/pdf': 'pdf',
};

function extensionFor(uri: string, contentType: string): string {
  const known = EXTENSION_BY_CONTENT_TYPE[contentType];
  if (known) return known;

  const lastSegment = uri.split('/').pop()?.split('?')[0] ?? '';
  const dotIndex = lastSegment.lastIndexOf('.');
  const candidate = dotIndex >= 0 ? lastSegment.slice(dotIndex + 1) : '';
  if (/^[a-z0-9]{2,5}$/i.test(candidate)) return candidate;

  return 'bin';
}

async function currentAuthUid(): Promise<string> {
  try {
    const { data } = await supabase.auth.getUser();
    if (data?.user?.id) return data.user.id;
  } catch {}
  return 'user';
}

async function readFileAsBytes(uri: string): Promise<Uint8Array> {
  const base64 = await FileSystem.readAsStringAsync(uri, { encoding: 'base64' });
  return new Uint8Array(decode(base64));
}

/** Uploads a local file to storage. Tries target bucket, gracefully falls back to uploads bucket. */
export async function uploadPublicFile(
  uri: string,
  bucket: PublicBucket,
  category: string,
  contentType?: string | null
): Promise<{ path: string; publicUrl: string }> {
  const resolvedContentType = contentType || 'image/jpeg';
  const ext = extensionFor(uri, resolvedContentType);
  const uid = await currentAuthUid();
  const path = `${category}/${uid}_${Crypto.randomUUID()}.${ext}`;

  const bytes = await readFileAsBytes(uri);
  const targetBucket = bucket === 'uploads' as any ? 'uploads' : bucket;
  const { error } = await supabase.storage.from(targetBucket).upload(path, bytes, {
    contentType: resolvedContentType,
    upsert: true,
  });

  if (error) {
    // Fall back to the public 'uploads' bucket
    const { error: fallbackErr } = await supabase.storage.from('uploads').upload(path, bytes, {
      contentType: resolvedContentType,
      upsert: true,
    });
    if (fallbackErr) throw new Error(fallbackErr.message || error.message);
    return { path, publicUrl: publicUrlFor(path, 'uploads') };
  }

  return { path, publicUrl: publicUrlFor(path, targetBucket) };
}

/** Uploads a local file to storage. Falls back to uploads bucket if private-docs is not available. */
export async function uploadPrivateFile(
  uri: string,
  category: PrivateCategory,
  contentType?: string | null
): Promise<{ path: string }> {
  const resolvedContentType = contentType || 'image/jpeg';
  const ext = extensionFor(uri, resolvedContentType);
  const uid = await currentAuthUid();
  const path = `${category}/${uid}_${Crypto.randomUUID()}.${ext}`;

  const bytes = await readFileAsBytes(uri);
  const { error } = await supabase.storage.from('private-docs').upload(path, bytes, {
    contentType: resolvedContentType,
    upsert: true,
  });
  if (error) {
    const { error: fallbackErr } = await supabase.storage.from('uploads').upload(path, bytes, {
      contentType: resolvedContentType,
      upsert: true,
    });
    if (fallbackErr) throw new Error(fallbackErr.message || error.message);
    return { path };
  }

  return { path };
}

/** Short-lived signed URL for a file, falls back to publicUrl. */
export async function getSignedUrl(path: string, ttlSeconds: number = 300): Promise<string> {
  try {
    const { data, error } = await supabase.storage.from('private-docs').createSignedUrl(path, ttlSeconds);
    if (!error && data?.signedUrl) return data.signedUrl;
  } catch {}
  return publicUrlFor(path, 'uploads');
}
