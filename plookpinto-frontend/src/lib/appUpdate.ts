/** App update helpers: Expo OTA (expo-updates) plus the store version policy from `system_settings`.
 * OTA delivers JS-only changes for the installed native build; the store policy
 * (latest / min_supported / android_store_url) covers new native versions and is owned by version.ts. */
import * as Application from 'expo-application';
import * as Updates from 'expo-updates';
import { useCallback, useRef, useState } from 'react';
import { Alert, Linking, Platform } from 'react-native';
import { compareVersions, fetchVersionPolicy, getInstalledVersion } from './version';

export type UpdateCheckResult = 'up_to_date' | 'ota_downloaded' | 'store_update' | 'error';
export type OtaFetchResult = 'none' | 'downloaded' | 'error';

const DEFAULT_STORE_URL = 'https://play.google.com/store/apps/details?id=com.peak.plookpinto';
const MARKET_URL = 'market://details?id=com.peak.plookpinto';

/** OTA only exists in release builds with expo-updates enabled — never in dev, Expo Go or web. */
export function isOtaSupported(): boolean {
  if (__DEV__ || Platform.OS === 'web') return false;
  try {
    return Updates.isEnabled;
  } catch {
    return false;
  }
}

export function getAppVersionLabel(): string {
  let label = getInstalledVersion();

  try {
    if (Platform.OS !== 'web' && Application.nativeBuildVersion) {
      label += ` (build ${Application.nativeBuildVersion})`;
    }
  } catch {
    // build number is cosmetic
  }

  try {
    if (isOtaSupported() && !Updates.isEmbeddedLaunch && Updates.updateId) {
      label += ` · OTA ${Updates.updateId.slice(0, 8)}`;
    }
  } catch {
    // OTA id is cosmetic
  }

  return label;
}

export async function openStore(storeUrl: string | null): Promise<void> {
  const httpsUrl = storeUrl && storeUrl.startsWith('https://') ? storeUrl : DEFAULT_STORE_URL;
  const marketUrl = storeUrl && storeUrl.startsWith('market://') ? storeUrl : MARKET_URL;

  // `Linking.canOpenURL('market://…')` can report false on Android 11+ without a matching
  // <queries> manifest entry even though the Play Store app can actually handle it, so we try
  // opening it directly and only fall back to the https URL if that throws.
  try {
    await Linking.openURL(marketUrl);
    return;
  } catch {
    // fall through to https
  }

  try {
    await Linking.openURL(httpsUrl);
  } catch {
    // nothing more we can do
  }
}

let otaPending = false;
let otaInFlight: Promise<OtaFetchResult> | null = null;

/** Downloads a pending OTA bundle (does not reload). `none` = nothing new or OTA unavailable. */
export function fetchOtaUpdate(): Promise<OtaFetchResult> {
  if (otaPending) return Promise.resolve('downloaded');
  if (!isOtaSupported()) return Promise.resolve('none');
  if (otaInFlight) return otaInFlight;

  otaInFlight = (async (): Promise<OtaFetchResult> => {
    try {
      const check = await Updates.checkForUpdateAsync();
      if (!check.isAvailable) return 'none';
      const fetched = await Updates.fetchUpdateAsync();
      if (!fetched.isNew) return 'none';
      otaPending = true;
      return 'downloaded';
    } catch {
      return 'error';
    }
  })().finally(() => {
    otaInFlight = null;
  });

  return otaInFlight;
}

export async function reloadToNewUpdate(): Promise<void> {
  try {
    await Updates.reloadAsync();
  } catch {
    Alert.alert('รีสตาร์ทแอปไม่สำเร็จ', 'กรุณาปิดแอปแล้วเปิดใหม่อีกครั้งเพื่อใช้เวอร์ชันล่าสุด');
  }
}

export function promptRestartForOta(): void {
  Alert.alert(
    'ดาวน์โหลดอัปเดตเรียบร้อย',
    'การปรับปรุงแอปพร้อมใช้งานแล้ว (ไม่ต้องติดตั้งใหม่จากสโตร์) รีสตาร์ทแอปเพื่อเริ่มใช้เวอร์ชันล่าสุด',
    [
      { text: 'ไว้ทีหลัง', style: 'cancel' },
      { text: 'รีสตาร์ทตอนนี้', onPress: () => void reloadToNewUpdate() },
    ]
  );
}

async function runUpdateCheck(): Promise<UpdateCheckResult> {
  const ota = await fetchOtaUpdate();
  if (ota === 'downloaded') {
    promptRestartForOta();
    return 'ota_downloaded';
  }

  const { ok, policy } = await fetchVersionPolicy();
  if (!ok) {
    Alert.alert('ตรวจสอบอัปเดตไม่สำเร็จ', 'ไม่สามารถเชื่อมต่อเพื่อตรวจสอบอัปเดตได้ กรุณาลองใหม่อีกครั้ง');
    return 'error';
  }

  const installed = getInstalledVersion();
  const target =
    policy?.minSupported && compareVersions(installed, policy.minSupported) < 0
      ? policy.minSupported
      : policy?.latest && compareVersions(installed, policy.latest) < 0
        ? policy.latest
        : null;

  if (policy && target) {
    Alert.alert(
      'มีแอปเวอร์ชันใหม่ในสโตร์',
      policy.message ?? `เวอร์ชัน ${target} พร้อมให้อัปเดตจากสโตร์ (คุณใช้เวอร์ชัน ${installed})`,
      [
        { text: 'ไว้ทีหลัง', style: 'cancel' },
        { text: 'ไปที่สโตร์', onPress: () => void openStore(policy.storeUrl) },
      ]
    );
    return 'store_update';
  }

  if (ota === 'error') {
    Alert.alert('ตรวจสอบอัปเดตไม่สำเร็จ', 'ไม่สามารถตรวจสอบการอัปเดตแอปได้ กรุณาลองใหม่อีกครั้ง');
    return 'error';
  }

  Alert.alert('แอปเป็นเวอร์ชันล่าสุดแล้ว', `คุณใช้ PlookPinto เวอร์ชัน ${getAppVersionLabel()} ซึ่งเป็นล่าสุดแล้ว`);
  return 'up_to_date';
}

export function useAppUpdate(): {
  versionLabel: string;
  checking: boolean;
  checkForUpdate: () => Promise<UpdateCheckResult>;
} {
  const [checking, setChecking] = useState(false);
  const busyRef = useRef(false);

  const checkForUpdate = useCallback(async (): Promise<UpdateCheckResult> => {
    if (busyRef.current) return 'error';
    busyRef.current = true;
    setChecking(true);
    try {
      return await runUpdateCheck();
    } catch {
      Alert.alert('ตรวจสอบอัปเดตไม่สำเร็จ', 'เกิดข้อผิดพลาดที่ไม่คาดคิด กรุณาลองใหม่อีกครั้ง');
      return 'error';
    } finally {
      busyRef.current = false;
      setChecking(false);
    }
  }, []);

  return { versionLabel: getAppVersionLabel(), checking, checkForUpdate };
}
