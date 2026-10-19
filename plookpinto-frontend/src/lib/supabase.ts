import 'react-native-url-polyfill/auto';
import { createClient } from '@supabase/supabase-js';
import { decode } from 'base64-arraybuffer';
import * as FileSystem from 'expo-file-system/legacy';

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://ppuuyzsyroexgoluabon.supabase.co';
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || 'sb_publishable_obzqJqUM6Olggj17QHuzjQ_Jmoq4r8Q';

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

/** Reads a local file URI (from image/video/document picker) and uploads it to the
 * shared "uploads" bucket, returning its public URL. */
export async function uploadLocalFile(uri: string, folder: string, contentType: string): Promise<string> {
  const ext = uri.split('.').pop()?.split('?')[0] || (contentType.startsWith('video') ? 'mp4' : 'jpg');
  const path = `${folder}/${Date.now()}.${ext}`;
  const base64 = await FileSystem.readAsStringAsync(uri, { encoding: 'base64' });
  const { error } = await supabase.storage.from(UPLOADS_BUCKET).upload(path, decode(base64), {
    contentType,
    upsert: false,
  });
  if (error) throw new Error(error.message);
  return publicUrlFor(path);
}
