import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import { Linking } from 'react-native';
import { getPublicSettings } from './settings';
import { compareVersions, fetchVersionPolicy, getInstalledVersion } from './version';

export interface AppUpdateInfo {
  hasUpdate: boolean;
  type: 'ota' | 'remote_flexible' | 'remote_forced' | 'none';
  currentVersion: string;
  latestVersion: string;
  message: string | null;
  storeUrl: string | null;
  isOta: boolean;
  updateId?: string | null;
  createdAt?: Date | null;
}

const DEFAULT_STORE_URL = 'https://drive.google.com/file/d/12E3waSHmBfLAIY5CHv94ZSlsFfqlyV6V/view?usp=sharing';

/** ตรวจสอบว่าระบบรองรับ OTA Update ของ Expo หรือไม่ (จะทำงานใน Standalone / Production Build) */
export function isOtaSupported(): boolean {
  try {
    return !!Updates.isEnabled;
  } catch {
    return false;
  }
}

/** ดึงข้อมูลเลขเวอร์ชันที่ติดตั้งในเครื่องปัจจุบัน */
export function getCurrentAppVersion(): string {
  return getInstalledVersion();
}

/**
 * ตรวจสอบการอัปเดตแอปพลิเคชัน:
 * 1. ตรวจสอบ Expo OTA Updates (Over-The-Air) ก่อน
 * 2. หากไม่มี OTA จะตรวจสอบ Remote Version Policy จาก Server (min_supported, latest)
 */
export async function checkAppUpdate(opts?: { isManual?: boolean }): Promise<AppUpdateInfo> {
  const currentVersion = getInstalledVersion();

  // 1. ตรวจสอบ Expo OTA Update ถ้าเปิดใช้งาน
  if (isOtaSupported()) {
    try {
      const update = await Updates.checkForUpdateAsync();
      if (update.isAvailable) {
        return {
          hasUpdate: true,
          type: 'ota',
          isOta: true,
          currentVersion,
          latestVersion: (Updates.runtimeVersion as string) || currentVersion,
          message: 'พบการอัปเดตโปรแกรม (OTA Update) เวอร์ชันใหม่ล่าสุดจากทีมผู้พัฒนา พร้อมให้ติดตั้งและรีสตาร์ทใช้งานทันที',
          storeUrl: null,
          updateId: (update.manifest as any)?.id,
          createdAt: update.manifest && (update.manifest as any).createdAt ? new Date((update.manifest as any).createdAt) : null,
        };
      }
    } catch (otaErr) {
      // ใน Expo Go หรือ Dev Client คำสั่งนี้จะ error ตามปกติ ให้ fallback ไปเช็ค version บน server
      console.log('[AppUpdate] OTA check skipped or unsupported in this environment:', otaErr);
    }
  }

  // 2. ตรวจสอบเวอร์ชันผ่าน server RPC (get_public_settings) และ fallback ไปยัง fetchVersionPolicy
  try {
    const pub = await getPublicSettings({ force: opts?.isManual ?? false });
    const policy = pub?.version;

    if (policy) {
      const minSupported = policy.min_supported;
      const latest = policy.latest;
      const storeUrl = policy.store_url;
      const message = policy.message;

      // กรณีที่เวอร์ชันปัจจุบันต่ำกว่า min_supported -> บังคับอัปเดต (Forced Update)
      if (minSupported && compareVersions(currentVersion, minSupported) < 0) {
        return {
          hasUpdate: true,
          type: 'remote_forced',
          isOta: false,
          currentVersion,
          latestVersion: minSupported,
          message: message || `แอปพลิเคชันต้องได้รับการอัปเดตเป็นเวอร์ชัน ${minSupported} ขึ้นไปเพื่อใช้งานต่อ`,
          storeUrl: storeUrl || DEFAULT_STORE_URL,
        };
      }

      // กรณีที่เวอร์ชันปัจจุบันต่ำกว่า latest -> แนะนำให้อัปเดต (Flexible / Soft Update)
      if (latest && compareVersions(currentVersion, latest) < 0) {
        return {
          hasUpdate: true,
          type: 'remote_flexible',
          isOta: false,
          currentVersion,
          latestVersion: latest,
          message: message || `มีเวอร์ชันใหม่ (${latest}) พร้อมให้คุณอัปเดตเพื่อประสบการณ์การใช้งานที่ดียิ่งขึ้น`,
          storeUrl: storeUrl || DEFAULT_STORE_URL,
        };
      }
    }
  } catch (err) {
    console.log('[AppUpdate] Server settings check error:', err);
  }

  // 3. Fallback direct table fetch if get_public_settings failed
  try {
    const { ok, policy } = await fetchVersionPolicy();
    if (ok && policy) {
      if (policy.minSupported && compareVersions(currentVersion, policy.minSupported) < 0) {
        return {
          hasUpdate: true,
          type: 'remote_forced',
          isOta: false,
          currentVersion,
          latestVersion: policy.minSupported,
          message: policy.message || `แอปพลิเคชันต้องได้รับการอัปเดตเป็นเวอร์ชัน ${policy.minSupported} ขึ้นไปเพื่อใช้งานต่อ`,
          storeUrl: policy.storeUrl || DEFAULT_STORE_URL,
        };
      }

      if (policy.latest && compareVersions(currentVersion, policy.latest) < 0) {
        return {
          hasUpdate: true,
          type: 'remote_flexible',
          isOta: false,
          currentVersion,
          latestVersion: policy.latest,
          message: policy.message || `มีเวอร์ชันใหม่ (${policy.latest}) พร้อมให้คุณอัปเดตเพื่อประสบการณ์การใช้งานที่ดียิ่งขึ้น`,
          storeUrl: policy.storeUrl || DEFAULT_STORE_URL,
        };
      }
    }
  } catch (err) {
    console.log('[AppUpdate] Direct policy check error:', err);
  }

  // ไม่มีอัปเดต
  return {
    hasUpdate: false,
    type: 'none',
    isOta: false,
    currentVersion,
    latestVersion: currentVersion,
    message: null,
    storeUrl: null,
  };
}

/** ดาวน์โหลด OTA Update Bundle และรีสตาร์ทเข้าสู่เวอร์ชันใหม่ทันที */
export async function downloadAndApplyOtaUpdate(): Promise<boolean> {
  if (!isOtaSupported()) return false;
  try {
    await Updates.fetchUpdateAsync();
    await Updates.reloadAsync();
    return true;
  } catch (err) {
    console.error('[AppUpdate] Failed to fetch or reload OTA update:', err);
    throw err;
  }
}

/** ดาวน์โหลดอัปเดต หรือเปิดลิงก์ดาวน์โหลด APK โดยตรง (ไม่เด้งไป Play Store) */
export async function openStoreOrDownload(storeUrl: string | null): Promise<void> {
  // หากระบบรองรับ OTA ให้อัปเดตภายในแอปทันที
  if (isOtaSupported()) {
    try {
      const applied = await downloadAndApplyOtaUpdate();
      if (applied) return;
    } catch (e) {
      console.log('[AppUpdate] In-app OTA failed, falling back to direct download link:', e);
    }
  }

  // เปิดลิงก์ดาวน์โหลดโดยตรง (เช่น Google Drive APK) ห้ามเปิด market:// Play Store
  const targetUrl = storeUrl && storeUrl.startsWith('https://') ? storeUrl : DEFAULT_STORE_URL;
  try {
    await Linking.openURL(targetUrl);
  } catch (err) {
    console.error('[AppUpdate] Cannot open direct download link:', err);
  }
}
