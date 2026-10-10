/**
 * Client-side image resize/compression, honouring the admin-configurable image-limit settings
 * (`system_settings.image_limit_enabled/image_max_kb/image_max_dimension/image_jpeg_quality`,
 * exposed read-only via `get_public_settings()` — see supabase/DESIGN-V2.md C.3 / E.2 / F.1).
 *
 * This does NOT replace server-side enforcement (the storage bucket's `file_size_limit`, set by
 * `app.apply_image_limit()`); it exists so uploads usually succeed on the first try and users get
 * a fast, friendly Thai error instead of a raw storage error when a file truly cannot be shrunk
 * enough.
 */
import * as FileSystem from 'expo-file-system/legacy';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { getPublicSettings } from './settings';

export type ImageProfile = 'product' | 'avatar' | 'banner' | 'document' | 'slip';

export interface PreparedImage {
  uri: string;
  mimeType: 'image/jpeg';
  size: number;
}

/** Hard requirements for document/slip images regardless of admin settings (F.1): these are
 * scanned for OCR / QR reading, so they must stay larger and higher-quality than a typical
 * product thumbnail even when the admin has set a very aggressive image-limit policy. */
const DOCUMENT_PROFILE_FLOOR = {
  minDimension: 1200,
  absoluteMinDimension: 1000,
  minQuality: 0.85,
  maxBytes: 5 * 1024 * 1024,
};

const QUALITY_STEP = 0.1;
const MIN_QUALITY_DEFAULT = 0.4;

function isDocumentLikeProfile(profile: ImageProfile): boolean {
  return profile === 'document' || profile === 'slip';
}

async function fileSize(uri: string): Promise<number> {
  const info = await FileSystem.getInfoAsync(uri);
  if (!info.exists) throw new Error('ไม่พบไฟล์ภาพที่เลือก');
  return info.size;
}

/**
 * Resizes the longest side to `targetDimension` (preserving aspect ratio) and re-encodes as JPEG,
 * then steps the JPEG quality down (never below `minQuality`) until the file is `<= maxBytes`.
 * Throws a Thai-language error if it still doesn't fit at the quality floor.
 */
async function resizeAndCompress(
  uri: string,
  targetDimension: number,
  initialQuality: number,
  minQuality: number,
  maxBytes: number
): Promise<PreparedImage> {
  // Probe original dimensions first so we only ever constrain the actually-longer side —
  // `resize({width})` alone would distort a portrait image if we always set `width`.
  const probe = await ImageManipulator.manipulate(uri).renderAsync();
  const longSide = Math.max(probe.width, probe.height);
  const resizeOptions =
    longSide <= targetDimension
      ? {}
      : probe.width >= probe.height
        ? { width: targetDimension }
        : { height: targetDimension };

  const resized =
    Object.keys(resizeOptions).length > 0
      ? await ImageManipulator.manipulate(uri).resize(resizeOptions).renderAsync()
      : probe;

  let quality = initialQuality;
  let result = await resized.saveAsync({ compress: quality, format: SaveFormat.JPEG });
  let size = await fileSize(result.uri);

  while (size > maxBytes && quality > minQuality) {
    quality = Math.max(minQuality, Math.round((quality - QUALITY_STEP) * 10) / 10);
    result = await resized.saveAsync({ compress: quality, format: SaveFormat.JPEG });
    size = await fileSize(result.uri);
    if (quality <= minQuality) break;
  }

  if (size > maxBytes) {
    throw new Error(
      `ไฟล์ภาพมีขนาดใหญ่เกินไป (สูงสุด ${Math.round(maxBytes / 1024)} KB) กรุณาเลือกภาพอื่นหรือลดความละเอียดก่อนอัปโหลด`
    );
  }

  return { uri: result.uri, mimeType: 'image/jpeg', size };
}

/**
 * Prepares a locally-picked image for upload: resizes + compresses it per the admin's
 * image-limit settings (or this profile's hard floor for documents/slips), returning a new local
 * JPEG file URI ready to hand to `uploadPublicFile` / `uploadPrivateFile`.
 */
export async function prepareImage(uri: string, profile: ImageProfile): Promise<PreparedImage> {
  const settings = await getPublicSettings();
  const limit = settings?.image_limit;

  if (isDocumentLikeProfile(profile)) {
    // Documents/slips always get at least DOCUMENT_PROFILE_FLOOR, even if the admin's general
    // image-limit settings are smaller or the limit is disabled entirely.
    const targetDimension = Math.max(
      DOCUMENT_PROFILE_FLOOR.minDimension,
      limit?.enabled ? limit.max_dimension : 0
    );
    return resizeAndCompress(
      uri,
      targetDimension,
      Math.max(DOCUMENT_PROFILE_FLOOR.minQuality, limit?.enabled ? limit.jpeg_quality : 0.9),
      DOCUMENT_PROFILE_FLOOR.minQuality,
      DOCUMENT_PROFILE_FLOOR.maxBytes
    );
  }

  if (!limit || !limit.enabled) {
    // No limit configured / disabled by admin: still re-encode to JPEG for consistency, capped
    // only by the generic hard fallback used elsewhere (`MAX_IMAGE_BYTES` in supabase.ts).
    return resizeAndCompress(uri, 2048, 0.85, MIN_QUALITY_DEFAULT, 10 * 1024 * 1024);
  }

  return resizeAndCompress(
    uri,
    limit.max_dimension,
    limit.jpeg_quality,
    MIN_QUALITY_DEFAULT,
    limit.max_kb * 1024
  );
}

// Re-exported so callers that only need the "never below" floor documentation can reference it.
export const DOCUMENT_IMAGE_MIN_DIMENSION = DOCUMENT_PROFILE_FLOOR.absoluteMinDimension;
