import 'react-native-url-polyfill/auto';
import { createClient } from '@supabase/supabase-js';
import { decode } from 'base64-arraybuffer';
import * as FileSystem from 'expo-file-system/legacy';

const SUPABASE_URL = 'https://ppuuyzsyroexgoluabon.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_obzqJqUM6Olggj17QHuzjQ_Jmoq4r8Q';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
  },
});

export const UPLOADS_BUCKET = 'uploads';

export function publicUrlFor(path: string) {
  const { data } = supabase.storage.from(UPLOADS_BUCKET).getPublicUrl(path);
  return data.publicUrl;
}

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

/** Reads a local file URI (from image/video/document picker) and uploads it to the
 * shared "uploads" bucket, returning its public URL. */
export async function uploadLocalFile(
  uri: string,
  folder: string,
  contentType?: string | null,
  opts?: { maxBytes?: number }
): Promise<string> {
  const resolvedContentType = contentType || 'image/jpeg';
  const ext = extensionFor(uri, resolvedContentType);
  const path = `${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 10)}.${ext}`;

  if (opts?.maxBytes) {
    const info = await FileSystem.getInfoAsync(uri);
    if (info.exists && info.size > opts.maxBytes) {
      throw new Error(`ไฟล์มีขนาดใหญ่เกินไป (สูงสุด ${Math.round(opts.maxBytes / 1024 / 1024)} MB)`);
    }
  }

  const base64 = await FileSystem.readAsStringAsync(uri, { encoding: 'base64' });
  const { error } = await supabase.storage.from(UPLOADS_BUCKET).upload(path, decode(base64), {
    contentType: resolvedContentType,
    upsert: false,
  });
  if (error) throw new Error(error.message);
  return publicUrlFor(path);
}
