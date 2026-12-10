import { Ionicons } from '@expo/vector-icons';
import { Link, useRouter } from 'expo-router';
import React from 'react';
import { ActivityIndicator, Alert, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { useAuth } from '../../../context/AuthContext';
import { useCart } from '../../../context/CartContext';
import { useAppUpdate } from '../../../lib/appUpdate';

import { colors } from '../../../theme/tokens';
import { DoodleFill, ScreenHeader } from '../../../components/ui';
type SettingsItem = { id: string; title: string; icon: any; href?: string };

const ACCOUNT_ITEMS: SettingsItem[] = [
  { id: 'security', title: 'บัญชี & ความปลอดภัย', icon: 'person-circle-outline', href: '/account/manage-account' },
  { id: 'address', title: 'ที่อยู่ของฉัน', icon: 'location-outline', href: '/account/edit-address' },
  { id: 'bank', title: 'ข้อมูลบัญชีธนาคาร/บัตร', icon: 'card-outline', href: '/account/bank-account' },
  { id: 'email', title: 'เปลี่ยนอีเมล', icon: 'mail-outline', href: '/account/change-email' },
  // [OTP DISABLED TEMPORARILY] { id: 'devices', title: 'อุปกรณ์ที่เชื่อถือ', icon: 'phone-portrait-outline', href: '/account/trusted-devices' },
];

const PREFERENCE_ITEMS: SettingsItem[] = [
  { id: 'chat-settings', title: 'การตั้งค่าแชท', icon: 'chatbubble-outline' },
  { id: 'order-settings', title: 'การตั้งค่าคำสั่งซื้อ', icon: 'list-outline' },
  { id: 'notifications', title: 'การแจ้งเตือน', icon: 'notifications-outline', href: '/account/notifications' },
  { id: 'privacy', title: 'ความเป็นส่วนตัว', icon: 'lock-closed-outline', href: '/account/privacy' },
  { id: 'language', title: 'ภาษา', icon: 'globe-outline' },
];

const SUPPORT_ITEMS: SettingsItem[] = [
  { id: 'help', title: 'ศูนย์ช่วยเหลือ', icon: 'help-circle-outline', href: '/help-center' },
  { id: 'rules', title: 'ข้อกำหนดการใช้งาน', icon: 'document-text-outline', href: '/legal/terms' },
  { id: 'policy', title: 'นโยบาย PlookPinto', icon: 'document-text-outline', href: '/legal/privacy' },
  { id: 'rate', title: 'ให้คะแนนแอพ', icon: 'star-outline' },
  { id: 'about', title: 'เกี่ยวกับ', icon: 'information-circle-outline' },
];

function SettingsGroup({ items, notReady }: { items: SettingsItem[]; notReady: (title: string) => void }) {
  return (
    <View className="mx-4 mt-4 bg-white rounded-card border border-line overflow-hidden">
      {items.map((item, index) => {
        const Content = (
          <TouchableOpacity
            className={`flex-row items-center justify-between p-3.5 active:bg-page ${
              index !== items.length - 1 ? 'border-b border-line' : ''
            }`}
            onPress={item.href ? undefined : () => notReady(item.title)}
          >
            <View className="flex-row items-center">
              <View className="w-6 items-center">
                <Ionicons name={item.icon} size={16} color={colors.brand} />
              </View>
              <Text className="text-small font-kanit-medium text-ink ml-2.5">{item.title}</Text>
            </View>
            <Ionicons name="chevron-forward" size={12} color={colors.ink4} />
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
    <View className="flex-1 bg-page">
      <ScreenHeader title={'การตั้งค่า'}/>

      <ScrollView className="flex-1" contentContainerStyle={{ flexGrow: 1, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
        <SettingsGroup items={ACCOUNT_ITEMS} notReady={notReady} />
        <SettingsGroup items={PREFERENCE_ITEMS} notReady={notReady} />
        <SettingsGroup items={SUPPORT_ITEMS} notReady={notReady} />

        <View className="mx-4 mt-4 bg-white rounded-card border border-line overflow-hidden">
          <View className="flex-row items-center justify-between p-3.5 border-b border-line">
            <View className="flex-row items-center flex-1">
              <View className="w-6 items-center">
                <Ionicons name="git-branch-outline" size={16} color={colors.brand} />
              </View>
              <Text className="text-small font-kanit-medium text-ink ml-2.5">เวอร์ชันแอป</Text>
            </View>
            <Text className="text-small font-kanit text-ink-3 ml-3 flex-shrink" accessibilityLabel={`เวอร์ชันแอป ${versionLabel}`}>
              {versionLabel}
            </Text>
          </View>
          <TouchableOpacity
            onPress={() => void checkForUpdate()}
            disabled={checking}
            accessibilityRole="button"
            accessibilityLabel="ตรวจสอบอัปเดต"
            className="flex-row items-center justify-center p-3.5 active:bg-page"
          >
            {checking ? (
              <ActivityIndicator size="small" color={colors.brand} />
            ) : (
              <Text className="text-small font-kanit-medium text-brand">ตรวจสอบอัปเดต</Text>
            )}
          </TouchableOpacity>
        </View>

        <View className="mx-4 mt-4 bg-white rounded-card border border-line overflow-hidden">
          <TouchableOpacity
            onPress={handleSwitchAccount}
            className="flex-row items-center justify-center p-3.5 border-b border-line active:bg-page"
          >
            <Text className="text-small font-kanit-medium text-ink-2">เปลี่ยนบัญชีผู้ใช้</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={handleLogout}
            className="flex-row items-center justify-center p-3.5 border-b border-line active:bg-sale-soft"
          >
            <Text className="text-small font-kanit-medium text-sale">ออกจากระบบ</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={handleLogoutEverywhere}
            className="flex-row items-center justify-center p-3.5 active:bg-sale-soft"
          >
            <Text className="text-small font-kanit-medium text-sale">ออกจากระบบทุกอุปกรณ์</Text>
          </TouchableOpacity>
        </View>
        <DoodleFill />
      </ScrollView>
    </View>
  );
}
