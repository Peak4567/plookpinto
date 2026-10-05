import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, BackHandler, Image, Linking, Modal, Text, TouchableOpacity, View } from 'react-native';
import * as Updates from 'expo-updates';
import { compareVersions, fetchVersionPolicy, getInstalledVersion, VersionPolicy } from '../lib/version';

const DISMISSED_VERSION_KEY = 'plookpinto_dismissed_update';
const FOREGROUND_CHECK_THROTTLE_MS = 10 * 60 * 1000;
const DEFAULT_STORE_URL = 'https://play.google.com/store/apps/details?id=com.peak.plookpinto';
const MARKET_URL = 'market://details?id=com.peak.plookpinto';

async function openStore(storeUrl: string | null) {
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

/** Small non-blocking banner shown when an OTA update has already been downloaded
 * and is waiting for a reload. Only rendered when expo-updates is actually enabled. */
function OtaUpdateBanner() {
  const { isUpdatePending } = Updates.useUpdates();

  if (!Updates.isEnabled || !isUpdatePending) return null;

  return (
    <TouchableOpacity
      onPress={() => Updates.reloadAsync()}
      accessibilityRole="button"
      accessibilityLabel="มีอัปเดตใหม่ แตะเพื่อโหลดใหม่"
      className="absolute left-0 right-0 bottom-0 bg-[#5b8c4d] px-4 py-3 flex-row items-center justify-center"
      style={{ position: 'absolute', left: 0, right: 0, bottom: 0 }}
    >
      <Text className="font-ibm-bold text-xs text-white text-center">มีอัปเดตใหม่ แตะเพื่อโหลดใหม่</Text>
    </TouchableOpacity>
  );
}

function ForceUpdateScreen({ policy, onOpenStore }: { policy: VersionPolicy; onOpenStore: () => void }) {
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => subscription.remove();
  }, []);

  return (
    <View className="flex-1 bg-white items-center justify-center px-8">
      <Image
        source={require('../assets/images/logo.png')}
        style={{ width: 96, height: 96, marginBottom: 24 }}
        resizeMode="contain"
        accessibilityLabel="PlookPinto"
      />
      <Text className="font-ibm-bold text-lg text-slate-800 text-center mb-2">กรุณาอัปเดตแอป</Text>
      <Text className="font-ibm text-sm text-slate-500 text-center mb-8">
        {policy.message ?? 'เวอร์ชันนี้ของแอปไม่สามารถใช้งานได้แล้ว กรุณาอัปเดตเป็นเวอร์ชันล่าสุดเพื่อใช้งานต่อ'}
      </Text>
      <TouchableOpacity onPress={onOpenStore} className="bg-[#5b8c4d] px-8 py-4 rounded-xl w-full items-center">
        <Text className="font-ibm-bold text-base text-white">อัปเดตตอนนี้</Text>
      </TouchableOpacity>
    </View>
  );
}

function SoftUpdateModal({
  visible,
  policy,
  onUpdate,
  onDismiss,
}: {
  visible: boolean;
  policy: VersionPolicy;
  onUpdate: () => void;
  onDismiss: () => void;
}) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onDismiss}>
      <View className="flex-1 bg-black/40 items-center justify-center px-8">
        <View className="bg-white rounded-2xl p-6 w-full">
          <Text className="font-ibm-bold text-base text-slate-800 mb-2">มีอัปเดตใหม่</Text>
          <Text className="font-ibm text-sm text-slate-500 mb-6">
            {policy.message ?? 'มีเวอร์ชันใหม่ของแอป PlookPinto พร้อมให้อัปเดตแล้ว'}
          </Text>
          <View className="flex-row" style={{ gap: 12 }}>
            <TouchableOpacity onPress={onDismiss} className="flex-1 bg-slate-100 py-3 rounded-xl items-center">
              <Text className="font-ibm-bold text-sm text-slate-600">ไว้ทีหลัง</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={onUpdate} className="flex-1 bg-[#5b8c4d] py-3 rounded-xl items-center">
              <Text className="font-ibm-bold text-sm text-white">อัปเดต</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

export function AppUpdateGate({ children }: { children: React.ReactNode }) {
  const [policy, setPolicy] = useState<VersionPolicy | null>(null);
  const [checked, setChecked] = useState(false);
  const [softModalVisible, setSoftModalVisible] = useState(false);
  const lastCheckRef = useRef<number>(0);
  const [installedVersion] = useState(() => getInstalledVersion());

  useEffect(() => {
    const runCheck = async (force: boolean) => {
      const now = Date.now();
      if (!force && now - lastCheckRef.current < FOREGROUND_CHECK_THROTTLE_MS) return;
      lastCheckRef.current = now;

      const { ok, policy: fetched } = await fetchVersionPolicy();
      setChecked(true);

      // A failed fetch (network/Supabase error) must not clear whatever policy we already had —
      // otherwise a user who is offline right after a force-block was set could slip past it.
      if (!ok) return;

      setPolicy(fetched);
      if (!fetched) return;

      if (fetched.latest && compareVersions(installedVersion, fetched.latest) < 0) {
        try {
          const dismissed = await AsyncStorage.getItem(DISMISSED_VERSION_KEY);
          if (dismissed !== fetched.latest) {
            setSoftModalVisible(true);
          }
        } catch {
          setSoftModalVisible(true);
        }
      }
    };

    runCheck(true);

    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        runCheck(false);
      }
    });
    return () => subscription.remove();
  }, [installedVersion]);

  const isBlocked =
    !!policy?.minSupported && compareVersions(installedVersion, policy.minSupported) < 0;

  const handleOpenStore = useCallback(() => {
    openStore(policy?.storeUrl ?? null);
  }, [policy]);

  const handleSoftUpdate = useCallback(() => {
    setSoftModalVisible(false);
    openStore(policy?.storeUrl ?? null);
  }, [policy]);

  const handleSoftDismiss = useCallback(async () => {
    setSoftModalVisible(false);
    if (policy?.latest) {
      try {
        await AsyncStorage.setItem(DISMISSED_VERSION_KEY, policy.latest);
      } catch {
        // ignore storage failures — the modal will simply reappear next check
      }
    }
  }, [policy]);

  if (checked && isBlocked && policy) {
    return <ForceUpdateScreen policy={policy} onOpenStore={handleOpenStore} />;
  }

  return (
    <View style={{ flex: 1 }}>
      {children}
      {policy && (
        <SoftUpdateModal
          visible={softModalVisible}
          policy={policy}
          onUpdate={handleSoftUpdate}
          onDismiss={handleSoftDismiss}
        />
      )}
      <OtaUpdateBanner />
    </View>
  );
}
