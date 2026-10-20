import { FontAwesome } from '@expo/vector-icons';
import { Link, useRouter } from 'expo-router';
import React from 'react';
import { ActivityIndicator, Alert, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { useAuth } from '../../../context/AuthContext';
import { useCart } from '../../../context/CartContext';
import { useAppUpdate } from '../../../lib/appUpdate';

type SettingsItem = { id: string; title: string; icon: any; href?: string };

const ACCOUNT_ITEMS: SettingsItem[] = [
  { id: 'security', title: 'บัญชี & ความปลอดภัย', icon: 'user-circle-o', href: '/account/manage-account' },
  { id: 'address', title: 'ที่อยู่ของฉัน', icon: 'map-marker', href: '/account/edit-address' },
  { id: 'bank', title: 'ข้อมูลบัญชีธนาคาร/บัตร', icon: 'credit-card', href: '/account/bank-account' },
  { id: 'email', title: 'เปลี่ยนอีเมล', icon: 'envelope-o', href: '/account/change-email' },
  { id: 'devices', title: 'อุปกรณ์ที่เชื่อถือ', icon: 'mobile', href: '/account/trusted-devices' },
];

const PREFERENCE_ITEMS: SettingsItem[] = [
  { id: 'chat-settings', title: 'การตั้งค่าแชท', icon: 'comment-o' },
  { id: 'order-settings', title: 'การตั้งค่าคำสั่งซื้อ', icon: 'list-alt' },
  { id: 'notifications', title: 'การแจ้งเตือน', icon: 'bell-o', href: '/account/notifications' },
  { id: 'privacy', title: 'ความเป็นส่วนตัว', icon: 'lock', href: '/account/privacy' },
  { id: 'language', title: 'ภาษา', icon: 'globe' },
];

const SUPPORT_ITEMS: SettingsItem[] = [
  { id: 'help', title: 'ศูนย์ช่วยเหลือ', icon: 'support', href: '/help-center' },
  { id: 'rules', title: 'ข้อกำหนดการใช้งาน', icon: 'gavel', href: '/legal/terms' },
  { id: 'policy', title: 'นโยบาย PlookPinto', icon: 'file-text-o', href: '/legal/privacy' },
  { id: 'rate', title: 'ให้คะแนนแอพ', icon: 'star-o' },
  { id: 'about', title: 'เกี่ยวกับ', icon: 'info-circle' },
];

function SettingsGroup({ items, notReady }: { items: SettingsItem[]; notReady: (title: string) => void }) {
  return (
    <View className="mx-4 mt-4 bg-white rounded-xl border border-slate-200 overflow-hidden">
      {items.map((item, index) => {
        const Content = (
          <TouchableOpacity
            className={`flex-row items-center justify-between p-3.5 active:bg-slate-50 ${
              index !== items.length - 1 ? 'border-b border-slate-100' : ''
            }`}
            onPress={item.href ? undefined : () => notReady(item.title)}
          >
            <View className="flex-row items-center">
              <View className="w-6 items-center">
                <FontAwesome name={item.icon} size={16} color="#5b8c4d" />
              </View>
              <Text className="text-xs font-ibm-bold text-slate-800 ml-2.5">{item.title}</Text>
            </View>
            <FontAwesome name="chevron-right" size={12} color="#b1c2a3" />
          </TouchableOpacity>
        );

        return item.href ? (
          <Link key={item.id} href={item.href as any} asChild>
            {Content}
          </Link>
        ) : (
          <React.Fragment key={item.id}>{Content}</React.Fragment>
        );
      })}
    </View>
  );
}

export default function SettingsScreen() {
  const router = useRouter();

  const notReady = (title: string) => Alert.alert(title, 'ฟีเจอร์นี้กำลังอยู่ระหว่างการพัฒนาครับ');

  const { clearCart } = useCart();
  const { signOut } = useAuth();
  const { versionLabel, checking, checkForUpdate } = useAppUpdate();

  // signOut() clears the session and the persisted cart; {everywhere:true} also revokes every
  // session and trusted device of the account and forgets this device's secret.
  const clearSession = async (opts?: { everywhere?: boolean }) => {
    clearCart();
    await signOut(opts);
  };

  const handleSwitchAccount = () => {
    Alert.alert('เปลี่ยนบัญชีผู้ใช้', 'ต้องการออกจากบัญชีปัจจุบันเพื่อเข้าสู่ระบบด้วยบัญชีอื่นหรือไม่?', [
      { text: 'ยกเลิก', style: 'cancel' },
      {
        text: 'เปลี่ยนบัญชี',
        onPress: async () => {
          await clearSession();
          router.replace('/login');
        },
      },
    ]);
  };

  const handleLogout = () => {
    Alert.alert('ยืนยันออกจากระบบ', 'ต้องการออกจากระบบบนอุปกรณ์นี้ใช่หรือไม่?', [
      { text: 'ยกเลิก', style: 'cancel' },
      {
        text: 'ออกจากระบบ',
        style: 'destructive',
        onPress: async () => {
          await clearSession();
          router.replace('/home');
        },
      },
    ]);
  };

  const handleLogoutEverywhere = () => {
    Alert.alert(
      'ออกจากระบบทุกอุปกรณ์',
      'ระบบจะออกจากระบบทุกอุปกรณ์และยกเลิกอุปกรณ์ที่เชื่อถือทั้งหมด ต้องการดำเนินการต่อหรือไม่?',
      [
        { text: 'ยกเลิก', style: 'cancel' },
        {
          text: 'ออกจากระบบทุกอุปกรณ์',
          style: 'destructive',
          onPress: async () => {
            await clearSession({ everywhere: true });
            router.replace('/home');
          },
        },
      ]
    );
  };

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
        <TouchableOpacity onPress={() => router.back()} className="flex-row items-center">
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
          <Text className="text-sm font-ibm-bold text-slate-700 ml-1">กลับ</Text>
        </TouchableOpacity>
        <View className="absolute left-0 right-0 top-14 items-center">
          <Text className="text-lg font-ibm-bold text-slate-800">การตั้งค่า</Text>
        </View>
        <View className="w-10" />
      </View>

      <ScrollView className="flex-1" contentContainerStyle={{ paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
        <SettingsGroup items={ACCOUNT_ITEMS} notReady={notReady} />
        <SettingsGroup items={PREFERENCE_ITEMS} notReady={notReady} />
        <SettingsGroup items={SUPPORT_ITEMS} notReady={notReady} />

        <View className="mx-4 mt-4 bg-white rounded-xl border border-slate-200 overflow-hidden">
          <View className="flex-row items-center justify-between p-3.5 border-b border-slate-100">
            <View className="flex-row items-center flex-1">
              <View className="w-6 items-center">
                <FontAwesome name="code-fork" size={16} color="#5b8c4d" />
              </View>
              <Text className="text-xs font-ibm-bold text-slate-800 ml-2.5">เวอร์ชันแอป</Text>
            </View>
            <Text className="text-xs font-ibm text-slate-500 ml-3 flex-shrink" accessibilityLabel={`เวอร์ชันแอป ${versionLabel}`}>
              {versionLabel}
            </Text>
          </View>
          <TouchableOpacity
            onPress={() => void checkForUpdate()}
            disabled={checking}
            accessibilityRole="button"
            accessibilityLabel="ตรวจสอบอัปเดต"
            className="flex-row items-center justify-center p-3.5 active:bg-slate-50"
          >
            {checking ? (
              <ActivityIndicator size="small" color="#5b8c4d" />
            ) : (
              <Text className="text-xs font-ibm-bold text-[#5b8c4d]">ตรวจสอบอัปเดต</Text>
            )}
          </TouchableOpacity>
        </View>

        <View className="mx-4 mt-4 bg-white rounded-xl border border-slate-200 overflow-hidden">
          <TouchableOpacity
            onPress={handleSwitchAccount}
            className="flex-row items-center justify-center p-3.5 border-b border-slate-100 active:bg-slate-50"
          >
            <Text className="text-xs font-ibm-bold text-slate-700">เปลี่ยนบัญชีผู้ใช้</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={handleLogout}
            className="flex-row items-center justify-center p-3.5 border-b border-slate-100 active:bg-red-50"
          >
            <Text className="text-xs font-ibm-bold text-red-500">ออกจากระบบ</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={handleLogoutEverywhere}
            className="flex-row items-center justify-center p-3.5 active:bg-red-50"
          >
            <Text className="text-xs font-ibm-bold text-red-500">ออกจากระบบทุกอุปกรณ์</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </View>
  );
}
