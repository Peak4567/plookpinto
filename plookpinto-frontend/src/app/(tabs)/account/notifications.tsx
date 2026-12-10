import { Ionicons } from '@expo/vector-icons';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { useFocusEffect, useRouter, type Href } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Platform, ScrollView, Switch, Text, TouchableOpacity, View } from 'react-native';
import { disablePush, enablePush, getPushState, type PushState } from '../../../lib/push';

import { colors } from '../../../theme/tokens';
import { DoodleFill, ScreenHeader } from '../../../components/ui';
/** Notification kinds a user can receive (DESIGN-V3 C.4 producer table). */
const NOTIFICATION_TYPES: { title: string; desc: string; icon: React.ComponentProps<typeof Ionicons>['name'] }[] = [
  { title: 'ชำระเงินสำเร็จ', desc: 'เมื่อการชำระเงินของคำสั่งซื้อได้รับการยืนยัน', icon: 'checkmark-circle-outline' },
  { title: 'สถานะคำสั่งซื้อ', desc: 'เมื่อร้านจัดส่ง ส่งถึงโรงเรียน หรือพร้อมรับสินค้า', icon: 'bag-handle-outline' },
  { title: 'เตือนก่อนหมดเวลารับสินค้า', desc: 'ก่อนปิดรับสินค้าในวันรับของคำสั่งซื้อ', icon: 'time-outline' },
  { title: 'เลื่อนวันรับสินค้า', desc: 'เมื่อคำสั่งซื้อถูกเลื่อนไปรับในวันอื่น', icon: 'calendar-outline' },
  { title: 'ผลการคืนเงิน / โอนเงิน', desc: 'เมื่อคำขอคืนเงินได้รับการพิจารณา หรือโอนเงินแล้ว', icon: 'arrow-undo-outline' },
  { title: 'ประกาศจากทีมงาน', desc: 'ข่าวสารและประกาศสำคัญจากผู้ดูแลระบบ', icon: 'megaphone-outline' },
];

export default function NotificationsScreen() {
  const router = useRouter();
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    setState(await getPushState());
  }, []);

  // Re-read on focus: the user may have changed the permission in system settings meanwhile.
  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh])
  );

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/account/settings' as Href);
  };

  const isExpoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
  const isAndroid = Platform.OS === 'android';
  const enabled = !!state && state.enabled && state.permission === 'granted';
  const permissionDenied = !!state && state.permission === 'denied';

  const handleToggle = async (next: boolean) => {
    if (busy || !state?.supported) return;
    setBusy(true);
    try {
      if (next) {
        const result = await enablePush();
        if (result.ok) {
          Alert.alert('เปิดการแจ้งเตือนแล้ว', 'คุณจะได้รับการแจ้งเตือนเกี่ยวกับออเดอร์และการคืนเงินในอุปกรณ์นี้');
        } else if (result.reason === 'DENIED') {
          Alert.alert('ยังไม่ได้รับอนุญาต', 'กรุณาอนุญาตการแจ้งเตือนในการตั้งค่าเครื่อง');
        } else if (result.reason === 'NO_TOKEN') {
          Alert.alert('ผิดพลาด', 'ไม่สามารถลงทะเบียนอุปกรณ์รับการแจ้งเตือนได้ กรุณาลองใหม่อีกครั้ง');
        } else {
          Alert.alert('ผิดพลาด', 'เปิดการแจ้งเตือนไม่สำเร็จ กรุณาลองใหม่อีกครั้ง');
        }
      } else {
        await disablePush();
      }
    } finally {
      await refresh();
      setBusy(false);
    }
  };

  const renderStatus = () => {
    if (!state) return null;
    if (isExpoGo) {
      return (
        <View className="bg-warn-soft border border-amber-200 rounded-card p-3 mb-4">
          <Text className="text-small font-kanit-medium text-warn">
            Expo Go ไม่รองรับการแจ้งเตือนจากเซิร์ฟเวอร์ กรุณาใช้แอปที่ติดตั้งจริง (build ของ PlookPinto) เพื่อรับการแจ้งเตือน
          </Text>
        </View>
      );
    }
    if (!isAndroid || !state.supported) {
      return (
        <View className="bg-page border border-line rounded-card p-3 mb-4">
          <Text className="text-small font-kanit-medium text-ink-2">อุปกรณ์นี้ยังไม่รองรับการแจ้งเตือน</Text>
        </View>
      );
    }
    if (permissionDenied) {
      return (
        <View className="bg-sale-soft border border-sale rounded-card p-3 mb-4">
          <Text className="text-small font-kanit-medium text-sale">
            การแจ้งเตือนถูกปิดกั้นในการตั้งค่าของเครื่อง
          </Text>
          <TouchableOpacity
            onPress={() => Linking.openSettings()}
            className="self-start bg-white border border-sale rounded-card px-4 py-2 mt-2"
          >
            <Text className="text-small font-kanit-medium text-sale">เปิดในการตั้งค่าเครื่อง</Text>
          </TouchableOpacity>
        </View>
      );
    }
    return null;
  };

  const switchDisabled = !state || !state.supported || isExpoGo || busy;

  return (
    <View className="flex-1 bg-page">
      <ScreenHeader title="การแจ้งเตือน" onBackPress={goBack} />

      {!state ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="large" color={colors.brand} />
        </View>
      ) : (
        <ScrollView className="flex-1" contentContainerStyle={{ flexGrow: 1, padding: 16, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
          {renderStatus()}

          <View className="bg-white rounded-card border border-line p-4 flex-row items-center justify-between">
            <View className="flex-1 pr-3">
              <Text className="text-body font-kanit-medium text-ink">รับการแจ้งเตือน</Text>
              <Text className="text-caption font-kanit text-ink-3 mt-0.5">
                เปิด/ปิดการแจ้งเตือนไปยังอุปกรณ์เครื่องนี้
              </Text>
            </View>
            <Switch
              value={enabled}
              onValueChange={handleToggle}
              disabled={switchDisabled}
              trackColor={{ false: colors.ink4, true: colors.ink4 }}
              thumbColor={enabled ? colors.brand : colors.page}
              accessibilityLabel="รับการแจ้งเตือน"
            />
          </View>

          <Text className="text-small font-kanit-medium text-ink-2 mt-6 mb-2 px-1">ประเภทการแจ้งเตือน</Text>
          <View className="bg-white rounded-card border border-line overflow-hidden">
            {NOTIFICATION_TYPES.map((item, index) => (
              <View
                key={item.title}
                className={`flex-row items-center p-3.5 ${index !== 0 ? 'border-t border-line' : ''}`}
              >
                <View className="w-6 items-center">
                  <Ionicons name={item.icon} size={16} color={colors.brand} />
                </View>
                <View className="flex-1 ml-2.5">
                  <Text className="text-small font-kanit-medium text-ink">{item.title}</Text>
                  <Text className="text-caption font-kanit text-ink-3 mt-0.5">{item.desc}</Text>
                </View>
              </View>
            ))}
          </View>

          <Text className="text-caption font-kanit text-ink-3 mt-4 px-1 leading-5">
            ระบบจะไม่ขออนุญาตการแจ้งเตือนโดยอัตโนมัติ การแจ้งเตือนจะเริ่มทำงานเมื่อคุณเปิดสวิตช์นี้เท่านั้น
          </Text>
          <DoodleFill />
        </ScrollView>
      )}
    </View>
  );
}
