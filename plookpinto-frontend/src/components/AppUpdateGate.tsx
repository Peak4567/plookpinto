import { FontAwesome } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  BackHandler,
  Image,
  Modal,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  AppUpdateInfo,
  checkAppUpdate,
  downloadAndApplyOtaUpdate,
  getCurrentAppVersion,
  isOtaSupported,
  openStoreOrDownload,
} from '../lib/appUpdate';

const DISMISSED_VERSION_KEY = 'plookpinto_dismissed_update';
const FOREGROUND_CHECK_THROTTLE_MS = 10 * 60 * 1000;

interface AppUpdateContextValue {
  checking: boolean;
  updateInfo: AppUpdateInfo | null;
  isOtaAvailable: boolean;
  checkUpdate: (isManual?: boolean) => Promise<AppUpdateInfo>;
  applyOta: () => Promise<void>;
  showUpdateModal: () => void;
  hideUpdateModal: () => void;
}

const AppUpdateContext = createContext<AppUpdateContextValue>({
  checking: false,
  updateInfo: null,
  isOtaAvailable: false,
  checkUpdate: async () => ({
    hasUpdate: false,
    type: 'none',
    isOta: false,
    currentVersion: '1.0.0',
    latestVersion: '1.0.0',
    message: null,
    storeUrl: null,
  }),
  applyOta: async () => {},
  showUpdateModal: () => {},
  hideUpdateModal: () => {},
});

export const useAppUpdate = () => useContext(AppUpdateContext);

function ForceUpdateScreen({
  updateInfo,
  onOpenStore,
}: {
  updateInfo: AppUpdateInfo;
  onOpenStore: () => void;
}) {
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => subscription.remove();
  }, []);

  return (
    <View className="flex-1 bg-white items-center justify-center px-8">
      <View className="w-20 h-20 rounded-3xl bg-[#eaf4e2] items-center justify-center mb-6">
        <FontAwesome name="shield" size={42} color="#5b8c4d" />
      </View>
      <Text className="font-ibm text-lg text-slate-800 text-center mb-2">กรุณาอัปเดตแอปพลิเคชัน</Text>
      <View className="flex-row items-center bg-amber-50 px-3 py-1.5 rounded-full border border-amber-200 mb-4">
        <FontAwesome name="exclamation-circle" size={12} color="#d97706" />
        <Text className="font-ibm text-xs text-amber-800 ml-1.5">
          จำเป็นต้องอัปเดตเป็นเวอร์ชัน {updateInfo.latestVersion}
        </Text>
      </View>
      <Text className="font-ibm text-xs text-slate-500 text-center mb-8 leading-5">
        {updateInfo.message ?? 'เวอร์ชันนี้ของแอปหมดอายุหรือไม่สามารถใช้งานได้แล้ว กรุณาอัปเดตเป็นเวอร์ชันล่าสุดเพื่อความปลอดภัยและประสิทธิภาพการทำงาน'}
      </Text>
      <TouchableOpacity
        onPress={onOpenStore}
        activeOpacity={0.85}
        className="bg-[#2E7D32] px-8 py-3.5 rounded-2xl w-full items-center shadow-xs"
      >
        <Text className="font-ibm text-sm text-white">อัปเดตตอนนี้</Text>
      </TouchableOpacity>
    </View>
  );
}

