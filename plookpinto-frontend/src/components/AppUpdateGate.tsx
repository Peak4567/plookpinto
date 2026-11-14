import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, BackHandler, Image, Modal, Platform, Text, TouchableOpacity, View } from 'react-native';
import { fetchOtaUpdate, openStore, reloadToNewUpdate } from '../lib/appUpdate';
import { compareVersions, fetchVersionPolicy, getInstalledVersion, VersionPolicy } from '../lib/version';

const DISMISSED_VERSION_KEY = 'plookpinto_dismissed_update';
const FOREGROUND_CHECK_THROTTLE_MS = 10 * 60 * 1000;
/** After the soft prompt for a version was shown and answered (either button), stay quiet for this
 * long. Without it "ไปที่สโตร์" left nothing behind and the prompt came back on every launch. */
const SOFT_PROMPT_SNOOZE_MS = 3 * 24 * 60 * 60 * 1000;

/** Stored as JSON {version, at}; older builds stored the bare version string. */
async function wasSoftPromptAnsweredRecently(version: string): Promise<boolean> {
  const raw = await AsyncStorage.getItem(DISMISSED_VERSION_KEY);
  if (!raw) return false;
  try {
    const parsed = JSON.parse(raw) as { version?: unknown; at?: unknown };
    if (parsed && typeof parsed === 'object' && parsed.version === version && typeof parsed.at === 'number') {
      return Date.now() - parsed.at < SOFT_PROMPT_SNOOZE_MS;
    }
    return false;
  } catch {
    return raw === version;
  }
}

async function rememberSoftPromptAnswered(version: string): Promise<void> {
  try {
    await AsyncStorage.setItem(DISMISSED_VERSION_KEY, JSON.stringify({ version, at: Date.now() }));
  } catch {
    // ignore storage failures — the prompt will simply reappear next check
  }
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
      <Text className="font-kanit-medium text-lg text-ink text-center mb-2">กรุณาอัปเดตแอป</Text>
      <Text className="font-kanit text-body text-ink-3 text-center mb-8">
        {policy.message ?? 'เวอร์ชันนี้ของแอปไม่สามารถใช้งานได้แล้ว กรุณาอัปเดตเป็นเวอร์ชันล่าสุดเพื่อใช้งานต่อ'}
      </Text>
      <TouchableOpacity onPress={onOpenStore} className="bg-brand px-8 py-4 rounded-card w-full items-center">
        <Text className="font-kanit-medium text-title text-white">ไปที่สโตร์เพื่ออัปเดต</Text>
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
      <View className="flex-1 items-center justify-center px-8" style={{ backgroundColor: 'rgba(0,0,0,0.4)' }}>
        <View className="bg-white rounded-sheet p-6 w-full">
          <Text className="font-kanit-medium text-title text-ink mb-2">มีแอปเวอร์ชันใหม่ในสโตร์</Text>
          <Text className="font-kanit text-body text-ink-3 mb-6">
            {policy.message ??
              `PlookPinto${policy.latest ? ` เวอร์ชัน ${policy.latest}` : ''} พร้อมให้อัปเดตจากสโตร์แล้ว`}
          </Text>
          <View className="flex-row" style={{ gap: 12 }}>
            <TouchableOpacity onPress={onDismiss} className="flex-1 bg-page py-3 rounded-card items-center">
              <Text className="font-kanit-medium text-body text-ink-2">ไว้ทีหลัง</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={onUpdate} className="flex-1 bg-brand py-3 rounded-card items-center">
              <Text className="font-kanit-medium text-body text-white">ไปที่สโตร์</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

function OtaReadyModal({
  visible,
  onRestart,
  onDismiss,
}: {
  visible: boolean;
  onRestart: () => void;
  onDismiss: () => void;
}) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onDismiss}>
      <View className="flex-1 items-center justify-center px-8" style={{ backgroundColor: 'rgba(0,0,0,0.4)' }}>
        <View className="bg-white rounded-sheet p-6 w-full">
          <Text className="font-kanit-medium text-title text-ink mb-2">มีการปรับปรุงแอปพร้อมใช้งาน</Text>
          <Text className="font-kanit text-body text-ink-3 mb-6">
            ดาวน์โหลดการปรับปรุงล่าสุดเรียบร้อยแล้ว (ไม่ต้องติดตั้งใหม่จากสโตร์) รีสตาร์ทแอปเพื่อเริ่มใช้เวอร์ชันล่าสุด
          </Text>
          <View className="flex-row" style={{ gap: 12 }}>
            <TouchableOpacity onPress={onDismiss} className="flex-1 bg-page py-3 rounded-card items-center">
              <Text className="font-kanit-medium text-body text-ink-2">ไว้ทีหลัง</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={onRestart} className="flex-1 bg-brand py-3 rounded-card items-center">
              <Text className="font-kanit-medium text-body text-white">รีสตาร์ทตอนนี้</Text>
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
  const [otaModalVisible, setOtaModalVisible] = useState(false);
  const lastCheckRef = useRef<number>(0);
  const [installedVersion] = useState(() => getInstalledVersion());

  useEffect(() => {
    // The web build has no app store to send people to, so store/OTA prompts don't apply there.
    if (Platform.OS === 'web') return;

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

      // OTA only for installs the policy still allows; a blocked install must go through the store.
      const blocked = !!fetched?.minSupported && compareVersions(installedVersion, fetched.minSupported) < 0;
      if (!blocked) {
        fetchOtaUpdate().then((result) => {
          if (result === 'downloaded') setOtaModalVisible(true);
        });
      }

      if (!fetched) return;

      if (fetched.latest && compareVersions(installedVersion, fetched.latest) < 0) {
        try {
          if (!(await wasSoftPromptAnsweredRecently(fetched.latest))) {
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
    if (policy?.latest) void rememberSoftPromptAnswered(policy.latest);
    openStore(policy?.storeUrl ?? null);
  }, [policy]);

  const handleOtaRestart = useCallback(() => {
    setOtaModalVisible(false);
    void reloadToNewUpdate();
  }, []);

  const handleSoftDismiss = useCallback(async () => {
    setSoftModalVisible(false);
    if (policy?.latest) await rememberSoftPromptAnswered(policy.latest);
  }, [policy]);

  if (checked && isBlocked && policy) {
    return <ForceUpdateScreen policy={policy} onOpenStore={handleOpenStore} />;
  }

  return (
    <View style={{ flex: 1 }}>
      {children}
      <OtaReadyModal
        visible={otaModalVisible}
        onRestart={handleOtaRestart}
        onDismiss={() => setOtaModalVisible(false)}
      />
      {policy && (
        <SoftUpdateModal
          visible={softModalVisible && !otaModalVisible}
          policy={policy}
          onUpdate={handleSoftUpdate}
          onDismiss={handleSoftDismiss}
        />
      )}
    </View>
  );
}
