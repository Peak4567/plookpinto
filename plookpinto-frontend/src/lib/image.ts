/**
 * Client-side resize/compression for product images, honouring the admin-configurable limits
 * returned by the `get_upload_limits()` RPC (`system_settings.product_image_max_kb` and
 * `product_image_max_dimension`). The server-side bucket limit is the real enforcement; this
 * helper makes uploads succeed on the first try and gives a Thai error when a picture cannot be
 * shrunk enough.
 */
import * as FileSystem from 'expo-file-system/legacy';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { supabase } from './supabase';

export interface UploadLimits {
  maxKb: number;
  maxDimension: number;
}

/** Same defaults as the migration (1024 KB / 1600 px). Used when the RPC fails or returns junk. */
export const DEFAULT_UPLOAD_LIMITS: UploadLimits = { maxKb: 1024, maxDimension: 1600 };

const MIN_KB = 100;
const MAX_KB = 20480;
const MIN_DIMENSION = 320;
const MAX_DIMENSION = 4096;

const START_QUALITY = 0.9;
const MIN_QUALITY = 0.4;
const QUALITY_STEP = 0.1;

/** Reads the product image limits from the database; falls back to the defaults on any failure. */
export async function getUploadLimits(): Promise<UploadLimits> {
  try {
    const { data, error } = await supabase.rpc('get_upload_limits');
    if (error || !data || typeof data !== 'object') return DEFAULT_UPLOAD_LIMITS;
    const row = data as { product_image_max_kb?: unknown; product_image_max_dimension?: unknown };
    const kb = Number(row.product_image_max_kb);
    const dim = Number(row.product_image_max_dimension);
    if (!Number.isInteger(kb) || kb < MIN_KB || kb > MAX_KB) return DEFAULT_UPLOAD_LIMITS;
    if (!Number.isInteger(dim) || dim < MIN_DIMENSION || dim > MAX_DIMENSION) return DEFAULT_UPLOAD_LIMITS;
    return { maxKb: kb, maxDimension: dim };
  } catch {
    return DEFAULT_UPLOAD_LIMITS;
  }
}

async function fileSize(uri: string): Promise<number> {
  const info = await FileSystem.getInfoAsync(uri);
  if (!info.exists) throw new Error('ไม่พบไฟล์ภาพที่เลือก');
  return info.size;
}

/**
 * Prepares a picked product image for upload: the longest side is capped at `maxDimension`
 * (aspect ratio kept) and the image is re-encoded as JPEG, lowering quality step by step until it
 * fits within `maxKb`. Returns a new local JPEG URI. Throws a Thai error if it still does not fit.
 */
export async function prepareProductImage(uri: string): Promise<{ uri: string; mimeType: 'image/jpeg'; size: number }> {
  const limits = await getUploadLimits();
  const maxBytes = limits.maxKb * 1024;

  const probe = await ImageManipulator.manipulate(uri).renderAsync();
  const longSide = Math.max(probe.width, probe.height);

  let ctx = ImageManipulator.manipulate(uri);
  if (longSide > limits.maxDimension) {
    ctx = ctx.resize(probe.width >= probe.height ? { width: limits.maxDimension } : { height: limits.maxDimension });
  }
  const rendered = await ctx.renderAsync();

  let quality = START_QUALITY;
  let result = await rendered.saveAsync({ compress: quality, format: SaveFormat.JPEG });
  let size = await fileSize(result.uri);

  while (size > maxBytes && quality > MIN_QUALITY) {
    quality = Math.max(MIN_QUALITY, Math.round((quality - QUALITY_STEP) * 10) / 10);
    result = await rendered.saveAsync({ compress: quality, format: SaveFormat.JPEG });
    size = await fileSize(result.uri);
  }

  if (size > maxBytes) {
    throw new Error(
      `ไฟล์ภาพมีขนาดใหญ่เกินไป (สูงสุด ${limits.maxKb} KB) กรุณาเลือกภาพอื่นหรือลดความละเอียดก่อนอัปโหลด`
    );
  }

  return { uri: result.uri, mimeType: 'image/jpeg', size };
}