function InAppUpdateModal({
  visible,
  updateInfo,
  isApplyingOta,
  onApplyOta,
  onOpenStore,
  onDismiss,
}: {
  visible: boolean;
  updateInfo: AppUpdateInfo | null;
  isApplyingOta: boolean;
  onApplyOta: () => void;
  onOpenStore: () => void;
  onDismiss: () => void;
}) {
  if (!updateInfo) return null;

  const isOta = updateInfo.isOta;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onDismiss}>
      <View className="flex-1 items-center justify-center px-6" style={{ backgroundColor: 'rgba(0,0,0,0.5)' }}>
        <View className="bg-white rounded-3xl p-6 w-full max-w-sm shadow-xl border border-slate-100">
          {/* Header Icon */}
          <View className="items-center mb-4">
            <View
              className={`w-16 h-16 rounded-2xl items-center justify-center ${
                isOta ? 'bg-[#eaf4e2]' : 'bg-emerald-50'
              }`}
            >
              <FontAwesome
                name={isOta ? 'cloud-download' : 'arrow-circle-up'}
                size={32}
                color={isOta ? '#2E7D32' : '#2E7D32'}
              />
            </View>
          </View>

          {/* Title & Badge */}
          <View className="items-center mb-3">
            <Text className="font-ibm text-base text-slate-800 text-center">
              {isOta ? 'มีการอัปเดตพร้อมใช้งาน (OTA)' : 'มีเวอร์ชันใหม่พร้อมใช้งาน'}
            </Text>
            <View className="flex-row items-center mt-1.5 px-3 py-1 bg-slate-100 rounded-full">
              <Text className="font-ibm text-xs text-slate-500">
                เวอร์ชันปัจจุบัน: <Text className="font-ibm text-slate-700">{updateInfo.currentVersion}</Text>
              </Text>
              <FontAwesome name="arrow-right" size={10} color="#94a3b8" style={{ marginHorizontal: 6 }} />
              <Text className="font-ibm text-xs text-[#2E7D32]">{updateInfo.latestVersion}</Text>
            </View>
          </View>

          {/* Message / Changelog */}
          <View className="bg-slate-50 p-3.5 rounded-2xl border border-slate-100 mb-6">
            <Text className="font-ibm text-xs text-slate-600 leading-5 text-center">
              {updateInfo.message ||
                (isOta
                  ? 'ระบบดาวน์โหลดชุดคำสั่งอัปเดตเวอร์ชันใหม่ล่าสุดเรียบร้อยแล้ว กดปุ่มด้านล่างเพื่อเริ่มใช้งานทันที'
                  : 'มีเวอร์ชันใหม่ของ PlookPinto พร้อมให้คุณอัปเดตเพื่อรับฟีเจอร์ใหม่และประสบการณ์ที่ดียิ่งขึ้น')}
            </Text>
          </View>

          {/* Action Buttons */}
          {isApplyingOta ? (
            <View className="py-3 items-center">
              <ActivityIndicator size="small" color="#2E7D32" />
              <Text className="font-ibm text-xs text-[#2E7D32] mt-2">กำลังรีสตาร์ทเพื่อใช้งานเวอร์ชันใหม่...</Text>
            </View>
          ) : (
            <View style={{ gap: 10 }}>
              <TouchableOpacity
                onPress={isOta ? onApplyOta : onOpenStore}
                activeOpacity={0.85}
                className="bg-[#2E7D32] py-3.5 rounded-2xl items-center flex-row justify-center active:opacity-90 shadow-xs"
              >
                <FontAwesome name={isOta ? 'refresh' : 'download'} size={14} color="white" style={{ marginRight: 8 }} />
                <Text className="font-ibm text-xs text-white">
                  {isOta ? 'อัปเดตและเริ่มใหม่ทันที' : 'ดาวน์โหลดและอัปเดต'}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={onDismiss}
                activeOpacity={0.7}
                className="bg-slate-100 py-3 rounded-2xl items-center active:bg-slate-200"
              >
                <Text className="font-ibm text-xs text-slate-600">ไว้ทีหลัง</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
}

export function AppUpdateGate({ children }: { children: React.ReactNode }) {
  const [updateInfo, setUpdateInfo] = useState<AppUpdateInfo | null>(null);
  const [checking, setChecking] = useState(false);
  const [modalVisible, setModalVisible] = useState(false);
  const [isApplyingOta, setIsApplyingOta] = useState(false);
  const lastCheckRef = useRef<number>(0);

  const runCheck = useCallback(async (isManual: boolean = false): Promise<AppUpdateInfo> => {
    const now = Date.now();
    if (!isManual && now - lastCheckRef.current < FOREGROUND_CHECK_THROTTLE_MS) {
      return (
        updateInfo ?? {
          hasUpdate: false,
          type: 'none',
          isOta: false,
          currentVersion: getCurrentAppVersion(),
          latestVersion: getCurrentAppVersion(),
          message: null,
          storeUrl: null,
        }
      );
    }
    lastCheckRef.current = now;

    setChecking(true);
    try {
      const result = await checkAppUpdate({ isManual });
      setUpdateInfo(result);

      if (result.hasUpdate) {
        if (result.type === 'remote_forced') {
          // Forced update blocks screen unconditionally
          setModalVisible(false);
        } else if (result.type === 'ota') {
          // OTA update ready
          setModalVisible(true);
        } else if (result.type === 'remote_flexible') {
          // Check if previously dismissed
          try {
            const dismissed = await AsyncStorage.getItem(DISMISSED_VERSION_KEY);
            if (isManual || dismissed !== result.latestVersion) {
              setModalVisible(true);
            }
          } catch {
            setModalVisible(true);
          }
        }
      } else if (isManual) {
        Alert.alert('เวอร์ชันล่าสุดแล้ว', `คุณกำลังใช้งานแอปพลิเคชัน PlookPinto เวอร์ชันล่าสุด (v${result.currentVersion}) อยู่แล้ว`);
      }
      return result;
    } finally {
      setChecking(false);
    }
  }, [updateInfo]);

  useEffect(() => {
    // Check update on launch
    runCheck(false);

    // Check update when app returns to foreground
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        runCheck(false);
      }
    });
    return () => subscription.remove();
  }, [runCheck]);

  const handleApplyOta = useCallback(async () => {
    setIsApplyingOta(true);
    try {
      await downloadAndApplyOtaUpdate();
    } catch (err) {
      setIsApplyingOta(false);
      Alert.alert('เกิดข้อผิดพลาด', 'ไม่สามารถดาวน์โหลดหรือติดตั้ง OTA Update ได้ กรุณาลองใหม่อีกครั้ง');
    }
  }, []);

  const handleOpenStore = useCallback(async () => {
    setModalVisible(false);
    if (isOtaSupported()) {
      setIsApplyingOta(true);
      try {
        const ok = await downloadAndApplyOtaUpdate();
        if (ok) return;
      } catch (err) {
        console.log('[AppUpdate] OTA in-app update failed, falling back:', err);
      } finally {
        setIsApplyingOta(false);
      }
    }
    await openStoreOrDownload(updateInfo?.storeUrl ?? null);
  }, [updateInfo]);

  const handleDismiss = useCallback(async () => {
    setModalVisible(false);
    if (updateInfo?.latestVersion && updateInfo.type === 'remote_flexible') {
      try {
        await AsyncStorage.setItem(DISMISSED_VERSION_KEY, updateInfo.latestVersion);
      } catch {
        // ignore storage errors
      }
    }
  }, [updateInfo]);

  const contextValue: AppUpdateContextValue = {
    checking,
    updateInfo,
    isOtaAvailable: isOtaSupported(),
    checkUpdate: runCheck,
    applyOta: handleApplyOta,
    showUpdateModal: () => setModalVisible(true),
    hideUpdateModal: () => setModalVisible(false),
  };

  // Block screen if update is strictly forced
  if (updateInfo?.hasUpdate && updateInfo.type === 'remote_forced') {
    return (
      <AppUpdateContext.Provider value={contextValue}>
        <ForceUpdateScreen updateInfo={updateInfo} onOpenStore={handleOpenStore} />
      </AppUpdateContext.Provider>
    );
  }

  return (
    <AppUpdateContext.Provider value={contextValue}>
      <View style={{ flex: 1 }}>
        {children}
        <InAppUpdateModal
          visible={modalVisible}
          updateInfo={updateInfo}
          isApplyingOta={isApplyingOta}
          onApplyOta={handleApplyOta}
          onOpenStore={handleOpenStore}
          onDismiss={handleDismiss}
        />
      </View>
    </AppUpdateContext.Provider>
  );
}
