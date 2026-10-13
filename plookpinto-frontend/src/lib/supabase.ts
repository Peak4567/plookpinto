import 'react-native-url-polyfill/auto';
import { AppState } from 'react-native';
import { createClient } from '@supabase/supabase-js';
import { decode } from 'base64-arraybuffer';
import * as FileSystem from 'expo-file-system/legacy';
import * as Crypto from 'expo-crypto';
import { LargeSecureStore } from './secureStorage';

const SUPABASE_URL = 'https://ppuuyzsyroexgoluabon.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_obzqJqUM6Olggj17QHuzjQ_Jmoq4r8Q';

/** Section B.5 of supabase/DESIGN-V2.md: session persisted encrypted (LargeSecureStore),
 * auto-refreshing, no URL-based session detection (not a web OAuth redirect flow). */
export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    storage: LargeSecureStore,
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
  },
});

// B.4 "Session refresh & compromise handling (client)": pause/resume the refresh timer with
// app foreground/background so we don't refresh while backgrounded and do refresh immediately
// on resume. Registered once here (module scope) rather than per-screen.
AppState.addEventListener('change', (state) => {
  if (state === 'active') {
    supabase.auth.startAutoRefresh();
  } else {
    supabase.auth.stopAutoRefresh();
  }
});

/** Legacy public bucket used by the pre-V2 upload path. New code should use
 * `uploadPublicFile` / `uploadPrivateFile` (see F.1) against the new buckets instead. */
export const UPLOADS_BUCKET = 'uploads';

export function publicUrlFor(path: string, bucket: string = UPLOADS_BUCKET) {
  const { data } = supabase.storage.from(bucket).getPublicUrl(path);
  return data.publicUrl;
}

/** Hard fallback cap used when no admin image-limit setting is available yet (e.g. before
 * `get_public_settings()` has loaded) or for non-image private documents. Admin-configured
 * image limits (see `src/lib/image.ts` / `src/lib/settings.ts`) are normally stricter. */
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 50 * 1024 * 1024;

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
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) {
    throw new Error('ไม่พบเซสชันผู้ใช้ กรุณาเข้าสู่ระบบใหม่');
  }
  return data.user.id;
}

async function readFileAsBytes(uri: string): Promise<Uint8Array> {
  const base64 = await FileSystem.readAsStringAsync(uri, { encoding: 'base64' });
  return new Uint8Array(decode(base64));
}

/** New public buckets from D.1. `product-images` and `public-media` are both public-read;
 * writes are restricted by storage RLS to the caller's own `<auth.uid()>/...` folder. */
export type PublicBucket = 'product-images' | 'public-media';

/**
 * Uploads a local file (from image/video picker) to one of the new public buckets, at the
 * `<auth.uid()>/<category>/<uuid>.<ext>` path required by storage policies (D.1), and returns
 * both the storage path (for `products.image_path` etc.) and its public URL.
 */
export async function uploadPublicFile(
  uri: string,
  bucket: PublicBucket,
  category: string,
  contentType?: string | null
): Promise<{ path: string; publicUrl: string }> {
  const resolvedContentType = contentType || 'image/jpeg';
  const ext = extensionFor(uri, resolvedContentType);
  const uid = await currentAuthUid();
  const path = `${uid}/${category}/${Crypto.randomUUID()}.${ext}`;

  const bytes = await readFileAsBytes(uri);
  const { error } = await supabase.storage.from(bucket).upload(path, bytes, {
    contentType: resolvedContentType,
    upsert: false,
  });
  if (error) throw new Error(error.message);

  return { path, publicUrl: publicUrlFor(path, bucket) };
}

/** Categories accepted by the private `private-docs` bucket (D.1 path convention
 * `<auth.uid()>/{shop-docs,slips,refunds,qc}/<uuid>.<ext>`; `qc` added in V3 for staff QC photos). */
export type PrivateCategory = 'shop-docs' | 'slips' | 'refunds' | 'qc';

/**
 * Uploads a local file to the private `private-docs` bucket. The bucket is NOT public — callers
 * must use `getSignedUrl` to read it back (e.g. for admin review screens).
 */
export async function uploadPrivateFile(
  uri: string,
  category: PrivateCategory,
  contentType?: string | null
): Promise<{ path: string }> {
  const resolvedContentType = contentType || 'image/jpeg';
  const ext = extensionFor(uri, resolvedContentType);
  const uid = await currentAuthUid();
  const path = `${uid}/${category}/${Crypto.randomUUID()}.${ext}`;

  const bytes = await readFileAsBytes(uri);
  const { error } = await supabase.storage.from('private-docs').upload(path, bytes, {
    contentType: resolvedContentType,
    upsert: false,
  });
  if (error) throw new Error(error.message);

  return { path };
}

/** Creates a short-lived signed URL for a `private-docs` object. Only works for the owner's own
 * folder or an admin (enforced by storage RLS — see D.1). Default TTL matches the design (300 s). */
export async function getSignedUrl(path: string, ttlSeconds: number = 300): Promise<string> {
  const { data, error } = await supabase.storage.from('private-docs').createSignedUrl(path, ttlSeconds);
  if (error || !data?.signedUrl) throw new Error(error?.message ?? 'ไม่สามารถสร้างลิงก์เข้าถึงไฟล์ได้');
  return data.signedUrl;
}

/**
 * @deprecated Legacy upload path against the shared `uploads` bucket. Kept only so screens not
 * yet migrated by FE-2..5 keep compiling/working before cutover (phase E). New code must use
 * `uploadPublicFile` / `uploadPrivateFile` instead. Routes to `uploadPublicFile('public-media', folder)`
 * and returns just the public URL for backwards compatibility with existing call sites.
 */
export async function uploadLocalFile(
  uri: string,
  folder: string,
  contentType?: string | null,
  opts?: { maxBytes?: number }
): Promise<string> {
  if (opts?.maxBytes) {
    const info = await FileSystem.getInfoAsync(uri);
    if (info.exists && info.size > opts.maxBytes) {
      throw new Error(`ไฟล์มีขนาดใหญ่เกินไป (สูงสุด ${Math.round(opts.maxBytes / 1024 / 1024)} MB)`);
    }
  }
  const { publicUrl } = await uploadPublicFile(uri, 'public-media', folder, contentType);
  return publicUrl;
}
