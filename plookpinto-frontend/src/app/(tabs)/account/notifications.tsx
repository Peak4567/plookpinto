import { FontAwesome } from '@expo/vector-icons';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { useFocusEffect, useRouter, type Href } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Platform, ScrollView, Switch, Text, TouchableOpacity, View } from 'react-native';
import { disablePush, enablePush, getPushState, type PushState } from '../../../lib/push';

/** Notification kinds a user can receive (DESIGN-V3 C.4 producer table). */
const NOTIFICATION_TYPES: { title: string; desc: string; icon: string }[] = [
  { title: 'ชำระเงินสำเร็จ', desc: 'เมื่อการชำระเงินของออเดอร์ได้รับการยืนยัน', icon: 'check-circle-o' },
  { title: 'สินค้าพร้อมรับ', desc: 'เมื่อร้านค้าเตรียมสินค้าเสร็จพร้อมรับที่ประตู 7', icon: 'shopping-bag' },
  { title: 'เตือนใกล้หมดเวลารับสินค้า', desc: 'ก่อนหมดเวลารับสินค้าในวันนั้น', icon: 'clock-o' },
  { title: 'เลื่อนวันรับสินค้า', desc: 'เมื่อออเดอร์ถูกเลื่อนไปรับในวันอื่น', icon: 'calendar' },
  { title: 'ผลการคืนเงิน', desc: 'เมื่อคำขอคืนเงินได้รับการพิจารณา', icon: 'undo' },
  { title: 'คูปองส่วนลด', desc: 'เมื่อได้รับคูปองส่วนลดใหม่', icon: 'ticket' },
  { title: 'สถานะพัสดุ', desc: 'เมื่อพัสดุมีการเคลื่อนไหวหรือส่งถึงแล้ว', icon: 'truck' },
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
        <View className="bg-amber-50 border border-amber-200 rounded-xl p-3 mb-4">
          <Text className="text-xs font-ibm-bold text-amber-700">
            Expo Go ไม่รองรับการแจ้งเตือนจากเซิร์ฟเวอร์ กรุณาใช้แอปที่ติดตั้งจริง (build ของ PlookPinto) เพื่อรับการแจ้งเตือน
          </Text>
        </View>
      );
    }
    if (!isAndroid || !state.supported) {
      return (
        <View className="bg-slate-100 border border-slate-200 rounded-xl p-3 mb-4">
          <Text className="text-xs font-ibm-bold text-slate-600">อุปกรณ์นี้ยังไม่รองรับการแจ้งเตือน</Text>
        </View>
      );
    }
    if (permissionDenied) {
      return (
        <View className="bg-red-50 border border-red-200 rounded-xl p-3 mb-4">
          <Text className="text-xs font-ibm-bold text-red-700">
            การแจ้งเตือนถูกปิดกั้นในการตั้งค่าของเครื่อง
          </Text>
          <TouchableOpacity
            onPress={() => Linking.openSettings()}
            className="self-start bg-white border border-red-300 rounded-lg px-4 py-2 mt-2"
          >
            <Text className="text-xs font-ibm-bold text-red-600">เปิดในการตั้งค่าเครื่อง</Text>
          </TouchableOpacity>
        </View>
      );
    }
    return null;
  };

  const switchDisabled = !state || !state.supported || isExpoGo || busy;

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
        <TouchableOpacity onPress={goBack} className="flex-row items-center">
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
          <Text className="text-sm font-ibm-bold text-slate-700 ml-1">กลับ</Text>
        </TouchableOpacity>
        <View className="absolute left-0 right-0 top-14 items-center">
          <Text className="text-lg font-ibm-bold text-slate-800">การแจ้งเตือน</Text>
        </View>
        <View className="w-10" />
      </View>

      {!state ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="large" color="#5b8c4d" />
        </View>
      ) : (
        <ScrollView className="flex-1" contentContainerStyle={{ padding: 16, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
          {renderStatus()}

          <View className="bg-white rounded-xl border border-slate-200 p-4 flex-row items-center justify-between">
            <View className="flex-1 pr-3">
              <Text className="text-sm font-ibm-bold text-slate-800">รับการแจ้งเตือน</Text>
              <Text className="text-[11px] font-ibm text-slate-500 mt-0.5">
                เปิด/ปิดการแจ้งเตือนไปยังอุปกรณ์เครื่องนี้
              </Text>
            </View>
            <Switch
              value={enabled}
              onValueChange={handleToggle}
              disabled={switchDisabled}
              trackColor={{ false: '#cbd5e1', true: '#b1c2a3' }}
              thumbColor={enabled ? '#5b8c4d' : '#f8fafc'}
              accessibilityLabel="รับการแจ้งเตือน"
            />
          </View>

          <Text className="text-xs font-ibm-bold text-slate-600 mt-6 mb-2 px-1">ประเภทการแจ้งเตือน</Text>
          <View className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            {NOTIFICATION_TYPES.map((item, index) => (
              <View
                key={item.title}
                className={`flex-row items-center p-3.5 ${index !== 0 ? 'border-t border-slate-100' : ''}`}
              >
                <View className="w-6 items-center">
                  <FontAwesome name={item.icon as any} size={16} color="#5b8c4d" />
                </View>
                <View className="flex-1 ml-2.5">
                  <Text className="text-xs font-ibm-bold text-slate-800">{item.title}</Text>
                  <Text className="text-[11px] font-ibm text-slate-500 mt-0.5">{item.desc}</Text>
                </View>
              </View>
            ))}
          </View>

          <Text className="text-[11px] font-ibm text-slate-400 mt-4 px-1 leading-5">
            ระบบจะไม่ขออนุญาตการแจ้งเตือนโดยอัตโนมัติ การแจ้งเตือนจะเริ่มทำงานเมื่อคุณเปิดสวิตช์นี้เท่านั้น
          </Text>
        </ScrollView>
      )}
    </View>
  );
}
